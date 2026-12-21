/* admin.js — Stats drawer (#58) and VIS Admin panel with confirm & summarize job (#59). */
(function (global) {
  'use strict';

  var P = global.PylonDBViewer;

  P.toggleStatsDrawer = async function () {
    var el = document.getElementById('pdb-stats-drawer');
    document.getElementById('pdb-admin-drawer').classList.remove('open');
    if (el.classList.contains('open')) {
      el.classList.remove('open');
      return;
    }
    el.classList.add('open');
    if (!P.state.path) {
      el.innerHTML = '<div style="display:flex;justify-content:space-between"><b>Statistics</b><button class="pdb-btn sm" id="pdb-st-close">✕</button></div><div class="pdb-muted" style="margin-top:8px">Open a database first.</div>';
      document.getElementById('pdb-st-close').onclick = function () { el.classList.remove('open'); };
      return;
    }
    el.innerHTML = '<div class="pdb-skel"></div><div class="pdb-skel"></div>';
    var r = await P.api('stats', { path: P.state.path }, { cache: true });
    if (!r.ok) {
      el.innerHTML = '<div class="pdb-err">' + P.esc(r.error || 'Stats failed') + '</div>';
      return;
    }
    var st = r.stats || {};
    var ptn = st.per_type_nodes || {};
    var maxCnt = Math.max(1, Math.max.apply(null, Object.values(ptn).concat([1])));
    var bars = Object.keys(ptn).sort(function (a, b) { return ptn[b] - ptn[a]; }).map(function (t) {
      var pct = Math.round((ptn[t] / maxCnt) * 100);
      return '<div class="pdb-bar-row">' +
        '<span class="pdb-chip" style="' + P.typeStyle(t) + ';min-width:110px">' + P.esc(t) + '</span>' +
        '<div class="pdb-bar-track"><div class="pdb-bar-fill" style="width:' + pct + '%"></div></div>' +
        '<span class="pdb-muted" style="min-width:56px;text-align:right">' + ptn[t].toLocaleString() + '</span>' +
      '</div>';
    }).join('');

    var mtimeStr = st.mtime ? new Date(st.mtime * 1000).toLocaleString() : '—';
    el.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
        '<b>Database Statistics</b>' +
        '<button class="pdb-btn sm" id="pdb-st-close">✕</button>' +
      '</div>' +
      '<table class="pdb-table" style="margin-bottom:12px"><tbody>' +
        '<tr><th>Nodes</th><td>' + (st.nodes || 0).toLocaleString() + '</td><th>Edges</th><td>' + (st.edges || 0).toLocaleString() + '</td></tr>' +
        '<tr><th>Types</th><td>' + (st.types || 0) + '</td><th>Roots</th><td>' + (st.root_count || 0).toLocaleString() + '</td></tr>' +
        '<tr><th>Schema</th><td>' + P.esc(st.schema_version || '4') + '</td><th>File size</th><td>' + P.fmtBytes(st.file_size) + '</td></tr>' +
        '<tr><th>FTS5</th><td>' + (st.has_fts ? 'Yes' : 'No') + '</td><th>Vectors</th><td>' + (st.has_vectors ? ('Yes (' + (st.vector_count || 0) + ')') : 'No') + '</td></tr>' +
        '<tr><th>Modified</th><td colspan="3">' + P.esc(mtimeStr) + '</td></tr>' +
      '</tbody></table>' +
      '<div style="font-weight:600;font-size:12px;margin-bottom:6px">Nodes by Type</div>' +
      (bars || '<div class="pdb-muted">No nodes</div>');

    document.getElementById('pdb-st-close').onclick = function () { el.classList.remove('open'); };
  };

  P.toggleAdminDrawer = async function () {
    var el = document.getElementById('pdb-admin-drawer');
    document.getElementById('pdb-stats-drawer').classList.remove('open');
    if (el.classList.contains('open')) {
      el.classList.remove('open');
      return;
    }
    el.classList.add('open');
    await P.renderAdminDrawer();
  };

  P.renderAdminDrawer = async function () {
    var el = document.getElementById('pdb-admin-drawer');
    el.innerHTML = '<div class="pdb-skel"></div>';
    var r = await P.api('vis_registry', { probe: true });
    var regs = (r && r.ok && r.registry) ? r.registry : {};
    P.state.aliases = regs;

    var rows = Object.keys(regs).sort().map(function (a) {
      var v = regs[a] || {};
      var ok = v.reachable !== false;
      return '<div class="pdb-alias-row">' +
        '<div style="min-width:0;flex:1">' +
          '<div><b>' + P.esc(a) + '</b> <span class="pdb-badge">' + (ok ? 'ok' : 'dead') + '</span></div>' +
          '<div class="pdb-muted" style="font-size:11px">' + P.esc(v.path || '') + '</div>' +
          '<div class="pdb-muted" style="font-size:11px">summary: ' + P.esc(v.summary_field || 'description') +
            (v.levels ? ' · levels: ' + P.esc(v.levels.join(', ')) : '') + '</div>' +
        '</div>' +
        '<div style="display:flex;gap:4px">' +
          '<button class="pdb-btn sm" data-sum-alias="' + P.esc(a) + '" title="Run summarize job">Summarize</button>' +
          '<button class="pdb-btn sm danger" data-del-alias="' + P.esc(a) + '">Remove</button>' +
        '</div>' +
      '</div>';
    }).join('');

    el.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
        '<b>VIS Provider Admin</b>' +
        '<div style="display:flex;gap:4px">' +
          '<button class="pdb-btn sm" id="pdb-adm-prune">Prune dead</button>' +
          '<button class="pdb-btn sm" id="pdb-adm-close">✕</button>' +
        '</div>' +
      '</div>' +
      '<div style="margin-bottom:12px">' + (rows || '<div class="pdb-muted">No aliases registered.</div>') + '</div>' +
      '<div class="pdb-card" style="margin-bottom:0">' +
        '<h3>Register / Update Alias</h3>' +
        '<div style="display:flex;flex-direction:column;gap:6px">' +
          '<input id="pdb-reg-alias" type="text" placeholder="Alias name (e.g. mkdoc)" value="' + P.esc(P.state.alias || '') + '">' +
          '<input id="pdb-reg-path" type="text" placeholder="Path to .pylondb" value="' + P.esc(P.state.path || '') + '">' +
          '<input id="pdb-reg-levels" type="text" placeholder="Browsable levels (comma-sep, optional)">' +
          '<input id="pdb-reg-sum" type="text" placeholder="summary_field (default: description)" value="description">' +
          '<button class="pdb-btn primary" id="pdb-reg-save">Register Alias</button>' +
          '<div id="pdb-adm-msg" class="pdb-muted"></div>' +
        '</div>' +
      '</div>';

    document.getElementById('pdb-adm-close').onclick = function () { el.classList.remove('open'); };
    document.getElementById('pdb-adm-prune').onclick = async function () {
      if (!confirm('Remove all unreachable local VIS aliases?')) return;
      var pr = await P.api('vis_registry', { probe: true, prune: true, confirm: true });
      if (pr.ok) { P.toast('Pruned unreachable aliases'); P.renderAdminDrawer(); }
    };
    document.getElementById('pdb-reg-save').onclick = async function () {
      var alias = document.getElementById('pdb-reg-alias').value.trim();
      var path = document.getElementById('pdb-reg-path').value.trim();
      var levels = document.getElementById('pdb-reg-levels').value.trim();
      var sf = document.getElementById('pdb-reg-sum').value.trim() || 'description';
      var msg = document.getElementById('pdb-adm-msg');
      if (!alias || !path) { msg.textContent = 'Alias and path are required.'; return; }
      if (!confirm('Register VIS alias "' + alias + '" -> ' + path + '?')) return;
      var res = await P.api('vis_register', { alias: alias, path: path, levels: levels || null, summary_field: sf, confirm: true });
      if (!res.ok) { msg.innerHTML = '<span style="color:var(--color-error)">' + P.esc(res.error || 'Failed') + '</span>'; return; }
      P.toast('Registered ' + alias);
      P.renderAdminDrawer();
    };

    el.querySelectorAll('[data-del-alias]').forEach(function (btn) {
      btn.onclick = async function () {
        var a = btn.dataset.delAlias;
        if (!confirm('Unregister VIS alias "' + a + '"?')) return;
        var res = await P.api('vis_unregister', { alias: a, confirm: true });
        if (res.ok) { P.toast('Removed ' + a); P.renderAdminDrawer(); }
      };
    });

    el.querySelectorAll('[data-sum-alias]').forEach(function (btn) {
      btn.onclick = async function () {
        var a = btn.dataset.sumAlias;
        if (!confirm('Queue background LLM summarize pass (budget=40) for "' + a + '"?')) return;
        var msg = document.getElementById('pdb-adm-msg');
        msg.textContent = 'Submitting summarize job for "' + a + '"…';
        if (global.AppUIApi && typeof global.AppUIApi.runJob === 'function') {
          try {
            // runJob(appId, op, body, options): the op runs AS the work_runner job (so no as_job in its own args)
            var jr = await global.AppUIApi.runJob(P.APP_ID, 'vis_summarize',
              { alias: a, budget: 40, confirm: true },
              { timeout: 3600, label: 'pylondb summarize ' + a,
                onProgress: function (p) { msg.textContent = 'Job status: running' + (p && p.detail ? ' - ' + p.detail : ''); } });
            msg.textContent = jr && jr.ok ? 'Summarize complete.' : (jr && jr.error || 'Summarize finished.');
            P.toast('Summarize finished for ' + a);
            return;
          } catch (_e) { /* fall through to direct polling */ }
        }
        var res = await P.api('vis_summarize', { alias: a, budget: 40, as_job: true, confirm: true });
        if (!res.ok || !res.job_id) {
          msg.textContent = res.error || 'Could not queue summarize job';
          return;
        }
        var jid = res.job_id;
        msg.textContent = 'Job #' + jid + ': queued…';
        P.toast('Summarize job queued: ' + jid);
        // Poll work_runner.get until terminal state (#59)
        var polls = 0;
        var poll = async function () {
          polls += 1;
          try {
            var r = await fetch('/v1/apps/platform/work_runner/get', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ job_id: jid })
            });
            var d = await r.json();
            var st = (d && (d.status || (d.job && d.job.status))) || 'unknown';
            msg.textContent = 'Job #' + jid + ': ' + st;
            if (st === 'done' || st === 'completed' || st === 'failed' || st === 'cancelled' || polls >= 120) {
              return;
            }
          } catch (_pe) { return; }
          setTimeout(poll, 1500);
        };
        setTimeout(poll, 1200);
      };
    });
  };
})(window);
