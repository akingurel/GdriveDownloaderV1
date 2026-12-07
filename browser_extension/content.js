// Omreel — sayfa içi: videonun üstünde beliren "İndir" düğmesi ve ad penceresi.
(() => {
  if (window.__videoIndiriciV2) return;
  window.__videoIndiriciV2 = true;

  const MIN_W = 200;
  const MIN_H = 120;
  const HIDE_DELAY = 900;
  const ACCENT = "#F28C38";

  let host = null;
  let ui = null; // { wrap, button, label, panel, input, hint, send, cancel }
  let currentVideo = null;
  let hideTimer = null;
  let busy = false;
  let panelOpen = false;
  let rafPending = false;
  let suggestion = { name: "", series: false };
  const loadStarts = new WeakMap();

  // Dil değişince (uygulamanın Ayarlar'ı) açık düğme ve pencere de yeni dile geçer.
  function relabel() {
    if (!ui) return;
    const q = (sel) => ui.wrap.querySelector(sel);
    ui.button.setAttribute("aria-label", t("downloadWith"));
    ui.panel.setAttribute("aria-label", t("fileName"));
    q(".panel p").textContent = t("fileName");
    q(".where").setAttribute("aria-label", t("where"));
    q(".where [data-value=local]").textContent = t("pc");
    ui.cancel.textContent = t("cancel");
    ui.send.textContent = t("download");
    if (!busy) ui.label.textContent = t("download");
  }
  loadLanguage(relabel);

  const ICON_DOWN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m6.5 10.5 5.5 5.5 5.5-5.5"/><path d="M5 20h14"/></svg>';
  const ICON_OK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const ICON_ERR = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 7v6"/><path d="M12 17h.01"/></svg>';

  const STYLE = `
    :host { all: initial; }
    .wrap {
      position: fixed; z-index: 2147483647; top: 0; left: 0;
      display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
      opacity: 0; transform: translateY(-4px) scale(.98);
      transition: opacity .16s ease, transform .16s ease;
      pointer-events: none;
      font: 13px/1.4 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    }
    .wrap.show { opacity: 1; transform: none; pointer-events: auto; }
    .pill {
      display: inline-flex; align-items: center; gap: 8px;
      height: 34px; padding: 0 14px 0 6px; border-radius: 999px;
      border: 1px solid rgba(255,255,255,.16);
      background: rgba(16,19,23,.70);
      backdrop-filter: blur(16px) saturate(170%);
      -webkit-backdrop-filter: blur(16px) saturate(170%);
      color: #fff; cursor: pointer; white-space: nowrap;
      font: 600 13px/1 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
      box-shadow: 0 10px 28px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.08);
      transition: background .15s ease, border-color .15s ease, transform .1s ease;
    }
    .pill:hover { background: rgba(24,28,33,.86); border-color: ${ACCENT}; }
    .pill:active { transform: scale(.97); }
    .dot {
      width: 24px; height: 24px; border-radius: 50%;
      display: grid; place-items: center; background: ${ACCENT}; color: #1d1006;
      transition: background .2s ease;
    }
    .ok .dot { background: #4FD18B; }
    .err .dot { background: #F06464; color: #fff; }
    .busy .dot svg { display: none; }
    .busy .dot::after {
      content: ""; width: 12px; height: 12px; border-radius: 50%;
      border: 2px solid rgba(29,16,6,.3); border-top-color: #1d1006;
      animation: spin .7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .panel {
      display: none; width: 330px; padding: 14px; border-radius: 16px;
      background: rgba(16,19,23,.86);
      backdrop-filter: blur(22px) saturate(170%);
      -webkit-backdrop-filter: blur(22px) saturate(170%);
      border: 1px solid rgba(255,255,255,.12);
      box-shadow: 0 18px 50px rgba(0,0,0,.45);
      color: #F4F1EC;
    }
    .panel.open { display: block; animation: rise .16s ease; }
    @keyframes rise { from { opacity: 0; transform: translateY(-4px); } }
    .panel p { margin: 0 0 8px; color: rgba(244,241,236,.66); font-size: 12.5px; }
    .panel input {
      box-sizing: border-box; width: 100%; height: 38px; padding: 0 12px;
      border-radius: 10px; border: 1px solid rgba(255,255,255,.14);
      background: rgba(0,0,0,.35); color: #fff; outline: none;
      font: 14px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    }
    .panel input:focus { border-color: ${ACCENT}; box-shadow: 0 0 0 3px rgba(242,140,56,.22); }
    .panel .hint { margin-top: 7px; font-size: 12px; color: rgba(244,241,236,.55); min-height: 16px; }
    .panel .hint.series { color: #F7B27A; }
    .row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
    .row button {
      height: 32px; padding: 0 14px; border-radius: 9px; cursor: pointer;
      font: 600 13px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
    }
    .where { display: flex; gap: 2px; padding: 3px; margin-top: 10px; border-radius: 10px;
      background: rgba(0,0,0,.35); border: 1px solid rgba(255,255,255,.12); }
    .where button { flex: 1; height: 28px; border: 0; border-radius: 7px; cursor: pointer; background: transparent;
      color: rgba(244,241,236,.68); font: 600 12.5px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
    .where button[aria-checked="true"] { background: rgba(255,255,255,.14); color: #fff; }
    .ghost { background: transparent; color: rgba(244,241,236,.75); border: 1px solid rgba(255,255,255,.14); }
    .ghost:hover { background: rgba(255,255,255,.06); }
    .primary { background: ${ACCENT}; color: #1d1006; border: 0; }
    .primary:hover { filter: brightness(1.06); }
    button:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; }
  `;

  function ensureHost() {
    if (host && document.documentElement.contains(host)) return;
    host = document.createElement("video-indirici-ui");
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${STYLE}</style>
      <div class="wrap">
        <button type="button" class="pill" aria-label="${t("downloadWith")}">
          <span class="dot">${ICON_DOWN}</span><span class="label">${t("download")}</span>
        </button>
        <div class="panel" role="dialog" aria-label="${t("fileName")}">
          <p>${t("fileName")}</p>
          <input type="text" spellcheck="false" autocomplete="off" maxlength="180">
          <div class="hint"></div>
          <div class="where" role="radiogroup" aria-label="${t("where")}">
            <button type="button" role="radio" data-value="local">${t("pc")}</button>
            <button type="button" role="radio" data-value="drive">Drive</button>
          </div>
          <div class="row"><button type="button" class="ghost">${t("cancel")}</button><button type="button" class="primary">${t("download")}</button></div>
        </div>
      </div>`;
    ui = {
      wrap: root.querySelector(".wrap"),
      button: root.querySelector(".pill"),
      label: root.querySelector(".label"),
      panel: root.querySelector(".panel"),
      input: root.querySelector("input"),
      hint: root.querySelector(".hint"),
      send: root.querySelector(".primary"),
      where: root.querySelector(".where"),
      cancel: root.querySelector(".ghost"),
    };
    ui.wrap.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    ui.wrap.addEventListener("mouseleave", scheduleHide);
    ui.button.addEventListener("click", onPillClick, true);
    ui.send.addEventListener("click", (e) => { e.stopPropagation(); submit(); }, true);
    for (const b of ui.where.querySelectorAll("button")) {
      b.addEventListener("click", (e) => { e.stopPropagation(); setWhere(b.dataset.value); ui.input.focus(); }, true);
    }
    ui.cancel.addEventListener("click", (e) => { e.stopPropagation(); closePanel(); }, true);
    // Panel içindeki tıklamalar oynatıcıyı duraklatmasın.
    ui.panel.addEventListener("mousedown", (e) => e.stopPropagation(), true);
    document.documentElement.appendChild(host);
  }

  function setState(state, text) {
    ui.button.classList.remove("ok", "err", "busy");
    if (state) ui.button.classList.add(state);
    ui.button.querySelector(".dot").innerHTML = state === "ok" ? ICON_OK : state === "err" ? ICON_ERR : ICON_DOWN;
    ui.label.textContent = text;
  }

  function place(video) {
    const r = video.getBoundingClientRect();
    const top = Math.max(8, r.top + 12);
    const right = Math.min(window.innerWidth - 8, r.right - 12);
    ui.wrap.style.top = `${top}px`;
    ui.wrap.style.left = `${right}px`;
    ui.wrap.style.translate = "-100% 0";
  }

  function show(video) {
    ensureHost();
    clearTimeout(hideTimer);
    if (currentVideo !== video && !busy && !panelOpen) setState(null, t("download"));
    if (!panelOpen) currentVideo = video;
    place(currentVideo);
    ui.wrap.classList.add("show");
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (busy || panelOpen || !host) return;
      ui.wrap.classList.remove("show");
      currentVideo = null;
    }, HIDE_DELAY);
  }

  function usable(video) {
    const r = video.getBoundingClientRect();
    return r.width >= MIN_W && r.height >= MIN_H && getComputedStyle(video).visibility !== "hidden";
  }

  function videoAt(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.tagName === "VIDEO" && usable(el)) return el;
      if (el === host) return currentVideo;
    }
    return null;
  }

  document.addEventListener("mousemove", (event) => {
    if (rafPending) return;
    rafPending = true;
    const { clientX, clientY } = event;
    requestAnimationFrame(() => {
      rafPending = false;
      if (panelOpen) return;
      const video = videoAt(clientX, clientY);
      if (video) show(video);
      else if (currentVideo) scheduleHide();
    });
  }, { passive: true, capture: true });

  window.addEventListener("scroll", () => currentVideo && ui && place(currentVideo), { passive: true, capture: true });
  window.addEventListener("resize", () => currentVideo && ui && place(currentVideo), { passive: true });

  // Ad yazılırken tuşlar sayfadaki oynatıcıya (YouTube'da k, f, boşluk…) gitmesin. Varsayılan
  // eylem engellenmediği için yazı alana girer; yalnız sayfanın dinleyicileri tetiklenmez.
  for (const type of ["keydown", "keypress", "keyup"]) {
    window.addEventListener(type, (event) => {
      if (!panelOpen) return;
      event.stopImmediatePropagation();
      if (type !== "keydown") return;
      if (event.key === "Enter") { event.preventDefault(); submit(); }
      if (event.key === "Escape") { event.preventDefault(); closePanel(); }
    }, true);
  }

  // Panel dışına tıklanınca kapat.
  document.addEventListener("mousedown", (event) => {
    if (panelOpen && event.target !== host) closePanel();
  }, true);

  async function onPillClick(event) {
    event.preventDefault();
    event.stopPropagation();
    if (busy || !currentVideo) return;
    if (panelOpen) { submit(); return; }
    suggestion = { name: document.title || "", series: false };
    try {
      suggestion = (await chrome.runtime.sendMessage({ type: "SUGGEST_NAME" })) || suggestion;
    } catch {
      // eklenti yeniden yüklendiyse sayfa başlığıyla devam
    }
    if (event.shiftKey) {
      target = suggestion.target === "drive" ? "drive" : "local";
      send(suggestion.series ? suggestion.name : "");
      return;
    }
    openPanel(suggestion);
  }

  let target = "local";
  function setWhere(value) {
    target = value === "drive" ? "drive" : "local";
    for (const b of ui.where.querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.value === target));
  }

  function openPanel(suggestion) {
    panelOpen = true;
    setWhere(suggestion.target);
    clearTimeout(hideTimer);
    ui.input.value = suggestion.name || "";
    ui.hint.textContent = suggestion.series
      ? t("seriesHint")
      : t("enterHint");
    ui.hint.classList.toggle("series", Boolean(suggestion.series));
    ui.panel.classList.add("open");
    ui.input.focus({ preventScroll: true });
    ui.input.select();
  }

  function closePanel() {
    panelOpen = false;
    if (ui) ui.panel.classList.remove("open");
    scheduleHide();
  }

  function submit() {
    if (!panelOpen) return;
    const typed = ui.input.value.trim();
    panelOpen = false;
    ui.panel.classList.remove("open");
    // Öneriye dokunulmadıysa ve seri önerisi değilse ad gönderilmez: uygulama videonun kendi
    // başlığını kullanır (YouTube'da "… - YouTube" gibi sekme ekleri dosya adına girmesin).
    const untouched = typed === (suggestion.name || "").trim();
    send(untouched && !suggestion.series ? "" : typed, untouched ? typed : "");
  }

  function posterOf(video) {
    const og = document.querySelector("meta[property='og:image']")?.content || "";
    const candidate = video?.poster || og;
    return /^https?:/.test(candidate) ? candidate : "";
  }

  async function send(fileName, suggested = "") {
    if (busy || !currentVideo) return;
    busy = true;
    setState("busy", t("sending"));
    const src = currentVideo.currentSrc || currentVideo.src || "";
    let result;
    try {
      result = await chrome.runtime.sendMessage({
        type: "SEND_FROM_PAGE",
        frameUrl: location.href,
        title: document.title,
        fileName,
        suggested,
        startNow: true,
        target,
        resetAt: loadStarts.get(currentVideo) || 0,
        poster: posterOf(currentVideo),
        videoSrc: src.startsWith("blob:") ? "" : src,
      });
    } catch {
      result = { ok: false, error: t("reloaded") };
    }
    if (result && result.ok) {
      setState("ok", t("sent"));
    } else {
      setState("err", (result && result.error && result.error.length < 48) ? result.error : t("appFailed"));
    }
    setTimeout(() => {
      busy = false;
      setState(null, t("download"));
      scheduleHide();
    }, 2200);
  }

  // Sayfa içindeki açık medya adreslerini (og:video, <video src>) arka plana bildir.
  function reportPageMedia() {
    const urls = new Set();
    document.querySelectorAll(
      "meta[property='og:video'],meta[property='og:video:url'],meta[property='og:video:secure_url']"
    ).forEach((m) => m.content && urls.add(m.content));
    document.querySelectorAll("video[src],video source[src]").forEach((v) => {
      const s = v.src || "";
      if (s && !s.startsWith("blob:")) urls.add(s);
    });
    if (/(^|\.)facebook\.com$/.test(location.hostname)) collectFacebook(urls);
    if (urls.size) {
      chrome.runtime.sendMessage({ type: "PAGE_MEDIA", urls: [...urls], frameUrl: location.href }).catch(() => {});
    }
  }

  // Facebook akıştaki videoları MSE ile oynatır; sesli tam dosya adresleri sayfa verisinde gömülüdür.
  const FB_FIELDS = /"(?:browser_native_hd_url|browser_native_sd_url|playable_url_quality_hd|playable_url|hd_src|sd_src)"\s*:\s*"([^"]+)"/g;
  function collectFacebook(urls) {
    for (const script of document.scripts) {
      const text = script.textContent || "";
      if (!text.includes("playable_url") && !text.includes("browser_native")) continue;
      for (const match of text.slice(0, 2_000_000).matchAll(FB_FIELDS)) {
        try {
          urls.add(JSON.parse(`"${match[1]}"`));
        } catch {
          // kaçışı bozuk adres: atla
        }
      }
    }
  }

  reportPageMedia();
  document.addEventListener("play", reportPageMedia, true);

  // Her <video> öğesinin en son kaynak yüklemeye başladığı an (bölüm değişimi). Tıklamada yalnız
  // tıklanan videonunki gönderilir; sayfadaki reklam ya da önizleme videoları karışmaz.
  document.addEventListener("loadstart", (event) => {
    if (event.target?.tagName === "VIDEO") loadStarts.set(event.target, Date.now());
  }, true);

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "PING_VIDEO_INDIRICI") {
      sendResponse({ ok: true, videos: document.querySelectorAll("video").length });
      return true;
    }
    return false;
  });
})();
