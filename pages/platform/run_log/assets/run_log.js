(() => {
  'use strict';
  const APP_ID = 'platform/run_log';
  let app, statusEl, appFilterInput, runsEl, cardsEl, tbodyEl, destInput, logEl;
  let activeRunId = null;

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const btn = (label, fn, primary = false) => {
    const b = el('button', label, primary ? 'btn primary' : 'btn');
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const api = async (op, args = {}) => {
    const d = await AppUIApi.operation(APP_ID, op, args, { timeout: 60000 });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  const tell = (msg) => {
    if (statusEl) statusEl.textContent = msg;
    app?.setStatus?.(msg);
  };

  function renderRuns(runs) {
    runsEl.replaceChildren();
    if (!runs.length) {
      runsEl.append(el('div', 'No runs recorded yet.', 'rl-status'));
      return;
    }
    for (const r of runs) {
      const card = el('div', null, 'rl-run' + (r.run_id === activeRunId ? ' active' : ''));
      card.onclick = () => selectRun(r.run_id);
      card.append(
        el('div', r.run_id, 'rl-run-id'),
        el('div', `${r.app || 'generic'} · ${r.total_events || 0} events · ${r.updated_at || ''}`, 'rl-run-meta'),
      );
      runsEl.append(card);
    }
  }

  function renderDetail(d) {
    cardsEl.replaceChildren();
    const lv = d.last_verified;
    const fails = (d.failures || []).length;
    const summary = [
      ['Run ID', d.run_id],
      ['App', d.app || '—'],
      ['Total Events', String(d.total_events || 0)],
      ['Failures', String(fails)],
      ['Last Verified', lv ? `#${lv.seq} ${lv.item_id || lv.message || ''}` : 'None'],
    ];
    for (const [k, v] of summary) {
      const c = el('div', null, 'rl-card');
      c.append(el('div', k, 'rl-card-label'), el('div', v, 'rl-card-val'));
      cardsEl.append(c);
    }

    tbodyEl.replaceChildren();
    const events = d.events || [];
    if (!events.length) {
      const tr = el('tr');
      const td = el('td', 'No events.', 'rl-status');
      td.colSpan = 7;
      tr.append(td);
      tbodyEl.append(tr);
      return;
    }
    for (const ev of events) {
      const tr = el('tr');
      const isErr = ev.status === 'failed' || ev.status === 'error';
      const isOk = ev.verified || ev.status === 'verified' || ev.status === 'done';
      const pillCls = isErr ? 'rl-pill err' : (isOk ? 'rl-pill ok' : 'rl-pill');
      tr.append(
        el('td', String(ev.seq), 'rl-mono'),
        el('td', ev.at || '', 'rl-mono'),
        el('td', ev.kind || 'event'),
        (() => { const td = el('td'); td.append(el('span', ev.status || 'info', pillCls)); return td; })(),
        el('td', ev.item_id || '—', 'rl-mono'),
        el('td', ev.message || ''),
        el('td', ev.data ? JSON.stringify(ev.data) : '—', 'rl-mono'),
      );
      tbodyEl.append(tr);
    }
  }

  async function selectRun(runId) {
    activeRunId = runId;
    destInput.value = `vfs://gdrive://run-logs/${runId}.jsonl`;
    tell(`Loading run "${runId}"…`);
    try {
      const d = await api('get_run', { run_id: runId, limit: 200 });
      renderDetail(d);
      tell(`Loaded run "${runId}" (${d.total_events || 0} events).`);
      void refreshRuns(false);
    } catch (e) {
      tell('Load run failed: ' + e.message);
      logEl.textContent = e.message;
    }
  }

  async function refreshRuns(autoSelect = true) {
    const appFilter = (appFilterInput.value || '').trim();
    const args = { limit: 50 };
    if (appFilter) args.app = appFilter;
    try {
      const d = await api('list_runs', args);
      const runs = d.runs || [];
      renderRuns(runs);
      if (autoSelect && !activeRunId && runs.length) {
        await selectRun(runs[0].run_id);
      } else if (autoSelect) {
        tell(`Loaded ${runs.length} run(s).`);
      }
    } catch (e) {
      tell('List runs failed: ' + e.message);
      logEl.textContent = e.message;
    }
  }

  async function exportJsonl() {
    if (!activeRunId) { tell('Select a run first.'); return; }
    const dest = (destInput.value || '').trim();
    if (!dest) { tell('Enter dest_vfs path.'); return; }
    try {
      const r = await api('export_jsonl', { run_id: activeRunId, dest_vfs: dest, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Exported ${r.lines || 0} lines to ${dest}.`);
    } catch (e) {
      logEl.textContent = e.message;
      tell('Export failed: ' + e.message);
    }
  }

  function mount(host) {
    const root = el('div', null, 'rl-main');

    const left = el('div', null, 'rl-col');
    const lbar = el('div', null, 'rl-bar');
    appFilterInput = el('input', null, 'rl-input');
    appFilterInput.placeholder = 'Filter by app…';
    appFilterInput.style.flex = '1';
    lbar.append(appFilterInput, btn('Refresh', () => refreshRuns(true), true));
    runsEl = el('div', null, 'rl-runs');
    left.append(lbar, runsEl);

    const right = el('div', null, 'rl-col');
    statusEl = el('div', 'Loading runs…', 'rl-status');
    cardsEl = el('div', null, 'rl-cards');

    const expBar = el('div', null, 'rl-bar');
    destInput = el('input', null, 'rl-input');
    destInput.placeholder = 'vfs://gdrive://run-logs/<run_id>.jsonl';
    destInput.style.flex = '1';
    expBar.append(destInput, btn('Export JSONL', exportJsonl));

    const wrap = el('div', null, 'rl-table-wrap');
    const table = el('table', null, 'rl-table');
    const thead = el('thead');
    const htr = el('tr');
    for (const h of ['Seq', 'At (UTC)', 'Kind', 'Status', 'Item ID', 'Message', 'Data']) {
      htr.append(el('th', h));
    }
    thead.append(htr);
    tbodyEl = el('tbody');
    table.append(thead, tbodyEl);
    wrap.append(table);

    logEl = el('pre', '', 'rl-log');
    right.append(statusEl, cardsEl, expBar, wrap, logEl);

    root.append(left, right);
    host.append(root);
    void refreshRuns(true);
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'platform-run_log',
      title: 'Run Log',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }] },
      onAction: (_m, id) => {
        if (id === 'refresh') void refreshRuns(true);
      },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
