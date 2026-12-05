/* Native DOCX events; classic fragment for standalone concatenation. */
SDE.DocxEvents=(()=>({
_bindNativeDocxEditorEvents: function(editor,scope) {
  scope=scope||SDE.NativeUI.get(editor.closest('.sde-native-docx-pane'));if(!scope)return;
  editor.querySelectorAll('.sde-native-run').forEach(run=>{run.dataset.sourceSession=String(SDE.STATE.sessionId);run.dataset.sourceGeneration=String(SDE._openGeneration);});
  scope.listen(editor,'keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) event.preventDefault();
  });
  scope.listen(editor,'paste', (event) => {
    const run = event.target.closest?.('.sde-native-run');
    const pasted = event.clipboardData?.getData('text/plain');
    if (!run || pasted == null) return;
    event.preventDefault();
    document.execCommand('insertText', false, pasted.replace(/[\r\n]+/g, ' '));
  });
  scope.listen(editor,'input', (event) => {
    const run = event.target.closest?.('.sde-native-run');
    if (run) SDE._queueDocxRunUpdate(run);
  });
  scope.listen(editor,'contextmenu', (event) => {
    const run = event.target.closest?.('.sde-native-run');
    if (!run || !editor.contains(run)) return;
    event.preventDefault();
    SDE._showDocxRunContextMenu(event, run);
  });
}
}))();
