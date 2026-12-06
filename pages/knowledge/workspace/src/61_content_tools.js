  function _setRouteForActive(path) {
    try { _setRouteForRestored(path); } catch (e) {}
  }

  var { refreshSource, _injectRefBadge } = _createReferenceBadges({ state, _vfsurl, status, jpost, previewFile, jget, esc });

  var _openCompare = _createContentComparison({ state, _contentBody, _contentTabs, esc, fetch, BASE, sshUrl });
  try { state._openCompare = _openCompare; } catch (e) {}

  // SNIFF upgrade: once a text file's source is loaded, let a plugin's declarative
  // sniff(text,name) pick the previewer by CONTENT (e.g. an FPT item saved under a
  // non-FPT filename). Only upgrades the plain filename default — never overrides
  // an explicit user/URL choice (that policy lives in _previewerForContent). If
  // the content choice differs, sync the dropdown value so the UI reflects it.
  // Returns the (possibly upgraded) previewer id to render with.
  function _sniffUpgrade(name, text, current, prevSel) {
    try {
      if (typeof _previewerForContent !== "function") return current;
      var picked = _previewerForContent(name, text);
      if (picked && picked !== current) {
        if (prevSel) {
          var has = false;
          for (var i = 0; i < prevSel.options.length; i++) { if (prevSel.options[i].value === picked) { has = true; break; } }
          if (has) prevSel.value = picked;
        }
        return picked;
      }
    } catch (e) { /* best-effort — keep the name-based choice */ }
    return current;
  }

  // #7 CONTENT-MISMATCH RE-OFFER: when the content sniff suggests a DIFFERENT
  // previewer than the one currently shown (e.g. an explicit choice / the plain
  // filename default is active but the bytes look like FPT/CSV/…), surface a
  // ONE-LINE dismissible banner above the preview offering the switch — instead
  // of silently overriding. Clicking it sets the dropdown + re-renders. No-op
  // when there's no disagreement or no applicable alternative.
  function _sniffReoffer(box, name, text, current, prevSel) {
    try {
      if (!box || typeof _previewerForContent !== "function") return;
      var picked = _previewerForContent(name, text);
      if (!picked || picked === current) return;
      // Only offer if the suggestion is actually selectable for this file.
      if (prevSel) {
        var ok = false;
        for (var i = 0; i < prevSel.options.length; i++) { if (prevSel.options[i].value === picked) { ok = true; break; } }
        if (!ok) return;
      }
      var label = (typeof _PREVIEWER_LABELS !== "undefined" && _PREVIEWER_LABELS[picked]) || picked;
      var bar = document.createElement("div");
      bar.className = "ws-sniff-reoffer";
      bar.style.cssText = "display:flex;gap:8px;align-items:center;padding:4px 10px;font-size:11px;" +
        "background:var(--bg-elevated,#2b2d31);border-bottom:1px solid var(--border,#3f4147);color:var(--text-muted,#949ba4)";
      bar.innerHTML = 'This looks like <b style="color:var(--text-primary,#e3e5e8)">' + esc(label) + '</b>. ' +
        '<a href="#" class="ws-reoffer-yes" style="color:var(--accent,#5865f2)">Switch?</a>' +
        '<span style="flex:1"></span>' +
        '<a href="#" class="ws-reoffer-no" title="dismiss" style="color:var(--text-muted,#949ba4)">✕</a>';
      box.insertBefore(bar, box.firstChild);
      var yes = bar.querySelector(".ws-reoffer-yes"), no = bar.querySelector(".ws-reoffer-no");
      if (yes) yes.onclick = function (e) { e.preventDefault(); try { if (prevSel) { prevSel.value = picked; } bar.remove(); renderWith(picked); } catch (x) {} };
      if (no) no.onclick = function (e) { e.preventDefault(); bar.remove(); };
    } catch (e) { /* best-effort */ }
  }

  // Best-effort: SYNC the file-tree SELECTION to the file just opened, so the
  // content area and the tree never disagree (the reported bug: opening a file
  // inside a zip from the table updated the content but left the tree selection
  // stale). Tries each known explorer's expandTo(relPath) — expandTo expands the
  // ancestors AND marks the node active. For an ARCHIVE MEMBER ({archive}!…),
  // we reveal the ARCHIVE node (the member is a virtual child; the archive is
  // the meaningful, real tree node). Silent + non-blocking: an explorer that
  // doesn't hold the path simply no-ops. `url` is a vfs:// (or archive!member) url.
  function _syncTreeSelection(url) {
    try {
      var u = String(url || "");
      if (!u) return;
      // WORKSPACE-ROOT REVEAL (registry-aware): expand the owning ws-<id> root to
      // this file. Runs BEFORE the twin-reveal guard below, because the twin
      // reveal (which sets _revealActiveStem) uses expandTo(bareRel) that can't
      // address a registry root — so without this the workspace stayed collapsed
      // for a deep-linked file. Self-FS urls only (an endpoint url has no ws root).
      try {
        var _selfFsUrl = /^vfs:\/\/[A-Za-z]:\//i.test(u) || !/^(?:vfs:\/\/)?(?:ssh|gitlab|gerrit|https?):\/\//i.test(u);
        if (_selfFsUrl && typeof _revealOpenFileInWorkspace === "function") {
          _revealOpenFileInWorkspace(u);
        }
      } catch (e) {}
      // Don't sync/expand while a twin-group REVEAL is in progress — the reveal
      // owns the tree expand+select for this group; a parallel expandTo here (on
      // the bare, unprefixed path) fought it and toggled the group.
      if (state._revealActiveStem) { return; }
      // #43: when the open ORIGINATED from a tree click, that tree already shows
      // + selected the node — re-running expandTo across all explorers is pure
      // redundant work (it re-lists the containing folder). Skip the sync for a
      // short window after a tree onSelect set the flag, then clear it.
      try {
        if (state._openFromTree && (Date.now() - state._openFromTree) < 1500) {
          state._openFromTree = 0; return;
        }
      } catch (e) {}
      // Archive member → reveal the archive itself.
      var bang = u.indexOf("!");
      if (bang >= 0) u = u.slice(0, bang);
      // Tree node paths are the abs path WITHOUT the scheme+host and leading '/'.
      // DRIVE-AWARE: a self-FS url is vfs://C:/Users/… where "C:" is the url HOST,
      // so a naive host-strip DROPS the drive (→ "Users/…") and then the path no
      // longer prefix-matches a workspace root that KEEPS "C:/…" — the reveal
      // missed and the workspace stayed collapsed. Keep the drive for a
      // drive-letter host; strip only a real remote host.
      var rel;
      var _dm = /^(?:vfs:\/\/)?([A-Za-z]:)\/(.*)$/.exec(u);
      if (_dm) {
        rel = (_dm[1] + "/" + _dm[2]).replace(/^\/+/, "").replace(/\/+$/, "");
      } else {
        rel = u.replace(/^(?:vfs|ssh):\/\/[^/]+/i, "").replace(/^\/+/, "").replace(/\/+$/, "");
      }
      if (!rel) return;
      // SKIP a repeat sync of the SAME target: clicking an already-open file
      // (or a rapid double/triple click) must NOT re-run expandTo, which re-lists
      // the containing folder each time — the visible "tree refresh on repeated
      // clicks". Only expand when the revealed target actually changes.
      if (state._lastSyncRel === rel) return;
      state._lastSyncRel = rel;
      // #20: an ENDPOINT url (ssh/gitlab/gerrit/http) must reveal ONLY along the
      // OWNING Browse root — a bare expandTo(rel) on the multi-root tree makes
      // EVERY root try to resolve `rel`, and the LOCAL root turns an ssh/gitlab
      // path into vfs://C:/<rel> → /v1/vfs/list-tree 404 flood + the compounded
      // vfs://C:/vfs://C: preview. Resolve the owning root's routePrefix and
      // goToPath JUST that root. A SELF-FS drive url stays an expandTo (it
      // resolves to the local root fine).
      var _uu = String(url || "");
      var _isEndpointUrl = /^(?:vfs:\/\/)?(?:ssh|gitlab|gerrit|https?):\/\//i.test(_uu)
                            && !/^vfs:\/\/[A-Za-z]:\//i.test(_uu);
      if (_isEndpointUrl) {
        // Browse tree only (the Workspace tab holds local workspaces, never an
        // endpoint). Scope the reveal to the owning root via goToPath; if no
        // root owns it (host not in the tree), skip the reveal entirely — the
        // file still opens in the content pane.
        try {
          var _route = (typeof state._wfRouteForUrl === "function") ? state._wfRouteForUrl(_uu) : null;
          if (_route && state._wfFe && state._wfFe.goToPath) {
            var _rp = String(_route.prefix || "").replace(/\/$/, "");
            state._wfFe.goToPath(_rp + "/" + String(_route.rel || ""), { quiet: true });
          }
        } catch (e) {}
        return;
      }
      // SELF-FS url → the local root + the Workspace tab can both hold it.
      // For the WORKSPACE tab, the tree may render workspaces as MULTIPLE registry
      // roots (routePrefix "ws-<id>", children keyed RELATIVE to that root). A bare
      // expandTo(fullAbsPath) then matches NO node (the root's children are
      // workspace-relative, not full-path) → the owning root never expands (the
      // reported "workspace not expanded" for a deep-linked file). Resolve the
      // OWNING workspace root, compute the path relative to it, and goToPath that
      // root's prefix. Fall back to the bare expandTo for the legacy single-root.
      var _wsRevealed = false;
      try {
        var _reg = state._wsRegistry || [];
        if (state._wsFe && state._wsFe.goToPath && _reg.length) {
          var _norm = function (p) { return String(p || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase(); };
          var _relN = _norm(rel);
          var _best = null, _bestLen = -1;
          _reg.forEach(function (w) {
            if (w.parent) return;            // top-level roots only (nested handled on expand)
            var _wn = _norm(w.path);
            if (!_wn) return;
            if (_relN === _wn || _relN.indexOf(_wn + "/") === 0) {
              if (_wn.length > _bestLen) { _best = w; _bestLen = _wn.length; }
            }
          });
          if (_best) {
            // Path relative to the owning root (strip the root's abs path prefix).
            var _rootAbs = _norm(_best.path);
            var _sub = _relN === _rootAbs ? "" : rel.replace(/\\/g, "/").replace(/^\/+/, "").slice(_best.path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").length + 1);
            try { state._wsFe.goToPath("ws-" + _best.id + "/" + _sub, { quiet: true }); _wsRevealed = true; } catch (e) {}
          }
        }
      } catch (e) {}
      var trees = [];
      try { if (state._fe && state._fe.expandTo) trees.push(state._fe); } catch (e) {}
      try { if (state._wfFe && state._wfFe.expandTo) trees.push(state._wfFe); } catch (e) {}   // Browse (local root)
      if (!_wsRevealed) { try { if (state._wsFe && state._wsFe.expandTo) trees.push(state._wsFe); } catch (e) {} }   // Workspace tab (legacy single-root)
      trees.forEach(function (t) { try { t.expandTo(rel, { quiet: true }); } catch (e) {} });
    } catch (e) { /* best-effort */ }
  }

  // Convertible source exts worth persisting co-located twins for (mirrors the
  // backend _COLOCATE_SRC_EXT). Web html/htm included (→ a .md twin).
