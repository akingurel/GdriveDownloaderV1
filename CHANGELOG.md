# Değişiklik günlüğü

Omreel'deki önemli değişiklikler bu dosyada tutulur. Biçim [Keep a Changelog](https://keepachangelog.com/tr-TR/1.1.0/), numaralama [Anlamsal Sürümleme](https://semver.org/lang/tr/) kurallarını izler.

## [Yayımlanmadı]

## [0.5.2] - 2026-12-07

Omreel adıyla ilk sürüm. Uygulama daha önce "Video İndirici" adıyla geliştiriliyordu; ayarlar, geçmiş ve tarayıcı eklentisiyle bağlantı yeni sürümde korunur.

### Eklenenler
- Chrome/Edge eklentisi: her sitede video yakalama (HLS, DASH, doğrudan dosya), gömülü oynatıcılar dahil; videonun üstünde İndir düğmesi.
- İndirmeden önce dosya adı penceresi; kurs ve dizi sitelerinde sıradaki bölüm numarası önerisi.
- Tarayıcıdaki ad penceresinde o indirmeye özel hedef seçimi (Bilgisayar / Drive); alt çubukta varsayılan hedef.
- Diske yazmadan Google Drive'a akıtma (yt-dlp → rclone); Drive bağlantılarında sunucu tarafı kopyalama.
- Dosyalar ekranı: kapaklar, seri gruplama, oynatma, yeniden adlandırma, Geri Dönüşüm Kutusu'na atma, Drive'a taşıma.
- "Ambiyans" arayüzü: pencere inen videonun kapağına ve renklerine bürünür; film şeridi kapaklar, canlı hız grafiği, sürükle-bırak, pano önerisi.
- yt-dlp'nin günde bir kez kendini güncellemesi (SHA-256 doğrulamalı, sorunluysa gömülü sürüme dönüş).
- Sabit kurulum (`install.ps1`): Başlat menüsü ve masaüstü kısayolu, `videoindirici://` protokolü.
- Yeni logo ve uygulama simgeleri.

### Düzeltilenler
- Aynı adlı ikinci video artık sessizce atlanmıyor, "(2)" ekiyle iniyor.
- Adres değişmeden bölüm değişen sitelerde eski bölümün akışı gönderilmiyor.
- Drive'a yüklemede aynı adlı dosyanın üzerine yazılması ve iptalde silinmesi önlendi.

[Yayımlanmadı]: https://github.com/akingurel/Omreel/compare/v0.5.2...HEAD
[0.5.2]: https://github.com/akingurel/Omreel/releases/tag/v0.5.2
