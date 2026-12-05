// appui-global-guard: ready-loaded -- bootstrap loads this after AppUIReady.
SDE.mountAppRuntime = function() {
  SDE._appRuntime?.destroy();
  const scope = AppUI.services.lifecycle.createViewScope({host:document.getElementById('app-main'),isCurrent:()=>SDE._appRuntime===scope});
  SDE._appRuntime = scope;
  scope.listen(window, 'beforeunload', event => {
    if (SDE.STATE?.dirty) { event.preventDefault(); event.returnValue = ''; }
  });
  scope.listen(window, 'keydown', event => {
    if (event.defaultPrevented || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      SDE.openCommandPalette?.();
    }
  });
  scope.listen(document, 'keydown', event => {
    if (event.defaultPrevented || event.isComposing) return;
    let action;
    // On-the-fly: Ctrl+S DOWNLOADS the edited file (flush native edits first via
    // SDE.save's internal flushers, then produce + download bytes). No disk path.
    if (event.ctrlKey && event.key === 's') action = () => (SDE.downloadEdited ? SDE.downloadEdited() : SDE.save());
    if (event.ctrlKey && event.key === 'Enter') action = SDE.insertSlide;
    if (event.key === 'F5') action = SDE.refreshDocumentPreview;
    if (action) { event.preventDefault(); action(); }
  });
  const frame = requestAnimationFrame(() => { if (!scope.destroyed) SDE._applyLiveEditMode?.(); });
  scope.add(() => cancelAnimationFrame(frame));
  scope.add(() => { SDE._destroyEvents?.(); SDE._destroySSE?.(); });
  SDE._initEvents();
  SDE._initSSE();
  return scope;
};
