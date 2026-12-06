"""İndirilen dosyalar: tarama, seri gruplama, yeniden adlandırma, Geri Dönüşüm Kutusu'na silme,
kapak üretme ve Drive'a taşıma.

Arayüz dosya yolu göndermez; her dosyaya taramada üretilen kimlikle erişilir. Böylece web
içeriğinden gelen bir metin, klasör dışındaki bir dosyaya işlem yaptıramaz.
"""

import ctypes
import hashlib
import os
import re
import shutil
import subprocess
import threading

import jobs

VIDEO_EXTS = {"mp4", "mkv", "webm", "mov", "m4v", "ts", "avi", "flv", "wmv", "mpg", "mpeg"}
AUDIO_EXTS = {"mp3", "m4a", "opus", "ogg", "wav", "flac", "aac"}
MEDIA_EXTS = VIDEO_EXTS | AUDIO_EXTS
MAX_FILES = 2000
CREATE_NO_WINDOW = 0x08000000 if os.name == "nt" else 0

# "Ders 3", "Bölüm 12", "S01E05", "Part 2", "ep.7", "- 04" ...
_SERIES = re.compile(
    r"^(?P<name>.*?)[\s._-]*"
    r"(?:(?:bölüm|bolum|ders|kısım|kisim|part|episode|ep|e|s\d{1,2}e)\.?\s*)?"
    r"(?P<num>\d{1,4})(?:\s*\(\d+\))?\s*$",
    re.IGNORECASE,
)
_DUP_SUFFIX = re.compile(r"\s*\(\d+\)\s*$")


def file_id(path: str) -> str:
    return hashlib.sha1(os.path.normcase(os.path.abspath(path)).encode("utf-8")).hexdigest()[:16]


def split_series(stem: str):
    """('Kurs - Bölüm 3' -> ('Kurs', 3)). Numara yoksa (stem, None)."""
    clean = _DUP_SUFFIX.sub("", stem).strip()
    m = _SERIES.match(clean)
    if not m or not m.group("name").strip(" -_.:"):
        return clean, None
    name = m.group("name").strip(" -_.:")
    return name, int(m.group("num"))


def scan(folder: str, history=None):
    """Klasördeki medya dosyaları (alt klasörlere inmez), yeniden eskiye."""
    history = history or []
    by_path = {os.path.normcase(os.path.abspath(r.get("path", ""))): r for r in history if r.get("path")}
    entries = []
    try:
        names = os.listdir(folder)
    except OSError:
        return []
    for name in names:
        stem, dot, ext = name.rpartition(".")
        if not dot or ext.lower() not in MEDIA_EXTS:
            continue
        path = os.path.join(folder, name)
        try:
            st = os.stat(path)
        except OSError:
            continue
        if not os.path.isfile(path) or st.st_size == 0:
            continue
        record = by_path.get(os.path.normcase(os.path.abspath(path)), {})
        series, number = split_series(stem)
        entries.append({
            "id": file_id(path), "name": stem, "ext": ext.lower(), "path": path,
            "size": st.st_size, "mtime": st.st_mtime, "series": series, "number": number,
            "source": record.get("source", ""), "historyId": record.get("id", ""),
            "kind": "audio" if ext.lower() in AUDIO_EXTS else "video",
        })
    entries.sort(key=lambda e: e["mtime"], reverse=True)
    return entries[:MAX_FILES]


def group(entries):
    """En az iki numaralı bölümü olan seriler bir grupta toplanır; gerisi tek başına kalır.
    Sonuç: [{'series': ad|None, 'items': [...]}], en yeni değişiklik başta."""
    buckets = {}
    for e in entries:
        if e["number"] is not None:
            buckets.setdefault(e["series"].lower(), []).append(e)
    groups, used = [], set()
    for e in entries:
        if e["id"] in used:
            continue
        bucket = buckets.get(e["series"].lower()) if e["number"] is not None else None
        if bucket and len(bucket) >= 2:
            items = sorted(bucket, key=lambda x: (x["number"], x["name"]))
            used.update(x["id"] for x in items)
            groups.append({"series": e["series"], "items": items})
        else:
            used.add(e["id"])
            groups.append({"series": None, "items": [e]})
    return groups


def rename(path: str, new_stem: str) -> str:
    """Uzantı korunur; ad temizlenir; çakışırsa '(2)' eklenir. Yeni yolu döndürür."""
    stem = jobs.clean_file_name(new_stem)
    if not stem:
        raise jobs.JobError("Geçerli bir ad yazın.")
    folder, name = os.path.split(path)
    ext = name.rpartition(".")[2]
    current_stem = name.rpartition(".")[0]
    if stem == current_stem:
        return path
    target_stem = stem if stem.lower() == current_stem.lower() else jobs.unique_local_stem(folder, stem)
    target = os.path.join(folder, f"{target_stem}.{ext}")
    try:
        os.replace(path, target) if stem.lower() == current_stem.lower() else os.rename(path, target)
    except OSError as e:
        raise jobs.JobError(f"Ad değiştirilemedi: {e.strerror or e}")
    return target


