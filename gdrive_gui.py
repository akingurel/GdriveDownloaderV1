import io
import json
import os
import queue
import subprocess
import sys
import threading
from datetime import datetime
from pathlib import Path
from tkinter import filedialog, messagebox
from urllib.parse import parse_qs, urlparse

import customtkinter as ctk

import ytdlp_loader  # noqa: F401  yt-dlp'yi içe aktaran her modülden önce gelmeli
import bridge
import jobs
import ytdlp_update

APP_NAME = "Video İndirici"
APP_DIR = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
HISTORY_FILE = bridge.config_dir() / "history.json"
FORMAT_AUTO_LABEL = "Otomatik · en iyi kalite"
TARGET_LOCAL = "Bilgisayar"
TARGET_DRIVE = "Google Drive"

# --- Palet ---------------------------------------------------------------
BG = "#111214"
SURFACE = "#1A1C20"
SURFACE_2 = "#22252B"
BORDER = "#2C3038"
TEXT = "#ECEDEF"
MUTED = "#8B909A"
FAINT = "#5C616B"
ACCENT = "#FF5A36"
ACCENT_HOVER = "#E8482A"
OK = "#3DD68C"
WARN = "#F5B544"
ERR = "#FF6B6B"

SUPPORTED_SOURCES = {
    "drive.google.com": "Google Drive",
    "docs.google.com": "Google Drive",
    "youtube.com": "YouTube",
    "youtu.be": "YouTube",
    "facebook.com": "Facebook",
    "fb.watch": "Facebook",
    "instagram.com": "Instagram",
    "x.com": "X",
    "twitter.com": "X",
    "tiktok.com": "TikTok",
    "vimeo.com": "Vimeo",
    "dailymotion.com": "Dailymotion",
    "twitch.tv": "Twitch",
    "reddit.com": "Reddit",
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
    return host or "Bağlantı"


def extract_start_url(argv):
    for arg in argv[1:]:
        if arg.startswith("videoindirici://"):
            values = parse_qs(urlparse(arg).query)  # parse_qs zaten çözer; ikinci kez çözmek adresi bozar
            return values.get("url", [""])[0]
        if arg.startswith(("http://", "https://")):
            return arg
    return ""


def default_download_folder():
    downloads = Path.home() / "Downloads"
    if downloads.exists() and os.access(downloads, os.W_OK):
        return str(downloads)
    fallback = APP_DIR / "downloads"
    fallback.mkdir(exist_ok=True)
    return str(fallback)


def format_size(size):
    if not size:
        return None
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024:
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} TB"


def build_format_options(info):
    options = {FORMAT_AUTO_LABEL: (jobs.AUTO_FORMAT, "")}
    rows = []
    for item in info.get("formats") or []:
        fid = item.get("format_id")
        if not fid or item.get("vcodec") == "none":
            continue
        height = item.get("height")
        ext = (item.get("ext") or "?").lower()
        has_audio = item.get("acodec") not in (None, "none")
        parts = [f"{height}p" if height else "Kaynak"]
        if item.get("fps"):
            parts.append(f"{int(item['fps'])} fps")
        parts.append(ext.upper())
        size = format_size(item.get("filesize") or item.get("filesize_approx"))
        if size:
            parts.append(size)
        if not has_audio:
            parts.append("+ ses")
        label = " · ".join(parts)
        if has_audio:
            spec = fid
        elif ext == "mp4":
            spec = f"{fid}+bestaudio[ext=m4a]/{fid}+bestaudio/best"
        else:
            spec = f"{fid}+bestaudio/best"
        merge = ext if ext in ("mp4", "webm", "mkv") and not has_audio else ""
        rows.append((height or 0, label, spec, merge))
    rows.sort(key=lambda r: r[0], reverse=True)
    for _, label, spec, merge in rows:
        if label in options:
            label = f"{label} ({spec.split('+')[0]})"
        options[label] = (spec, merge)
    return options


def load_history():
    for path in (HISTORY_FILE, APP_DIR / "history.json"):
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, list):
                return data
        except (OSError, ValueError):
            continue
    return []


def open_in_explorer(path):
    try:
        if path and os.path.exists(path):
            subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
        elif path:
            os.startfile(os.path.dirname(path) or path)
    except OSError:
        pass


def font(size=13, weight="normal"):
    return ctk.CTkFont(family="Segoe UI", size=size, weight=weight)


