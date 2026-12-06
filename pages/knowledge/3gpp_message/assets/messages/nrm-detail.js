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

