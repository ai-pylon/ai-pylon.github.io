/* Native PPTX load. */
SDE.PptxLoad = (() => ({
_loadNativePptxEditor: async function(generation = SDE._openGeneration) {
  const pane = document.getElementById('sde-visual-editor'); if (!pane) return;
  const scope = SDE.PptxUI.begin(pane);
  SDE._destroyCodeEditor();
  clearTimeout(SDE._pptxEditTimer);
  SDE._pendingPptxEdits?.clear?.();
  const sessionId = SDE.STATE.sessionId;
  const [result, renderModel] = await SDE.pptxState(sessionId, {signal:scope.signal});
  if (!scope.current() || generation !== SDE._openGeneration || sessionId !== SDE.STATE.sessionId) return;

  SDE._pptxRenderModel = renderModel?.ok && renderModel.document?.attrs?.format === 'presentation'
    ? renderModel.document
    : null;

  if (!result?.ok || !Array.isArray(result.slides)) {
    pane.classList.remove('sde-visual-editor', 'sde-native-docx-pane');
    pane.classList.add('sde-native-pptx-pane');
    pane.innerHTML = '<div class="sde-native-editor-error">Unable to load editable PPTX slide text.</div>';
    AppUI.components.Toast?.error?.(result?.error || 'Unable to load editable PPTX slide text');
    return;
  }
  SDE._renderNativePptxEditor(pane, result.slides);
  SDE.selectEditorTab?.('visual', { persist: false });
}
}))();
