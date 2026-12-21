  // ===== VIS ENDPOINTS (VIS_TODO #42) — browsable hierarchical-information roots
  // A VIS provider (knowledge/vis.providers) is a browsable TREE of INFORMATION
  // (the tool catalog, the corporate MOM, 3GPP messages, a registered PylonDB, …)
  // — not a filesystem. We surface each VIS provider in the Endpoint tree as a
  // read-only root whose nodes carry DESCRIPTIONS (the routing text a parent
  // gives about its children) and whose "file" leaves PREVIEW as the node's
  // content (vis.get_content). Addressing is VIS-native: vis://<provider>/<path>
  // (the '/'-separated node path, VIS_TODO #37 — '/' is the ONLY separator).
  //
  // The backend implements the SAME contract the explorer uses for every other
  // endpoint ({ __id, caps, roots(), list(path), read(path), absPath(path) }),
  // so it drops into _createBrowseRootBuilder's root list with no explorer
  // changes. list()/read() call the VIS ops at the HOST ROOT via _visPost (NOT
  // jpost, which would mis-prefix with the workspace mount BASE and 405).
  //
  // The leaf "Link into workspace…" action (context menu) resolves the node via
  // vis.resolve and writes a vis:// link entry into the current workspace's
  // .index.pylon.json (so an answer can cite vis://… and the citation opens the
  // node here). That write goes through the existing /v1/ws/link route.

  var _wfVisProviders = null;   // cached [{name,label,icon,description,root,has_search,...}]

  // Fetch (once per build) the live VIS providers. Fault-tolerant: a failure
  // just yields no VIS roots (the rest of the Endpoint tree is unaffected).
  // VIS ops live at the HOST ROOT (/v1/apps/knowledge/vis/*), NOT under the
  // workspace mount — so they must be called host-root-relative, NOT via jpost()
  // (which api()-prefixes with BASE=/apps/knowledge/workspace → the workspace's
  // own ASGI mount, which has no such route → 405 Method Not Allowed, the bug
  // that left the Endpoint tree with ZERO VIS providers). Mirror the other
  // cross-app calls in this page (auth_ssh/llm_server) that fetch the bare
  // /v1/apps/<app>/<op> path. Returns {ok,status,j} like jpost.
  function _visPost(op, body) {
    return fetch("/v1/apps/knowledge/vis/" + op, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}),
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; },
                           function () { return { ok: false, status: r.status, j: {} }; });
    }).catch(function () { return { ok: false, status: 0, j: {} }; });
  }

  // #16 perf: the providers list is STABLE across a session (changes only when an
  // app reloads / vis_register runs). Cache it in sessionStorage so a re-render /
  // Endpoint-tree rebuild reuses it with ZERO round-trip (mirrors the _browseLinks
  // cache), refreshing in the BACKGROUND so a stale app-reload still corrects
  // within one tick. Keyed by a short session TTL (no server version header yet,
  // so we don't over-trust it — a 10-min TTL + background refresh is the safe
  // middle). Returns the cached list synchronously when warm, else null.
  var _VIS_PROV_SS_KEY = "remote_ws.visProviders.v1";
  var _VIS_PROV_TTL = 600000;   // 10 min
  function _visProvidersCached() {
    try {
      var raw = sessionStorage.getItem(_VIS_PROV_SS_KEY);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !Array.isArray(o.providers)) return null;
      if ((Date.now() - (o.t || 0)) > _VIS_PROV_TTL) return null;
      return o.providers;
    } catch (e) { return null; }
  }
  function _visProvidersStore(list) {
    try { sessionStorage.setItem(_VIS_PROV_SS_KEY, JSON.stringify({ t: Date.now(), providers: list || [] })); } catch (e) {}
  }

  // PROVIDERS_NEXT2 #21: ONE deep-link load rebuilt the explorer a few times and asked knowledge/vis providers 5 times -
  // the plain list and the {probe} refresh are each shared while in flight, and the probe runs at most every 30 s
  var _visProvInflight = null, _visProbeInflight = null, _visProbeAt = 0, _visProvAt = 0;
  function _visProbeRefresh() {
    if (_visProbeInflight) return _visProbeInflight;
    if (Date.now() - _visProbeAt < 30000) return Promise.resolve(_wfVisProviders);
    _visProbeAt = Date.now();
    _visProbeInflight = _visPost("providers", { probe: true }).then(function (r) {
      var live = (r && r.j && r.j.ok && Array.isArray(r.j.providers)) ? r.j.providers : null;
      if (live) {
        _wfVisProviders = live; _visProvidersStore(live);
        try { state._wfVisProviders = live; } catch (e) {}
      }
      return _wfVisProviders;
    }).catch(function () { return _wfVisProviders; })
      .then(function (v) { _visProbeInflight = null; return v; });
    return _visProbeInflight;
  }

  function _visProvidersFetch() {
    // Warm seed from sessionStorage so the first render paints instantly; still
    // fire the live fetch to refresh (and correct a stale cache in the bg).
    // #19/#16/#13: request probe=true so each provider carries its root
    // child_count (a corpus-size BADGE) + health (available + a fix hint when it
    // errors — auth expired / cap offline), computed server-side concurrently.
    var cached = _visProvidersCached();
    if (cached) {
      _wfVisProviders = cached;
      try { state._wfVisProviders = _wfVisProviders; } catch (e) {}
      _visProbeRefresh();               // background refresh (don't block the caller on it)
      return Promise.resolve(_wfVisProviders);
    }
    // PROVIDERS_TODO #32: with no cached list, ask WITHOUT probe first (the manifest list, instant) so the VIS group and
    // a deep-link reveal do not wait for ~31 provider root probes; the probed list (badges + health) follows in the
    // background and is what the next load paints from
    if (_visProvInflight) return _visProvInflight;
    if (_visProvAt && Date.now() - _visProvAt < 30000 && _wfVisProviders && _wfVisProviders.length) {
      return Promise.resolve(_wfVisProviders);     // a re-build right after the first one (the probe still running)
    }
    var _early = null;
    try { _early = window.__wsEarlyTake && window.__wsEarlyTake("vis.providers"); } catch (e) {}   // NEXT2 #32
    _visProvInflight = (_early || _visPost("providers", {}))
      .then(function (r) {
        _wfVisProviders = (r && r.j && r.j.ok && Array.isArray(r.j.providers)) ? r.j.providers : [];
        try { state._wfVisProviders = _wfVisProviders; } catch (e) {}
        _visProbeRefresh();
        return _wfVisProviders;
      })
      .catch(function () { _wfVisProviders = []; return _wfVisProviders; })
      .then(function (v) { _visProvInflight = null; _visProvAt = Date.now(); return v; });
    return _visProvInflight;
  }

  // Build the vis:// uri for a provider + node path. path '' is the provider root.
  // The canonical form is vis://<provider>://<path> (framework/layer_uri.py; the root is vis://<provider>://); the old
  // vis://<provider>/<path> still resolves - _visSplit reads both, _visCanon maps either to the canonical one so tree
  // keys built here match the uris the server returns.
  var _VIS_CANON_RE = /^vis:\/\/([^\/:]+):\/\/(.*)$/i, _VIS_OLD_RE = /^vis:\/\/([^\/:]+)\/?(.*)$/i;
  function _visSplit(uri) {
    var PU = window.AppUIProviderUri;           // the shared grammar (AppUI foundation); the regexes below when absent
    if (PU) {
      var a = PU.split(uri);
      return a && a.layer === "vis" && a.endpoint ? { provider: a.endpoint, path: a.path } : null;
    }
    var s = String(uri || ""), m = _VIS_CANON_RE.exec(s) || _VIS_OLD_RE.exec(s);
    return m ? { provider: m[1], path: String(m[2] || "").replace(/^\/+|\/+$/g, "") } : null;
  }
  function _visUri(provider, path) {
    var p = String(path || "").replace(/^\/+|\/+$/g, "");
    return "vis://" + provider + "://" + p;
  }
  function _visCanon(uri) {
    var a = _visSplit(uri);
    return a ? _visUri(a.provider, a.path) : String(uri || "");
  }

  // Extract the PROVIDER NAME from a vis:// uri (either spelling). Returns "" for a non-vis string. Used by the
  // group backend's expand/paging + the preview child-list to re-mint child
  // uris. (Was referenced but UNDEFINED → a ReferenceError thrown inside the
  // group backend's _pageEntries, swallowed by the expand hook's try/catch, so
  // expanding a VIS provider node silently did NOTHING — VIS_WORKSPACE #1.)
  function providerOf(uri) {
    var a = _visSplit(uri);
    return a ? a.provider : "";
  }

  // Short-TTL cache for VIS expand() results so a collapse→reopen is instant
  // (the explorer re-lists on every expand). Keyed by the node uri. Bounded with
  // ACCESS-TIME LRU: a cache HIT bumps the entry's timestamp so _capMap (which
  // evicts the smallest .t) keeps HOT nodes and drops cold ones — not an
  // arbitrary/insertion-order drop (#13). The 30s TTL bounds staleness after a
  // provider recompile; _visCacheBust() clears it immediately on a known change.
  var _visExpandCache = {};
  var _VIS_TTL = 30000;
  var _VIS_CAP = 200;
  function _visCacheGet(uri) {
    var c = _visExpandCache[uri];
    if (c && (Date.now() - c.t) < _VIS_TTL) {
      c.t = Date.now();   // access-time LRU: bump so a hot entry survives eviction
      return c.entries;
    }
    if (c) { try { delete _visExpandCache[uri]; } catch (e) {} }   // expired → drop
    return null;
  }
  // Clear the expand cache (e.g. after a provider reload / vis_register). Exposed
  // on state so a reload hook can bust precisely instead of waiting out the TTL.
  function _visCacheBust() { _visExpandCache = {}; }
  try { state._visCacheBust = _visCacheBust; } catch (e) {}
  function _visCachePut(uri, entries) {
    try {
      if (typeof _capMap === "function") _capMap(_visExpandCache, uri, { t: Date.now(), entries: entries }, _VIS_CAP);
      else _visExpandCache[uri] = { t: Date.now(), entries: entries };
    } catch (e) { _visExpandCache[uri] = { t: Date.now(), entries: entries }; }
  }

  // VIS_WORKSPACE #17: warm the WHOLE ancestor path to a deep node in ONE server
  // round-trip via vis.path (ancestors + each level's listing), seeding the
  // expand cache for every level in the node-entry shape the group backend reads
  // (_visEntryOf). So a subsequent reveal/navigate to a deep node expands each
  // level from cache instead of N sequential expand() calls. Best-effort; errors
  // swallowed. Exposed on state so the reveal/deep-link path can call it.
  function _visWarmPath(visUri) {
    var uri = _visCanon(visUri);
    if (uri.indexOf("vis://") !== 0) return Promise.resolve(false);
    return _visPost("path", { uri: uri }).then(function (r) {
      var j = (r && r.j) || {};
      if (!j.ok || !Array.isArray(j.levels)) return false;
      j.levels.forEach(function (lvl) {
        try {
          var lu = String(lvl.uri || "");
          if (lu.indexOf("vis://") !== 0) return;
          var prov = providerOf(lu);
          var ents = (lvl.children || []).map(function (c) { return _visEntryOf(prov, c); });
          // a wide level reports `more` — append the same paging sentinel the
          // backend uses so the cached level still offers "load more".
          if (typeof lvl.more === "number" && lvl.more > 0) {
            var step = ents.length || 100;
            ents.push({ name: "load " + Math.min(lvl.more, step) + " more (" + lvl.more + " remaining)",
              type: "dir", hasChildren: true, icon: "⋯", path: lu + "\u0000MORE:1",
              data: { vis: true, visProvider: prov, visMore: true, virtual: true } });
          }
          _visCachePut(lu, ents);
        } catch (e) {}
      });
      return true;
    }).catch(function () { return false; });
  }
  try { state._visWarmPath = _visWarmPath; } catch (e) {}

  // Map a vis child node → an explorer entry. A node WITH children is a "dir"
  // (expandable); a leaf is a "file" that previews as its content. The node's
  // DESCRIPTION becomes the row hint/title tooltip (VIS_TODO V4 — a parent
  // describes its children) and its child_count/badge a small badge.
  // Icons: prefer the node's own icon (if the provider declares one), then a
  // KIND-based icon (mirroring AppUIVisExplorer.KIND_ICON so the two browsers
  // agree), then a simple generic folder/file — never a rare emoji that renders
  // as a garbled blob on some font stacks (the old 🗂 U+1F5C2).
  var _VIS_KIND_ICON = {
    group: "📁", app: "🧩", tool: "🔧", node_type: "📦", moc: "📦",
    attribute: "🏷", doc: "📄", section: "§", file: "📄", folder: "📁",
    protocol: "📋", nrm: "📋", message: "✉", ie: "📎", market: "🏪",
    kind: "📂", record: "📎", counter: "📊", param: "🏷"
  };
  function _visKindIcon(kind, hasc) {
    if (kind && _VIS_KIND_ICON[kind]) return _VIS_KIND_ICON[kind];
    return hasc ? "📁" : "📄";
  }
  function _visEntryOf(provider, node) {
    var hasc = !!(node.has_children || (node.child_count && node.child_count > 0));
    var _desc = String(node.description || "").replace(/\s+/g, " ").trim();
    var _icon = node.icon || _visKindIcon(node.kind, hasc);
    // iconBadge is a tiny corner STAMP on the icon — reserve it for a genuinely
    // SHORT provider glyph (≤2 chars). We DELIBERATELY do NOT stamp the
    // child_count here: a 2-digit count (14, 29…) overflows the small stamp and
    // renders as a garbled overlay on the icon (the reported "fish shows weird
    // badge"). The child count instead goes into the row HINT text. A longer
    // provider `badge` (version strings) likewise goes to the hint.
    var _rawBadge = String(node.badge || "").trim();
    var _shortBadge = (_rawBadge && _rawBadge.length <= 2) ? _rawBadge : "";
    // build the hint: fold a long badge + a child count in (as text, not a stamp)
    var _hintBits = [];
    if (_rawBadge && _rawBadge.length > 2) _hintBits.push(_rawBadge);
    if (hasc && node.child_count) _hintBits.push(node.child_count + " item" + (node.child_count > 1 ? "s" : ""));
    if (_desc) _hintBits.push(_desc);
    var _hint = _hintBits.join(" — ");
    return {
      name: String(node.title || node.path || "(node)"),
      path: _visUri(provider, node.path),
      type: hasc ? "dir" : "file",
      hasChildren: hasc,
      icon: _icon,
      iconBadge: _shortBadge || undefined,
      data: {
        vis: true, visProvider: provider, visPath: node.path || "",
        visUri: _visUri(provider, node.path), visKind: node.kind || "",
        hint: _hint, title: _hint || node.title,
        virtual: hasc ? true : undefined,
        // a leaf previews as its content; the file descriptor carries the uri
        file: hasc ? undefined : { name: node.title || node.path, path: _visUri(provider, node.path), visUri: _visUri(provider, node.path) }
      }
    };
  }

  // One VIS provider as an explorer endpoint backend (read-only).
  //   provider — {name,label,icon,description,root}
  function _visBackend(provider) {
    var pname = provider.name;
    // A VIS level can be WIDE (a MOM MOC with 97 attributes, an OBS kind with
    // 771 records). expand() pages it (page 0 first, `total`/`more` reported).
    // Mirror the VFS backend's huge-dir pattern: when a page is truncated,
    // append a synthetic "… N more" DIR node whose path is a sentinel
    // '<uri>\u0000MORE:<nextPage>'; expanding it re-lists via expand(page:N) and
    // returns that page (+ a fresh "more" if still truncated). So a user can
    // page through the whole level in the Endpoint tree instead of silently
    // seeing only the first page.
    var _MORE = "\u0000MORE:";
    function _pageEntries(uri, page) {
      return _visPost("expand", { uri: uri, depth: 1, page: page })
        .then(function (r) {
          var j = (r && r.j) || {};
          if (!j.ok) return { entries: [] };
          var entries = (j.children || []).map(function (c) { return _visEntryOf(pname, c); });
          var more = (typeof j.more === "number") ? j.more : 0;
          if (more > 0) {
            // how many THIS page carried (so the label can say "load N more")
            var step = entries.length || 100;
            entries.push({
              name: "load " + Math.min(more, step) + " more (" + more + " remaining)",
              type: "dir", hasChildren: true, icon: "⋯",
              path: uri + _MORE + (page + 1),
              data: { vis: true, visProvider: pname, visMore: true, virtual: true },
            });
          }
          return { entries: entries };
        })
        .catch(function () { return { entries: [] }; });
    }
    function _listUri(uri) {
      // a "more" sentinel → fetch that page directly (not page 0), uncached so
      // each page is fresh; else page 0 of the real uri, short-TTL cached.
      var sep = uri.indexOf(_MORE);
      if (sep >= 0) {
        var realUri = uri.slice(0, sep);
        var page = parseInt(uri.slice(sep + _MORE.length), 10) || 0;
        return _pageEntries(realUri, page);
      }
      var cached = _visCacheGet(uri);
      if (cached) return Promise.resolve({ entries: cached });
      return _pageEntries(uri, 0).then(function (res) {
        _visCachePut(uri, res.entries);
        return res;
      });
    }
    return {
      __id: "vis:" + pname,
      noPersistCache: true,
      caps: { rename: false, mkdir: false, upload: false, delete: false, write: false },
      // single root = the provider root
      roots: function () { return Promise.resolve([{ name: provider.label || pname, path: "" }]); },
      // list the children of a node. The explorer hands a BARE rel which, for a
      // VIS root, is the vis:// uri we minted on each entry (entry.path). The
      // root itself lists with path '' → the provider root uri. A '\u0000MORE:'
      // sentinel path is a paged-tail node (handled in _listUri).
      list: function (path) {
        var raw = String(path || "");
        if (raw.indexOf(_MORE) >= 0) return _listUri(raw);   // sentinel carries the full uri
        var uri = (raw.indexOf("vis://") === 0) ? raw : _visUri(pname, raw);
        return _listUri(uri);
      },
      // read a leaf = its content, trimmed by VIS to a budget. Returns text.
      read: function (path) {
        var uri = (String(path || "").indexOf("vis://") === 0) ? path : _visUri(pname, path);
        return _visPost("open", { uri: uri, render: true })
          .then(function (r) {
            var j = (r && r.j) || {};
            if (!j.ok) return { content: "(could not open " + uri + ")", encoding: "text" };
            var body = j.rendered || "";
            if (!body) {
              body = (j.title ? (j.title + "\n") : "") +
                (j.description ? (j.description + "\n\n") : "") +
                (j.content || "");
            }
            // append the vis:// uri so it is copyable/citable from the preview
            body += "\n\n— " + uri;
            return { content: body, encoding: "text", meta: { visUri: uri, kind: j.kind, title: j.title } };
          })
          .catch(function (e) { return { content: "(error: " + (e && e.message) + ")", encoding: "text" }; });
      },
      absPath: function (nodeOrPath) {
        var p = (nodeOrPath && nodeOrPath.path != null) ? nodeOrPath.path : nodeOrPath;
        return (String(p || "").indexOf("vis://") === 0) ? p : _visUri(pname, p);
      }
    };
  }

  // ALL VIS providers under ONE "VIS" group root (keeps the Endpoint tree tidy
  // instead of N sibling roots). roots()→[VIS]; list('')→the providers as child
  // dirs (each path = its vis://<name> root); list(vis://<provider>/…)→that
  // provider's level, routed by the provider parsed from the uri. Reuses the
  // same expand/paging/caching + node shape as the per-provider backend.
  //   providers — [{name,label,icon,description,root}]
  function _visGroupBackend(providers) {
    var _MORE = "\u0000MORE:";
    var _byName = {};
    (providers || []).forEach(function (p) { if (p && p.name) _byName[p.name] = p; });

    function _providerEntries() {
      return (providers || []).filter(function (p) { return p && p.name; }).map(function (p) {
        // Sanitize the provider icon: some manifest emoji (🗂️ U+1F5C2+FE0F,
        // 🗃️ U+1F5C3+FE0F) render as garbled camera-blobs on font stacks that
        // lack them. Replace known offenders with simpler widely-supported
        // alternatives; keep well-rendering ones (📨,🐟,🔗,🧰) as-is.
        var _pIcon = p.icon || "🧭";
        if (/[\uD83D][\uDDC2\uDDC3]/.test(_pIcon)) _pIcon = "📁";  // 🗂/🗃 → 📁
        // #16 COUNT BADGE + #13 HEALTH: with providers(probe:true) each provider
        // carries available/child_count/hint from its root node (computed
        // server-side). Show the corpus size as a hint badge, and render an
        // UNAVAILABLE provider (auth expired / cap offline) as a DISABLED node
        // with its fix hint (e.g. the sign-in link) instead of a dead twisty.
        var _probed = (typeof p.available !== "undefined");
        var _avail = !_probed || p.available !== false;   // unprobed → assume ok
        var _cc = (typeof p.child_count === "number") ? p.child_count : null;
        var _hintBits = [];
        if (_cc !== null) _hintBits.push(_cc + " item" + (_cc === 1 ? "" : "s"));
        if (p.description) _hintBits.push(p.description);
        if (!_avail) {
          var _fix = String(p.hint || p.error || "unavailable").replace(/\s+/g, " ").trim();
          return {
            name: (p.label || p.name) + "  (unavailable)",
            type: "file", hasChildren: false, icon: "⚠", writable: false,
            path: (p.root || _visUri(p.name, "")) + "\u0000ERR",
            data: { vis: true, visProvider: p.name, visError: true, disabled: true,
                    virtual: false,
                    hint: _fix, title: "VIS provider unavailable — " + _fix,
                    file: { name: (p.label || p.name), path: (p.root || _visUri(p.name, "")) + "\u0000ERR" } }
          };
        }
        return {
          name: (p.label || p.name),
          type: "dir", hasChildren: true, icon: _pIcon,
          // a small count badge on the icon when the corpus size is known + short
          iconBadge: (_cc !== null && String(_cc).length <= 2) ? String(_cc) : undefined,
          // the provider's VIS root uri IS the child path (list() routes on it)
          path: p.root || _visUri(p.name, ""),
          data: { vis: true, visProvider: p.name, visGroupChild: true, virtual: true,
                  childCount: _cc,
                  hint: _hintBits.join(" — "), title: _hintBits.join(" — ") || (p.label || p.name) }
        };
      });
    }
    function _pageEntries(uri, page) {
      var provider = providerOf(uri);
      return _visPost("expand", { uri: uri, depth: 1, page: page })
        .then(function (r) {
          var j = (r && r.j) || {};
          // #11 robustness: a provider that errors (pylondb alias moved, app not
          // materialized, unknown provider) returns {ok:false,error}. Surface it
          // as a DISABLED hint row instead of a silent empty expand, so the user
          // sees WHY a node has no children.
          if (!j.ok) {
            return { entries: [{
              name: "⚠ unavailable: " + String(j.error || "cannot expand").replace(/\s+/g, " ").slice(0, 120),
              type: "file", hasChildren: false, icon: "⚠", writable: false,
              path: uri + "\u0000ERR",
              data: { vis: true, visProvider: provider, visError: true, virtual: false,
                      hint: j.error || "unavailable", disabled: true,
                      file: { name: "unavailable", path: uri + "\u0000ERR" } }
            }] };
          }
          var entries = (j.children || []).map(function (c) { return _visEntryOf(provider, c); });
          var more = (typeof j.more === "number") ? j.more : 0;
          if (more > 0) {
            var step = entries.length || 100;
            entries.push({
              name: "load " + Math.min(more, step) + " more (" + more + " remaining)",
              type: "dir", hasChildren: true, icon: "⋯",
              path: uri + _MORE + (page + 1),
              data: { vis: true, visProvider: provider, visMore: true, virtual: true },
            });
          }
          return { entries: entries };
        })
        .catch(function (e) {
          return { entries: [{
            name: "⚠ error: " + String((e && e.message) || "network").slice(0, 100),
            type: "file", hasChildren: false, icon: "⚠", writable: false,
            path: uri + "\u0000ERR",
            data: { vis: true, visProvider: provider, visError: true, disabled: true,
                    file: { name: "error", path: uri + "\u0000ERR" } }
          }] };
        });
    }
    // #12 perf: after a level is listed, WARM the next level for the first few
    // expandable (dir) children in the BACKGROUND, so descending into one is a
    // cache HIT (no round-trip on the click). Bounded (first _PF_N dirs) + only
    // warms a uri not already cached; errors are swallowed (best-effort).
    var _PF_N = 6;
    function _visPrefetchKids(entries) {
      try {
        var n = 0;
        (entries || []).forEach(function (e) {
          if (n >= _PF_N) return;
          var isDir = e && (e.type === "dir" || e.hasChildren);
          var cu = e && e.path;
          if (!isDir || !cu || cu.indexOf("vis://") !== 0 || cu.indexOf(_MORE) >= 0) return;
          if (_visCacheGet(cu)) return;   // already warm
          n++;
          _pageEntries(cu, 0).then(function (res) {
            if (res && res.entries) _visCachePut(cu, res.entries);
          }).catch(function () {});
        });
      } catch (e) {}
    }
    function _listUri(uri) {
      var sep = uri.indexOf(_MORE);
      if (sep >= 0) {
        return _pageEntries(uri.slice(0, sep), parseInt(uri.slice(sep + _MORE.length), 10) || 0);
      }
      var cached = _visCacheGet(uri);
      if (cached) { _visPrefetchKids(cached); return Promise.resolve({ entries: cached }); }
      return _pageEntries(uri, 0).then(function (res) {
        _visCachePut(uri, res.entries);
        _visPrefetchKids(res.entries);   // #12: warm the NEXT level in the bg
        return res;
      });
    }
    return {
      // __id MUST start with "vfs:ep:" so an EXPANDED provider node passes the
      // _isEp gate in _createBrowseExpansion (expansion.js only carries
      // backendRef + virtual down to a child — it DROPS data.endpoint / data.vis
      // — so the group backend's __id is the one reliable signal that a virtual
      // VIS node belongs to this backend and must be list()'d). Mirrors the
      // Providers group (__id "vfs:ep:providers"). Was "vis:__group__", which
      // failed the gate → expanding a provider did NOTHING (VIS_WORKSPACE #1).
      __id: "vfs:ep:vis",
      noPersistCache: true,
      caps: { rename: false, mkdir: false, upload: false, delete: false, write: false },
      roots: function () { return Promise.resolve([{ name: "VIS", path: "" }]); },
      list: function (path) {
        var raw = String(path || "");
        if (!raw || raw === "__root0" || raw.indexOf("vis://") !== 0 && raw.indexOf(_MORE) < 0) {
          // the group root → the providers
          return Promise.resolve({ entries: _providerEntries() });
        }
        return _listUri(raw);
      },
      read: function (path) {
        var uri = String((path && path.path != null) ? path.path : path || "");
        if (uri.indexOf("vis://") !== 0) return Promise.resolve({ content: "", encoding: "text" });
        return _visPost("open", { uri: uri, render: true })
          .then(function (r) {
            var j = (r && r.j) || {};
            if (!j.ok) return { content: "(could not open " + uri + ")", encoding: "text" };
            var body = j.rendered || ((j.title ? (j.title + "\n") : "") +
              (j.description ? (j.description + "\n\n") : "") + (j.content || ""));
            body += "\n\n— " + uri;
            return { content: body, encoding: "text", meta: { visUri: uri, kind: j.kind, title: j.title } };
          })
          .catch(function (e) { return { content: "(error: " + (e && e.message) + ")", encoding: "text" }; });
      },
      absPath: function (nodeOrPath) {
        var p = (nodeOrPath && nodeOrPath.path != null) ? nodeOrPath.path : nodeOrPath;
        // Return a CLEAN vis:// uri: strip the synthetic "__rootN/" tree-key
        // prefix the explorer prepends to a VIS node's path. Without this, a VIS
        // leaf select resolved to "__root2/vis://fish/…" which failed
        // previewFile's /^vis:\/\// check and got mangled by sshUrl into
        // "C:/vis://fish/…" (the reported corrupt deep link). Also strip a
        // \u0000MORE/\u0000ERR sentinel tail — those aren't openable uris.
        var s = String(p || "").replace(/^__root\d+\//, "");
        var _nul = s.indexOf("\u0000");
        if (_nul >= 0) s = s.slice(0, _nul);
        return s;
      }
    };
  }

  // NEXT4 #18: the VIS search renderer, copy-as, link-into-workspace and the
  // fallback typed-field preview live in the ON-DEMAND module vis-extras.js
  // (vis-src/*.js), loaded on first use; these stubs keep the original names.
  var _visExtrasFeature;
  function _visExtras() {
    if (!_visExtrasFeature) _visExtrasFeature = AppUILazyFeature.create({
      src: "vis-extras.js?v=2",
      initialize: function (module) {
        return module.createVisExtras({
          esc: esc, status: status, _visPost: _visPost, _visUri: _visUri, _visCanon: _visCanon, providerOf: providerOf,
          preview: function (name, uri) { return _visPreviewInPane(name, uri); },
          contentHost: function () {
            return (typeof _contentBody === "function" && _contentBody()) ||
              document.getElementById("ws-prevbox") || document.querySelector("#app-content");
          },
          refreshTree: function () { try { if (_wfFe && _wfFe.refresh) _wfFe.refresh(); } catch (e) {} }
        });
      }
    });
    return _visExtrasFeature.load();
  }
  function _callVisExtra(name, args, dflt) {
    return _visExtras().then(function (x) { return x[name].apply(null, args); })
      .catch(function (error) { try { status("VIS feature failed to load: " + error.message); } catch (e) {} return dflt; });
  }
  function _visSearch() { return _callVisExtra("search", arguments, undefined); }
  try { state._visSearch = _visSearch; } catch (e) {}

  function _visCopyAs() { return _callVisExtra("copyAs", arguments, false); }
  try { state._visCopyAs = _visCopyAs; } catch (e) {}

  function _visLinkIntoWorkspace() { return _callVisExtra("linkIntoWorkspace", arguments, false); }

  // Collect the VIS links present in the current workspace (kind='vis' reference
  // nodes) from the loaded link set, so the AI sidebar context can list them as
  // its default navigation scope (#42 part 3). Stored on state._wfVisLinks as
  // [{uri,title,description}]. Called from the build after _wfLinks is loaded.
  function _collectVisLinks(links) {
    var out = [];
    try {
      (links || []).forEach(function (lk) {
        if (!lk) return;
        // Accept both the workspace.vis_links shape {uri,title,description} and
        // a raw reference-node shape {target|url|origin,name,notes,kind}.
        var uri = String(lk.uri || lk.target || lk.url || lk.origin || "");
        if (uri.indexOf("vis://") !== 0 && String(lk.kind || "") !== "vis") return;
        if (uri.indexOf("vis://") !== 0) return;
        out.push({ uri: _visCanon(uri), title: lk.title || lk.name || "", description: lk.description || lk.notes || "" });
      });
    } catch (e) {}
    try { state._wfVisLinks = out; } catch (e) {}
    return out;
  }

  // Preview a VIS node IN THE CONTENT PANE by MOUNTING the shared AppUIVisExplorer
  // component — the SAME browser the knowledge/vis bench page uses — so the
  // workspace preview is BYTE-IDENTICAL to the provider's own page and tracks
  // any future bench improvement automatically (no parallel renderer to drift).
  // The component fetches vis.open/expand/search itself, renders the breadcrumb,
  // header, children as cards, a leaf's params/attribute tables, neighbors +
  // "Load more". We keep ONE instance across previews (re-open via .open), wire
  // its onNavigate to (a) write the shareable vis:// deep link and (b) mirror the
  // selection into the Endpoint tree. Falls back to a plain card only if the
  // component bundle can't load.
  var _wfVx = null;          // the mounted AppUIVisExplorer instance
  var _wfVxHost = null;      // the container it's mounted in
  var _visPageRequest = 0;
  var _VIS_BUDGET = 20000;     // the explorer's content budget (contentBudget below)
  var _visOpenKept = null;     // {uri, reply, at}: the node reply the page-preview check already fetched, used once by the explorer
  var _visLastPreview = null;  // {uri, at}: the node whose preview was requested last (a duplicate request is dropped)
  function _visPreviewInPane(name, visUri, resolved) {
    var uri = _visCanon(visUri);
    if (uri.indexOf("vis://") !== 0) return;
    if (!resolved) {
      // the tree selection and the deep-link reveal can both ask for the same node within a moment: one preview of it
      var _dup = _visLastPreview && _visLastPreview.uri === uri && Date.now() - _visLastPreview.at < 2500 &&
                 _wfVxHost && document.body.contains(_wfVxHost);
      _visLastPreview = {uri: uri, at: Date.now()};
      if (_dup) return;
      var request = ++_visPageRequest;
      // the SAME call (uri + budget) the explorer makes for its first open: its reply is kept below and handed to the
      // explorer, and the server's open cache is keyed by budget too - one provider call, not two
      return _visPost("open", {uri: uri, budget: _VIS_BUDGET}).then(function (r) {
        if (request === _visPageRequest && r && r.j && r.j.ok) _visOpenKept = {uri: uri, reply: r.j, at: Date.now()};
        if (request !== _visPageRequest) return;
        var node = (r && r.j) || {}, attrs = node.attributes || {};
        if (node.ok && attrs.workspace_preview === "page" && (attrs.preview_url || attrs.page_url)) {
          // preview_url = the provider's preview view (e.g. no library sidebar); the frame adds embed=1 itself
          var page = new URL(attrs.preview_url || attrs.page_url, location.origin);
          page.searchParams.delete("embed");
          if (page.origin === location.origin && page.pathname.indexOf("/apps/") === 0) {
            previewFile(node.title || name, "app-page:" + page.pathname + page.search);
            return;
          }
        }
        return _visPreviewInPane(name, uri, true);
      }).catch(function () { if (request === _visPageRequest) _visPreviewInPane(name, uri, true); });
    }
    var host = (typeof _contentBody === "function" && _contentBody()) ||
               document.getElementById("ws-prevbox") ||
               document.querySelector("#app-content");
    if (!host) { try { status("open a preview pane first"); } catch (e) {} return; }
    try {
      if (!state._suppressDeepLink && typeof _writeDeepLink === "function") _writeDeepLink(uri);
    } catch (e) {}
    // Reuse a live instance when its container is still in THIS host (the content
    // pane wasn't torn down + rebuilt for another view); else (re)create one.
    try {
      if (_wfVx && _wfVxHost && host.contains(_wfVxHost) && _wfVx.open) {
        _wfVx.open(uri);
        return;
      }
    } catch (e) { _wfVx = null; }
    host.innerHTML = '<div class="ws-hint" style="padding:12px">Opening ' + esc(name || uri) + '…</div>';
    function _mount() {
      try {
        if (!(window.AppUIVisExplorer && AppUIVisExplorer.create)) { _visPreviewFallback(name, uri, host); return; }
        host.innerHTML = "";
        var box = document.createElement("div");
        box.className = "ws-vis-explorer";
        box.style.cssText = "padding:12px 16px;max-width:1000px;overflow:auto;height:100%";
        host.appendChild(box);
        _wfVxHost = box;
        _wfVx = AppUIVisExplorer.create({
          container: box,
          uri: uri,
          providers: false,          // the Endpoint tree is the provider switch
          // PROVIDERS_NEXT2 #21: the explorer's own provider list is the page's (one shared request, not another)
          api: function (op, args) {
            if (op === "providers" && !(args && args.probe)) {
              return _visProvidersFetch().then(function (list) { return { ok: true, providers: list || [] }; });
            }
            if (op === "open" && _visOpenKept && args && args.uri === _visOpenKept.uri && args.budget === _VIS_BUDGET && Date.now() - _visOpenKept.at < 10000) {
              var kept = _visOpenKept.reply;
              _visOpenKept = null;                       // once: a later open of the node asks the server again
              return Promise.resolve(kept);
            }
            return fetch("/v1/apps/knowledge/vis/" + op, { method: "POST", headers: { "Content-Type": "application/json" },
              credentials: "same-origin", body: JSON.stringify(args || {}) }).then(function (r) { return r.json(); });
          },
          contentBudget: _VIS_BUDGET,
          onNavigate: function (node) {
            try {
              if (node && node.uri) {
                // keep the shareable deep link + the tree selection in sync as
                // the user drills WITHIN the component (clicking a child card).
                if (!state._suppressDeepLink && typeof _writeDeepLink === "function") _writeDeepLink(node.uri);
                try { if (typeof _visRevealWalk === "function") _visRevealWalk(node.uri); } catch (e) {}
              }
            } catch (e) {}
          },
        });
      } catch (e) { _visPreviewFallback(name, uri, host); }
    }
    // Load the component bundle on demand (same as the bench), then mount.
    try {
      if (window.AppUIVisExplorer && AppUIVisExplorer.create) { _mount(); }
      else if (window.AppUIAssets && AppUIAssets.load) {
        AppUIAssets.load("visExplorer").then(_mount).catch(function () { _visPreviewFallback(name, uri, host); });
      } else { _visPreviewFallback(name, uri, host); }
    } catch (e) { _visPreviewFallback(name, uri, host); }
  }

  function _visPreviewFallback() { return _callVisExtra("previewFallback", arguments, undefined); }

  // VIS_WORKSPACE #9: reveal a DEEP vis:// node in the Endpoint tree by WALKING
  // the ancestor chain ourselves (the shared explorer goToPath can't — its
  // _revealRoute splits the path on '/', corrupting the 'vis://' scheme). We use
  // the one-shot vis.path (ancestors + each level's children) + the explorer's
  // expandTo/setChildren to inject each level under the key scheme the lazy
  // expansion uses (first level '<groupKey>/vis://<prov>', deeper bare
  // 'vis://<prov>/…'), then setActive the leaf. Returns a Promise<bool>.
  // a cheap timeline of the last reveals (window.__visRevealTrace) - what a slow deep link waited for
  function _visTrace(what) {
    try { var a = window.__visRevealTrace = window.__visRevealTrace || []; a.push([Math.round(performance.now()), what]); if (a.length > 80) a.shift(); } catch (e) {}
  }
  function _visEarlyPath(uri) {
    // the index.html inline script's vis.path for the deep link (#43): used ONCE, only for that same node
    try {
      var e = window.__wsEarlyVisPath;
      if (!e || !e.p) return null;
      window.__wsEarlyVisPath = null;
      if (_visCanon(e.uri) !== uri) return null;
      _visTrace("path: the early request from index.html");
      return e.p;
    } catch (err) { return null; }
  }
  function _visRowShown(key) {
    try {
      return !!document.querySelector('.tree-row[data-path="' + CSS.escape(String(key)) + '"]');
    } catch (e) { return false; }
  }
  // PROVIDERS_NEXT2 #13: a ?vfs=vis://... deep link asked for the SAME reveal twice (the tab switch and the deep-link
  // restore both call it) - a second call while the first is walking (or right after it succeeded) joins it; when the
  // first gave up (the explorer was not built in time) the joined call walks once more itself
  var _visRevealing = null;
  function _visRevealWalk(visUri, _pathP) {
    var cu = _visCanon(visUri);
    var cur = _visRevealing;
    if (!_pathP && cur && cur.uri === cu && (!cur.done || (cur.ok && Date.now() - cur.done < 3000))) {
      _visTrace('reveal joined ' + cu);
      return cur.p.then(function (v) { return v || _visRevealWalkOnce(visUri); });
    }
    var rec = { uri: cu, done: 0, ok: false, p: null };
    rec.p = _visRevealWalkOnce(visUri, _pathP).then(function (v) { rec.done = Date.now(); rec.ok = !!v; return v; },
                                                    function () { rec.done = Date.now(); return false; });
    if (!_pathP) _visRevealing = rec;
    return rec.p;
  }
  function _visRevealWalkOnce(visUri, _pathP) {
    var uri = _visCanon(visUri);
    if (uri.indexOf("vis://") !== 0) return Promise.resolve(false);
    // PROVIDERS_TODO #32: ONE call (vis.path with_target: the ancestor levels AND the node's own children), started at
    // once - in parallel with waiting for the explorer - instead of explorer, then path, then expand
    var pathP = _pathP || _visEarlyPath(uri) || _visPost("path", { uri: uri, with_target: true });
    if (!_wfFe) {
      // a deep link calls this right after switching to the Endpoint tab: its explorer may not be built yet - wait
      // for it (<= 6 s) instead of giving up (the reveal then silently never happened)
      return new Promise(function (resolve) {
        var n = 0;
        (function wait() {
          if (_wfFe) resolve(_visRevealWalk(uri, pathP));
          else if (n++ < 40) setTimeout(wait, 150);
          else resolve(false);
        })();
      });
    }
    // Discover the VIS GROUP root tree key ('__rootN') from a rendered provider
    // row's data-path ('__rootN/vis://<prov>'); fall back to the group ROOT row
    // (data-path '__rootN' whose routePrefix is epvisgrp) so we can expand it
    // even when it's collapsed (no provider rows rendered yet).
    function _groupKey() {
      try {
        var rows = document.querySelectorAll(".tree-row,[role=treeitem]");
        for (var i = 0; i < rows.length; i++) {
          var dp = rows[i].getAttribute("data-path") || "";
          var m = /^(__root\d+)\/vis:\/\//.exec(dp);
          if (m) return m[1];
        }
      } catch (e) {}
      return null;
    }
    // The group ROOT's own tree key ('__rootN') — found from the last-built roots
    // OR the rendered group row — so we can EXPAND it directly even when it (and
    // its providers) are collapsed. expandTo('__rootN') opens the group; then
    // provider rows render and _groupKey() resolves. (goToPath by routePrefix did
    // NOT reliably expand it — the reported "?vfs=vis://obs/obs.event doesn't
    // expand the tree" when a ?ws= workspace is active + the group is collapsed.)
    function _groupRootKey() {
      // 1) the VIS group row in the DOM (data.endpoint=vis, visGroup) — its
      //    data-path is the synthetic '__rootN' root key. Match the "VIS" label.
      try {
        var rows = document.querySelectorAll(".tree-row,[role=treeitem]");
        for (var i = 0; i < rows.length; i++) {
          var dp = String(rows[i].getAttribute("data-path") || "");
          if (!/^__root\d+$/.test(dp)) continue;
          var lbl = String(rows[i].textContent || "").replace(/[\s\u25b8\u25be\u{1f9ed}]/gu, "").trim();
          if (lbl === "VIS") return dp;
        }
      } catch (e) {}
      return null;
    }
    function _ensureGroupExpanded() {
      try {
        var grk = _groupRootKey();
        // includeSelf:true — expandTo marks ANCESTORS expanded; the group root IS
        // the target (no ancestor above it), so without includeSelf the loop
        // runs zero times and nothing expands (the reported "doesn't expand").
        if (grk && _wfFe.expandTo) { _wfFe.expandTo(grk, { includeSelf: true, quiet: true }); return; }
        var pfx = null;
        (_lastBrowseRoots || []).forEach(function (rt) {
          if (rt && rt.data && rt.data.endpoint === "vis" && rt.data.visGroup) pfx = rt.routePrefix;
        });
        if (pfx && _wfFe.goToPath) { _wfFe.goToPath(pfx, { quiet: true }); }
      } catch (e) {}
    }
    _visTrace('reveal start ' + uri);
    return pathP.then(function (r) {
      _visTrace('path answered');
      var j = (r && r.j) || {};
      if (!j.ok || !Array.isArray(j.levels)) return false;
      var provider = providerOf(uri);
      // EXPAND the VIS group root first (it may be collapsed on a fresh load with
      // a ?ws= workspace active — the reported "doesn't expand the tree" bug),
      // then poll briefly for its synthetic key before injecting the levels.
      _ensureGroupExpanded();
      var _attempts = 0;
      function _walk() {
        var gk = _groupKey();
        _visTrace('walk: group key ' + (gk || '(none yet)') + ' attempt ' + _attempts);
        if (!gk && _attempts++ < 25) { _ensureGroupExpanded(); setTimeout(_walk, 150); return; }   // ≤3.75s; keep trying to expand the group
        // 1) inject each level's children keyed as lazy expansion would, so the
        //    next level's parent row exists before we set ITS children.
        j.levels.forEach(function (lvl, idx) {
          try {
            var lu = String(lvl.uri || "");
            if (lu.indexOf("vis://") !== 0) return;
            var prov = providerOf(lu) || provider;
            var ents = (lvl.children || []).map(function (c) { return _visEntryOf(prov, c); });
            if (typeof lvl.more === "number" && lvl.more > 0) {
              var step = ents.length || 100;
              ents.push({ name: "load " + Math.min(lvl.more, step) + " more (" + lvl.more + " remaining)",
                type: "dir", hasChildren: true, icon: "⋯", path: lu + "\u0000MORE:1",
                data: { vis: true, visProvider: prov, visMore: true, virtual: true } });
            }
            var kids = ents.map(function (e) {
              return (typeof _buildEpChildNode === "function")
                ? _buildEpChildNode(e, (_wfFe && _wfFe.backendFor) ? _wfFe.backendFor(lu) : undefined)
                : e;
            });
            // the PROVIDER level (idx 0, lu === vis://<prov>) is keyed under the
            // group root synthetic key; deeper levels use the bare uri key.
            var parentKey = (idx === 0 && gk) ? (gk + "/" + lu) : lu;
            if (_wfFe.setChildren) _wfFe.setChildren(parentKey, kids);
            // PROVIDERS_NEXT2 #20: setChildren already opened a RENDERED row and drew its children; an expandTo on top
            // re-renders the whole tree (a vis:// key splits into ancestors that are never 'expanded') and every open
            // level asks its backend again - the 5 vis.expand calls after vis.path. Only a row not drawn yet needs it.
            if (_wfFe.expandTo && !_visRowShown(parentKey)) _wfFe.expandTo(parentKey, { includeSelf: true, quiet: true });
          } catch (e) {}
        });
        // 2) ALSO expand INTO the TARGET node: fetch its own children + inject
        //    them under its key, so the reveal OPENS the node (not just reveals
        //    its row) — e.g. obs.event opens to show its event records. Harmless
        //    for a leaf (expand returns 0 children → nothing injected).
        try {
          (j.target ? Promise.resolve({ j: Object.assign({ ok: true }, j.target) })
                    : _visPost("expand", { uri: uri, depth: 1, page: 0 })).then(function (er) {
            var ej = (er && er.j) || {};
            if (!ej.ok || !(ej.children && ej.children.length)) return;
            var tents = ej.children.map(function (c) { return _visEntryOf(provider, c); });
            var tmore = (typeof ej.more === "number") ? ej.more : 0;
            if (tmore > 0) {
              var tstep = tents.length || 100;
              tents.push({ name: "load " + Math.min(tmore, tstep) + " more (" + tmore + " remaining)",
                type: "dir", hasChildren: true, icon: "⋯", path: uri + "\u0000MORE:1",
                data: { vis: true, visProvider: provider, visMore: true, virtual: true } });
            }
            var tkids = tents.map(function (e) {
              return (typeof _buildEpChildNode === "function")
                ? _buildEpChildNode(e, (_wfFe && _wfFe.backendFor) ? _wfFe.backendFor(uri) : undefined)
                : e;
            });
            // the target key: a provider-root target is group-keyed; else bare.
            var tKey = (uri === _visUri(provider, "") && gk) ? (gk + "/" + uri) : uri;
            try { if (_wfFe.setChildren) _wfFe.setChildren(tKey, tkids); } catch (e) {}
            try { if (_wfFe.expandTo && !_visRowShown(tKey)) _wfFe.expandTo(tKey, { includeSelf: true, quiet: true }); } catch (e) {}
          }).catch(function () {});
        } catch (e) {}
        // 3) select the target row (group-keyed for a provider root, else bare).
        try {
          var isProviderRoot = (uri === _visUri(provider, ""));
          var leafKey = isProviderRoot && gk ? (gk + "/" + uri) : uri;
          setTimeout(function () { try { if (_wfFe.setActive) _wfFe.setActive(leafKey); _visTrace('setActive ' + leafKey); } catch (e) {} }, 350);
        } catch (e) {}
      }
      _walk();
      return true;
    }).catch(function () { return false; });
  }
  try { state._visRevealWalk = _visRevealWalk; } catch (e) {}

  // VIS_WORKSPACE #6/#9: the citation-opener. Resolve a vis:// uri (validate +
  // label), SWITCH to the Endpoint ("browse") sidebar tab, PREVIEW the node in
  // the content pane (the reliable rich provider-page view), AND reveal it in
  // the tree by walking the ancestor chain (_visRevealWalk — the shared explorer
  // goToPath can't walk a 'vis://' path; see that function). Returns a Promise.
  function _visRevealInTree(visUri) {
    var uri = _visCanon(visUri);
    if (uri.indexOf("vis://") !== 0) return Promise.resolve(false);
    var provider = providerOf(uri);
    return _visPost("resolve", { uri: uri })
      .then(function (r) {
        var d = (r && r.j) || {};
        var _nav = uri;
        if (!d.ok || d.exists === false) {
          try { status("VIS node not found: " + uri); } catch (e) {}
          try { _visPreviewInPane(uri, _nav); } catch (e) {}
          return false;
        }
        // Switch to the Endpoint tab so the VIS tree is the active left panel.
        try {
          if (state.shell && state.shell.activateLeftTab) state.shell.activateLeftTab("browse");
        } catch (e) {}
        // Reveal in the tree by walking the chain (one vis.path call seeds every
        // level + injects/expands each), deferred a tick so the tab has rendered.
        setTimeout(function () { try { _visRevealWalk(_nav); } catch (e) {} }, 120);
        // The guaranteed outcome: preview the node (provider-page parity view).
        try { _visPreviewInPane(d.title || _nav, _nav); } catch (e) {}
        return true;
      })
      .catch(function (e) { try { status("VIS reveal error: " + (e && e.message)); } catch (e2) {} return false; });
  }
