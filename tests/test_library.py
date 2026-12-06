import os
import tempfile
import unittest

import jobs
import library


def touch(folder, name, size=10, mtime=None):
    path = os.path.join(folder, name)
    with open(path, "wb") as f:
        f.write(b"x" * size)
    if mtime:
        os.utime(path, (mtime, mtime))
    return path


class SeriesTests(unittest.TestCase):
    def test_split_series(self):
        self.assertEqual(library.split_series("Kurs - Bölüm 3"), ("Kurs", 3))
        self.assertEqual(library.split_series("Python Ders 12"), ("Python", 12))
        self.assertEqual(library.split_series("Dizi S01E05"), ("Dizi", 5))
        self.assertEqual(library.split_series("Kurs - Bölüm 3 (2)"), ("Kurs", 3))
        self.assertEqual(library.split_series("Big Buck Bunny"), ("Big Buck Bunny", None))
        self.assertEqual(library.split_series("2026"), ("2026", None))  # yalnız sayı: seri değil

    def test_group_needs_two_episodes_and_sorts_by_number(self):
        entries = [
            {"id": "a", "name": "Kurs - Bölüm 10", "series": "Kurs", "number": 10, "mtime": 5},
            {"id": "b", "name": "Film", "series": "Film", "number": None, "mtime": 4},
            {"id": "c", "name": "Kurs - Bölüm 2", "series": "Kurs", "number": 2, "mtime": 3},
            {"id": "d", "name": "Tek 1", "series": "Tek", "number": 1, "mtime": 2},
        ]
        groups = library.group(entries)
        self.assertEqual(groups[0]["series"], "Kurs")
        self.assertEqual([x["id"] for x in groups[0]["items"]], ["c", "a"])
        self.assertEqual([g["series"] for g in groups[1:]], [None, None])


class ScanTests(unittest.TestCase):
    def test_scan_filters_media_and_skips_partials(self):
        with tempfile.TemporaryDirectory() as d:
            touch(d, "Kurs - Bölüm 1.mp4", mtime=100)
            touch(d, "Kurs - Bölüm 2.mkv", mtime=200)
            touch(d, "yarim.mp4.part")
            touch(d, "belge.pdf")
            touch(d, "bos.mp4", size=0)
            os.mkdir(os.path.join(d, "alt.mp4"))
            entries = library.scan(d, [{"path": os.path.join(d, "Kurs - Bölüm 2.mkv"), "source": "YouTube", "id": "h1"}])
        self.assertEqual([e["name"] for e in entries], ["Kurs - Bölüm 2", "Kurs - Bölüm 1"])
        self.assertEqual(entries[0]["source"], "YouTube")
        self.assertEqual(entries[0]["historyId"], "h1")
        self.assertEqual(entries[0]["number"], 2)

    def test_ids_are_stable_and_distinct(self):
        self.assertEqual(library.file_id("C:/a/b.mp4"), library.file_id("C:/a/b.mp4"))
        self.assertNotEqual(library.file_id("C:/a/b.mp4"), library.file_id("C:/a/c.mp4"))


class RenameTests(unittest.TestCase):
    def test_rename_keeps_extension_and_avoids_collision(self):
        with tempfile.TemporaryDirectory() as d:
            src = touch(d, "eski.mp4")
            touch(d, "Yeni.mkv")
            new = library.rename(src, "Yeni")
            self.assertEqual(os.path.basename(new), "Yeni (2).mp4")
            self.assertTrue(os.path.exists(new))
            self.assertFalse(os.path.exists(src))

    def test_rename_cleans_dangerous_names(self):
        with tempfile.TemporaryDirectory() as d:
            src = touch(d, "a.mp4")
            new = library.rename(src, "..\\..\\dışarı:kaç")
            self.assertEqual(os.path.dirname(new), d)
            self.assertEqual(os.path.basename(new), "dışarı_kaç.mp4")

    def test_rename_case_only(self):
        with tempfile.TemporaryDirectory() as d:
            src = touch(d, "ders.mp4")
            new = library.rename(src, "Ders")
            self.assertEqual(os.path.basename(new), "Ders.mp4")
            self.assertEqual(os.listdir(d), ["Ders.mp4"])

    def test_empty_name_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            src = touch(d, "a.mp4")
            with self.assertRaises(jobs.JobError):
                library.rename(src, "  ...  ")


class TrashTests(unittest.TestCase):
    # Gerçek Geri Dönüşüm Kutusu'na dosya bırakır; yalnız VI_TRASH_TEST=1 ile çalışır.
    @unittest.skipUnless(os.name == "nt" and os.environ.get("VI_TRASH_TEST") == "1", "Windows + VI_TRASH_TEST=1")
    def test_to_recycle_bin_removes_file(self):
        with tempfile.TemporaryDirectory() as d:
            path = touch(d, "cop_kutusu_testi_video_indirici.mp4")
            library.to_recycle_bin(path)
            self.assertFalse(os.path.exists(path))


class StatsTests(unittest.TestCase):
    def test_parse_rclone_stats(self):
        line = "2026/12/07 10:00:01 INFO  :   12.500 MiB / 50 MiB, 25%, 3.125 MiB/s, ETA 12s"
        ratio, speed, eta = library.parse_rclone_stats(line)
        self.assertAlmostEqual(ratio, 0.25)
        self.assertAlmostEqual(speed, 3.125 * 1024 * 1024)
        self.assertEqual(eta, "12s")
        self.assertEqual(library.parse_rclone_stats("başka satır"), (None, None, None))


if __name__ == "__main__":
    unittest.main()
