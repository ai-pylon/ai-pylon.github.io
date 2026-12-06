  // Converted-file groups are independent of archive listing and transport.
  // #29: how a compact group loads its members: (node, marker) -> Promise<{members:[..]}|null>; set by the shared
  // explorer hook factory (it owns the backend + jpost needed to read the folder index)
  var _groupMembersReader = null;
  function _setGroupMembersReader(fn) { if (typeof fn === "function") _groupMembersReader = fn; }
  // #13: one line about a group's provenance from a pylon marker / metadata entry ({source:{url,fetched,by}, by, engine, ...})
  function _provenanceInfo(info) {
    info = info || {};
    var src = (info.source && typeof info.source === "object") ? info.source : {};
    var url = src.url || src.origin || (typeof info.source === "string" ? info.source : "") || info.origin || info.url || info.source_url || "";
    var fetched = src.fetched || info.fetched || "";
    var by = src.by || info.by || "";
    var parts = [];
    if (url) parts.push("from " + url);
    if (fetched) parts.push("fetched " + fetched);
    if (by) parts.push("by " + by);
    if (info.engine) parts.push("engine " + info.engine);
    return { text: parts.join(" \u00B7 "), hasSource: !!(url || fetched) };
  }
  function _applyProvenance(node, info) {
    var p = _provenanceInfo(info);
    if (!p.text) return node;
    node.title = (node.title ? node.title + "\n" : "") + p.text;
    if (p.hasSource) { node.badge = "\u24D8"; node.badgeTitle = p.text; node.badgeClass = "tree-badge-provenance"; }
    return node;
  }
  function _createDerivedGrouping({_fileIconSafe}) {
  function _memberNode(original, member) {
    var node = member;
    if (typeof member === "string") {
      var dir = String(original.path || "").replace(/[^/]*$/, "");
      var realDir = String((original.data && original.data.file && original.data.file.path) || "").replace(/[^/]*$/, "");
      var isDir = /_files$/.test(member);
      node = { name: member, path: dir + member,
        icon: typeof _fileIconSafe === "function" ? _fileIconSafe(member) : "📄",
        hasChildren: isDir,
        data: isDir ? {} : { file: { name: member, path: realDir + member,
          ext: (member.match(/\.[^.]+$/) || [""])[0] } } };
    }
    node.data = node.data || {};
    node.data.derivedTwin = true;
    if (!node.data.backendRef && original.data) node.data.backendRef = original.data.backendRef;
    if (!/(^|\s)tree-derived(\s|$)/.test(node.className || "")) {
      node.className = ((node.className || "") + " tree-derived").trim();
    }
    node.italic = true;
    return node;
  }

  // #29: a group from a COMPACT listing marker has no member list yet: it is expandable, knows its rendered
  // view (html) for a click, and loads its members on the first expand (node.data.derivedGroupLoad, awaited by
  // the tree expansion policies) from the folder index through the page's group-members reader.
  function _finishCompactGroup(original, man) {
    original.hasChildren = true;
    original.data = original.data || {};
    original.data.virtual = true;
    var dir = String(original.path || "").replace(/[^/]*$/, "");
    if (man.html) { original.data.derivedHtmlPath = dir + man.html; original.data.derivedHtmlName = man.html; }
    original.data.derivedGroupLoad = function () {
      if (Array.isArray(original.data.derivedGroup)) return Promise.resolve(original.data.derivedGroup);
      if (typeof _groupMembersReader !== "function") return Promise.resolve([]);
      return Promise.resolve(_groupMembersReader(original, man)).then(function (full) {
        var members = (full && full.members) || [];
        _finishGroup(original, members);
        return original.data.derivedGroup || [];
      }).catch(function () { return []; });
    };
  }
  function _finishGroup(original, members) {
    original.hasChildren = true;
    original.data = original.data || {};
    original.data.virtual = true;
    // a twin set's PAGE PICTURES (<stem>.p<N>.png / .small.png) are members too, but a 100-slide deck would show 200
    // rows: keep them off the child list and remember them on the node (a thumbnail / pages view can use them)
    var _pageImg = /\.p\d+(\.small)?\.png$/i, pics = [];
    members = (members || []).filter(function (m) {
      var nm = typeof m === "string" ? m : (m && m.name) || "";
      if (_pageImg.test(nm)) { pics.push(nm); return false; }
      return true;
    });
    original.data.pageImages = pics;
    // the first page's THUMBNAIL (png.small role) becomes the row's icon - the deck / document at a glance
    try {
      var _first = pics.filter(function (n) { return /\.p1\.small\.png$/i.test(n); })[0];
      if (_first && typeof api === "function") {
        var _abs = String(original.path || "").replace(/[^/]*$/, "") + _first;
        var _u = (typeof sshUrl === "function") ? sshUrl(_abs) : _abs;
        original.iconImg = api("/v1/vfs/raw?url=" + encodeURIComponent(_u));
      }
    } catch (e) { /* the glyph stays */ }
    var nodes = members.map(function (member) { return _memberNode(original, member); });
    var html = nodes.filter(function (n) { return /\.html?$/i.test(n.name); });
    var rest = nodes.filter(function (n) { return !/\.html?$/i.test(n.name); });
    delete original.data.derivedHtmlPath;
    delete original.data.derivedHtmlName;
    if (html.length) {
      original.data.derivedHtmlPath = html[0].path;
      original.data.derivedHtmlName = html[0].name;
    }
    var selfLeaf = { name: original.name + "  (original)", path: original.path + "#__orig",
      icon: original.icon || "📄", hasChildren: false, data: _origLeafData(original.data, original.path) };
    original.data.derivedGroup = html.concat(rest, [selfLeaf]);
  }
  // ---------- derived-file GROUPING (converter outputs under the original) ----
  // A convertible original (e.g. report.docx, page.html) gains co-located
  // derivatives: <stem>.html, <stem>.md and a <stem>_files/ asset folder. Rather
  // than scatter those as separate sibling rows, fold them UNDER the original:
  // the original becomes an expandable group whose children are [itself (open
  // original), <stem>.html, <stem>.md, <stem>_files/]. Keeps the tree clean and
  // lets the user pick exactly which representation to preview.
  //
  // `children` is the explorer's child-node list ({name, path, icon, data:{file
  // …}}). Returns a NEW list with derivatives removed from the top level and
  // attached to their original via node.data.derivedGroup (resolved on expand).
  function _groupDerivedChildren(children, entries) {
    if (!Array.isArray(children) || !children.length) return children;
    // The listing ENTRIES carry the server's pylontree marker (entry.pylon / pylon_kind on an index group's
    // original); a node built by the explorer may not - copy it over by file name so the grouping below sees it.
    if (Array.isArray(entries) && entries.length) {
      // EFIT NEXT3 #33: AppUI's child-node builder drops the listing's open_with / opened markers (a declared
      // vfs_opener file: pptx / docx / pdf / zip ...), and a twin-GROUP original skips the copy below because it
      // already carries its pylon marker - so the tree menu's "Open with..." never saw them. Copy them by name.
      var _owByName = Object.create(null);
      entries.forEach(function (e) {
        var ow = e && ((e.data && e.data.open_with) || e.open_with);
        if (ow && ow.length && e.name != null) _owByName[String(e.name)] = e;
      });
      children.forEach(function (ch) {
        if (!ch) return;
        var e = _owByName[String(ch.name || String(ch.path || "").split("/").pop() || "")];
        if (!e) return;
        ch.data = ch.data || {};
        if (!ch.data.open_with) ch.data.open_with = (e.data && e.data.open_with) || e.open_with;
        if (e.data && e.data.opened) { ch.data.opened = true; ch.hasChildren = true; }
      });
      var _pyl = Object.create(null);
      entries.forEach(function (e) { if (e && e.pylon && e.name != null) _pyl[String(e.name)] = e; });
      children.forEach(function (ch) {
        if (!ch || (ch.data && ch.data.pylon)) return;
        var leaf = String(ch.name || String(ch.path || "").split("/").pop() || "");
        var e = _pyl[leaf];
        if (e) { ch.data = ch.data || {}; ch.data.pylon = e.pylon; ch.data.pylon_kind = e.pylon_kind || e.pylon.kind || null; }
      });
    }
    // #11: PREFER the server's pylon marker over name-inference. When the backend
    // (self-FS lister or the remote .index.pylon.json collapse) has already
    // grouped this folder, its entries carry pylon_kind:"group" on the original
    // (members already hidden server-side). In that case DON'T re-infer from
    // filenames — just promote the server-marked originals to virtual group nodes
    // whose children are resolved on expand. This is authoritative (it reflects
    // the real .index.pylon.json), where the name heuristic is only a fallback
    // for listings that arrived WITHOUT an index (e.g. a backend that doesn't
    // apply pylontree). If no entry carries a pylon marker we fall through to the
    // original name-based grouping below.
    var _hasPylon = children.some(function (c) {
      return c && (c.pylon_kind === "group" || (c.data && c.data.pylon_kind === "group")
                   || (c.pylon && (c.pylon.kind === "group")));
    });
    if (_hasPylon) {
      children.forEach(function (ch) {
        var pk = (ch && (ch.pylon_kind || (ch.data && ch.data.pylon_kind)
                         || (ch.pylon && ch.pylon.kind)));
        if (pk !== "group") return;
        var man = ch.pylon || (ch.data && ch.data.pylon) || {};
        ch.data = ch.data || {};
        // EVERY group (a converter's html/md/files set as well as a twin stem set): remember where its METADATA is
        // (the folder's .metadata.pylon.json) - it is READ on demand only (Properties > Twins, choosing the member to
        // preview, the provenance tooltip), never while listing. (#10: converters record twin roles there too.)
        ch.data.twinMeta = { url: String(ch.path || "").replace(/[^/]*$/, "") + ".metadata.pylon.json",
                             stem: man.stem || String(ch.name || "").replace(/\.[^.]*$/, "") };
        ch.data.pylonGroup = man;
        // #29: a COMPACT marker (the listing sent no member list): the members are fetched when the group expands
        if (man.compact && !(man.members && man.members.length)) _finishCompactGroup(ch, man);
        else _finishGroup(ch, man.members || []);
        // AppUI selects data.file; forward preview facts without making a
        // recursive file -> node -> file object.
        if (ch.data.file && ch.data.twinMeta) {
          ch.data.file = Object.assign({}, ch.data.file, { data: Object.assign({}, ch.data.file.data, {
            twinMeta: ch.data.twinMeta, pylonGroup: man,
            derivedHtmlPath: ch.data.derivedHtmlPath, derivedHtmlName: ch.data.derivedHtmlName,
            backendRef: ch.data.backendRef
          }) });
        }
        ch.title = (ch.title ? ch.title + " · " : "") + "converted (pylon group) — opens the .htm view";
        // #13: show where the group came from (source url / fetched / by / engine) as a tooltip + a small badge
        try { _applyProvenance(ch, man); } catch (e) {}
      });
      // The rest of the folder (files NOT in an indexed group, e.g. an older converted pair written before the
      // index existed) still gets the name-based grouping - previously one indexed group switched it off for
      // the whole folder. Same node objects, original row order.
      var _isMarked = function (c) {
        return c && (c.pylon_kind === "group" || (c.data && c.data.pylon_kind === "group") || (c.pylon && c.pylon.kind === "group")
                     || (c.data && c.data.pylon && c.data.pylon.kind === "group"));
      };
      var _rest = children.filter(function (c) { return !_isMarked(c); });
      if (_rest.length < 2) return children;
      var _keep = new Set(_groupDerivedChildren(_rest));
      return children.filter(function (c) { return _isMarked(c) || _keep.has(c); });
    }
    if (children.length < 2) return children;
    // Extensions a CONVERTED twin uses (what we fold in). The ORIGINAL keeps its
    // own ext; we only fold a derivative when an original with the same stem and
    // a DIFFERENT (source) ext is present — so html+md siblings of a .docx fold,
    // but two unrelated files don't.
    var DERIV_EXT = { html: 1, htm: 1, md: 1 };
    // Source exts that OWN a group (what the original can be). Mirrors the
    // backend _COLOCATE_SRC_EXT (office/pdf/msg/web).
    var SRC_EXT = { pptx:1,pptm:1,ppt:1,pps:1,ppsx:1,potx:1,potm:1, docx:1,docm:1,doc:1,dotx:1,dotm:1,
                    xlsx:1,xlsm:1,xlsb:1,xls:1,xltx:1,xltm:1, pdf:1,msg:1,rtf:1,html:1,htm:1 };
    function _stemExt(nm) {
      var s = String(nm || ""); var i = s.lastIndexOf(".");
      if (i <= 0) return [s, ""];
      return [s.slice(0, i), s.slice(i + 1).toLowerCase()];
    }
    // Index top-level file nodes by stem.
    var byStem = Object.create(null);     // stem -> { src:node, derivs:[node], filesFolder:node }
    var files = [], folders = [], passthrough = [];
    children.forEach(function (ch) {
      // Reference/LINK/mount nodes (chat links, http/gerrit/gitlab/docstore/path
      // pointers) are NEVER grouped — they pass straight through so a link can't
      // be folded away or consumed as a derivative.
      if (ch && (ch.link || ch.mount || (ch.data && (ch.data.link || ch.data.mount || ch.data.refKind)))) {
        passthrough.push(ch); return;
      }
      if (ch && ch.hasChildren && !(ch.data && ch.data.file)) { folders.push(ch); return; }
      files.push(ch);
    });
    files.forEach(function (ch) {
      var se = _stemExt(ch.name); var stem = se[0], ext = se[1];
      (byStem[stem] = byStem[stem] || { src: null, derivs: [], srcExtHint: null })._all = true;
      if (SRC_EXT[ext] && DERIV_EXT[ext] !== 1) { byStem[stem].src = byStem[stem].src || ch; byStem[stem].srcExtHint = ext; }
      else if (SRC_EXT[ext] && ext === "html") { /* html handled below */ }
      if (DERIV_EXT[ext]) byStem[stem].derivs.push(ch);
    });
    // A <stem>_files/ folder is a derivative-asset folder for <stem>.
    folders.forEach(function (f) {
      var nm = String(f.name || "");
      if (/_files$/.test(nm)) {
        var stem = nm.replace(/_files$/, "");
        (byStem[stem] = byStem[stem] || { src: null, derivs: [], srcExtHint: null }).filesFolder = f;
      }
    });
    // Decide the ORIGINAL for each stem: prefer a non-derivative source (docx/
    // pdf/msg…); else if only html+md exist, the .html is the original (a saved
    // web page) and .md is its derivative.
    var consumed = Object.create(null);   // node -> true (removed from top level, folded in)
    var groups = [];     // {original, members:[node…]}
    Object.keys(byStem).forEach(function (stem) {
      var g = byStem[stem];
      var original = g.src;
      var derivs = g.derivs.slice();
      if (!original) {
        // No distinct source: a saved web page is html(original)+md(derivative).
        var htmlNode = derivs.filter(function (n) { return /\.(html?|htm)$/i.test(n.name); })[0];
        if (htmlNode && derivs.length > 1) {
          original = htmlNode;
          derivs = derivs.filter(function (n) { return n !== htmlNode; });
        }
      }
      if (!original) return;
      // Only group when there's at least ONE derivative (md/html twin) or the
      // _files folder — otherwise leave the file as a normal row.
      if (!derivs.length && !g.filesFolder) return;
      var members = [];
      derivs.forEach(function (d) { members.push(d); consumed[_nid(d)] = true; });
      if (g.filesFolder) { members.push(g.filesFolder); consumed[_nid(g.filesFolder)] = true; }
      if (members.length) groups.push({ original: original, members: members });
    });
    if (!groups.length) return children;
    // Build the new top-level list: originals become expandable groups; their
    // folded members are dropped. Everything else passes through in order.
    groups.forEach(function (gr) {
      var o = gr.original;
      _finishGroup(o, gr.members);
      o.title = (o.title ? o.title + " · " : "") + "converted — opens the .htm view (expand for .md / images / original)";
    });
    return children.filter(function (ch) { return !consumed[_nid(ch)]; });
  }
  // Stable-ish node id for the consumed set (path is unique in a listing).
  function _nid(n) { return (n && (n.path != null ? n.path : n.name)) || Math.random(); }
  // The "(original)" leaf's data: the original's own file (flagged openOriginal - the selection handlers then
  // open the BINARY instead of being redirected to its rendered .htm) without the group's own state.
  function _origLeafData(groupData, groupPath) {
    var d = Object.assign({}, groupData || {}, { derivedOriginalOf: groupPath });
    delete d.virtual; delete d.derivedGroup; delete d.derivedGroupLoad; delete d.derivedHtmlPath; delete d.derivedHtmlName;
    if (d.file) d.file = Object.assign({}, d.file, { openOriginal: true });
    return d;
  }
    return _groupDerivedChildren;
  }

  var _groupDerivedChildren = _createDerivedGrouping({_fileIconSafe});
