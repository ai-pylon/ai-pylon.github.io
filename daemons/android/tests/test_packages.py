import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import package_usb
import pylon_runtime
import pylon_bundles


class PackageTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.info, raw = package_usb.pack(ROOT / "examples/capacity")
        self.file = self.root / pylon_bundles.filename(self.info["id"])
        self.file.write_bytes(raw)

    def call(self, **changes):
        req = dict(package="tools/capacity", operation="estimate",
                   params=dict(file_mib=100, reserve_mib=1024))
        req.update(changes)
        return json.loads(pylon_runtime.invoke("android/packages", "call", json.dumps(req),
                           json.dumps({"free_bytes": 1540 * 1048576}), self.root))

    def test_package(self):
        self.assertEqual(pylon_bundles.inventory(self.root)["packages"], [self.info])
        self.assertEqual(self.call()["count"], 5)
        self.assertEqual(self.call()["remaining_mib"], 16)
        for name in ["../test", "tools/../test", "android/device", "tools/capacity.py", None]:
            self.assertFalse(self.call(package=name)["ok"])
        self.assertFalse(self.call(operation="install")["ok"])
        self.assertFalse(self.call(params=[])["ok"])

    def test_review_requires_local_activation(self):
        import base64
        raw = self.file.read_bytes()
        encoded = base64.b64encode(raw).decode()
        self.file.unlink()
        info = json.loads(pylon_bundles.review(self.root, encoded))
        self.assertEqual(info, self.info)
        self.assertFalse(self.file.exists())
        pylon_bundles.review(self.root, encoded, True)
        self.assertEqual(self.file.read_bytes(), raw)
        with self.assertRaises(ValueError):
            pylon_bundles.review(self.root, encoded, True)
        self.assertEqual(self.file.read_bytes(), raw)

    def test_broken(self):
        self.file.write_bytes(b"broken")
        self.assertFalse(self.call()["ok"])
        self.assertEqual(pylon_bundles.inventory(self.root)["invalid"], 1)
        with zipfile.ZipFile(self.file, "w") as archive:
            archive.writestr("../impl/core.py", "raise AssertionError")
            archive.writestr("manifest.json", "{}")
        self.assertFalse(self.call()["ok"])


if __name__ == "__main__":
    unittest.main()
