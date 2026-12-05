/* Live workspace; ordered classic script for standalone exports. */
(function(){
SDE.mountLiveEditWorkspace = function() {
    const body = document.getElementById('app-content-body');
    if (!body) return;
    const priorEditor = SDE._liveEditRoot?.querySelector?.('.sde-native-editor');
    const priorPath = priorEditor?.dataset.sdePreviewPositionPath;
    if (priorEditor && priorPath) SDE._savePreviewPosition?.(priorPath, priorEditor);
    SDE.LiveEditUI.destroy();
    SDE._liveEditRoot?.remove();
    const generation = ++SDE._liveEditGeneration;
    const root = document.createElement('section');
    root.className = 'sde-live-edit-workspace';
    root.setAttribute('aria-label', 'Live document editor');
    root.innerHTML = `
      <header class="sde-live-edit-toolbar">
        <div class="sde-live-edit-title"><strong>Live edit</strong><span data-live-filename></span></div>
        <div class="sde-live-edit-object-nav" role="toolbar" aria-label="Document navigation">
          <button type="button" data-live-action="previous-object" title="Previous item (Alt+Left)">&#8592;</button>
          <span data-live-object-status>Navigation items</span>
          <button type="button" data-live-action="next-object" title="Next item (Alt+Right)">&#8594;</button>
        </div>
        <div class="sde-live-edit-format" role="toolbar" aria-label="Text formatting">
          <button type="button" data-live-format="bold" title="Bold selected text run"><b>B</b></button>
          <button type="button" data-live-format="italic" title="Italic selected text run"><i>I</i></button>
          <span class="sde-live-edit-divider"></span>
          <label>Size <select data-live-format="font_size" title="Font size"><option value="">—</option><option>8</option><option>10</option><option>12</option><option>14</option><option>16</option><option>18</option><option>20</option><option>24</option><option>28</option><option>32</option><option>36</option><option>48</option><option>60</option><option>72</option></select></label>
        </div>
        <div class="sde-live-edit-actions"><button type="button" data-live-action="save">Save</button><button type="button" data-live-action="close">Exit live edit</button></div>
      </header>
      <div class="sde-live-edit-hint">Loading editable document…</div>
      <div class="sde-live-edit-surface"></div>`;
    SDE._liveEditRoot = root;
    SDE._liveEditActiveRun = null;
    body.appendChild(root);
    const scope = SDE.LiveEditUI.begin(root,generation);
    root.querySelector('[data-live-filename]').textContent = SDE.STATE.filename || 'No document open';
    const formatBar = root.querySelector('.sde-live-edit-format');
    SDE.LiveEditUI.listen(root,formatBar,'mousedown', (event) => {
      if (event.target.closest('button')) event.preventDefault();
    });
    SDE.LiveEditUI.listen(root,formatBar,'click', (event) => {
      const control = event.target.closest('[data-live-format]');
      if (control?.tagName === 'BUTTON') return SDE.applyLiveRunFormat(control.dataset.liveFormat);
    });
    SDE.LiveEditUI.listen(root,formatBar.querySelector('select'),'change', (event) => {
      if (event.target.value) return SDE.applyLiveRunFormat('font_size', event.target.value);
    });
    SDE.LiveEditUI.listen(root,root.querySelector('[data-live-action="save"]'),'click',() => SDE.save());
    SDE.LiveEditUI.listen(root,root.querySelector('[data-live-action="close"]'),'click',() => SDE.toggleLiveEditMode());
    SDE.LiveEditUI.listen(root,root.querySelector('[data-live-action="previous-object"]'),'click',() => SDE.navigateLiveObject(-1));
    SDE.LiveEditUI.listen(root,root.querySelector('[data-live-action="next-object"]'),'click',() => SDE.navigateLiveObject(1));
    SDE.LiveEditUI.listen(root,root,'keydown', (event) => {
      if (event.ctrlKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        (SDE.downloadEdited ? SDE.downloadEdited() : SDE.save());
        return;
      }
      const object = event.target.closest?.('.sde-live-object');
      const isObjectFocus = object === event.target;
      if ((event.altKey || isObjectFocus) && ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        SDE.navigateLiveObject(['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1);
      }
    });
    SDE._renderLiveEditSurface(root,generation).catch(error => {if (scope.current()) AppUI.components.Toast?.error?.(error.message);});
  };

SDE.unmountLiveEditWorkspace = async function() {
    const root = SDE._liveEditRoot;
    const liveEditor = root?.querySelector?.('.sde-native-editor');
    const livePath = liveEditor?.dataset.sdePreviewPositionPath;
    if (liveEditor && livePath) SDE._savePreviewPosition?.(livePath, liveEditor);
    SDE.LiveEditUI.destroy();
    SDE._liveEditRoot = null;
    SDE._liveEditActiveRun = null;
    SDE._liveSelectedObject = null;
    ++SDE._liveEditGeneration;
    root?.remove();
    SDE._pptxVisualResizeObserver?.disconnect?.();
    SDE._pptxVisualResizeObserver = null;

    // Rebuild the normal Visual tab after using the independent live surface.
    // It is intentionally a fresh editor, so it reflects saved OOXML state.
    const generation = SDE._openGeneration;
    const pane = document.getElementById('sde-visual-editor');
    if (!pane || SDE.isLiveEditMode?.()) return;
    const scope = SDE.LiveEditUI.restore(pane);
    try {
    if (SDE._isNativeDocx?.()) {
      const result = await SDE.callTool('editor.docx_text', {session_id:SDE.STATE.sessionId},{signal:scope.signal});
      if (scope.current() && result?.ok) {
        SDE._renderNativeDocxEditor(pane, result.paragraphs || [], result.pages || []);
      }
    } else if (SDE._isNativePptx?.()) {
      const [result, model] = await SDE.pptxState(SDE.STATE.sessionId, {signal:scope.signal});
      if (scope.current() && result?.ok) {
        SDE._pptxRenderModel = model?.ok && model.document?.attrs?.format === 'presentation'
          ? model.document : null;
        SDE._renderNativePptxEditor(pane, result.slides || []);
      }
    }
    } finally {scope.destroy();}
  };
})();
