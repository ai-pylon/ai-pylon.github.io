  // WORKSPACE TAB = a REAL writable folder tree rooted at the self-host workspace
  // dir (status.self_fs.workspace_dir, e.g. C:/Users/<user>/remote-ws/workspace).
  // Create folders/files/upload here (real dirs on disk — the self-FS backend
  // allows writes under the workspace). GitLab links (from the workspace vfs.db)
  // are overlaid as 📁🔗 virtual folders nested under their dest folder: a file
  // click fetches+caches it. This is distinct from Browse (host roots) + the old
  // favorites list.
  var _wfHost = null, _wfFe = null, _wfFeEl = null, _wfLinks = [];
  // #12-split prerequisite: _wfShape + _wfCwd promoted to state.* (shared ref) so
  // a lazy sources-dialog module can read/write the live workspace shape + cwd.
  if (typeof state !== "undefined" && state._wfShape === undefined) state._wfShape = null;
  if (typeof state !== "undefined" && state._wfCwd === undefined) state._wfCwd = "";
  var _wfMounts = [];   // file/vfs.mounts rows → endpoint-tab mount roots
  var _wfProviders = [];   // file/vfs.providers rows → app:// provider roots
  var _wfTransports = [];   // file/vfs.transports catalog → grouped Transports family
  var _wfAliases = [];   // file/vfs.alias_list rows → the Alias group
  var _wfSurfaces = null;   // #9/#26: declared workspace_surfaces catalog (by_kind)
  var _lastBrowseRoots = null;   // #10: last-built Browse roots (for hover-prefetch root resolver)
  var _wfLinksByDest = {};   // dest(folder rel) -> [link] — O(1) overlay lookup
  function _indexLinksByDest(links) {
    var m = {};
    (links || []).forEach(function (lk) {
      var d = lk.dest || "";
      (m[d] || (m[d] = [])).push(lk);
    });
    return m;
  }
  // TODO #1 — GROUP a root-level GITLAB repo UNDER ITS SERVER node (Browse tab's
  // renderWorkspace already does this; the Workspace tab (_wfFe) used to overlay
  // pinned repos FLAT at the workspace root — a bare '🦊 ai-pylon' loose node).
  // A gitlab link with an EMPTY dest (pinned at the workspace root, not mounted
  // into a real workspace folder) is nested under a synthetic 'GitLab · <host>'
  // group node (tree path '__glsrv/<host>') so repos read organised BY SERVER.
  // A link with a NON-empty dest (explicitly mounted into a folder) stays flat
  // in that folder — only root-level pins are grouped.
  var _GLSRV_PFX = "__glsrv/";
  // #15: short-TTL cache for the GROUPED GitLab server-node tree fetches
  // (__glsrv/<host>/<repo>[/sub]). The composite branch calls /v1/ws/gitlab/tree
  // on EVERY expand; a collapse→reopen re-fetched the SAME (url,path,ref) through
  // the auth proxy. Cache per (repoUrl, inRepoPath, ref) for a short TTL so a
  // re-expand is instant (mirrors gitlabLinkBackend's own 30s _recent on the
  // Workspace tab's per-repo backend). A stale repo tree self-heals within the TTL.
  var _glTreeCache = {};           // "url\x00path\x00ref" -> { t, entries }
  var _GL_TREE_TTL = 30000;        // ms
  var _GL_TREE_CAP = 200;          // #18: LRU bound so a long browse can't leak
  function _glTreeKey(url, path, ref) { return String(url) + "\x00" + String(path || "") + "\x00" + String(ref || ""); }
  // #11: ONE child-node builder for the VIRTUAL-FETCH paths (endpoint nodes +
  // __glsrv group nodes) so icons/badges/data stay consistent with each other
  // (the "gitlab files had no icons" bug came from each path mapping entries by
  // hand + diverging). Takes a backend entry `e` + the owning `backendRef` and
  // returns a tree child node. A FILE gets a data.file (with gitlab fetch coords
  // when it's a gitlab/gerrit blob) so the explorer fires onSelect correctly.
  function _buildEpChildNode(e, backendRef) {
    var _isDir = (e.type === "dir") || !!e.hasChildren;
    var _d = e.data || {};
    if (backendRef) _d.backendRef = backendRef;
    if (_isDir && _d.virtual == null) _d.virtual = true;
    var _icon = e.icon || (_isDir ? "📁" : (typeof _fileIconSafe === "function" ? _fileIconSafe(e.name) : "📄"));
    var _ch = { name: e.name, path: e.path, type: e.type,
                hasChildren: !!e.hasChildren || e.type === "dir",
                icon: _icon, iconBadge: e.iconBadge,
                link: !!(e.link || _d.link),
                writable: false,
                gitlabLink: _d.gitlabLink || null,
                virtual: _isDir ? true : undefined,
                data: _d };
    if (!_isDir) {
      if (_d.gitlabFile && _d.gitlabLink) {
        _d.file = { name: e.name, path: e.path, gitlabFetch: true,
                    gitlabUrl: _d.gitlabLink.url, gitlabRef: _d.gitlabLink.ref || "",
                    gitlabKind: _d.gitlabLink.kind || "gitlab", gitlabRepoPath: _d.gitlabRepoPath };
      } else if (!_d.file) {
        _d.file = { name: e.name, path: e.path };
      }
    }
    return _ch;
  }
  // #18: store a (url,path,ref) tree result, bounding the cache to _GL_TREE_CAP
  // entries (evicting the oldest by timestamp). _capMap (00_head.js) understands
  // the {t,entries} record shape, so it's the shared bounded-put.
  function _glTreePut(key, entries) {
    try {
      if (typeof _capMap === "function") _capMap(_glTreeCache, key, { t: Date.now(), entries: entries }, _GL_TREE_CAP);
      else _glTreeCache[key] = { t: Date.now(), entries: entries };
    } catch (e) { _glTreeCache[key] = { t: Date.now(), entries: entries }; }
  }
  function _glHostOf(url) {
    try {
      var m = /^https?:\/\/([^/]+)/i.exec(String(url || ""));
      return m ? m[1].toLowerCase() : "";
    } catch (e) { return ""; }
  }
  // Bucket the ROOT-dest gitlab links by host → { host: [lk, …] }. Only gitlab
  // links with a resolvable host and an empty dest participate; everything else
  // (gerrit, ssh, folder-dest gitlab, hostless) is left to the flat overlay.
  function _wfGlGroupsAtRoot(links) {
    var groups = {};
    (links || []).forEach(function (lk) {
      if (!lk || lk.kind !== "gitlab") return;
      if ((lk.dest || "") !== "") return;        // mounted into a folder → stays flat
      var h = _glHostOf(lk.url);
      if (!h) return;
      (groups[h] || (groups[h] = [])).push(lk);
    });
    return groups;
  }
