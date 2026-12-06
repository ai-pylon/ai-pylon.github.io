  // Extra previewer registration: 18_preview_databases.js
  // The DATABASE/columnar previewers (SQLite, PylonDB, CellTrace GPB, Parquet)
  // are large, rarely-hit SPECIALIZED previewers (~30 KB of body incl. the
  // PylonDB structural tree + table renderers). Per IMPROVEMENTS_NEXT #1 they are
  // LAZY-LOADED: we register all four here as DECLARATIVE-ONLY previewers
  // (match/sniff eager so the file is recognized + offered) each with the SAME
  // `renderUrl` (databases.js, built from databases-src/ via page_assets). The
  // first time any of these files is previewed, the dispatcher
  // (src/15_preview2c_dispatch.js) loads databases.js, which self-registers the
  // real render fns under these ids and re-dispatches. The bodies never ship in
  // the core app.js bundle until needed; the lazy bundle reuses the shared
  // AppUIPreviewTable component (#4) + window.RemoteWsPreviewFile (the GPB twin
  // opener) rather than the core closure.
  function _registerWorkspaceDatabasePreviewers({ RWP }) {
    var URL = "databases.js?v=3";
    RWP.register({
      id: "sqlite", label: "SQLite", archive: true,
      match: { ext: ["sqlite", "sqlite3", "db", "db3"] },
      sniffBytes: function (b64) { return String(b64 || "").slice(0, 8) === "U1FMaXRl"; },
      renderUrl: URL
    });
    RWP.register({
      id: "pylondb", label: "PylonDB", archive: true,
      match: function (n) { return /\.pylondb$/i.test(String(n || "")); },
      sniffBytes: function (b64, n) { return /\.pylondb$/i.test(String(n || "")) && String(b64 || "").slice(0, 8) === "U1FMaXRl"; },
      renderUrl: URL
    });
    // (CellTrace .gpb/.gpb.gz: analytics/pm_event previews it itself — an app-
    //  declared preview, registered from the surface catalog in 15_preview2c_dispatch.)
    RWP.register({
      id: "parquet", label: "Parquet", archive: true,
      match: { ext: ["parquet", "pq"] },
      sniffBytes: function (b64) { return String(b64 || "").slice(0, 5) === "UEFSM"; },
      renderUrl: URL
    });
  }
