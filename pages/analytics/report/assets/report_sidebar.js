// analytics/report - embeddable SIDEBAR renderer (manifest `sidebar` block): the report engine's status.
// Loaded by the sidebar gallery after the `feedback` bundle (AppUIPanelApp).
(function () {
  "use strict";
  if (!window.AppUIPanelApp) { console.warn("analytics/report sidebar: AppUIPanelApp missing"); return; }
  var API = "/v1/apps/analytics/report/";
  AppUIPanelApp.registerSidebarType({
    id: "analytics/report",
    sidebarType: "analytics/report",
    title: "Analysis report",
    mountSidebar: function (host) {
      var box = document.createElement("div");
      box.style.cssText = "padding:10px;font-size:12px";
      box.textContent = "Analysis report \u2014 loading\u2026";
      host.appendChild(box);
      var alive = true;
      fetch(API + "status", {method: "POST", headers: {"Content-Type": "application/json"}, body: "{}"})
        .then(function (r) { return r.json(); })
        .then(function (r) {
          if (!alive) return;
          box.textContent = r.ok ? "Spec format v" + r.format + " \u2014 blocks: " + Object.keys(r.block_types || {}).join(", ")
            : "status failed: " + (r._error || "");
        })
        .catch(function (e) { if (alive) box.textContent = "failed: " + e; });
      return function cleanup() { alive = false; };
    },
  });
})();
