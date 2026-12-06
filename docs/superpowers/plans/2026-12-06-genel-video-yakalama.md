# Genel video yakalama + Drive hedefi — uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chrome eklentisi her sitede videoyu yakalayıp referer/çerezle birlikte yerel dinleyiciden uygulamaya verir; uygulama kuyrukla indirir, isterse diske yazmadan Drive'a akıtır.

**Architecture:** Uygulamada `bridge.py` (127.0.0.1:47613 HTTP dinleyici + tek kopya), `jobs.py` (hedef adres seçimi, yt-dlp seçenekleri, çerez dosyası, Drive akışı), `gdrive_gui.py` (yeni tema + kuyruk). Eklentide background (yakalama + gönderme), content (video üstü düğme), popup (yeniden tasarım).

**Tech Stack:** Python 3.14, customtkinter, yt-dlp, http.server, unittest; Chrome MV3; rclone + ffmpeg (Drive).

**Spec:** `docs/superpowers/specs/2026-12-06-genel-video-yakalama-design.md`

## Global Constraints

- Port `47613`, yalnız `127.0.0.1`. Kabul: `Origin` `chrome-extension://` ile başlar **veya** `X-Token` == config jetonu; `Content-Type: application/json` zorunlu.
- Config: `%APPDATA%\VideoIndirici\config.json` (`token`, `rclone_remote`="gdrive", `last_target`).
- Çerez/başlık geçmişe, loga, komut satırına yazılmaz; geçici çerez dosyası iş bitince silinir.
- Yeni pip bağımlılığı yok (customtkinter/yt-dlp zaten bağımlılık).
- Görünen metinler Türkçe karakterli; vurgu `#FF5A36`, koyu grafit yüzeyler.

## Review Focus

- Uygulama kapalıyken eklentiden gönderim → protokolle açılır, yeniden deneme işi teslim eder (elle test).
- Aynı videonun range/segment varyantları listeyi şişirmemeli → `isSegment`/normalize testleri (JS, elle).
- Başlıkta `/ \ : * ? " < > |` olan Drive hedefi → `safe_name` testi.
- Bozuk JSON / büyük gövde → 400/413, sunucu ayakta kalır → `test_bridge`.
- rclone yokken Drive seçimi → net Türkçe hata, çökme yok → `test_jobs`.

---

### Task 1: bridge.py — dinleyici, yetki, tek kopya

**Files:** Create `bridge.py`, `tests/test_bridge.py`

**Interfaces — Produces:**
- `load_config() -> dict`, `save_config(cfg: dict) -> None`
- `is_authorized(headers: Mapping[str,str], token: str) -> bool`
- `start_server(on_job: Callable[[dict], None], token: str, port=47613) -> ThreadingHTTPServer | None` (port doluysa None)
- `forward_to_running(payload: dict, token: str, port=47613) -> bool`

- [ ] Test: `is_authorized` — extension Origin ✓, `https://evil.com` ✗, Origin yok + doğru token ✓, yanlış token ✗.
- [ ] Test: gerçek sunucu (port 0'a yakın boş port) — `/ping` 200; geçerli POST `on_job` çağrılır; bozuk JSON 400; 2 MB+ gövde 413; Origin evil 403.
- [ ] Uygula; `python -m unittest tests.test_bridge` PASS.

### Task 2: jobs.py — hedef seçimi, yt-dlp seçenekleri, Drive akışı

**Files:** Create `jobs.py`, `tests/test_jobs.py`

**Interfaces — Produces:**
- `@dataclass Job(page_url, media_url, referer, user_agent, title, cookies, target="local", format_choice=None)`
- `job_from_payload(p: dict) -> Job`
- `has_specific_extractor(url: str) -> bool` (Generic hariç)
- `pick_url(job) -> str` (spec: özel extractor → sayfa; değilse media; değilse sayfa)
- `write_cookie_file(cookies) -> str | None` (Netscape biçimi, temp)
- `build_ydl_opts(job, folder, hook) -> (opts, cleanup)`
- `safe_name(title, ext) -> str`
- `drive_file_id(url) -> str | None`
- `rclone_path() -> str | None`, `remote_ready(remote) -> bool`
- `stream_to_drive(job, remote, on_progress, cancel_event) -> str` (Drive yolu döner, hata `JobError`)

- [ ] Test: `pick_url` — youtube sayfa+media → sayfa; `https://ornek-site.test/izle` + m3u8 → m3u8; media yok → sayfa.
- [ ] Test: `write_cookie_file` satır biçimi (`.ornek.com\tTRUE\t/\tTRUE\t<exp>\tad\tdeger`), host-only alan `FALSE`.
- [ ] Test: `build_ydl_opts` Referer/User-Agent `http_headers`'ta, `cookiefile` var, cleanup dosyayı siler.
- [ ] Test: `safe_name('a/b:c?', 'mkv') == 'a_b_c_.mkv'`; `drive_file_id` `/file/d/<id>/view` ve `?id=` biçimleri.
- [ ] Test: `rclone_path` None iken `stream_to_drive` `JobError` Türkçe mesajla.
- [ ] Uygula; `python -m unittest discover tests` PASS.

### Task 3: gdrive_gui.py — tema, kuyruk, köprü, Drive seçimi

**Files:** Modify `gdrive_gui.py`

- Koyu özel palet, marka şeridi, büyük adres alanı, hedef segmenti (Bilgisayar / Google Drive), "Drive'a bağlan" düğmesi, kuyruk kartları (başlık, kaynak çipi, ince ilerleme, hız/durum), geçmiş.
- Açılışta tek kopya: `forward_to_running` başarılıysa çık; değilse `start_server`.
- Gelen iş → `after(0)` ile pencere öne, adres + bağlam yüklenir, formatlar getirilir.
- İndir → kuyruğa; tek işçi thread sırayla işler; arayüz kilitlenmez.
- [ ] Elle: uygulama açılır, YouTube adresiyle yerel indirme kuyrukta biter; ikinci kopya argv'yi ilkine iletir.

### Task 4: Eklenti — yakalama, gönderme, video üstü düğme, popup

**Files:** Modify `browser_extension/{manifest.json,background.js,content.js,popup.html,popup.css,popup.js}`

- manifest: `cookies` izni, `all_frames: true`, sürüm 2.0.0; `notifications` kalır (yalnız hata).
- background: `onHeadersReceived` Content-Type yakalama + segment eleme; `sendToApp({pageUrl, mediaUrl, title})` → çerez topla → POST → başarısızsa `videoindirici://start` + 10 sn yeniden deneme. Otomatik bildirim/popup açma kaldırılır.
- content: Shadow DOM'lu buzlu cam "İndir" hapı her uygun `<video>` üstünde; eski sabit panel ve hızlı düğme silinir.
- popup: yeni palet, "Bu sayfayı indir" her http(s) sayfasında, medya kartları.
- [ ] Elle: hls.js demo sayfasında m3u8 yakalanır, düğme uygulamaya iş düşürür.

### Task 5: Paketleme ve README

- [ ] `GDriveIndirici.spec` yeni modülleri otomatik alır (import); `python -m PyInstaller GDriveIndirici.spec` ile `dist/VideoIndirici.exe`.
- [ ] README: eklenti kurulumu, Drive kurulumu (rclone), sınırlar (DRM).
