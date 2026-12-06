// Video İndirici — arka plan: ağdan video yakalama ve uygulamaya gönderme.

const APP_URL = "http://127.0.0.1:47613";
const MAX_ITEMS = 40;
const MIN_FILE_BYTES = 1.5 * 1024 * 1024;   // daha küçük tekil dosyalar: önizleme/reklam
const MIN_XHR_FILE_BYTES = 8 * 1024 * 1024; // XHR ile gelen video/mp4 çoğunlukla MSE parçasıdır
const SEGMENT_PATH = /\.(ts|m4s|aac|m4a|vtt|webvtt|srt|key)$/i;
const SEGMENT_NAME = /(?:^|[\/_.-])(seg|segment|chunk|frag|fragment|part)[-_]?\d+/i;
const SKIP_HOSTS = /(^|\.)googlevideo\.com$|(^|\.)doubleclick\.net$|(^|\.)googlesyndication\.com$/i;
const FILE_EXT = /\.(mp4|webm|mkv|mov|m4v|flv|avi)$/i;

// --- Saklama: service worker uykuya dalınca bellek silinir, bu yüzden session storage ---
const key = (tabId) => `tab:${tabId}`;

async function getItems(tabId) {
  const data = await chrome.storage.session.get(key(tabId));
  return data[key(tabId)] || [];
}

async function setItems(tabId, items) {
  await chrome.storage.session.set({ [key(tabId)]: items });
  updateBadge(tabId, items.length);
}

let writeChain = Promise.resolve();
function addItem(tabId, item) {
  // Yazmaları sıraya koy; aynı anda gelen yanıtlar birbirini ezmesin.
  writeChain = writeChain.then(async () => {
    const items = await getItems(tabId);
    const norm = normalize(item.url);
    const existing = items.find((x) => normalize(x.url) === norm);
    if (existing) {
      if ((item.size || 0) > (existing.size || 0)) {
        existing.size = item.size;
        await setItems(tabId, items);
      }
      return;
    }
    item.order = items.length;
    items.push(item);
    items.sort((a, b) => rank(b) - rank(a));
    await setItems(tabId, items.slice(0, MAX_ITEMS));
  }).catch(() => {});
  return writeChain;
}

function rank(item) {
  let score = 0;
  if (item.kind === "hls") score = 3000 - item.order * 10; // ilk görülen m3u8 genelde ana liste
  else if (item.kind === "dash") score = 2900 - item.order * 10;
  else score = 1000 + Math.min(900, (item.size || 0) / (1024 * 1024)) + heightOf(item.quality);
  return score;
}

function heightOf(quality) {
  const m = String(quality || "").match(/(\d{3,4})p/);
  return m ? Number(m[1]) / 10 : 0;
}

function normalize(url) {
  return url.replace(/([?&])(bytestart|byteend|range|rn|rbuf|_nc_range)=[^&]*/gi, "$1").replace(/[?&]+$/, "");
}

function header(headers, name) {
  const h = (headers || []).find((x) => x.name.toLowerCase() === name);
  return h ? h.value : "";
}

function classify(details) {
  let u;
  try {
    u = new URL(details.url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || SKIP_HOSTS.test(u.hostname)) return null;
  const path = u.pathname;
  if (SEGMENT_PATH.test(path) || /init\.mp4$/i.test(path)) return null;

  const ct = header(details.responseHeaders, "content-type").toLowerCase();
  if (ct.includes("mpegurl") || /\.m3u8$/i.test(path)) return { kind: "hls" };
  if (ct.includes("dash+xml") || /\.mpd$/i.test(path)) return { kind: "dash" };

  const isVideoType = ct.startsWith("video/");
  if (!isVideoType && !FILE_EXT.test(path)) return null;
  if (SEGMENT_NAME.test(path) || /[?&](range|bytestart)=/i.test(u.search)) return null;

  const range = header(details.responseHeaders, "content-range").match(/\/(\d+)\s*$/);
  const size = range ? Number(range[1]) : Number(header(details.responseHeaders, "content-length")) || 0;
  const minimum = details.type === "media" ? MIN_FILE_BYTES : MIN_XHR_FILE_BYTES;
  if (size && size < minimum) return null;
  if (!size && details.type !== "media") return null;
  return { kind: "file", size, mime: ct.split(";")[0] };
}

// CDN'ler çoğu zaman isteği yapan çerçevenin Referer'ını kontrol eder; gerçek değeri sakla.
const refererByRequest = new Map();
chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const ref = header(details.requestHeaders, "referer");
    if (ref) {
      refererByRequest.set(details.requestId, ref);
      if (refererByRequest.size > 500) refererByRequest.delete(refererByRequest.keys().next().value);
    }
  },
  { urls: ["<all_urls>"], types: ["media", "xmlhttprequest", "other", "object"] },
  ["requestHeaders", "extraHeaders"]
);

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    const referer = refererByRequest.get(details.requestId)
      || (details.initiator && details.initiator !== "null" ? `${details.initiator}/` : "");
    refererByRequest.delete(details.requestId);
    if (details.tabId < 0 || details.statusCode >= 400) return;
    const found = classify(details);
    if (!found) return;
    addItem(details.tabId, {
      url: details.url,
      kind: found.kind,
      size: found.size || 0,
      mime: found.mime || "",
      quality: inferQuality(details.url),
      frameId: details.frameId,
      referer,
      at: Date.now(),
    });
  },
  { urls: ["<all_urls>"], types: ["media", "xmlhttprequest", "other", "object"] },
  ["responseHeaders"]
);

