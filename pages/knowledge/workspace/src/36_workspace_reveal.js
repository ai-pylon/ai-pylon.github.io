

  // REGISTRY-ROOT-AWARE reveal: expand the Workspace tree to a self-FS file by
  // resolving its OWNING workspace root (a registry root has routePrefix
  // "ws-<id>" and keys children RELATIVE to the root) and calling goToPath with
  // that prefix. The twin/sync reveals used expandTo(fullAbsPath) which can't
  // address a ws-<id> root → the workspace stayed COLLAPSED for a deep-linked
  // file. Idempotent; a no-op if no root owns the path or the tree isn't ready.
  function _revealOpenFileInWorkspace(fileUrl) {
    try {
      var fe = state._wsFe;
      if (!fe || typeof fe.goToPath !== "function") return false;
      var u = String(fileUrl || "");
      // Drive-aware abs path: vfs://C:/… keeps "C:"; a remote host is stripped.
      var abs;
      var dm = /^(?:vfs:\/\/)?([A-Za-z]:)\/(.*)$/.exec(u);
      if (dm) abs = (dm[1] + "/" + dm[2]);
      else abs = u.replace(/^(?:vfs|ssh):\/\/[^/]+/i, "");
      abs = abs.replace(/^\/+/, "").replace(/\/+$/, "").split("#")[0].split("?")[0];
      var absN = abs.replace(/\\/g, "/").toLowerCase();
      var reg = state._wsRegistry || [];
      var norm = function (p) { return String(p || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase(); };
      var best = null, bestLen = -1;
      reg.forEach(function (w) {
        if (w.parent) return;
        var wn = norm(w.path);
        if (wn && (absN === wn || absN.indexOf(wn + "/") === 0) && wn.length > bestLen) { best = w; bestLen = wn.length; }
      });
      if (!best) return false;
      var rootLen = norm(best.path).length;
      var sub = absN === norm(best.path) ? "" : abs.replace(/\\/g, "/").slice(rootLen + 1);
      // Return the goToPath PROMISE (resolves to the real success bool). goToPath
      // already retries internally (≤10 attempts w/ backoff) until the owning
      // root is listable, so callers no longer need their own retry loops — they
      // can await this. A truthy SYNCHRONOUS return (the promise object) still
      // lets the old boolean callers treat "reveal started" as success.
      return fe.goToPath("ws-" + best.id + "/" + sub, { quiet: true });
    } catch (e) { return false; }
  }

  // ONE consolidated "reveal this file in the Workspace tab" entry point used by
  // every caller (Opened-tree menu, cross-tree reveal, deep-link sync). It
  // switches to the Workspace tab, then drives the reveal. `_revealOpenFileInWorkspace`
  // returns the goToPath PROMISE (which self-retries until the owning root is
  // listable), so the ONLY thing we retry here is the brief window where
  // `state._wsFe` itself hasn't been built yet (goToPath can't exist then).
  function _revealInWorkspaceTree(fileUrl) {
    try { if (state.shell && state.shell.activateLeftTab) state.shell.activateLeftTab("workspace"); } catch (x) {}
    try { state._pendingWsReveal = fileUrl; } catch (x) {}
    var _rt = 0;
    var _tick = function () {
      _rt++;
      var r = false;
      try { r = (typeof _revealOpenFileInWorkspace === "function") && _revealOpenFileInWorkspace(fileUrl); } catch (x) {}
      if (r && typeof r.then === "function") {
        try { r.then(function (ok) { if (ok && state._pendingWsReveal === fileUrl) state._pendingWsReveal = null; }); } catch (e) {}
        return;
      }
      if (!r && _rt < 10) setTimeout(_tick, 250);
    };
    setTimeout(_tick, 150);
  }
  try { state._revealInWorkspaceTree = _revealInWorkspaceTree; } catch (e) {}

  // ===== WORKSPACE-TREE BUILD LIFECYCLE (read before editing renderWorkspace) =
  // The Workspace tab's tree is rebuilt asynchronously (list roots → build the
  // explorer) but must NEVER show an empty gap during a rebuild, and must dedupe
  // the many poll-driven re-renders. The state fields coordinate that:
  //
  //   state._wsPendingShape  — the shape (host|user|root|conn|selfFs) computed at
  //                            the START of the current renderWorkspace call.
  //   state._wsBuildingShape — the shape a rebuild is CURRENTLY in flight for.
  //                            Checked FIRST (before the HIT path): if it equals
  //                            the pending shape, we skip entirely (the in-flight
  //                            build's atomic swap will mount the finished tree).
  //   state._wsFeShape       — the shape the LIVE mounted tree (_wsFe/_wsFeEl)
  //                            was built for. HIT path: pending === this → just
  //                            re-attach _wsFeEl (no wipe, no re-list).
  //   state._wsSwapHostInto  — the STABLE per-tab host the finished tree is
  //                            swapped into (set at rebuild start).
  //   state._wsPrevFe        — the OLD explorer, kept ALIVE (visible) during the
  //                            async rebuild and destroyed ONLY AFTER the atomic
  //                            swap (in buildWorkspaceTree) — never before, or the
  //                            visible tree blanks mid-build (the empty-flash).
  //
  // ORDER in renderWorkspace is load-bearing: (1) in-flight guard, (2) HIT
  // re-attach, (3) rebuild into a DETACHED treeHost → atomic swap. buildWorkspaceTree
  // stores _wsFeShape = _wsPendingShape at swap time and clears _wsBuildingShape.
  // Do not reorder these or wipe the host before the swap.
  // ===========================================================================

