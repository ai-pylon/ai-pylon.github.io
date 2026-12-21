"""Hermetic tests for daemons/prereqs.py (declared app prerequisites checked on an endpoint)."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import prereqs  # noqa: E402


class PrereqTests(unittest.TestCase):
    def test_validate_kinds(self):
        prereqs.validate([{'pip': 'yt-dlp[default]>=2025.1'}, {'binary': ['deno', 'node']}, {'playwright_browser': 'chromium'}])
        for bad in ([{}], [{'pip': 'a', 'binary': 'b'}], [{'pip': 'x; rm -rf /'}], [{'binary': []}], 'nope'):
            with self.assertRaises(ValueError):
                prereqs.validate(bad)

    def test_versions(self):
        self.assertEqual(prereqs.pip_name('websocket-client>=1.8,<2'), ('websocket-client', '>=1.8,<2'))
        self.assertEqual(prereqs.pip_name('yt-dlp[default]'), ('yt-dlp', ''))
        self.assertTrue(prereqs._satisfies('1.8.0', '>=1.8,<2'))
        self.assertFalse(prereqs._satisfies('2.0', '>=1.8,<2'))

    def test_check_pip_binary_and_platform_filter(self):
        report = prereqs.check([{'pip': 'pip'}, {'pip': 'pip>=999'}, {'pip': 'surely-not-installed-pkg'},
                                {'binary': ['surely-not-a-binary', Path(sys.executable).stem]},
                                {'binary': 'surely-not-a-binary', 'optional': True, 'install': {'linux': 'apt:x', 'windows': 'winget:X'}},
                                {'pip': 'surely-not-installed-pkg', 'platforms': ['darwin-never']}])
        self.assertEqual([i['state'] for i in report['items']], ['ok', 'outdated', 'missing', 'ok', 'missing', 'skipped'])
        self.assertFalse(report['ready'])
        self.assertTrue(report['items'][4]['install'].startswith(('apt:', 'winget:')))
        self.assertTrue(prereqs.check([{'binary': 'surely-not-a-binary', 'optional': True}])['ready'])

    def test_browser_missing_without_playwright(self):
        with patch.object(prereqs, '_browser_dirs', return_value=None):
            self.assertEqual(prereqs.check([{'playwright_browser': 'chromium'}])['items'][0]['state'], 'missing')
        with patch.object(prereqs, '_browser_dirs', return_value=[str(Path(__file__).parent)]):
            self.assertEqual(prereqs.check([{'playwright_browser': 'chromium'}])['items'][0]['state'], 'ok')

    def test_only_shell_and_tmpdir(self):
        self.assertEqual(prereqs._browser_args({'playwright_browser': 'chromium', 'only_shell': True}), ['--only-shell', 'chromium'])
        seen = []

        def fake_run(cmd, timeout=60, env=None):
            seen.append((cmd, (env or {}).get('TMPDIR')))
            class Done:
                returncode, stdout, stderr = 0, '', ''
            return Done()
        import tempfile
        with tempfile.TemporaryDirectory() as tmp, patch.object(prereqs, 'check', side_effect=[
                {'ready': False, 'items': [{'name': 'chromium', 'state': 'missing', 'optional': False}]},
                {'ready': True, 'items': []}]), patch.object(prereqs, '_run', side_effect=fake_run):
            result = prereqs.install([{'playwright_browser': 'chromium', 'only_shell': True}], 'py', tmpdir=tmp)
        self.assertTrue(result['ok'])
        self.assertEqual(seen[0][0][-3:], ['install', '--only-shell', 'chromium'])
        self.assertEqual(seen[0][1], tmp)

    def test_install_skips_optional_and_reports_manual_binary(self):
        with patch.object(prereqs, '_run') as run:
            result = prereqs.install([{'binary': 'surely-not-a-binary', 'optional': True}])
        run.assert_not_called()
        self.assertTrue(result['ok'])
        with patch.object(prereqs, '_sudo_ok', return_value=False), patch('shutil.which', return_value=None):
            result = prereqs.install([{'binary': 'surely-not-a-binary'}])
        self.assertEqual(result['steps'][0]['rc'], -1)
        self.assertFalse(result['ok'])


if __name__ == '__main__':
    unittest.main()


def test_install_one_batch_then_per_package_and_uv(monkeypatch, tmp_path):
    """PREREQ-04: one installer call for all pip entries (uv when present), per package only after a failed batch."""
    import prereqs as P
    uv = tmp_path / "uv"
    uv.write_text("#!/bin/sh\n")
    uv.chmod(0o755)
    monkeypatch.setenv("PYLON_UV", str(uv))
    calls = []

    class Done:
        def __init__(self, rc):
            self.returncode, self.stdout, self.stderr = rc, "", ""

    def fake_run(cmd, timeout=60, env=None):
        calls.append(cmd)
        return Done(1 if any("impossible" in c for c in cmd) else 0)

    monkeypatch.setattr(P, "_run", fake_run)
    monkeypatch.setattr(P, "check", lambda entries, python=None, platform=None: {
        "ready": False, "items": [{"state": "missing", "optional": False, "name": e["pip"]} for e in entries]})
    P.install([{"pip": "a-pkg"}, {"pip": "impossible-pkg"}, {"pip": "b-pkg"}], python="/x/python")
    assert calls[0][:4] == [str(uv), "pip", "install", "--python"] and calls[0][-3:] == ["a-pkg", "impossible-pkg", "b-pkg"]
    assert [c[-1] for c in calls[1:]] == ["a-pkg", "impossible-pkg", "b-pkg"]
    calls.clear()
    monkeypatch.setenv("PYLON_INSTALLER", "pip")
    P.install([{"pip": "a-pkg"}], python="/x/python")
    assert calls == [["/x/python", "-m", "pip", "install", "--disable-pip-version-check", "--upgrade", "a-pkg"]]
