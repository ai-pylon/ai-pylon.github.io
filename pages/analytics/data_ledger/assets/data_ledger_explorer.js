// analytics/data_ledger - the ledger EXPLORER: the used / missing / unused lists with filters (status / source / step as
// AppUIChips), a drill-down per table (the columns the data HAS against the columns the steps USE, from data_ledger.table),
// and a link back to the comparison that wrote the ledger (reply.origin). Drawn with AppUIDataTable + AppUIChart + AppUIChips.
//
//   DataLedgerExplorer.render(host, reply, opts?) -> {summary, destroy()}
//     opts.api(op, args) -> Promise<reply>   (default: POST /v1/apps/analytics/data_ledger/<op>)
//
// It is the page's view of a ledger: when assets/data_ledger_view.js (the plain, report-block view) is present, this file makes
// `DataLedgerView.render` draw the explorer and keeps the plain renderer as `DataLedgerView.renderPlain`.
(function () {
  "use strict";
  var API = "/v1/apps/analytics/data_ledger/";
  function defaultApi(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(args || {})})
      .then(function (r) { return r.json(); });
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  var FIXED = {by: 1, source: 1, table: 1, files: 1, rows: 1, columns: 1, columns_used: 1, columns_missing: 1,
               columns_in_data: 1, status: 1, what: 1, part: 1, section: 1, folder: 1};
  function scopeCols(rows) {
    var first = rows && rows[0];
    return first ? Object.keys(first).filter(function (k) { return !FIXED[k]; }) : ["run", "node"];
  }
  function cols(ids, scope) {
    return scope.map(function (k) { return {id: k, label: k, width: "110px"}; }).concat(ids.map(function (c) {
      return typeof c === "string" ? {id: c, label: c} : c;
    }));
  }
  function distinct(rows, key) {
    var c = {};
    rows.forEach(function (r) { if (r[key] != null && r[key] !== "") c[r[key]] = (c[r[key]] || 0) + 1; });
    return Object.keys(c).sort().map(function (v) { return {value: v, count: c[v]}; });
  }
  function vfsHref(p) { return "/apps/knowledge/workspace/?vfs=" + encodeURIComponent(String(p).replace(/\\/g, "/").replace(/^vfs:\/\//i, "")); }

  function summaryText(r, shown) {
    var used = r.used || [], missing = r.missing || [], unused = r.unused || [];
    var t = used.length + " input uses (" + used.filter(function (x) { return x.status !== "ok"; }).length + " not ok) \u2014 " +
      missing.length + " missing / partial \u2014 " + unused.length + " converted tables not used" +
      (r.summary && r.summary.at ? " \u2014 built " + r.summary.at : "");
    if (shown && (shown.used !== used.length || shown.missing !== missing.length || shown.unused !== unused.length)) {
      t += " \u2014 shown: " + shown.used + " used, " + shown.missing + " missing, " + shown.unused + " unused";
    }
    return t;
  }

  function render(host, r, opts) {
    opts = opts || {};
    var api = opts.api || defaultApi;
    r = r || {};
    var used = r.used || [], missing = r.missing || [], unused = r.unused || [];
    var scope = scopeCols(used.length ? used : unused);
    var made = [];
    var alive = true;
    var sel = {status: [], source: [], step: []};

    // ---- where the ledger came from: a link back to the comparison -------------------------------------------------
    var o = r.origin;
    if (o) {
      var bar = el("div", {"data-ledger-origin": "1", style: "margin:.4em 0;display:flex;gap:.8em;flex-wrap:wrap;align-items:center"});
      bar.appendChild(el("span", {text: "Written by " + (o.app || "an analysis") + (o.out_name ? " \u2014 " + o.out_name : "") + (o.inferred ? " (inferred)" : "")}));
      (o.links || []).forEach(function (l) {
        bar.appendChild(el("a", {href: vfsHref(l.path), target: "_blank", rel: "noopener", text: "open " + l.label, title: l.path}));
      });
      if (o.out_dir) bar.appendChild(el("a", {href: vfsHref(o.out_dir), target: "_blank", rel: "noopener", text: "open folder", title: o.out_dir}));
      if (o.page) bar.appendChild(el("a", {href: o.page, target: "_blank", rel: "noopener", text: "open " + o.app}));
      host.appendChild(bar);
    }
    var summary = el("div", {role: "status", "aria-live": "polite", "data-ledger-summary": "1", style: "margin:.5em 0;font-weight:600"});
    host.appendChild(summary);

    // ---- filters: status / source / step chips with counts ---------------------------------------------------------
    var chipHost = el("div", {"data-ledger-filters": "1", style: "margin:.3em 0 .6em"});
    host.appendChild(chipHost);
    var sources = {};
    used.concat(unused, missing).forEach(function (x) { if (x.source) sources[x.source] = (sources[x.source] || 0) + 1; });
    var groups = [
      {id: "status", label: "Status", multi: true, options: ["ok", "partial", "missing"].map(function (s) {
        return {value: s, count: used.filter(function (x) { return x.status === s; }).length};
      })},
      {id: "source", label: "Source", multi: true, options: Object.keys(sources).sort().map(function (s) { return {value: s, count: sources[s]}; })},
      {id: "step", label: "Step", multi: true, options: distinct(used.concat(missing), "by")}
    ].filter(function (g) { return g.options.length; });
    var chips = null;
    if (window.AppUIChips && groups.length) {
      chips = AppUIChips.create({container: chipHost, groups: groups, onChange: function (v) {
        sel = {status: v.status || [], source: v.source || [], step: v.step || []};
        apply();
      }});
      made.push(chips);
    }

    // ---- the table drill-down ---------------------------------------------------------------------------------------
    var detail = el("div", {"data-ledger-detail": "1", style: "margin:.4em 0;padding:.4em .6em;border:1px solid var(--border,#8884);border-radius:4px", hidden: "hidden"});
    host.appendChild(detail);
    var detailTable = null;
    var token = 0;
    function drill(row, listName) {
      var my = ++token;
      var sc = {};
      scope.forEach(function (k) { if (row[k] != null) sc[k] = row[k]; });
      detail.hidden = false;
      detail.textContent = "";
      var title = (row.source || "") + " \u2014 " + (row.table || "") + (scope.length ? "  [" + scope.map(function (k) { return row[k]; }).join(" / ") + "]" : "") +
        (row.by ? "  \u00b7 step: " + row.by : "");
      detail.appendChild(el("div", {style: "font-weight:600", text: title}));
      var body = el("div", {text: "Loading the table's columns\u2026"});
      detail.appendChild(body);
      if (!r.out_dir || !r.has_sources) {
        var usedCols = String(row.columns_used || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
        body.textContent = "This ledger has no recorded source folders (rebuild it to see the data's columns). " +
          (usedCols.length ? "Columns used: " + usedCols.join(", ") + "." : "") + (row.columns_missing ? " Missing in the data: " + row.columns_missing + "." : "");
        return;
      }
      api("table", {out_dir: r.out_dir, source: row.source, table: row.table, scope: sc}).then(function (d) {
        if (!alive || my !== token) return;
        body.textContent = "";
        if (!d || !d.ok) { body.textContent = (d && (d._error || d.error)) || "table detail failed"; return; }
        var inData = d.columns || [];
        var nUsed = inData.filter(function (c) { return c.used; }).length;
        body.appendChild(el("div", {text: (d.rows != null ? d.rows.toLocaleString() + " rows, " : "") + d.files + " file" + (d.files === 1 ? "" : "s") +
          " \u2014 " + inData.length + " columns in the data, " + nUsed + " used by the steps" + ((d.missing_columns || []).length ? ", " + d.missing_columns.length + " declared but missing" : "") +
          (d.files ? "" : " \u2014 the table is not in the data")}));
        if ((d.missing_columns || []).length) {
          body.appendChild(el("div", {style: "color:var(--danger,#c33)", text: "Declared but not in the data: " + d.missing_columns.join(", ")}));
        }
        var th = el("div", {style: "max-height:18em;overflow:auto;margin-top:.3em", "data-ledger-columns": "1"});
        body.appendChild(th);
        if (detailTable) { try { detailTable.destroy(); } catch (e) { /* gone */ } }
        detailTable = AppUIDataTable.create({container: th, items: inData.map(function (c, i) {
          return {_id: i, name: c.name, type: c.type, used: c.used ? "used" : "not used", steps: (c.steps || []).join(", ")};
        }), getId: function (x) { return x._id; }, columns: [{id: "name", label: "column"}, {id: "type", label: "type", width: "140px"},
          {id: "used", label: "used by a step", width: "120px"}, {id: "steps", label: "steps"}], stickyHeader: true, maxRows: 5000, empty: "No columns"});
        made.push(detailTable);
        if (chips === null && listName) { /* nothing else to sync */ }
      }).catch(function (e) { if (alive && my === token) body.textContent = String(e); });
    }

    // ---- the lists ---------------------------------------------------------------------------------------------------
    var tables = {};
    var heads = {};
    function section(title, name, columns, empty) {
      heads[name] = el("h3", {text: title});
      host.appendChild(heads[name]);
      var h = el("div", {style: "max-height:22em;overflow:auto", "data-ledger-list": name});
      host.appendChild(h);
      tables[name] = AppUIDataTable.create({container: h, items: [], getId: function (x) { return x._id; }, columns: columns, stickyHeader: true,
        maxRows: 5000, empty: empty, onRowClick: function (item) { drill(item, name); }});
      made.push(tables[name]);
    }
    section("Missing or partial (declared inputs the data does not have)", "missing",
      cols(["by", "source", "table", {id: "what", label: "what is missing"}], scope), "Nothing missing: every declared input is in the data");
    section("Used: table and columns per step \u2014 click a row for the table's columns", "used",
      cols(["by", "source", "table", "files", {id: "rows", label: "rows", getValue: function (x) { return x.rows; }},
            {id: "columns_used", label: "columns used"}, "status"], scope), "None");
    host.appendChild(el("h3", {text: "Converted but not used by any step"}));
    var chartHost = el("div", {style: "height:260px", "data-ledger-chart": "1"});
    host.appendChild(chartHost);
    var chart = AppUIChart.create({container: chartHost});
    made.push(chart);
    section("", "unused", cols(["source", "table", "rows", "columns"], scope), "None");

    function pick(list, f) { return list.map(function (x, i) { return Object.assign({_id: i}, x); }).filter(f); }
    function has(arr, v) { return !arr.length || arr.indexOf(v) >= 0; }
    var lastShown = {};
    function apply() {
      if (!alive) return;
      var mi = pick(missing, function (x) {
        var st = /table not in the data/.test(x.what || "") ? "missing" : "partial";
        return has(sel.source, x.source) && has(sel.step, x.by) && has(sel.status, st);
      });
      var ui = pick(used, function (x) { return has(sel.source, x.source) && has(sel.step, x.by) && has(sel.status, x.status); });
      var un = pick(unused, function (x) { return has(sel.source, x.source); });
      tables.missing.setItems(mi);
      tables.used.setItems(ui);
      tables.unused.setItems(un);
      var by = {};
      un.forEach(function (x) {
        var k = x.source + "\u0001" + scope.map(function (s) { return x[s]; }).join(" ");
        by[k] = (by[k] || 0) + 1;
      });
      var c = {source: [], scope: [], tables: []};
      Object.keys(by).sort().forEach(function (k) { var p = k.split("\u0001"); c.source.push(p[0]); c.scope.push(p[1]); c.tables.push(by[k]); });
      chart.render({chart: {title: "Converted tables not used, per source", mark: "bar",
                            encoding: {x: {field: "source", title: "source"}, y: {field: "tables", type: "quantitative", title: "tables"},
                                       color: {field: "scope", title: "scope"}}}, columns: c});
      lastShown = {used: ui.length, missing: mi.length, unused: un.length};
      summary.textContent = summaryText(r, lastShown);
      heads.missing.textContent = "Missing or partial (declared inputs the data does not have) \u2014 " + mi.length;
      heads.used.textContent = "Used: table and columns per step \u2014 " + ui.length + " \u2014 click a row for the table's columns";
    }
    apply();
    return {summary: summary.textContent, filters: function () { return JSON.parse(JSON.stringify(sel)); },
            setFilters: function (v) { if (chips) { chips.set(v); sel = {status: v.status || [], source: v.source || [], step: v.step || []}; apply(); } },
            drill: drill, shown: function () { return lastShown; },
            destroy: function () {
              alive = false;
              made.forEach(function (m) { try { m.destroy(); } catch (e) { /* gone */ } });
              made = [];
            }};
  }

  window.DataLedgerExplorer = {render: render, summaryText: summaryText};
  // the page renders through DataLedgerView.render(host, reply): make that the explorer (the plain one stays available)
  (function install() {
    var v = window.DataLedgerView;
    if (!v) { setTimeout(install, 30); return; }
    if (!v.renderPlain) v.renderPlain = v.render;
    v.render = render;
  })();
})();
