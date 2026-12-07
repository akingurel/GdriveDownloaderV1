import json
import os
import re
import unittest

import bridge
import version

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class VersionTests(unittest.TestCase):
    def test_semver_format(self):
        self.assertRegex(version.__version__, r"^\d+\.\d+\.\d+$")

    def test_extension_manifest_matches(self):
        with open(os.path.join(ROOT, "browser_extension", "manifest.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["version"], version.__version__)

    def test_bridge_reports_app_version(self):
        self.assertEqual(bridge.VERSION, version.__version__)

    def test_changelog_has_current_version(self):
        with open(os.path.join(ROOT, "CHANGELOG.md"), encoding="utf-8") as f:
            text = f.read()
        self.assertTrue(re.search(rf"^## \[{re.escape(version.__version__)}\]", text, re.M),
                        "CHANGELOG.md'de bu sürümün bölümü yok")

    def test_version_tuple(self):
        self.assertEqual(version.version_tuple("0.5.2"), (0, 5, 2, 0))


if __name__ == "__main__":
    unittest.main()
