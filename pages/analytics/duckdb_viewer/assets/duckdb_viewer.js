// analytics/duckdb_viewer - table + SQL view. Served at /apps/analytics/duckdb_viewer/index.htm.
// An AppUI shell page built by the shared AppUITableWorkbench.createApp: the file's
// tables in the left sidebar (with a filter box), the path / filter / SQL bars in
// content.top, the grid in the body (column filters + right-click menu), a Table
// menu and the status bar. Rows are windowed from the DuckDB engine, so file size
// is not a concern. The AI assistant (manifest chat_profile analytics/duckdb_viewer.assistant,
// ANALYTICS_TODO #53) sees the open source / table / SQL and can put a SELECT in the SQL bar.
(function () {
  "use strict";
  var WB = null;
  window.AppUIReady.then(function () {
    WB = AppUITableWorkbench.createApp({
      id: "analytics-duckdb-viewer", title: "DuckDB Viewer",
      api: "/v1/apps/analytics/duckdb_viewer/", hint: "C:\\data\\trace.duckdb", sideWidth: 300,
      cacheApi: "/v1/apps/analytics/duckdb_viewer/"
    });
    // the assistant's live page hooks - registered once the foundation (AppUIHostHooks) has loaded
    if (window.AppUIHostHooks) AppUIHostHooks.register("duckdb_viewer.assistant", {
      promptVars: function () { var s = WB.state(); return {source: s.path || ""}; },
      context: function () {
        var s = WB.state();
        if (!s.path) return "No source open yet.";
        var cols = (s.columns || []).slice(0, 250).map(function (c) { return c.name + " " + c.type; });
        return ["source: " + s.path, "tables: " + (s.tables || []).slice(0, 80).join(", ") + ((s.tables || []).length > 80 ? " …" : ""),
                "shown: " + (s.sql ? "SQL " + s.sql : "table " + (s.table || "?")) + (s.where ? "  where " + s.where : ""),
                cols.length ? "columns of " + s.table + ": " + cols.join(", ") + ((s.columns || []).length > 250 ? " …" : "") : ""]
          .filter(Boolean).join("\n");
      },
      onAction: function (type, payload) {
        if (!payload) return;
        if (type === "viewer.sql" && payload.sql) WB.runQuery(payload.sql);
        else if (type === "viewer.table" && payload.table) WB.showTable(payload.table);
      }
    });
    if (window.AppUIAssets && AppUIAssets.load) {          // the assistant the manifest declares (sidebars_shown)
      AppUIAssets.load("feedback", "aiSidebar").then(function () {
        if (window.AppUIPanelApp && AppUIPanelApp.mountDeclaredSidebars) return AppUIPanelApp.mountDeclaredSidebars({appId: "analytics/duckdb_viewer"});
      }).catch(function () { /* the assistant is optional */ });
    }
  });
})();
