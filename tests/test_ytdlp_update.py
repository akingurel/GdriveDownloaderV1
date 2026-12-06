import os
import subprocess
import sys
import tempfile
import unittest
import zipfile

import ytdlp_update

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class VersionTests(unittest.TestCase):
    def test_newer(self):
        self.assertTrue(ytdlp_update.is_newer("2026.12.06", "2026.08.19"))
        self.assertTrue(ytdlp_update.is_newer("2026.12.06.1", "2026.12.06"))
        self.assertFalse(ytdlp_update.is_newer("2026.08.19", "2026.08.19"))
        self.assertFalse(ytdlp_update.is_newer("2025.01.01", "2026.08.19"))

    def test_expected_sha(self):
        sums = "aaa  yt-dlp.exe\nBBB123  yt-dlp\nccc  yt-dlp_linux\n"
        self.assertEqual(ytdlp_update.expected_sha256(sums), "bbb123")
        self.assertIsNone(ytdlp_update.expected_sha256("aaa  yt-dlp.exe\n"))


def run_loader(env_zip):
    """Yükleyiciyi temiz bir süreçte çalıştırıp (kaynak, yt_dlp yolu) döndürür."""
    code = ("import ytdlp_loader, yt_dlp; "
            "print(ytdlp_loader.SOURCE); print(yt_dlp.__file__)")
    env = dict(os.environ, VI_YTDLP_ZIP=env_zip, PYTHONIOENCODING="utf-8")
    out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env,
                         capture_output=True, text=True, encoding="utf-8", timeout=120)
    return out.stdout.splitlines()


class LoaderTests(unittest.TestCase):
    def test_broken_package_falls_back_to_bundled(self):
        with tempfile.TemporaryDirectory() as d:
            bad = os.path.join(d, "yt-dlp.zip")
            with zipfile.ZipFile(bad, "w") as z:
                z.writestr("yt_dlp/__init__.py", "raise ImportError('bu surum bozuk')\n")
            source, path = run_loader(bad)
        self.assertEqual(source, "bundled")
        self.assertNotIn("yt-dlp.zip", path)

    def test_valid_package_is_used(self):
        with tempfile.TemporaryDirectory() as d:
            good = os.path.join(d, "yt-dlp.zip")
            with zipfile.ZipFile(good, "w") as z:
                z.writestr("yt_dlp/__init__.py", "__file__ = __file__\n")
                z.writestr("yt_dlp/version.py", "__version__ = '2099.01.01'\n")
            source, path = run_loader(good)
        self.assertEqual(source, "updated")
        self.assertIn("yt-dlp.zip", path)

    def test_already_imported_ytdlp_is_left_alone(self):
        with tempfile.TemporaryDirectory() as d:
            good = os.path.join(d, "yt-dlp.zip")
            with zipfile.ZipFile(good, "w") as z:
                z.writestr("yt_dlp/__init__.py", "")
                z.writestr("yt_dlp/version.py", "__version__ = '2099.01.01'\n")
            code = ("import yt_dlp, yt_dlp.extractor, ytdlp_loader; "
                    "print(ytdlp_loader.SOURCE); print('yt_dlp.extractor' in __import__('sys').modules)")
            env = dict(os.environ, VI_YTDLP_ZIP=good, PYTHONIOENCODING="utf-8")
            out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True,
                                 text=True, encoding="utf-8", timeout=120).stdout.splitlines()
        self.assertEqual(out, ["bundled", "True"])

    def test_missing_package_uses_bundled(self):
        source, _ = run_loader(os.path.join(tempfile.gettempdir(), "yok-boyle-bir-dosya.zip"))
        self.assertEqual(source, "bundled")


if __name__ == "__main__":
    unittest.main()
