import sys,unittest
from pathlib import Path
from unittest.mock import patch,Mock
HERE=Path(__file__).resolve().parents[1];sys.path.insert(0,str(HERE))
from caps import system_cdp as C,system_tray as T,public_page as P
class Resets(unittest.TestCase):
 def test_confirmed_blank_reset_uses_selected_tab_without_public_fetch(self):
  socket=Mock()
  with patch.object(C.cdp,'ensure_available',return_value=None),patch.object(C.cdp,'target_by_id',return_value={'webSocketDebuggerUrl':'ws://fixture'}),patch.object(C.cdp,'connect_ws',return_value=socket),patch.object(C.cdp,'ws_send_recv') as command,patch.object(P,'fetch',side_effect=AssertionError('Blank reset is not a public page fetch')):
   result=C.navigate({'tab_id':'owned','url':'about:blank','confirm':True},{})
  self.assertTrue(result['ok']);command.assert_called_once_with(socket,'Page.navigate',{'url':'about:blank'});socket.close.assert_called_once()
 def test_network_navigation_retains_public_page_policy(self):
  with patch.object(C.cdp,'ensure_available',return_value=None),patch.object(P,'fetch',return_value={'ok':True,'html':'fixture'}) as fetch:
   self.assertTrue(C.navigate({'tab_id':'owned','url':'https://example.com','confirm':True}, {})['ok']);fetch.assert_called_once()
 def test_unconfirmed_waiting_blank_navigation_is_rejected(self):
  with patch.object(C.cdp,'ensure_available',return_value=None):self.assertFalse(C.navigate({'tab_id':'owned','url':'about:blank','wait_until':'load'}, {})['ok'])
 def test_exact_unread_count_uses_existing_state_command(self):
  with patch.object(T,'_pystray_ok',return_value=None),patch.object(T._TRAY,'send',return_value={'ok':True}) as send:
   self.assertTrue(T.set_level({'level':'bad','unread':4},{})['ok']);self.assertEqual(send.call_args.args[0],{'cmd':'state','level':'bad','unread':4});self.assertFalse(T.set_level({'level':'ok','unread':True},{})['ok'])