def to_recycle_bin(path: str) -> None:
    """Dosyayı kalıcı silmeden Geri Dönüşüm Kutusu'na taşır (Windows SHFileOperation)."""
    if os.name != "nt":
        raise jobs.JobError("Geri Dönüşüm Kutusu yalnız Windows'ta destekleniyor.")

    class SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [("hwnd", ctypes.c_void_p), ("wFunc", ctypes.c_uint), ("pFrom", ctypes.c_wchar_p),
                    ("pTo", ctypes.c_wchar_p), ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", ctypes.c_int),
                    ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", ctypes.c_wchar_p)]

    FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_SILENT, FOF_NOERRORUI = 3, 0x40, 0x10, 0x4, 0x400
    op = SHFILEOPSTRUCTW(wFunc=FO_DELETE, pFrom=os.path.abspath(path) + "\0",
                         fFlags=FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI)
    result = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    if result != 0 or op.fAnyOperationsAborted or os.path.exists(path):
        raise jobs.JobError("Dosya Geri Dönüşüm Kutusu'na taşınamadı (açık olabilir).")


def make_cover(path: str, out_path: str, duration_hint: float | None = None) -> bool:
    """ffmpeg ile videodan küçük bir kare alır. Yalnız yerel dosya; ağ yok, çerez yok."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False
    at = "8" if not duration_hint else str(max(1, min(int(duration_hint * 0.15), 120)))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    for seek in (at, "1", "0"):
        try:
            subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-ss", seek, "-i", path,
                            "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "5", out_path],
                           capture_output=True, timeout=30, creationflags=CREATE_NO_WINDOW)
        except (OSError, subprocess.TimeoutExpired):
            return False
        if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
            return True
    return False


_RCLONE_STATS = re.compile(r"(\d+)%.*?,\s*([\d.]+\s*[KMGT]?i?B)/s(?:,\s*ETA\s*([\w:]+))?")
_UNIT = {"B": 1, "KiB": 1024, "MiB": 1024 ** 2, "GiB": 1024 ** 3, "TiB": 1024 ** 4,
         "KB": 1000, "MB": 1000 ** 2, "GB": 1000 ** 3, "TB": 1000 ** 4}


def parse_rclone_stats(line: str):
    """'… 42%, 3.512 MiB/s, ETA 10s' -> (0.42, bayt/sn, '10s'). Eşleşmezse (None, None, None)."""
    m = _RCLONE_STATS.search(line)
    if not m:
        return None, None, None
    number, unit = re.match(r"([\d.]+)\s*(\S+)", m.group(2)).groups()
    return int(m.group(1)) / 100, float(number) * _UNIT.get(unit, 1), m.group(3)


def move_to_drive(path: str, remote: str, folder: str, on_progress=None, cancel_event=None) -> str:
    """Yerel dosyayı Drive'a yükler; yükleme tamamlanınca yereldekini siler (rclone moveto).
    Aynı adda dosya varsa Drive'da '(2)' eklenir. Drive yolunu döndürür."""
    rclone = jobs.require_rclone()
    cancel_event = cancel_event or threading.Event()
    name = os.path.basename(path)
    final = jobs.unique_drive_name(rclone, remote, folder, name)
    dest = f"{remote}:{folder}/{final}"
    proc = subprocess.Popen(
        [rclone, "moveto", path, dest, "--stats", "1s", "--stats-one-line", "-v",
         "--drive-chunk-size", "32M", "--low-level-retries", "20"],
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=CREATE_NO_WINDOW,
    )
    tail = []
    try:
        for raw in iter(proc.stderr.readline, b""):
            if cancel_event.is_set():
                jobs.kill_tree(proc)
                raise jobs.JobError("İptal edildi; dosya bilgisayarda kaldı.")
            line = raw.decode("utf-8", "replace").strip()
            if not line:
                continue
            tail = (tail + [line])[-8:]
            ratio, speed, eta = parse_rclone_stats(line)
            if on_progress and ratio is not None:
                on_progress(ratio, "Drive'a taşınıyor", speed, eta or "")
        if proc.wait() != 0:
            raise jobs.JobError("Drive'a taşınamadı: " + jobs.drive_error("\n".join(tail)))
        if os.path.exists(path):
            raise jobs.JobError("Dosya yüklendi ama bilgisayardan silinemedi.")
        return dest
    finally:
        if proc.poll() is None:
            jobs.kill_tree(proc)
