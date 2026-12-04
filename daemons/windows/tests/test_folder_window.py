import sys,tempfile,unittest
from pathlib import Path
from types import SimpleNamespace as N
from unittest.mock import Mock,patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from caps import _folder_window as F,desktop_input as D
class Folders(unittest.TestCase):
 def test_confirmation_gates_native_side_effects(self):
  with patch.object(F,'_open') as launch:
   for confirm in (None,False,1,'true'):
    self.assertTrue(F.open_folder({'path':'C:/','confirm':confirm},{},Mock())['needs_confirm'])
   launch.assert_not_called()
 def test_missing_folder_does_not_launch(self):
  with tempfile.TemporaryDirectory() as root,patch.object(F,'_open') as launch:
   self.assertFalse(F.open_folder({'path':str(Path(root)/'missing'),'confirm':True},{},Mock())['ok']);launch.assert_not_called()
 def test_exact_folder_match_not_title_or_other_explorer(self):
  def window(path,hwnd,exe='explorer.exe'):return N(FullName=exe,HWND=hwnd,Document=N(Folder=N(Self=N(Path=path))))
  shell=N(Windows=lambda:[window('C:/one/Film',1),window('C:/two/Film',2),window('C:/two/Film',3,'other.exe')])
  self.assertEqual(F._find(shell,'C:/two/Film'),2);self.assertIsNone(F._find(shell,'C:/missing/Film'))
 def test_shell_selects_exact_existing_folder_before_verified_focus(self):
  focus=Mock(return_value={'ok':True,'foreground':True})
  with patch.object(F,'_find',return_value=42),patch.object(F,'_open') as launch:
   result=F._show(object(),'C:/film',focus,{});launch.assert_called_once_with('C:/film')
  self.assertTrue(result['ok']);self.assertTrue(result['reused']);focus.assert_called_once_with({'hwnd':42},{})
 def test_new_window_is_found_after_shell_open(self):
  with patch.object(F,'_find',side_effect=[None,None,64]),patch.object(F,'_open'),patch.object(F.time,'sleep'):
   result=F._show(object(),'C:/film',Mock(return_value={'ok':True,'foreground':True}),{})
  self.assertTrue(result['ok']);self.assertFalse(result['reused']);self.assertEqual(result['hwnd'],64)
 def test_blocked_focus_is_failure_not_background_success(self):
  with patch.object(F,'_find',return_value=42),patch.object(F,'_open'):
   result=F._show(object(),'C:/film',Mock(return_value={'ok':True,'foreground':False}),{},timeout=0)
  self.assertFalse(result['ok']);self.assertFalse(result['foreground'])
 def test_unidentified_window_is_not_replaced_by_arbitrary_foreground_window(self):
  focus=Mock()
  with patch.object(F,'_find',return_value=None),patch.object(F,'_open'):
   result=F._show(object(),'C:/film',focus,{},timeout=0)
  self.assertFalse(result['ok']);focus.assert_not_called()
 def test_capability_exposes_folder_operation_and_preserves_failure(self):
  self.assertIs(D.METHODS['open_folder'],D.open_folder)
  with patch.object(F,'open_folder',side_effect=OSError('shell failure')):
   self.assertEqual(D.open_folder({'confirm':True},{}).get('error'),'shell failure')
