// platform/bench - the kept bench runs and their keep / drop verdicts. Served at /apps/platform/bench/.
(function () {
  "use strict";
  var API = "/v1/apps/platform/bench/";
  var ICON = {baseline: "\u25cb baseline", keep: "\u2705 keep", drop: "\u274c drop", inconclusive: "\u2753 inconclusive"};
  function api(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify(args || {})}).then(function (r) { return r.json(); });
  }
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
  var app, runs, variants, head;
  function setStatus(t, bad) { if (app) app.setStatus((bad ? "\u26a0 " : "") + t); }
  function load() {
    api("results", {limit: 100}).then(function (r) {
      if (!r.ok) { setStatus(r._error || "results failed", true); return; }
      runs.setItems((r.results || []).map(function (x) {
        return {id: x.id, at: x.at, op: x.app + "." + x.op, label: x.label || "",
                verdicts: (x.variants || []).map(function (v) { return v.name + ": " + (v.verdict || "") + (v.gain_pct ? " (" + v.gain_pct + "%)" : ""); }).join("; ")};
      }));
      setStatus((r.results || []).length + " bench run(s)");
    });
  }
  function show(row) {
    api("result", {id: row.id}).then(function (r) {
      if (!r.ok) { setStatus(r._error || "result failed", true); return; }
      head.textContent = r.summary + "  (" + r.seconds + " s, " + r.repeat + " runs + " + r.warmup + " warmup per variant)";
      variants.setItems((r.variants || []).map(function (v, i) {
        var s = v.stats || {};
        return {id: i, name: v.name, verdict: ICON[v.verdict] || v.verdict, gain: v.gain_pct, median: s.median, p90: s.p90,
                min: s.min, max: s.max, spread: s.spread_pct, why: v.why || "", errors: (v.errors || []).length,
                change: JSON.stringify((v.variant || {}).constant || (v.variant || {}).args || {})};
      }));
    });
  }
  function mount(host) {
    var rt = el("div", {style: "max-height:40%;overflow:auto"}), vt = el("div", {style: "flex:1;overflow:auto"});
    head = el("div", {role: "status", "aria-live": "polite", style: "margin:.5em 0;font-weight:600"});
    host.appendChild(el("div", {style: "display:flex;flex-direction:column;height:100%;padding:.5em;box-sizing:border-box"}, [
      el("div", {}, [el("button", {type: "button", text: "Refresh", on: {click: load}})]), rt, head, vt]));
    runs = AppUIDataTable.create({container: rt, items: [], getId: function (r) { return r.id; }, empty: "No bench runs yet (bench.run)",
      onRowClick: show, columns: [{id: "at", label: "When", width: "170px"}, {id: "op", label: "Op"}, {id: "label", label: "Label"},
                                  {id: "verdicts", label: "Variants"}]});
    variants = AppUIDataTable.create({container: vt, items: [], getId: function (r) { return r.id; }, empty: "Pick a run",
      columns: [{id: "name", label: "Variant"}, {id: "change", label: "Change"}, {id: "verdict", label: "Verdict", width: "130px"},
                {id: "gain", label: "Gain %", width: "70px"}, {id: "median", label: "Median s", width: "80px"},
                {id: "p90", label: "p90 s", width: "70px"}, {id: "min", label: "Min", width: "70px"}, {id: "max", label: "Max", width: "70px"},
                {id: "spread", label: "Spread %", width: "75px"}, {id: "errors", label: "Errors", width: "60px"}, {id: "why", label: "Why"}]});
  }
  window.AppUIReady.then(function () {
    app = AppUI.createApp({id: "platform-bench", title: "Bench", content: {render: function (el_) { mount(el_); }}, statusbar: {}});
    load();
  });
})();
