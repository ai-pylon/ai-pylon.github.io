  var _COLOCATE_EXT = { pptx:1,pptm:1,ppt:1,pps:1,ppsx:1,potx:1,potm:1, docx:1,docm:1,doc:1,dotx:1,dotm:1,
                        xlsx:1,xlsm:1,xlsb:1,xls:1,xltx:1,xltm:1, pdf:1,msg:1,rtf:1,html:1,htm:1 };
  var _convSaveSeen = {};   // path -> true (don't re-POST within a session)

  // Best-effort: when a convertible file is previewed, ask the backend to SAVE
  // its converter twins co-located. Idempotent server-side (skips when the
  // twins already exist). On a FRESH write, refresh the tree so the new derived
  // group shows. Fire-and-forget; swallows all errors (never affects preview).
  // Effective sysdoc rendering options for a convert-save body — mirrors the
  // preview stream's options so a PERSISTED twin matches what the live preview
  // renders (e.g. Settings ▸ Renderers "Show hidden text/slides", template).
  // Returns a plain object to spread into the convert-save JSON body.
  function _convSaveOptsBody() {
    var o = {};
    try {
      var ro = (typeof _rendererOpts === "function") ? (_rendererOpts() || {}) : {};
      if (ro.show_hidden) o.show_hidden = true;
    } catch (e) {}
    try {
      var tpl = (typeof _urlTemplate === "function") ? _urlTemplate() : null;
      if (tpl) o.template = tpl;
    } catch (e) {}
    return o;
  }

  function _maybeConvertSaveOnPreview(path) {
    try {
      var p = String(path || "");
      if (!p || p.indexOf("!") >= 0) return;                 // skip archive members
      var base = p.split("#")[0].split("?")[0];
      var ext = (base.lastIndexOf(".") >= 0 ? base.slice(base.lastIndexOf(".") + 1) : "").toLowerCase();
      if (!_COLOCATE_EXT[ext]) return;
      // The .htm opened by a source's redirect (pptx -> <stem>.htm) is that source's TWIN: the source's own
      // convert-save (started by the redirect) persists it. Converting the half-written .htm as well was a second,
      // concurrent write of the same twins - and failed ("produced no output") when the file was clicked right after
      // the upload, while it was still being written.
      try {
        if ((ext === "htm" || ext === "html") && state._htmRedirectFor) {
          var _rb = String(state._htmRedirectFor).split("#")[0].split("?")[0];
          if (_rb.replace(/\.[^./]+$/, "") === base.replace(/\.[^./]+$/, "")) return;
        }
      } catch (e) {}
      // Don't convert-save a file that IS itself a derived twin (…/<stem>.html
      // when a sibling source exists is fine — backend is idempotent — but skip
      // our synthetic markers).
      if (_convSaveSeen[p]) return;
      _convSaveSeen[p] = true;
      var url = (typeof sshUrl === "function") ? sshUrl(path) : path;
      // Honor the preview rendering options (show hidden text/slides, template)
      // so the persisted twin matches the live preview.
      var _b = _convSaveOptsBody(); _b.url = url;
      fetch(api("/v1/ws/convert-save"), { method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(_b) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) {
          // NO tree refresh on a fresh twin write — the live file-watch (EventBus
          // 'files') surfaces new files without a manual re-list, which was
          // causing the tree to visibly rebuild on open. (Intentionally a no-op.)
        })
        .catch(function () {});
    } catch (e) {}
  }

  // Source exts that REDIRECT to their rendered <stem>.htm twin on open (the
  // user reads the rendered HTML, which streams on the fly — not the binary nor,
  // for .msg, the inline email which has its own renderer). This is a small
  // POLICY gate (which sources auto-open as htm), NOT twin-naming — the twin set
  // itself comes from the server /v1/ws/twins metadata. Mirrors _COLOCATE_SRC_EXT.
  var _HTM_REDIRECT_EXT = { pptx:1,pptm:1,ppt:1,pps:1,ppsx:1,potx:1,potm:1, docx:1,docm:1,doc:1,dotx:1,dotm:1,
                            xlsx:1,xlsm:1,xlsb:1,xls:1,xltx:1,xltm:1, pdf:1 };

  // Normalize a vfs/ssh/file url (or a tree key) to a bare path, KEEPING a
  // Windows drive letter (strip only a real scheme+host, never "C:").
  function _twinNorm(s) {
    var x = String(s || "").split("?")[0].split("#")[0].replace(/\\/g, "/");
    x = x.replace(/^vfs:\/\//i, "").replace(/^ssh:\/\/[^/]+\/?/i, "")
         .replace(/^https?:\/\/[^/]+\//i, "").replace(/^file:\/\/+/i, "");
    return x.replace(/^\/+|\/+$/g, "");
  }
  // Reduce an absolute (bare) path to its WORKSPACE-RELATIVE form.
  function _twinRel(absBare) {
    var wroot = "";
    try { wroot = _twinNorm(typeof workspaceRoot === "function" ? workspaceRoot() : ""); } catch (e) {}
    if (!wroot) return absBare;
    var a = absBare.toLowerCase(), w = wroot.toLowerCase();
    if (a === w) return "";
    if (a.indexOf(w + "/") === 0) return absBare.slice(wroot.length + 1);
    return absBare;   // not under the workspace root → best effort
  }

  // METADATA: ask the server for the authoritative twin manifest of a doc (the
  // source OR any of its twins). Returns a Promise<{sourceRel, htmRel, mdRel,
  // filesRel, dirRel} | null> in WORKSPACE-RELATIVE form. The server owns the
  // twin naming (_convert_save_colocated), so the client never hardcodes
  // .htm/.md/_files. Cached briefly per stem to avoid repeat calls.
  var _twinCache = {};   // dirAbs+stem -> {data, ts}
  function _fetchTwins(anyUrl) {
    var u = (typeof sshUrl === "function") ? sshUrl(anyUrl) : anyUrl;
    var key = _twinNorm(u).replace(/\.[a-z0-9]+$/i, "").toLowerCase();
    var hit = _twinCache[key];
    if (hit && (Date.now() - hit.ts) < 10000) return Promise.resolve(hit.data);
    return fetch(api("/v1/ws/twins") + "?url=" + encodeURIComponent(u), { credentials: "same-origin" })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (j) {
        if (!j || !j.ok) { return null; }
        // Build workspace-relative paths from the manifest (names are folder-rel
        // siblings → prefix with the source/twin's own directory).
        var dirBare = _twinNorm(u);
        dirBare = dirBare.indexOf("/") >= 0 ? dirBare.slice(0, dirBare.lastIndexOf("/")) : "";
        var dirRel = _twinRel(dirBare);
        var _mk = function (nm) { return nm ? (dirRel ? dirRel + "/" + nm : nm) : null; };
        var htmTwin = (j.twins || []).filter(function (t) { return t.kind === "html"; })[0];
        var mdTwin = (j.twins || []).filter(function (t) { return t.kind === "md"; })[0];
        var filesTwin = (j.twins || []).filter(function (t) { return t.kind === "files"; })[0];
        var data = {
          stem: j.stem,
          dirRel: dirRel,
          sourceRel: j.source ? _mk(j.source.name) : null,
          htmRel: _mk(htmTwin ? htmTwin.name : j.htm),
          mdRel: mdTwin ? _mk(mdTwin.name) : null,
          filesRel: filesTwin ? _mk(filesTwin.name) : null,
          raw: j,
        };
        _twinCache[key] = { data: data, ts: Date.now() };
        return data;
      })
      .catch(function () { return null; });
  }

  // Find a rendered tree row whose data-path is EITHER the bare workspace-rel
  // path `rel` OR a synthetic-root-prefixed form "__rootN/<rel>" (multi-root
  // trees namespace every row under their root key). Returns the DOM row or null.
  function _findRowByRel(rel) {
    if (rel == null) return null;
    try {
      var rows = document.querySelectorAll('.tree-row');
      for (var i = 0; i < rows.length; i++) {
        var k = rows[i].dataset.path || "";
        if (k === rel) return rows[i];
        if (/^__root\d+\//.test(k) && k.replace(/^__root\d+\//, "") === rel) return rows[i];
      }
    } catch (e) {}
    return null;
  }

  // EVENT-DRIVEN REVEAL. Given a source-or-twin url, fetch the twin metadata,
  // then expand the SOURCE group row + select the .htm — reacting to the tree
  // actually having the row (via the EventBus 'files/changed' signal + a couple
  // of short settle checks), NOT a long poll. One reveal per stem at a time.
  function _revealTwinGroup(anyUrl) {
    var baseBare = _twinNorm(anyUrl);
    var stemKey = baseBare.replace(/\.[a-z0-9]+$/i, "").toLowerCase();
    if (!stemKey) return;
    if (state._revealActiveStem === stemKey) { (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] reveal skipped — already revealing", stemKey); return; }
    state._revealActiveStem = stemKey;
    var _release = function () { if (state._revealActiveStem === stemKey) state._revealActiveStem = null; };

    _fetchTwins(anyUrl).then(function (tw) {
      if (!tw) { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[twin] reveal: no twin metadata for", anyUrl); _release(); return; }
      // The GROUP HEADER is the SOURCE doc (…docx). If there's no distinct source
      // (a saved .html whose only twin is .md), the html itself is the header.
      var headerRel = tw.sourceRel || tw.htmRel;
      var htmRel = tw.htmRel;
      // A file OUTSIDE the open workspace comes back as an absolute url, not a workspace-relative path. There is no
      // row to reveal for it, and expanding "its folder" listed <workspace root>/<that url> (WinError 123, logged by
      // file/vfs on every conversion) - so just stop here.
      if (headerRel && (/^[a-z][a-z0-9+.-]*:\/\//i.test(headerRel) || /^[A-Za-z]:[\\/]/.test(headerRel))) {
        (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] reveal skipped - source is outside the open workspace", headerRel);
        _release(); return;
      }
      (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] reveal (metadata)", { header: headerRel, htm: htmRel });
      if (!headerRel) { _release(); return; }

      var fe = state._wsFe || state._wfFe;
      var attempts = 0;
      // #50: the live EventBus (files/changed) now reliably drives reveal when
      // the folder re-lists, so the setTimeout settle-ticks are only a LIGHT
      // backstop (fewer, longer) for the no-event case — not the primary driver.
      var _MAX_ATTEMPTS = 5;      // was 12 × 400ms; event-driven now
      var _BACKSTOP_MS = 600;
      function _tryReveal() {
        attempts++;
        fe = state._wsFe || state._wfFe;
        if (!fe) { if (attempts < _MAX_ATTEMPTS) setTimeout(_tryReveal, _BACKSTOP_MS); else _release(); return; }
        var row = _findRowByRel(headerRel);
        if (!row) {
          // Row not rendered yet — surface its containing dir ONCE, then wait for
          // the files/changed event (preferred) or a sparse backstop tick.
          if (attempts === 1) {
            var slash = headerRel.lastIndexOf("/");
            var parentRel = slash >= 0 ? headerRel.slice(0, slash) : "";
            if (parentRel && fe.expandTo) {
              var prow = _findRowByRel(parentRel);
              var pkey = prow ? (prow.dataset.path || parentRel) : parentRel;
              (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] expand parent dir →", pkey);
              fe.expandTo(pkey, { includeSelf: true });
            }
          }
          if (attempts < _MAX_ATTEMPTS) setTimeout(_tryReveal, _BACKSTOP_MS); else _release();
          return;
        }
        var rowKey = row.dataset.path || headerRel;
        var pfx = (/^(__root\d+\/)/.exec(rowKey) || [, ""])[1];
        var htmKey = htmRel ? (pfx + htmRel) : null;
        var expanded = row.getAttribute("aria-expanded") === "true";
        if (!expanded && fe.expandTo) {
          (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] EXPAND group →", rowKey);
          fe.expandTo(rowKey, { includeSelf: true });
        }
        // If the group header expanded but rendered NO derived children (a stale
        // node lost its derivedGroup), inject the twins from metadata directly —
        // no refresh, just this node's subtree.
        setTimeout(function () {
          try {
            var derivCount = document.querySelectorAll('.tree-row.tree-derived').length;
            if (derivCount === 0 && fe.setChildren) {
              var kids = _twinChildrenFromMeta(tw, pfx);
              if (kids && kids.length) {
                (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] INJECT twins from metadata →", rowKey, kids.length);
                fe.setChildren(rowKey, kids);
              }
            }
            if (htmKey && fe.setActive) fe.setActive(htmKey);
          } catch (e) {}
          _release();
        }, 220);
      }
      _tryReveal();
      // #41/#50: react to 'files/changed' through the SHARED watch bus instead of
      // opening a SECOND AppUIEventBus (a separate EventSource competes with the
      // app's /subscribe under the browser per-host connection limit). When the
      // twins land after a fresh convert, the folder re-lists and the row
      // appears; re-run the reveal once more (guard-protected, cheap). Registers
      // ONCE per app lifetime.
      try {
        if (!state._twinBusHooked && typeof _wsWatchOnChange === "function") {
          state._twinBusHooked = true;
          state._twinRevealUnsub = _wsWatchOnChange(function () {
            try { if (state._revealActiveStem) _tryReveal(); } catch (e) {}
          });
        } else if (!state._twinBusHooked && window.AppUIEventBus) {
          // Fallback only if the shared hook isn't available yet (early open):
          // subscribe to the SAME per-user channel the shared bus uses (central
          // broker, multi-user isolated) — not the global 'files' channel.
          state._twinBusHooked = true;
          var _ch = (typeof _wsFilesChannel === "function") ? _wsFilesChannel() : "files";
          var _bus = new AppUIEventBus([_ch]);
          _bus.on(_ch, "changed", function () {
            try { if (state._revealActiveStem) _tryReveal(); } catch (e) {}
          });
          state._twinRevealBus = _bus;
        }
      } catch (e) {}
    });
  }

  // EVENT-DRIVEN FOLDER REVEAL (#1/#10). Highlight a FOLDER row for a folder
  // deep-link (?vfs=…/dir/) in whichever tree is live (Browse _wfFe or Workspace
  // _wsFe). Mirrors _revealTwinGroup: react to the tree actually HAVING the row
  // via the shared files/changed EventBus (through _wsWatchOnChange) plus a few
  // short settle backstops — NOT a ~12s 200ms busy-poll that re-scans the whole
  // DOM per tick and races the tree's initial re-render storm. `rel` is the
  // workspace-relative folder path (bare, e.g. "RRP/MR5006-SP1"). One folder
  // reveal at a time; it self-releases once the row is active + stable, or after
  // the backstops lapse.
  function _revealFolderDeepLink(rel) {
    rel = String(rel || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
    if (!rel) return;
    if (state._folderRevealRel === rel) return;   // already revealing this folder
    state._folderRevealRel = rel;
    var _release = function () { if (state._folderRevealRel === rel) { state._folderRevealRel = null; state._folderRevealPump = null; } };
    // Suppress the derived .htm auto-select for the whole reveal (belt-and-suspenders
    // with 00_head.js/50_sources.js) so a re-expanded group can't steal focus.
    try { state._suppressDerivedAutoSelect = Date.now() + 15000; } catch (e) {}

    function _fe() { return state._wfFe || state._wsFe; }
    function _activeIsFolder() {
      // The folder row is highlighted when the active .tree-row's key maps to rel.
      try {
        var a = document.querySelector('.tree-row.active');
        if (!a) return false;
        var k = (a.dataset.path || "").replace(/^__root\d+\//, "");
        return k === rel;
      } catch (e) { return false; }
    }

    // Verify-and-reassert on an EXPONENTIAL BACKOFF (200→400→…→~3.2s, capped at
    // ~16s total) instead of a 200ms busy-poll: cheap (≈8 checks, not 60), yet
    // patient enough to outlast the tree's initial re-render storm. We only stop
    // once the folder row is active AND stays active across two consecutive
    // checks (so a set that gets wiped right after is re-asserted). Each check
    // re-reads the LIVE tree (the explorer is recreated on re-render).
    var _delay = 200, _stable = 0, _elapsed = 0, _CEIL = 16000;
    var _kickedExpand = false;
    function _step() {
      if (state._folderRevealRel !== rel) return;   // superseded/released
      var fe = _fe();
      var row = _findRowByRel(rel);
      if (!fe || !row) {
        // Row not rendered yet — expand toward it ONCE, then keep waiting (the
        // files/changed bus will re-pump when the folder lists; backoff is the
        // backstop for the no-event case).
        if (!_kickedExpand && fe) {
          _kickedExpand = true;
          var slash = rel.lastIndexOf("/");
          var parentRel = slash >= 0 ? rel.slice(0, slash) : "";
          try {
            if (fe.goToPath) fe.goToPath((fe === state._wfFe ? "wsfolder/" : "workspace/") + rel);
            else if (fe.expandTo) fe.expandTo(parentRel || rel, { includeSelf: true });
          } catch (e) {}
        }
      } else if (_activeIsFolder()) {
        _stable++;
        if (_stable >= 2) { _release(); return; }   // active + stable → done
      } else {
        _stable = 0;
        var rowKey = row.dataset.path || rel;
        try { if (fe.setActive) fe.setActive(rowKey); } catch (e) {}
      }
      _elapsed += _delay;
      if (_elapsed >= _CEIL) { _release(); return; }
      _delay = Math.min(_delay * 2, 3200);
      setTimeout(_step, _delay);
    }
    // Expose a PUMP so the shared files/changed bus (registered once, below) can
    // nudge the active reveal the moment the folder re-lists — resets the stable
    // counter + fires a check immediately, independent of the backoff timer.
    state._folderRevealPump = function () {
      if (state._folderRevealRel !== rel) return;
      _stable = 0; _step();
    };
    _step();

    // React to 'files/changed' through the SHARED watch bus (no second
    // EventSource): when the folder re-lists and the row renders, re-pump the
    // active reveal. Registered ONCE per app lifetime.
    try {
      if (!state._folderRevealBusHooked && typeof _wsWatchOnChange === "function") {
        state._folderRevealBusHooked = true;
        _wsWatchOnChange(function () {
          try { if (state._folderRevealRel && state._folderRevealPump) state._folderRevealPump(); } catch (e) {}
        });
      }
    } catch (e) {}
  }
  try { state._revealFolderDeepLink = _revealFolderDeepLink; } catch (e) {}

  // Build derived-group child nodes from the twin METADATA (not hardcoded exts).
  // `pfx` is the owning root's "__rootN/" tree-key prefix ("" for single-root).
  function _twinChildrenFromMeta(tw, pfx) {
    pfx = pfx || "";
    var out = [];
    var htmKey = null;
    var _base = function (rel) { return String(rel || "").split("/").pop(); };
    if (tw.htmRel) {
      htmKey = pfx + tw.htmRel;
      out.push({ name: _base(tw.htmRel), path: htmKey, icon: "📄", hasChildren: false,
                 className: "tree-derived", italic: true,
                 data: { file: { name: _base(tw.htmRel), path: htmKey }, derivedTwin: true } });
    }
    if (tw.mdRel) {
      var mk = pfx + tw.mdRel;
      out.push({ name: _base(tw.mdRel), path: mk, icon: "📄", hasChildren: false,
                 className: "tree-derived", italic: true,
                 data: { file: { name: _base(tw.mdRel), path: mk }, derivedTwin: true } });
    }
    if (tw.filesRel) {
      var fk = pfx + tw.filesRel;
      out.push({ name: _base(tw.filesRel), path: fk, icon: "📁", hasChildren: true,
                 className: "tree-derived", italic: true, data: { derivedTwin: true } });
    }
    if (tw.sourceRel) {
      var sk = pfx + tw.sourceRel;
      out.push({ name: _base(tw.sourceRel) + "  (original)", path: sk + "#__orig",
                 icon: "📄", hasChildren: false, data: { derivedOriginalOf: sk } });
    }
    return out;
  }

  // Open a convertible SOURCE's rendered .htm twin instead of the binary. Uses
  // twin METADATA for the .htm path (server-owned naming). Opens the .htm stream
  // immediately (instant feel — it converts on the fly if not yet persisted),
  // fires convert-save to persist, and reveals the group. Returns true if it
  // took over this open.
  function _redirectToHtmTwin(name, path, options) {
    if (options && options.noTwinRedirect) return false;
    try {
      var p = String(path || "");
      if (!p || p.indexOf("!") >= 0) return false;
      var base = p.split("#")[0].split("?")[0];
      var ext = (base.lastIndexOf(".") >= 0 ? base.slice(base.lastIndexOf(".") + 1) : "").toLowerCase();
      if (!_HTM_REDIRECT_EXT[ext]) return false;
      if (state._htmRedirectFor === p) { (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] redirect: already handling", p); return false; }
      state._htmRedirectFor = p;
      var url = (typeof sshUrl === "function") ? sshUrl(path) : path;
      (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] redirect source→htm (metadata)", base);
      // Derive the .htm sibling url for an IMMEDIATE open (don't wait for the
      // metadata round-trip — the stream endpoint converts on the fly if the
      // twin isn't persisted yet). The server-owned name is "<stem>.htm".
      var dir = base.slice(0, base.lastIndexOf("/") + 1);
      var stem = base.slice(base.lastIndexOf("/") + 1, base.lastIndexOf("."));
      var htmPath = dir + stem + ".htm";
      var htmName = stem + ".htm";
      status("rendering " + (name || stem) + " → " + htmName + " …");
      try { previewFile(htmName, htmPath); } catch (e) { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[twin] openHtm failed", e); }
      // Persist twins (idempotent server-side; skips if they already exist). NO
      // tree refresh — the EventBus 'files/changed' surfaces new rows and the
      // reveal reacts to them. Honor the preview rendering options (show hidden
      // text/slides, template) so the persisted twin matches the live preview.
      var _csb = _convSaveOptsBody(); _csb.url = url;
      fetch(api("/v1/ws/convert-save"), { method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(_csb) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) { (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] convert-save", j && j.ok ? (j.wrote && j.wrote.length ? "wrote" : "skipped") : "err"); })
        .catch(function () {});
      // Reveal the group from metadata (reacts to the row appearing + the bus).
      try { _revealTwinGroup(base); } catch (e) { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[twin] reveal failed", e); }
      return true;
    } catch (e) { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[twin] redirect threw", e); return false; }
  }


  // Install a ONE-TIME delegated image-error retry on a preview box. An
  // externalized twin image (v1/vfs/raw / v1/ws/asset / <stem>_files/…) is
  // written to disk BEFORE its frame is streamed, so it's normally present — but
  // on a fresh on-the-fly conversion a lazy <img> can be requested a beat before
  // its write lands, yielding a transient 404 + broken image. Retry such images
  // a few times with backoff (cache-busting the URL) so they self-heal without
  // any refresh. Only retries OUR asset URLs; leaves other images alone.
