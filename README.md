# Video İndirici

Tarayıcıda oynayan videoyu tek tıkla bilgisayarına ya da diske hiç yazmadan Google Drive'ına alan masaüstü uygulaması ve Chrome/Edge eklentisi. IDM'deki gibi çalışır: eklenti videoyu ağ trafiğinden yakalar, videonun üstünde **İndir** düğmesi gösterir, uygulama kuyruğa alıp indirir.

![Python](https://img.shields.io/badge/Python-3.12%2B-blue.svg)
![GUI](https://img.shields.io/badge/GUI-CustomTkinter-green.svg)
![License](https://img.shields.io/badge/License-MIT-yellow.svg)

## Özellikler

- **Her sitede yakalama**: HLS (`.m3u8`), DASH (`.mpd`) ve doğrudan video dosyaları içerik türüne göre yakalanır; segment parçaları ve küçük önizlemeler elenir. Gömülü (iframe) oynatıcılar da dahil.
- **Video üstü düğme ve ad**: Fareyle videonun üstüne gelince **İndir** düğmesi belirir. Basınca dosya adını yazabileceğin küçük bir pencere açılır (Enter indirir, Shift ile tıklamak sormadan gönderir). Kurs ve dizi oynatıcılarında sayfa başlığı değişmiyorsa son verdiğin adın numarası bir artırılarak önerilir ("Bölüm 09" sonra "Bölüm 10"). Sayfa adresi değişmeden bölüm değişse bile o an oynayan bölümün akışı gönderilir.
- **Tarayıcı bağlamı**: Referer, tarayıcı kimliği ve ilgili çerezler uygulamaya gider; korumalı CDN'ler 403 vermez. Çerezler diske yalnız iş süresince geçici dosya olarak yazılır, geçmişe kaydedilmez.
- **Akıllı adres seçimi**: YouTube, X, Instagram, Vimeo gibi `yt-dlp`'nin tanıdığı sitelerde sayfa adresiyle (en iyi kalite, tam format listesi), tanımadığı sitelerde yakalanan akışla indirir; biri başarısız olursa diğerine geçer.
- **Kuyruk**: Tek pencere; eklentiden gelen işler aynı pencereye düşer, indirmeler sırayla yürür. Aynı adda dosya varsa yenisi "(2)" ekiyle kaydedilir, hiçbir video sessizce atlanmaz.
- **Dosyalar ekranı**: İndirme klasöründeki videolar ve ses dosyaları kapaklarıyla listelenir; numaralı bölümler seri halinde gruplanır. Oynat, klasörde göster, yeniden adlandır, Geri Dönüşüm Kutusu'na at (iki adımlı onayla) ve Drive'a taşı (yükleme bitince bilgisayardan silinir, diskte yer açar). Ada göre arama; tarihe, boyuta ya da ada göre sıralama.
- **Ambiyans arayüzü**: Pencere, inen videonun kapağına ve renklerine bürünür; film şeridi kapaklar, canlı hız grafiği, pencereye sürükle-bırak ve panodaki bağlantıyı önerme.
- **Doğrudan Google Drive'a**: `yt-dlp → rclone` akışıyla video diske yazılmadan Drive'a yüklenir. Kaynak zaten bir Drive bağlantısıysa dosya Drive içinde kopyalanır, hiç veri inmez.

## Kurulum

### 1. Uygulama

```powershell
pip install pywebview pillow yt-dlp pyinstaller
powershell -ExecutionPolicy Bypass -File install.ps1 -Build
```

Bu komut uygulamayı paketler ve sabit bir yere kurar: `%LOCALAPPDATA%\Programs\VideoIndirici\VideoIndirici.exe`. Başlat menüsüne ve masaüstüne **Video İndirici** kısayolu ekler, eklentinin uygulamayı açabilmesi için `videoindirici://` protokolünü kaydeder. Kod değiştiğinde aynı komutu yeniden çalıştırmak yeterli: kısayollar ve eklenti olduğu gibi çalışmaya devam eder. (Uygulama açıksa betik kapatmanızı ister. `install.bat` da aynı işi yapar ama paketlemez.)

Geliştirirken doğrudan çalıştırmak için: `python gdrive_gui.py`. Arayüz `ui/` klasöründeki HTML/CSS/JS'tir ve Windows'un WebView2 bileşeniyle çizilir (Windows 10/11'de kurulu gelir).

Yüksek çözünürlüklerde görüntü ve sesi birleştirmek ve HLS/DASH akışları için **FFmpeg** gerekir (`winget install Gyan.FFmpeg`). YouTube için kurulu bir JavaScript çalıştırıcısı (Node, Deno ya da Bun) varsa otomatik kullanılır; yoksa bazı formatlar eksik kalabilir.

### 2. yt-dlp güncellemeleri

Siteler sık değiştiği için uygulama, günde en fazla bir kez, yt-dlp'nin resmi GitHub sürümünü kontrol eder. Yeni sürümü `%APPDATA%\VideoIndirici\yt-dlp` klasörüne indirir, SHA-256 ile doğrular, açılabildiğini dener ve bir sonraki açılışta kullanır. Sağ üstte kullanılan sürüm yazar. Yeni sürüm açılamazsa uygulama exe'ye gömülü sürümle çalışmaya devam eder.

### 3. Eklenti

1. Chrome veya Edge'de `chrome://extensions` sayfasını açın.
2. **Geliştirici modu**nu açın.
3. **Paketlenmemiş öğe yükle** ile `browser_extension` klasörünü seçin.
4. Bir video sayfasında videoyu oynatın, üstüne gelin ve **İndir**'e basın. Uygulama kapalıysa tarayıcı ilk seferde "Video İndirici açılsın mı?" diye sorar; "Her zaman izin ver"i işaretleyin.

Eklenti simgesindeki sayı, o sekmede yakalanan medya sayısıdır. Simgeye tıklayınca yakalananları tek tek gönderebilir ya da sayfanın tamamını gönderebilirsiniz. Sağ tık menüsünde de **Video İndirici ile indir** vardır.

### 4. Google Drive (isteğe bağlı)

1. rclone'u kurun: `winget install Rclone.Rclone`
2. Uygulamada hedefi **Google Drive** yapın ve **Drive'a bağlan**'a basın; tarayıcıda Google girişi açılır.
3. Videolar Drive'ınızda `VideoIndirici` klasörüne gider.

#### Kendi Google istemci kimliğiniz (önerilir)

rclone varsayılan olarak herkesle paylaşılan bir Google istemci kimliği kullanır. Bu kimliğin dakikalık kotası sık dolar (`RATE_LIMIT_EXCEEDED`) ve 2026 içinde emekliye ayrılıyor. Ücretsiz kendi kimliğinizi bir kez tanımlayın:

1. [Google Cloud Console](https://console.cloud.google.com/)'da yeni bir proje açın (faturalandırma gerekmez).
2. **APIs & Services › Library**'de **Google Drive API**'yi etkinleştirin.
3. **Google Auth Platform › Branding**'de uygulama adı ve e-postanızı girin; **Audience**'ta türü **External** seçip **Publish app** ile yayına alın. Test modunda kalırsa oturum her 7 günde düşer.
4. **Clients › Create client › Desktop app** ile istemci oluşturun; Client ID ve Client secret'ı kopyalayın.
5. PowerShell'de:

```powershell
rclone config update gdrive client_id=ISTEMCI_KIMLIGI client_secret=ISTEMCI_SIRRI
rclone config reconnect gdrive:
```

Tarayıcıda açılan Google girişinde "Google bu uygulamayı doğrulamadı" uyarısı çıkarsa **Gelişmiş › (uygulama adı) sayfasına git** ile devam edin; uygulama sizin kendi projeniz.

Not: Veri yine bilgisayarınızın internet bağlantısından geçer; tasarruf edilen şey disk alanıdır, bant genişliği değil. Yükleme yarıda kesilirse Drive'daki yarım dosya silinir.

## Sınırlar

- DRM ile korunan platformlar (Netflix, Disney+, Exxen, BluTV vb.) indirilemez.
- YouTube gibi MSE kullanan sitelerde ağdaki parçalar değil, sayfa adresi kullanılır; bu yüzden bu sitelerde düğme sayfayı gönderir.
- Uygulama ve eklenti `127.0.0.1:47613` üzerinden konuşur. Yalnız tarayıcı eklentileri ve uygulamanın kendisi iş gönderebilir; web sayfaları bu porta iş atamaz.

## Testler

```powershell
python -m unittest discover tests
```

## Lisans

MIT
