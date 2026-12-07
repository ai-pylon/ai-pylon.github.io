// fpt-view — lazy feature (WORKSPACE_IMPROVEMENTS_NEXT #4 code-split).
// The FPT item RENDER group (renderFptItem + _renderFptItemUncached + the
// estimates/extra-fields appenders + the hierarchy-button wiring + the item
// fetch/save/dialog) was ~632 lines eager in src/42_source_fpt*.js, parsed at
// page load even though it only runs when an FPT .json is previewed or the Code
// & Trackers dialog renders an FPT payload. It now loads ON FIRST USE via
// AppUILazyFeature. The thin entry points stay in src/42_source_fpt.js; the
// SYNC-RETURN program picker (_createFptProgramPicker) stays EAGER (it's built
// synchronously during the Code & Trackers dialog and its return object is used
// immediately — it cannot be behind an awaited lazy feature).
//
// All closure helpers the bodies need are INJECTED here (the single-IIFE scope
// doesn't cross the module boundary): esc / jget / status / _fptItemUrl /
// _dlgOpen / _saveToWorkspace / _suggestName. Everything the family calls
// internally (renderFptItem -> estimates/fields appenders -> the hierarchy
// buttons -> openItemDialog/fetchAndSave -> fetchItem) stays WITHIN this module,
// so the move is self-consistent. Build/check/precommit cover the artifact; bump
// the feature URL version (fpt-view.js?v=N) when the output changes.
//
// WORKSPACE_IMPROVEMENTS_NEXT2 #4: the two PURE appenders (_appendFptEstimates +
// _appendFptExtraFields, ~13.6 KB) used to sit EAGER in src/42_source_fpt_-
// estimates.js + _fields.js and were injected into this factory via deps. They
// only ever run from _renderFptItemUncached, so they moved HERE as module-level
// functions (they take ALL their inputs as args — it/H/esc/_sec/... — so no
// closure capture is needed) and the deps injection is gone. Net effect: those
// ~13.6 KB no longer parse at page load; they ship inside this lazy artifact and
// parse only on first FPT render.