def ghost_button(master, text, command, width=110):
    return ctk.CTkButton(
        master, text=text, command=command, width=width, height=36, corner_radius=10,
        fg_color=SURFACE_2, hover_color=BORDER, border_width=1, border_color=BORDER,
        text_color=TEXT, font=font(13),
    )


class QueueRow(ctk.CTkFrame):
    """Kuyruktaki tek iş: başlık, rozetler, ince ilerleme çubuğu, durum."""

    def __init__(self, master, title, source, target, on_cancel, on_open):
        super().__init__(master, fg_color=SURFACE_2, corner_radius=12, border_width=1, border_color=BORDER)
        self.grid_columnconfigure(0, weight=1)
        self.path = None
        self.on_open = on_open

        self.title_label = ctk.CTkLabel(self, text=title, font=font(14, "bold"), text_color=TEXT, anchor="w")
        self.title_label.grid(row=0, column=0, sticky="ew", padx=(16, 8), pady=(12, 0))

        badges = ctk.CTkFrame(self, fg_color="transparent")
        badges.grid(row=1, column=0, sticky="w", padx=14, pady=(4, 0))
        self._badge(badges, source, MUTED)
        self._badge(badges, "☁ Drive" if target == "drive" else "⤓ Bilgisayar", MUTED)

        self.action = ctk.CTkButton(
            self, text="İptal", width=74, height=30, corner_radius=8, fg_color="transparent",
            hover_color=BORDER, text_color=MUTED, font=font(12), command=on_cancel,
        )
        self.action.grid(row=0, column=1, rowspan=2, padx=12, pady=(12, 0))

        self.bar = ctk.CTkProgressBar(self, height=4, corner_radius=2, fg_color=BORDER, progress_color=ACCENT)
        self.bar.grid(row=2, column=0, columnspan=2, sticky="ew", padx=16, pady=(10, 4))
        self.bar.set(0)

        self.status = ctk.CTkLabel(self, text="Sırada bekliyor", font=font(12), text_color=FAINT, anchor="w",
                                   justify="left", wraplength=760)
        self.status.grid(row=3, column=0, columnspan=2, sticky="ew", padx=16, pady=(0, 10))

    def _badge(self, master, text, color):
        ctk.CTkLabel(
            master, text=f" {text} ", font=font(11), text_color=color, fg_color=SURFACE,
            corner_radius=6, height=20,
        ).pack(side="left", padx=2)

    def set_title(self, title):
        self.title_label.configure(text=title if len(title) < 80 else title[:77] + "…")

    def set_progress(self, ratio, text):
        if ratio is None:
            if self.bar.cget("mode") != "indeterminate":
                self.bar.configure(mode="indeterminate")
                self.bar.start()
        else:
            if self.bar.cget("mode") != "determinate":
                self.bar.stop()
                self.bar.configure(mode="determinate")
            self.bar.set(ratio)
        if text:
            self.status.configure(text=text, text_color=MUTED)

    def set_done(self, path, text):
        self.bar.stop()
        self.bar.configure(mode="determinate", progress_color=OK)
        self.bar.set(1)
        self.path = path
        self.status.configure(text=text, text_color=OK)
        if path and not str(path).startswith(("gdrive", "drive")) and ":" in str(path)[:3]:
            self.action.configure(text="Göster", text_color=TEXT, command=lambda: self.on_open(self.path))
        else:
            self.action.configure(text="Tamam", state="disabled")

    def set_failed(self, text):
        self.bar.stop()
        self.bar.configure(mode="determinate", progress_color=ERR)
        self.bar.set(1)
        self.status.configure(text=text, text_color=ERR)
        self.action.configure(text="Kapat", text_color=MUTED, command=self.destroy)


