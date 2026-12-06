// 3GPP Messages & IEs — dedicated AppUI page (knowledge/3gpp_message).
// Left TREE: interface spec → Messages / IEs groups → definitions (lazy, via
// specs.ie_list). Content: the structured IE/message view (3gpp-ie.js) with
// clickable references for message→IE→sub-IE drill-down.
var APP = "knowledge/3gpp_message";
var APP_ID = "knowledge-3gpp-message";   // AppUI app id (router param namespace)
var _curNrm = null;   // {spec, name, section, iocpath} of the NRM IOC on screen (for the AI assistant context)

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"3gpp-message.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var headers = {"Content-Type":"application/json"};
  if (body && body.confirm === true) headers["X-Confirm"] = "true";
  var response = await window.AppUIApi.requestResponse("/v1/apps/" + APP + "/" + op, body || {}, {
    method: "POST", timeout: null, headers: headers, decode: function (r) { return r.json(); }
  });
  return response.data;
}

var INTERFACE_SPECS = [
  { id: "38.413", label: "NGAP (38.413)" },
  { id: "38.423", label: "XnAP (38.423)" },
  { id: "38.473", label: "F1AP (38.473)" },
  { id: "38.463", label: "E1AP (38.463)" },
  { id: "38.331", label: "RRC (38.331)" },
  { id: "24.501", label: "NAS-5GS (24.501)" },
  { id: "24.301", label: "NAS-EPS (24.301)" },
];

// 28-series OAM specs whose NRM (managed object classes) can be treed.
var NRM_SPECS = [
  { id: "28.541", label: "5G NRM (28.541)" },
  { id: "28.540", label: "5G NRM views (28.540)" },
  { id: "28.622", label: "Generic NRM IRP (28.622)" },
  { id: "28.623", label: "Generic NRM solution (28.623)" },
  { id: "28.312", label: "Intent NRM (28.312)" },
];

var _els = {};
var ie = null;   // the 3gpp-ie.js controller (renders into content)


;
// ----------------------------------------------------------------- tree ---
async function renderTree(host) {
  _els.tree = host;
  host.classList.add("g-tree");
  host.innerHTML = '<div id="msg-treehost" class="g-treehost"><div class="empty">loading…</div></div>';
  var treeHost = host.querySelector("#msg-treehost");
  if (!(window.AppUITree && AppUITree.create)) {
    treeHost.innerHTML = '<div class="empty">AppUITree unavailable</div>'; return;
  }
  var tree = AppUITree.create({
    route: false, // navigation.js owns the app's IE deep link
    container: treeHost,
    storageKey: "3gpp-message:tree",
    onExpand: async function (node, cb) {
      var d = node && node.data; if (!d) { cb([]); return; }
      if (d.kind === "spec") {
        // spec → two group nodes (Messages, IEs). Clause numbering differs by
        // family (RAN3 9.2/9.3, NAS 8/9, RRC ASN.1) so the labels stay generic;
        // the group='message'|'ie' filter is clause-agnostic server-side.
        cb([
          { name: "Messages", path: d.spec + "/msg", icon: "📨", hasChildren: true,
            data: { kind: "group", spec: d.spec, group: "message" } },
          { name: "IEs", path: d.spec + "/ie", icon: "🔩", hasChildren: true,
            data: { kind: "group", spec: d.spec, group: "ie" } },
        ]);
      } else if (d.kind === "group") {
        var r = await api("specs.ie_list", { spec: d.spec, group: d.group });
        var defs = (r.ok && r.definitions) || [];
        cb(defs.map(function (x) {
          return { name: x.section + "  " + x.name, path: d.spec + "/" + x.section,
                   icon: d.group === "message" ? "📨" : "🔩", hasChildren: false,
                   data: { kind: "def", spec: d.spec, section: x.section, name: x.name } };
        }));
      } else { cb([]); }
    },
    onSelect: function (node) {
      var d = node && node.data; if (!d || d.kind !== "def") return;
      // set the spec selector + open the definition in the content view
      var sel = _els.content && _els.content.querySelector("#ie-spec");
      if (sel) sel.value = d.spec;
      if (ie && ie.openSection) ie.openSection(d.spec, d.section, true, d.name);
    },
  });
  tree.setRoots(INTERFACE_SPECS.map(function (s) {
    return { name: s.label, path: s.id, icon: "📡", hasChildren: true,
             data: { kind: "spec", spec: s.id } };
  }));
  return host;
}


