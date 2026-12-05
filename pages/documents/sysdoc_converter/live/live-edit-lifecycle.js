/* AppUI ownership for a mounted Live editing surface. */
SDE._liveEditGeneration = 0;
SDE._liveEditActiveRun = null;
SDE._liveSelectedObject = null;
SDE.LiveEditUI = (() => {
  const scopes = new WeakMap(); let active, restoring;
  function destroy() {active?.destroy();}
  function begin(root,generation) {
    restoring?.destroy();
    destroy();
    const openGeneration = SDE._openGeneration, session = SDE.STATE.sessionId;
    let element = root;
    const scope=AppUI.services.lifecycle.createViewScope({host:root,isCurrent:()=>active===scope && SDE._openGeneration===openGeneration && SDE.STATE.sessionId===session && SDE._liveEditRootIsCurrent(element,generation)});
    active=scope;scopes.set(root,scope);
    scope.add(() => { if (scopes.get(root) === scope) scopes.delete(root); if (active === scope) active = null; element = null;});
    return scope;
  }
  function listen(root,target,type,callback) {
    const scope = scopes.get(root);
    if (scope && target) scope.listen(target,type,event => {
      if (!scope.current()) return;
      const fail = error => {if (scope.current()) AppUI.components.Toast?.error?.(error.message);};
      try {Promise.resolve(callback(event)).catch(fail);} catch (error) {fail(error);}
    });
  }
  function frame(root,callback) {
    const scope = scopes.get(root); if (!scope?.current()) return;
    const id = requestAnimationFrame(() => {if (scope.current()) callback();});
    scope.add(() => cancelAnimationFrame(id));
  }
  function restore(pane) {
    restoring?.destroy();
    const generation = SDE._openGeneration, session = SDE.STATE.sessionId;
    const scope=AppUI.services.lifecycle.createViewScope({host:pane,isCurrent:()=>restoring===scope && generation===SDE._openGeneration && session===SDE.STATE.sessionId && !SDE.isLiveEditMode?.()});restoring=scope;
    scope.add(() => { if (restoring === scope) restoring = null;});
    return scope;
  }
  return {restore,RUN_SELECTOR:'.sde-native-run, .sde-pptx-run',begin,destroy,get:root => scopes.get(root),listen,frame};
})();
