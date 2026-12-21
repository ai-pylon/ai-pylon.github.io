// PREREQ-07: the manifest pip packages of every app on this host - declared, missing, install state - and an install
// button (GET / POST /v1/admin/deps, owner or deployer only). The host also installs them by itself when apps arrive.
(function () {
  'use strict';
  let rows = [];

  function notify(msg, isErr) {
    const el = document.getElementById('am-notice');
    el.textContent = msg;
    el.className = 'am-notice' + (isErr ? ' err' : '');
    el.style.display = msg ? 'block' : 'none';
  }

  async function api(method, body) {
    const res = await fetch('/v1/admin/deps', {method, headers: {'Content-Type': 'application/json'},
      body: method === 'POST' ? JSON.stringify(body || {}) : undefined, credentials: 'same-origin'});
    const data = await res.json().catch(() => ({error: 'HTTP ' + res.status}));
    if (!res.ok || data.error) throw new Error(data.error || data._error || ('HTTP ' + res.status));
    return data;
  }

  function cell(tr, text, code) {
    const td = document.createElement('td');
    if (code) { const c = document.createElement('code'); c.textContent = text; td.appendChild(c); } else td.textContent = text;
    tr.appendChild(td);
    return td;
  }

  function render() {
    const only = document.getElementById('pr-only-missing').checked;
    const body = document.getElementById('pr-body');
    body.innerHTML = '';
    const shown = rows.filter(r => r.declared.length && (!only || r.missing.length));
    document.getElementById('pr-count').textContent = String(shown.length);
    for (const r of shown) {
      const tr = document.createElement('tr');
      cell(tr, r.app);
      cell(tr, r.declared.join(', '), true);
      cell(tr, r.missing.join(', ') || '-', !!r.missing.length);
      const st = cell(tr, '');
      const b = document.createElement('span');
      b.className = 'am-badge' + (r.state === 'ok' ? ' ok' : '');
      b.textContent = r.state;
      st.appendChild(b);
      const act = cell(tr, '');
      act.className = 'am-actions';
      if (r.missing.length) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'am-btn sec sm'; btn.textContent = 'Install';
        btn.addEventListener('click', () => install([r.app]));
        act.appendChild(btn);
      }
      body.appendChild(tr);
    }
  }

  function showLast(last) {
    const el = document.getElementById('pr-last');
    if (!last || !last.at) { el.textContent = 'none since this host started'; return; }
    const lines = [last.at + ' (' + (last.installer || '?') + ')', 'asked: ' + (last.specs || []).join(' '),
                   'installed: ' + ((last.installed || []).join(' ') || '-')];
    for (const f of last.failed || []) lines.push('FAILED ' + f.spec + ': ' + f.error);
    if (last.command) lines.push('', last.command);
    el.textContent = lines.join('\n');
  }

  async function load() {
    try {
      const d = await api('GET');
      rows = d.rows || [];
      document.getElementById('am-sub').textContent = d.python + ' - ' + d.apps + ' apps, ' + d.with_prerequisites +
        ' with prerequisites, ' + (d.missing || []).length + ' with something missing';
      showLast(d.last_install);
      render();
    } catch (e) { notify(e.message, true); }
  }

  async function install(apps) {
    notify('installing ... (uv / pip, can take a minute)');
    try {
      const r = await api('POST', apps ? {apps} : {});
      const miss = (r.pip_missing || []).map(m => m.spec + ' (' + m.app + '): ' + m.error);
      notify(miss.length ? 'not installed: ' + miss.join('; ') : 'installed: ' + ((r.pip_installed || []).join(', ') || 'nothing was missing'), miss.length > 0);
      load();
    } catch (e) { notify(e.message, true); }
  }

  window.AppUIReady.then(() => {
    document.getElementById('btn-refresh').addEventListener('click', () => { notify(''); load(); });
    document.getElementById('btn-install-all').addEventListener('click', () => install(null));
    document.getElementById('pr-only-missing').addEventListener('change', render);
    load();
  });
})();
