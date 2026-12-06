// analytics/csv_viewer — table + SQL view. Served at /apps/analytics/csv_viewer/index.htm.
// The whole page body is the shared AppUITableWorkbench (rows are windowed from
// the DuckDB engine in analytics/duckdb_viewer, so file size is not a concern).
(function () {
  "use strict";
  // the shared AppUI shell layout (tables in the left sidebar, bars on top, grid in the
  // body, Table menu incl. Cache…) — the same page as the DuckDB viewer
  window.AppUIReady.then(function () {
    AppUITableWorkbench.createApp({
      id: "analytics-csv-viewer", title: "CSV Viewer",
      api: "/v1/apps/analytics/csv_viewer/", hint: "C:\\data\\trace.csv", sideWidth: 300,
      cacheApi: "/v1/apps/analytics/duckdb_viewer/"
    });
  });
})();