;
// -------------------------------------------------------------- content ---
// The content region is split: a fixed HEADER lives in the content-TOP region
// (breadcrumb + IOC/IE title + actions), the scrollable detail in the BODY.
function topShell(el) {
  el.classList.add("g-content-top");
  _els.contentTop = el;
  el.innerHTML = "";   // populated by showIoc; cleared when the IE view is active
  return el;
}

function contentShell(el) {
  el.classList.add("g-content");
  _els.content = el;
  if (window.ThreeGppIE) {
    ie = ThreeGppIE.create({
      api: api, esc: esc, getContent: function () { return el; },
      // deeplink: the IE controller reports each navigation so the page can
      // rewrite the URL hash + offer a copy-link affordance. The IE view keeps
      // its own header in the body; clear any stale NRM header in the top.
      onNavigate: function (spec, section, name, byName) {
        if (_els.contentTop) _els.contentTop.innerHTML = "";
        setDeeplink("ie", spec, byName ? name : section, byName);
      },
      deeplinkUrl: deeplinkUrl, copyDeeplink: copyDeeplink,
    });
    el.innerHTML = ie.panelHtml();
    ie.wire(el);
  } else {
    el.innerHTML = '<div class="empty">IE viewer failed to load.</div>';
  }
  return el;
}


;
// ------------------------------------------------- federated IE search ---
// Cross-spec IE lookup over the published per-spec IE .pylondb members (#7),
// via the 3gpp_message fed_search op (which proxies knowledge/federation).
async function renderFedSearch(host) {
  host.innerHTML =
    '<div class="g-bar" style="padding:8px">' +
      '<input id="fed-q" class="grow" placeholder="find an IE/message across all published specs…">' +
      '<button id="fed-go" class="primary">Search</button></div>' +
    '<div id="fed-results" class="g-list" style="padding:0 8px">' +
      '<div class="empty">Search the federated per-spec IE members. ' +
      'Publish a spec first with specs.ie_publish.</div></div>';
  var q = host.querySelector("#fed-q");
  var out = host.querySelector("#fed-results");
  async function run() {
    var query = q.value.trim();
    if (!query) { out.innerHTML = '<div class="empty">Enter a query.</div>'; return; }
    out.innerHTML = '<div class="empty">Searching…</div>';
    var r = await api("fed_search", { query: query, limit: 30 });
    if (!r || !r.ok) { out.innerHTML = '<div class="empty">' + esc((r && r._error) || "no federation / error") + '</div>'; return; }
    var rows = r.results || r.hits || [];
    if (!rows.length) { out.innerHTML = '<div class="empty">No matches for "' + esc(query) + '".</div>'; return; }
    out.innerHTML = rows.map(function (n) {
      var db = n.db || n.member || n.database || "";
      var title = n.title || n.name || n.key || "";
      var snip = n.snippet || n.content || "";
      return '<div class="g-searchrow">' +
        '<div class="g-row" style="cursor:default">' +
          '<span class="g-id">' + esc(db) + '</span>' +
          '<span class="g-main">' + esc(title) + '</span></div>' +
        (snip ? '<div class="g-snippet">' + esc(String(snip).slice(0, 300)) + '</div>' : '') + '</div>';
    }).join('');
  }
  host.querySelector("#fed-go").addEventListener("click", run);
  q.addEventListener("keydown", function (e) { if (e.key === "Enter") run(); });
}


