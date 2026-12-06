// databases.js — the DATABASE/columnar previewers (SQLite, PylonDB, CellTrace
// GPB, Parquet), LAZY-LOADED on demand (IMPROVEMENTS_NEXT #1). These are large,
// rarely-hit SPECIALIZED previewers (~30 KB of body incl. the PylonDB structural
// tree + table renderers). The core keeps only DECLARATIVE registrations
// (id/match/sniff + renderUrl) in src/18_preview_databases.js; this script is
// fetched the first time such a file is previewed and self-registers the real
// render fns under the same ids via the previewer registry renderUrl seam
// (src/15_preview2c_dispatch.js).
//
// Built from databases-src/*.js by build_app_js.py (page_assets) into a plain
// self-registering IIFE. Shared deps are globals present when a preview runs:
//   window.RemoteWsPreviewers   — the registry (self-register the render fns)
//   window.AppUIPreviewTable    — the shared sortable/virtualized data table
//                                 (foundation bundle; #4 reuse component)
//   window.RemoteWsPreviewFile  — open a sibling file (GPB → its parquet twin)
// `esc` is defined locally (the core partial's esc is not in this script scope).
(function () {
  "use strict";
  var registry = (typeof window !== "undefined") && window.RemoteWsPreviewers;
  if (!registry || typeof registry.register !== "function") return;
  var RWP = registry;
  var PT = window.AppUIPreviewTable;
  if (!PT) return;   // the shared table component must be present (foundation)
  var _tableHtml = PT.tableHtml, _mountTable = PT.mountTable, _wireTable = PT.wireTable;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;";
    });
  }
  function previewFile(name, url) {
    try { if (typeof window.RemoteWsPreviewFile === "function") window.RemoteWsPreviewFile(name, url); } catch (e) {}
  }
