  // PUBLIC registration API — lets a later src partial, a vendored lib, or a
  // server-injected <script> add/override a previewer with ZERO edits here:
  //   window.RemoteWsPreviewers.register({id,label,match:{ext:["csv"]}}, fn)
  // Also re-fires a 'remote-ws:previewers-changed' event so an open dropdown can
  // refresh. Idempotent + safe to call before OR after this file loads (the
  // queue drains any pre-registrations stashed on the global).
  (function () {
    var api = {
      register: function (manifest, render, opts) {
        var p = PreviewerRegistry.register(manifest, render, opts);
        try { window.dispatchEvent(new CustomEvent("remote-ws:previewers-changed", { detail: { id: p.id } })); } catch (e) {}
        return p;
      },
      // Register a JSON-only manifest (no render fn): resolved at dispatch via
      // its `kind` (an alias to a built-in renderer) or, if it declares a
      // `renderUrl`, by lazy-loading that script (which calls register() with a
      // real fn for the same id, replacing this declaration in place).
      registerManifest: function (m) { return this.register(m); },
      get: function (id) { return PreviewerRegistry.get(id); },
      rev: function () { return PreviewerRegistry.rev(); },
      list: function () { return PreviewerRegistry.manifest(); },
      // Run the REAL dispatch for a filename (no reimplementation) — returns the
      // winning previewer id + the ordered applicable list + archive/expandable
      // flags, so the Config ▸ Previewers "test a filename" box shows exactly what
      // WOULD be chosen (match → sniff → priority). Defensive: never throws.
      resolve: function (name) {
        name = String(name || "");
        var out = { name: name, winner: null, applicable: [], archive: null, expandable: false };
        try { out.winner = _previewerFor(name); } catch (e) {}
        try { out.applicable = _applicablePreviewers(name) || []; } catch (e) {}
        try { var ap = _archivePreviewerFor(name); out.archive = ap || null; } catch (e) {}
        try { out.expandable = !!_isExpandableArchive(name); } catch (e) {}
        return out;
      },
      // --- USER OVERRIDES (configurable, persisted) ------------------------- #
      // A user can RECONFIGURE safe data fields of a previewer — expandable,
      // archive, the match extension list, priority — from the Config ▸
      // Previewers manager. Overrides are stored in localStorage and RE-APPLIED
      // on every load (built-ins re-register from code each load, so the patch
      // must re-run). We patch the LIVE object's data fields in place (never the
      // render fn / match fn), recompiling match when ext changes. Safe + revertible.
      _OV_KEY: "remote_ws.previewer_overrides",
      _OV_URL: "/v1/ws/previewer-overrides",
      getOverrides: function () {
        try { return JSON.parse(localStorage.getItem(this._OV_KEY) || "{}") || {}; } catch (e) { return {}; }
      },
      // Push the full override map to the server (best-effort) so the config
      // follows the user across browsers/devices + survives a cache clear. The
      // server is source-of-truth on load (syncFromServer); localStorage is the
      // instant local cache + offline fallback. Never throws into a toggle.
      _pushServer: function () {
        try {
          var all = this.getOverrides();
          var u = (typeof api === "function") ? api(this._OV_URL) : ((window.WS_BASE || "") + this._OV_URL);
          fetch(u, { method: "POST", credentials: "include",
                     headers: { "Content-Type": "application/json" },
                     body: JSON.stringify({ overrides: all }) }).catch(function () {});
        } catch (e) {}
      },
      // On load, pull the server copy and ADOPT it as the local cache (server
      // wins — it's the cross-device source of truth), then re-apply. If the
      // server is unreachable / empty, the existing localStorage stands.
      syncFromServer: function () {
        var self = this;
        try {
          var u = (typeof api === "function") ? api(this._OV_URL) : ((window.WS_BASE || "") + this._OV_URL);
            return jget(self._OV_URL).then(function (r) { return r.j; })
            .then(function (j) {
              if (j && j.ok && j.overrides && typeof j.overrides === "object" &&
                  Object.keys(j.overrides).length) {
                try { localStorage.setItem(self._OV_KEY, JSON.stringify(j.overrides)); } catch (e) {}
                self.applyOverrides();
              }
              return true;
            }).catch(function () { return false; });
        } catch (e) { return Promise.resolve(false); }
      },
      setOverride: function (id, patch) {
        var all = this.getOverrides();
        all[id] = Object.assign(all[id] || {}, patch || {});
        try { localStorage.setItem(this._OV_KEY, JSON.stringify(all)); } catch (e) {}
        this.applyOverrides();
        this._pushServer();
        try { window.dispatchEvent(new CustomEvent("remote-ws:previewers-changed", { detail: { id: id } })); } catch (e) {}
      },
      clearOverride: function (id) {
        var all = this.getOverrides();
        if (id == null) { all = {}; } else { delete all[id]; }
        try { localStorage.setItem(this._OV_KEY, JSON.stringify(all)); } catch (e) {}
        this.applyOverrides();
        this._pushServer();
        try { window.dispatchEvent(new CustomEvent("remote-ws:previewers-changed", { detail: { id: id } })); } catch (e) {}
      },
      // Patch live previewer objects from the stored overrides. Idempotent.
      applyOverrides: function () {
        var all = this.getOverrides();
        for (var id in all) {
          if (!all.hasOwnProperty(id)) continue;
          var p = PreviewerRegistry.get(id);
          if (!p) continue;
          var ov = all[id] || {};
          if (ov.expandable != null) p.expandable = !!ov.expandable;
          if (ov.archive != null) p.archive = !!ov.archive;
          if (ov.priority != null) p.priority = +ov.priority || 0;
          if (ov.ext != null) {
            // ext may be a space/comma list → recompile the match (ext form only;
            // a function matcher is left untouched — those aren't ext-editable).
            var exts = String(ov.ext).split(/[\s,]+/).filter(Boolean);
            if (exts.length) {
              p._match = { ext: exts };
              try { p.match = _compileMatch({ ext: exts }); } catch (e) {}
            }
          }
          p._overridden = true;
        }
        return all;
      },
      // --- USER-DEFINED PREVIEWERS (create-from-UI, persisted) -------------- #
      // A user can DECLARE a new previewer for custom extensions WITHOUT code, by
      // aliasing an existing renderer via `kind` (e.g. map ".foo" → the markdown
      // renderer). Stored as JSON manifests in localStorage + re-registered on
      // every load (the registry is rebuilt from code each load). No arbitrary
      // code: only a declarative {id, label, ext[], kind} — the render fn is the
      // aliased built-in's, which keeps this safe. (A renderUrl path exists for
      // real code but is NOT exposed to this UI form.)
      _UP_KEY: "remote_ws.user_previewers",
      getUserPreviewers: function () {
        try { var a = JSON.parse(localStorage.getItem(this._UP_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
      },
      addUserPreviewer: function (def) {
        def = def || {};
        var id = String(def.id || "").trim();
        var exts = String(def.ext || "").split(/[\s,]+/).filter(Boolean);
        var kind = String(def.kind || "").trim();
        if (!id || !exts.length || !kind) return { ok: false, error: "need id, ext, and a base renderer (kind)" };
        if (!PreviewerRegistry.get(kind)) return { ok: false, error: "unknown base renderer: " + kind };
        var rec = { id: id, label: String(def.label || id), ext: exts, kind: kind, user: true };
        var all = this.getUserPreviewers().filter(function (m) { return m.id !== id; });
        all.push(rec);
        try { localStorage.setItem(this._UP_KEY, JSON.stringify(all)); } catch (e) {}
        this.applyUserPreviewers();
        try { window.dispatchEvent(new CustomEvent("remote-ws:previewers-changed", { detail: { id: id } })); } catch (e) {}
        return { ok: true, id: id };
      },
      removeUserPreviewer: function (id) {
        var all = this.getUserPreviewers().filter(function (m) { return m.id !== id; });
        try { localStorage.setItem(this._UP_KEY, JSON.stringify(all)); } catch (e) {}
        try { PreviewerRegistry.remove && PreviewerRegistry.remove(id); } catch (e) {}
        try { window.dispatchEvent(new CustomEvent("remote-ws:previewers-changed", { detail: { id: id } })); } catch (e) {}
      },
      // Register all stored user previewers (idempotent — register replaces by id).
      applyUserPreviewers: function () {
        var all = this.getUserPreviewers();
        all.forEach(function (m) {
          try {
            if (!PreviewerRegistry.get(m.kind)) return;   // base renderer gone → skip
            api.register({ id: m.id, label: m.label, match: { ext: m.ext }, kind: m.kind, user: true });
          } catch (e) {}
        });
        return all;
      }
    };
    // Drain any registrations queued before this file ran.
    var pending = (window.RemoteWsPreviewers && window.RemoteWsPreviewers._queue) || [];
    window.RemoteWsPreviewers = api;
    pending.forEach(function (a) { try { api.register.apply(api, a); } catch (e) {} });
  })();