;
// -------------------------------------------------------------- NRM tree --
// 28-series Network Resource Model: managed object classes (IOCs) in a
// containment tree; selecting one shows its attributes in the content area.
async function renderNrmTree(host) {
  host.classList.add("g-tree");
  host.innerHTML = '<div id="nrm-treehost" class="g-treehost"><div class="empty">loading NRM…</div></div>';
  var treeHost = host.querySelector("#nrm-treehost");
  if (!(window.AppUITree && AppUITree.create)) {
    treeHost.innerHTML = '<div class="empty">AppUITree unavailable</div>'; return;
  }
  var tree = AppUITree.create({
    route: false, // navigation.js owns ?nrm= navigation
    container: treeHost,
    storageKey: "3gpp-nrm:tree",
    onExpand: async function (node, cb) {
      var d = node && node.data; if (!d) { cb([]); return; }
      if (d.kind === "spec") {
        var roots = await nrmSpecRoots(d.spec);
        if (!roots.length) {
          cb([{ name: "(no NRM IOCs — spec not ingested yet?)", path: d.spec + "/none",
                icon: "⚠", hasChildren: false, data: { kind: "info" } }]);
          return;
        }
        cb(roots.map(function (n) { return nrmNode(d.spec, n, ""); }));
      } else if (d.kind === "ioc") {
        cb((d.children || []).map(function (c) { return nrmNode(d.spec, c, d.iocpath); }));
      } else { cb([]); }
    },
    onSelect: function (node) {
      var d = node && node.data; if (!d || d.kind !== "ioc") return;
      showIoc(d.spec, d.name, d.section, d.iocpath);
    },
  });
  tree.setRoots(NRM_SPECS.map(function (s) {
    return { name: s.label, path: s.id, icon: "🗂", hasChildren: true,
             data: { kind: "spec", spec: s.id } };
  }));
  _els.nrmTree = tree;
  // if a deep link was applied before the tree existed, reveal now.
  if (_pendingNrmReveal) { var pr = _pendingNrmReveal; _pendingNrmReveal = null; revealNrm(pr.spec, pr.iocpath); }
  return host;
}

// Auto-expand the NRM tree down to a deep-linked leaf, then highlight + scroll
// it into view, via the shared AppUITree.revealPath primitive. The NRM tree is
// lazy, so revealPath injects each level's children (from the in-memory spec
// tree) as it descends. `iocpath` is the containment path e.g.
// "ManagedElement/GNBDUFunction/RRMPolicyRatio" (no spec prefix).
var _pendingNrmReveal = null;
async function revealNrm(spec, iocpath) {
  var tree = _els.nrmTree;
  if (!tree) { _pendingNrmReveal = { spec: spec, iocpath: iocpath }; return; }
  var roots = await nrmSpecRoots(spec);
  if (!roots.length) return;
  // children-provider: find the ancestor node in the in-memory tree and return
  // its child nodes (shaped via nrmNode). ancestorPath is "<spec>" for level 0,
  // then "<spec>/<seg0>/…". We resolve against the roots by walking names.
  function _childrenAt(ancestorPath) {
    var rel = ancestorPath === spec ? "" : String(ancestorPath).slice(spec.length + 1);
    var segs = rel ? rel.split("/") : [];
    var level = roots, node = null, parentPath = "";
    for (var i = 0; i < segs.length; i++) {
      node = null;
      for (var j = 0; j < level.length; j++) { if (level[j].name === segs[i]) { node = level[j]; break; } }
      if (!node) return [];
      parentPath = parentPath ? parentPath + "/" + segs[i] : segs[i];
      level = node.children || [];
    }
    return level.map(function (c) { return nrmNode(spec, c, parentPath); });
  }
  var leafPath = spec + "/" + iocpath;
  await tree.revealPath(leafPath, { rootPath: spec, getChildren: _childrenAt });
}

function nrmNode(spec, n, parentPath) {
  var kids = n.children || [];
  var label = n.name + (n.attributes ? "  (" + n.attributes + " attrs)" : "");
  // iocpath is the CONTAINMENT path (e.g. GNBDUFunction/RRMPolicyRatio) so a
  // deep link / breadcrumb shows where the IOC sits, not just its bare name.
  var iocpath = (parentPath ? parentPath + "/" : "") + n.name;
  return { name: label, path: spec + "/" + iocpath, icon: kids.length ? "📦" : "🔧",
           hasChildren: kids.length > 0,
           data: { kind: "ioc", spec: spec, name: n.name, section: n.section,
                   iocpath: iocpath, children: kids } };
}

// Client-side cache of nrm.tree roots per spec (TODO #31): the whole-spec tree is
// immutable for the session, so re-expanding a spec node (or collapse→re-expand)
// reuses the fetched roots instead of re-calling nrm.tree. Keyed by spec id.
var _nrmTreeCache = {};
async function nrmSpecRoots(spec) {
  if (_nrmTreeCache[spec]) return _nrmTreeCache[spec];
  var r = await api("nrm.tree", { spec: spec });
  var roots = (r.ok && r.roots) || [];
  if (roots.length) _nrmTreeCache[spec] = roots;   // don't cache an empty/failed fetch
  return roots;
}


