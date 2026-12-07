// Omreel arayüzü. Bütün durum Python'da; burası yalnız gösterir ve kullanıcının
// eylemlerini iletir. Web'den gelen metinler (başlık, adres, hata) yalnız textContent ile yazılır.
"use strict";

const $ = (id) => document.getElementById(id);
const DEFAULT_ACCENT = "#F28C38";
const SAMPLES = 120;

const state = {
  snap: null,
  items: new Map(),
  history: [],
  samples: new Map(),     // id -> son hız örnekleri
  tab: "queue",
  view: "download",
  lib: null,              // son dosya listesi
  libOpen: new Set(),     // açık seri grupları
  libTimer: null,
  target: "local",
  ctx: null,              // giriş alanındaki adresin bağlamı
  ctxUrl: "",
  preview: null,
  lastClip: "",
  ambientCover: null,
  ambLayer: "a",
  renderQueued: false,
};

let api = null;

// ---- Biçimlendirme ---------------------------------------------------------
let nf1 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
function speedText(bps) {
  if (!bps) return "—";
  const mb = bps / 1048576;
  return mb >= 1 ? t("speed.mb", { n: nf1.format(mb) }) : t("speed.kb", { n: Math.round(bps / 1024) });
}
function durationText(sec) {
  if (!sec) return "";
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
function targetText(target) { return target === "drive" ? t("to.drive") : t("to.local"); }
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function safeCover(uri) { return typeof uri === "string" && uri.startsWith("data:image/") ? uri : null; }
function safeColor(c) { return /^#[0-9A-Fa-f]{6}$/.test(c || "") ? c : DEFAULT_ACCENT; }

// ---- Ambiyans ----------------------------------------------------------------
function setAmbient(cover, accent) {
  document.documentElement.style.setProperty("--accent", safeColor(accent));
  const uri = safeCover(cover);
  if (uri === state.ambientCover) return;
  state.ambientCover = uri;
  const next = state.ambLayer === "a" ? "b" : "a";
  const on = $(`amb-${next}`), off = $(`amb-${state.ambLayer}`);
  if (uri) on.style.backgroundImage = `url("${uri}")`;
  on.classList.toggle("on", Boolean(uri));
  off.classList.remove("on");
  state.ambLayer = next;
}

// ---- Çizim -------------------------------------------------------------------
function scheduleRender() {
  if (state.renderQueued) return;
  state.renderQueued = true;
  requestAnimationFrame(() => { state.renderQueued = false; render(); });
}

function activeItem() {
  let latestDone = null;
  for (const item of state.items.values()) {
    if (item.status === "active") return item;
    if (item.status === "done" || item.status === "failed") latestDone = item;
  }
  return latestDone;
}

function render() {
  renderHero();
  renderList();
}

function setFrame(frame, nocover, cover) {
  const uri = safeCover(cover);
  frame.style.backgroundImage = uri ? `url("${uri}")` : "none";
  nocover.hidden = Boolean(uri);
}

function renderHero() {
  const item = activeItem();
  const preview = !item || item.status !== "active" ? state.preview : null;
  const show = item || preview;
  $("empty").hidden = Boolean(show);
  $("now").hidden = !show;
  $("graph").hidden = !(item && item.status === "active");

  if (preview && (!item || item.status !== "active") && state.ctxUrl) {
    setAmbient(preview.cover, preview.accent);
    setFrame($("now-cover"), $("now-nocover"), preview.cover);
    $("now-kicker").textContent = [preview.source, preview.height ? `${preview.height}p` : "", durationText(preview.duration)]
      .filter(Boolean).join(", ");
    $("now-title").textContent = $("name").value.trim() || preview.title || "";
    $("now-figures").hidden = true;
    $("now-fill").parentElement.hidden = true;
    const note = $("now-note");
    note.className = "now-note";
    note.textContent = t("preview.ready");
    return;
  }
  if (!item) {
    setAmbient(null, DEFAULT_ACCENT);
    return;
  }
  setAmbient(item.cover, item.accent);
  setFrame($("now-cover"), $("now-nocover"), item.cover);
  $("now-kicker").textContent = [item.source, targetText(item.target), durationText(item.duration)].filter(Boolean).join(", ");
  $("now-title").textContent = item.title || "";
  $("now-figures").hidden = item.status !== "active";
  const track = $("now-fill").parentElement;
  track.hidden = item.status !== "active" && item.status !== "done";
  const ratio = Math.max(0, Math.min(1, item.ratio || 0));
  const indeterminate = item.status === "active" && !ratio;
  track.classList.toggle("waiting", indeterminate);
  $("now-fill").style.width = `${Math.round((item.status === "done" ? 1 : ratio) * 100)}%`;
  $("fig-pct").textContent = indeterminate ? "—" : t("fig.pct", { n: Math.round(ratio * 100) });
  $("fig-speed").textContent = speedText(item.speed);
  $("fig-eta").textContent = item.eta || "—";
  const note = $("now-note");
  note.className = `now-note${item.status === "failed" ? " err" : ""}`;
  note.textContent = item.status === "done" ? `${item.note}${item.size ? `, ${item.size}` : ""}` : (item.note || "");
  if (item.status === "active") drawGraph(item.id);
}

function drawGraph(id) {
  const data = state.samples.get(id) || [];
  if (data.length < 2) {
    $("graph-line").setAttribute("d", "");
    $("graph-area").setAttribute("d", "");
    $("graph-peak").textContent = "";
    return;
  }
  const peak = Math.max(...data, 1);
  const step = 600 / (SAMPLES - 1);
  const offset = (SAMPLES - data.length) * step;
  const pts = data.map((v, i) => [offset + i * step, 86 - (v / peak) * 76]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  $("graph-line").setAttribute("d", line);
  $("graph-area").setAttribute("d", `${line} L600 90 L${pts[0][0].toFixed(1)} 90 Z`);
  $("graph-peak").textContent = t("graph.peak", { speed: speedText(peak) });
}

function miniReel(cover) {
  const reel = el("div", "mini-reel");
  const frame = el("div", "frame");
  const nocover = el("div", "no-cover");
  nocover.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><path d="m10 9 5 3-5 3z"/></svg>';
  frame.append(nocover);
  setFrame(frame, nocover, cover);
  reel.append(frame);
  return reel;
}

function actionButton(text, onClick) {
  const b = el("button", null, text);
  b.type = "button";
  b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
  return b;
}

function renderList() {
  const list = $("list");
  const items = [...state.items.values()].sort((a, b) => a.created - b.created);
  const pending = items.filter((x) => x.status === "queued" || x.status === "active").length;
  $("queue-count").textContent = pending ? String(pending) : "";
  for (const b of $("rail-tabs").querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.tab === state.tab));
  list.replaceChildren();

  if (state.tab === "queue") {
    if (!items.length) {
      list.append(el("div", "list-empty", t("queue.empty")));
      return;
    }
    for (const item of items) {
      const row = el("div", `row${item.status === "active" ? " active" : ""}`);
      row.setAttribute("role", "listitem");
      row.style.setProperty("--row-accent", safeColor(item.accent));
      const text = el("div", "row-text");
      text.append(el("div", "row-title", item.title || ""));
      const sub = {
        queued: [t("queue.waiting", { target: targetText(item.target) }), ""],
        active: [item.eta ? t("queue.left", { speed: speedText(item.speed), eta: item.eta }) : (item.note || t("queue.downloading")), ""],
        done: [`${item.note}${item.size ? `, ${item.size}` : ""}`, "ok"],
        failed: [item.note || t("queue.error"), "err"],
        cancelled: [t("queue.cancelled"), ""],
      }[item.status] || ["", ""];
      text.append(el("div", `row-sub ${sub[1]}`, sub[0]));
      if (item.status === "active") {
        const bar = el("div", "row-bar"); const fill = el("div");
        fill.style.width = `${Math.round((item.ratio || 0) * 100)}%`;
        bar.append(fill); text.append(bar);
      }
      const actions = el("div", "row-actions");
      if (item.status === "queued" || item.status === "active") actions.append(actionButton(t("act.cancel"), () => api.cancel(item.id)));
      if (item.status === "done" && item.target === "local") actions.append(actionButton(t("act.show"), () => api.reveal(item.id)));
      if (["done", "failed", "cancelled"].includes(item.status)) actions.append(actionButton(t("act.remove"), () => api.dismiss(item.id)));
      row.append(miniReel(item.cover), text, actions);
      if (item.status === "failed") row.title = item.note || "";
      list.append(row);
    }
    return;
  }

  if (!state.history.length) {
    list.append(el("div", "list-empty", t("history.empty")));
    return;
  }
  for (const record of state.history) {
    const row = el("div", "row");
    row.setAttribute("role", "listitem");
    const text = el("div", "row-text");
    text.append(el("div", "row-title", record.title || "Video"));
    const where = record.target === "drive" ? t("history.drive") : t("history.local");
    text.append(el("div", "row-sub", [record.date, record.source, where, record.size].filter(Boolean).join(", ")));
    const actions = el("div", "row-actions");
    if (record.target !== "drive") actions.append(actionButton(t("act.show"), () => api.reveal(record.id)));
    row.append(miniReel(record.cover), text, actions);
    list.append(row);
  }
}

// ---- Durum çubuğu ------------------------------------------------------------
function renderStatus() {
  const s = state.snap;
  const bridge = $("stat-bridge");
  bridge.replaceChildren(el("span", `dot${s.bridge ? "" : " warn"}`), document.createTextNode(s.bridge ? t("bridge.on") : t("bridge.off")));
  const drive = $("stat-drive");
  const ds = s.drive.state;
  const driveText = {
    ready: t("drive.ready", { where: s.drive.where }), missing: t("drive.missing"), noremote: t("drive.noremote"),
    connecting: t("drive.connecting"), unknown: t("drive.unknown"),
  }[ds] || "Drive";
  drive.replaceChildren(el("span", `dot${ds === "ready" ? "" : ds === "unknown" || ds === "connecting" ? " off" : " warn"}`), document.createTextNode(driveText));
  $("stat-folder").textContent = t("folder", { folder: s.folder });
  $("stat-folder").title = t("folder.change");
  $("auto").checked = Boolean(s.autoStart);
  $("stat-ytdlp").textContent = t("versions", { app: s.appVersion, ytdlp: s.ytdlp.version, updated: s.ytdlp.updated ? t("versions.updated") : "" });
  renderSettings();
}

function setTarget(value) {
  state.target = value === "drive" ? "drive" : "local";
  for (const group of [$("target"), $("default-target")]) {
    for (const b of group.querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.value === state.target));
  }
}

function chooseDefault(value) {
  setTarget(value);
  api.set_setting("last_target", state.target);
  if (state.target === "drive" && state.snap.drive.state === "missing") {
    toast(t("need.rclone"), true);
  } else {
    toast(state.target === "drive" ? t("default.drive") : t("default.local"));
  }
}

// ---- Bildirim ------------------------------------------------------------------
let toastTimer = null;
function toast(text, isError = false) {
  const t = $("toast");
  t.textContent = text;
  t.className = `toast${isError ? " err" : ""}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 7000 : 3200);
}

// ---- Giriş alanı ---------------------------------------------------------------
let previewTimer = null;
function setUrl(url, { ctx = null, fileName = "" } = {}) {
  $("url").value = url;
  $("name").value = fileName || "";
  onUrlChanged(ctx);
}

function onUrlChanged(ctx = null) {
  const url = $("url").value.trim();
  const valid = /^https?:\/\/\S+$/i.test(url);
  $("detail-row").hidden = !valid;
  if (url === state.ctxUrl && !ctx) return;
  state.preview = null;
  state.ctxUrl = valid ? url : "";
  state.ctx = ctx;
  resetQuality();
  scheduleRender();
  clearTimeout(previewTimer);
  if (!valid) return;
  if (ctx) return; // gelen işin önizlemesini Python zaten başlattı
  previewTimer = setTimeout(async () => {
    const id = await api.preview(url, null);
    if ($("url").value.trim() === url) state.ctx = id;
  }, 450);
}

function resetQuality(labels = [state.snap?.settings?.defaultLabel ? `${t("quality")}: ${state.snap.settings.defaultLabel}` : t("quality")]) {
  const select = $("quality");
  select.replaceChildren(...labels.map((label, i) => { const o = el("option", null, label); o.value = String(i); return o; }));
}

async function submit(event) {
  event?.preventDefault();
  const url = $("url").value.trim();
  if (!/^https?:\/\//i.test(url)) { toast(t("need.link"), true); return; }
  const data = { url, ctx: state.ctx, target: state.target, format: Number($("quality").value) || 0 };
  const name = $("name").value.trim();
  if (name) data.fileName = name;
  $("btn-go").disabled = true;
  const result = await api.enqueue(data);
  $("btn-go").disabled = false;
  if (!result || !result.ok) { toast(result?.message || t("enqueue.fail"), true); return; }
  setUrl("");
  state.tab = "queue";
  scheduleRender();
  toast(t("enqueue.ok"));
}

async function checkClipboard() {
  const text = await api.clipboard();
  const chip = $("clip-chip");
  if (!text || text === state.lastClip || text === $("url").value.trim()) { chip.hidden = !chip.dataset.url || chip.dataset.url === $("url").value.trim(); return; }
  state.lastClip = text;
  chip.dataset.url = text;
  let host = text;
  try { host = new URL(text).hostname.replace(/^www\./, ""); } catch { /* olduğu gibi */ }
  chip.textContent = t("clip.add", { host });
  chip.hidden = false;
}

// ---- Olaylar ---------------------------------------------------------------------
function handle(ev) {
  const d = ev.data;
  switch (ev.kind) {
    case "item": {
      const prev = state.items.get(d.id);
      state.items.set(d.id, d);
      if (d.status === "active") {
        const arr = state.samples.get(d.id) || [];
        if (!prev || prev.speed !== d.speed || prev.ratio !== d.ratio) {
          arr.push(d.speed || 0);
          if (arr.length > SAMPLES) arr.shift();
          state.samples.set(d.id, arr);
        }
      }
      break;
    }
    case "removed": state.items.delete(d.id); state.samples.delete(d.id); break;
    case "history": state.history.unshift(d); break;
    case "incoming": setUrl(d.url, { ctx: d.ctx, fileName: d.fileName }); toast(t("incoming", { source: d.source })); break;
    case "preview":
      if (d.ctx === state.ctx) {
        state.preview = d;
        resetQuality(d.formats);
        $("name").placeholder = d.title || t("name.ph");
      }
      break;
    case "preview_error": if (d.ctx === state.ctx) toast(d.message, true); break;
    case "drive":
      state.snap.drive.state = d.state;
      renderStatus();
      renderSettings();
      if (d.message) toast(d.message, true);
      break;
    case "ytdlp": toast(t("ytdlp.downloaded", { v: d.downloaded })); break;
    case "ytdlp_check":
      $("set-ytdlp-btn").disabled = false;
      $("set-ytdlp-btn").textContent = t("set.ytdlp.check");
      if (!d.ok) toast(d.message || t("file.fail"), true);
      else toast(d.downloaded ? t("ytdlp.downloaded", { v: d.downloaded }) : t("set.ytdlp.latest"));
      break;
    case "settings": state.snap.settings = d; applySettings(); break;
    case "focus": window.focus(); break;
    case "files_changed": if (state.view === "files") refreshFiles(); else state.lib = null; break;
    case "file_cover": setFileCover(d.id, d.cover); break;
  }
}

async function poll() {
  try {
    const events = await api.poll();
    if (events && events.length) {
      for (const ev of events) handle(ev);
      scheduleRender();
    }
  } catch { /* pencere kapanıyor */ }
}

// ---- Kurulum -----------------------------------------------------------------------
function wire() {
  for (const b of $("views").querySelectorAll("button")) b.addEventListener("click", () => setView(b.dataset.view));
  $("lib-search").addEventListener("input", renderFiles);
  $("lib-sort").addEventListener("change", renderFiles);
  $("lib-open").addEventListener("click", () => api.open_folder());
  $("btn-min").addEventListener("click", () => api.minimize());
  $("btn-max").addEventListener("click", () => api.toggle_maximize());
  $("btn-close").addEventListener("click", () => api.close());
  // Başlık çubuğu: Windows'un kendi taşıma döngüsü (ekran kenarına yaslama dahil); çift tık ekranı kaplar.
  $("titlebar").addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    if (e.detail === 2) api.toggle_maximize(); else api.start_drag();
  });

  $("composer").addEventListener("submit", submit);
  $("url").addEventListener("input", () => onUrlChanged());
  $("name").addEventListener("input", scheduleRender);
  $("btn-paste").addEventListener("click", async () => {
    const text = await api.clipboard();
    if (text) setUrl(text); else toast(t("clip.none"), true);
  });
  $("clip-chip").addEventListener("click", () => { setUrl($("clip-chip").dataset.url || ""); $("clip-chip").hidden = true; });

  for (const group of [$("target"), $("default-target")]) {
    for (const b of group.querySelectorAll("button")) b.addEventListener("click", () => chooseDefault(b.dataset.value));
  }
  for (const b of $("rail-tabs").querySelectorAll("button")) {
    b.addEventListener("click", () => { state.tab = b.dataset.tab; renderList(); });
  }
  $("stat-drive").addEventListener("click", () => {
    const ds = state.snap.drive.state;
    if (ds === "noremote") api.connect_drive();
    else if (ds === "missing") toast(t("install.rclone"), true);
  });
  $("stat-folder").addEventListener("click", async () => {
    state.snap.folder = await api.choose_folder();
    renderStatus();
  });
  $("auto").addEventListener("change", () => { state.snap.autoStart = $("auto").checked; api.set_setting("auto_start", state.snap.autoStart); });

  window.addEventListener("focus", checkClipboard);
  // Sürükle-bırak: tarayıcıdan bağlantı ya da adres çubuğu
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; $("drop").hidden = false; });
  window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("drop").hidden = true; } });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault(); dragDepth = 0; $("drop").hidden = true;
    const text = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain") || "").split(/\s+/)[0];
    if (/^https?:\/\//i.test(text)) setUrl(text); else toast(t("drop.notlink"), true);
  });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === "v" && document.activeElement?.tagName !== "INPUT") $("btn-paste").click();
  });
}

window.addEventListener("pywebviewready", async () => {
  api = window.pywebview.api;
  state.snap = await api.init();
  setLanguage(state.snap.settings?.language || "tr");
  nf1 = new Intl.NumberFormat(LANG === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  for (const item of state.snap.queue) state.items.set(item.id, item);
  state.history = state.snap.history || [];
  setTarget(state.snap.target);
  setView("download");
  wire();
  wireSettings();
  resetQuality();
  renderStatus();
  render();
  checkClipboard();
  setInterval(poll, 150);
});

// ---- Dosyalar görünümü ---------------------------------------------------------
function setView(view) {
  state.view = ["files", "settings"].includes(view) ? view : "download";
  for (const b of $("views").querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.view === state.view));
  $("stage").hidden = state.view !== "download";
  $("library").hidden = state.view !== "files";
  $("settings").hidden = state.view !== "settings";
  if (state.view === "files") refreshFiles();
  if (state.view === "settings") renderSettings();
}

// ---- Ayarlar -------------------------------------------------------------------
function applySettings() {
  const s = state.snap.settings;
  if (!s) return;
  if (s.language && s.language !== LANG) {
    setLanguage(s.language);
    nf1 = new Intl.NumberFormat(LANG === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
    state.lib = null;
  }
  state.snap.folder = s.folder;
  state.snap.autoStart = Boolean(s.auto_start);
  setTarget(s.last_target);
  renderStatus();
  render();
  if (state.view === "files") refreshFiles();
  if (!state.preview) resetQuality();
}

function renderSettings() {
  const s = state.snap?.settings;
  if (!s) return;
  for (const group of document.querySelectorAll("[data-setting]")) {
    const value = String(s[group.dataset.setting]);
    for (const b of group.querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.value === value));
  }
  for (const row of document.querySelectorAll("[data-show]")) row.hidden = row.dataset.show !== s.mode;
  $("set-height").value = String(s.max_height ?? 0);
  $("set-auto").checked = Boolean(s.auto_start);
  $("set-folder").textContent = s.folder || "";
  if (document.activeElement !== $("set-drive-folder")) $("set-drive-folder").value = s.drive_folder || "";
  const ds = state.snap.drive?.state;
  $("set-drive-state").textContent = $("stat-drive").textContent;
  $("set-drive-btn").hidden = ds === "ready" || ds === "connecting";
  $("set-ytdlp").textContent = `${state.snap.ytdlp.version}${state.snap.ytdlp.updated ? t("versions.updated") : ""}. ${t("set.ytdlp.hint")}`;
  $("set-about").textContent = t("set.about.body", { v: state.snap.appVersion });
}

async function saveSetting(key, value) {
  const ok = await api.set_setting(key, value);
  if (!ok) toast(t("set.invalid"), true);
}

function wireSettings() {
  for (const group of document.querySelectorAll("[data-setting]")) {
    for (const b of group.querySelectorAll("button")) {
      b.addEventListener("click", () => {
        const key = group.dataset.setting;
        if (key === "last_target" && b.dataset.value === "drive" && state.snap.drive.state === "missing") {
          toast(t("need.rclone"), true);
        }
        saveSetting(key, b.dataset.value);
      });
    }
  }
  $("set-height").addEventListener("change", () => saveSetting("max_height", Number($("set-height").value)));
  $("set-auto").addEventListener("change", () => saveSetting("auto_start", $("set-auto").checked));
  $("set-folder-btn").addEventListener("click", async () => {
    await api.choose_folder();
    state.snap.settings = await api.get_settings();
    applySettings();
  });
  $("set-drive-btn").addEventListener("click", () => {
    if (state.snap.drive.state === "missing") toast(t("install.rclone"), true); else api.connect_drive();
  });
  const folderInput = $("set-drive-folder");
  const saveFolder = () => {
    const v = folderInput.value.trim();
    if (v && v !== state.snap.settings.drive_folder) saveSetting("drive_folder", v).then(() => toast(t("set.saved")));
  };
  folderInput.addEventListener("change", saveFolder);
  folderInput.addEventListener("keydown", (e) => { if (e.key === "Enter") folderInput.blur(); });
  $("set-ytdlp-btn").addEventListener("click", () => {
    $("set-ytdlp-btn").disabled = true;
    $("set-ytdlp-btn").textContent = t("set.ytdlp.checking");
    api.check_ytdlp();
  });
  $("set-repo-btn").addEventListener("click", () => api.open_repo());
}

async function refreshFiles() {
  state.lib = await api.files();
  renderFiles();
}

function setFileCover(id, cover) {
  if (!state.lib) return;
  for (const g of state.lib.groups) for (const f of g.items) if (f.id === id) f.cover = cover;
  for (const frame of document.querySelectorAll(`[data-cover-for="${CSS.escape(id)}"]`)) {
    setFrame(frame, frame.querySelector(".no-cover"), cover);
  }
}

function fileSort(items) {
  const mode = $("lib-sort").value;
  const sorted = items.slice();
  if (mode === "old") sorted.sort((a, b) => a.mtime - b.mtime);
  else if (mode === "big") sorted.sort((a, b) => b.bytes - a.bytes);
  else if (mode === "name") sorted.sort((a, b) => a.name.localeCompare(b.name, "tr", { numeric: true }));
  else sorted.sort((a, b) => b.mtime - a.mtime);
  return sorted;
}

function fileReel(file) {
  const reel = miniReel(file.cover);
  const frame = reel.querySelector(".frame");
  frame.dataset.coverFor = file.id;
  if (file.kind === "audio") {
    frame.classList.add("audio");
    frame.querySelector(".no-cover").innerHTML =
      '<svg class="music" viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>';
  }
  return reel;
}

// Serinin içinde seri adını tekrar etme: "Python Kursu - Ders 3" -> "Ders 3".
function episodeTitle(file) {
  const series = (file.series || "").trim();
  if (!series || !file.name.toLocaleLowerCase("tr").startsWith(series.toLocaleLowerCase("tr"))) return file.name;
  const rest = file.name.slice(series.length).replace(/^[\s\-_.:–—]+/, "").trim();
  return rest || file.name;
}

function renderFiles() {
  const lib = state.lib;
  const list = $("lib-list");
  list.replaceChildren();
  if (!lib) return;
  $("lib-summary").textContent = lib.count
    ? t("lib.summary", { count: lib.count, total: lib.total, folder: lib.folder })
    : t("lib.summary.empty", { folder: lib.folder });
  const q = $("lib-search").value.trim().toLocaleLowerCase("tr");
  const match = (f) => !q || f.name.toLocaleLowerCase("tr").includes(q);

  // Seri grupları ve tekil dosyalar aynı sıralama ölçütüyle dizilir (grubun temsilcisi en yeni/en büyük bölüm).
  const blocks = [];
  for (const g of lib.groups) {
    const items = g.items.filter(match);
    if (!items.length) continue;
    if (g.series) {
      const lead = fileSort(items)[0];
      blocks.push({ series: g.series, items, lead });
    } else {
      blocks.push({ series: null, items, lead: items[0] });
    }
  }
  const leads = fileSort(blocks.map((b) => b.lead));
  blocks.sort((a, b) => leads.indexOf(a.lead) - leads.indexOf(b.lead));

  if (!blocks.length) {
    const empty = el("div", "lib-empty");
    empty.append(el("strong", null, q ? t("lib.nomatch") : t("lib.empty")),
      document.createTextNode(q ? t("lib.nomatch.body") : t("lib.empty.body")));
    list.append(empty);
    return;
  }
  for (const block of blocks) {
    if (!block.series) { list.append(fileRow(block.items[0], false)); continue; }
    list.append(seriesBlock(block, Boolean(q)));
  }
}

function seriesBlock(block, forceOpen) {
  const box = el("section", "series");
  const key = block.series.toLocaleLowerCase("tr");
  if (forceOpen || state.libOpen.has(key)) box.classList.add("open");
  const head = el("button", "series-head");
  head.type = "button";
  head.setAttribute("aria-expanded", String(box.classList.contains("open")));
  const stack = el("div", "stack");
  const byNumber = block.items.slice().sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  for (const f of byNumber.slice(-3)) stack.append(fileReel(f));
  const text = el("div", "series-text");
  const bytes = block.items.reduce((sum, f) => sum + f.bytes, 0);
  text.append(el("div", "series-name", block.series),
    el("div", "series-meta", t("lib.episodes", { n: block.items.length, size: sizeText(bytes) })));
  const chev = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  chev.setAttribute("viewBox", "0 0 24 24"); chev.classList.add("chev");
  chev.innerHTML = '<path d="m6 9 6 6 6-6"/>';
  head.append(stack, text, chev);
  head.addEventListener("click", () => {
    box.classList.toggle("open");
    head.setAttribute("aria-expanded", String(box.classList.contains("open")));
    if (box.classList.contains("open")) state.libOpen.add(key); else state.libOpen.delete(key);
  });
  const items = el("div", "series-items");
  for (const f of byNumber) items.append(fileRow(f, true));
  box.append(head, items);
  return box;
}

function sizeText(bytes) {
  if (bytes >= 1073741824) return `${nf1.format(bytes / 1073741824)} GB`;
  if (bytes >= 1048576) return `${nf1.format(bytes / 1048576)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fileRow(file, inSeries) {
  const row = el("div", "file");
  row.setAttribute("role", "listitem");
  const text = el("div", "file-text");
  const name = el("div", "file-name", inSeries ? episodeTitle(file) : file.name);
  name.title = `${file.name}.${file.ext.toLowerCase()}`;
  const meta = el("div", "file-meta");
  meta.append(document.createTextNode([file.size, file.ext, file.date, file.source].filter(Boolean).join(", ")));
  if (file.moving) meta.append(document.createTextNode("  "), el("span", "moving", t("lib.moving")));
  text.append(name, meta);

  const actions = el("div", "file-actions");
  const play = actionButton(file.kind === "audio" ? t("file.listen") : t("file.play"), () => fileCall(api.file_play(file.id)));
  play.classList.add("play");
  const del = actionButton(t("file.delete"), () => {
    if (!del.classList.contains("armed")) {
      del.classList.add("armed");
      del.textContent = t("file.delete.confirm");
      setTimeout(() => { del.classList.remove("armed"); del.textContent = t("file.delete"); }, 3500);
      return;
    }
    fileCall(api.file_trash(file.id), t("file.deleted"), true);
  });
  del.classList.add("danger");
  actions.append(
    play,
    actionButton(t("act.show"), () => fileCall(api.file_reveal(file.id))),
    actionButton(t("file.rename"), () => startRename(row, name, file)),
  );
  if (!file.moving) {
    actions.append(actionButton(t("file.todrive"), async () => {
      const res = await api.file_to_drive(file.id);
      if (!res?.ok) { toast(res?.message || t("file.todrive.fail"), true); return; }
      toast(t("file.todrive.ok"));
      refreshFiles();
    }));
  }
  actions.append(del);
  row.append(fileReel(file), text, actions);
  row.addEventListener("dblclick", (e) => { if (!e.target.closest("button, input")) fileCall(api.file_play(file.id)); });
  return row;
}

async function fileCall(promise, okText = "", refresh = false) {
  const res = await promise;
  if (!res?.ok) { toast(res?.message || t("file.fail"), true); refreshFiles(); return; }
  if (okText) toast(okText);
  if (refresh) refreshFiles();
}

function startRename(row, nameEl, file) {
  const input = el("input", "file-rename");
  input.type = "text";
  input.value = file.name;
  input.maxLength = 180;
  input.spellcheck = false;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (!save || !value || value === file.name) { input.replaceWith(nameEl); return; }
    const res = await api.file_rename(file.id, value);
    if (!res?.ok) { toast(res?.message || t("file.rename.fail"), true); input.replaceWith(nameEl); return; }
    toast(t("file.renamed", { name: res.name }));
    refreshFiles();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}
