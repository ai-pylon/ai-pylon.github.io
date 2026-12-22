"""Smoke the exact optional Android archive, isolated from the desktop host."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile


class EmbeddedHomeTest(unittest.TestCase):
    def test_private_payload(self):
        android = Path(__file__).resolve().parents[1]
        if not (android.parents[2]/"pylon-server/fwk/apphost.py").is_file():
            self.skipTest("private pylon-server checkout unavailable")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            archive = root/"embedded-home.zip"
            subprocess.run([sys.executable, "-B", str(android/"pack_home.py"), str(archive)], check=True)
            with zipfile.ZipFile(archive) as z:
                self.assertIn("catalog.json", z.namelist())
                for name in z.namelist():
                    self.assertNotIn(Path(name).name, ("config.json", ".gateway-secret","registrar-token"))
                    self.assertTrue(name.endswith((".py",".json",".css",".js",".htm")))
            subprocess.run([sys.executable, "-B", str(Path(__file__).resolve()), str(root)],
                           cwd=root, check=True)

    def test_capability_driven_catalog(self):
        android = Path(__file__).resolve().parents[1]
        if not (android.parents[2] / "pylon-server/fwk/apphost.py").is_file():
            self.skipTest("private pylon-server checkout unavailable")
        sys.path.insert(0, str(android))
        import pack_home

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            archive = root / "embedded-home-ext.zip"
            custom = list(pack_home.DEFAULT_CATALOG[:2]) + [{
                "app_id": "personal/library/music",
                "api_dir": "personal/library/music",
                "title": "Music Player",
                "requires_capabilities": ["cap:audio.play"],
                "optional_dependencies": ["nonexistent_desktop_dep"],
                "pages": [],
            }]
            pack_home.pack(archive, catalog=custom)
            # Minimal 2-app regression archive
            minimal = root / "embedded-home-min.zip"
            pack_home.pack(minimal, catalog=pack_home.DEFAULT_CATALOG[:2])
            with self.assertRaises(ValueError):
                pack_home.pack(root / "bad.zip", catalog=[{"app_id": "invalid_single_part"}])
            subprocess.run([sys.executable, "-B", str(Path(__file__).resolve()), str(root), "capability"],
                           cwd=root, check=True)
            subprocess.run([sys.executable, "-B", str(Path(__file__).resolve()), str(root), "minimal"],
                           cwd=root, check=True)

    def test_registrar_android_home_security(self):
        import asyncio
        from unittest import mock

        android = Path(__file__).resolve().parents[1]
        server = android.parents[2] / "pylon-server"
        if not (server / "api/providers/pylon/impl/core.py").is_file():
            self.skipTest("private pylon-server checkout unavailable")
        sys.path.insert(0, str(server))
        sys.path.insert(0, str(server / "api"))
        from providers.pylon.impl import core

        fake_host = {"name": "mobile", "transport": "agent", "address": "managed-android-samsung",
                     "apps": ["android/device"]}
        non_android = {"name": "pc", "transport": "agent", "address": "managed-win-pc",
                       "apps": ["file/vfs"]}
        calls = []

        async def fake_call(h, app, op, args, ctx, **kw):
            calls.append((h["name"], app, op, args, kw))
            if args.get("op") == "status":
                return {"ok": True, "op": "status", "api_version": 1, "data": {"ok": True, "model": "Pixel"}}
            return {"ok": True, "op": args.get("op"), "api_version": 1, "data": {"ok": True}}

        async def run():
            with mock.patch.object(core.hosts, "get", side_effect=lambda n: fake_host if n == "mobile" else (non_android if n == "pc" else None)), \
                 mock.patch.object(core.owners, "refusal", return_value=None), \
                 mock.patch.object(core.transport, "call", side_effect=fake_call):
                # Member rejected
                r = await core._android_home({"host": "mobile", "op": "catalog", "confirm": True}, {"role": "member", "user": "bob"})
                self.assertFalse(r["ok"])
                self.assertEqual(r["category"], "forbidden")
                # Missing confirm rejected
                r = await core._android_home({"host": "mobile", "op": "catalog"}, {"role": "admin"})
                self.assertFalse(r["ok"])
                # Disallowed op rejected
                for bad_op in ("project_list", "../etc/passwd", "", "website_read"):
                    r = await core._android_home({"host": "mobile", "op": bad_op, "confirm": True}, {"role": "admin"})
                    self.assertFalse(r["ok"])
                # Unexpected extra args rejected (no arbitrary URL/headers/cookies)
                for extra in ({"url": "http://127.0.0.1"}, {"headers": {}}, {"cookies": "a=b"}, {"path": "/"}):
                    r = await core._android_home({"host": "mobile", "op": "catalog", "confirm": True, **extra}, {"role": "admin"})
                    self.assertFalse(r["ok"])
                # Wrong device / missing android/device rejected
                r = await core._android_home({"host": "pc", "op": "catalog", "confirm": True}, {"role": "admin"})
                self.assertFalse(r["ok"])
                r = await core._android_home({"host": "missing", "op": "catalog", "confirm": True}, {"role": "admin"})
                self.assertFalse(r["ok"])
                # Allowlisted ops succeed with bounded timeout & direct_only
                for op in ("catalog", "summary", "status", "endpoints"):
                    r = await core._android_home({"host": "mobile", "op": op, "confirm": True}, {"role": "admin"})
                    self.assertTrue(r["ok"])
                self.assertEqual(len(calls), 4)
                for _name, app, op, args, kw in calls:
                    self.assertEqual((app, op), ("android/device", "home_call"))
                    self.assertEqual(kw.get("timeout"), 15)
                    self.assertFalse(kw.get("allow_start"))
                    self.assertTrue(kw.get("direct_only"))
                # Oversized response rejected
                with mock.patch.object(core.transport, "call", return_value={"ok": True, "data": "x" * (300 * 1024)}):
                    r = await core._android_home({"host": "mobile", "op": "catalog", "confirm": True}, {"role": "admin"})
                    self.assertFalse(r["ok"])

        asyncio.run(run())


async def exercise(root):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"python"))
    import embedded_home

    class Android:
        def invoke(self, path, body):
            assert path == "android/device/status"
            return json.dumps(dict(ok=True, battery_pct=8, charging=False, free_bytes=12, total_bytes=24))
    home = embedded_home.Home((root/"embedded-home.zip").read_bytes(),root,Android())
    assert (await home.summary())["ops"] >= 2
    apps = (await home.read("/v1/apps"))[0]["apps"]
    app_ids = {a["app_id"] for a in apps}
    assert {
        "platform/home", "android/device", "android/packages",
        "android/files", "android/automation", "file/vfs", "personal/library/music",
        "platform/feedback", "tools/tool_catalog", "file/zip",
        "ai/vrs", "analytics/csv_viewer", "platform/layers", "sync/file_sync",
    } <= app_ids, app_ids
    loaded = home.loaded_apps()
    assert {"platform/home", "android/device", "platform/feedback", "tools/tool_catalog", "file/zip", "ai/vrs"} <= set(loaded), loaded
    assert (await home.invoke_app("platform/home", "summary", {}))["ok"] is True
    assert (await home.read(embedded_home.STATUS))[0]["warnings"] == ["low_battery"]
    assert "platform/home" in home.host._apps
    assert set(home.host._apps["platform/home"].ops.table) == {"summary"}
    assert all(path.startswith(("/appui/", "/apps/")) for path in home.files)
    ep = await home.registry.attach("test-phone","android",None,[{"name":"cap:pylon.app"}],{})
    assert (await home.summary())["capabilities_online"] == 1
    await home.registry.detach("test-phone",ep)
    assert not (await home.summary())["endpoints"]


async def exercise_capability(root):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
    import embedded_home

    class Android:
        def invoke(self, path, body):
            return json.dumps(dict(ok=True, battery_pct=55, charging=True, free_bytes=100, total_bytes=200))

    home = embedded_home.Home((root / "embedded-home-ext.zip").read_bytes(), root, Android())
    apps = (await home.read("/v1/apps"))[0]["apps"]
    by_id = {a["app_id"]: a for a in apps}
    assert set(by_id) == {"platform/home", "android/device", "personal/library/music"}, by_id
    music = by_id["personal/library/music"]
    assert music["needs_capabilities"] == ["cap:audio.play"]
    assert "python:nonexistent_desktop_dep" in music["missing_prerequisites"]
    assert "package:personal/library/music" in music["missing_prerequisites"]


async def exercise_minimal(root):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
    import embedded_home

    class Android:
        def invoke(self, path, body):
            return json.dumps(dict(ok=True, battery_pct=55, charging=True, free_bytes=100, total_bytes=200))

    min_home = embedded_home.Home((root / "embedded-home-min.zip").read_bytes(), root, Android())
    assert len((await min_home.read("/v1/apps"))[0]["apps"]) == 2


if __name__ == "__main__":
    import asyncio
    mode = sys.argv[2] if len(sys.argv) > 2 else ""
    if mode == "capability":
        asyncio.run(exercise_capability(Path(sys.argv[1])))
    elif mode == "minimal":
        asyncio.run(exercise_minimal(Path(sys.argv[1])))
    else:
        asyncio.run(exercise(Path(sys.argv[1])))
