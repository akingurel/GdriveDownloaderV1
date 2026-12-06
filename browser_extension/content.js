// Video İndirici — sayfa içi: videonun üstünde beliren "İndir" düğmesi.
(() => {
  if (window.__videoIndiriciV2) return;
  window.__videoIndiriciV2 = true;

  const MIN_W = 200;
  const MIN_H = 120;
  const HIDE_DELAY = 900;

  let host = null;
  let button = null;
  let label = null;
  let currentVideo = null;
  let hideTimer = null;
  let busy = false;
  let rafPending = false;

  const ICON_DOWN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m6.5 10.5 5.5 5.5 5.5-5.5"/><path d="M5 20h14"/></svg>';
  const ICON_OK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const ICON_ERR = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 7v6"/><path d="M12 17h.01"/></svg>';

  const STYLE = `
    :host { all: initial; }
    .wrap {
      position: fixed; z-index: 2147483647; top: 0; left: 0;
      opacity: 0; transform: translateY(-4px) scale(.98);
      transition: opacity .16s ease, transform .16s ease;
      pointer-events: none;
    }
    .wrap.show { opacity: 1; transform: none; pointer-events: auto; }
    button {
      display: inline-flex; align-items: center; gap: 8px;
      height: 34px; padding: 0 14px 0 6px; border-radius: 999px;
      border: 1px solid rgba(255,255,255,.16);
      background: rgba(17,18,20,.72);
      backdrop-filter: blur(14px) saturate(160%);
      -webkit-backdrop-filter: blur(14px) saturate(160%);
      color: #fff; cursor: pointer; white-space: nowrap;
      font: 600 13px/1 "Segoe UI", system-ui, -apple-system, sans-serif;
      letter-spacing: .1px;
      box-shadow: 0 8px 24px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.08);
      transition: background .15s ease, border-color .15s ease, transform .1s ease;
    }
    button:hover { background: rgba(26,28,32,.86); border-color: rgba(255,90,54,.7); }
    button:active { transform: scale(.97); }
    .dot {
      width: 24px; height: 24px; border-radius: 50%;
      display: grid; place-items: center;
      background: #FF5A36; color: #fff;
      transition: background .2s ease;
    }
    .ok .dot { background: #2FB879; }
    .err .dot { background: #E5484D; }
    .busy .dot svg { display: none; }
    .busy .dot::after {
      content: ""; width: 12px; height: 12px; border-radius: 50%;
      border: 2px solid rgba(255,255,255,.35); border-top-color: #fff;
      animation: spin .7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `;

  function ensureHost() {
    if (host && document.documentElement.contains(host)) return;
    host = document.createElement("video-indirici-ui");
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>${STYLE}</style>
      <div class="wrap"><button type="button" aria-label="Video İndirici ile indir">
        <span class="dot">${ICON_DOWN}</span><span class="label">İndir</span>
      </button></div>`;
    button = root.querySelector("button");
    label = root.querySelector(".label");
    const wrap = root.querySelector(".wrap");
    button.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    button.addEventListener("mouseleave", scheduleHide);
    button.addEventListener("click", onClick, true);
    host._wrap = wrap;
    document.documentElement.appendChild(host);
  }

  function setState(state, text) {
    button.classList.remove("ok", "err", "busy");
    if (state) button.classList.add(state);
    const dot = button.querySelector(".dot");
    dot.innerHTML = state === "ok" ? ICON_OK : state === "err" ? ICON_ERR : ICON_DOWN;
    label.textContent = text;
  }

  function place(video) {
    const r = video.getBoundingClientRect();
    const wrap = host._wrap;
    const top = Math.max(8, r.top + 12);
    const right = Math.min(window.innerWidth - 8, r.right - 12);
    wrap.style.top = `${top}px`;
    wrap.style.left = `${right}px`;
    wrap.style.translate = "-100% 0";
  }

  function show(video) {
    ensureHost();
    clearTimeout(hideTimer);
    if (currentVideo !== video && !busy) setState(null, "İndir");
    currentVideo = video;
    place(video);
    host._wrap.classList.add("show");
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (busy || !host) return;
      host._wrap.classList.remove("show");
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
      const video = videoAt(clientX, clientY);
      if (video) show(video);
      else if (currentVideo) scheduleHide();
    });
  }, { passive: true, capture: true });

  window.addEventListener("scroll", () => currentVideo && place(currentVideo), { passive: true, capture: true });
  window.addEventListener("resize", () => currentVideo && place(currentVideo), { passive: true });

  async function onClick(event) {
    event.preventDefault();
    event.stopPropagation();
    if (busy || !currentVideo) return;
    busy = true;
    setState("busy", "Gönderiliyor…");
    const src = currentVideo.currentSrc || currentVideo.src || "";
    let result;
    try {
      result = await chrome.runtime.sendMessage({
        type: "SEND_FROM_PAGE",
        frameUrl: location.href,
        title: document.title,
        videoSrc: src.startsWith("blob:") ? "" : src,
      });
    } catch {
      result = { ok: false, error: "Eklenti yeniden yüklendi; sayfayı yenileyin." };
    }
    if (result && result.ok) {
      setState("ok", "Gönderildi");
    } else {
      setState("err", (result && result.error && result.error.length < 48) ? result.error : "Uygulama açılamadı");
    }
    setTimeout(() => {
      busy = false;
      setState(null, "İndir");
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

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "PING_VIDEO_INDIRICI") {
      sendResponse({ ok: true, videos: document.querySelectorAll("video").length });
      return true;
    }
    return false;
  });
})();
