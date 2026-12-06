// analytics/data_ledger - an input ledger, live: the page calls the app's functions (data_ledger.read) and draws the
// lists with AppUI components, so it can be filtered / extended without regenerating a document.
// Served at /apps/analytics/data_ledger/?dir=<ledger folder>.
(function () {
  "use strict";
  var API = "/v1/apps/analytics/data_ledger/";
  var KEY = "data_ledger:dir";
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
  var app, dirIn, summaryEl, resultHost, view = null, last = null;
  function setStatus(t, bad) { if (app) app.setStatus((bad ? "\u26a0 " : "") + t); }
  function load() {
    var d = String(dirIn.value || "").trim();
    if (!d) { setStatus("enter a ledger folder", true); return; }
    try { localStorage.setItem(KEY, d); } catch (e) { /* private mode */ }
    setStatus("reading the ledger ...");
    api("read", {out_dir: d}).then(function (r) {
      if (!r.ok) { setStatus(r._error || "read failed", true); return; }
      last = r;
      if (view) view.destroy();
      resultHost.textContent = "";
      view = DataLedgerView.render(resultHost, r);      // the SAME renderer the analytics/report `data_ledger` live view uses
      summaryEl.textContent = view.summary;
      setStatus("ledger read");
    }).catch(function (e) { setStatus(String(e), true); });
  }
  function mount(host) {
    var q = new URLSearchParams(location.search).get("dir");
    dirIn = el("input", {type: "text", "aria-label": "Ledger folder", placeholder: "<analysis>/run_compare/inputs", style: "flex:1"});
    try { dirIn.value = q || localStorage.getItem(KEY) || ""; } catch (e) { dirIn.value = q || ""; }
    dirIn.addEventListener("keydown", function (e) { if (e.key === "Enter") load(); });
    summaryEl = el("div", {style: "display:none"});      // text for the chat context; the visible summary is the view's
    resultHost = el("div", {"data-ledger-result": "1"});
    host.appendChild(el("div", {style: "padding:.6em;overflow:auto;height:100%;box-sizing:border-box"}, [
      el("div", {style: "display:flex;gap:.5em;align-items:center"}, [el("label", {text: "Ledger folder"}), dirIn,
        el("button", {type: "button", text: "Load", on: {click: load}})]),
      summaryEl, resultHost]));
  }
  window.AppUIReady.then(function () {
    app = AppUI.createApp({id: "analytics-data_ledger", title: "Data ledger", content: {render: function (el_) { mount(el_); }}, statusbar: {}});
    if (window.AppUIHostHooks) AppUIHostHooks.register("data_ledger.page", {
      context: function () { return last ? "ledger: " + (last.out_dir || "") + " - " + summaryEl.textContent : "no ledger loaded"; },
    });
    window.DataLedgerPage = {load: load, data: function () { return last; }};     // callable from the console / an automation
    if (dirIn.value) load(); else setStatus("enter a ledger folder");
  });
})();
