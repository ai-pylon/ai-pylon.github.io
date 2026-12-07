(() => {
  'use strict';
  const APP_ID = 'platform/gpt_worker';
  const STATES = [
    'research_pending', 'research_claimed', 'ready',
    'archive_claimed', 'archive_hold', 'done', 'failed',
  ];
  let app, statusEl, cardsEl, nsChipsEl, tbodyEl, logEl, nsInput, stateSelect, keyInput;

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
  const fmtTs = (ts) => (ts ? new Date(ts * 1000).toLocaleString() : '—');

  function renderCounts(counts, cap) {
    cardsEl.replaceChildren();
    const total = Object.values(counts || {}).reduce((a, b) => a + b, 0);
    const items = [['Total Jobs', total], ['Archive Cap / NS', cap ?? 1]];
    for (const s of STATES) items.push([s, counts?.[s] || 0]);
    for (const [label, val] of items) {
      const card = el('div', null, 'gw-card');
      card.append(el('div', label, 'gw-card-label'), el('div', String(val), 'gw-card-val'));
      cardsEl.append(card);
    }
  }

  function renderNamespaces(namespaces) {
    nsChipsEl.replaceChildren();
    const cur = (nsInput.value || '').trim();
    const mk = (label, val) => {
      const b = btn(label, () => { nsInput.value = val; void refresh(); }, cur === val);
      return b;
    };
    nsChipsEl.append(mk('All namespaces', ''));
    for (const item of namespaces || []) {
      nsChipsEl.append(mk(`${item.namespace} (${item.count})`, item.namespace));
    }
  }

  function renderJobs(jobs) {
    tbodyEl.replaceChildren();
    if (!jobs.length) {
      const tr = el('tr');
      const td = el('td', 'No jobs found.', 'gw-status');
      td.colSpan = 9;
      tr.append(td);
      tbodyEl.append(tr);
      return;
    }
    for (const j of jobs) {
      const tr = el('tr');
      tr.append(
        el('td', j.namespace || '—', 'gw-mono'),
        el('td', j.item_key, 'gw-mono'),
        (() => { const td = el('td'); td.append(el('span', j.state, 'gw-pill ' + j.state)); return td; })(),
        el('td', `${j.attempts} / f${j.fence}`),
        el('td', j.evidence_ref || '—', 'gw-mono'),
        el('td', j.result_ref || '—', 'gw-mono'),
        el('td', j.reason || '—'),
        el('td', j.id, 'gw-mono'),
        (() => {
          const td = el('td');
          td.append(el('div', fmtTs(j.updated), 'gw-status'));
          if (j.state === 'archive_hold') {
            const acts = el('div', null, 'gw-actions');
            acts.append(
              btn('Committed', () => reconcile(j.id, 'verified_committed')),
              btn('No Effect', () => reconcile(j.id, 'verified_no_effect')),
            );
            td.append(acts);
          }
          return td;
        })(),
      );
      tbodyEl.append(tr);
    }
  }

  async function refresh() {
    const ns = (nsInput.value || '').trim();
    localStorage.setItem('pylon.gpt_worker.ns', ns);
    tell('Loading GPT Worker queue…');
    try {
      const st = await api('status', { all_owners: true });
      renderCounts(st.counts || {}, st.archive_capacity_per_namespace);
      renderNamespaces(st.namespaces || []);
      const args = { all_owners: true, limit: 100 };
      if (ns) args.namespace = ns;
      if (stateSelect.value) args.state = stateSelect.value;
      const ls = await api('list_jobs', args);
      renderJobs(ls.jobs || []);
      tell(`Loaded ${(ls.jobs || []).length} job(s)${ns ? ` in namespace "${ns}"` : ' across all namespaces'}.`);
    } catch (e) {
      tell('Load failed: ' + e.message);
      logEl.textContent = e.message;
    }
  }

  async function enqueueItem() {
    const ns = (nsInput.value || '').trim();
    const key = (keyInput.value || '').trim();
    if (!ns || !key) { tell('Namespace and item_key are required.'); return; }
    try {
      const r = await api('enqueue', { namespace: ns, item_key: key, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      keyInput.value = '';
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Enqueue failed: ' + e.message);
    }
  }

  async function reconcile(jobId, review) {
    const ref = window.prompt(`Review reference for ${jobId} (${review}):`, 'manual-ui-check');
    if (!ref) return;
    try {
      const r = await api('reconcile_archive', { job_id: jobId, review, review_ref: ref, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Reconcile failed: ' + e.message);
    }
  }

  async function syncLog() {
    try {
      const r = await api('sync_log', { confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Synced ${r.pushed || 0} event(s) to Run Log (cursor ${r.after}).`);
    } catch (e) {
      logEl.textContent = e.message;
      tell('Sync failed: ' + e.message);
    }
  }

  async function verifyRunner() {
    const pid = 'probe-ui-' + Date.now();
    try {
      const r = await api('verify_runner', { probe_id: pid, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Submitted Work Runner probe ${pid}.`);
    } catch (e) {
      logEl.textContent = e.message;
      tell('Verify runner failed: ' + e.message);
    }
  }

  function mount(host) {
    const root = el('div', null, 'gw-main');

    const bar = el('div', null, 'gw-bar');
    nsInput = el('input', null, 'gw-input');
    nsInput.placeholder = 'All namespaces (or filter…)';
    nsInput.value = localStorage.getItem('pylon.gpt_worker.ns') || '';
    stateSelect = el('select', null, 'gw-select');
    stateSelect.append(el('option', 'All states'));
    stateSelect.firstChild.value = '';
    for (const s of STATES) {
      const o = el('option', s);
      o.value = s;
      stateSelect.append(o);
    }
    stateSelect.onchange = refresh;
    bar.append(
      nsInput, stateSelect,
      btn('Refresh', refresh, true),
      btn('Sync to Run Log', syncLog),
      btn('Verify Work Runner', verifyRunner),
    );

    const eqBar = el('div', null, 'gw-bar');
    keyInput = el('input', null, 'gw-input');
    keyInput.placeholder = 'item_key to enqueue…';
    keyInput.style.minWidth = '240px';
    eqBar.append(keyInput, btn('Enqueue Item', enqueueItem));

    statusEl = el('div', 'Loading…', 'gw-status');
    nsChipsEl = el('div', null, 'gw-bar');
    cardsEl = el('div', null, 'gw-cards');

    const wrap = el('div', null, 'gw-table-wrap');
    const table = el('table', null, 'gw-table');
    const thead = el('thead');
    const htr = el('tr');
    for (const h of ['Namespace', 'Item Key', 'State', 'Attempts / Fence', 'Evidence Ref', 'Result Ref', 'Reason', 'Job ID', 'Updated / Actions']) {
      htr.append(el('th', h));
    }
    thead.append(htr);
    tbodyEl = el('tbody');
    table.append(thead, tbodyEl);
    wrap.append(table);

    logEl = el('pre', '', 'gw-log');
    root.append(bar, eqBar, statusEl, nsChipsEl, cardsEl, wrap, logEl);
    host.append(root);
    void refresh();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'platform-gpt_worker',
      title: 'GPT Worker',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }, { id: 'sync', label: 'Sync to Run Log' }] },
      onAction: (_m, id) => {
        if (id === 'refresh') void refresh();
        if (id === 'sync') void syncLog();
      },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
