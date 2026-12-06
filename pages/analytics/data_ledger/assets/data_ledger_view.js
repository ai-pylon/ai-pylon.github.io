// analytics/data_ledger - the reusable ledger VIEW: draws a data_ledger.read reply (used / missing / unused lists + summary)
// with AppUI components. Used by this app's own page (data_ledger.js) AND, as the `data_ledger` view, by a live block of an
// analytics/report spec (manifest report_views).  Needs AppUIDataTable + AppUIChart (the dataTable + chart bundles).
//   DataLedgerView.render(el, reply, opts?) -> {summary, destroy()}
//   DataLedgerView.summaryText(reply)       -> one line
(function () {
  "use strict";
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  var FIXED = {by: 1, source: 1, table: 1, files: 1, rows: 1, columns: 1, columns_used: 1, columns_missing: 1,
               columns_in_data: 1, status: 1, what: 1, part: 1, section: 1};
  function scopeCols(rows) {          // the scope keys the ledger was built with = the columns before the fixed ones
    var first = rows && rows[0];
    return first ? Object.keys(first).filter(function (k) { return !FIXED[k]; }) : ["run", "node"];
  }
  function cols(ids, scope) {
    return scope.map(function (k) { return {id: k, label: k, width: "110px"}; }).concat(ids.map(function (c) {
      return typeof c === "string" ? {id: c, label: c} : c;
    }));
  }
  function summaryText(r) {
    var used = r.used || [], missing = r.missing || [], unused = r.unused || [];
    return used.length + " input uses (" + used.filter(function (x) { return x.status !== "ok"; }).length + " not ok) \u2014 " +
      missing.length + " missing / partial \u2014 " + unused.length + " converted tables not used" +
      (r.summary && r.summary.at ? " \u2014 built " + r.summary.at : "");
  }
  function render(host, r, opts) {
    opts = opts || {};
    var made = [];
    r = r || {};
    var used = r.used || [], missing = r.missing || [], unused = r.unused || [];
    var scope = scopeCols(used.length ? used : unused);
    var summary = el("div", {role: "status", "aria-live": "polite", "data-ledger-summary": "1", style: "margin:.5em 0;font-weight:600", text: summaryText(r)});
    host.appendChild(summary);
    function section(title, name, rows, columns, empty) {
      var h = el("div", {style: "max-height:22em;overflow:auto", "data-ledger-list": name});
      if (title) host.appendChild(el("h3", {text: title}));
      host.appendChild(h);
      made.push(AppUIDataTable.create({container: h, items: rows.map(function (x, i) { return Object.assign({_id: i}, x); }),
        getId: function (x) { return x._id; }, columns: columns, stickyHeader: true, maxRows: 5000, empty: empty}));
      return h;
    }
    section("Missing or partial (declared inputs the data does not have)", "missing", missing,
      cols(["by", "source", "table", {id: "what", label: "what is missing"}], scope), "Nothing missing: every declared input is in the data");
    section("Used: table and columns per step", "used", used,
      cols(["by", "source", "table", "files", {id: "rows", label: "rows", getValue: function (x) { return x.rows; }},
            {id: "columns_used", label: "columns used"}, "status"], scope), "None");
    host.appendChild(el("h3", {text: "Converted but not used by any step"}));
    var chartHost = el("div", {style: "height:260px", "data-ledger-chart": "1"});
    host.appendChild(chartHost);
    section("", "unused", unused, cols(["source", "table", "rows", "columns"], scope), "None");
    var by = {};
    unused.forEach(function (x) {
      var k = x.source + "\u0001" + scope.map(function (s) { return x[s]; }).join(" ");
      by[k] = (by[k] || 0) + 1;
    });
    var c = {source: [], scope: [], tables: []};
    Object.keys(by).sort().forEach(function (k) { var p = k.split("\u0001"); c.source.push(p[0]); c.scope.push(p[1]); c.tables.push(by[k]); });
    var chart = AppUIChart.create({container: chartHost});
    made.push(chart);
    chart.render({chart: {title: "Converted tables not used, per source", mark: "bar",
                          encoding: {x: {field: "source", title: "source"}, y: {field: "tables", type: "quantitative", title: "tables"},
                                     color: {field: "scope", title: "scope"}}}, columns: c});
    return {summary: summary.textContent, destroy: function () {
      made.forEach(function (m) { try { m.destroy(); } catch (e) { /* gone */ } });
      made = [];
    }};
  }
  window.DataLedgerView = {render: render, summaryText: summaryText};
  // the report page hands a live block's reply to a named view: `view: data_ledger` (manifest report_views)
  if (window.ReportViews) window.ReportViews.register("data_ledger", {
    render: function (host, data) { return render(host, data); }
  });
})();
