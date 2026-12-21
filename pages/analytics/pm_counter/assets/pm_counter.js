// analytics/pm_counter — AppUI page. Served at /apps/analytics/pm_counter/.
// The page body is the shared AppUIConverterPage; this file only says how ROP
// files' inspect / convert results read.
(function () {
  "use strict";
  var VIEWERS = {parquet: "/apps/analytics/parquet_viewer/table.htm", duckdb: "/apps/analytics/duckdb_viewer/",
                 csv: "/apps/analytics/csv_viewer/", xlsx: "/apps/analytics/xlsx_viewer/"};
  function fmt(n) { return Number(n).toLocaleString("en-US"); }
  function chartLink(r) {
    var db = r.outputs && r.outputs.duckdb && r.outputs.duckdb[0];
    return db ? [{label: "Chart these counters (chart builder)", href: "/apps/analytics/chart_library/?path=" + encodeURIComponent(db)}] : [];
  }
  function unreadable(r) {
    return (r.unreadable || []).map(function (u) { return "could not read " + u.file + ": " + u.error; });
  }

  window.AppUIReady.then(function () {
    AppUI.createApp({
      id: "analytics-pm-counter", title: "PM Counter", statusBar: {},
      content: {render: function (root) {
        AppUIConverterPage.create({
          container: root, api: "/v1/apps/analytics/pm_counter/",
          hint: "C:\\traces\\…_ropfiles.zip   (.xml, .xml.gz, a folder or a .zip of them)",
          formats: ["parquet", "duckdb", "csv", "xlsx"], defaults: ["parquet", "duckdb"],
          viewers: VIEWERS, folderFormats: ["parquet"],
          intro: "Name PM counter ROP files (.xml / .xml.gz, a folder, or a ropfiles .zip), then Inspect or Convert.",
          inspectLabel: "reading the ROP files",
          inspectSummary: function (r) {
            return fmt(r.files) + " files, " + r.groups.length + " counter groups" +
              (r.first_period_end ? ", periods ending " + r.first_period_end + " … " + r.last_period_end : "") +
              (r.elements.length ? "\n" + r.elements.join(", ") : "") +
              (r.unreadable.length ? "\n" + unreadable(r).join("\n") : "");
          },
          inspectTables: function (r) {
            return [{title: "Counter groups", columns: [{id: "group", label: "Group (measInfoId)", filterable: true},
              {id: "rows", label: "Rows"}, {id: "counters", label: "Counters"}], rows: r.groups}];
          },
          convertSummary: function (r) { return "decoded " + fmt(r.rows) + " rows from " + fmt(r.files) + " files into " + r.groups + " counter groups"; },
          convertNotes: function (r) {
            var n = unreadable(r);
            (r.xlsx_skipped || []).forEach(function (s) { n.push("xlsx not written for " + s.table + ": " + s.reason); });
            return n;
          },
          extraLinks: chartLink
        });
      }},
    });
  });
})();
