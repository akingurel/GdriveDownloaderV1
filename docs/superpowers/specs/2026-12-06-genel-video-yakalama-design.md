# Genel video yakalama (IDM tarzı) — tasarım

Tarih: 2026-12-06 · Durum: onay bekliyor

## Amaç

Video İndirici yalnız Drive/YouTube/Facebook'a odaklı. Hedef: Chrome'da hangi sitede olursa olsun oynayan videoyu yakalamak, videonun üstünde "İndir" düğmesi göstermek ve tek tıkla masaüstü uygulamasına, gerekli referer/çerezlerle birlikte göndermek. Kullanım kişisel; eklenti paketlenmemiş yüklenir, mağaza kuralları kapsam dışı.

## Hedefler

- Site listesine bağlı olmadan her http(s) sayfasında çalışmak (iframe içindeki oynatıcılar dahil).
- Ağ trafiğini içerik türüne göre yakalamak; HLS/DASH manifestlerini ve doğrudan dosyaları bulmak, segment parçalarını elemek.
- Videonun üstünde, fareyle gelince beliren "İndir" düğmesi.
- Yakalanan bağlantının uygulamada 403'e düşmemesi: referer, user-agent ve ilgili çerezler uygulamaya gider.
- Tek pencere: uygulama açıksa yeni iş aynı pencereye düşer, indirmeler kuyrukta sırayla yürür, arayüz kilitlenmez.

## Hedef dışı

- DRM'li platformlar (Netflix, Disney+, Exxen, BluTV vb.). Yakalanan şifreli akış indirilmez; denenmez.
- Firefox/Edge'e özel uyarlama (Edge Chromium olduğu için muhtemelen çalışır, test edilmez).
- Mağaza yayını, kurulum sihirbazı, yerelleştirme.

## Başarısızlık sayılacaklar

- Her sayfada beliren, kullanıcıyı rahatsız eden sabit panel/bildirim (bugünkü "Video bulundu" paneli ve her sekmede bildirim kaldırılır).
- Uzaktaki bir web sayfasının yerel dinleyiciye iş atabilmesi.
- Çerezlerin komut satırına, kayıt defterine veya geçmiş dosyasına düşmesi.

## Yaklaşımlar

| | Nasıl | Artı | Eksi |
|---|---|---|---|
| A | `videoindirici://` URL'sine referer/başlık eklemek | En az değişiklik | Çerez gönderilemez, her tıklama yeni pencere |
| B | Native messaging aracı | Resmi kanal, çerez güvenli | Ek host programı, kayıt defteri, sabit eklenti kimliği |
| **C (seçilen)** | Uygulamada `127.0.0.1` dinleyicisi, eklenti oraya JSON POST eder | Çerez güvenli, tek pencere + kuyruk kendiliğinden | Uygulamaya küçük HTTP sunucusu |

Akın C'yi seçti (2026-12-06).

## Tasarım

### Yerel dinleyici (uygulama)

- `ThreadingHTTPServer`, `127.0.0.1:47613`, ayrı thread.
- `GET /ping` → `{"app": "videoindirici", "version": ...}`.
- `POST /download`, gövde JSON:
  `{pageUrl, mediaUrl?, referer, userAgent, title, cookies: [{name,value,domain,path,secure,expirationDate}]}`
- Yetki: istek ya `Origin: chrome-extension://…` taşımalı ya da `X-Token` başlığı yerel jetonla eşleşmeli. Web sayfası Origin'i taklit edemez; `Content-Type: application/json` zorunlu olduğu ve CORS yanıtı verilmediği için tarayıcıdaki sayfalar ön kontrolü geçemez.
- Jeton ilk açılışta üretilir, `%APPDATA%\VideoIndirici\config.json`'da durur; yalnız uygulamanın ikinci kopyası kullanır.
- Tek kopya: uygulama açılırken port doluysa ve `/ping` yanıt veriyorsa, argv'deki URL'yi `X-Token` ile çalışan kopyaya iletir ve kapanır.

### Eklenti → uygulama akışı

1. Eklenti `POST /download` dener.
2. Bağlantı kurulamazsa `videoindirici://start` açar (veri taşımaz), ~10 sn boyunca yarım saniyede bir yeniden dener.
3. Başarısızsa kullanıcıya "Uygulama açılamadı" bildirimi.

### Hangi adres indirilir (uygulama karar verir)

- `pageUrl` için yt-dlp'de Generic dışında bir extractor uyuyorsa sayfa adresi kullanılır (YouTube, Vimeo, X, Instagram… en iyi kalite ve format listesi).
- Uymuyorsa ve `mediaUrl` varsa doğrudan medya adresi kullanılır (m3u8/mpd/mp4); yt-dlp HLS/DASH'i ffmpeg ile birleştirir.
- İkisi de yoksa Generic extractor ile sayfa denenir.
- Her durumda `http_headers` = Referer + User-Agent; çerezler geçici Netscape dosyasına yazılır (`cookiefile`), iş bitince silinir.

### Yakalama (eklenti)