;
async function showIoc(spec, name, section, iocpath) {
  var det = _els.content && _els.content.querySelector("#ie-detail");
  if (!det) { // NRM tab may be active while content still shows the IE panel
    _els.content.innerHTML = '<div class="g-detail ie-detail" id="ie-detail"></div>';
    det = _els.content.querySelector("#ie-detail");
  }
  det.innerHTML = '<div class="empty">Loading ' + esc(name) + '…</div>';
  var r = await api("nrm.ioc", { spec: spec, name: name, section: section });
  if (!r.ok) {
    det.innerHTML = '<div class="empty">' + esc(r._error || "not found") + '</div>';
    if (_els.contentTop) _els.contentTop.innerHTML = "";
    return;
  }
  var d = r.ioc;
  _curNrm = { spec: spec, name: (d && d.name) || name, section: section || "", iocpath: iocpath || "" };  // AI context
  // 3GPP writes ABSTRACT base classes with a trailing underscore (RRMPolicy_);
  // show a clean name + an "abstract" tag so it doesn't look like a broken id,
  // and so it's clearly distinct from its concrete subclasses (RRMPolicyRatio).
  var isAbstract = /_$/.test(d.name);
  var pretty = isAbstract ? d.name.replace(/_+$/, "") : d.name;

  // HIERARCHICAL deep link + breadcrumb: prefer the containment path we arrived
  // through (GNBDUFunction/RRMPolicyRatio); else fall back to parent/name or the
  // bare name. The hash carries the full path so the link is shareable + shows
  // where the IOC lives.
  var parents = d.parents || (d.parent ? [d.parent] : []);
  var path = iocpath;
  if (!path) path = (parents.length ? parents[0] + "/" : "") + d.name;
  setDeeplink("nrm", spec, path);

  // ---- HEADER → content-TOP region (breadcrumb + title + actions) ----------
  var head = [];
  var segs = path.split("/");
  if (segs.length > 1) {
    var crumb = [];
    for (var i = 0; i < segs.length - 1; i++) {
      var anc = segs.slice(0, i + 1).join("/");
      crumb.push('<a class="ie-ioclink" data-ioc="' + esc(segs[i]) + '" data-path="' + esc(anc) + '">' +
                 esc(segs[i].replace(/_+$/, "")) + '</a>');
    }
    head.push('<div class="ie-crumb2">' + crumb.join(' <span class="ie-crumb-sep">›</span> ') +
             ' <span class="ie-crumb-sep">›</span> <b>' + esc(pretty) + '</b></div>');
  }
  head.push('<div class="ie-head"><span class="ie-kind ie-kind-ie">' + (isAbstract ? "ABSTRACT IOC" : "IOC") + '</span> ' +
    (d.section ? '<span class="g-id">' + esc(spec) + ' §' + esc(d.section) + '</span> ' : '<span class="g-id">' + esc(spec) + '</span> ') +
    '<b>' + esc(pretty) + '</b>' +
    (isAbstract ? ' <span class="ie-abstract" title="an abstract base class (3GPP underscore convention) — not instantiated directly; concrete subclasses inherit it">abstract base</span>' : '') +
    ' <a class="ie-link" title="Copy deep link" data-deeplink="1">🔗</a>' +
    ' <a class="ie-srclink" title="Open the original DOCX in the SysDoc viewer' +
    (d.section ? ' (chapter ' + esc(d.section) + ')' : '') + '" data-srcspec="' + esc(spec) + '"' +
    (d.section ? ' data-srcsec="' + esc(d.section) + '"' : '') + '>📄 open in viewer</a>' +
    '</div>');
  if (_els.contentTop) {
    _els.contentTop.innerHTML = head.join('');
    var tlk = _els.contentTop.querySelector("[data-deeplink]");
    if (tlk) tlk.addEventListener("click", function () { copyDeeplink(tlk); });
    _els.contentTop.querySelectorAll(".ie-ioclink").forEach(function (a) {
      a.addEventListener("click", function () {
        activateNrmTab();
        showIoc(spec, a.getAttribute("data-ioc"), null, a.getAttribute("data-path") || null);
      });
    });
    var slk = _els.contentTop.querySelector(".ie-srclink");
    if (slk) {
      // Make it a REAL href anchor (right-click / open-in-new-tab / middle-click
      // all work) by RESOLVING the deep link once and setting href+target. The
      // clause is resolved server-side from the combined doc's headings, so the
      // href carries find=<clause>. Until it resolves, a click handler does the
      // resolve-then-open so an early click still works.
      slk.setAttribute("target", "_blank");
      slk.setAttribute("rel", "noopener");
      resolveOriginalClauseLink(spec, d.section, d.name).then(function (url) {
        if (url && slk.isConnected) slk.setAttribute("href", url);
      });
      slk.addEventListener("click", function (ev) {
        // If the href is already resolved, let the browser open it natively.
        if (slk.getAttribute("href")) return;
        ev.preventDefault();
        openOriginalClause(spec, d.section, d.name);
      });
    }
  }

  // ---- DETAIL → content-BODY region (relations + attributes + crosslink) ---
  var out = [];
  // navigable class relations: each related IOC is a link that opens it.
  function _iocLinks(list, basePath) {
    return list.map(function (x) {
      var pAttr = basePath ? ' data-path="' + esc(basePath + "/" + x) + '"' : '';
      return '<a class="ie-ioclink" data-ioc="' + esc(x) + '"' + pAttr + '>' + esc(String(x).replace(/_+$/, "")) + '</a>';
    }).join(', ');
  }
  if (parents.length) out.push('<div class="ie-nav">▲ <span class="ie-navlabel">contained by</span> ' +
    _iocLinks(parents, "") +
    (d.multi_parent ? ' <span class="ie-navhint">(under ' + parents.length + ' parents)</span>' : '') + '</div>');
  if ((d.inherits || []).length) out.push('<div class="ie-nav">⊳ <span class="ie-navlabel">inherits</span> ' +
    _iocLinks(d.inherits, "") + '</div>');
  if ((d.contained || []).length) out.push('<div class="ie-nav">▼ <span class="ie-navlabel">contains</span> ' +
    _iocLinks(d.contained, path) + '</div>');

  var attrs = d.attributes || [];
  out.push('<div class="ie-h">Attributes <span class="ie-count">' + attrs.length + '</span>' +
    (attrs.length > 6 ? '<input class="ie-attr-filter" id="ie-attr-filter" placeholder="filter…">' : '') +
    '</div><div class="attr-tbl" id="ie-attrs">');
  attrs.forEach(function (a) {
    // LEFT column: the TYPE (with [range]/len appended) then each facet on its
    // own line — the vendor model tabular style (type / key / mandatory / …).
    var left = [];
    var typ = a.type || "";
    var typeline = typ;
    if (a.range) typeline += "[" + a.range + "]";
    else if (a.length) typeline += " len " + a.length;
    if (typeline) left.push('<span class="at-type">' + esc(typeline) + '</span>');
    else if (a.support) left.push('<span class="at-type">' + esc(a.support) + '</span>');
    if (a.units) left.push('<span class="at-facet">' + esc(a.units) + '</span>');
    if (a["default"] !== undefined && a["default"] !== "" && a["default"] !== null)
      left.push('<span class="at-facet">default ' + esc(a["default"]) + '</span>');
    if (a.key) left.push('<span class="at-facet">key</span>');
    if (a.mandatory) left.push('<span class="at-facet">mandatory</span>');
    if (a.readOnly) left.push('<span class="at-facet">readOnly</span>');
    if (!a.type && a.readable) left.push('<span class="at-facet">R:' + esc(a.readable) + (a.writable ? " W:" + esc(a.writable) : "") + '</span>');

    // RIGHT column: name (bold) + description, and the enum values as a line.
    var right = ['<div class="at-name">' + esc(a.name) + '</div>'];
    if (a.documentation) right.push('<div class="at-desc">' + esc(String(a.documentation)) + '</div>');
    if (a.enum && a.enum.length)
      right.push('<div class="at-enum"><span class="at-enum-k">allowed:</span> ' +
                 esc(a.enum.join(" · ")) + '</div>');

    var fk = esc((a.name + " " + typ + " " + (a.documentation || "")).toLowerCase());
    out.push('<div class="attr-tr" data-attr="' + fk + '">' +
      '<div class="attr-td-left">' + left.join('') + '</div>' +
      '<div class="attr-td-right">' + right.join('') + '</div>' +
    '</div>');
  });
  if (!attrs.length) out.push('<div class="empty">(no attributes parsed)</div>');
  out.push('</div>');
  out.push('<div class="ie-xlink" id="ie-xlink"></div>');   // cross-link slot (TODO #11)
  det.innerHTML = out.join('');
  det.scrollTop = 0;
  var lk = det.querySelector("[data-deeplink]");
  if (lk) lk.addEventListener("click", function () { copyDeeplink(lk); });
  // navigate the class graph: clicking a related IOC (crumb/relation) opens it.
  det.querySelectorAll(".ie-ioclink").forEach(function (a) {
    a.addEventListener("click", function () {
      activateNrmTab();
      showIoc(spec, a.getAttribute("data-ioc"), null, a.getAttribute("data-path") || null);
    });
  });
  wireAttrInteractions(det);
  renderNrmCrossLink(det, spec, d.name);
}

