// PM event descriptions (window.PM_EVENT_MAP): the event maps app packs contribute, fetched once on load.
// Every reader looks the map up when it needs it and copes with it being absent, so loading late is fine.
(function () {
  if (window.PM_EVENT_MAP) return;
  try {
    fetch("/v1/apps/analytics/parquet_viewer/event_preset", {method: "POST", headers: {"Content-Type": "application/json"}, body: "{}"})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (r) { if (r && r.ok && r.count && !window.PM_EVENT_MAP) window.PM_EVENT_MAP = r.map; })
      .catch(function () {});
  } catch (e) { /* no fetch: no descriptions */ }
})();