function pageKey(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname + u.search; // # ve küçük durum değişiklikleri yeni sayfa sayılmaz
  } catch {
    return url;
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const locKey = `loc:${tabId}`;
  const now = pageKey(changeInfo.url);
  const before = (await chrome.storage.session.get(locKey))[locKey];
  if (before === now) return;
  await chrome.storage.session.set({ [locKey]: now });
  if (before !== undefined) {
    // Gerçekten başka sayfaya geçildi: eski yakalananları temizle. Yazma sırasına girer ki
    // o an işlenen bir yanıt eski listeyi geri yazamasın.
    writeChain = writeChain.then(async () => {
      await chrome.storage.session.remove(key(tabId));
      updateBadge(tabId, 0);
    }).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove([key(tabId), `loc:${tabId}`]));

// --- Uygulamaya gönderme ---------------------------------------------------
async function collectCookies(urls) {
  const seen = new Map();
  for (const url of urls) {
    if (!url || !/^https?:/.test(url)) continue;
    try {
      for (const c of await chrome.cookies.getAll({ url })) {
        seen.set(`${c.domain}|${c.path}|${c.name}`, {
          name: c.name, value: c.value, domain: c.domain, path: c.path,
          secure: c.secure, hostOnly: c.hostOnly, expirationDate: c.expirationDate || 0,
        });
      }
    } catch {
      // izin yoksa ya da adres geçersizse atla
    }
  }
  return [...seen.values()];
}

async function postJob(payload) {
  const res = await fetch(`${APP_URL}/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

async function appRunning() {
  try {
    const res = await fetch(`${APP_URL}/ping`, { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

async function launchApp() {
  // "Uygulama açılsın mı?" sorusu sekmeye bağlıdır; arka plandaki sekmede görünmez.
  const tab = await chrome.tabs.create({ url: "videoindirici://start", active: true });
  return tab.id;
}

async function sendToApp({ pageUrl, mediaUrl, referer, mediaReferer, title, preferMedia }) {
  const payload = {
    preferMedia: Boolean(preferMedia),
    pageUrl: pageUrl || "",
    mediaUrl: mediaUrl || "",
    referer: referer || pageUrl || "",
    mediaReferer: mediaReferer || "",
    title: title || "",
    userAgent: navigator.userAgent,
    cookies: await collectCookies([pageUrl, mediaUrl, referer]),
  };
  try {
    await postJob(payload);
    return { ok: true };
  } catch {
    // Uygulama kapalı: protokolle aç, dinleyici ayağa kalkana dek bekle.
  }
  const launcherTab = await launchApp();
  const closeLauncher = () => chrome.tabs.remove(launcherTab).catch(() => {});
  // Tek dosyalık exe'nin açılması ve tarayıcının "uygulama açılsın mı?" sorusu zaman alır.
  for (let i = 0; i < 120; i += 1) {
    await new Promise((r) => setTimeout(r, 500));
    chrome.runtime.getPlatformInfo(() => {}); // service worker uykuya dalmasın
    if (await appRunning()) {
      closeLauncher();
      try {
        await postJob(payload);
        return { ok: true, launched: true };
      } catch {
        break;
      }
    }
  }
  closeLauncher();
  return { ok: false, error: "Uygulama açılamadı. Video İndirici'yi başlatıp tekrar deneyin." };
}

async function bestCandidate(tabId, frameId) {
  const items = await getItems(tabId);
  if (!items.length) return null;
  const sameFrame = items.filter((x) => x.frameId === frameId);
  return sameFrame[0] || items[0];
}

async function frameUrlOf(tabId, frameId) {
  if (!frameId) return "";
  try {
    const frame = await chrome.webNavigation.getFrame({ tabId, frameId });
    return frame && /^https?:/.test(frame.url) ? frame.url : "";
  } catch {
    return "";
  }
}

function isDirectMedia(url) {
  return /^https?:/.test(url || "") && (FILE_EXT.test(url.split("?")[0]) || /\.(m3u8|mpd)(\?|$)/i.test(url));
}

// Sayfadaki düğmeden gelen istek: hangi adreslerin gönderileceğine burada karar verilir.
async function sendFromPage(sender, msg) {
  const tab = sender.tab;
  const inFrame = sender.frameId !== 0;
  const candidate = await bestCandidate(tab.id, sender.frameId);
  const direct = isDirectMedia(msg.videoSrc);
  return sendToApp({
    // iframe içindeki oynatıcı (ör. gömülü YouTube/Vimeo) kendi sayfasıyla daha iyi indirilir;
    // gömülü oynatıcılar da genelde üst sayfayı Referer olarak bekler.
    pageUrl: inFrame ? msg.frameUrl : tab.url,
    referer: tab.url,
    mediaUrl: direct ? msg.videoSrc : (candidate ? candidate.url : ""),
    mediaReferer: direct ? msg.frameUrl : (candidate ? candidate.referer : ""),
    title: tab.title || msg.title,
  });
}

// Açılır penceredeki tek bir yakalanan medya ya da sayfanın tamamı.
async function sendFromPopup(msg) {
  const tab = await chrome.tabs.get(msg.tabId);
  const items = await getItems(tab.id);
  const item = msg.url ? items.find((x) => x.url === msg.url) : await bestCandidate(tab.id, 0);
  const frameUrl = item ? await frameUrlOf(tab.id, item.frameId) : "";
  return sendToApp({
    pageUrl: (msg.url && frameUrl) || tab.url,
    referer: tab.url,
    mediaUrl: item ? item.url : "",
    mediaReferer: item ? item.referer : "",
    title: tab.title,
    preferMedia: Boolean(msg.url), // kullanıcı listeden belirli bir akışı seçti
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "SEND_FROM_PAGE" && sender.tab) {
    sendFromPage(sender, msg).then(sendResponse);
    return true;
  }
  if (msg.type === "SEND_FROM_POPUP") {
    sendFromPopup(msg).then(sendResponse);
    return true;
  }
  if (msg.type === "GET_TAB_MEDIA") {
    getItems(msg.tabId).then((items) => sendResponse({ items }));
    return true;
  }
  if (msg.type === "APP_STATUS") {
    appRunning().then((running) => sendResponse({ running }));
    return true;
  }
  if (msg.type === "PAGE_MEDIA" && sender.tab) {
    for (const url of msg.urls || []) {
      if (isDirectMedia(url)) {
        addItem(sender.tab.id, {
          url, kind: /\.m3u8/i.test(url) ? "hls" : /\.mpd/i.test(url) ? "dash" : "file",
          size: 0, mime: "", quality: inferQuality(url),
          frameId: sender.frameId, referer: msg.frameUrl || "", at: Date.now(),
        });
      }
    }
    sendResponse({ ok: true });
    return true;
  }
  return false;
});

// --- Sağ tık menüsü ---------------------------------------------------------
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "vi-send",
      title: "Video İndirici ile indir",
      contexts: ["page", "video", "link", "frame"],
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "vi-send" || !tab) return;
  const target = info.srcUrl || info.linkUrl || "";
  const candidate = await bestCandidate(tab.id, info.frameId || 0);
  const direct = isDirectMedia(target);
  const result = await sendToApp({
    pageUrl: info.linkUrl && !isDirectMedia(info.linkUrl) ? info.linkUrl : (info.frameUrl || tab.url),
    referer: tab.url,
    mediaUrl: direct ? target : (candidate ? candidate.url : ""),
    mediaReferer: direct ? (info.frameUrl || tab.url) : (candidate ? candidate.referer : ""),
    title: tab.title,
  });
  flashBadge(tab.id, result.ok);
});

// --- Rozet -------------------------------------------------------------------
function updateBadge(tabId, count) {
  chrome.action.setBadgeText({ tabId, text: count ? String(count) : "" }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#FF5A36" }).catch(() => {});
}

function flashBadge(tabId, ok) {
  chrome.action.setBadgeText({ tabId, text: ok ? "✓" : "!" }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: ok ? "#2FB879" : "#E5484D" }).catch(() => {});
  setTimeout(async () => updateBadge(tabId, (await getItems(tabId)).length), 2500);
}

function inferQuality(url) {
  let lower = url.toLowerCase();
  try {
    lower = decodeURIComponent(lower);
  } catch {
    // olduğu gibi kullan
  }
  const m = lower.match(/(?:^|[^0-9])(2160|1440|1080|720|540|480|360|240)p?(?:[^0-9]|$)/);
  return m ? `${m[1]}p` : "";
}
