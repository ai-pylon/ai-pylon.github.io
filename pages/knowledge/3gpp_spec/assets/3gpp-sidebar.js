/* 3GPP Specs — embeddable SIDEBAR panel (AppUIPanelApp).
 *
 * A compact spec browser that embeds into ANY AppUI page (the workspace sidebar
 * gallery) as a right-sidebar tab: pick a series → list its specs → click a spec
 * to see its versions with download links. Reuses the knowledge/3gpp_spec ops over
 * the op edge (/v1/apps/knowledge/3gpp_spec/<op>). Mirrors the feedback app's
 * page⇄sidebar duality: it registers a sidebar TYPE and renders via mountSidebar;
 * loaded as an asset into a host page it only registers (never rebuilds the host
 * shell).
 */
(function () {
  var APP = "knowledge/3gpp_spec";

  function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

  async function api(op, body) {
    var r = await fetch("/v1/apps/" + APP + "/" + op, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify(body||{}) });
    return await r.json();
  }

  async function mountSidebar(host, ctx) {
    host.classList.add("g3-sb");
    host.innerHTML =
      '<style>' +
      '.g3-sb{display:flex;flex-direction:column;gap:8px;padding:10px;font-size:12px;height:100%;box-sizing:border-box;overflow:auto}' +
      '.g3-sb select,.g3-sb input{background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8);' +
        'border:1px solid var(--border,#3f4147);border-radius:6px;padding:6px 8px;font-size:12px;width:100%;box-sizing:border-box}' +
      '.g3-sb .g3-h{font-weight:600;color:var(--text-secondary,#b5bac1);margin:2px 0}' +
      '.g3-sb .g3-list{border:1px solid var(--border,#3f4147);border-radius:6px;max-height:40vh;overflow:auto;background:var(--bg,#313338)}' +
      '.g3-sb .g3-row{padding:5px 8px;border-bottom:1px solid var(--border,#3f4147);cursor:pointer;' +
        'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.g3-sb .g3-row:hover{background:var(--bg-active,#393c41)}' +
      '.g3-sb .g3-ver{padding:5px 8px;border-bottom:1px solid var(--border,#3f4147);display:flex;justify-content:space-between;gap:8px}' +
      '.g3-sb a{color:var(--accent,#5865f2);text-decoration:none}' +
      '.g3-sb .empty{color:var(--text-muted,#949ba4);padding:10px;text-align:center}' +
      '</style>' +
      '<div class="g3-h">3GPP Specs</div>' +
      '<select class="g3-series"><option value="">loading series…</option></select>' +
      '<input class="g3-filter" placeholder="filter specs…" style="display:none">' +
      '<div class="g3-list g3-specs"><div class="empty">Pick a series.</div></div>' +
      '<div class="g3-h g3-det-h" style="display:none">Versions</div>' +
      '<div class="g3-list g3-det" style="display:none"></div>';

    var sel = host.querySelector(".g3-series");
    var filt = host.querySelector(".g3-filter");
    var specsEl = host.querySelector(".g3-specs");
    var detH = host.querySelector(".g3-det-h");
    var detEl = host.querySelector(".g3-det");
    var _allSpecs = [];

    var sr = await api("specs.series", {});
    if (sr.ok) {
      sel.innerHTML = '<option value="">— pick a series —</option>' +
        (sr.series||[]).map(function (s) {
          return '<option value="' + esc(s.id) + '">' + esc(s.id) + " — " + esc(s.name||"") + '</option>';
        }).join('');
    } else { sel.innerHTML = '<option>series error</option>'; }

    function renderSpecs() {
      var q = filt.value.trim().toLowerCase();
      var rows = _allSpecs.filter(function (s) {
        return !q || (s.number + " " + (s.title||"")).toLowerCase().indexOf(q) >= 0; });
      if (!rows.length) { specsEl.innerHTML = '<div class="empty">no specs</div>'; return; }
      specsEl.innerHTML = rows.map(function (s) {
        return '<div class="g3-row" data-spec="' + esc(s.number) + '" title="' + esc(s.title||"") + '">' +
          '<b>' + esc(s.number) + '</b> ' + esc(s.title||"") + '</div>';
      }).join('');
    }

    sel.addEventListener("change", async function () {
      var series = sel.value;
      detH.style.display = detEl.style.display = "none";
      if (!series) { specsEl.innerHTML = '<div class="empty">Pick a series.</div>'; filt.style.display="none"; return; }
      specsEl.innerHTML = '<div class="empty">loading specs…</div>';
      var r = await api("specs.list", { series: series });
      _allSpecs = (r.ok && r.specs) || [];
      filt.style.display = _allSpecs.length ? "block" : "none";
      renderSpecs();
    });
    filt.addEventListener("input", renderSpecs);

    specsEl.addEventListener("click", async function (e) {
      var row = e.target.closest(".g3-row[data-spec]"); if (!row) return;
      var spec = row.getAttribute("data-spec");
      detH.style.display = "block"; detEl.style.display = "block";
      detEl.innerHTML = '<div class="empty">loading versions of ' + esc(spec) + '…</div>';
      var r = await api("specs.versions", { spec: spec });
      if (!r.ok) { detEl.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
      var vs = r.versions || [];
      detH.textContent = "Versions — " + spec;
      detEl.innerHTML = vs.length ? vs.map(function (v) {
        var dl = v.download_url ? '<a href="' + esc(v.download_url) + '" target="_blank" rel="noopener">ZIP</a>' : '';
        return '<div class="g3-ver"><span>v' + esc(v.version||"") + '</span>' + dl + '</div>';
      }).join('') : '<div class="empty">no versions</div>';
    });

    if (ctx && ctx.setStatus) ctx.setStatus("3GPP spec browser");
  }

  var DEF = {
    id: "knowledge/3gpp_spec",
    title: "3GPP Specs",
    sidebarType: "3gpp-specs",
    mount: function (host, ctx) { return mountSidebar(host, ctx); },
    mountSidebar: function (host, ctx) { return mountSidebar(host, ctx); },
  };

  // Register the sidebar type so ANY page (the workspace gallery) can embed it.
  // SAFE as a foreign-page asset: only registers + exposes the def.
  if (window.AppUIPanelApp) {
    try { window.AppUIPanelApp.registerSidebarType(DEF); } catch (_e) {}
  }
  window.ThreeGppSidebar = DEF;
})();
