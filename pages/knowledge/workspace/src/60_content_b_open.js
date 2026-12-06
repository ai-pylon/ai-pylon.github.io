    function openTab(name, path) {
      // During/just-after a bulk Close-all, an in-flight previewFile (from the
      // files we are closing, or an async preview that resolves late) must NOT
      // re-open a tab — that race was leaving the active file open after
      // "Close all". The suppression window covers those late ticks.
      if (_bulkClosing || Date.now() < _bulkUntil) { return; }
      // Once the user has dismissed the intro this session, NEVER re-add it —
      // this is the single chokepoint every intro-open flows through (empty-state
      // reopen, a status-poll re-render's previewFile, visit-restore), so the
      // dismiss sticks no matter which path tries to resurrect getting-started.htm.
      try {
        if (state && state._introDismissed && String(path || "").indexOf("getting-started.htm") >= 0) return;
      } catch (e) {}
      // Track the current file REGARDLESS of the visual tab strip (View ▸ File
      // tabs may be OFF). The Opened Files side panel reads this so it shows the
      // open file even when the horizontal tab bar is disabled — otherwise the
      // panel looked empty while a file was clearly open (the reported bug).
      _current = { name: name, path: path };
      _openSetAdd(name, path);
      if (!api) { _notify(); return; }
      var id = byPath[path];
      suppress = true;
      try {
        if (id && api.get && api.get(id)) {
          api.switch(id);
        } else {
          var tab = api.add({ title: name, icon: _tabIcon(name), data: { path: path } });
          byId[tab.id] = { name: name, path: path };
          byPath[path] = tab.id;
          api.switch(tab.id);
        }
      } finally { suppress = false; }
      _persist();
      _notify();
    }
    function _tabIcon(nm) {
      if (/\/$/.test(String(nm))) return "📁";   // folder tab (trailing-slash marker)
      var e = (String(nm).split(".").pop() || "").toLowerCase();
      if (/^(ppt[xmsb]?|doc[xm]?|xls[xmb]?|xlt[xm]|pdf)$/.test(e)) return "📄";
      if (/^(png|jpe?g|gif|webp|svg|bmp)$/.test(e)) return "🖼";
      if (/^(md|markdown)$/.test(e)) return "📝";
      return "📄";
    }
    function setEnabled(on) {
      try { _ls.set("contentTabs", on ? "1" : "0"); } catch (e) {}
      // Turning the feature OFF drops the tab UI → clear the persisted set (both
      // connection scopes) so a later re-enable starts clean (only the current
      // file reopens below).
      if (!on) {
        try {
          _ls.remove("contentTabs.open.conn");
          _ls.remove("contentTabs.open.disc");
        } catch (e) {}
      }
      // Reset the manager state so the next previewFile rebuilds (on) or renders
      // straight into #app-content (off). Re-preview the active file to apply.
      var active = null;
      try { active = tabSession.activeId(api); } catch (e) {}
      var rec = active && byId[active];
      api = null; bar = null; body = null; tabsC = null; byId = Object.create(null); byPath = Object.create(null);
      var cur = rec || (state._lastPreviewPath ? { name: (String(state._lastPreviewPath).split("/").pop()), path: state._lastPreviewPath } : null);
      // Clear the content host so ensure() (or the raw path) starts fresh.
      try { if (state._contentHost) state._contentHost.innerHTML = ""; state._contentHost.style.display = ""; } catch (e) {}
      state._lastPreviewPath = null;
      if (cur && cur.path) { try { previewFile(cur.name, cur.path); } catch (e) {} }
    }
    // --- Opened-Files side panel API: let a vertical sidebar list mirror the
    // open content tabs (same source of truth) + activate/close them, and get
    // notified on any change so it re-renders. -------------------------------
