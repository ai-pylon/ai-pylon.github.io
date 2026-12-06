  // --- Tree expansion state: CACHE-FIRST, server-synced --------------------
  // The file-explorer persists its expansion map in localStorage (INSTANT
  // expand on load — no round-trip). This bridge reconciles that local cache
  // with a per-workspace SERVER copy (<workspace>/.pylon-ws/tree-state.json)
  // so the expansion survives a pod rebuild + follows the user across devices:
  //   hydrate(key, ws)  — GET the server set, UNION-merge into the local map
  //                        (never collapses a node the user had open locally),
  //                        so the next build opens the remembered folders. Async;
  //                        resolves when merged (the caller may re-apply).
  //   watch(key, ws)    — detect changes to the local map (the user expanding/
  //                        collapsing) and DEBOUNCE-POST the new set to the
  //                        server. "Fast expand now, sync the change async."
  var _treeStateSync = (function () {
    var _watchers = {};   // storageKey -> {timer, last, ws}
    var _hookInstalled = false;
    var _selfWrite = false;   // true while WE write via _writeMap (hook ignores)
    function _readMap(key) {
      try { return (window.AppUIStorage && AppUIStorage.getJSON(key, {})) || {}; }
      catch (e) { return {}; }
    }
    function _writeMap(key, m) {
      _selfWrite = true;
      try { if (window.AppUIStorage) AppUIStorage.setJSON(key, m || {}); }
      catch (e) {}
      finally { _selfWrite = false; }
    }
    function _isJunkKey(k) {
      // Keys that can NEVER be resolved by expandTo and only bloat the set:
      // archive-member NUL-separator keys and stray "[object Object]" artifacts.
      return k.indexOf("\u0000") >= 0 || k.indexOf("\uF8FF") >= 0
             || k.indexOf("[object Object]") >= 0;
    }
    function _expandedList(m) {
      // Only the TRUTHY entries (an expanded node). Keys are tree paths; drop junk.
      return Object.keys(m || {}).filter(function (k) {
        return !!m[k] && !_isJunkKey(k);
      });
    }
    // #38: PRUNE the persisted map in place — not just filter on read. The shared
    // tree accumulates both "/" and "\\" key variants for the same node plus
    // stale cross-session keys + junk; left alone the localStorage blob only
    // grows. Rewrite the stored map to the normalized, de-duplicated set of LIVE
    // (truthy, non-junk) keys: collapse "\\" → "/" and keep the first truthy
    // value per normalized key. Returns true if it changed the stored map.
    function _pruneMap(key) {
      try {
        var m = _readMap(key);
        var keys = Object.keys(m || {});
        if (!keys.length) return false;
        var out = {}, seen = {};
        keys.forEach(function (k) {
          if (!m[k] || _isJunkKey(k)) return;          // drop falsy + junk
          var norm = k.replace(/\\/g, "/");             // unify path separators
          if (seen[norm]) return;                       // de-dupe variant
          seen[norm] = true;
          out[norm] = true;
        });
        // Only rewrite if something actually changed (fewer keys, or a key was
        // normalized/renamed) — avoids a needless write + storage churn.
        var changed = Object.keys(out).length !== keys.length
          || keys.some(function (k) { return !out.hasOwnProperty(k); });
        if (changed) _writeMap(key, out);
        return changed;
      } catch (e) { return false; }
    }
    function hydrate(key, ws) {
      if (!key) return Promise.resolve(false);
      var q = "/v1/ws/tree-state" + (ws ? ("?workspace=" + encodeURIComponent(ws)) : "");
      return fetch(api(q), { credentials: "same-origin" })
        .then(function (r) { return r.json().catch(function () { return null; }); })
        .then(function (j) {
          if (!j || !j.ok || !Array.isArray(j.expanded) || !j.expanded.length) return false;
          var m = _readMap(key), changed = false;
          j.expanded.forEach(function (p) { if (!m[p]) { m[p] = true; changed = true; } });
          if (changed) _writeMap(key, m);
          return changed;
        })
        .catch(function () { return false; });
    }
    var _saveCount = {};   // key -> number of saves (prune every Nth)
    function saveNow(key, ws) {
      if (!key) return;
      // #38: prune the stored map every few saves (cheap, amortized) so the
      // persisted blob stays normalized + bounded instead of growing forever.
      _saveCount[key] = (_saveCount[key] || 0) + 1;
      if (_saveCount[key] % 10 === 1) { try { _pruneMap(key); } catch (e) {} }
      var list = _expandedList(_readMap(key));
      var w = _watchers[key]; if (w) w.last = list.join("\n");
      fetch(api("/v1/ws/tree-state"), { method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expanded: list, workspace: ws || undefined }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .catch(function () {});
    }
    // #43: react to the tree WRITING its expansion map instead of POLLING it.
    // AppUIStorage has no change event, so wrap setJSON ONCE: on a write to a
    // watched key, schedule the same debounced save. An idle tab (no expand/
    // collapse) does ZERO work — no 1.2s interval per tab. Falls back cleanly if
    // AppUIStorage is absent (the watcher simply never fires until a write).
    function _ensureStorageHook() {
      if (_hookInstalled) return;
      if (!window.AppUIStorage || typeof AppUIStorage.setJSON !== "function") return;
      _hookInstalled = true;
      var _orig = AppUIStorage.setJSON.bind(AppUIStorage);
      AppUIStorage.setJSON = function (k, v) {
        var r = _orig(k, v);
        try {
          if (_selfWrite) return r;          // our own _writeMap → not a user change
          var w = _watchers[k];
          if (w) {
            var cur = _expandedList(_readMap(k)).join("\n");
            if (cur !== w.last) {
              w.last = cur;
              if (w.timer) clearTimeout(w.timer);
              w.timer = setTimeout(function () { w.timer = null; saveNow(k, w.ws); }, 800);
            }
          }
        } catch (e) { /* never break a storage write */ }
        return r;
      };
    }
    function watch(key, ws) {
      if (!key || _watchers[key]) return;
      var w = { timer: null, last: _expandedList(_readMap(key)).join("\n"), ws: ws };
      _watchers[key] = w;
      // Prune once on registration (clears accumulated cross-session cruft) then
      // rely on the setJSON hook — no polling interval.
      try { _pruneMap(key); w.last = _expandedList(_readMap(key)).join("\n"); } catch (e) {}
      _ensureStorageHook();
    }
    function setWorkspace(key, ws) { var w = _watchers[key]; if (w) w.ws = ws; }
    return { hydrate: hydrate, watch: watch, saveNow: saveNow, setWorkspace: setWorkspace };
  })();
  // --- Client interaction timing (best-effort, batched) --------------------
  // Record a FE UX latency (tree-filter paint ms, file-open round-trip ms, …)
  // to /v1/ws/metrics/client so it shows up under client.<op> alongside the
  // server op timings — making perf changes A/B-provable, not guessed. Buffered
  // + flushed on a short timer so a burst of keystrokes is ONE POST; never
  // throws into the hot path; silently no-ops if the endpoint is absent.
  var _cmBuf = [], _cmTimer = null;
  function _recordClientMetric(op, ms, ok) {
    try {
      if (!op || !(ms >= 0)) return;
      _cmBuf.push({ op: String(op), ms: +ms, ok: ok !== false });
      if (_cmBuf.length > 50) _cmBuf = _cmBuf.slice(-50);
      if (_cmTimer) return;
      _cmTimer = setTimeout(function () {
        _cmTimer = null;
        var batch = _cmBuf; _cmBuf = [];
        if (!batch.length) return;
        try { jpost("/v1/ws/metrics/client", { batch: batch }); } catch (e) {}
      }, 2000);
    } catch (e) { /* best-effort */ }
  }
