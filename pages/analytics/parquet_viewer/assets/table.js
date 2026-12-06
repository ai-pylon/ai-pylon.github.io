// analytics/parquet_viewer — table + SQL view. Served at /apps/analytics/parquet_viewer/table.htm.
// The whole page body is the shared AppUITableWorkbench (rows are windowed from
// the DuckDB engine in analytics/duckdb_viewer, so file size is not a concern).
(function () {
  "use strict";
  // the shared AppUI shell layout (tables in the left sidebar, bars on top, grid in the
  // body, Table menu incl. Cache…) — the same page as the DuckDB viewer
  window.AppUIReady.then(function () {
    AppUITableWorkbench.createApp({
      id: "analytics-parquet-viewer", title: "Parquet Viewer",
      api: "/v1/apps/analytics/parquet_viewer/", hint: "C:\\data\\trace.parquet", sideWidth: 300,
      cacheApi: "/v1/apps/analytics/duckdb_viewer/",
      menu: {"View": [{id: "pq.playground", label: "PM Playground (small files)…"}]},
      onAction: function (group, id) {
        // the in-browser playground: loads a whole (small) converted file client-side
        if (id === "pq.playground") window.open("playground.htm", "_blank");
      }
    });
  });
})();
