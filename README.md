# Video İndirici

Tarayıcıda oynayan videoyu tek tıkla bilgisayarına ya da diske hiç yazmadan Google Drive'ına alan masaüstü uygulaması ve Chrome/Edge eklentisi. IDM'deki gibi çalışır: eklenti videoyu ağ trafiğinden yakalar, videonun üstünde **İndir** düğmesi gösterir, uygulama kuyruğa alıp indirir.

![Python](https://img.shields.io/badge/Python-3.12%2B-blue.svg)
![GUI](https://img.shields.io/badge/GUI-CustomTkinter-green.svg)
![License](https://img.shields.io/badge/License-MIT-yellow.svg)

## Özellikler

- **Her sitede yakalama**: HLS (`.m3u8`), DASH (`.mpd`) ve doğrudan video dosyaları içerik türüne göre yakalanır; segment parçaları ve küçük önizlemeler elenir. Gömülü (iframe) oynatıcılar da dahil.
- **Video üstü düğme**: Fareyle videonun üstüne gelince sağ üst köşede beliren **İndir** düğmesi.
- **Tarayıcı bağlamı**: Referer, tarayıcı kimliği ve ilgili çerezler uygulamaya gider; korumalı CDN'ler 403 vermez. Çerezler diske yalnız iş süresince geçici dosya olarak yazılır, geçmişe kaydedilmez.
- **Akıllı adres seçimi**: YouTube, X, Instagram, Vimeo gibi `yt-dlp`'nin tanıdığı sitelerde sayfa adresiyle (en iyi kalite, tam format listesi), tanımadığı sitelerde yakalanan akışla indirir; biri başarısız olursa diğerine geçer.
- **Kuyruk**: Tek pencere; eklentiden gelen işler aynı pencereye düşer, indirmeler sırayla yürür, arayüz kilitlenmez.
- **Doğrudan Google Drive'a**: `yt-dlp → rclone` akışıyla video diske yazılmadan Drive'a yüklenir. Kaynak zaten bir Drive bağlantısıysa dosya Drive içinde kopyalanır, hiç veri inmez.

## Kurulum

### 1. Uygulama

Hazır exe: `dist\VideoIndirici.exe`. Kaynaktan çalıştırmak için:

```powershell
pip install customtkinter yt-dlp pyinstaller
python gdrive_gui.py
```

Exe üretmek için: `python -m PyInstaller GDriveIndirici.spec`

Yüksek çözünürlüklerde görüntü ve sesi birleştirmek ve HLS/DASH akışları için **FFmpeg** gerekir (`winget install Gyan.FFmpeg`).

### 2. Protokol kaydı

`install_protocol.bat` dosyasını çalıştırın. Bu, uygulama kapalıyken eklentinin onu açabilmesi için `videoindirici://` protokolünü kaydeder. Exe'nin yeri değişirse yeniden çalıştırın.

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