// Collapsible + searchable attribute rows within a MOC (TODO #9): a filter box
// narrows the attribute list live; rows with a long enum/description toggle open.
function wireAttrInteractions(det) {
  var tbl = det.querySelector("#ie-attrs");
  var filt = det.querySelector("#ie-attr-filter");
  if (filt && tbl) AppUIRowFilter.bind({
    input: filt, container: tbl, selector: ".attr-tr",
    text: function (row) { return row.getAttribute("data-attr") || ""; }
  });
}


// Show the vendor-model counterpart of a 3GPP NRM IOC (TODO #11): asks the
// sibling nrm.crosslink op (which resolves via the vendor model app) and, if linked,
// renders an "Also in vendor model" deep link into the MOM page. Degrades
// silently when there's no counterpart / MOM isn't installed.
async function renderNrmCrossLink(det, spec, name) {
  var slot = det.querySelector("#ie-xlink");
  if (!slot) return;
  var r = await api("nrm.crosslink", { name: name });
  if (!r || !r.ok || !r.linked || !r.deeplink) return;
  slot.innerHTML = '<div class="ie-nav">🔗 Also in ' + esc(r.target_label || "the vendor model") + ': ' +
    '<a href="' + esc(r.deeplink) + '"><b>' + esc(r.matched || name) + '</b></a>' +
    (r.confidence && r.confidence !== "exact" ? ' <span style="font-size:11px;color:var(--muted,#9da7b3)">(' + esc(r.confidence) + ')</span>' : '') +
    '</div>';
}

