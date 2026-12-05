/* Live surface; ordered classic script for standalone exports. */
(function(){
  const RUN_SELECTOR = SDE.LiveEditUI.RUN_SELECTOR;
SDE._renderLiveMarkdownEditor = async function(surface, generation) {
    const root = SDE._liveEditRoot, scope = SDE.LiveEditUI.get(root);
    if (!scope?.current()) return;
    const result = SDE.STATE.sessionId
      ? await SDE.callTool('editor.get_text', {session_id:SDE.STATE.sessionId},{signal:scope.signal})
      : { text: SDE._cm?.getValue?.() || '' };
    if (!scope.current()) return;
    const textarea = document.createElement('textarea');
    textarea.className = 'sde-live-markdown-editor';
    textarea.spellcheck = true;
    textarea.value = result?.text || SDE._cm?.getValue?.() || '';
    textarea.setAttribute('aria-label', 'Live Markdown editor');
    SDE.LiveEditUI.listen(root,textarea,'input', () => {
      if (SDE._cm?.getValue?.() !== textarea.value) SDE._cm?.setValue?.(textarea.value);
    });
    surface.replaceChildren(textarea);
    SDE._liveEditRoot?.querySelectorAll('[data-live-format]').forEach((control) => {
      control.disabled = true;
    });
    const hint = SDE._liveEditRoot?.querySelector('.sde-live-edit-hint');
    if (hint) hint.textContent = 'Markdown source is editable here. Rich text formatting is available for native DOCX and PPTX runs.';
  };

SDE._renderLiveEditSurface = async function(root, generation) {
    const scope = SDE.LiveEditUI.get(root); if (!scope?.current()) return;
    const surface = root.querySelector('.sde-live-edit-surface');
    if (!surface) return;
    surface.replaceChildren();
    const sessionId = SDE.STATE.sessionId;
    if (!sessionId) {
      surface.innerHTML = '<div class="sde-live-edit-empty">Open a document to start live editing.</div>';
      return;
    }
    if (SDE._isNativeDocx?.()) {
      const [result, rendered] = await Promise.all([
        SDE.callTool('editor.docx_text', {session_id:sessionId},{signal:scope.signal}),
        SDE.callTool('editor.preview', {
          session_id: sessionId,
          slide: -1,
          show_hidden: SDE._showHiddenDocx,
        },{signal:scope.signal}),
      ]);
      if (!scope.current()) return;
      if (!result?.ok || !Array.isArray(result.paragraphs)) {
        surface.innerHTML = '<div class="sde-live-edit-empty">Unable to load the editable DOCX document.</div>';
        return;
      }
      SDE._renderNativeDocxEditor(surface, result.paragraphs, result.pages, rendered?.html || '');
    } else if (SDE._isNativePptx?.()) {
      const [result, model] = await SDE.pptxState(sessionId, {signal:scope.signal});
      if (!scope.current()) return;
      if (!result?.ok || !Array.isArray(result.slides)) {
        surface.innerHTML = '<div class="sde-live-edit-empty">Unable to load the editable PowerPoint document.</div>';
        return;
      }
      SDE._pptxRenderModel = model?.ok && model.document?.attrs?.format === 'presentation'
        ? model.document : null;
      SDE._renderNativePptxEditor(surface, result.slides);
    } else {
      await SDE._renderLiveMarkdownEditor(surface, generation);
      return;
    }
    const hint = root.querySelector('.sde-live-edit-hint');
    if (hint) hint.textContent = 'Each text paragraph or bullet, plus tables, images, and shapes, is a navigation item. Use the arrows or Alt+Arrow to move; click text to edit it.';
    SDE.LiveEditUI.listen(root,root,'focusin', (event) => {
      const run = event.target.closest?.(RUN_SELECTOR);
      const object = event.target.closest?.('.sde-live-object');
      if (object && root.contains(object)) SDE.selectLiveObject(object, { focus: false });
      if (run && root.contains(run)) SDE._liveEditActiveRun = run;
      SDE._refreshLiveEditToolbar();
    });
    SDE.LiveEditUI.listen(root,root,'click', (event) => {
      const object = event.target.closest?.('.sde-live-object');
      const run = event.target.closest?.(RUN_SELECTOR);
      if (object && root.contains(object)) SDE.selectLiveObject(object, { focus: !!(!run) });
    });
    SDE.LiveEditUI.listen(root,root,'mouseup',() => SDE.LiveEditUI.frame(root,SDE._refreshLiveEditToolbar));
    SDE.LiveEditUI.listen(root,root,'keyup',() => SDE.LiveEditUI.frame(root,SDE._refreshLiveEditToolbar));
    SDE._refreshLiveEditToolbar();
  };
})();
