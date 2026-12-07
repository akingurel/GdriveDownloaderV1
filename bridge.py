"""Tarayıcı eklentisi ile masaüstü uygulaması arasındaki yerel köprü.

Uygulama 127.0.0.1 üzerinde küçük bir HTTP dinleyicisi açar. Eklenti yakaladığı
videoyu (adres, referer, çerezler) buraya JSON olarak gönderir. Aynı dinleyici
uygulamanın tek kopya çalışmasını da sağlar: ikinci kopya işini ilkine iletir.
"""

import json
import os
import secrets
import socket
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_ID = "videoindirici"
from version import __version__ as VERSION  # noqa: E402  tek kaynak: version.py
DEFAULT_PORT = int(os.environ.get("VI_PORT") or 47613)  # VI_PORT yalnız geliştirme/test içindir
MAX_BODY = 2 * 1024 * 1024
EXTENSION_ORIGINS = ("chrome-extension://", "moz-extension://")


def config_dir() -> Path:
    base = os.environ.get("APPDATA") or str(Path.home())
    path = Path(base) / "VideoIndirici"
    path.mkdir(parents=True, exist_ok=True)
    return path


def config_path() -> Path:
    return config_dir() / "config.json"


def load_config() -> dict:
    cfg = {}
    try:
        cfg = json.loads(config_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cfg = {}
    changed = False
    if not cfg.get("token"):
        cfg["token"] = secrets.token_urlsafe(24)
        changed = True
    cfg.setdefault("rclone_remote", "gdrive")
    cfg.setdefault("drive_folder", "Omreel")  # mevcut kurulumlar kendi klasörünü (VideoIndirici) korur
    cfg.setdefault("last_target", "local")
    # indirme ve görünüm varsayılanları (Ayarlar)
    cfg.setdefault("language", "tr")
    cfg.setdefault("max_height", 1080)
    cfg.setdefault("container", "mp4")
    cfg.setdefault("mode", "video")
    cfg.setdefault("audio_format", "mp3")
    if changed:
        save_config(cfg)
    return cfg


def save_config(cfg: dict) -> None:
    try:
        config_path().write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError:
        pass


def is_authorized(headers, token: str) -> bool:
    origin = (headers.get("Origin") or "").strip()
    if origin:
        # Tarayıcıdaki bir web sayfası Origin'i taklit edemez; yalnız eklentiler geçer.
        return origin.startswith(EXTENSION_ORIGINS)
    supplied = headers.get("X-Token") or ""
    return bool(token) and secrets.compare_digest(supplied, token)


def _make_handler(on_job, token, info=None):
    class Handler(BaseHTTPRequestHandler):
        server_version = "VideoIndirici"

        def log_message(self, *args):  # sessiz: başlıklar/çerezler loga düşmesin
            return

        def _send(self, code, payload):
            body = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/ping":
                extra = info() if info else {}
                self._send(200, {"app": APP_ID, "version": VERSION, **extra})
            else:
                self._send(404, {"error": "bulunamadi"})

        def do_POST(self):
            if self.path != "/download":
                self._send(404, {"error": "bulunamadi"})
                return
            if not is_authorized(self.headers, token):
                self._send(403, {"error": "yetkisiz"})
                return
            if not (self.headers.get("Content-Type") or "").startswith("application/json"):
                self._send(415, {"error": "json bekleniyor"})
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = 0
            if length <= 0:
                self._send(400, {"error": "bos govde"})
                return
            if length > MAX_BODY:
                self._send(413, {"error": "govde cok buyuk"})
                return
            try:
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                self._send(400, {"error": "gecersiz json"})
                return
            if not isinstance(payload, dict) or not (payload.get("pageUrl") or payload.get("mediaUrl")):
                self._send(400, {"error": "adres yok"})
                return
            try:
                on_job(payload)
            except Exception:
                self._send(500, {"error": "uygulama isi alamadi"})
                return
            self._send(200, {"ok": True})

    return Handler


class _ExclusiveServer(ThreadingHTTPServer):
    # Windows'ta SO_REUSEADDR aynı portun ikinci kez açılmasına izin verir;
    # tek kopya kontrolü bozulmasın diye portu özel kullanıma alıyoruz.
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def start_server(on_job, token: str, port: int = DEFAULT_PORT, info=None):
    """Dinleyiciyi arka planda başlatır. Port doluysa None döner."""
    try:
        server = _ExclusiveServer(("127.0.0.1", port), _make_handler(on_job, token, info))
    except OSError:
        return None
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def ping(port: int = DEFAULT_PORT, timeout: float = 1.0) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/ping", timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8")).get("app") == APP_ID
    except (OSError, ValueError, urllib.error.URLError):
        return False


def forward_to_running(payload: dict, token: str, port: int = DEFAULT_PORT) -> bool:
    """Çalışan kopyaya iş iletir. payload boşsa yalnız pencereyi öne getirmek için ping atar."""
    if not ping(port):
        return False
    if not payload:
        payload = {"focusOnly": True, "pageUrl": "about:focus"}
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/download",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "X-Token": token},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=3) as resp:
            return resp.status == 200
    except (OSError, urllib.error.URLError):
        return False