// FPT effort estimates and competence-area/phase pivot presentation.
function _appendFptEstimates({it, H, _sec, _td, _tstyle, row, esc}) {
  // Estimate
  var est = it.estimateF1RealHours;
  var estVal = (est && typeof est === "object") ? est.value : est;
  if (estVal != null || it.estimateTshirtSize != null) {
    H.push('<div style="' + _sec + '">Estimate</div>');
    H.push('<table style="' + _tstyle + '">');
    if (estVal != null) H.push(row(["F1 Real Hours (total)", estVal]));
    if (it.estimateTshirtSize != null) H.push(row(["T-shirt size", it.estimateTshirtSize]));
    if (it.estimateComments) H.push(row(["Comments", String(it.estimateComments).replace(/<[^>]+>/g, " ").trim()]));
    H.push("</table>");
  }

  // Competence Area Estimates breakdown (from estimatesBreakdown rows).
  var bk = it.estimatesBreakdown;
  if (Array.isArray(bk) && bk.length) {
    // AUTHORITATIVE nesting from /api/CompetenceAreas' parentCompetenceAreaId:
    // build child-area-name -> parent-area-name from the rows themselves (each
    // row carries its competenceAreaId + parentCompetenceAreaId). Falls back to
    // empty (flat) when parent info is absent.
    var _idToName = Object.create(null);
    bk.forEach(function (r) { if (r.competenceAreaId != null) _idToName[r.competenceAreaId] = r.competenceArea; });
    var _childOf = Object.create(null);
    bk.forEach(function (r) {
      if (r.competenceAreaId != null && r.parentCompetenceAreaId != null && _idToName[r.parentCompetenceAreaId]) {
        _childOf[r.competenceArea] = _idToName[r.parentCompetenceAreaId];
      }
    });
    // Pivot: area -> {phaseLabel -> value}, preserving first-seen area order,
    // and collect the set of phases actually present (as columns). The
    // null-area rows are the Total.
    var areas = Object.create(null), areaOrder = [], phases = [], phaseSeen = Object.create(null), totalByPhase = Object.create(null);
    bk.forEach(function (r) {
      var ph = r.phase || ("Phase " + r.phaseId);
      if (!phaseSeen[ph]) { phaseSeen[ph] = true; phases.push(ph); }
      if (r.competenceAreaId == null) {
        if (r.value != null) totalByPhase[ph] = r.value;
        return;
      }
      var a = r.competenceArea || ("area " + r.competenceAreaId);
      if (!(a in areas)) { areas[a] = { cells: Object.create(null), calc: false }; areaOrder.push(a); }
      if (r.value != null) areas[a].cells[ph] = r.value;
      if (r.calculated) areas[a].calc = true;
    });
    // Drop phases that have NO values anywhere (all-empty columns) to avoid a
    // wall of dashes — but keep at least the phases that carry data.
    var usefulPhases = phases.filter(function (ph) {
      if (totalByPhase[ph] != null) return true;
      return areaOrder.some(function (a) { return areas[a].cells[ph] != null; });
    });
    if (!usefulPhases.length) usefulPhases = phases;
    if (areaOrder.length) {
      // Order areas so children sit directly under their parent.
      var ordered = [];
      areaOrder.forEach(function (a) {
        if (_childOf[a]) return;                 // children placed under parents
        ordered.push(a);
        areaOrder.forEach(function (c) { if (_childOf[c] === a) ordered.push(c); });
      });
      areaOrder.forEach(function (a) { if (ordered.indexOf(a) < 0) ordered.push(a); });

      H.push('<div style="' + _sec + '">Competence Area Estimates · Real Hours</div>');
      H.push('<table style="' + _tstyle + '">');
      H.push(row(["Competence Area"].concat(usefulPhases), true));
      ordered.forEach(function (a) {
        var isChild = !!_childOf[a];
        var hasKids = ordered.some(function (c) { return _childOf[c] === a; });
        var indent = isChild ? "padding-left:30px;color:var(--text-muted,#cbd0d6);" : "";
        var label = isChild ? ("└ " + a) : (hasKids ? ("▾ " + a) : a);
        var labelStyle = _td + ";" + indent + (hasKids ? "font-weight:600;" : "");
        var cells = ['<td style="' + labelStyle + '">' + esc(label) + "</td>"];
        usefulPhases.forEach(function (ph) {
          var v = areas[a].cells[ph];
          cells.push('<td style="' + _td + '">' + (v == null ? "—" : esc(String(v))) + "</td>");
        });
        H.push("<tr>" + cells.join("") + "</tr>");
      });
      // Total row
      var tcells = ['<td style="' + _td + ';font-weight:600">Total</td>'];
      usefulPhases.forEach(function (ph) {
        var v = totalByPhase[ph];
        tcells.push('<td style="' + _td + ';font-weight:600">' + (v == null ? "—" : esc(String(v))) + "</td>");
      });
      H.push("<tr>" + tcells.join("") + "</tr>");
      H.push("</table>");
      H.push('<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin:-6px 0 8px">▾ = rollup (sum of its ↳ children)</div>');
    }
  }

}

