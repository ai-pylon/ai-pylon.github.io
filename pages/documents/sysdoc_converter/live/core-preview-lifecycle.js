/* AppUI owns the current preview request and its deferred work. */
SDE.PreviewRenderUI = (function() {
  let active;
  function begin(container) {
    active?.destroy();
    const path = SDE.STATE.currentPath, generation = SDE._openGeneration, editor = SDE._cm;
    const scope = AppUI.services.lifecycle.createViewScope({host: container, parent: SDE._appRuntime,
      isCurrent: () => active === scope && path === SDE.STATE.currentPath && generation === SDE._openGeneration && editor === SDE._cm,
    });
    active = scope;
    scope.add(() => {
      if (active === scope) {active = null; SDE._renderInFlight = false; container.style.opacity = '1';}
    });
    return scope;
  }
  function waitForSSE(scope) {
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        if (SDE._ssePendingResolve === finish) SDE._ssePendingResolve = null;
        resolve();
      };
      const timer = setTimeout(finish, 5000);
      SDE._ssePendingResolve = finish;
      scope.add(finish);
    });
  }
  return {begin, waitForSSE};
})();
