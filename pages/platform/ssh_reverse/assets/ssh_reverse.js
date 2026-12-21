// platform/ssh_reverse - managed reverse (-R) SSH feeds: state, connections / max, MB/s, refused, re-opens; open,
// disable, remove. Served at /apps/platform/ssh_reverse/. Polls feed_status every second while the tab is visible.
(function () {
  "use strict";
  var APP = "platform/ssh_reverse";
  var POLL_MS = 1000, KEEP_PTS = 120;
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "on") Object.keys(attrs.on).forEach(function (e) { n.addEventListener(e, attrs.on[e]); });
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function mb(v) { return v == null ? "" : Number(v).toFixed(2); }
  function bytes(n) {
    if (n == null) return "";
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0, v = Number(n);
    while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
    return (i ? v.toFixed(1) : String(v)) + " " + u[i];
  }
  function call(op, args) { return AppUIApi.operation(APP, op, args || {}, {timeout: 20000}); }

  var app, table, chart, sel = null, busy = false, timer = null, rows = [], hist = {t: [], v: [], feed: []};
  var selBox, sumBox, btnDisable, btnRemove, btnEnable, fields = {};

  var HOLD_MS = 8000, lastMsgAt = 0;
  // a message stays up for HOLD_MS: the 1 s poll must not overwrite feedback / errors with its idle hint
  function setStatus(t, bad) { lastMsgAt = Date.now(); if (app) app.setStatus((bad ? "\u26a0 " : "") + t); }
  function hint(t) { if (app && Date.now() - lastMsgAt > HOLD_MS) app.setStatus(t); }

  function render(r) {
    rows = (r.feeds || []).map(function (f) {
      return {id: f.name, name: f.name, host: f.host, ports: (f.remote_port || "?") + " \u2192 " + f.local_port,
              state: f.state + (f.retry_in_s != null ? " (retry " + f.retry_in_s + " s)" : ""),
              conns: f.connections + "/" + f.max_conns + (f.at_cap ? " cap" : ""),
              in1: mb(f.mbps_in_1s), in10: mb(f.mbps_in_10s), total: bytes(f.bytes_in),
              refused: f.refused, reopens: f.reopens, error: f.last_error || "", _f: f};
    });
    table.setItems(rows);
    sumBox.textContent = rows.length + " feed(s)   keeper " + (r.keeper ? "running" : "not running") +
      "   total in " + mb(r.total_mbps_in_10s) + " MB/s (10 s)";
    var now = new Date().toISOString();                       // UTC time strings for the chart (F-022)
    (r.feeds || []).forEach(function (f) { if (f.enabled) { hist.t.push(now); hist.v.push(f.mbps_in_1s || 0); hist.feed.push(f.name); } });
    var over = hist.t.length - KEEP_PTS * Math.max(1, rows.length);
    if (over > 0) { hist.t.splice(0, over); hist.v.splice(0, over); hist.feed.splice(0, over); }
    chart.render({chart: {title: "MB/s in (1 s)", mark: "line", encoding: {x: {field: "t", type: "temporal", title: "Time"},
      y: {field: "v", type: "quantitative", title: "MB/s"}, color: {field: "feed", title: "Feed"}}},
      columns: {t: hist.t, v: hist.v, feed: hist.feed}});
    pick(sel && rows.filter(function (x) { return x.id === sel.id; })[0]);
  }

  function refresh() {
    if (busy) return Promise.resolve();
    busy = true;
    return call("feed_status", {}).then(function (r) {
      if (!r || !r.ok) { setStatus((r && (r.error || r._error)) || "feed_status failed", true); return; }
      render(r);
      if (!sel) hint(rows.length ? "Pick a feed to disable or remove it" : "No feeds yet - open one above");
    }).finally(function () { busy = false; });
  }

  function pick(row) {
    sel = row || null;
    var f = sel && sel._f;
    selBox.textContent = f ? "Selected: " + f.name + " (" + f.host + ":" + f.remote_port + " \u2192 127.0.0.1:" + f.local_port + ", " + f.state + ")" : "No feed selected";
    btnDisable.disabled = !f || !f.enabled;
    btnEnable.disabled = !f || f.enabled;
    btnRemove.disabled = !f;
  }

  function confirmThen(title, text, confirmText, run, danger) {
    return AppUIDialog.confirmAsync(el("div", {}, [el("p", {text: text})]), {title: title, confirmText: confirmText,
      cancelText: "Cancel", cancelFirst: true, danger: !!danger}).then(function (ok) { if (ok) return run(); setStatus("Cancelled"); });
  }

  function openFeed(args) {
    return call("feed_open", Object.assign({}, args, {confirm: true})).then(function (r) {
      if (!r || !r.ok) { setStatus("Open failed: " + ((r && (r.error || r._error)) || "?"), true); return; }
      setStatus("Feed " + r.feed.name + " open: the producer on " + r.feed.host + " connects to 127.0.0.1:" + r.remote_port + " there");
      return refresh();
    });
  }

  function onOpen() {
    var a = {name: fields.name.value.trim().toLowerCase(), host: fields.host.value.trim(),
             remote_port: parseInt(fields.rport.value, 10) || 0, local_port: parseInt(fields.lport.value, 10) || 0,
             max_conns: parseInt(fields.conns.value, 10) || 2};
    if (!a.name || !a.host || !a.local_port) { setStatus("Name, host and local port are required", true); return; }
    confirmThen("Open reverse feed", "Open " + a.name + ": " + a.host + "'s 127.0.0.1:" + (a.remote_port || "<sshd picks>") +
      " \u2192 127.0.0.1:" + a.local_port + " on this PC, at most " + a.max_conns + " connection(s)? Any user on " + a.host +
      " can connect to that port; the receiving service must check its producer.", "Open", function () { return openFeed(a); });
  }

  function onClose(remove) {
    var f = sel && sel._f;
    if (!f) return;
    confirmThen(remove ? "Remove feed" : "Disable feed", (remove ? "Remove " : "Disable ") + f.name + "? Its forward on " + f.host +
      " closes" + (remove ? " and the saved feed is deleted." : "; it stays saved and can be re-enabled."), remove ? "Remove" : "Disable",
      function () {
        return call("feed_close", {name: f.name, remove: !!remove, confirm: true}).then(function (r) {
          if (!r || !r.ok) { setStatus("Failed: " + ((r && (r.error || r._error)) || "?"), true); return; }
          setStatus(f.name + " " + r.action);
          if (remove) sel = null;
          return refresh();
        });
      }, remove);
  }

  function onEnable() {
    var f = sel && sel._f;
    if (!f) return;
    confirmThen("Re-enable feed", "Re-open " + f.name + " (" + f.host + ":" + f.remote_port + " \u2192 127.0.0.1:" + f.local_port + ")?", "Enable",
      function () { return openFeed({name: f.name, host: f.host, remote_port: f.remote_port, local_port: f.local_port, max_conns: f.max_conns}); });
  }

  function field(id, label, attrs) {
    var i = el("input", Object.assign({id: "srf-" + id, type: "text", spellcheck: "false", "aria-label": label}, attrs || {}));
    fields[id] = i;
    return el("label", {"for": "srf-" + id}, [label, i]);
  }

  function mount(host) {
    var conns = el("select", {id: "srf-conns", "aria-label": "Max connections"},
      [1, 2, 3, 4].map(function (n) { var o = el("option", {value: String(n), text: String(n)}); if (n === 2) o.selected = true; return o; }));
    fields.conns = conns;
    var form = el("form", {"class": "srf-form", "aria-label": "Open a feed", on: {submit: function (e) { e.preventDefault(); onOpen(); }}}, [
      field("name", "Name", {placeholder: "remote-live"}), field("host", "SSH host / alias", {placeholder: "remote", "class": "srf-wide"}),
      field("rport", "Remote port", {placeholder: "0 = sshd picks", inputmode: "numeric"}),
      field("lport", "Local port", {placeholder: "your service", inputmode: "numeric"}),
      el("label", {"for": "srf-conns"}, ["Max conns", conns]),
      el("button", {type: "submit", text: "Open feed"})]);
    selBox = el("div", {"class": "srf-sel", role: "status", "aria-live": "polite"});
    btnDisable = el("button", {type: "button", text: "Disable", disabled: "disabled", on: {click: function () { onClose(false); }}});
    btnEnable = el("button", {type: "button", text: "Re-enable", disabled: "disabled", on: {click: onEnable}});
    btnRemove = el("button", {type: "button", text: "Remove", disabled: "disabled", on: {click: function () { onClose(true); }}});
    sumBox = el("div", {"class": "srf-sum", role: "status", "aria-live": "polite"});
    var tbox = el("div"), cbox = el("div", {"class": "srf-chart"});
    host.appendChild(el("div", {"class": "srf"}, [form,
      el("div", {"class": "srf-actions"}, [selBox, btnDisable, btnEnable, btnRemove,
        el("button", {type: "button", text: "Refresh", on: {click: refresh}})]), sumBox, tbox, cbox]));
    table = AppUIDataTable.create({container: tbox, items: [], getId: function (r) { return r.id; }, maxRows: 100,
      empty: "No feeds yet", onRowClick: pick, columns: [
        {id: "name", label: "Feed", sortable: true}, {id: "host", label: "Host"}, {id: "ports", label: "Remote \u2192 local"},
        {id: "state", label: "State", sortable: true}, {id: "conns", label: "Conns"},
        {id: "in1", label: "MB/s 1 s", width: "80px"}, {id: "in10", label: "MB/s 10 s", width: "85px"},
        {id: "total", label: "Total in", width: "90px"}, {id: "refused", label: "Refused", width: "70px"},
        {id: "reopens", label: "Re-opens", width: "75px"}, {id: "error", label: "Last error"}]});
    chart = AppUIChart.create({container: cbox});
    pick(null);
    refresh();
    timer = setInterval(function () { if (!document.hidden) refresh(); }, POLL_MS);
    window.addEventListener("pagehide", function () { clearInterval(timer); }, {once: true});
  }

  window.AppUIReady.then(function () {
    app = AppUI.createApp({id: "platform-ssh_reverse", title: "SSH Reverse Feeds", content: {render: mount}, statusbar: {}});
  });
})();
