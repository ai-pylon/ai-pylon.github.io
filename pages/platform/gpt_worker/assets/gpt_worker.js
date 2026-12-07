(() => {
  'use strict';
  const APP_ID = 'platform/gpt_worker';
  const STATE_META = {
    research_pending: { label: 'Queued', icon: '⏳', step: 0, desc: 'Waiting for a research worker to pick up.' },
    research_claimed: { label: 'Researching', icon: '🔎', step: 1, desc: 'Currently being researched & verified.' },
    ready:            { label: 'Ready to Archive', icon: '📦', step: 2, desc: 'Research verified; waiting for the single archive writer.' },
    archive_claimed:  { label: 'Archiving', icon: '🔒', step: 2, desc: 'Archive writer holds the exclusive lane lease.' },
    archive_hold:     { label: 'Archive Hold', icon: '⚠️', step: 2, desc: 'Paused after an uncertain write or expired lease. Reconcile before next archive.' },
    done:             { label: 'Done', icon: '✓', step: 3, desc: 'Verified and completed.' },
    failed:           { label: 'Failed', icon: '✕', step: 1, desc: 'Stopped after retries or validation failure.' },
  };
  const STATES = Object.keys(STATE_META);

  let app, kpisEl, alertEl, chipsEl, toastEl, gridEl, tbodyEl, detailEl, logEl;
  let searchInput, stateSelect, eqNsInput, eqKeyInput, autoChk;
  let activeNs = localStorage.getItem('pylon.gpt_worker.ns') || '';
  let allJobs = [];
  let selectedJobId = null;
  let autoTimer = null;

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

  function tell(msg, tone = '') {
    if (toastEl) {
      toastEl.textContent = msg;
      toastEl.className = 'gw-toast' + (tone ? ' ' + tone : '');
    }
    app?.setStatus?.(msg);
  }

  function relTime(ts) {
    if (!ts) return '—';
    const sec = Math.max(0, Math.round(Date.now() / 1000 - ts));
    if (sec < 60) return `${sec}s ago`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
    return `${Math.floor(sec / 86400)}d ago`;
  }
  const fullTime = (ts) => (ts ? new Date(ts * 1000).toLocaleString() : '—');

  function pill(state) {
    const m = STATE_META[state] || { label: state, icon: '•' };
    const p = el('span', `${m.icon} ${m.label}`, `gw-pill ${state}`);
    p.title = m.desc || state;
    return p;
  }

  function renderRefNode(val) {
    if (!val) return el('span', '—', 'gw-item-sub');
    if (/^https?:\/\//i.test(val)) {
      const a = el('a', val, 'gw-link');
      a.href = val; a.target = '_blank'; a.rel = 'noopener';
      return a;
    }
    return el('span', val);
  }

  function renderKpis(counts, cap) {
    kpisEl.replaceChildren();
    const c = (k) => Number(counts?.[k] || 0);
    const total = Object.values(counts || {}).reduce((a, b) => a + Number(b || 0), 0);
    const inProg = c('research_pending') + c('research_claimed') + c('archive_claimed');
    const ready = c('ready');
    const done = c('done');
    const attention = c('archive_hold') + c('failed');

    const cards = [
      { label: 'Total Jobs', val: total, hint: `Archive limit: ${cap ?? 1} / namespace`, cls: '' },
      { label: 'Completed', val: done, hint: total ? `${Math.round((done / total) * 100)}% finished` : 'No jobs yet', cls: done ? 'ok' : '' },
      { label: 'In Progress', val: inProg, hint: `${c('research_pending')} queued · ${c('research_claimed')} researching · ${c('archive_claimed')} archiving`, cls: inProg ? 'warn' : '' },
      { label: 'Ready to Archive', val: ready, hint: 'Verified & waiting for archive lane', cls: '' },
      { label: 'Needs Attention', val: attention, hint: `${c('archive_hold')} archive hold · ${c('failed')} failed`, cls: attention ? 'err' : '' },
    ];
    for (const k of cards) {
      const box = el('div', null, 'gw-kpi ' + k.cls);
      box.append(el('div', k.label, 'gw-kpi-label'), el('div', String(k.val), 'gw-kpi-val'), el('div', k.hint, 'gw-kpi-hint'));
      kpisEl.append(box);
    }

    alertEl.replaceChildren();
    alertEl.style.display = c('archive_hold') > 0 ? 'flex' : 'none';
    if (c('archive_hold') > 0) {
      alertEl.append(
        el('div', `⚠️ ${c('archive_hold')} job(s) are in Archive Hold. Verify the destination state and click a held job to reconcile before archiving resumes.`),
        btn('Show Held Jobs', () => { stateSelect.value = 'archive_hold'; void refresh(); }),
      );
    }
  }

  function renderNamespaces(namespaces) {
    chipsEl.replaceChildren();
    const total = (namespaces || []).reduce((a, x) => a + (x.count || 0), 0);
    const addChip = (label, ns) => {
      const b = el('button', label, 'gw-chip' + (activeNs === ns ? ' active' : ''));
      b.type = 'button';
      b.onclick = () => {
        activeNs = ns;
        localStorage.setItem('pylon.gpt_worker.ns', ns);
        if (eqNsInput && ns) eqNsInput.value = ns;
        void refresh();
      };
      chipsEl.append(b);
    };
    addChip(`All namespaces (${total})`, '');
    for (const item of namespaces || []) {
      addChip(`${item.namespace} (${item.count})`, item.namespace);
    }
  }

  function filteredJobs() {
    const q = (searchInput?.value || '').trim().toLowerCase();
    if (!q) return allJobs;
    return allJobs.filter((j) =>
      [j.item_key, j.namespace, j.state, j.evidence_ref, j.result_ref, j.reason, j.id]
        .some((v) => String(v || '').toLowerCase().includes(q)));
  }

  function renderDetail(job) {
    detailEl.replaceChildren();
    if (!job) {
      gridEl.classList.remove('has-detail');
      detailEl.style.display = 'none';
      return;
    }
    gridEl.classList.add('has-detail');
    detailEl.style.display = 'flex';

    const head = el('div', null, 'gw-detail-head');
    const titleWrap = el('div');
    titleWrap.append(el('h3', job.item_key, 'gw-detail-title'), el('div', `${job.namespace} · updated ${relTime(job.updated)}`, 'gw-item-sub'));
    const closeBtn = btn('✕', () => { selectedJobId = null; renderTable(); renderDetail(null); });
    head.append(titleWrap, closeBtn);

    const m = STATE_META[job.state] || { step: 0, desc: '' };
    const steps = el('div', null, 'gw-steps');
    ['1. Queued', '2. Research', '3. Archive', '4. Done'].forEach((label, idx) => {
      let cls = 'gw-step';
      if (job.state === 'done' || idx < m.step) cls += ' done';
      else if (idx === m.step) cls += (job.state === 'archive_hold' || job.state === 'failed') ? ' hold' : ' active';
      steps.append(el('div', label, cls));
    });

    const desc = el('div', m.desc, 'gw-item-sub');

    const kv = el('div', null, 'gw-kv');
    const row = (k, nodeOrText) => {
      kv.append(el('div', k, 'gw-kv-k'));
      const v = el('div', null, 'gw-kv-v');
      if (typeof nodeOrText === 'string') v.textContent = nodeOrText;
      else v.append(nodeOrText);
      kv.append(v);
    };
    row('Status', pill(job.state));
    row('Namespace', job.namespace);
    row('Job ID', job.id);
    row('Attempts / Fence', `${job.attempts} attempt(s) · fence #${job.fence}`);
    row('Evidence Ref', renderRefNode(job.evidence_ref));
    row('Result Ref', renderRefNode(job.result_ref));
    row('Reason', job.reason || '—');
    row('Created', fullTime(job.created));
    row('Updated', fullTime(job.updated));
    if (job.owner_short) row('Worker Owner', job.owner_short);

    detailEl.append(head, steps, desc, kv);

    if (job.state === 'archive_hold') {
      const box = el('div', null, 'gw-actions');
      box.append(
        btn('✓ Mark Verified Committed', () => reconcile(job.id, 'verified_committed'), true),
        btn('↺ Mark Verified No Effect', () => reconcile(job.id, 'verified_no_effect')),
      );
      detailEl.append(box);
    }
  }

  function renderTable() {
    tbodyEl.replaceChildren();
    const list = filteredJobs();
    if (!list.length) {
      const tr = el('tr');
      const td = el('td', 'No matching jobs. Try clearing the search filter or enqueueing a new item.', 'gw-empty');
      td.colSpan = 5;
      tr.append(td);
      tbodyEl.append(tr);
      return;
    }
    for (const j of list) {
      const tr = el('tr', null, j.id === selectedJobId ? 'selected' : '');
      tr.onclick = () => {
        selectedJobId = j.id;
        renderTable();
        renderDetail(j);
      };

      const itemTd = el('td');
      itemTd.append(
        el('div', j.item_key, 'gw-item-title'),
        el('div', `${j.namespace} · #${j.id.slice(0, 8)}`, 'gw-item-sub'),
      );

      const statusTd = el('td');
      statusTd.append(pill(j.state));
      if (j.reason) statusTd.append(el('div', j.reason, 'gw-item-sub'));

      const refTd = el('td');
      if (j.result_ref) refTd.append(el('div', 'Result: ' + j.result_ref, 'gw-item-sub'));
      if (j.evidence_ref) refTd.append(el('div', 'Evidence: ' + j.evidence_ref, 'gw-item-sub'));
      if (!j.result_ref && !j.evidence_ref) refTd.append(el('span', '—', 'gw-item-sub'));

      const attTd = el('td', `${j.attempts} / f${j.fence}`, 'gw-item-sub');

      const timeTd = el('td');
      const rel = el('div', relTime(j.updated));
      rel.title = fullTime(j.updated);
      timeTd.append(rel, el('div', fullTime(j.updated), 'gw-item-sub'));

      tr.append(itemTd, statusTd, refTd, attTd, timeTd);
      tbodyEl.append(tr);
    }
  }

  async function refresh() {
    tell('Refreshing GPT Worker queue…');
    try {
      const st = await api('status', { all_owners: true });
      renderKpis(st.counts || {}, st.archive_capacity_per_namespace);
      renderNamespaces(st.namespaces || []);

      const args = { all_owners: true, limit: 100 };
      if (activeNs) args.namespace = activeNs;
      if (stateSelect.value) args.state = stateSelect.value;
      const ls = await api('list_jobs', args);
      allJobs = ls.jobs || [];

      if (selectedJobId && !allJobs.some((x) => x.id === selectedJobId)) {
        selectedJobId = null;
      }
      if (!selectedJobId && allJobs.length === 1) {
        selectedJobId = allJobs[0].id;
      }
      renderTable();
      renderDetail(allJobs.find((x) => x.id === selectedJobId) || null);
      tell(`Showing ${allJobs.length} job(s)${activeNs ? ` in "${activeNs}"` : ' across all namespaces'} · updated ${new Date().toLocaleTimeString()}`, 'ok');
    } catch (e) {
      tell('Failed to load queue: ' + e.message, 'err');
      logEl.textContent = e.message;
    }
  }

  async function enqueueItem() {
    const ns = (eqNsInput.value || activeNs || '').trim();
    const key = (eqKeyInput.value || '').trim();
    if (!ns || !key) { tell('Please enter both namespace and item key.', 'err'); return; }
    try {
      const r = await api('enqueue', { namespace: ns, item_key: key, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      eqKeyInput.value = '';
      tell(r.created ? `Enqueued "${key}" into "${ns}".` : `"${key}" already exists in "${ns}".`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Enqueue failed: ' + e.message, 'err');
    }
  }

  async function reconcile(jobId, review) {
    const ref = window.prompt(`Enter a verification reference for "${review}" on job ${jobId.slice(0, 8)}:`, 'manual-ui-verified');
    if (!ref) return;
    try {
      const r = await api('reconcile_archive', { job_id: jobId, review, review_ref: ref, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Reconciled job ${jobId.slice(0, 8)} as ${review}.`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Reconcile failed: ' + e.message, 'err');
    }
  }

  async function syncLog() {
    try {
      const r = await api('sync_log', { confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Synced ${r.pushed || 0} event(s) to Run Log (cursor ${r.after}).`, 'ok');
    } catch (e) {
      logEl.textContent = e.message;
      tell('Sync failed: ' + e.message, 'err');
    }
  }

  async function verifyRunner() {
    const pid = 'probe-ui-' + Date.now();
    try {
      const r = await api('verify_runner', { probe_id: pid, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Work Runner probe submitted (${r.job?.id || pid}).`, 'ok');
    } catch (e) {
      logEl.textContent = e.message;
      tell('Work Runner probe failed: ' + e.message, 'err');
    }
  }

  function toggleAuto() {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    if (autoChk.checked) {
      autoTimer = setInterval(() => void refresh(), 15000);
    }
  }

  function mount(host) {
    const root = el('div', null, 'gw-main');

    const hero = el('div', null, 'gw-hero');
    const hLeft = el('div');
    hLeft.append(
      el('h2', 'GPT Worker Queue', 'gw-hero-title'),
      el('p', 'Two-stage workflow queue: parallel research workers verify items, then a single exclusive archive writer commits changes safely.', 'gw-hero-sub'),
    );
    const pipe = el('div', null, 'gw-pipeline');
    ['⏳ Queued', '→', '🔎 Research (parallel)', '→', '📦 Ready', '→', '🔒 Archive (1 writer)', '→', '✓ Done']
      .forEach((t) => pipe.append(el('span', t, t === '→' ? '' : 'gw-stage-chip')));
    hLeft.append(pipe);

    const hRight = el('div', null, 'gw-hero-actions');
    const autoLbl = el('label', null, 'gw-chip');
    autoChk = el('input'); autoChk.type = 'checkbox'; autoChk.onchange = toggleAuto;
    autoLbl.append(autoChk, document.createTextNode(' Auto-refresh (15s)'));
    hRight.append(
      btn('↻ Refresh', refresh, true),
      btn('Sync to Run Log', syncLog),
      btn('Test Work Runner', verifyRunner),
      autoLbl,
    );
    hero.append(hLeft, hRight);

    kpisEl = el('div', null, 'gw-kpis');
    alertEl = el('div', null, 'gw-alert');
    alertEl.style.display = 'none';

    const toolbar = el('div', null, 'gw-toolbar');
    chipsEl = el('div', null, 'gw-chips');
    const filters = el('div', null, 'gw-filters');
    searchInput = el('input', null, 'gw-input');
    searchInput.placeholder = 'Search item, namespace, ref…';
    searchInput.oninput = renderTable;
    stateSelect = el('select', null, 'gw-select');
    const allOpt = el('option', 'All statuses'); allOpt.value = '';
    stateSelect.append(allOpt);
    for (const s of STATES) {
      const o = el('option', `${STATE_META[s].icon} ${STATE_META[s].label}`);
      o.value = s;
      stateSelect.append(o);
    }
    stateSelect.onchange = refresh;
    filters.append(searchInput, stateSelect);
    toolbar.append(chipsEl, filters);

    toastEl = el('div', 'Loading queue…', 'gw-toast');

    gridEl = el('div', null, 'gw-grid');
    const wrap = el('div', null, 'gw-table-wrap');
    const table = el('table', null, 'gw-table');
    const thead = el('thead');
    const htr = el('tr');
    for (const h of ['Item', 'Status', 'Evidence / Result', 'Attempts', 'Updated']) {
      htr.append(el('th', h));
    }
    thead.append(htr);
    tbodyEl = el('tbody');
    table.append(thead, tbodyEl);
    wrap.append(table);

    detailEl = el('aside', null, 'gw-detail');
    detailEl.style.display = 'none';
    gridEl.append(wrap, detailEl);

    const toolsBox = el('details', null, 'gw-details-box');
    toolsBox.append(el('summary', 'Manual Actions & Raw Output (Enqueue / Debug Log)'));
    const toolsBody = el('div', null, 'gw-details-body');
    const eqBar = el('div', null, 'gw-filters');
    eqNsInput = el('input', null, 'gw-input'); eqNsInput.placeholder = 'namespace (e.g. music-audit)'; eqNsInput.value = activeNs || 'music-audit';
    eqKeyInput = el('input', null, 'gw-input'); eqKeyInput.placeholder = 'item_key (e.g. verify-album-1)'; eqKeyInput.style.minWidth = '240px';
    eqBar.append(eqNsInput, eqKeyInput, btn('+ Enqueue Item', enqueueItem));
    logEl = el('pre', 'Action results will appear here.', 'gw-log');
    toolsBody.append(eqBar, logEl);
    toolsBox.append(toolsBody);

    root.append(hero, kpisEl, alertEl, toolbar, toastEl, gridEl, toolsBox);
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
