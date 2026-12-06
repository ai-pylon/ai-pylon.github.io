  // FE mirror of the backend vfs_url resolver — the SINGLE place the frontend
  // reasons about VFS url schemes.
  // Clean single-form VFS url resolver — mirrors backend vfs_url. The ONLY form
  // FE mirror of the backend vfs_url resolver. Endpoint-qualified scheme:
  //   vfs://{endpoint}/{path}
  // endpoint carries its own transport: ssh://{host} | http(s)://{host}[/base].
  // A self-scope is vfs://{self_endpoint}/{scope}/rel. No legacy forms.
  // ===========================================================================
  // VFS URL GRAMMAR (canonical — read before touching _vfsurl / deep-links)
  // ---------------------------------------------------------------------------
  // A vfs url names WHERE a file lives, location-transparently. Forms:
  //   vfs://C:/Users/x.xlsm        SELF-LOCAL — this instance's own FS. BARE
  //                                 path after vfs:// (no scheme, no host). This
  //                                 is the ONLY self-local form we EMIT.
  //   vfs://ssh://host/abs/path    REMOTE over SSH (the inner transport matters).
  //   vfs://scope/rel              a named SCOPE (common|guest), served under self.
  //   http(s)://host:port          a CROSS-INSTANCE endpoint (another remote-ws
  //                                 pod reached via vfs_http) — only meaningful
  //                                 when it is NOT self.
  // reach(endpoint): fs (local) | ssh (remote) | http (cross-instance).
  //
  // ACCEPTED-BUT-NOT-EMITTED (legacy, still parse so old links/bookmarks work):
  //   vfs://file:///C:/…           old "honest file" form — normalized to bare.
  //   vfs://http://{self}:port/…   old self-as-endpoint form — folded to bare.
  //   vfs:///C:/…                  empty-authority — NOT emitted (we use bare).
  //
  // DEEP LINK (?vfs=): the outer vfs:// is STRIPPED on write (redundant under the
  // ?vfs= key) and re-added on read → ?vfs=C:/… , ?vfs=ssh://host/… . Do NOT emit
  // a scheme-stripped http://host:port (it's ambiguous vs a path → the old
  // doubling bug); self-local is bare, so stripping is safe.
  //
  // RULE: never (re)introduce file:// as an EMITTED form, and never strip vfs://
  // off an http://host endpoint. toVfs folds self → bare; sshUrl emits bare for a
  // local-FS self; INNER/isSelfHost keep `file` only to PARSE legacy links.
  // ===========================================================================
  var _vfsurl = (function () {
    var SCOPES = { common: 1, guest: 1 };
    var INNER = ["ssh", "https", "http", "file", "alias", "app"];   // 'file' = self-local scheme (vfs://file:///C:/…); 'alias'/'app' are virtual VFS namespaces (vfs://alias://<name>, vfs://app://<provider>/…) — listed so they parse as opaque endpoints + round-trip through the deep-link, NOT get mis-parsed as a self path (the reported ?vfs=s:/ bug: a bare 'alias://devhost' was drive-repaired to 's:/').
    function _selfEp() { return String((typeof state !== "undefined" && state.selfEndpoint) || "").replace(/\/+$/, ""); }
    // Split "{endpoint}/{path}" (post vfs://) → {endpoint, path}. endpoint keeps
    // its inner scheme; for http(s) the self base is folded in when it matches.
    function _split(rest) {
      rest = String(rest || "");
      var inner = null, i;
      for (i = 0; i < INNER.length; i++) { if (rest.toLowerCase().indexOf(INNER[i] + "://") === 0) { inner = INNER[i]; break; } }
      if (!inner) return { endpoint: _selfEp(), path: "/" + rest.replace(/^\/+/, "") };
      var after = rest.slice(inner.length + 3);
      var s = after.indexOf("/");
      var host = s < 0 ? after : after.slice(0, s);
      var tail = s < 0 ? "" : after.slice(s);
      var ep = inner + "://" + host;
      if (inner === "http" || inner === "https") {
        var se = _selfEp().toLowerCase();
        if (se.indexOf(inner + "://" + host.toLowerCase()) === 0) {
          var seRest = se.slice((inner + "://" + host).length);
          if (seRest && (tail.toLowerCase() === seRest || tail.toLowerCase().indexOf(seRest + "/") === 0)) {
            ep = inner + "://" + host + seRest; tail = tail.slice(seRest.length);
          }
        }
      }
      return { endpoint: ep, path: tail ? "/" + tail.replace(/^\/+/, "") : "" };
    }
    function parse(url) {
      var u = String(url || "").trim();
      if (u.toLowerCase().indexOf("vfs://") === 0) {
        var r = _split(u.slice(6));
        if (isSelfHost(r.endpoint)) {
          var segs = r.path.replace(/^\/+/, "").split("/");
          if (segs.length && SCOPES[(segs[0] || "").toLowerCase()]) {
            return { host: segs[0].toLowerCase(), path: segs.slice(1).join("/") };
          }
        }
        return { host: r.endpoint, path: r.path || "/" };
      }
      return { host: "", path: u };   // bare / unknown
    }
    function isScope(host) { return !!SCOPES[String(host || "").toLowerCase()]; }
    function isSelfScope(url) { return isScope(parse(url).host); }
    function _epHost(ep) {
      ep = String(ep || "");
      for (var i = 0; i < INNER.length; i++) { if (ep.toLowerCase().indexOf(INNER[i] + "://") === 0) return ep.slice(INNER[i].length + 3).split("/")[0]; }
      return ep.split("/")[0];
    }
    // SELF (local) when the endpoint IS this instance's self endpoint (host +
    // scheme + base match), a scratch scope, loopback, or blank. Everything else
    // (ssh://remote, another pod) is REMOTE — the Local-vs-Remote tab classifier.
    function isSelfHost(ep) {
      var e = String(ep || "").toLowerCase().replace(/\/+$/, "");
      if (!e || isScope(e)) return true;
      if (e === "file:" || e === "file://" || e.indexOf("file://") === 0) return true;  // self-local disk
      var se = _selfEp().toLowerCase();
      if (e === se) return true;
      var h = _epHost(e), seh = _epHost(se);
      if (h && seh && h === seh) return true;
      if ((h === "localhost" || h === "127.0.0.1" || h.split(":")[0] === "127.0.0.1") &&
          (seh.split(":")[0] === "127.0.0.1" || seh.split(":")[0] === "localhost")) return true;
      return false;
    }
    function isLocal(url) { return isSelfHost(parse(url).host); }
    function toVfs(url) {
      var p = parse(url);
      if (!p.host) return url;        // bare path — caller's host logic
      // A self-scope serializes UNDER the self endpoint, naming the instance.
      if (SCOPES[p.host]) {
        var se = _selfEp() || "http://localhost";
        return "vfs://" + se + "/" + p.host + "/" + p.path.replace(/^\/+/, "");
      }
      // WINDOWS-DRIVE / UNC path → ALWAYS the bare local form vfs://C:/… , no
      // matter what endpoint it parsed under or whether the self endpoint carries
      // a base path (/apps/knowledge/workspace) or a non-default port (:8900 vs
      // the self_endpoint() :8766 default). A drive/UNC path is LOCAL by
      // definition; without this short-circuit a folder deep-link under a
      // base-bearing/port-mismatched self endpoint failed isSelfHost(), serialized
      // as a non-self (or ssh) endpoint, and the server routed it to
      // remote_session → "no remote host configured". Guard it BEFORE the
      // _bareSelf gate so the base-path case can't defeat it.
      var _dp = String(p.path || "").replace(/^\/+/, "");
      if (/^[A-Za-z]:[\\/]/.test(_dp) || /^\/\//.test(String(p.path || ""))) {
        return "vfs://" + _dp;
      }
      // SELF-LOCAL host → the BARE form vfs://{path} (no file://, no this
      // instance's own http://host:port). Only for a genuine local-FS self (bare
      // scheme://host[:port] with NO base path, or a legacy file:// host — still
      // ACCEPTED so old links work, just not EMITTED). A POD self (…/ns/app base)
      // is NOT folded — its scope must stay. This is the conversion point hit by
      // already-qualified vfs:// urls (preview/digest/folder deep-links). The
      // leading slash is stripped so the result is vfs://C:/… (not vfs:///C:/…).
      var _ph = String(p.host).toLowerCase();
      var _isFileHost = (_ph === "file:" || _ph === "file://" || _ph.indexOf("file://") === 0);
      var _bareSelf = isSelfHost(p.host) && /^(https?):\/\/[^/]+$/i.test(_ph);
      if (_isFileHost || _bareSelf) {
        return "vfs://" + String(p.path || "").replace(/^\/+/, "");
      }
      return "vfs://" + p.host + (p.path.charAt(0) === "/" ? p.path : "/" + p.path);
    }
    return { parse: parse, isScope: isScope, isSelfScope: isSelfScope,
             isSelfHost: isSelfHost, isLocal: isLocal, toVfs: toVfs, selfEp: _selfEp };
  })();

  // --- Deep-link param: ?vfs={host}/{path} ---------------------------------
  // The deep link carries the canonical vfs url WITHOUT the "vfs://" scheme
  // prefix — e.g. ?vfs=e-5cg22842ts/guest/_t.pptx — so the address bar is clean
  // (no %3A%2F%2F noise). INTERNALLY everything still uses the full
  // vfs://{host}/{path} form; these helpers are the ONE boundary that strips the
  // scheme on write and re-adds it on read. ONE chokepoint — all open/restore
  // sites go through them (no scattered ?f= reads/writes).
  var _VFS_PARAM = "vfs";
  var _LEGACY_DEEPLINK_PARAMS = ["f", "wpath", "lpath"];   // scrubbed on every write
  // Per-FILE view-state params: valid only for the file/folder currently in
  // ?vfs=. When the deep-link TARGET changes, these are stale and must be cleared
  // (else e.g. previewer=text / slide=155 from the previous file leak onto the
  // next one). NOT scrubbed when the target is unchanged (paging a deck writes
  // ?slide= right after _writeDeepLink for the SAME file — that must survive).
  var _PERFILE_VIEW_PARAMS = ["previewer", "slide", "template_file", "template", "layout", "show_hidden", "_cb"];
  function _stripVfs(u) { return String(u || "").replace(/^vfs:\/\//i, ""); }
  function _addVfs(v) {
    v = String(v || "").trim();
    if (!v) return "";
    // A VIS uri (vis://<provider>/<path>) is NOT a VFS url — it addresses the
    // VIS layer, not a file. Leave it untouched so the deep-link opener can route
    // it to the VIS previewer (wrapping it as vfs://vis://… turned the opener
    // into a doomed VFS folder list → "Could not read folder").
    if (/^vis:\/\//i.test(v)) return v;
    // REPAIR a legacy GLUED deep-link: a Windows drive path is always local, so
    // a value like "{host}C:/…" (host joined DIRECTLY to a drive letter, no
    // separator) is the old sshUrl glue bug → strip the host so it becomes the
    // bare "C:/…". GUARDED: only when the value is NOT a transport URL
    // (ssh://… / http://… — those legitimately contain "://") and it does start
    // with hostname-chars immediately followed by a drive letter.
    var _vb = v.replace(/^vfs:\/\//i, "");
    if (!/^[a-z]+:\/\//i.test(_vb)) {
      var _g = /^[A-Za-z0-9][A-Za-z0-9.\-]*([A-Za-z]:[\\/])/.exec(_vb);
      if (_g && _g.index === 0 && !/^[A-Za-z]:[\\/]/.test(_vb)) {
        // there's a host glued before the drive — drop it
        _vb = _vb.slice(_vb.search(/[A-Za-z]:[\\/]/));
        v = (/^vfs:\/\//i.test(v) ? "vfs://" : "") + _vb;
      }
    }
    return /^vfs:\/\//i.test(v) ? v : ("vfs://" + v.replace(/^\/+/, ""));
  }
  // Read the deep-link target as a canonical vfs:// url (or "" if none). ONLY the
  // ?vfs= param is honored — a stale legacy ?f= is ignored (and scrubbed on the
  // next write / the load-time scrub below).
  function _readDeepLink() {
    try {
      var qs = new URLSearchParams(window.location.search);
      var raw = qs.get(_VFS_PARAM);
      // #10: DEEP-LINK ALIGNMENT. The file/vfs PAGE addresses the same locations
      // with ?path= (e.g. /apps/file/vfs/?path=vfs://mnt://…/x). Accept it as an
      // alias here so a link copied from the vfs page opens the same place in the
      // workspace shell — ?vfs= still wins when both are present. _addVfs
      // normalizes either form to a canonical vfs:// url.
      if (!raw) raw = qs.get("path");
      return raw ? _addVfs(raw) : "";
    } catch (e) { return ""; }
  }

  // Deep-link LINE ANCHOR (#19): an optional &line=N on the deep link tells the
  // text previewer which 1-based line to scroll to + highlight (a RAG/code hit
  // knows file:line_start). Returns a positive int or 0 (none). ONE boundary —
  // the previewer reads state._deepLinkLine, set from here on open.
  function _readDeepLinkLine() {
    try {
      var qs = new URLSearchParams(window.location.search);
      var n = parseInt(qs.get("line") || qs.get("ln") || "0", 10);
      return (isFinite(n) && n > 0) ? n : 0;
    } catch (e) { return 0; }
  }

  // #60: register a SAME-PAGE opener for the shared AppUIWorkspaceNav, so a
  // cross-app 'Open in workspace' / a RAG hit resolved to a vfs value opens
  // IN-PLACE via the live deep-link path (no full reload) when we're already on
  // the workspace page. The shared helper calls this; it takes a
  // scheme-stripped vfs value + optional line. Best-effort; returns true if it
  // handled the open.
  (function _registerWorkspaceNavLocalOpen() {
    try {
      if (typeof window === "undefined") return;
      window.AppUIWorkspaceNav = window.AppUIWorkspaceNav || {};
      window.AppUIWorkspaceNav._localOpen = function (strippedVfs, line) {
        try {
          var full = _addVfs(strippedVfs);
          var ln = parseInt(line || 0, 10);
          if (isFinite(ln) && ln > 0) { try { state._deepLinkLine = ln; } catch (e) {} }
          // prefer the in-tree reveal for a self-FS path; else the deep-link open.
          if (typeof _openDeepLink === "function") { _openDeepLink(full); return true; }
        } catch (e) { /* fall through → shared helper navigates */ }
        return false;
      };
    } catch (e) { /* best-effort */ }
  })();

  // EARLY PREVIEW PREFETCH: the deep-link open normally fires only inside the
  // appui shell's onReady → initIdentity → _restoreVisitedOrIntro chain, which
  // can land seconds after load. The server-side CONVERSION is the expensive
  // part and depends only on the backend, so kick a fire-and-forget
  // /v1/vfs/preview for an absolute vfs:// deep-link the instant this runs,
  // warming the server preview cache; the UI open then hits the cache.
  (function _prefetchDeepLinkPreview() {
    try {
      var _dl = _readDeepLink();
      if (!_dl) return;
      // #folder-deeplink-highlight: a FOLDER deep-link (trailing slash) must
      // highlight the FOLDER. The tree, as it builds, re-expands previously-
      // expanded convertible-source groups inside that folder and their
      // onExpandChildren auto-setActive()s the group's .htm twin — stealing the
      // highlight. Set the suppression flag HERE (the earliest load hook, BEFORE
      // the tree builds) so no derived auto-select fires during the folder
      // reveal; the folder's own goToPath is then the only thing that selects.
      if (/\/$/.test(_dl.replace(/^vfs:\/\/[^/]+/, "")) && _dl.indexOf("!") < 0) {
        try { state._suppressDerivedAutoSelect = Date.now() + 13000; } catch (e) {}
        return;
      }
      if (_dl.indexOf("!") >= 0) return;
      if (!/\.(pptx?|pptm|docx?|docm|xls[xmb]?|xlt[xm]|pdf|msg|rtf|eml)$/i.test(_dl)) return;
      setTimeout(function () {
        try {
          var _u = (typeof api === "function") ? api("/v1/vfs/preview") : "/v1/vfs/preview";
          fetch(_u, { method: "POST", credentials: "same-origin",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ url: _dl }) }).catch(function () {});
          // CONVERT-ON-VISIT: a deep-link (?vfs=) open doesn't always flow
          // through previewFile (where _maybeConvertSaveOnPreview lives), so
          // trigger the co-located convert-save HERE too — best-effort, the
          // backend is idempotent so a double-fire is harmless. This is why a
          // visited .msg/.docx now persists its html/md twins automatically.
          try {
            var _cs = (typeof api === "function") ? api("/v1/ws/convert-save") : "/v1/ws/convert-save";
            fetch(_cs, { method: "POST", credentials: "same-origin",
                         headers: { "Content-Type": "application/json" },
                         body: JSON.stringify({ url: _dl }) })
              .then(function (r) { return r.json().catch(function () { return {}; }); })
              .then(function (j) {
                if (j && j.ok && Array.isArray(j.wrote) && j.wrote.length) {
                  try { if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh(); } catch (e) {}
                  // FIRST-CONVERT IMAGE RACE: the preview .htm likely rendered +
                  // fired its image GETs BEFORE this convert-save finished writing
                  // the <stem>_files/ images, so they 404'd → broken. Now that the
                  // writes have landed (and the backend busted the negative cache),
                  // re-fire the broken preview images so they load without a manual
                  // reload. Best-effort.
                  try { if (typeof state._reloadPreviewImages === "function") state._reloadPreviewImages(); } catch (e) {}
                }
              })
              .catch(function () {});
          } catch (e) {}
        } catch (e) {}
      }, 0);
    } catch (e) { /* best-effort warm; never blocks boot */ }
  })();
  // Write the deep-link param from a canonical vfs:// url. The FULL protocol is
  // PRESERVED (vfs://{transport}://host/path) — never stripped — so the address
  // bar always shows what the URL actually is (a VFS url + its inner transport),
  // and the stored value round-trips UNAMBIGUOUSLY (a scheme-stripped
  // http://host:port/path can't be told apart from a path that merely contains a
  // url, which doubled the endpoint on re-parse). Pass "" / null to clear it.
  // Also removes any stale legacy deep-link params. replaceState (no history spam).
  function _writeDeepLink(vfsUrl) {
    try {
      var u = new URL(window.location.href);
      var v = _addVfs(vfsUrl);                   // full canonical form (for the compare)
      // If the TARGET changed, drop the previous file's per-file view params so
      // they can't leak onto the new file/folder (the reported bug: a folder
      // opened with a stale previewer=text&slide=155 from a prior deck).
      var _prev = "";
      try { _prev = _addVfs(u.searchParams.get(_VFS_PARAM) || ""); } catch (e) { _prev = ""; }
      if (_prev !== v) {
        _PERFILE_VIEW_PARAMS.forEach(function (k) { u.searchParams.delete(k); });
      }
      u.searchParams.delete(_VFS_PARAM);
      _LEGACY_DEEPLINK_PARAMS.forEach(function (k) { u.searchParams.delete(k); });
      // STRIP the outer vfs:// from the WRITTEN value — it's redundant under the
      // ?vfs= key and now UNAMBIGUOUS (self-local is bare C:/… , remote keeps its
      // ssh:// transport), so ?vfs=C:/… and ?vfs=ssh://host/… instead of
      // ?vfs=vfs://… . _readDeepLink/_addVfs re-add vfs:// on read (and still
      // accept a legacy ?vfs=vfs://… link). Slashes/colons kept unencoded.
      var _wire = _stripVfs(v);
      var others = u.searchParams.toString();   // the OTHER params (encoded ok)
      var enc = _wire ? encodeURIComponent(_wire).replace(/%2F/gi, "/").replace(/%3A/gi, ":") : "";
      var search = others + (others && enc ? "&" : "") + (enc ? (_VFS_PARAM + "=" + enc) : "");
      history.replaceState(history.state, "", u.pathname + (search ? "?" + search : "") + u.hash);
    } catch (e) { /* best-effort */ }
  }
  // Archive-member addressing: a file INSIDE an archive is {archive}!{member}
  // in URLs/deep-links (the internal file-explorer tree uses a DOM-safe sentinel
  // U+F8FF — treeKey + sep + memberPath; a legacy NUL is also tolerated).
  // _parseArchiveMember accepts the sep form OR the "!" form and returns
  // { archive: <clean vfs:// url>, member: <path inside archive> } or null.
  var _ZIP_SEP_RE = /[\uF8FF\u0000]/;
  // Archive-ness is derived from the PREVIEWER REGISTRY (the expandable:true
  // previewers — zip-family), the SAME oracle the tree augmentor uses, so the
  // tree, the member-URL parser, and the preview plugins all agree on ONE list
  // (no duplicated extension regex). _isExpandableArchive is defined in the
  // previewer registry partial; it reads the registry at CALL time (runtime), so
  // it's available by the time these parsers run.
  function _isArchiveMemberUrl(s) {
    s = String(s || "");
    if (_ZIP_SEP_RE.test(s)) return true;
    // "!" form: the segment BEFORE a "!" must be a registry-expandable archive.
    var i = s.lastIndexOf("!");
    if (i <= 0) return false;
    var arch = s.slice(0, i);
    try { return typeof _isExpandableArchive === "function" && _isExpandableArchive(arch.split("/").pop()); }
    catch (e) { return false; }
  }
  function _parseArchiveMember(s) {
    s = String(s || "");
    var sm = s.match(_ZIP_SEP_RE);
    var archRaw, member;
    if (sm) {
      var i = sm.index;
      archRaw = s.slice(0, i); member = s.slice(i + 1);
    } else {
      // "!" form — split at the LAST "!" whose left side is a registry-expandable
      // archive (scan "!" positions right-to-left so a member path containing "!"
      // doesn't fool us). Registry-driven (no hardcoded ext list).
      archRaw = null; member = null;
      var from = s.length;
      while (true) {
        var p = s.lastIndexOf("!", from - 1);
        if (p <= 0) break;
        var cand = s.slice(0, p);
        var ok = false;
        try { ok = (typeof _isExpandableArchive === "function") && _isExpandableArchive(cand.split("/").pop()); } catch (e) { ok = false; }
        if (ok) { archRaw = cand; member = s.slice(p + 1); break; }
        from = p;
      }
      if (archRaw == null) return null;
    }
    member = String(member || "").replace(/^\/+/, "");
    // folder (trailing "/") or error/empty sentinel → not a member file.
    if (!member || member === "err" || member === "empty" || /\/$/.test(member)) return null;
    // Normalize the archive side to a clean vfs:// url (strips __rootN via sshUrl).
    var archive;
    try {
      var a = String(archRaw).replace(/\/__root\d+(?=\/|$)/g, "").replace(/^__root\d+\//, "");
      archive = sshUrl(a);
    } catch (e) { archive = archRaw; }
    return { archive: archive, member: member };
  }
  // Load-time scrub: drop any stale legacy deep-link params from the bar ONCE, so
  // an old bookmark (?f=…/?wpath=…) doesn't linger next to the clean ?vfs=.
  (function _scrubLegacyDeepLink() {
    try {
      var u = new URL(window.location.href);
      var had = _LEGACY_DEEPLINK_PARAMS.some(function (k) { return u.searchParams.has(k); });
      if (!had) return;
      _LEGACY_DEEPLINK_PARAMS.forEach(function (k) { u.searchParams.delete(k); });
      var s = u.searchParams.toString().replace(/%2F/gi, "/");
      history.replaceState(history.state, "", u.pathname + (s ? "?" + s : "") + u.hash);
    } catch (e) { /* best-effort */ }
  })();

