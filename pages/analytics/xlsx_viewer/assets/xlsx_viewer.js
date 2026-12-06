// analytics/xlsx_viewer — table + SQL view of a workbook. Served at /apps/analytics/xlsx_viewer/index.htm.
// The shared AppUI shell layout (AppUITableWorkbench.createApp: tables in the left
// sidebar, bars on top, grid in the body, Table menu incl. Cache…); rows are windowed
// from the DuckDB engine in analytics/duckdb_viewer, so file size is not a concern.
// The Workbook menu re-reads the file with read options: hidden sheets, merged cells
// filled with their top-left value. Number formats of the sheet are display hints.
(function () {
  "use strict";
  window.AppUIReady.then(function () {
    var opts = {include_hidden: false, fill_merged: false};
    var wb = AppUITableWorkbench.createApp({
      id: "analytics-xlsx-viewer", title: "XLSX Viewer",
      api: "/v1/apps/analytics/xlsx_viewer/", hint: "C:\\data\\report.xlsx", sideWidth: 300,
      cacheApi: "/v1/apps/analytics/duckdb_viewer/",
      menu: {"Workbook": [
        {id: "xlsx.hidden", label: "Show hidden sheets", title: "Read the workbook again, including its hidden sheets"},
        {id: "xlsx.merged", label: "Fill merged cells", title: "Read again; every cell of a merged area gets its top-left value"}]},
      onAction: function (group, id) {
        if (id === "xlsx.hidden") opts.include_hidden = !opts.include_hidden;
        else if (id === "xlsx.merged") opts.fill_merged = !opts.fill_merged;
        else return;
        try {
          AppUI.setStatus("re-reading the workbook" + (opts.include_hidden ? " with hidden sheets" : "") +
                          (opts.fill_merged ? (opts.include_hidden ? " and" : "") + " with merged cells filled" : ""));
        } catch (e) { /* status bar is optional */ }
        wb.setSourceOptions(opts);
      }
    });
  });
})();
