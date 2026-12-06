// Remote Workspace — AppUI page. Full layout: menu bar, left sidebar (remote
// SFTP file tree + mount), right sidebar (kiro chat + session), content, and
// status bar. The pod relays to a detached kiro-ACP agent on the stable remote.
(function () {
  "use strict";

  // ===== localStorage NAMESPACE (WORKSPACE_APP_TODO #21) ====================
  // The app's localStorage keys historically used the v1 'remote_ws.' prefix.
  // Migrate to a 'workspace.' prefix WITHOUT losing existing settings: _ls reads
  // the NEW key first, falls back to the LEGACY key (and lazily migrates it
  // forward on read), and WRITES the new key. A one-time bulk migration on load
  // copies any remaining legacy keys so nothing is stripped. Every call site
  // goes through _ls.{get,set,remove} so the raw prefix lives in ONE place.
  var _LS_NEW = "workspace.", _LS_OLD = "remote_ws.";
  var _ls = (function () {
    function _lsOk() { try { return !!window.localStorage; } catch (e) { return false; } }
    return {
      get: function (name, dflt) {
        if (!_lsOk()) return (dflt === undefined ? null : dflt);
        try {
          var v = localStorage.getItem(_LS_NEW + name);
          if (v !== null) return v;
          var old = localStorage.getItem(_LS_OLD + name);
          if (old !== null) {
            try { localStorage.setItem(_LS_NEW + name, old); } catch (e) {}  // migrate forward
            return old;
          }
        } catch (e) {}
        return (dflt === undefined ? null : dflt);
      },
      set: function (name, val) {
        if (!_lsOk()) return;
        try { localStorage.setItem(_LS_NEW + name, String(val)); } catch (e) {}
      },
      remove: function (name) {
        if (!_lsOk()) return;
        try { localStorage.removeItem(_LS_NEW + name); } catch (e) {}
        try { localStorage.removeItem(_LS_OLD + name); } catch (e) {}  // also drop legacy
      },
    };
  })();
  // One-time bulk migration: copy every remaining remote_ws.* key to workspace.*
  // (non-destructive — legacy keys are left in place as a rollback safety net;
  // _ls.remove clears both when a setting is explicitly deleted).
  (function _migrateLegacyLs() {
    try {
      if (!window.localStorage) return;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(_LS_OLD) === 0) {
          var nk = _LS_NEW + k.slice(_LS_OLD.length);
          if (localStorage.getItem(nk) === null) {
            try { localStorage.setItem(nk, localStorage.getItem(k)); } catch (e) {}
          }
        }
      }
    } catch (e) { /* best-effort */ }
  })();


  // ===== FOLDER-TAB NAMING (one source of truth) ===========================
  // A folder opened as a content tab carries a TRAILING-SLASH path marker (a
  // file url never ends in '/'), and its Opened-tree row / tab title show the
  // folder BASENAME without the slash. These two representations were derived
  // independently in _openFolderTable (tab) and _ofItemNode (Opened row), so a
  // future tweak could desync the tab title from the Opened label. Centralize:
  //   _folderTabPath(url)  → the canonical tab path  (…/basename/  with marker)
  //   _folderTabName(name) → the short display name   (basename, slash stripped,
  //                          verbose "(…root label…)" suffix removed)
  function _folderTabPath(url) {
    var u = String(url || "").replace(/\/+$/, "");
    return u ? (u + "/") : u;
  }
  function _folderTabName(name, fallbackUrl) {
    var n = String(name || "").replace(/\s*\([^)]*\)\s*$/, "").replace(/\/+$/, "").trim();
    if (!n && fallbackUrl) n = String(fallbackUrl).replace(/\/+$/, "").split("/").pop() || "";
    return n || "folder";
  }

  // ===== SHARED PLUGIN-REGISTRY FACTORY =====================================
  // One generic, data-driven registry used by EVERY plugin system in this app
  // (previewers, data sources, mount kinds, open-with actions, diagram
  // renderers, table export formats, …). It gives each a consistent surface:
  //   register(manifest[, impl][, opts]) / registerAll(arr) / get(id) /
  //   list() (LIVE ordered array) / manifest() (JSON view) / match(id-or-pred…)
  // A manifest is a plain JSON-serializable record ({id, label, …}); non-JSON
  // bits (functions like render/run/serialize) are attached live via `impl` or
  // kept as fn fields. Ordering is registration order, with optional before/
  // after anchors. Re-registering an id REPLACES in place (so a plugin — or a
  // server manifest — can override a built-in). This mirrors the previewer
  // registry exactly, generalized so a new plugin kind is ~10 lines, not a new
  // bespoke table + its scattered consumers.
  //
  //   opts.fnFields : array of manifest keys that are FUNCTIONS (kept live, not
  //                   JSON-serialized in manifest()). Default ["render"].
  //   opts.required : array of required manifest keys. Default ["id"].
  function makeRegistry(opts) {
    opts = opts || {};
    var FN = opts.fnFields || ["render"];
    var REQ = opts.required || ["id"];
    var _list = [], _index = {};
    function _normalize(manifest, impl) {
      var p = {};
      for (var k in manifest) if (manifest.hasOwnProperty(k)) p[k] = manifest[k];
      REQ.forEach(function (r) { if (p[r] == null) throw new Error("registry manifest needs '" + r + "'"); });
      // `impl` may be a single function (bound to the FIRST fnField) or an object
      // of fn fields. Either overrides the manifest's own fn fields.
      if (typeof impl === "function") { p[FN[0]] = impl; }
      else if (impl && typeof impl === "object") { for (var j in impl) if (impl.hasOwnProperty(j)) p[j] = impl[j]; }
      // Stable ordering + provenance defaults. `priority` (higher = earlier in
      // ranked()) defaults to 0; `source` records where an entry came from
      // ("builtin" unless a plugin tags it, e.g. "plugin"/"user") so manifests
      // and the ranked() ordering are predictable.
      if (p.priority == null) p.priority = 0;
      if (p.source == null) p.source = "builtin";
      return p;
    }
    function _insert(p, o) {
      o = o || {};
      if (_index[p.id]) { var at = _list.indexOf(_index[p.id]); _list[at] = p; _index[p.id] = p; return p; }
      var anchor = o.before || o.after || p.before || p.after, idx = -1;
      if (anchor && _index[anchor]) idx = _list.indexOf(_index[anchor]);
      if (idx < 0) _list.push(p);
      else _list.splice((o.after || p.after) ? idx + 1 : idx, 0, p);
      _index[p.id] = p; return p;
    }
    return {
      register: function (manifest, impl, o) {
        // Disambiguate a 2nd-arg OBJECT: an IMPL carries fn fields (keys in FN);
        // an OPTS carries before/after. (A single function 2nd arg is always impl.)
        if (impl && typeof impl === "object" && !o) {
          var hasFn = FN.some(function (f) { return typeof impl[f] === "function"; });
          if (!hasFn && (impl.before || impl.after)) { o = impl; impl = undefined; }
        }
        return _insert(_normalize(manifest, impl), o || {});
      },
      registerAll: function (arr) { var self = this; (arr || []).forEach(function (m) { self.register(m); }); return _list; },
      get: function (id) { return _index[id] || null; },
      list: function () { return _list; },
      // Return the first entry for which pred(entry) is truthy (priority order).
      find: function (pred) { for (var i = 0; i < _list.length; i++) { try { if (pred(_list[i])) return _list[i]; } catch (e) {} } return null; },
      // Entries ordered by `priority` DESCENDING with a STABLE tiebreak
      // (registration order) — so a plugin can raise its entry above the
      // built-ins without disturbing equal-priority ordering. Returns a NEW
      // array (does not reorder the registry's own list / insert anchors).
      ranked: function () {
        return _list.map(function (p, i) { return { p: p, i: i }; })
          .sort(function (a, b) {
            var pa = a.p.priority || 0, pb = b.p.priority || 0;
            return pb - pa || a.i - b.i;   // higher priority first; stable tiebreak
          })
          .map(function (x) { return x.p; });
      },
      // JSON view: every manifest with fn fields stripped (and has<Fn> booleans).
      // Non-JSON values (RegExp matchers, functions, undefined) are DROPPED so
      // the manifest round-trips cleanly through JSON.stringify/parse.
      manifest: function () {
        return _list.map(function (p) {
          var m = {};
          for (var k in p) if (p.hasOwnProperty(k) && FN.indexOf(k) < 0 && typeof p[k] !== "function" &&
                               k !== "before" && k !== "after") {
            var v = p[k];
            if (v === undefined) continue;                 // non-JSON
            if (v instanceof RegExp) continue;             // non-JSON matcher
            m[k] = v;
          }
          FN.forEach(function (f) { if (typeof p[f] === "function") m["has" + f.charAt(0).toUpperCase() + f.slice(1)] = true; });
          return m;
        });
      }
    };
  }

  // ===== MOUNT / REFERENCE-KIND REGISTRY ====================================
  // Mountable data-source KINDS (gitlab, gerrit, http, document store, wiki, …) are a
  // registry of {id, label, icon}. The tree icon lookup (_mountKindIcon), the
  // reference-kind labels (_REF_KINDS), and the mount picker all DERIVE from it,
  // so adding a backend kind (Bitbucket, Confluence, …) is ONE register() call.
  // Per-kind fetch/tree endpoints (/v1/ws/<kind>/*) are dispatched by id.
  // Public: window.RemoteWsMounts.register({id,label,icon}).
  var MountRegistry = makeRegistry({ fnFields: [], required: ["id", "label"] });
  MountRegistry.registerAll([
    { id: "gitlab",  label: "GitLab",  icon: "🦊", mountable: true },
    { id: "gerrit",  label: "Gerrit",  icon: "⎇",  mountable: true },
    { id: "http",    label: "HTTP",    icon: "🌐" },
    { id: "fpt",     label: "FPT",     icon: "🧩" },
    { id: "wiki",    label: "Wiki",    icon: "📖" },
    { id: "archive", label: "Archive", icon: "🗜" },
    { id: "ssh",     label: "SSH",     icon: "🔗" },
    { id: "path",    label: "Path",    icon: "🔗" },
    { id: "upload",  label: "Upload",  icon: "📤" }
  ]);
  try { window.RemoteWsMounts = MountRegistry; } catch (e) {}

  // ===== TABLE-COLUMN REGISTRY ==============================================
  // Folder / archive (and other) tables can be EXTENDED with extra columns
  // WITHOUT editing the renderer. A column manifest is
  //   { id, label, scope, value(entry)->string|node, align?, order? }
  // where `scope` names the table family it applies to ("folder","zip","csv",
  // or "*" for all). `value` is a fn (fnField) that derives the cell from a row
  // entry; a domain plugin (e.g. a RAN config "MO class") registers one column
  // and it appears in the matching tables. Consumers call
  //   RemoteWsColumns.forScope(scope) -> [{id,label,value,align}]
  // Public: window.RemoteWsColumns.register({id,label,scope}, valueFn).
  var ColumnRegistry = makeRegistry({ fnFields: ["value"], required: ["id", "label", "scope"] });
  // Helper: the ordered extra columns whose scope matches (exact or "*").
  ColumnRegistry.forScope = function (scope) {
    return ColumnRegistry.list().filter(function (c) {
      return typeof c.value === "function" && (c.scope === "*" || c.scope === scope);
    });
  };
  try { window.RemoteWsColumns = ColumnRegistry; } catch (e) {}

