    function ensure(host) {
      if (!_enabled()) return null;   // feature off (View ▸ File tabs) → raw host
      if (!(window.AppUITabs && AppUITabs.create)) return null;
      // IDEMPOTENT: the strip is already built and LIVE inside THIS host. Require
      // the body to actually be a descendant of the host we were handed — the
      // content region (#app-content-body) can be REPLACED by a shell re-render,
      // which detaches the old body (it stays "connected" only to an orphaned
      // subtree). Re-checking host.contains(body) forces a rebuild into the fresh
      // region instead of returning a detached body (the bug: preview wrote into
      // an orphaned .ws-content-body → empty #app-content-body). The bar is
      // relocated OUT of the body to #app-content-top, so don't require it here.
      if (api && body && bar && host.contains(body)) return { body: body };
      // ANTI-NEST GUARD: the strip is already mounted, but ensure() was handed a
      // host that lives INSIDE that strip's own body (a stale/inner reference —
      // e.g. a captured preview container). Rebuilding there would nest a SECOND
      // strip inside the first. Detect ONLY that case: host IS the body, or host
      // is a DESCENDANT of body (body.contains(host)). Do NOT include
      // host.contains(body) — that's the NORMAL case (the body legitimately lives
      // inside the content host); treating it as nesting made ensure() return the
      // old body without re-mounting the relocated bar, so the preview body never
      // rendered (empty #app-content-body + duplicated header).
      try {
        if (api && body && bar && body.isConnected && (host === body || body.contains(host))) {
          return { body: body };
        }
      } catch (e) {}
      // (Re)build the tab UI inside the content host.
      // CLEANUP FIRST: a previous `bar` may have been RELOCATED out of this host
      // into #app-content-top (previewFile / folder-open move it there). Clearing
      // host.innerHTML below would NOT remove that relocated bar — it would be
      // orphaned in the top band while we build a fresh one, and the fresh one is
      // then relocated there too → TWO stacked tab strips (the reported bug).
      // So explicitly drop the old bar, plus any stray .ws-content-tabs strips
      // left in the top band, before rebuilding.
      try { if (bar && bar.parentNode) bar.parentNode.removeChild(bar); } catch (e) {}
      try {
        var _top = state._contentTop;
        if (_top && _top.querySelectorAll) {
          [].forEach.call(_top.querySelectorAll(".ws-content-tabs"), function (el) {
            try { el.parentNode.removeChild(el); } catch (e) {}
          });
        }
      } catch (e) {}
      host.innerHTML = "";
      bar = document.createElement("div");
      bar.className = "ai-tab-strip ws-content-tabs";
      bar.style.cssText = "flex:0 0 auto;overflow-x:auto;overflow-y:hidden;white-space:nowrap";
      body = document.createElement("div");
      body.className = "ws-content-body";
      body.style.cssText = "flex:1 1 auto;min-height:0;overflow:hidden;display:flex;flex-direction:column";
      // Make the content host a column flex so bar + body stack and body scrolls.
      host.style.display = "flex"; host.style.flexDirection = "column"; host.style.minHeight = "0";
      host.appendChild(bar); host.appendChild(body);
      byId = Object.create(null); byPath = Object.create(null);
      // DRAG A FILE ONTO THE CONTENT AREA → open it as a new tab. The shared
      // AppUITree sets dataTransfer text/plain = node.path on dragstart, so we
      // read that here. We resolve it to a previewable path via the workspace
      // explorer's backend (nodeAbs) when available; else use the raw path.
      body.addEventListener("dragover", function (e) {
        if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "text/plain") >= 0) {
          e.preventDefault(); e.dataTransfer.dropEffect = "copy"; body.classList.add("ws-content-drop-hot");
        }
      });
      body.addEventListener("dragleave", function () { body.classList.remove("ws-content-drop-hot"); });
      body.addEventListener("drop", function (e) {
        body.classList.remove("ws-content-drop-hot");
        var p = "";
        try { p = (e.dataTransfer && e.dataTransfer.getData("text/plain")) || ""; } catch (ex) {}
        if (!p) return;
        e.preventDefault(); e.stopPropagation();
        // A folder has no useful preview — only open file-looking paths.
        if (!/\.[A-Za-z0-9]{1,8}$/.test(p)) { try { status("Drop a FILE to open it as a tab."); } catch (ex) {} return; }
        var nm = p.split("/").pop() || p;
        // Resolve to the absolute VFS path the preview backend expects. The
        // workspace explorer exposes its backend absPath via state._vfsBackend;
        // local:// (guest/common) + already-absolute paths pass through.
        var abs = p;
        try {
          if (!/^(local:\/\/|ssh:\/\/|\/)/.test(p) && state._vfsBackend && state._vfsBackend.absPath) {
            abs = state._vfsBackend.absPath({ path: p });
          }
        } catch (ex) {}
        try { previewFile(nm, abs); } catch (ex) {}
      });
      tabsC = AppUITabs.create({
        container: bar, newTabButton: false, draggable: true, contextMenu: true,
        onSwitch: function (tab) {
          if (suppress) return;
          var rec = byId[tab.id]; if (!rec) return;
          // Scroll-position restore per tab (cheap, high-value): remember the
          // OUTGOING tab's scroll before we re-render the incoming one.
          try { _saveScroll(_current && _current.path); } catch (e) {}
          state._lastPreviewPath = null;   // force a real re-preview of this tab
          // A FOLDER tab (trailing-slash path) renders the folder SUMMARY, not a
          // file preview.
          if (/\/$/.test(String(rec.path))) {
            try {
              var _fu2 = String(rec.path).replace(/\/+$/, "");
              // skipTab: we're INSIDE onSwitch (the tab system) — render the
              // folder table into this tab's shared body, do NOT re-ensure/openTab
              // (that nested a second strip). `body` is the content-tabs body.
              if (typeof _openFolderTable === "function") _openFolderTable(_fu2, (rec.name || "").replace(/\/+$/, "") || _fu2.split("/").pop(), { skipTab: true, host: body });
            } catch (e) {}
          } else {
            try { previewFile(rec.name, rec.path); } catch (e) {}
          }
          try { _setRouteForActive(rec.path); } catch (e) {}
          try { _restoreScroll(rec.path); } catch (e) {}
          _notify();
        },
        onClose: function (tab) {
          var rec = byId[tab.id];
          var _wasIntro = !!(rec && String(rec.path || "").indexOf("getting-started.htm") >= 0);
          // Closing the intro (ANY path: native close btn, tab menu, panel x,
          // Close all) dismisses it PERSISTENTLY so it never auto-opens again —
          // across reloads too (the user explicitly closed it). openTab +
          // _showIntro both then refuse to resurrect it.
          if (_wasIntro) {
            try { state._introDismissed = true; } catch (e) {}
            try { if (state._dismissIntroPersistent) state._dismissIntroPersistent(); } catch (e) {}
          }
          if (rec) {
            delete byPath[rec.path]; delete byId[tab.id]; delete _dirtyPaths[rec.path];
            // ALSO drop it from the independent open-set + current pointer — else
            // _list()'s fallback (open-set / _current, used when the tab strip is
            // empty) reports the just-closed file as still open. This is why the
            // intro "couldn't be closed": the tab DID close, but list() kept
            // returning it from the stale open-set.
            _openSetDel(rec.path);
            if (_current && _current.path === rec.path) _current = null;
          }
          _persist();
          // LAST tab closed? With multiple tabs the component activates a
          // neighbour (→ onSwitch re-previews it) so the close is visibly
          // effective. With a SINGLE tab there is no neighbour, so without this
          // the body is just blanked and the view looks stuck/broken — which is
          // why middle-clicking the only tab "did nothing" visible. Reset to a
          // clean empty state: clear the body, drop the active file from the URL
          // (so a reload doesn't silently reopen it), forget the last-visited
          // path, and show the Getting-started intro.
          if (tabsC && tabsC.tabs && !tabsC.tabs().length) {
            if (body) body.innerHTML = "";
            state._lastPreviewPath = null;
            try { _clearRouteParam("remote_ws_workspace", "wpath"); } catch (e) {}
            try { _clearRouteParam("remote_ws_local", "lpath"); } catch (e) {}
            // Also strip the SHORT aliases from the address bar. A deep-link param
            // (e.g. ?lpath=repo/…) can linger when the file it pointed at was
            // never opened this session (filtered as unreachable while offline);
            // closing to the empty state should not keep a stale file in the URL.
            try {
              var _u = new URL(window.location.href);
              _u.searchParams.delete("wpath"); _u.searchParams.delete("lpath");
              history.replaceState(history.state, "", _u.pathname + (_u.search || "") + _u.hash);
            } catch (e) {}
            try { localStorage.removeItem(_lastVisitKey()); } catch (e) {}
            // Defer the intro re-preview to the next tick: it re-enters this
            // tabs manager (ensure + openTab add a new tab), so it must run AFTER
            // the component's in-flight close() finishes, not during it. BUT if
            // the tab the user just closed WAS the intro, don't reopen it — that
            // made getting-started.htm "impossible to close" (it reopened itself
            // on close). Dismissing the intro → leave the clean empty state.
            // Also skip entirely during a bulk Close-all: the LAST tab closed may
            // be a non-intro file, which would otherwise resurrect the intro — so
            // "Close all" could never clear getting-started.htm.
            if (!_wasIntro && !_bulkClosing) {
              try { setTimeout(function () {
                if (tabsC && tabsC.tabs && !tabsC.tabs().length && !_bulkClosing) { try { _showIntro(); } catch (e) {} }
              }, 0); } catch (e) {}
            }
          }
          _notify();
        },
        // Right-click a file tab → a small menu (Close / Close others / Close all
        // + Copy path + Open as a shareable link). AppUITabs' built-in menu needs
        // a #contextMenu element this page lacks, so we render our own via the
        // vendored AppUIContextMenu (falls back to the default actions directly).
        onContextMenu: _createContentTabMenu({
          getRecord: function (id) { return byId[id]; },
          getActive: function () { return api && api.active && api.active(); },
          status, _stripVfs, sshUrl, _urlParam
        })
      });
      api = tabsC;
      // Restore session data without triggering re-preview while tabs switch.
      try {
        restoring = true;
        var restored = tabSession.restore({api: api, byId: byId, byPath: byPath,
          tabIcon: _tabIcon, addOpen: _openSetAdd,
          switchTab: function (id) { suppress = true; try { api.switch(id); } finally { suppress = false; } },
          setCurrent: function (record) { _current = record; }
        });
        restoring = false;
        if (restored) { _persist(); _notify(); }
      } catch (e) { restoring = false; }
      return { body: body };
    }
    // Open (or activate) a tab for this file. Called BY previewFile — so we
    // SUPPRESS the onSwitch re-preview to avoid infinite recursion.
