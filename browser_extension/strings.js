// Omreel — eklentinin metinleri. Dil uygulamanın Ayarlar'ından gelir (/ping, storage'da saklanır);
// uygulama hiç açılmadıysa tarayıcının dili kullanılır.
const OMREEL_STRINGS = {
  tr: {
    download: "İndir",
    downloadWith: "Omreel ile indir",
    fileName: "Dosya adı",
    where: "Nereye",
    pc: "Bilgisayar",
    cancel: "Vazgeç",
    sending: "Gönderiliyor…",
    sent: "Gönderildi",
    appFailed: "Uygulama açılamadı",
    appFailedLong: "Uygulama açılamadı. Omreel'i başlatıp tekrar deneyin.",
    reloaded: "Eklenti yeniden yüklendi; sayfayı yenileyin.",
    seriesHint: "Aynı seriden: numarayı bir artırdım.",
    enterHint: "Enter ile hemen indirmeye başlar. Shift ile tıklarsan sormadan gönderir.",
    emptyHint: "Boş bırakırsan videonun kendi adı kullanılır.",
    checking: "Kontrol ediliyor",
    appOn: "Uygulama açık",
    appOff: "Uygulama kapalı",
    appOffTip: "Gönderince uygulama kendiliğinden açılır",
    unsupported: "Bu sayfa desteklenmiyor",
    browserPage: "Tarayıcının kendi sayfalarında video yakalanmaz.",
    openVideo: "Bir video sayfası açınca yakalanan akışlar burada görünür.",
    noStreams: "Henüz akış yakalanmadı. Videoyu oynat; yakalananlar burada görünür.",
    sendingApp: "Uygulamaya gönderiliyor…",
    launchedStarted: "Uygulama açıldı, indirme başladı.",
    started: "İndirme başladı.",
    sendFailed: "Gönderilemedi.",
    thisVideo: "Bu videoyu indir",
    captured: "Yakalanan akışlar",
    hls: "HLS akış",
    dash: "DASH akış",
    file: "Dosya",
    media: "Medya",
  },
  en: {
    download: "Download",
    downloadWith: "Download with Omreel",
    fileName: "File name",
    where: "Where",
    pc: "PC",
    cancel: "Cancel",
    sending: "Sending…",
    sent: "Sent",
    appFailed: "Couldn't open the app",
    appFailedLong: "Couldn't open the app. Start Omreel and try again.",
    reloaded: "The extension was reloaded; refresh the page.",
    seriesHint: "Same series: I bumped the number by one.",
    enterHint: "Enter starts the download right away. Shift-click sends without asking.",
    emptyHint: "Leave it empty to use the video's own title.",
    checking: "Checking",
    appOn: "App running",
    appOff: "App closed",
    appOffTip: "Sending opens the app on its own",
    unsupported: "This page isn't supported",
    browserPage: "Videos can't be captured on the browser's own pages.",
    openVideo: "Open a video page and captured streams show up here.",
    noStreams: "No streams captured yet. Play the video; captured streams show up here.",
    sendingApp: "Sending to the app…",
    launchedStarted: "App opened, download started.",
    started: "Download started.",
    sendFailed: "Couldn't send.",
    thisVideo: "Download this video",
    captured: "Captured streams",
    hls: "HLS stream",
    dash: "DASH stream",
    file: "File",
    media: "Media",
  },
};

let omreelLang = (self.navigator?.language || "").toLowerCase().startsWith("tr") ? "tr" : "en";

function t(key) {
  return (OMREEL_STRINGS[omreelLang] || OMREEL_STRINGS.tr)[key] ?? OMREEL_STRINGS.tr[key] ?? key;
}

// Saklanan dili yükler; değişince onChange çağrılır.
function loadLanguage(onChange) {
  const apply = (lang) => {
    if (lang !== "tr" && lang !== "en") return false;
    const changed = lang !== omreelLang;
    omreelLang = lang;
    return changed;
  };
  const ready = chrome.storage.local.get("language").then(({ language }) => {
    if (apply(language) && onChange) onChange();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.language && apply(changes.language.newValue) && onChange) onChange();
  });
  return ready;
}
