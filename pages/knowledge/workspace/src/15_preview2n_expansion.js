  // Browse tree onExpandChildren policy with explicit host services.
  function _createBrowseExpansion({ state, wsbe, _buildEpChildNode, _buildDerivedChildrenFromSiblings, _augmentZipChildren, _GLSRV_PFX, _wsWatchAdd, _applyIndexBadges, _groupDerivedChildren, jpost, _fileIconSafe, getExplorer }) {
    return function (node, children, entries) {
          // NON-LOCAL ENDPOINT nodes (ssh / gitlab / gerrit / instance) are
          // backed by their OWN backend (node.data.backendRef). For a VIRTUAL
          // node (gitlab repo / repo subfolder), the explorer calls this hook
          // with EMPTY children — so we must FETCH via that backend's list() and
          // return the entries as tree children (preserving data.gitlab*/link so
          // onSelect's file-fetch + the per-node backend routing keep working).
          // A NON-virtual endpoint node was already listed natively by the
          // explorer → pass its children straight through.
          try {
            var _br = node && node.data && node.data.backendRef;
            var _bid = (_br && _br.__id) || "";
            var _epk = node && node.data && node.data.endpoint;
            var _isEp = (_bid && (_bid.indexOf("vfs:ep:") === 0 || _bid.indexOf("vfs:codesrv:") === 0))
                        || (_epk && _epk !== "local");
            if (_isEp) {
              var _isVirt = !!(node.data && node.data.virtual);
              if (!_isVirt || !_br || !_br.list) return children;   // already listed natively
              // Fetch this virtual endpoint node's children via its backend. The
              // backend expects the node's REAL path (strip the __rootN/ prefix).
              var _np = String((node && node.path) || "").replace(/^__root\d+\//, "");
              return Promise.resolve(_br.list(_np)).then(function (v) {
                // #11: shared child-node builder (icons/badges/data consistent).
                return ((v && v.entries) || []).map(function (e) { return _buildEpChildNode(e, _br); });
              }).catch(function () { return []; });
            }
          } catch (e) {}
          // A derived-file GROUP node (an original with converted twins): its
          // children are the pre-built derivative list [.htm (default), .md,
          // _files/, (original)]. Return them directly (no backend round-trip).
          // Auto-SELECT the .htm child once the rows render so the rendered view
          // is the highlighted default.
          // #29: a group from a COMPACT listing loads its members on the first expand
          if (node && node.data && typeof node.data.derivedGroupLoad === "function" && !Array.isArray(node.data.derivedGroup)) {
            return node.data.derivedGroupLoad();
          }
          if (node && node.data && Array.isArray(node.data.derivedGroup)) {
            try {
              var _hp = node.data.derivedHtmlPath;
              try {
                var _np = String((node && node.path) || "");
                var _pm = /^(__root\d+\/)/.exec(_np);
                if (_pm && _hp && _hp.indexOf("__root") !== 0) _hp = _pm[1] + _hp;
              } catch (e) {}
              if (_hp && getExplorer()) {
                // #folder-deeplink-highlight: skip the .htm auto-select while a
                // FOLDER deep-link reveal is in progress (set in 00_head.js), so
                // a re-expanded group can't steal the highlight from the deep-
                // linked folder. Only auto-select on an explicit user expand.
                var _supp = false;
                try { _supp = (state._suppressDerivedAutoSelect || 0) > Date.now(); } catch (e) {}
                if (!_supp) setTimeout(function () {
                  try { if (getExplorer().setActive) getExplorer().setActive(_hp); } catch (e) {}
                }, 0);
              }
            } catch (e) {}
            return node.data.derivedGroup;
          }
          // ON-DEMAND GROUP: a convertible SOURCE node (…docx/pptx/…) that is
          // expandable but has NO precomputed derivedGroup (e.g. the tree
          // re-listed and replaced the grouped node copy with a fresh ungrouped
          // one, leaving it expandable-from-persisted-state but empty → the
          // "group expands but shows no twins" bug). Build the group NOW from the
          // node's SIBLING rows: find <stem>.htm/.html/.md + <stem>_files in the
          // same folder and return them as the group's children.
          try {
            var _snp = String((node && node.path) || "");
            var _sm = /\.(pptx?|pptm|docx?|docm|xls[xmb]?|xlt[xm]|pdf|pps|ppsx|msg|rtf)$/i.exec(_snp);
            if (_sm) {
              var _built = _buildDerivedChildrenFromSiblings(_snp);
              if (_built && _built.length) {
                (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] ON-DEMAND derivedGroup built for", _snp, "→", _built.length, "children");
                node.data = node.data || {};
                node.data.derivedGroup = _built.ordered;
                node.data.derivedHtmlPath = _built.htmKey || null;
                if (_built.htmKey && getExplorer()) {
                  // #folder-deeplink-highlight: same suppression as the primary
                  // derivedGroup handler — don't let an on-demand-rebuilt group
                  // steal the highlight during a folder deep-link reveal.
                  var _odsupp = false;
                  try { _odsupp = (state._suppressDerivedAutoSelect || 0) > Date.now(); } catch (e) {}
                  if (!_odsupp) setTimeout(function () { try { if (getExplorer().setActive) getExplorer().setActive(_built.htmKey); } catch (e) {} }, 0);
                }
                return _built.ordered;
              }
            }
          } catch (e) {}
          // Expand a virtual zip node (or mark .zip children expandable) so an
          // archive's members are browsable + openable here too.
          if (node && node.data && node.data.zip) {
            return _augmentZipChildren(node, children, function (ch) { return wsbe.absPath(ch); });
          }
          var lk = node && node.data && node.data.gitlabLink;
          // TODO #1: GitLab SERVER-GROUP ('__glsrv/<host>') + nodes UNDER it
          // (composite '__glsrv/<host>/…' paths) are VIRTUAL and NOT backed by the
          // self-FS. Detect them by PATH PREFIX — the shared explorer's child
          // builder only carries `gitlabLink`+`virtual` through node.data and
          // DROPS custom flags (glServerGroup/glServerChild), but it DOES preserve
          // node.path. For a virtual node the explorer calls onExpandChildren with
          // EMPTY children, so we must fetch them ourselves by delegating to the
          // backend's composite-path list() (which resolves the host group / repo
          // tree), then map the entries into tree children.
          var _gnp = String((node && node.path) || "").replace(/^__root\d+\//, "");
          if (_gnp === _GLSRV_PFX.replace(/\/$/, "") || _gnp.indexOf(_GLSRV_PFX) === 0) {
            return Promise.resolve(wsbe.list(_gnp)).then(function (v) {
              // #11: use the shared builder (consistent icons/badges/data.file).
              return ((v && v.entries) || []).map(function (e) { return _buildEpChildNode(e, wsbe); });
            }).catch(function () { return []; });
          }
          if (!lk) {
            // Watch this just-expanded workspace folder (+ the root) so changes in
            // it reflect live. node.path is the tree key (strip the synthetic
            // __rootN/ prefix → the workspace-relative dir path, "" for the root).
            try {
              var _wrel = String((node && node.path) || "").replace(/^__root\d+\/?/, "").replace(/^\/+/, "");
              _wsWatchAdd(_wrel);
            } catch (e) {}
            children = _augmentZipChildren(node, children, function (ch) { return wsbe.absPath(ch); });
            return _groupWithIndexBadges(wsbe, node, children, entries,
              _groupDerivedChildren, _applyIndexBadges, getExplorer);
          }
          // Repo-relative path = node.path minus any __rootN/ tree prefix minus
          // the link's own DB path prefix. (For the link folder itself → "".)
          var np = String(node.path || "").replace(/^__root\d+\//, "");
          var linkPath = (lk.path || lk.name || "");
          var inRepo = (np.indexOf(linkPath) === 0) ? np.slice(linkPath.length).replace(/^\/+/, "") : "";
          // Fetch the repo level DIRECTLY via the route (gitlabLinkBackend lives
          // in buildWorkspaceTree's scope — not here — which caused a
          // ReferenceError that silently rejected the expand). Route by kind.
          var _tep = (lk.kind === "gerrit") ? "/v1/ws/gerrit/tree" : "/v1/ws/gitlab/tree";
          return jpost(_tep, { url: lk.url, path: inRepo, ref: lk.ref || "" }).then(function (r) {
            var entries = (r && r.j && r.j.entries) || [];
            return entries.map(function (e) {
              var repoPath = (inRepo ? inRepo + "/" : "") + e.name;
              var _isDir = (e.kind === "dir"), _isSub = (e.kind === "submodule");
              return { name: e.name, path: (node.path || "") + "/" + e.name,
                       hasChildren: _isDir,
                       icon: _isDir ? "📁" : (_isSub ? "📦" : _fileIconSafe(e.name)),
                       data: { gitlabLink: lk, virtual: _isDir, submodule: _isSub,
                               gitlabFile: (!_isDir && !_isSub),
                               gitlabRepoPath: repoPath } };
            });
          }).catch(function () { return children; });
        };
  }
