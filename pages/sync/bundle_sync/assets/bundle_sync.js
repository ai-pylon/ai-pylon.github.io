(() => {
  'use strict';
  const APP_ID = 'sync/bundle_sync';
  let app, toastEl, reposEl, artifactsEl, packsWrap, logEl;
  let expRepoSel, expOutInput, expFullChk, impPathInput, impMergeChk, zipOutInput;
  const packCheckboxes = new Map();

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
    const d = await AppUIApi.operation(APP_ID, op, args, { timeout: 180000 });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  function tell(msg, tone = '') {
    if (toastEl) {
      toastEl.textContent = msg;
      toastEl.className = 'bs-toast' + (tone ? ' ' + tone : '');
    }
    app?.setStatus?.(msg);
  }
  const fmtBytes = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? (b / 1024).toFixed(1) + ' KB' : b + ' B');

  function renderRepos(repos) {
    reposEl.replaceChildren();
    for (const r of repos || []) {
      const card = el('div', null, 'bs-card');
      const head = el('div', null, 'bs-row');
      head.append(
        el('h3', r.name),
        el('span', `${r.branch} @ ${r.head}`, 'bs-pill'),
        el('span', r.dirty ? `${r.dirty} uncommitted` : 'clean', 'bs-pill ' + (r.dirty ? 'warn' : 'ok')),
      );
      const wm = r.last_export_sha
        ? `Last export: ${r.last_export_sha} (+${r.commits_since_export ?? '?'} new commit(s))`
        : 'No bundle exported yet (first export will include full history).';
      card.append(head, el('div', wm, 'bs-mono'));
      reposEl.append(card);
    }
  }

  function renderPacks(packs) {
    packsWrap.replaceChildren();
    packCheckboxes.clear();
    if (!packs.length) {
      packsWrap.append(el('div', 'No optional pylon-apps-* packs detected.', 'bs-mono'));
      return;
    }
    for (const p of packs) {
      const lbl = el('label', null, 'bs-row');
      const chk = el('input');
      chk.type = 'checkbox';
      chk.checked = false;
      packCheckboxes.set(p.name, chk);
      lbl.append(chk, el('span', `${p.name} (${p.visibility})`));
      packsWrap.append(lbl);
    }
  }

  function renderArtifacts(items) {
    artifactsEl.replaceChildren();
    if (!items.length) {
      artifactsEl.append(el('div', 'No bundles or zips in outbox yet.', 'bs-mono'));
      return;
    }
    for (const a of items) {
      const row = el('div', null, 'bs-item');
      const left = el('div');
      left.append(el('div', a.name), el('div', a.path, 'bs-mono'));
      const right = el('div', null, 'bs-row');
      right.append(el('span', `${fmtBytes(a.bytes)} · ${new Date(a.modified).toLocaleString()}`, 'bs-mono'));
      if (a.name.endsWith('.bundle')) {
        right.append(btn('Use for Import', () => { impPathInput.value = a.path; }));
      }
      row.append(left, right);
      artifactsEl.append(row);
    }
  }

  async function refresh() {
    tell('Loading Bundle Sync status…');
    try {
      const d = await api('status');
      renderRepos(d.repos || []);
      renderPacks(d.packs || []);
      renderArtifacts(d.artifacts || []);
      if (!expOutInput.value && d.outbox) expOutInput.placeholder = d.outbox;
      tell(`Ready · outbox: ${d.outbox}`, 'ok');
    } catch (e) {
      tell('Status failed: ' + e.message, 'err');
      logEl.textContent = e.message;
    }
  }

  async function doExportBundle() {
    tell('Running boundary guard & creating git bundle…');
    try {
      const r = await api('export_bundle', {
        repo: expRepoSel.value,
        out_dir: expOutInput.value.trim() || undefined,
        full: expFullChk.checked,
        confirm: true,
      });
      logEl.textContent = JSON.stringify(r, null, 2);
      const n = (r.created || []).length;
      tell(n ? `Created ${n} boundary-checked bundle(s) in ${r.out_dir}.` : 'No new commits to export.', 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Export failed: ' + e.message, 'err');
    }
  }

  async function doImportBundle() {
    const bp = (impPathInput.value || '').trim();
    if (!bp) { tell('Enter a .bundle file or directory path to import.', 'err'); return; }
    tell(`Verifying and importing ${bp}…`);
    try {
      const r = await api('import_bundle', { bundle_path: bp, merge: impMergeChk.checked, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Imported ${(r.imported || []).length} bundle(s).`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Import failed: ' + e.message, 'err');
    }
  }

  async function doBootstrapZip() {
    const packs = [...packCheckboxes.entries()].filter(([, c]) => c.checked).map(([name]) => name);
    tell('Building clean bootstrap zip (excluding data/, secrets, caches)…');
    try {
      const r = await api('export_bootstrap_zip', {
        out_path: zipOutInput.value.trim() || undefined,
        include_packs: packs,
        confirm: true,
      });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Created ${r.path} (${r.files} files, ${fmtBytes(r.bytes)}).`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Bootstrap zip failed: ' + e.message, 'err');
    }
  }

  function mount(host) {
    const root = el('div', null, 'bs-main');

    const hero = el('div', null, 'bs-hero');
    const hl = el('div');
    hl.append(
      el('h2', 'Bundle Sync (Offline Core Sync)', 'bs-title'),
      el('p', 'Exchange boundary-guarded git bundles for core repos (pylon-server & pylon-client) with zero data/ or pack leakage, or build a clean initial bootstrap zip. CLI: cli bundle status|export|import|bootstrap-zip', 'bs-sub'),
    );
    hero.append(hl, btn('↻ Refresh', refresh, true));

    toastEl = el('div', 'Loading…', 'bs-toast');
    reposEl = el('div', null, 'bs-grid');

    const opsGrid = el('div', null, 'bs-grid');

    const expCard = el('div', null, 'bs-card');
    expCard.append(el('h3', '1. Export Core Git Bundle'));
    expRepoSel = el('select', null, 'bs-select');
    for (const [v, l] of [['all', 'Both core repos (server + client)'], ['server', 'pylon-server only'], ['client', 'pylon-client only']]) {
      const o = el('option', l); o.value = v; expRepoSel.append(o);
    }
    expOutInput = el('input', null, 'bs-input');
    expOutInput.style.flex = '1';
    const fullLbl = el('label', null, 'bs-row');
    expFullChk = el('input'); expFullChk.type = 'checkbox';
    fullLbl.append(expFullChk, el('span', 'Full history (uncheck for incremental)'));
    expCard.append(expRepoSel, expOutInput, fullLbl, btn('Export Bundle', doExportBundle, true));

    const impCard = el('div', null, 'bs-card');
    impCard.append(el('h3', '2. Import Git Bundle'));
    impPathInput = el('input', null, 'bs-input');
    impPathInput.placeholder = 'Path to .bundle file or folder…';
    const mLbl = el('label', null, 'bs-row');
    impMergeChk = el('input'); impMergeChk.type = 'checkbox'; impMergeChk.checked = true;
    mLbl.append(impMergeChk, el('span', 'Merge sync/bundle into current branch'));
    impCard.append(impPathInput, mLbl, btn('Verify & Import', doImportBundle, true));

    const zipCard = el('div', null, 'bs-card');
    zipCard.append(
      el('h3', '3. Clean Initial Bootstrap Zip'),
      el('div', 'Always excludes data/, .gateway-secret, .venv/, _site/, and caches.', 'bs-mono'),
    );
    zipOutInput = el('input', null, 'bs-input');
    zipOutInput.placeholder = 'Optional output .zip path (defaults to outbox)';
    packsWrap = el('div', null, 'bs-list');
    zipCard.append(zipOutInput, packsWrap, btn('Build Bootstrap Zip', doBootstrapZip));

    opsGrid.append(expCard, impCard, zipCard);

    const artCard = el('div', null, 'bs-card');
    artCard.append(el('h3', 'Outbox Artifacts'));
    artifactsEl = el('div', null, 'bs-list');
    artCard.append(artifactsEl);

    logEl = el('pre', 'Command output will appear here.', 'bs-log');
    root.append(hero, toastEl, reposEl, opsGrid, artCard, logEl);
    host.append(root);
    void refresh();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'sync-bundle_sync',
      title: 'Bundle Sync',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }] },
      onAction: (_m, id) => { if (id === 'refresh') void refresh(); },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
