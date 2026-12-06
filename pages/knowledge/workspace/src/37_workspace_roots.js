  // Workspace tab roots: registered workspaces or the active SSH workspace.
  function _buildWorkspaceOnlyRoots({ state, workspaceRoot, selfWsBackend, wsBackend }) {
    var _roots = [];
    // WORKSPACE ROOTS — registry-driven when we have a self-FS registry: show
    // EVERY registered workspace as its own NAMED root (a workspace = a real
    // folder + its logical augmentation layer). Top-level workspaces (parent ==
    // null) are roots; a child workspace is injected UNDER its parent root (see
    // the childWorkspaces handling in onExpandChildren). Falls back to the single
    // active-workspace root when there's no registry (remote SSH, or load fail).
    var _reg = (state._wsRegistry && state._wsRegistry.length) ? state._wsRegistry : null;
    var _selfReg = _reg && state.selfFs && state.selfFs.enabled;
    if (_selfReg) {
      var _curNorm = String(workspaceRoot() || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      // Index children by parent for nesting.
      var _kidsByParent = {};
      _reg.forEach(function (w) { (_kidsByParent[w.parent || ""] = _kidsByParent[w.parent || ""] || []).push(w); });
      state._wsKidsByParent = _kidsByParent;   // used by onExpandChildren to inject child-workspace nodes
      (_kidsByParent[""] || []).forEach(function (w) {
        var _wp = String(w.path || "").replace(/\\/g, "/").replace(/\/+$/, "");
        var _isCur = (_wp.toLowerCase() === _curNorm);
        var _be = selfWsBackend(_wp, true);
        var _nm = w.name || (_wp.split("/").pop()) || _wp;
        var _dead = (w.exists === false);
        var _kids = _kidsByParent[w.id] || [];
        // Do NOT auto-expand the subtree — show the workspace as a COLLAPSED root
        // (per the user's ask: don't expand the nested tree). The user expands it
        // on click; the explorer's startCollapsed + persisted map then restores
        // any prior sub-expansion.
        _roots.push({ name: (_dead ? "⚠ " : "") + _nm + " (" + _wp + ")" + (_dead ? " — missing" : ""),
                      title: (_dead ? "FOLDER MISSING — " : "") + _wp + (_kids.length ? (" · " + _kids.length + " sub-workspace(s)") : ""),
                      path: "", icon: _dead ? "⚠" : "🗂", writable: !_dead, backend: _be,
                      routePrefix: "ws-" + w.id, expanded: false,
                      data: { workspace: w, dead: _dead, childWorkspaces: _kids } });
      });
    } else if (state.vfs) {
      // Legacy single active-workspace root (remote SSH / no registry). The
      // registered name (if any) labels it; else "Workspace (path)".
      var _wsRoot = String(workspaceRoot() || "");
      var _wsTitle = (state.host ? state.host + ":" : "") + (_wsRoot || "/");
      var _regName = (_reg || []).filter(function (w) { return w.current; })[0];
      _roots.push({ name: (_regName && _regName.name) ? _regName.name : (_wsRoot ? ("Workspace (" + _wsRoot + ")") : "Workspace"),
                    title: _wsTitle, path: "", icon: "🗂", writable: true,
                    backend: wsBackend, routePrefix: "workspace", expanded: false });
    }
    return _roots;
  }
