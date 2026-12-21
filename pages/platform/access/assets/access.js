(() => {
  'use strict';
  // platform/access - share links / grants over the one grant store (ANONYMOUS_ACCESS_TODO #23).
  // The token is shown ONCE after create (only its hash is stored); the list never carries it.
  const APP_ID = 'platform/access';
  const TTLS = [['1 hour', 3600], ['24 hours', 86400], ['7 days', 7 * 86400], ['30 days', 30 * 86400]];
  let app, statusEl, tableEl, linkEl, filterSel, form = {};
  let ceilings = {};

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
  const field = (label, input) => { const l = el('label', label); l.append(input); return l; };
  const select = (pairs, value) => {
    const s = el('select');
    for (const [text, v] of pairs) { const o = el('option', text); o.value = String(v); s.append(o); }
    if (value != null) s.value = String(value);
    return s;
  };
  const api = async (op, args = {}) => {
    const d = await AppUIApi.operation(APP_ID, op, args, { timeout: 30000 });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  function tell(msg, tone = '') {
    statusEl.textContent = msg;
    statusEl.className = 'ac-toast' + (tone ? ' ' + tone : '');
    app?.setStatus?.(msg);
  }
  const when = (s) => (s ? new Date(s * 1000).toLocaleString() : '—');
  const targetText = (t) => (t.app ? `${t.kind} ${t.app}${t.ops?.length ? ' · ' + t.ops.join(', ') : ''}` : `${t.kind} ${t.uri}`);

  // ---- create form ----
  function paintOps() {
    const c = ceilings[form.app.value] || {};
    const kind = form.kind.value;
    form.ops.replaceChildren();
    const ops = [...(c.ops || []), ...(c.write_ops || [])];
    if (kind === 'page' || kind === 'op') {
      if (!ops.length) form.ops.append(el('span', kind === 'op' ? 'no shareable ops' : 'page only', 'ac-empty'));
      for (const o of ops) {
        const cb = el('input'); cb.type = 'checkbox'; cb.value = o;
        cb.checked = (c.ops || []).includes(o);
        const l = el('label', null, 'ac-mono'); l.style.flexDirection = 'row'; l.append(cb, ' ' + o + ((c.write_ops || []).includes(o) ? ' (write)' : ''));
        form.ops.append(l);
      }
    }
    form.uriRow.style.display = (kind === 'page' || kind === 'op') ? 'none' : '';
    form.appRow.style.display = (kind === 'page' || kind === 'op') ? '' : 'none';
    const subs = Object.values(ceilings).flatMap((x) => x.subtrees || []).filter((u) => u.startsWith(kind + '://'));
    form.uri.placeholder = subs[0] || `${kind}://<endpoint>/<path>`;
  }

  function paintApps() {
    form.app.replaceChildren();
    const ids = Object.keys(ceilings).sort();
    for (const id of ids) { const o = el('option', `${id} (${ceilings[id].source})`); o.value = id; form.app.append(o); }
    if (!ids.length) form.app.append(el('option', 'no app declares anything shareable'));
    paintOps();
  }

  async function create() {
    const kind = form.kind.value;
    const target = { kind };
    if (kind === 'page' || kind === 'op') {
      target.app = form.app.value;
      target.ops = [...form.ops.querySelectorAll('input:checked')].map((c) => c.value);
    } else {
      target.uri = form.uri.value.trim() || form.uri.placeholder;
    }
    const args = { label: form.label.value.trim(), subject: form.subject.value, target, ttl_s: Number(form.ttl.value), confirm: true };
    if (form.rights.value) args.rights = form.rights.value;
    if (form.uses.value.trim()) args.uses_max = Number(form.uses.value);
    try {
      const r = await api('grant_create', args);
      showLink(r);
      tell(`Created ${r.grant.id} (${targetText(r.grant.target)}), expires ${when(r.grant.expires_at)}.`, 'ok');
      await refresh();
    } catch (e) {
      tell('Create failed: ' + e.message, 'err');
    }
  }

  function showLink(r) {
    linkEl.replaceChildren();
    if (!r.token) { linkEl.style.display = 'none'; return; }
    linkEl.dataset.grant = r.grant.id;
    const url = location.origin + r.link;
    const code = el('code', url);
    linkEl.append(el('strong', 'Share link (shown once):'), code,
      btn('Copy', () => navigator.clipboard?.writeText(url).then(() => tell('Link copied.', 'ok'), (e) => tell('Copy failed: ' + e.message, 'err'))),
      btn('Hide', () => { linkEl.replaceChildren(); linkEl.style.display = 'none'; }));
    linkEl.style.display = 'flex';
  }

  // ---- list ----
  function revoke(g) {
    AppUIDialog.confirm(`Revoke ${g.id} (${g.label || targetText(g.target)})? Its link stops working within a second.`, async () => {
      try {
        await api('grant_revoke', { id: g.id, confirm: true });
        if (linkEl.dataset.grant === g.id) { linkEl.replaceChildren(); linkEl.style.display = 'none'; }
        tell(`Revoked ${g.id}.`, 'ok');
        await refresh();
      } catch (e) {
        tell('Revoke failed: ' + e.message, 'err');
      }
    }, { title: 'Revoke grant' });
  }

  function paintTable(rows) {
    tableEl.replaceChildren();
    if (!rows.length) { tableEl.append(el('div', 'No grants.', 'ac-empty')); return; }
    const t = el('table', null, 'ac-table');
    const head = el('tr');
    for (const h of ['Grant', 'Status', 'Subject', 'Target', 'Rights', 'Expires', 'Uses max', 'Created', '']) head.append(el('th', h));
    t.append(head);
    for (const g of rows) {
      const tr = el('tr');
      const id = el('td'); id.append(el('div', g.id, 'ac-mono'), el('div', g.label || ''));
      const st = el('td'); st.append(el('span', g.status, 'ac-pill ' + g.status));
      const act = el('td');
      if (g.status === 'active') act.append(btn('Revoke', () => revoke(g)));
      tr.append(id, st, el('td', g.subject.kind), el('td', targetText(g.target), 'ac-mono'), el('td', g.rights),
        el('td', when(g.expires_at)), el('td', g.uses_max ?? '—'), el('td', `${when(g.created_at)} · ${g.created_by || ''}`), act);
      t.append(tr);
    }
    const wrap = el('div', null, 'ac-table-wrap'); wrap.append(t);
    tableEl.append(wrap);
  }

  async function refresh() {
    try {
      const d = await api('grants', { status: filterSel.value });
      paintTable(d.grants || []);
      return d;
    } catch (e) {
      tell('Failed to list grants: ' + e.message, 'err');
      return null;
    }
  }

  async function load() {
    try {
      ceilings = (await api('ceiling')).apps || {};
    } catch (e) {
      tell('Failed to read shareable apps: ' + e.message, 'err');
    }
    paintApps();
    const d = await refresh();
    if (d) tell(`${d.total} grant(s); ${Object.keys(ceilings).length} app(s) declare something shareable.`, 'ok');
  }

  function mount(host) {
    const root = el('div', null, 'ac-main');
    root.append(el('h2', 'Access'), el('p', 'Share a page, its ops or a subtree for a limited time. Grants open only what the target app\'s manifest declares shareable; admin-only apps never open.'));

    const f = el('div', null, 'ac-form');
    form.kind = select([['Page (+ ops)', 'page'], ['Ops only', 'op'], ['VIS subtree', 'vis'], ['VFS subtree', 'vfs'], ['VRS subtree', 'vrs']], 'page');
    form.kind.onchange = paintOps;
    form.app = el('select'); form.app.onchange = paintOps;
    form.uri = el('input');
    form.subject = select([['Link token', 'token'], ['Anyone (no token)', 'anyone']], 'token');
    form.rights = select([['auto', ''], ['read', 'read'], ['run', 'run'], ['write', 'write']], '');
    form.ttl = select(TTLS, 86400);
    form.uses = el('input'); form.uses.type = 'number'; form.uses.min = '1'; form.uses.placeholder = 'unlimited';
    form.label = el('input'); form.label.placeholder = 'what it is for';
    form.ops = el('div', null, 'ac-bar');
    form.appRow = field('App', form.app);
    form.uriRow = field('Subtree URI', form.uri);
    f.append(field('Target', form.kind), form.appRow, form.uriRow, field('Subject', form.subject), field('Rights', form.rights),
      field('Expires after', form.ttl), field('Uses max', form.uses), field('Label', form.label));
    const opsRow = el('div'); opsRow.style.gridColumn = '1 / -1'; opsRow.append(form.ops);
    f.append(opsRow);
    const createRow = el('div', null, 'ac-bar'); createRow.append(btn('Create grant', create, true)); f.append(createRow);

    linkEl = el('div', null, 'ac-link'); linkEl.style.display = 'none';
    statusEl = el('div', 'Loading…', 'ac-toast');
    const bar = el('div', null, 'ac-bar');
    filterSel = select([['All', 'all'], ['Active', 'active'], ['Expired', 'expired'], ['Revoked', 'revoked']], 'all');
    filterSel.onchange = refresh;
    bar.append(el('strong', 'Grants'), filterSel, btn('↻ Refresh', load));
    tableEl = el('div');
    root.append(f, linkEl, statusEl, bar, tableEl);
    host.append(root);
    void load();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'platform-access',
      title: 'Access',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }] },
      onAction: (_m, id) => { if (id === 'refresh') void load(); },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
