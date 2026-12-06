const KIND_LABEL = { hls: "HLS akış", dash: "DASH akış", file: "Dosya" };
let activeTab = null;

document.addEventListener("DOMContentLoaded", async () => {
  [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = activeTab?.url || "";
  const web = /^https?:/.test(url);

  document.getElementById("host").textContent = web ? new URL(url).hostname.replace(/^www\./, "") : "Bu sayfa desteklenmiyor";
  const sendPage = document.getElementById("send-page");
  sendPage.disabled = !web;
  sendPage.addEventListener("click", () => send({ tabId: activeTab.id }, sendPage));

  checkApp();
  if (web) await renderMedia();
  else renderEmpty("Tarayıcının kendi sayfalarında video yakalanmaz.");
});

async function checkApp() {
  const pill = document.getElementById("app-status");
  const { running } = await chrome.runtime.sendMessage({ type: "APP_STATUS" });
  pill.textContent = running ? "Uygulama açık" : "Uygulama kapalı";
  pill.className = `pill ${running ? "on" : "off"}`;
  pill.title = running ? "" : "Gönderince uygulama otomatik açılır";
}

async function renderMedia() {
  const { items } = await chrome.runtime.sendMessage({ type: "GET_TAB_MEDIA", tabId: activeTab.id });
  const list = document.getElementById("media-list");
  list.replaceChildren();
  document.getElementById("count").textContent = items.length ? `${items.length}` : "";

  if (!items.length) {
    renderEmpty("Henüz medya yakalanmadı. Videoyu oynatın; yakalanan akışlar burada görünür.");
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
    button.className = "send";
    button.textContent = "Gönder";
    button.addEventListener("click", () => send({ tabId: activeTab.id, url: item.url }, button));

    row.append(info, button);
    list.append(row);
  }
}

function renderEmpty(text) {
  const list = document.getElementById("media-list");
  const empty = document.createElement("div");
  empty.className = "empty";
  empty.textContent = text;
  list.replaceChildren(empty);
}

async function send(request, button) {
  const feedback = document.getElementById("feedback");
  const original = button.innerHTML;
  button.disabled = true;
  feedback.className = "feedback";
  feedback.textContent = "Uygulamaya gönderiliyor…";
  const result = await chrome.runtime.sendMessage({ type: "SEND_FROM_POPUP", ...request });
  button.disabled = false;
  button.innerHTML = original;
  if (result?.ok) {
    feedback.className = "feedback ok";
    feedback.textContent = result.launched ? "Uygulama açıldı ve video gönderildi." : "Video uygulamaya gönderildi.";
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
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}
