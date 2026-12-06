  // Own delayed workspace reveals across tree replacement and path changes.
  function _createWorkspaceTreeReveal({state, reveal, schedule = setTimeout, unschedule = clearTimeout}) {
    var retryTimer = null, pendingTimer = null, expiryTimer = null;
    var generation = 0, pendingVersion = 0, pendingPath = null, pendingExplorer = null;
    function clear(id) { if (id !== null) unschedule(id); }
    function clearPending() {
      pendingVersion++;
      clear(pendingTimer); clear(expiryTimer);
      pendingTimer = expiryTimer = null;
      pendingPath = pendingExplorer = null;
    }
    function cancel() {
      generation++;
      clear(retryTimer); retryTimer = null;
      clearPending();
    }
    function invoke(path) {
      try { return Promise.resolve(reveal(path)).catch(function () {}); }
      catch (_) { return Promise.resolve(); }
    }
    function start(explorer, element) {
      cancel();
      var version = generation, tries = 0;
      function current() {
        return generation === version && state._wsFe === explorer &&
          element.isConnected && element.childElementCount > 0;
      }
      function rowPresent(path) {
        var leaf = String(path || "").split("#")[0].split("?")[0].replace(/\/+$/, "").split("/").pop();
        if (!leaf) return false;
        var rows = element.querySelectorAll(".tree-row .tree-name");
        for (var i = 0; i < rows.length; i++) if ((rows[i].textContent || "").trim() === leaf) return true;
        return false;
      }
      function tick() {
        retryTimer = null;
        if (!current()) return;
        tries++;
        var path = state._lastPreviewPath;
        if (path && !rowPresent(path)) invoke(path);
        if (current() && path && !rowPresent(path) && tries < 15) retryTimer = schedule(tick, 250);
      }
      retryTimer = schedule(tick, 120);
    }
    function pending(explorer, expire) {
      var path = state._pendingWsReveal;
      // Repeated renders reuse an outstanding reveal, including its build expiry.
      if (path && path === pendingPath && explorer === pendingExplorer &&
          (pendingTimer !== null || expiryTimer !== null)) return;
      clearPending();
      pendingPath = path; pendingExplorer = explorer;
      if (!path) return;
      var version = pendingVersion;
      function current() {
        return pendingVersion === version && state._wsFe === explorer && state._pendingWsReveal === path;
      }
      pendingTimer = schedule(function () {
        pendingTimer = null;
        if (!current()) return;
        invoke(path).then(function (ok) {
          if (!expire && ok && current()) state._pendingWsReveal = null;
        });
      }, 60);
      if (expire) expiryTimer = schedule(function () {
        expiryTimer = null;
        if (current()) state._pendingWsReveal = null;
      }, 4000);
    }
    return {start: start, pending: pending, cancel: cancel};
  }
