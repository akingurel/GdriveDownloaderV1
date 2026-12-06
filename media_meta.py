"""Kapak görseli ve ambiyans rengi.

Arayüz kapakları doğrudan web'den yüklemez (CSP yalnız data: görsele izin verir); kapak burada
indirilir, küçültülür ve data: URI olarak verilir. Aynı görselden pencereye yayılacak vurgu rengi
de çıkarılır.
"""

import base64
import colorsys
import io
import urllib.request

from PIL import Image

DEFAULT_ACCENT = "#F28C38"
MAX_BYTES = 4 * 1024 * 1024
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"


def fetch_image(url: str, referer: str = "", timeout: float = 10.0):
    if not url or not url.startswith(("http://", "https://")):
        return None
    headers = {"User-Agent": UA}
    if referer:
        headers["Referer"] = referer
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout) as resp:
            data = resp.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            return None
        image = Image.open(io.BytesIO(data))
        image.load()
        return image.convert("RGB")
    except Exception:
        return None


def accent_from(image) -> str:
    """Görselin canlı ve okunaklı baskın rengini seçer; griler ve aşırı koyular elenir."""
    small = image.copy()
    small.thumbnail((96, 96))
    palette = small.quantize(colors=12, method=Image.Quantize.MEDIANCUT)
    colors = palette.getpalette()[: 12 * 3]
    counts = sorted(palette.getcolors() or [], reverse=True)
    best, best_score = None, -1.0
    for count, index in counts:
        r, g, b = colors[index * 3: index * 3 + 3]
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        if s < 0.25 or l < 0.18 or l > 0.85:
            continue
        score = count * (0.4 + s) * (1 - abs(l - 0.55))
        if score > best_score:
            best, best_score = (h, l, s), score
    if best is None:
        return DEFAULT_ACCENT
    h, l, s = best
    # Koyu zemin üstünde okunaklı olsun: açıklığı ve doygunluğu makul aralığa çek.
    l = min(max(l, 0.55), 0.68)
    s = min(max(s, 0.55), 0.85)
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return "#{:02X}{:02X}{:02X}".format(int(r * 255), int(g * 255), int(b * 255))


def to_data_uri(image, width: int = 480) -> str:
    image = image.copy()
    image.thumbnail((width, width))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=82, optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


def cover(url: str, referer: str = ""):
    """(data_uri, accent) ya da (None, varsayılan vurgu)."""
    image = fetch_image(url, referer)
    if image is None:
        return None, DEFAULT_ACCENT
    return to_data_uri(image), accent_from(image)


def best_thumbnail(info: dict) -> str:
    """yt-dlp bilgisinden en uygun kapak adresi (çok büyük olmayan, en geniş)."""
    thumbs = [t for t in (info.get("thumbnails") or []) if (t.get("url") or "").startswith("http")]
    if thumbs:
        def width(t):
            w = t.get("width") or 0
            return w if w <= 1280 else -w
        thumbs.sort(key=width, reverse=True)
        return thumbs[0]["url"]
    return info.get("thumbnail") or ""
