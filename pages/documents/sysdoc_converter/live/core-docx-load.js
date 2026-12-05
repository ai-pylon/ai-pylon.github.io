/* Native DOCX load; classic fragment for standalone concatenation. */
SDE.DocxLoad=(()=>({
_loadNativeDocxEditor: async function(generation = SDE._openGeneration) {
  SDE._destroyCodeEditor();
  clearTimeout(SDE._docxEditTimer);
  SDE._pendingDocxEdits?.clear?.();
  const pane=document.getElementById('sde-visual-editor');if(!pane)return;
  const scope=SDE.NativeUI.begin(pane);
  const sessionId = SDE.STATE.sessionId;
  const result = await SDE.callTool('editor.docx_text', { session_id: sessionId },{signal:scope.signal});
  if (!scope.current()||generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId) return;


  if (!result?.ok || !Array.isArray(result.paragraphs)) {
    pane.innerHTML = '<div class="sde-native-editor-error">Unable to load editable DOCX text.</div>';
    AppUI.components.Toast.error(result?.error || 'Unable to load editable DOCX text');
    return;
  }
  SDE._renderNativeDocxEditor(pane, result.paragraphs, result.pages);
  SDE.selectEditorTab?.('visual', { persist: false });

}
}))();