class VideoIndiriciApp(ctk.CTk):
    def __init__(self, cfg, initial_url=""):
        super().__init__(fg_color=BG)
        self.cfg = cfg
        self.title(APP_NAME)
        icon = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent)) / "assets" / "icon.ico"
        if icon.exists():
            try:
                self.iconbitmap(str(icon))
                self.after(250, lambda: self.iconbitmap(str(icon)))  # customtkinter varsayılanı ezmesin
            except Exception:
                pass
        self.geometry("940x720")
        self.after(10, self.dark_title_bar)
        self.minsize(820, 620)

        self.download_folder = cfg.get("download_folder") or default_download_folder()
        self.history = load_history()
        self.format_options = {FORMAT_AUTO_LABEL: (jobs.AUTO_FORMAT, "")}
        self.context = None  # eklentiden gelen bağlam (referer, çerezler, medya adresi)
        self.ui_events = queue.Queue()
        self.work = queue.Queue()
        self.rows = {}
        self.cancel_flags = {}
        self.job_seq = 0

        self.server = bridge.start_server(lambda p: self.ui_events.put(("incoming", p)), cfg["token"])

        self.build()
        self.refresh_history()
        self.set_target(TARGET_DRIVE if cfg.get("last_target") == "drive" else TARGET_LOCAL)
        threading.Thread(target=self.worker_loop, daemon=True).start()
        threading.Thread(target=self.update_ytdlp, daemon=True).start()
        self.protocol("WM_DELETE_WINDOW", self.on_close)
        self.after(80, self.pump_events)
        if initial_url:
            self.after(300, lambda: self.accept_job(jobs.Job(page_url=initial_url), from_protocol=True))

    @staticmethod
    def ytdlp_text():
        import yt_dlp.version
        where = "güncellendi" if ytdlp_loader.SOURCE == "updated" else "yerleşik"
        return f"yt-dlp {yt_dlp.version.__version__} · {where}"

    def update_ytdlp(self):
        """Arka planda, günde en fazla bir kez: siteler değiştikçe indirmeler bozulmasın."""
        import yt_dlp.version
        try:
            new = ytdlp_update.check_and_update(yt_dlp.version.__version__)
        except Exception:
            return  # internet yok, GitHub erişilemez vb.: eldeki sürümle devam
        if new:
            self.ui_events.put(("ytdlp_ready", new))

    def on_close(self):
        """Pencere kapanırken yarım işleri durdur: Drive'da kesik dosya, diskte çerez kalmasın."""
        for flag in self.cancel_flags.values():
            flag.set()
        jobs.kill_all_active()
        jobs.cleanup_stale_cookie_files()
        if self.server:
            try:
                self.server.shutdown()
            except Exception:
                pass
        self.destroy()

    def dark_title_bar(self):
        """Windows 10/11 başlık çubuğunu koyu temaya çeker."""
        try:
            import ctypes
            hwnd = ctypes.windll.user32.GetParent(self.winfo_id())
            value = ctypes.c_int(1)
            for attr in (20, 19):  # DWMWA_USE_IMMERSIVE_DARK_MODE (yeni / eski)
                if ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(value), 4) == 0:
                    break
            color = ctypes.c_int(0x00141211)  # BGR: #111214
            ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, 35, ctypes.byref(color), 4)
        except Exception:
            pass

    # --- Yerleşim ---------------------------------------------------------
    def build(self):
        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(3, weight=1)

        header = ctk.CTkFrame(self, fg_color="transparent")
        header.grid(row=0, column=0, sticky="ew", padx=28, pady=(22, 6))
        header.grid_columnconfigure(1, weight=1)
        logo = ctk.CTkLabel(header, text="⤓", width=40, height=40, corner_radius=12, fg_color=ACCENT,
                            text_color="#FFFFFF", font=font(22, "bold"))
        logo.grid(row=0, column=0, rowspan=2, padx=(0, 14))
        ctk.CTkLabel(header, text=APP_NAME, font=font(22, "bold"), text_color=TEXT, anchor="w").grid(
            row=0, column=1, sticky="w")
        ctk.CTkLabel(header, text="Tarayıcıda oynayan videoyu tek tıkla bilgisayarına ya da Drive'ına al.",
                     font=font(12), text_color=MUTED, anchor="w").grid(row=1, column=1, sticky="w")
        connected = self.server is not None
        self.bridge_label = ctk.CTkLabel(
            header, text=("●  Eklenti bağlantısı açık" if connected else "●  Eklenti bağlantısı kapalı"),
            font=font(12), text_color=OK if connected else WARN,
        )
        self.bridge_label.grid(row=0, column=2, sticky="e")
        self.ytdlp_label = ctk.CTkLabel(header, text=self.ytdlp_text(), font=font(11), text_color=FAINT)
        self.ytdlp_label.grid(row=1, column=2, sticky="e")

        # Adres kartı
        card = ctk.CTkFrame(self, fg_color=SURFACE, corner_radius=16, border_width=1, border_color=BORDER)
        card.grid(row=1, column=0, sticky="ew", padx=28, pady=(14, 10))
        card.grid_columnconfigure(0, weight=1)

        self.url_entry = ctk.CTkEntry(
            card, height=48, corner_radius=12, border_width=1, border_color=BORDER, fg_color=BG,
            text_color=TEXT, placeholder_text="Video ya da sayfa bağlantısını yapıştır…",
            placeholder_text_color=FAINT, font=font(15),
        )
        self.url_entry.grid(row=0, column=0, sticky="ew", padx=(18, 8), pady=(18, 6))
        self.url_entry.bind("<KeyRelease>", self.on_url_typed)
        self.url_entry.bind("<Return>", lambda e: self.start_format_fetch())
        ghost_button(card, "Yapıştır", self.paste_url, width=96).grid(row=0, column=1, padx=(0, 18), pady=(18, 6))

        self.source_label = ctk.CTkLabel(card, text="YouTube, X, Instagram, Drive ve yüzlerce site · "
                                         "ya da eklentinin yakaladığı herhangi bir video",
                                         font=font(12), text_color=FAINT, anchor="w")
        self.source_label.grid(row=1, column=0, columnspan=2, sticky="ew", padx=20)

        opts = ctk.CTkFrame(card, fg_color="transparent")
        opts.grid(row=2, column=0, columnspan=2, sticky="ew", padx=18, pady=(14, 0))
        opts.grid_columnconfigure(1, weight=1)

        ctk.CTkLabel(opts, text="Kalite", font=font(12), text_color=MUTED, width=56, anchor="w").grid(
            row=0, column=0, sticky="w")
        self.format_combo = ctk.CTkOptionMenu(
            opts, values=[FORMAT_AUTO_LABEL], height=36, corner_radius=10, fg_color=SURFACE_2,
            button_color=SURFACE_2, button_hover_color=BORDER, text_color=TEXT, font=font(13),
            dropdown_fg_color=SURFACE_2, dropdown_hover_color=BORDER, dropdown_text_color=TEXT,
            dropdown_font=font(13), dynamic_resizing=False,
        )
        self.format_combo.grid(row=0, column=1, sticky="ew", padx=(0, 8))
        self.fetch_btn = ghost_button(opts, "Kaliteleri getir", self.start_format_fetch, width=130)
        self.fetch_btn.grid(row=0, column=2)

        ctk.CTkLabel(opts, text="Hedef", font=font(12), text_color=MUTED, width=56, anchor="w").grid(
            row=1, column=0, sticky="w", pady=(12, 0))
        self.target_seg = ctk.CTkSegmentedButton(
            opts, values=[TARGET_LOCAL, TARGET_DRIVE], command=self.set_target, height=36, corner_radius=10,
            fg_color=SURFACE_2, selected_color=ACCENT, selected_hover_color=ACCENT_HOVER,
            unselected_color=SURFACE_2, unselected_hover_color=BORDER, text_color=TEXT, font=font(13),
        )
        self.target_seg.grid(row=1, column=1, sticky="w", pady=(12, 0))
        self.dest_label = ctk.CTkLabel(opts, text="", font=font(12), text_color=MUTED, anchor="e")
        self.dest_label.grid(row=1, column=1, sticky="e", padx=(0, 8), pady=(12, 0))
        self.dest_btn = ghost_button(opts, "Değiştir", self.change_destination, width=130)
        self.dest_btn.grid(row=1, column=2, pady=(12, 0))

        self.download_btn = ctk.CTkButton(
            card, text="İndir", height=48, corner_radius=12, fg_color=ACCENT, hover_color=ACCENT_HOVER,
            text_color="#FFFFFF", font=font(15, "bold"), command=self.enqueue_current,
        )
        self.download_btn.grid(row=3, column=0, columnspan=2, sticky="ew", padx=18, pady=(18, 8))

        self.status_label = ctk.CTkLabel(card, text="Hazır", font=font(12), text_color=FAINT)
        self.status_label.grid(row=4, column=0, columnspan=2, pady=(0, 12))

        # Kuyruk / geçmiş
        tabs = ctk.CTkFrame(self, fg_color="transparent")
        tabs.grid(row=2, column=0, sticky="ew", padx=28, pady=(8, 6))
        self.view_seg = ctk.CTkSegmentedButton(
            tabs, values=["Kuyruk", "Geçmiş"], command=self.show_view, height=32, corner_radius=10,
            fg_color=SURFACE, selected_color=SURFACE_2, selected_hover_color=BORDER,
            unselected_color=SURFACE, unselected_hover_color=SURFACE_2, text_color=TEXT, font=font(13),
        )
        self.view_seg.pack(side="left")
        self.view_seg.set("Kuyruk")
        self.auto_switch = ctk.CTkSwitch(
            tabs, text="Eklentiden geleni hemen indir", font=font(12), text_color=MUTED,
            progress_color=ACCENT, button_color=TEXT, fg_color=BORDER,
            command=self.toggle_auto,
        )
        self.auto_switch.pack(side="right")
        if self.cfg.get("auto_start"):
            self.auto_switch.select()

        body = ctk.CTkFrame(self, fg_color="transparent")
        body.grid(row=3, column=0, sticky="nsew", padx=20, pady=(0, 18))
        body.grid_columnconfigure(0, weight=1)
        body.grid_rowconfigure(0, weight=1)
        scroll_style = dict(fg_color="transparent", scrollbar_button_color=BG,
                            scrollbar_button_hover_color=SURFACE_2)
        self.queue_frame = ctk.CTkScrollableFrame(body, **scroll_style)
        self.history_frame = ctk.CTkScrollableFrame(body, **scroll_style)
        for frame in (self.queue_frame, self.history_frame):
            frame.grid_columnconfigure(0, weight=1)
        self.queue_empty = ctk.CTkLabel(
            self.queue_frame, text="Kuyruk boş.\nBir bağlantı yapıştır ya da tarayıcıda videonun üstündeki "
                                   "İndir düğmesine bas.", font=font(13), text_color=FAINT, justify="center")
        self.queue_empty.grid(row=0, column=0, pady=40)
        self.show_view("Kuyruk")

    # --- Görünüm yardımcıları -------------------------------------------
    def show_view(self, name):
        self.queue_frame.grid_forget()
        self.history_frame.grid_forget()
        (self.queue_frame if name == "Kuyruk" else self.history_frame).grid(row=0, column=0, sticky="nsew")

    def set_status(self, text, color=FAINT):
        self.status_label.configure(text=text, text_color=color)

    def set_target(self, value):
        self.target_seg.set(value)
        drive = value == TARGET_DRIVE
        self.cfg["last_target"] = "drive" if drive else "local"
        bridge.save_config(self.cfg)
        if drive:
            remote = self.cfg["rclone_remote"]
            self.dest_label.configure(text=f"{remote}:{self.cfg['drive_folder']}  ·  kontrol ediliyor…",
                                      text_color=MUTED)
            self.dest_btn.configure(text="Drive'a bağlan", state="normal", command=self.connect_drive)
            threading.Thread(target=self.check_drive, daemon=True).start()
        else:
            self.dest_label.configure(text=self.short_path(self.download_folder), text_color=MUTED)
            self.dest_btn.configure(text="Değiştir", state="normal", command=self.change_destination)

    def check_drive(self):
        if not jobs.rclone_path():
            self.ui_events.put(("drive_state", "missing"))
        elif jobs.remote_ready(self.cfg["rclone_remote"]):
            self.ui_events.put(("drive_state", "ready"))
        else:
            self.ui_events.put(("drive_state", "noremote"))

    def apply_drive_state(self, state):
        if self.target_seg.get() != TARGET_DRIVE:
            return
        remote = f"{self.cfg['rclone_remote']}:{self.cfg['drive_folder']}"
        if state == "ready":
            self.dest_label.configure(text=f"☁ {remote}  ·  diske yazılmaz", text_color=OK)
            self.dest_btn.configure(text="Bağlı", state="disabled")
        elif state == "missing":
            self.dest_label.configure(text="rclone kurulu değil", text_color=WARN)
            self.dest_btn.configure(text="Nasıl kurulur?", state="normal", command=self.explain_rclone)
        else:
            self.dest_label.configure(text="Drive hesabı bağlı değil", text_color=WARN)
            self.dest_btn.configure(text="Drive'a bağlan", state="normal", command=self.connect_drive)

    def explain_rclone(self):
        messagebox.showinfo(
            "rclone gerekli",
            "Drive'a diske yazmadan kaydetmek için ücretsiz rclone aracı kullanılıyor.\n\n"
            "PowerShell'de şu komutu çalıştırın:\n\n    winget install Rclone.Rclone\n\n"
            "Ardından uygulamayı yeniden açıp \"Drive'a bağlan\" düğmesine basın.",
        )

    def connect_drive(self):
        if not jobs.rclone_path():
            self.explain_rclone()
            return
        self.dest_btn.configure(text="Tarayıcıda giriş…", state="disabled")
        self.set_status("Tarayıcıda Google girişi açıldı; izin verdikten sonra buraya dönün.", WARN)

        def run():
            try:
                jobs.connect_drive(self.cfg["rclone_remote"], self.cfg.get("google_client_id", ""),
                                   self.cfg.get("google_client_secret", ""))
                self.ui_events.put(("drive_state", "ready"))
                self.ui_events.put(("status", ("Drive bağlandı.", OK)))
            except jobs.JobError as e:
                self.ui_events.put(("drive_state", "noremote"))
                self.ui_events.put(("status", (str(e), ERR)))

        threading.Thread(target=run, daemon=True).start()

    def change_destination(self):
        folder = filedialog.askdirectory(initialdir=self.download_folder)
        if folder:
            self.download_folder = folder
            self.cfg["download_folder"] = folder
            bridge.save_config(self.cfg)
            self.dest_label.configure(text=self.short_path(folder))

    def toggle_auto(self):
        self.cfg["auto_start"] = bool(self.auto_switch.get())
        bridge.save_config(self.cfg)

    @staticmethod
    def short_path(path, limit=46):
        return path if len(path) <= limit else "…" + path[-(limit - 1):]

    # --- Adres ve formatlar ---------------------------------------------
    def paste_url(self):
        try:
            text = self.clipboard_get().strip()
        except Exception:
            return
        self.url_entry.delete(0, "end")
        self.url_entry.insert(0, text)
        self.on_url_typed()

    def on_url_typed(self, event=None):
        url = self.url_entry.get().strip()
        if self.context and url != self.context.display_url:
            self.context = None
        self.source_label.configure(
            text=f"Kaynak: {detect_source(url)}" if url else "YouTube, X, Instagram, Drive ve yüzlerce site",
            text_color=MUTED if url else FAINT,
        )
        self.reset_formats()

    def reset_formats(self):
        self.format_options = {FORMAT_AUTO_LABEL: (jobs.AUTO_FORMAT, "")}
        self.format_combo.configure(values=[FORMAT_AUTO_LABEL])
        self.format_combo.set(FORMAT_AUTO_LABEL)

    def current_job(self):
        url = self.url_entry.get().strip()
        if not url:
            return None
        if self.context and self.context.display_url == url:
            return self.context
        return jobs.Job(page_url=url, referer="")

    def accept_job(self, job, from_protocol=False):
        """Eklentiden ya da komut satırından gelen işi forma yükler.
        Protokol bağlantısıyla (herhangi bir web sayfası açabilir) gelen iş asla kendiliğinden başlamaz."""
        self.context = job
        self.url_entry.delete(0, "end")
        self.url_entry.insert(0, job.display_url)
        self.source_label.configure(
            text=f"Kaynak: {detect_source(job.display_url)}"
                 + ("  ·  tarayıcı bağlamı alındı" if job.cookies or job.media_url else ""),
            text_color=MUTED,
        )
        self.reset_formats()
        self.bring_to_front()
        if self.auto_switch.get() and not from_protocol:
            self.enqueue_current()
        else:
            self.start_format_fetch()

    def bring_to_front(self):
        self.deiconify()
        self.lift()
        self.attributes("-topmost", True)
        self.after(400, lambda: self.attributes("-topmost", False))
        self.focus_force()

    def start_format_fetch(self):
        job = self.current_job()
        if not job:
            self.set_status("Önce bir bağlantı girin.", WARN)
            return
        self.fetch_btn.configure(state="disabled", text="Getiriliyor…")
        self.set_status("Kaliteler alınıyor…", WARN)

        def run():
            try:
                url, info = jobs.probe(job)
                job.resolved_url = url
                if not job.title:
                    job.title = info.get("title") or ""
                self.ui_events.put(("formats", (job, build_format_options(info), info.get("title"))))
            except jobs.JobError as e:
                self.ui_events.put(("formats_error", str(e)))

        threading.Thread(target=run, daemon=True).start()

    def apply_formats(self, job, options, title):
        self.fetch_btn.configure(state="normal", text="Kaliteleri getir")
        if self.url_entry.get().strip() != job.display_url:
            return  # kullanıcı bu arada adresi değiştirdi
        self.context = job
        self.format_options = options
        labels = list(options)
        self.format_combo.configure(values=labels)
        self.format_combo.set(labels[0])
        count = len(labels) - 1
        name = f"“{title[:60]}”  ·  " if title else ""
        self.set_status(f"{name}{count} kalite seçeneği" if count else f"{name}hazır", OK)

    # --- Kuyruk ---------------------------------------------------------
    def enqueue_current(self):
        job = self.current_job()
        if not job:
            self.set_status("Önce bir bağlantı girin.", WARN)
            return
        spec, merge = self.format_options.get(self.format_combo.get(), (jobs.AUTO_FORMAT, ""))
        drive = self.target_seg.get() == TARGET_DRIVE
        if drive and not jobs.rclone_path():
            self.explain_rclone()
            return
        queued = jobs.Job(**{**job.__dict__})
        queued.format_spec, queued.merge_format = spec, merge
        queued.target = "drive" if drive else "local"

        self.job_seq += 1
        job_id = self.job_seq
        self.queue_empty.grid_forget()
        cancel = threading.Event()
        row = QueueRow(
            self.queue_frame, queued.title or queued.display_url, detect_source(queued.display_url),
            queued.target, on_cancel=lambda: self.cancel_job(job_id), on_open=open_in_explorer,
        )
        row.set_title(queued.title or queued.display_url)
        row.grid(row=1000 - job_id, column=0, sticky="ew", padx=8, pady=6)
        self.rows[job_id] = row
        self.cancel_flags[job_id] = cancel
        self.work.put((job_id, queued, self.download_folder, cancel))
        self.view_seg.set("Kuyruk")
        self.show_view("Kuyruk")
        self.set_status("Kuyruğa eklendi.", OK)

        self.context = None
        self.url_entry.delete(0, "end")
        self.on_url_typed()

    def cancel_job(self, job_id):
        flag = self.cancel_flags.get(job_id)
        if flag:
            flag.set()
        row = self.rows.get(job_id)
        if row:
            row.status.configure(text="İptal ediliyor…", text_color=WARN)

    def worker_loop(self):
        while True:
            job_id, job, folder, cancel = self.work.get()
            if cancel.is_set():
                self.ui_events.put(("failed", (job_id, "İptal edildi")))
                continue
            self.ui_events.put(("progress", (job_id, None, "Başlıyor…")))
            try:
                if job.target == "drive":
                    dest = jobs.stream_to_drive(
                        job, self.cfg["rclone_remote"], self.cfg["drive_folder"],
                        on_progress=lambda r, n, j=job_id: self.ui_events.put(
                            ("progress", (j, r, self.drive_text(r, n)))),
                        cancel_event=cancel,
                    )
                    title = job.title or os.path.basename(dest)
                    self.ui_events.put(("done", (job_id, dest, title, job, "Drive'a kaydedildi")))
                else:
                    info, path = jobs.run_local(job, folder, hook=self.make_hook(job_id, cancel), cancel_event=cancel)
                    self.ui_events.put(("done", (job_id, path, info.get("title") or job.title, job, "İndirildi")))
            except jobs.JobError as e:
                self.ui_events.put(("failed", (job_id, str(e))))
            except Exception as e:
                self.ui_events.put(("failed", (job_id, f"Beklenmedik hata: {e}")))

    @staticmethod
    def drive_text(ratio, note):
        if ratio is not None:
            return f"Drive'a aktarılıyor · %{ratio * 100:.0f}" + (f" · {note}" if note else "")
        return note or "Drive'a aktarılıyor…"

    def make_hook(self, job_id, cancel):
        def hook(d):
            if cancel.is_set():
                raise jobs.JobError("İptal edildi.")
            if d.get("status") == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate")
                done = d.get("downloaded_bytes") or 0
                ratio = done / total if total else None
                speed = format_size(d.get("speed"))
                eta = d.get("eta")
                parts = [f"%{ratio * 100:.0f}" if ratio is not None else format_size(done) or "İniyor"]
                if speed:
                    parts.append(f"{speed}/sn")
                if eta:
                    parts.append(f"{int(eta) // 60}:{int(eta) % 60:02d} kaldı")
                self.ui_events.put(("progress", (job_id, ratio, "  ·  ".join(parts))))
            elif d.get("status") == "finished":
                self.ui_events.put(("progress", (job_id, None, "Birleştiriliyor…")))
        return hook

    # --- Olay pompası (tüm arayüz güncellemeleri ana thread'de) ----------
    def pump_events(self):
        try:
            while True:
                kind, data = self.ui_events.get_nowait()
                self.handle_event(kind, data)
        except queue.Empty:
            pass
        self.after(80, self.pump_events)

    def handle_event(self, kind, data):
        if kind == "incoming":
            if data.get("focusOnly"):
                self.bring_to_front()
            else:
                self.accept_job(jobs.job_from_payload(data), from_protocol=bool(data.get("fromProtocol")))
        elif kind == "formats":
            self.apply_formats(*data)
        elif kind == "formats_error":
            self.fetch_btn.configure(state="normal", text="Kaliteleri getir")
            self.set_status(data, ERR)
        elif kind == "ytdlp_ready":
            self.ytdlp_label.configure(text=f"yt-dlp {data} indirildi · yeniden açınca devreye girer",
                                       text_color=OK)
        elif kind == "status":
            self.set_status(*data)
        elif kind == "drive_state":
            self.apply_drive_state(data)
        elif kind == "progress":
            job_id, ratio, text = data
            row = self.rows.get(job_id)
            if row and row.winfo_exists():
                row.set_progress(ratio, text)
        elif kind == "done":
            job_id, path, title, job, label = data
            row = self.rows.get(job_id)
            if row and row.winfo_exists():
                row.set_title(title or row.title_label.cget("text"))
                shown = path if job.target == "drive" else os.path.basename(str(path))
                row.set_done(path, f"{label}  ·  {shown}")
            self.add_history(title, path, detect_source(job.display_url), job.target)
        elif kind == "failed":
            job_id, text = data
            row = self.rows.get(job_id)
            if row and row.winfo_exists():
                row.set_failed(text)

    # --- Geçmiş ----------------------------------------------------------
    def add_history(self, title, path, source, target):
        self.history.insert(0, {
            "title": title or "Video", "path": str(path), "source": source, "target": target,
            "date": datetime.now().strftime("%Y-%m-%d %H:%M"),
        })
        del self.history[300:]
        try:
            HISTORY_FILE.write_text(json.dumps(self.history, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError:
            pass
        self.refresh_history()

    def refresh_history(self):
        for child in self.history_frame.winfo_children():
            child.destroy()
        if not self.history:
            ctk.CTkLabel(self.history_frame, text="Henüz indirme yok.", font=font(13), text_color=FAINT).grid(
                row=0, column=0, pady=40)
            return
        for i, item in enumerate(self.history[:100]):
            row = ctk.CTkFrame(self.history_frame, fg_color=SURFACE, corner_radius=10)
            row.grid(row=i, column=0, sticky="ew", padx=8, pady=3)
            row.grid_columnconfigure(0, weight=1)
            title = item.get("title", "Video")
            ctk.CTkLabel(row, text=title if len(title) < 90 else title[:87] + "…", font=font(13, "bold"),
                         text_color=TEXT, anchor="w").grid(row=0, column=0, sticky="ew", padx=14, pady=(8, 0))
            where = "☁ Drive" if item.get("target") == "drive" else "⤓ Bilgisayar"
            meta = f"{item.get('date', '')}  ·  {item.get('source', '')}  ·  {where}"
            ctk.CTkLabel(row, text=meta, font=font(11), text_color=FAINT, anchor="w").grid(
                row=1, column=0, sticky="ew", padx=14, pady=(0, 8))
            if item.get("target") != "drive":
                ctk.CTkButton(row, text="Göster", width=70, height=28, corner_radius=8, fg_color="transparent",
                              hover_color=SURFACE_2, text_color=MUTED, font=font(12),
                              command=lambda p=item.get("path"): open_in_explorer(p)).grid(
                    row=0, column=1, rowspan=2, padx=10)


def run_ytdlp_worker(args):
    """Paketlenmiş exe içinde yt-dlp'yi alt süreç olarak çalıştırır (Drive akışı için)."""
    if sys.stdout is None:
        sys.stdout = io.TextIOWrapper(os.fdopen(1, "wb", buffering=0), encoding="utf-8", write_through=True)
    if sys.stderr is None:
        sys.stderr = io.TextIOWrapper(os.fdopen(2, "wb", buffering=0), encoding="utf-8", errors="replace",
                                      write_through=True)
    import yt_dlp
    try:
        yt_dlp.main(args)
    except SystemExit as e:
        sys.exit(e.code)


def main():
    if sys.argv[1:2] == ["--ytdlp-worker"]:
        run_ytdlp_worker(sys.argv[2:])
        return
    cfg = bridge.load_config()
    url = extract_start_url(sys.argv)
    if bridge.forward_to_running({"pageUrl": url, "fromProtocol": True} if url else {}, cfg["token"]):
        return
    jobs.cleanup_stale_cookie_files()
    ctk.set_appearance_mode("dark")
    app = VideoIndiriciApp(cfg, url)
    app.mainloop()


if __name__ == "__main__":
    main()