// Open the ORIGINAL clause's source document in the SysDoc (workspace) viewer.
// Resolves the spec's original document via knowledge/3gpp_spec.specs.source_url
// (cross-app HTTP op), then opens it in the document VIEWER in a new tab. When
// the IOC carries a clause number, source_url picks the part covering that
// chapter and opens its rendered preview (outline + search let the user jump
// within). When the IOC has NO clause number (e.g. a YANG/YAML-sourced class
// like RRMPolicyRatio that the prose IOC list doesn't carry a section for), we
// still make the link locate the chapter by passing the IOC NAME as the
// find-target — specs.source_url resolves the locator (IOC/class name) to its
// real CHAPTER NUMBER from the combined doc's headings and embeds find=<clause>.
// Only if it couldn't resolve a clause do we fall back to a keyword find.
// resolveOriginalClauseLink returns the ready deep-link URL (used to set the
// .ie-srclink href so it's a real anchor); openOriginalClause resolves+opens it
// (the click fallback before the href has resolved).
async function resolveOriginalClauseLink(spec, section, locator) {
  var url = "/v1/apps/" + encodeURIComponent("knowledge/3gpp_spec") + "/specs.source_url";
  var resp = await window.AppUIApi.requestResponse(
    url, { spec: spec, section: section || "", locator: locator || "" }, {
    method: "POST", timeout: null, headers: { "Content-Type": "application/json" },
    decode: function (r) { return r.json(); } });
  var d = resp && resp.data;
  if (!(d && d.ok && d.workspace_deeplink)) return "";
  var link = d.workspace_deeplink;
  // source_url embeds find=<clause> when it has (or resolved) a section. Only
  // when it still has none do we fall back to a keyword find on the locator
  // (lands on the first text usage — last resort).
  if (link.indexOf("find=") === -1) {
    var loc = (section && String(section)) || (locator && String(locator)) || "";
    if (loc) link += (link.indexOf("?") >= 0 ? "&" : "?") + "find=" + encodeURIComponent(loc);
  }
  return link;
}

async function openOriginalClause(spec, section, locator) {
  try {
    var link = await resolveOriginalClauseLink(spec, section, locator);
    if (link) { window.open(link, "_blank", "noopener"); return; }
    alert("Original document not found in the Spec workspace yet — acquire " + spec + " first (specs.acquire).");
  } catch (e) {
    alert("Could not resolve the original document: " + (e && e.message || e));
  }
}

