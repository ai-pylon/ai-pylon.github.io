import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
import pylon_runtime


class EmbeddedTests(unittest.TestCase):
    def invoke(self, op="status", args=None, **changes):
        state = dict(ok=True, battery_pct=15, charging=False, free_bytes=10, total_bytes=100)
        state.update(changes)
        return json.loads(pylon_runtime.invoke("android/device", op, json.dumps(args or {}), json.dumps(state)))

    def test_thresholds(self):
        self.assertEqual(self.invoke()["warnings"], ["low_battery", "low_storage"])
        self.assertEqual(self.invoke(charging=True, args={"low_storage_pct": 9})["warnings"], [])
        self.assertEqual(self.invoke(battery_pct=-1, total_bytes=0)["warnings"],
                         ["battery_unknown", "storage_unknown"])
        for invalid in (True, -1, 101, "10"):
            self.assertFalse(self.invoke(args={"low_battery_pct": invalid})["ok"])

    def test_dispatch(self):
        self.assertFalse(self.invoke("eval")["ok"])
        self.assertEqual(self.invoke()["runtime"]["engine"], "cpython")
        self.assertFalse(json.loads(pylon_runtime.invoke("other/app", "status", "{}", "{}"))["ok"])


if __name__ == "__main__":
    unittest.main()
