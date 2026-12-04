import asyncio
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import AsyncMock, Mock, patch

HERE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HERE.parent))
sys.path.insert(0,str(HERE))
import tray_sync as S
spec=importlib.util.spec_from_file_location('autostart_under_test', HERE/'caps/desktop_autostart.py');A=importlib.util.module_from_spec(spec);spec.loader.exec_module(A)

class Autostart(unittest.TestCase):
    def test_workspace_launcher_precedes_generated_runtime(self):
        with tempfile.TemporaryDirectory(prefix='pylon home ') as td:
            home=Path(td);(home/'pylon-server/install').mkdir(parents=True);(home/'cli').mkdir();(home/'cli/run_server.cmd').touch();(home/'run_server.cmd').touch()
            cap=home/'.runtime/daemons/windows/caps/desktop_autostart.py';cap.parent.mkdir(parents=True);cap.touch();(cap.parents[1]/'run-server.cmd').touch()
            with patch.object(A,'__file__',str(cap)),patch.object(A,'_WIN',True),patch.object(A,'_read',return_value=None):
                r=A.status({},{});self.assertTrue(r['ok']);self.assertFalse(r['enabled']);self.assertEqual(Path(r['repo_root']),home)
                self.assertIn(str(home/'run_server.cmd'),r['command']);self.assertNotIn('.runtime',r['command'])
    def test_legacy_install_still_works(self):
        with tempfile.TemporaryDirectory() as td:
            home=Path(td);(home/'start.bat').touch()
            with patch.object(A,'_repo_root',return_value=td):self.assertIn('start.bat" --quiet',A._command())
    def test_enable_uses_reviewed_launcher_and_disable_is_idempotent(self):
        from contextlib import nullcontext
        with tempfile.TemporaryDirectory() as td:
            home=Path(td);(home/'run_server.cmd').touch();calls=[]
            fake=types.SimpleNamespace(HKEY_CURRENT_USER=1,REG_SZ=1,KEY_SET_VALUE=2,CreateKey=lambda *a:nullcontext('key'),SetValueEx=lambda *a:calls.append(a),OpenKey=lambda *a:nullcontext('key'),DeleteValue=Mock(side_effect=FileNotFoundError()))
            with patch.object(A,'winreg',fake),patch.object(A,'_WIN',True),patch.object(A,'_repo_root',return_value=td):
                self.assertTrue(A.enable({}, {})['enabled']);self.assertIn(str(home/'run_server.cmd'),calls[0][-1]);self.assertFalse(A.disable({}, {})['enabled'])
    def test_non_windows_reports_unavailable_without_writes(self):
        with patch.object(A,'_WIN',False):self.assertFalse(A.status({}, {})['ok']);self.assertFalse(A.enable({}, {})['ok'])

class Sync(unittest.IsolatedAsyncioTestCase):
    async def test_retries_until_capability_menu_is_delivered(self):
        import serve_mode
        with tempfile.TemporaryDirectory() as td:
            token=Path(td)/'token';token.write_text('synthetic-private-test-token')
            responses=[io.BytesIO(b'{"ok":true,"delivered":false}'),io.BytesIO(b'{"ok":true,"delivered":true}')]
            opener=Mock();opener.open.side_effect=responses
            with patch.dict(os.environ,{'PYLON2_DAEMON_MODE':'server'}),patch.object(serve_mode,'local_api_token_path',return_value=token),patch.object(S.urllib.request,'build_opener',return_value=opener),patch.object(S.asyncio,'sleep',AsyncMock()) as sleep:
                r=await S.refresh_after_registration('ws://127.0.0.1:8910/agent',{'mode':'server'});self.assertTrue(r['delivered']);self.assertEqual(opener.open.call_count,2);self.assertEqual(sleep.await_count,1)
                request=opener.open.call_args.args[0];self.assertEqual(request.full_url,'http://127.0.0.1:8910/v1/apps/system/tray/refresh');self.assertEqual(json.loads(request.data),{'confirm':True});self.assertEqual(request.get_header('Authorization'),'Bearer synthetic-private-test-token')
    async def test_client_and_remote_targets_never_receive_local_bearer(self):
        with patch.dict(os.environ,{'PYLON2_DAEMON_MODE':'client'}):self.assertTrue((await S.refresh_after_registration('ws://127.0.0.1:8910/agent',{}))['skipped'])
        with patch.dict(os.environ,{'PYLON2_DAEMON_MODE':'server'}),patch.object(S.urllib.request,'build_opener',side_effect=AssertionError('No remote request')):
            for url in ['wss://example.com/agent','ws://user:password@localhost/agent']:
                self.assertTrue((await S.refresh_after_registration(url,{}))['skipped'])
if __name__=='__main__':unittest.main()