// FPT extended fields: labels, value formatting and collapsed domain tables.
function _appendFptExtraFields({it, H, esc, _sec, _tstyle}) {
  // OTHER FIELDS: everything NOT already in the formatted sections — rendered
  // the way the FPT UI presents them: humanized labels, list/dict values shown
  // by their human name (not raw JSON), source/reference links clickable, HTML
  // stripped. Redundant internal "<x>Id" duplicates are hidden when "<x>"
  // (the human value) is also present.
  var _shown = {
    itemName: 1, mainReqIdentity: 1, id: 1, backlogItemType: 1, parents: 1, children: 1,
    dependents: 1, dependentOn: 1, relatedRequirements: 1, testUserStories: 1,
    program: 1, subProgram: 1, tribe: 1, requirementArea: 1, valueStreamType: 1,
    kanbanPhase: 1, kanbanStatus: 1, fStatus: 1, studyResponsible: 1, oaResponsible: 1,
    tmResponsible: 1, oaReadyDate: 1, oaNextDate: 1, lastChanged: 1,
    estimateF1RealHours: 1, estimateTshirtSize: 1, estimateComments: 1,
    estimatesBreakdown: 1, requirementText: 1,
    // rendered above as rich-text sections / badges / milestones / FFI
    definitionOfDone: 1, developmentComment: 1, kanbanNote: 1, ffiComment: 1, releaseComment: 1,
    cpiStatus: 1, ffiStatus: 1, priority: 1, checkpointsPassed: 1, checkpoints: 1,
    f1Date: 1, f2Date: 1, f3Date: 1, fgDate: 1, fxDate: 1, faDate: 1, fdDate: 1,
    ffiCategory: 1, ffiCustomer: 1, ffiSoftwareUsed: 1, ffiPlannedStartDate: 1, ffiPlannedRelease: 1,
    // rendered in the Network Operators / Customers section
    interestedCustomers: 1, customerCommitments: 1, customerCommunication: 1
  };
  function _humanLabel(k) {
    return String(k)
      .replace(/Id$/, "")                          // drop trailing Id
      .replace(/([a-z\d])([A-Z])/g, "$1 $2")       // camelCase → spaced
      .replace(/^./, function (c) { return c.toUpperCase(); });
  }
  function _nameOf(o) {
    if (o == null) return "";
    if (typeof o !== "object") return String(o);
    return o.name || o.productName || o.sourceName || o.checkpointPassedName ||
           o.releaseName || o.tagName || o.title || o.signum || JSON.stringify(o);
  }
  function _fieldValueHtml(k, v) {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "—";
    // source/reference lists with URLs → clickable
    if (Array.isArray(v) && v.length && typeof v[0] === "object" && (v[0].sourceRecordUrl || v[0].url)) {
      return v.map(function (o) {
        var u = o.sourceRecordUrl || o.url, nm = _nameOf(o) || u;
        return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener" style="color:var(--accent,#7aa2f7)">' + esc(nm) + "</a>" : esc(nm);
      }).join(", ");
    }
    if (Array.isArray(v)) return esc(v.map(_nameOf).filter(Boolean).join(", ")) || "—";
    if (typeof v === "object") return esc(_nameOf(v));
    if (typeof v === "boolean") return v ? "Yes" : "No";
    var s = String(v);
    if (/<[a-z][\s\S]*>/i.test(s)) s = s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();  // strip HTML
    return esc(s.slice(0, 600));
  }
  // Hide "<x>Id" when "<x>" exists on the item (human value already shown).
  var others = Object.keys(it).filter(function (k) {
    if (Object.hasOwn(_shown, k)) return false;
    var base = k.replace(/Id$/, "");
    if (/Id$/.test(k) && base !== k && (base in it)) return false;   // redundant id
    return true;
  });
  // GROUPING — organize the remaining fields into FPT-UI-style sections
  // (derived from the real item field set). Any field not mapped below falls
  // into "Additional fields" so nothing is ever hidden.
  var _groups = [
    ["Descriptions & Comments", ["rationale", "background", "definitionOfDone", "requirementText2",
      "developmentComment", "pmComment", "releaseComment", "ffiComment", "impediments",
      "commercialDescription", "customerComment", "oneRanDivergence", "kanbanNote",
      "nirChapterHeading", "developmentStatus"]],
    ["Status", ["testAnalysisStatus", "svStatus", "luStatus", "cpiStatus", "ffiStatus",
      "releaseStatus", "jiraStatus", "roadmapVisibility", "commercialCommitmentLevel",
      "svImpact", "luImpact", "featureParity"]],
    ["Dates & Milestones", ["f0Date", "f1Date", "f2Date", "f3Date", "faDate", "fxDate", "fdDate",
      "fgDate", "studyReadyDate", "studyNextDate", "studyStarted", "tcfHeld", "readyForSV",
      "svStartedDate", "svCompletedDate", "luStartedDate", "luCompletedDate", "toolsReadyDate",
      "toolsCompletionDate", "readyForIodtDate", "restrictionLiftedDate", "ffiPlannedStartDate",
      "ffiApprovalDate", "checkpointsPassed"]],
    ["Estimates (hours)", ["estimateF0RealHours", "estimateF2RealHours", "estimateF3RealHours",
      "estimateF4RealHours"]],
    ["Releases", ["releases", "pmRequestedReleases", "faMainTrackReleases", "fxMainTrackReleases",
      "strategicReleases", "customerCommittedReleases", "subRelease", "restrictionLiftedSw",
      "ffiSoftwareUsed", "ffiPlannedRelease"]],
    ["Products & Interfaces", ["products", "affectedProducts", "productComponents", "swDeliveryProducts",
      "radioInterfaces", "radioGroups", "ranComputeGroups", "nrDeployment", "functionalGroup",
      "affectedDevopsPhases", "testAreas"]],
    ["Commercial & Roadmap", ["commercialFeatures", "valuePackages", "interestedCustomers",
      "customerCommitments", "engagementCustomers", "customerCommunication", "customerCommittedReleases",
      "marketOfferings", "businessPriority", "roadmapValuePackage", "roadmapFeatureName",
      "roadmapAreas", "businessAreaInvestmentBucket", "solutionAreaInvestmentBucket", "segment"]],
    ["People", ["fpSpm", "fpSpmOld", "watchers", "itemContact", "supportingLineManager", "cpiWriter",
      "toolsContact", "piSpoc", "ivcContact", "stakeholders", "systemFeatureSupport", "reviewTeam",
      "approvedByTc", "ffiTc", "firstCreatedBy", "editedBy", "teams", "visibleTo"]],
    ["References & Links", ["studyResultReference", "oaResultReference", "otarReference", "preOtarReference",
      "dtarReference", "itarReference", "fChecklist", "featurePresentation", "featurePresentationRecording",
      "otherLinks", "testReportReference", "demoDescriptionReference", "ffiReport", "piScopeSheet",
      "oaStudyRequestReference", "sources", "inventionNumbers"]],
    ["Classification", ["configurationProfile", "identityDomain", "tags", "categories",
      "ffiCategory", "piActivityType", "estimatedGain", "svLuTestTools"]],
    ["Flags & Meta", ["confidential", "createInSource", "aggregateDataFromChildren", "priority",
      "createdAt", "fromDatetime"]]
  ];
  if (others.length) {
    var _placed = Object.create(null), anyGroupOpen = false;
    var _renderGroupTable = function (title, keys) {
      var present = keys.filter(function (k) { return others.indexOf(k) >= 0 && !_placed[k]; });
      if (!present.length) return;
      present.forEach(function (k) { _placed[k] = 1; });
      // [7] Lazy/deferred layout: wrap each "Other fields" group in a collapsed
      // <details> so a very large item doesn't pay the full table layout/paint
      // up front — the browser only renders a group's rows when it's expanded.
      // (Top formatted sections above stay always-open; only these lower-value
      // grouped tables collapse.) open the first group for discoverability.
      var _open = (anyGroupOpen ? "" : " open");
      anyGroupOpen = true;
      H.push('<details' + _open + ' style="margin:2px 0">');
      H.push('<summary style="' + _sec + ';cursor:pointer;list-style:revert">' + esc(title) + " (" + present.length + ")</summary>");
      H.push('<table style="' + _tstyle + '"><tbody>');
      present.forEach(function (k) {
        H.push('<tr><th style="text-align:left;padding:3px 12px 3px 0;color:var(--text-muted,#64748b);white-space:nowrap;vertical-align:top;font-weight:400">' +
          esc(_humanLabel(k)) + '</th><td style="padding:3px 0;word-break:break-word;font-size:12px">' + _fieldValueHtml(k, it[k]) + "</td></tr>");
      });
      H.push("</tbody></table></details>");
    };
    _groups.forEach(function (g) { _renderGroupTable(g[0], g[1]); });
    // Anything not mapped → Additional fields (alphabetical) so nothing is lost.
    var leftover = others.filter(function (k) { return !_placed[k]; })
      .sort(function (a, b) { return _humanLabel(a).localeCompare(_humanLabel(b)); });
    if (leftover.length) _renderGroupTable("Additional fields", leftover);
  }
}

export function createFptView(deps) {
  var esc = deps.esc, jget = deps.jget, status = deps.status,
      _fptItemUrl = deps._fptItemUrl, _dlgOpen = deps._dlgOpen,
      _saveToWorkspace = deps._saveToWorkspace, _suggestName = deps._suggestName;

  var _fptHtmlCache = {};          // hash -> html
  var _fptHtmlOrder = [];          // insertion order for a simple LRU cap
  var _FPT_HTML_CACHE_MAX = 32;
  function _fptItemHash(it) {
    var s;
    try { s = JSON.stringify(it); } catch (e) { return null; }
    var h = 5381;
    for (var i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
    return "h" + (h >>> 0) + "_" + s.length;
  }
  function renderFptItem(it) {
    var key = _fptItemHash(it);
    if (key && _fptHtmlCache[key] !== undefined) return _fptHtmlCache[key];
    var html = _renderFptItemUncached(it);
    if (key) {
      _fptHtmlCache[key] = html;
      _fptHtmlOrder.push(key);
      while (_fptHtmlOrder.length > _FPT_HTML_CACHE_MAX) {
        var old = _fptHtmlOrder.shift();
        if (old !== key) delete _fptHtmlCache[old];
      }
    }
    return html;
  }

  // NEXT2 #4: _appendFptEstimates / _appendFptExtraFields are now MODULE-LEVEL
  // pure functions defined above (no longer injected via deps) — _renderFpt-
  // ItemUncached calls them directly via module-scope closure.

  function _renderFptItemUncached(it) {
    if (!it || typeof it !== "object") return "";
    var H = [];
    var _tstyle = "width:100%;border-collapse:collapse;font-size:12px;margin:2px 0 12px";
    var _th = "text-align:left;padding:4px 8px;border-bottom:1px solid var(--border,#3f4147);color:var(--text-muted,#9aa0a6);white-space:nowrap";
    var _td = "padding:4px 8px;border-bottom:1px solid var(--border,#2a2c31);vertical-align:top";
    var _sec = "margin:10px 0 4px;font-size:12px;font-weight:600;color:var(--accent,#7aa2f7)";
    function row(cells, head) {
      var tag = head ? "th" : "td", st = head ? _th : _td;
      return "<tr>" + cells.map(function (c) { return "<" + tag + ' style="' + st + '">' + (c == null ? "" : esc(String(c))) + "</" + tag + ">"; }).join("") + "</tr>";
    }
    function _fptRich(h) {
      var s = String(h == null ? "" : h);
      if (!/[<&]/.test(s)) return esc(s);
      s = s.replace(/<\s*(script|style|iframe|object|embed)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, "");
      s = s.replace(/<\s*(script|style|iframe|object|embed)\b[^>]*>/gi, "");
      s = s.replace(/\son\w+\s*=\s*"[^"]*"/gi, "").replace(/\son\w+\s*=\s*'[^']*'/gi, "").replace(/\son\w+\s*=\s*[^\s>]+/gi, "");
      s = s.replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'>\s]*/gi, "$1=$2#");
      s = s.replace(/font-size\s*:\s*[^;"']+/gi, "font-size:inherit");
      return s;
    }
    function _richSection(title, h) {
      var v = (h == null) ? "" : String(h);
      if (!v || !v.replace(/<[^>]+>/g, "").trim()) return "";
      return '<div style="' + _sec + '">' + esc(title) + "</div>" +
        '<div class="fpt-rich" style="font-size:12px;line-height:1.55;word-break:break-word;' +
        'max-width:100%;overflow-x:auto;color:var(--text-primary,#e3e5e8)">' + _fptRich(v) + "</div>";
    }
    function _badge(label, val, tone) {
      if (val == null || val === "") return "";
      var bg = tone === "ok" ? "rgba(67,181,129,.16)" : tone === "warn" ? "rgba(250,166,26,.16)" : "var(--accent-bg,rgba(79,195,247,.12))";
      var fg = tone === "ok" ? "var(--color-success,#43b581)" : tone === "warn" ? "var(--color-warning,#faa61a)" : "var(--text-primary,#e3e5e8)";
      return '<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;border-radius:12px;padding:2px 9px;' +
        'background:' + bg + ';border:1px solid var(--border,#3f4147)"><span style="color:var(--text-dim,#6b7280)">' +
        esc(label) + '</span> <b style="color:' + fg + '">' + esc(String(val)) + '</b></span>';
    }
    H.push('<div style="font-size:14px;font-weight:600;margin-bottom:2px">' + esc(it.itemName || "(no name)") + "</div>");
    var _fptHref = it.id ? _fptItemUrl(it) : null;
    H.push('<div style="font-size:12px;color:var(--text-muted,#9aa0a6);margin-bottom:8px">' +
      esc(it.mainReqIdentity || ("id " + (it.id || ""))) + " · " + esc(it.backlogItemType || "") +
      (_fptHref ? ' · <a href="' + esc(_fptHref) + '" target="_blank" rel="noopener" ' +
        'style="color:var(--accent,#7aa2f7)" title="Open on the FPT site">↗ Open in FPT</a>' : "") +
      "</div>");
    (function () {
      var chips = [
        _badge("F Status", it.fStatus, "ok"), _badge("Kanban", it.kanbanStatus || it.kanbanPhase, "ok"),
        _badge("CPI", it.cpiStatus, (it.cpiStatus === "On Track" ? "ok" : "warn")),
        _badge("FFI", it.ffiStatus, (it.ffiStatus === "Concluded" ? "ok" : "")),
        _badge("Priority", it.priority), _badge("Value Stream", it.valueStreamType)
      ].filter(Boolean);
      if (chips.length) H.push('<div style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px">' + chips.join("") + '</div>');
    })();
    (function () {
      var ms = [["F1", it.f1Date], ["F2", it.f2Date], ["F3", it.f3Date], ["FG", it.fgDate],
        ["FX", it.fxDate], ["FA", it.faDate], ["FD", it.fdDate]].filter(function (m) { return m[1]; });
      if (!ms.length) return;
      H.push('<div style="' + _sec + '">Milestones</div>');
      H.push('<div style="display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 10px">' +
        ms.map(function (m) {
          return '<span style="display:inline-flex;flex-direction:column;align-items:center;gap:1px;font-size:10px;' +
            'border:1px solid var(--border,#3f4147);border-radius:6px;padding:3px 10px;min-width:54px">' +
            '<b style="font-size:11px;color:var(--accent,#7aa2f7)">' + esc(m[0]) + '</b>' +
            '<span style="color:var(--text-muted,#9aa0a6)">' + esc(String(m[1]).slice(0, 10)) + '</span></span>';
        }).join("") + '</div>');
    })();
    function hierTable(title, refs) {
      if (!Array.isArray(refs) || !refs.length) return "";
      var h = ['<div style="' + _sec + '">' + esc(title) + "</div>",
        '<table style="' + _tstyle + '">',
        row(["Item ID", "Program", "Name", "Item Type", "F Status", "Status", ""], true)];
      refs.forEach(function (r) {
        var aid = r.activityId != null ? String(r.activityId) : "";
        var act = aid
          ? ('<button class="fpt-hier-save ai-btn" data-id="' + esc(aid) + '" ' +
             'style="font-size:11px;padding:1px 6px" title="Fetch &amp; save this item to your workspace folder">💾</button> ' +
             '<button class="fpt-hier-open ai-btn" data-id="' + esc(aid) + '" ' +
             'style="font-size:11px;padding:1px 6px" title="Open this item">↗</button>')
          : "";
        h.push("<tr>" +
          ['<td style="' + _td + '">' + esc(r.mainReqIdentity || "") + "</td>",
           '<td style="' + _td + '">' + esc(r.program || "") + "</td>",
           '<td style="' + _td + '">' + esc(r.itemName || "") + "</td>",
           '<td style="' + _td + '">' + esc(r.backlogItemType || "") + "</td>",
           '<td style="' + _td + '">' + esc(r.fStatus || "") + "</td>",
           '<td style="' + _td + '">' + esc(r.kanbanStatus || "") + "</td>",
           '<td style="' + _td + ';white-space:nowrap">' + act + "</td>"].join("") +
          "</tr>");
      });
      h.push("</table>");
      return h.join("");
    }
    var hier = hierTable("Parent Items", it.parents) + hierTable("Child Items", it.children) +
      hierTable("Dependents", it.dependents) + hierTable("Depends On", it.dependentOn) +
      hierTable("Related Requirements", it.relatedRequirements) +
      hierTable("Test User Stories", it.testUserStories);
    if (hier) { H.push('<div style="' + _sec + '">Item Hierarchy</div>'); H.push(hier); }
    var fields = [
      ["Program", it.program], ["Sub-program", it.subProgram], ["Tribe", it.tribe],
      ["Requirement Area", it.requirementArea], ["Value Stream", it.valueStreamType],
      ["Kanban Phase", it.kanbanPhase], ["Kanban Status", it.kanbanStatus], ["F Status", it.fStatus],
      ["Study Responsible", it.studyResponsible], ["OA Responsible", it.oaResponsible],
      ["TM Responsible", it.tmResponsible],
      ["OA Ready", it.oaReadyDate], ["OA Next", it.oaNextDate], ["Last Changed", it.lastChanged],
    ].filter(function (p) { return p[1] != null && p[1] !== ""; });
    if (fields.length) {
      H.push('<div style="' + _sec + '">Details</div>');
      H.push('<table style="' + _tstyle + '">');
      fields.forEach(function (p) { H.push(row([p[0], p[1]])); });
      H.push("</table>");
    }
    (function () {
      var people = [];
      function _add(label, v) {
        if (v == null || v === "") return;
        (Array.isArray(v) ? v : [v]).forEach(function (one) {
          var nm = (one && typeof one === "object") ? (one.name || one.displayName || one.signum || one.id) : one;
          if (nm) people.push({ role: label, name: String(nm) });
        });
      }
      _add("Study", it.studyResponsible); _add("OA", it.oaResponsible); _add("TM", it.tmResponsible);
      _add("PO", it.productOwner); _add("Watcher", it.watchers); _add("SPM", it.fpSpm);
      if (people.length) {
        H.push('<div style="' + _sec + '">People</div>');
        H.push('<div style="display:flex;flex-wrap:wrap;gap:5px;padding:4px 0">' +
          people.map(function (p) {
            return '<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;' +
              'background:var(--accent-bg,rgba(79,195,247,.12));border:1px solid var(--border,#3f4147);' +
              'border-radius:12px;padding:1px 8px"><span style="color:var(--text-dim,#6b7280)">' +
              esc(p.role) + '</span> ' + esc(p.name) + '</span>';
          }).join("") + '</div>');
      }
    })();
    (function () {
      var cps = it.checkpointsPassed || it.checkpoints;
      if (!Array.isArray(cps) || !cps.length) return;
      H.push('<div style="' + _sec + '">Checkpoints</div>');
      H.push('<div style="display:flex;flex-wrap:wrap;gap:4px;padding:4px 0">' +
        cps.map(function (c) {
          var nm = (c && typeof c === "object") ? (c.name || c.checkpoint || c.id) : c;
          var passed = (c && typeof c === "object") ? (c.passed !== false && (c.passedDate || c.passed)) : true;
          var when = (c && typeof c === "object") ? (c.passedDate || c.date || "") : "";
          return '<span style="display:inline-flex;align-items:center;gap:3px;font-size:11px;' +
            'border-radius:4px;padding:1px 7px;' +
            (passed ? 'background:rgba(67,181,129,.15);color:var(--color-success,#43b581)'
                    : 'background:var(--bg-hover,#2a2c31);color:var(--text-muted,#9aa0a6)') + '">' +
            (passed ? "\u2713 " : "\u25cb ") + esc(String(nm || "")) +
            (when ? ' <span style="color:var(--text-dim,#6b7280)">' + esc(String(when).slice(0, 10)) + '</span>' : "") +
            '</span>';
        }).join("") + '</div>');
    })();
    _appendFptEstimates({it: it, H: H, _sec: _sec, _td: _td, _tstyle: _tstyle, row: row, esc: esc});
    H.push(_richSection("Requirement", it.requirementText));
    H.push(_richSection("Definition of Done", it.definitionOfDone));
    H.push(_richSection("Development Comment", it.developmentComment));
    H.push(_richSection("Kanban Note", it.kanbanNote));
    H.push(_richSection("FFI Comment", it.ffiComment));
    H.push(_richSection("Release Comment", it.releaseComment));
    (function () {
      var ffi = [["Status", it.ffiStatus], ["Category", it.ffiCategory], ["Customer", it.ffiCustomer],
        ["Software", it.ffiSoftwareUsed], ["Planned start", it.ffiPlannedStartDate],
        ["Planned release", it.ffiPlannedRelease]].filter(function (p) { return p[1] != null && p[1] !== ""; });
      if (!ffi.length) return;
      H.push('<div style="' + _sec + '">Field Feedback (FFI)</div>');
      H.push('<table style="' + _tstyle + '">');
      ffi.forEach(function (p) { H.push(row([p[0], p[1]])); });
      H.push("</table>");
    })();
    (function () {
      var ic = Array.isArray(it.interestedCustomers) ? it.interestedCustomers : [];
      var cc = Array.isArray(it.customerCommitments) ? it.customerCommitments : [];
      if (!ic.length && !cc.length && !it.customerCommunication) return;
      function _custName(c) {
        if (!c || typeof c !== "object") return String(c || "");
        return c.customerName || (c.customer && c.customer.name) || c.name || "";
      }
      var byName = {}, order = [];
      ic.forEach(function (c) {
        var nm = _custName(c); if (!nm) return;
        if (!(nm in byName)) { byName[nm] = { name: nm }; order.push(nm); }
        byName[nm].interested = true;
        byName[nm].priority = c.customerPriority || byName[nm].priority;
        byName[nm].neededBy = (c.neededByRelease && c.neededByRelease.name) || byName[nm].neededBy;
        if (c.comments) byName[nm].comments = c.comments;
      });
      cc.forEach(function (c) {
        var nm = _custName(c); if (!nm) return;
        if (!(nm in byName)) { byName[nm] = { name: nm }; order.push(nm); }
        byName[nm].committed = (c.customerCommitmentType && c.customerCommitmentType.name) || "Committed";
      });
      H.push('<div style="' + _sec + '">Network Operators / Customers</div>');
      H.push('<table style="' + _tstyle + '">');
      H.push(row(["Operator", "Interested", "Committed", "Priority", "Needed By", "Comments"], true));
      order.forEach(function (nm) {
        var o = byName[nm];
        H.push(row([o.name, o.interested ? "✓" : "", o.committed || "", o.priority || "",
                    o.neededBy || "", o.comments || ""]));
      });
      H.push("</table>");
      if (it.customerCommunication) H.push(_richSection("Customer Communication", it.customerCommunication));
    })();
    _appendFptExtraFields({it: it, H: H, esc: esc, _sec: _sec, _tstyle: _tstyle});
    return H.join("");
  }

  function fetchItem(idOrPath, cb, force) {
    jget("/v1/ws/code/fetch?svc=fpt&path=" + encodeURIComponent(String(idOrPath)) +
         (force ? "&refresh=1" : "")).then(function (r) {
      var j = r.j || {};
      cb(j.ok ? (j.json || null) : null, j.ok ? null : (j.error || ("HTTP " + r.status)));
    }).catch(function (e) { cb(null, e.message); });
  }

  function openItemDialog(idOrPath) {
    _dlgOpen({
      title: "FPT · " + String(idOrPath), width: 640,
      render: function (body) {
        body.innerHTML =
          '<div id="fid-stat" class="ws-hint" style="margin-bottom:6px">loading…</div>' +
          '<button id="fid-save" class="ai-btn" style="display:none;margin:0 0 8px" title="Save this item to your workspace folder">💾 Save to folder</button>' +
          '<button id="fid-toggle" class="ai-btn" style="display:none;margin:0 0 8px 6px">⇆ Raw</button>' +
          '<div id="fid-fmt" style="max-height:420px;overflow:auto"></div>' +
          '<pre id="fid-raw" style="display:none;max-height:420px;overflow:auto;background:var(--bg-elevated,#1e1f22);border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;font:12px/1.5 monospace;white-space:pre-wrap;word-break:break-word;margin:0"></pre>';
        var st = body.querySelector("#fid-stat"), fmt = body.querySelector("#fid-fmt"),
            raw = body.querySelector("#fid-raw"), sv = body.querySelector("#fid-save"),
            tg = body.querySelector("#fid-toggle");
        fetchItem(idOrPath, function (data, err) {
          if (!data) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = err || "not found"; return; }
          st.style.color = "var(--color-success,#43b581)";
          st.textContent = "✓ " + (data.mainReqIdentity || idOrPath);
          var payload = JSON.stringify(data, null, 2);
          try { fmt.innerHTML = renderFptItem(data); } catch (e) { fmt.innerHTML = ""; }
          try { wireFptHierButtons(fmt); } catch (e) {}
          raw.textContent = payload;
          sv.style.display = "inline-block"; tg.style.display = "inline-block"; tg.dataset.mode = "fmt";
          sv.onclick = function () { _saveToWorkspace(_suggestName("fpt", String(idOrPath), "json", data), payload, st); };
          tg.onclick = function () {
            if (tg.dataset.mode === "fmt") { fmt.style.display = "none"; raw.style.display = "block"; tg.textContent = "⇆ Formatted"; tg.dataset.mode = "raw"; }
            else { raw.style.display = "none"; fmt.style.display = "block"; tg.textContent = "⇆ Raw"; tg.dataset.mode = "fmt"; }
          };
        });
      },
      actions: [{ label: "Close" }]
    });
  }

  function fetchAndSave(idOrPath) {
    status("fetching " + idOrPath + "…");
    fetchItem(idOrPath, function (data, err) {
      if (!data) { status("fetch failed: " + (err || "not found")); return; }
      _saveToWorkspace(_suggestName("fpt", String(idOrPath), "json", data),
                       JSON.stringify(data, null, 2), null);
    });
  }

  function wireFptHierButtons(container) {
    if (!container) return;
    [].forEach.call(container.querySelectorAll(".fpt-hier-save"), function (b) {
      b.onclick = function (e) { e.stopPropagation(); fetchAndSave(b.getAttribute("data-id")); };
    });
    [].forEach.call(container.querySelectorAll(".fpt-hier-open"), function (b) {
      b.onclick = function (e) { e.stopPropagation(); openItemDialog(b.getAttribute("data-id")); };
    });
  }

  return {
    renderFptItem: renderFptItem,
    wireFptHierButtons: wireFptHierButtons,
    fetchItem: fetchItem,
    openItemDialog: openItemDialog,
    fetchAndSave: fetchAndSave
  };
}
