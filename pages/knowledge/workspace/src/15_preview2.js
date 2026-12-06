  // ===== PREVIEWER REGISTRY (framework) =====================================
  // The previewer system is DATA-DRIVEN: a previewer is a JSON-serializable
  // MANIFEST (id/label/match/applies/flags/options) + a render FUNCTION. The
  // registry is the ONE place that owns the ordered list, compiles the JSON
  // matcher forms into predicates, and exposes a PUBLIC registration API so new
  // previewers can be added WITHOUT editing this file:
  //
  //   // from any later src partial, a vendored lib, or an injected <script>:
  //   window.RemoteWsPreviewers.register({
  //     id: "csv", label: "CSV table",
  //     match: { ext: ["csv", "tsv"] },        // JSON form (or a RegExp / fn)
  //     before: "data"                          // optional precedence anchor
  //   }, function (ctx) { ctx.box.innerHTML = renderCsv(ctx.src); });
  //
  // MATCHER JSON FORMS (compiled to fn(name)->bool by _compileMatch):
  //   { ext: ["md","markdown"] }     extension allow-list (case-insensitive)
  //   { re: "\\.wiki$", flags:"i" }  a RegExp source + flags
  //   "*" | true                      match anything (the Raw fallback)
  //   <RegExp> | <fn(name)>           passed through unchanged (JS-only forms)
  //
  // MANIFEST FIELDS (the JSON-serializable surface; render is attached live):
  //   id       unique key (dropdown value + session key)         [required]
  //   label    dropdown label                                    [required]
  //   match    default-for-this-file predicate (JSON/RegExp/fn)
  //   applies  offered-in-dropdown predicate (optional; see _applicable*)
  //   office   true → applies only to office/pdf (binary)
  //   archive  true → binary archive, preview-only (not offered for text)
  //   options  per-previewer render options (⚙ dialog)           [see sysdoc]
  //   sniff    fn(text, name) -> bool — CONTENT signature. When the source text
  //            is available, a plugin whose sniff() matches is chosen over the
  //            plain filename default (content beats name). FE-only (not JSON).
  //   render   fn(ctx) — attached at register(); NOT in the JSON manifest
  //   before/after  id to anchor insertion order (framework-only; optional)
  //
  // Everything downstream (_defaultPreviewer / _applicablePreviewers / the
  // dropdown / _PREVIEWER_LABELS) derives from registry.list(), so adding a
  // previewer is a single register() call — no edits to the dispatch, the
  // dropdown, or the applicable-set.
  var PreviewerRegistry = (function () {
    var _list = [];                 // ordered previewer objects (manifest+render)
    var _index = {};                // id -> previewer
    var _rev = 0;                   // bumped on every list mutation → memo cache key

    // Compile a JSON/RegExp/fn matcher form into a predicate fn(name)->bool.
    function _compileMatch(m) {
      if (m == null) return function () { return false; };
      if (typeof m === "function") return function (n) { return !!m(n); };
      if (m instanceof RegExp) return function (n) { return m.test(String(n || "")); };
      if (m === "*" || m === true) return function () { return true; };
      if (typeof m === "object") {
        if (Array.isArray(m.ext)) {
          // Precompile to a Set lookup (O(1)) instead of array + indexOf (O(exts))
          // so the hot default/applicable scans don't do a linear probe per plugin.
          var _extSet = (typeof Set === "function") ? new Set() : null;
          var _extArr = [];
          m.ext.forEach(function (e) {
            var x = String(e).replace(/^\./, "").toLowerCase();
            if (_extSet) _extSet.add(x); else _extArr.push(x);
          });
          return function (n) {
            var s = String(n || "");
            var dot = s.lastIndexOf(".");
            if (dot < 0) return false;
            var ext = s.slice(dot + 1).toLowerCase();
            return _extSet ? _extSet.has(ext) : _extArr.indexOf(ext) >= 0;
          };
        }
        if (m.re) {
          var rx; try { rx = new RegExp(m.re, m.flags || ""); } catch (e) { rx = null; }
          return rx ? function (n) { return rx.test(String(n || "")); } : function () { return false; };
        }
      }
      return function () { return false; };
    }

    // Compile a `sniff` form → fn(text, name) -> bool. A FUNCTION passes through.
    // JSON forms (so a server manifest can declare content sniffing as DATA):
    //   { contains: "x" }  substring (case-insensitive)
    //   { re: "...", flags } RegExp over the text
    //   { ext: [...] }      gate: the NAME must match these exts
    // Keys combine with AND (ext gate + contains/re). null → never matches.
    function _compileSniff(s) {
      if (s == null) return null;
      if (typeof s === "function") return function (t, n) { try { return !!s(t, n); } catch (e) { return false; } };
      if (s instanceof RegExp) return function (t) { return s.test(String(t || "")); };
      if (typeof s === "object") {
        var extFn = Array.isArray(s.ext) ? _compileMatch({ ext: s.ext }) : null;
        var sub = s.contains != null ? String(s.contains).toLowerCase() : null;
        var rx = null; if (s.re) { try { rx = new RegExp(s.re, s.flags || ""); } catch (e) { rx = null; } }
        return function (t, n) {
          if (extFn && !extFn(n)) return false;
          var txt = String(t || "");
          if (sub != null && txt.toLowerCase().indexOf(sub) < 0) return false;
          if (rx && !rx.test(txt)) return false;
          return !!(sub != null || rx || extFn);   // at least one real condition held
        };
      }
      return null;
    }
    // Compile a `sniffBytes` form → fn(headB64, name) -> bool over the file's
    // first bytes (base64). FUNCTION passes through. JSON forms:
    //   { b64prefix: "UEsD" }   the base64 head startsWith this (raw b64 compare)
    //   { magic: "%PDF" }       decode the head → startsWith this ASCII magic
    function _compileSniffBytes(s) {
      if (s == null) return null;
      if (typeof s === "function") return function (b, n) { try { return !!s(b, n); } catch (e) { return false; } };
      if (typeof s === "object") {
        var pfx = s.b64prefix != null ? String(s.b64prefix) : null;
        var magic = s.magic != null ? String(s.magic) : null;
        return function (b64) {
          var h = String(b64 || "");
          if (pfx != null) return h.slice(0, pfx.length) === pfx;
          if (magic != null) {
            var dec = ""; try { dec = (typeof atob === "function") ? atob(h.slice(0, 64)) : ""; } catch (e) { dec = ""; }
            return dec.slice(0, magic.length) === magic;
          }
          return false;
        };
      }
      return null;
    }

    // Normalize a manifest (compile its matchers, default applies) + attach the
    // render fn. The raw JSON forms are kept on `_match`/`_applies` so a server
    // manifest round-trips; the compiled predicates live on `match`/`applies`.
    function _normalize(manifest, render) {
      var p = {};
      for (var k in manifest) if (manifest.hasOwnProperty(k)) p[k] = manifest[k];
      if (!p.id) throw new Error("previewer manifest needs an id");
      p._match = manifest.match;            // original (JSON-serializable) form
      p.match = _compileMatch(manifest.match);
      if (manifest.applies != null) { p._applies = manifest.applies; p.applies = _compileMatch(manifest.applies); }
      // #8 SCOPED flag: a format-specific previewer should only be OFFERED for
      // its own files (applies === match). Setting `scoped:true` defaults applies
      // to the SAME matcher as match, so a plugin doesn't hand-write the ext list
      // twice. An explicit `applies` still wins (set above).
      else if (manifest.scoped && manifest.match != null) { p._applies = manifest.match; p.applies = _compileMatch(manifest.match); }
      // CONTENT-SIGNATURE detection: an optional sniff(text, name) -> bool. When
      // the file's source text is available at dispatch time, a plugin whose
      // sniff() returns true WINS over the plain filename default — so a file can
      // be routed by its CONTENT, not just its name (e.g. an FPT item saved under
      // a non-FPT filename still gets the FPT view). Kept as a fn on the plugin;
      // not JSON-serializable, so a server manifest can't carry executable sniff
      // logic (it stays a FE-authored predicate, surfaced as hasSniff in manifest()).
      // CONTENT-SIGNATURE detection: sniff(text, name) -> bool. A plugin whose
      // sniff matches WINS over the plain filename default. CONFIGURABLE: besides
      // a FE fn, `sniff` accepts a JSON form compiled by _compileSniff:
      //   { contains: "needle" }            substring in the text (ci)
      //   { re: "openapi\\s*:", flags:"im" } a RegExp over the text
      //   { ext: ["ipynb"], re: "nbformat" } ext-gated regex (both must hold)
      // so a SERVER manifest can declare content sniffing as DATA (not code).
      if (manifest.sniff != null) { p._sniff = manifest.sniff; p.sniff = _compileSniff(manifest.sniff); }
      // #6 BINARY magic-number: sniffBytes(headB64, name) -> bool over the first
      // bytes (base64). CONFIGURABLE JSON form compiled by _compileSniffBytes:
      //   { b64prefix: "UEsD" }      base64 head equals/startsWith (zip = PK)
      //   { magic: "%PDF" }          decode the head bytes, startsWith this ASCII
      //   { magic: "SQLite format 3" }
      // so magic numbers are declarable in a server manifest too.
      if (manifest.sniffBytes != null) { p._sniffBytes = manifest.sniffBytes; p.sniffBytes = _compileSniffBytes(manifest.sniffBytes); }
      if (typeof render === "function") p.render = render;
      else if (typeof manifest.render === "function") p.render = manifest.render;
      return p;
    }

    function _insert(p, opts) {
      opts = opts || {};
      _rev++;                            // any mutation invalidates selection memo caches
      if (_index[p.id]) {               // replace in place (same slot)
        var at = _list.indexOf(_index[p.id]);
        _list[at] = p; _index[p.id] = p; return p;
      }
      var anchor = opts.before || opts.after || p.before || p.after;
      var idx = -1;
      if (anchor && _index[anchor]) idx = _list.indexOf(_index[anchor]);
      if (idx < 0) _list.push(p);
      else _list.splice((opts.after || p.after) ? idx + 1 : idx, 0, p);
      _index[p.id] = p;
      return p;
    }

    return {
      // register(manifest[, renderFn][, opts]) — the PUBLIC entrypoint. A
      // previewer with no render fn is DECLARATIVE-ONLY (e.g. a server manifest
      // that maps to a built-in via `kind`); it's resolved at dispatch time.
      register: function (manifest, render, opts) {
        if (typeof render === "object" && render && !opts) { opts = render; render = undefined; }
        return _insert(_normalize(manifest, render), opts || {});
      },
      // registerAll(array) — bulk register (preserves array order).
      registerAll: function (arr) { (arr || []).forEach(function (m) { this.register(m); }, this); return _list; },
      get: function (id) { return _index[id] || null; },
      list: function () { return _list; },                 // LIVE ordered array
      rev: function () { return _rev; },                   // monotonic mutation counter
      matches: function (p, name) { return typeof p.match === "function" ? !!p.match(name) : false; },
      // CONTENT-SIGNATURE selection: return the id of the FIRST plugin (in
      // registration/priority order) whose sniff(text, name) returns true,
      // optionally restricted to an `allow` id-set (the applicable previewers for
      // this file). Returns null if none sniff-match. Each sniff is wrapped so a
      // throwing/parse-failing predicate just means "no match" (never breaks
      // dispatch). This is how a plugin selects by CONTENT, not filename.
      sniff: function (text, name, allow) {
        // GATE: sniff predicates may JSON.parse / regex the WHOLE text. Skip the
        // content scan for very large sources (fall back to the filename default)
        // so opening a multi-MB file never pays an O(plugins × fullparse) cost.
        var s = String(text || "");
        if (s.length > 524288) return null;   // 512KB cap (mirrors the text-preview cap)
        for (var i = 0; i < _list.length; i++) {
          var p = _list[i];
          if (typeof p.sniff !== "function") continue;
          if (allow && allow.indexOf(p.id) < 0) continue;
          try { if (p.sniff(s, name)) return p.id; } catch (e) { /* treat as no-match */ }
        }
        return null;
      },
      // #6 BINARY content-signature selection: the id of the FIRST plugin whose
      // sniffBytes(headB64, name) returns true (optionally restricted to `allow`).
      // headB64 is the base64 of the file's first N bytes. Each predicate is
      // wrapped so a throw means "no match". Returns null if none match.
      sniffBytes: function (headB64, name, allow) {
        for (var i = 0; i < _list.length; i++) {
          var p = _list[i];
          if (typeof p.sniffBytes !== "function") continue;
          if (allow && allow.indexOf(p.id) < 0) continue;
          try { if (p.sniffBytes(headB64, name)) return p.id; } catch (e) { /* no-match */ }
        }
        return null;
      },
      // backend /v1/preview/manifest returns + the FE can introspect/merge.
      manifest: function () {
        return _list.map(function (p) {
          var m = { id: p.id, label: p.label };
          if (p._match !== undefined) m.match = p._match;
          if (p._applies !== undefined) m.applies = p._applies;
          if (p.office) m.office = true;
          if (p.archive) m.archive = true;
          if (p.expandable) m.expandable = true;
          if (p.scoped) m.scoped = true;
          if (p.needsHead) m.needsHead = p.needsHead;
          if (p.priority) m.priority = p.priority;
          if (p.options) m.options = p.options;
          m.hasRenderer = typeof p.render === "function";
          // Round-trip JSON sniff forms (so a server manifest re-import keeps
          // them); a FN form is non-serializable → only a hasSniff marker.
          if (p._sniff !== undefined && typeof p._sniff !== "function" && !(p._sniff instanceof RegExp)) m.sniff = p._sniff;
          else if (typeof p.sniff === "function") m.hasSniff = true;
          if (p._sniffBytes !== undefined && typeof p._sniffBytes !== "function") m.sniffBytes = p._sniffBytes;
          else if (typeof p.sniffBytes === "function") m.hasSniffBytes = true;
          return m;
        });
      }
    };
  })();

