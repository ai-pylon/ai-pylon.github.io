  // Share/restore tab sessions without owning tab UI state.
  function _createContentTabSession({ _list, _stripVfs, sshUrl, state, _VFS_PARAM, _contentBody, ensure, openTab, _addVfs, previewFile, _activate, getFiles }) {
    // --- Session sharing (#8): encode the OPEN-TAB SET + active file into a
    // shareable ?session= link (client-side, no server state). The recipient's
    // load restores the same multi-file session. Builds on the existing per-file
    // ?vfs= deep-link + the ordered open-set. Bounded (caps the tab count).
    function _shareSessionLink() {
      try {
        var files = _list();
        if (!files.length) return "";
        var active = (files.filter(function (f) { return f.active; })[0] || files[0]);
        var payload = {
          v: 1,
          tabs: files.slice(0, 40).map(function (f) { return _stripVfs(sshUrl(f.path)); }),
          active: active ? _stripVfs(sshUrl(active.path)) : null,
        };
        // #11: also carry the WORKING CONTEXT so a shared link reconstructs more
        // than the open tabs — the mounts + cross-instance endpoints the user had
        // (client-side only; the recipient merges them into their own set). Bounded.
        try {
          if (state.mounts && state.mounts.length) payload.mounts = state.mounts.slice(0, 20);
          if (state.instances && state.instances.length) payload.instances = state.instances.slice(0, 10);
        } catch (e) {}
        var json = JSON.stringify(payload);
        var b64 = getFiles().textToBase64(json, {urlSafe: true});
        var u = new URL(window.location.href);
        u.search = ""; u.searchParams.delete(_VFS_PARAM);
        u.searchParams.set("session", b64);
        return location.origin + u.pathname + "?session=" + b64;
      } catch (e) { return ""; }
    }
    // Restore a shared session from the ?session= param (ordered tabs + active).
    // Returns true if it restored something. Safe: ignores unreachable paths.
    function _restoreSession() {
      try {
        var raw = new URLSearchParams(window.location.search).get("session");
        if (!raw) return false;
        var payload = JSON.parse(getFiles().textFromBase64(raw, {urlSafe: true}));
        if (!payload || !Array.isArray(payload.tabs) || !payload.tabs.length) return false;
        // #11: merge any shared working-context (mounts + cross-instance endpoints)
        // into the recipient's OWN sets (dedup by value), persist, so the shared
        // link reconstructs the context — not just the open tabs. Best-effort.
        try {
          if (Array.isArray(payload.mounts) && payload.mounts.length) {
            state.mounts = state.mounts || [];
            payload.mounts.forEach(function (m) {
              var exists = state.mounts.some(function (x) { return JSON.stringify(x) === JSON.stringify(m); });
              if (!exists) state.mounts.push(m);
            });
            try { _ls.set("mounts", JSON.stringify(state.mounts)); } catch (e) {}
          }
          if (Array.isArray(payload.instances) && payload.instances.length) {
            state.instances = state.instances || [];
            payload.instances.forEach(function (ep) {
              if (state.instances.indexOf(ep) < 0) state.instances.push(ep);
            });
            try { _ls.set("instances", JSON.stringify(state.instances)); } catch (e) {}
          }
        } catch (e) {}
        var host = _contentBody() || state._contentHost || document.querySelector("#app-content");
        if (host) { try { ensure(host); } catch (e) {} }
        payload.tabs.forEach(function (sv) {
          var url = _addVfs(sv);
          var nm = String(url).split("/").pop() || url;
          // #26: ADD the tab only (openTab registers it without converting).
          // Previewing every restored tab serialized N converts up-front; instead
          // we convert ONLY the active one below — the rest convert lazily on the
          // first switch (the tab bar fully supports inactive, not-yet-rendered tabs).
          try { openTab(decodeURIComponent(nm), url); } catch (e) {}
        });
        if (payload.active) {
          var au = _addVfs(payload.active);
          var anm = String(au).split("/").pop() || au;
          try { previewFile(decodeURIComponent(anm), au); } catch (e) {}
          try { _activate(au); } catch (e) {}
        }
        return true;
      } catch (e) { return false; }
    }

    return {_shareSessionLink, _restoreSession};
  }
