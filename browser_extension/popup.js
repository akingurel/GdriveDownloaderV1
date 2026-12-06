const KIND_LABEL = { hls: "HLS akış", dash: "DASH akış", file: "Dosya" };
let activeTab = null;
let suggestion = { name: "", series: false };
let poster = "";
let target = "local";

function setWhere(value) {
  target = value === "drive" ? "drive" : "local";
  for (const b of $("where").querySelectorAll("button")) b.setAttribute("aria-checked", String(b.dataset.value === target));
}

const $ = (id) => document.getElementById(id);

document.addEventListener("DOMContentLoaded", async () => {
  // ?tab=<kimlik> yalnız eklentinin kendi sayfasından açılabilir; tasarım/test için belirli sekmeyi gösterir.
  const forced = Number(new URLSearchParams(location.search).get("tab"));
  [activeTab] = forced ? [await chrome.tabs.get(forced)] : await chrome.tabs.query({ active: true, currentWindow: true });
  const url = activeTab?.url || "";
  const web = /^https?:/.test(url);

  $("host").textContent = web ? new URL(url).hostname.replace(/^www\./, "") : "Bu sayfa desteklenmiyor";
  $("page-title").textContent = web ? (activeTab.title || "") : "Tarayıcının kendi sayfalarında video yakalanmaz.";
  $("send-page").disabled = !web;
  $("send-form").addEventListener("submit", (e) => { e.preventDefault(); sendPage(); });
  for (const b of $("where").querySelectorAll("button")) b.addEventListener("click", () => setWhere(b.dataset.value));
  setWhere("local");

  checkApp();
  if (!web) { renderEmpty("Bir video sayfası açınca yakalanan akışlar burada görünür."); return; }
  loadSuggestion();
  loadPoster();
  renderMedia();
});

async function checkApp() {
  const pill = $("app-status");
  const { running } = await chrome.runtime.sendMessage({ type: "APP_STATUS" });
  pill.textContent = running ? "Uygulama açık" : "Uygulama kapalı";
  pill.className = `pill ${running ? "on" : "off"}`;
  pill.title = running ? "" : "Gönderince uygulama kendiliğinden açılır";
}

async function loadSuggestion() {
  suggestion = (await chrome.runtime.sendMessage({ type: "SUGGEST_FOR_TAB", tabId: activeTab.id })) || { name: activeTab.title || "", series: false };
  setWhere(suggestion.target);
  const input = $("name");
  input.value = suggestion.name || "";
  $("hint").textContent = suggestion.series ? "Aynı seriden: numarayı bir artırdım." : "Boş bırakırsan videonun kendi adı kullanılır.";
  $("hint").classList.toggle("series", Boolean(suggestion.series));
  input.focus();
  input.select();
}

// Sayfadaki videonun posteri ya da paylaşım görseli: popup'ın arka planına ve küçük kapağa.
async function loadPoster() {
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      func: () => {
        const videos = [...document.querySelectorAll("video")].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
        const candidate = videos[0]?.poster || document.querySelector("meta[property='og:image']")?.content || "";
        return /^https?:/.test(candidate) ? candidate : "";
      },
    });
    poster = result?.result || "";
  } catch {
    poster = "";
  }
  if (!poster) return;
  const image = new Image();
  image.onload = () => {
    const css = `url("${poster.replace(/["\\]/g, "")}")`;
    $("poster").style.backgroundImage = css;
    $("poster").classList.add("has-image");
    $("ambient").style.backgroundImage = css;
    $("ambient").classList.add("has-image");
  };
  image.src = poster;
}

function chosenName() {
  const typed = $("name").value.trim();
  const untouched = typed === (suggestion.name || "").trim();
  // Öneriye dokunulmadıysa ve seri önerisi değilse ad gönderme: uygulama videonun kendi adını kullanır.
  return { fileName: untouched && !suggestion.series ? "" : typed, suggested: untouched ? typed : "" };
}

async function renderMedia() {
  const { items } = await chrome.runtime.sendMessage({ type: "GET_TAB_MEDIA", tabId: activeTab.id });
  const list = $("media-list");
  list.replaceChildren();
  $("count").textContent = items.length ? `${items.length}` : "";

  if (!items.length) {
    renderEmpty("Henüz akış yakalanmadı. Videoyu oynat; yakalananlar burada görünür.");
    return;
  }

  for (const item of items) {
    const row = document.createElement("div");
    row.className = "item";

    const info = document.createElement("div");
    const badges = document.createElement("div");
    badges.className = "badges";
    badges.append(badge(KIND_LABEL[item.kind] || "Medya", "kind"));
    if (item.quality) badges.append(badge(item.quality));
    if (item.size) badges.append(badge(formatSize(item.size)));
    const ext = extension(item.url);
    if (ext && item.kind === "file") badges.append(badge(ext));

    const urlLine = document.createElement("div");
    urlLine.className = "url";
    urlLine.textContent = shortUrl(item.url);
    urlLine.title = item.url;
    info.append(badges, urlLine);

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "İndir";
    button.addEventListener("click", () => send({ tabId: activeTab.id, url: item.url, ...chosenName() }, button));

    row.append(info, button);
    list.append(row);
  }
}

function sendPage() {
  send({ tabId: activeTab.id, ...chosenName() }, $("send-page"));
}

function renderEmpty(text) {
  const empty = document.createElement("div");
  empty.className = "empty";
  empty.textContent = text;
  $("media-list").replaceChildren(empty);
}

async function send(request, button) {
  const feedback = $("feedback");
  button.disabled = true;
  feedback.className = "feedback";
  feedback.textContent = "Uygulamaya gönderiliyor…";
  const result = await chrome.runtime.sendMessage({ type: "SEND_FROM_POPUP", startNow: true, poster, target, ...request });
  button.disabled = false;
  if (result?.ok) {
    feedback.className = "feedback ok";
    feedback.textContent = result.launched ? "Uygulama açıldı, indirme başladı." : "İndirme başladı.";
    checkApp();
  } else {
    feedback.className = "feedback err";
    feedback.textContent = result?.error || "Gönderilemedi.";
  }
}

function badge(text, extra = "") {
  const span = document.createElement("span");
  span.className = `badge ${extra}`.trim();
  span.textContent = text;
  return span;
}

function extension(url) {
  const m = url.split("?")[0].match(/\.([a-z0-9]{2,4})$/i);
  return m ? m[1].toUpperCase() : "";
}

function shortUrl(url) {
  try {
    const u = new URL(url);
    const file = u.pathname.split("/").filter(Boolean).pop() || "";
    return `${u.hostname} › ${decodeURIComponent(file).slice(0, 60)}`;
  } catch {
    return url;
  }
}

function formatSize(bytes) {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1).replace(".", ",")} GB` : `${mb.toFixed(mb >= 100 ? 0 : 1).replace(".", ",")} MB`;
}