- `webRequest.onHeadersReceived` ile `Content-Type`: `video/*`, `application/vnd.apple.mpegurl`, `application/x-mpegurl`, `application/dash+xml`; ayrıca URL'den `.m3u8/.mpd/.mp4/.webm/...`.
- Elenir: `.ts`, `.m4s`, `.aac`, `init.mp4`/segment kalıpları, 206 parçalı yanıtların tekrarları (aynı URL'nin range varyantları tek kayda iner), `blob:`/`data:`.
- Sıralama: manifest > yüksek çözünürlüklü doğrudan dosya > diğer.
- Çerezler `chrome.cookies.getAll` ile yalnız sayfa ve medya adreslerinin alan adları için toplanır (izin: `cookies`).
- `content_scripts` `all_frames: true`; iframe içindeki düğme sekmenin üst adresini `pageUrl` olarak gönderir.
- `isKnownVideoPage` kapısı kaldırılır; açılır pencerede "Bu sayfayı indir" her http(s) sayfasında aktif.

### Video üstü düğme

- Görünür ve en az 200×120 px olan her `<video>` için, fareyle üstüne gelince sağ üst köşede beliren "İndir" düğmesi.
- Shadow DOM içinde, sayfa CSS'inden etkilenmez; tam ekranda gizlenir; kaydırma/yeniden boyutlanmada konumu güncellenir.
- Tıklama: sekmenin en iyi aday medyası + sayfa adresi uygulamaya gider; kısa "Gönderildi ✓" / hata geri bildirimi.
- Bugünkü sabit "Video bulundu" paneli, sağ alttaki hızlı düğme ve otomatik bildirim/açılır pencere kaldırılır; yerine rozet sayacı.

### Uygulama arayüzü

- Gelen iş: pencere öne gelir, adres ve bağlam (referer/çerez) yüklenir, formatlar getirilir (bugünkü akış korunur).
- "İndir" işi kuyruğa ekler; arayüz kilitlenmez, sıradaki adres hemen girilebilir.
- Kuyruk bölümü: her satırda başlık, durum (bekliyor/iniyor %/bitti/hata), hız. İndirmeler sırayla, tek tek.
- Geçmiş korunur; geçmişe çerez/başlık yazılmaz.

### Görsel yön (Akın: "olabildiğince güzel")

- Tek dil: koyu, sakin bir arayüz; tek vurgu rengi (canlı mercan/turuncu, `#FF5A36` civarı), nötr grafit yüzeyler, ince kenarlıklar, 10–12 px köşe.
- Uygulama: customtkinter koyu tema sabit, varsayılan mavi tema yerine özel palet. Üstte marka şeridi; adres alanı büyük ve odakta; kuyruk "kart" satırları (başlık, kaynak çipi, ince ilerleme çubuğu, hız/kalan, duruma göre renk). Geçmiş sade liste. Pencere boyutlandırılabilir.
- Video üstü düğme: buzlu cam (backdrop-filter) koyu hap, ikon + "İndir", yumuşak belirme/kaybolma, gönderilince kısa onay animasyonu.
- Açılır pencere: aynı palet; bulunan medya kartları (kalite rozeti, tür, kaynak), birincil eylem tek ve belirgin.
- Kullanıcıya görünen metinler düzgün Türkçe, Türkçe karakterli.

### Aşama 2: Doğrudan Google Drive'a kaydetme (Akın, 2026-12-06)

Amaç: büyük videoları diske yazmadan Drive'a almak. Seçilen yol: rclone ile akış (A: Drive masaüstü klasörü diske yazdığı için, C: kendi OAuth istemcisi haftalık oturum düşmesi ve Cloud projesi zahmeti yüzünden elendi).

- Her indirmede hedef seçimi: "Bilgisayar" / "Google Drive". Varsayılan son seçim.
- Drive yolu: `yt-dlp -o -` (birleştirme gerekiyorsa ffmpeg MKV akışı) → `rclone rcat <remote>:VideoIndirici/<başlık>.<ext>`. Diske dosya yazılmaz.
- Kaynak Drive bağlantısıysa: `rclone backend copyid <remote>: <dosyaId> VideoIndirici/` ile sunucu tarafı kopya (veri inmez).
- Kurulum: rclone yoksa arayüz nasıl kurulacağını söyler (`winget install Rclone.Rclone`); remote yoksa "Drive'a bağlan" düğmesi `rclone config create gdrive drive` ile tarayıcıda Google girişini başlatır. Remote adı ayarlardan değiştirilebilir (varsayılan `gdrive`).
- Hata: akış yarıda koparsa Drive'daki yarım dosya `rclone deletefile` ile silinir. İlerleme yt-dlp'nin baytlarından; boyut bilinmiyorsa yalnız inen MB ve hız.
- Bant genişliği tasarrufu yoktur (veri bilgisayarın bağlantısından geçer); yalnız disk kullanılmaz.

## Kısıtlar

- Python + customtkinter + yt-dlp (mevcut). Yeni bağımlılık yok; HTTP sunucusu standart kütüphane.
- FFmpeg HLS/DASH birleştirmede gerekli (README'de zaten yazıyor).
- PyInstaller ile `dist/VideoIndirici.exe` üretimi sürmeli.

## Kurucuya kalanlar

- Port çakışırsa yedek port davranışı (öneri: sabit port, çakışırsa hata mesajı; eklenti aynı sabiti kullanır).
- Segment eleme kalıplarının ayrıntısı, yeniden deneme süreleri.
- Kuyruk satırının görsel ayrıntısı.

## Doğrulama

- Birim: adres seçimi (extractor eşleşmesi), Origin/jeton kontrolü, çerez dosyası üretimi, segment eleme.
- Elle: YouTube, X/Twitter, bir HLS test sayfası (ör. hls.js demo), iframe gömülü oynatıcı; uygulama kapalıyken ve açıkken.
