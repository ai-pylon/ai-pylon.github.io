(() => {
  'use strict';
  // office/power_automate - the owner's flows (list, runs with a failed step's error, start / stop / delete) and the
  // named endpoints (names only; their signed URLs stay in the vault). Ported onto AppUI from the v1 Power Automate page.
  const APP_ID = 'office/power_automate';
  let app, toastEl, flowEl, epEl, filterIn, flows = [], endpoints = [];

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
  const api = async (op, args = {}, timeout = 120000) => {
    const d = await AppUIApi.operation(APP_ID, op, args, { timeout });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  function tell(msg, tone = '') {
    toastEl.textContent = msg;
    toastEl.className = 'pa-toast' + (tone ? ' ' + tone : '');
    app?.setStatus?.(msg);
  }
  const when = (s) => (s ? new Date(s).toLocaleString() : '-');
  const table = (heads) => {
    const t = el('table', null, 'pa-table');
    const tr = el('tr');
    for (const h of heads) tr.append(el('th', h));
    t.append(tr);
    return t;
  };
  const wrapTable = (t) => { const w = el('div', null, 'pa-table-wrap'); w.append(t); return w; };

  function paintFlows() {
    flowEl.replaceChildren();
    const q = filterIn.value.trim().toLowerCase();
    const rows = flows.filter((f) => !q || (f.name || '').toLowerCase().includes(q) || (f.id || '').includes(q))
      .sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || '')));
    if (!rows.length) { flowEl.append(el('div', 'No flows match.', 'pa-empty')); return; }
    const t = table(['Flow', 'State', 'Trigger', 'Modified', '']);
    for (const f of rows) {
      const tr = el('tr');
      tr.setAttribute('data-flow', f.id);
      const nm = el('td'); nm.append(el('div', f.name || '(unnamed)'), el('div', f.id, 'pa-mono'));
      const st = el('td'); st.append(el('span', f.state, 'pa-pill ' + (f.state === 'Started' ? 'on' : 'off')));
      const act = el('td');
      act.append(btn('Runs', () => showRuns(f)),
        btn(f.state === 'Started' ? 'Stop' : 'Start', () => setState(f, f.state === 'Started' ? 'Stopped' : 'Started')),
        btn('Delete', () => remove(f)));
      tr.append(nm, st, el('td', (f.triggers || []).join(', '), 'pa-mono'), el('td', when(f.modified)), act);
      t.append(tr);
    }
    flowEl.append(wrapTable(t));
  }

  function paintEndpoints() {
    epEl.replaceChildren();
    if (!endpoints.length) { epEl.append(el('div', 'No endpoints registered.', 'pa-empty')); return; }
    const t = table(['Endpoint', '']);
    for (const name of endpoints) {
      const tr = el('tr');
      const act = el('td'); act.append(btn('Invoke…', () => invoke(name)));
      tr.append(el('td', name, 'pa-mono'), act);
      t.append(tr);
    }
    epEl.append(wrapTable(t));
  }

  async function showRuns(f) {
    const body = el('div', 'Loading…', 'pa-msgs');
    AppUIDialog.show({ title: 'Runs: ' + (f.name || f.id), body, width: '720px', buttons: [{ text: 'Close' }] });
    try {
      const d = await api('runs', { flow_id: f.id, top: 10 });
      body.replaceChildren();
      if (!(d.runs || []).length) { body.append(el('div', 'No runs.', 'pa-empty')); return; }
      for (const r of d.runs) {
        const row = el('div', null, 'pa-msg' + (r.status === 'Failed' ? ' bot' : ''));
        row.setAttribute('data-run', r.id);
        row.append(el('div', `${r.status} · ${when(r.start)}${r.end ? ' → ' + when(r.end) : ''}`, 'pa-meta'));
        const steps = el('div');
        const more = btn('Steps', async () => {
          more.disabled = true;
          try {
            const x = await api('run', { flow_id: f.id, run_id: r.id });
            steps.replaceChildren(...(x.actions || []).map((s) =>
              el('div', `${s.status}  ${s.name}${s.code ? ' (' + s.code + ')' : ''}${s.error ? ': ' + s.error : ''}`, 'pa-mono')));
            if (x.error) steps.prepend(el('div', x.error, 'pa-toast err'));
          } catch (e) { steps.textContent = 'Failed: ' + e.message; }
        });
        row.append(more, steps);
        body.append(row);
      }
    } catch (e) { body.textContent = 'Failed: ' + e.message; }
  }

  async function setState(f, state) {
    try {
      const d = await api('set_state', { flow_id: f.id, state, confirm: true });
      tell(`${f.name}: ${d.flow.state}.`, 'ok');
      Object.assign(f, d.flow);
      paintFlows();
    } catch (e) { tell(`${f.name}: ${e.message}`, 'err'); }
  }

  function remove(f) {
    AppUIDialog.confirm(`Delete the flow "${f.name}"? Power Automate keeps no copy; an endpoint registered for it stops working.`, async () => {
      try {
        await api('delete', { flow_id: f.id, confirm: true });
        tell(`Deleted ${f.name}.`, 'ok');
        flows = flows.filter((x) => x.id !== f.id);
        paintFlows();
      } catch (e) { tell('Delete failed: ' + e.message, 'err'); }
    }, { title: 'Delete flow' });
  }

  function invoke(name) {
    const ta = el('textarea');
    ta.rows = 8; ta.style.width = '100%'; ta.value = '{}';
    const out = el('pre', '', 'pa-mono');
    out.style.whiteSpace = 'pre-wrap';
    const body = el('div');
    body.append(el('div', 'JSON body:'), ta, out);
    AppUIDialog.show({ title: 'Invoke ' + name, body, width: '640px', buttons: [
      { text: 'Invoke', action: () => {
        // synchronous on purpose: only a returned false keeps an AppUIDialog open (a Promise closes it)
        let parsed;
        try { parsed = JSON.parse(ta.value || '{}'); } catch (e) { out.textContent = 'Not JSON: ' + e.message; return false; }
        out.textContent = 'Calling…';
        api('invoke', { endpoint: name, body: parsed, confirm: true })
          .then((d) => { out.textContent = `HTTP ${d.status}\n` + JSON.stringify(d.response, null, 2).slice(0, 6000); })
          .catch((e) => { out.textContent = 'Failed: ' + e.message; });
        return false;                      // keep the dialog open to show the answer
      } },
      { text: 'Close' }] });
  }

  async function load() {
    tell('Loading…');
    try {
      const [f, e] = await Promise.all([api('flows'), api('endpoints')]);
      flows = f.flows || [];
      endpoints = e.endpoints || [];
      paintFlows();
      paintEndpoints();
      tell(`${flows.length} flow(s) in ${f.environment}; ${endpoints.length} endpoint(s).`, 'ok');
    } catch (err) { tell('Failed to load: ' + err.message, 'err'); }
  }

  function card(title, ...children) {
    const c = el('div', null, 'pa-card');
    c.append(el('h3', title), ...children);
    return c;
  }

  function mount(host) {
    const root = el('div', null, 'pa-main');
    root.append(el('h2', 'Power Automate'), el('p', 'Your flows through the signed-in Power Automate portal. Endpoints are HTTP-triggered flows registered by name; their signed URLs stay in the vault.'));
    toastEl = el('div', '', 'pa-toast');
    filterIn = el('input'); filterIn.placeholder = 'filter by name'; filterIn.oninput = paintFlows;
    const bar = el('div', null, 'pa-bar'); bar.append(filterIn, btn('↻ Refresh', load));
    flowEl = el('div');
    epEl = el('div');
    root.append(toastEl, card('Flows', bar, flowEl), card('Endpoints', epEl));
    host.append(root);
    void load();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'office-power_automate',
      title: 'Power Automate',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }] },
      onAction: (_m, id) => { if (id === 'refresh') void load(); },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
