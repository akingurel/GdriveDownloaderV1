import sys
import subprocess
import os
import time
from urllib.parse import urlparse

SUPPORTED_SOURCES = {
    "drive.google.com": "Google Drive",
    "docs.google.com": "Google Drive",
    "youtube.com": "YouTube",
    "youtu.be": "YouTube",
    "m.youtube.com": "YouTube",
    "facebook.com": "Facebook",
    "fb.watch": "Facebook",
    "m.facebook.com": "Facebook",
    "web.facebook.com": "Facebook",
}


def detect_source(url):
    try:
        host = urlparse(url).netloc.lower()
    except ValueError:
        return "Bilinmeyen"

    if host.startswith("www."):
        host = host[4:]

    for domain, source in SUPPORTED_SOURCES.items():
        if host == domain or host.endswith(f".{domain}"):
            return source

    return "Diğer yt-dlp destekli site"

def install_yt_dlp():
    try:
        import yt_dlp
    except ImportError:
        print("yt-dlp kütüphanesi bulunamadı. Otomatik olarak yükleniyor...")
        try:
            subprocess.check_call([sys.executable, "-m", "pip", "install", "yt-dlp"])
            print("yt-dlp başarıyla yüklendi.")
            import yt_dlp
        except Exception as e:
            print(f"yt-dlp yüklenemedi: {e}")
            print("Lütfen şu komutu deneyin: pip install yt-dlp")
            sys.exit(1)

install_yt_dlp()
import yt_dlp

def main():
    os.system('cls' if os.name == 'nt' else 'clear')

    print("##########################################################")
    print("#      Video İndirici                                    #")
    print("##########################################################")
    print("")
    
    print("[!] ÖNEMLİ: 1080p+ kalitesinde birleştirme için FFmpeg")
    print("    sisteminizde yüklü ve PATH'e eklenmiş olmalıdır.")
    print("    Eğer yoksa, en iyi tek dosya kalitesi indirilecektir.")
    print("")

    print("Desteklenen kaynaklar: Google Drive, YouTube, Facebook ve yt-dlp uyumlu siteler")
    print("")

    url = input("Lütfen video bağlantısını yapıştırın: ").strip()

    if not url:
        print("Hata: Bağlantı girilmedi.")
        return

    source = detect_source(url)
    print(f"\nAlgılanan kaynak: {source}")

    user_agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

    ydl_opts = {
        'format': 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
        'merge_output_format': 'mp4',
        'outtmpl': '%(title)s.%(ext)s',
        'user_agent': user_agent,
        'noplaylist': True,
        'windowsfilenames': True,
    }

    print("\nİndirme uyumluluk kontrolü yapılıyor...\n")

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])
        
        print("\n[BAŞARILI] Video başarıyla indirildi.")
        
    except yt_dlp.utils.DownloadError as e:
        print("\n[HATA] İndirme başarısız oldu. Olası nedenler:")
        print(" - Bağlantı geçersiz veya süresi dolmuş.")
        print(" - İzin hatası (ancak bu script herkese açık linkleri destekler).")
        print(f" - Teknik detay: {e}")
    except Exception as e:
        print(f"\n[HATA] Beklenmedik bir hata oluştu: {e}")

    print("\nÇıkmak için Enter tuşuna basın...")
    input()

if __name__ == "__main__":
    main()