// Copy the current deep link to the clipboard, with a brief confirm tick.
function copyDeeplink(el) {
  return AppUICopyButton.copy(el, deeplinkUrl(), {successText: "\u2713"});
}


;
// ----------------------------------------------------- deeplink routing ---
// ---------------------------------------------------- deeplink (AppUI) ---
// Uses AppUI's QUERY-param router (app.getRoute/setRoute) with SHORT ALIASES —
// the same mechanism the shared file-explorer uses for deep-linkable, refresh-
// surviving tree selection. One path-shaped param per view carries the whole
// tree path, so the URL IS the tree state:
//   ?nrm=28.541/GNBDUFunction/RRMPolicyRatio   (spec / containment path)
//   ?ie=38.413/9.2.1.1                         (spec / clause section)
//   ?ie=38.331/@RRCSetup                       (spec / @ASN.1-name)
// setRoute writes the alias (replace:true, silent — we drive the view directly);
// applyRoute reads it on load + popstate (wired via AppUIRouter's own listeners).
var _app = null;
var _applyingRoute = false;
var _router = null;         // dedicated AppUIRouter for the query-param deep link

function _ensureRouter() {
  if (_router || typeof AppUIRouter === "undefined" || !AppUIRouter.create) return _router;
  // short aliases so the address bar shows ?nrm= / ?ie=, not ?appui.<id>.nrm=
  try { if (AppUIRouter.alias) { AppUIRouter.alias(APP_ID, "nrm", "nrm"); AppUIRouter.alias(APP_ID, "ie", "ie"); } } catch (_e) {}
  _router = AppUIRouter.create(APP_ID, function () { applyRoute(); });
  return _router;
}

function setDeeplink(kind, spec, key, byName) {
  if (_applyingRoute) return;
  var r = _ensureRouter(); if (!r) return;
  // write ONE param for the active view, clear the other so the URL is unambiguous.
  if (kind === "nrm") {
    r.set("ie", "", { replace: true, silent: true });
    r.set("nrm", spec + "/" + key, { replace: true, silent: true });
  } else {
    r.set("nrm", "", { replace: true, silent: true });
    r.set("ie", spec + "/" + (byName ? "@" + key : key), { replace: true, silent: true });
  }
}

function deeplinkUrl() { return location.href; }

// Switch the LEFT sidebar to the NRM tab. AppUI ships two implementations with
// different tab-activation APIs (TODO #2): the shim exposes app.activateLeftTab,
// the modern shell exposes app.activateSidebarTab('left', id) and app.sidebars.
// activate('left', id). Call whichever exists so a ?nrm= deep link actually
// reveals the NRM tree instead of silently no-opping.
function activateNrmTab() {
  if (!_app) return;
  try {
    if (typeof _app.activateSidebarTab === "function") { _app.activateSidebarTab("left", "nrm"); return; }
    if (_app.sidebars && typeof _app.sidebars.activate === "function") { _app.sidebars.activate("left", "nrm"); return; }
    if (typeof _app.activateLeftTab === "function") { _app.activateLeftTab("nrm"); return; }
  } catch (_e) {}
}

async function applyRoute() {
  var r = _ensureRouter(); if (!r) return;
  var nrm = r.get("nrm");
  var ie_ = r.get("ie");
  if (!nrm && !ie_) return;
  _applyingRoute = true;
  try {
    if (nrm) {
      // nrm = "<spec>/<containment path>", e.g. 28.541/GNBDUFunction/RRMPolicyRatio
      var np = String(nrm).split("/");
      var nspec = np.shift();
      var iocpath = np.join("/");
      var leaf = np.length ? np[np.length - 1] : "";
      activateNrmTab();
      if (nspec && leaf) {
        revealNrm(nspec, iocpath);                 // auto-expand + highlight + scroll the tree
        await showIoc(nspec, leaf, null, iocpath);  // open the detail
      }
    } else if (ie_) {
      // ie = "<spec>/<section>" or "<spec>/@<asn1 name>"
      var ip = String(ie_).split("/");
      var ispec = ip.shift();
      var rest = ip.join("/");
      var sel = _els.content && _els.content.querySelector("#ie-spec");
      if (sel) sel.value = ispec;
      if (ie) {
        if (rest.charAt(0) === "@" && ie.openByName) await ie.openByName(ispec, rest.slice(1));
        else if (rest && ie.openSection) await ie.openSection(ispec, rest, true);
      }
    }
  } finally {
    _applyingRoute = false;
  }
}

