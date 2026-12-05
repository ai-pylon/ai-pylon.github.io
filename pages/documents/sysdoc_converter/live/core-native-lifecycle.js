/* Ownership of native Office loading and rendering. */
SDE.NativeUI = (() => {
  const scopes = new WeakMap();
  function begin(pane) {
    scopes.get(pane)?.destroy();
    const session = SDE.STATE.sessionId, generation = SDE._openGeneration;
    const live = pane.closest?.('.sde-live-edit-workspace');
    const scope = AppUI.services.lifecycle.createViewScope({host: pane,
      parent: SDE.LiveEditUI?.get(live) || SDE._appRuntime,
      isCurrent: () => session === SDE.STATE.sessionId && generation === SDE._openGeneration,
    });
    scopes.set(pane,scope);
    scope.add(() => {if (scopes.get(pane) === scope) scopes.delete(pane);});
    return scope;
  }
  function watch(scope,pane,stage) {
    if (typeof MutationObserver !== 'function') return;
    const observer = new MutationObserver(() => {if (!scope.current() || !pane.contains(stage)) scope.destroy();});
    observer.observe(pane,{childList:true}); scope.add(() => observer.disconnect());
  }
  return {begin,watch,get:pane=>scopes.get(pane)};
})();
