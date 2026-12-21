(() => {
  'use strict';
  // The indirect path: each repo's origin (e.g. the private gitlab.rnd project of pylon-apps-remote), here or on a
  // pylon peer (its checkout, its credential). Fetch refreshes origin/<branch>; Pull stages origin as sync/bundle for
  // the usual review + merge; Push is fast-forward only (sync/bundle_sync origin_status / origin_sync).
  window.BundleSyncOrigin = { mount(host, api, notify, refreshStatus, onStaged) {
    const node = (tag, value, cls) => {
      const n = document.createElement(tag);
      if (value != null) n.textContent = value;
      if (cls) n.className = cls;
      return n;
    };
    const card = node('section', null, 'bs-card bs-origin');
    card.setAttribute('aria-label', 'Origin (remote repository)');
    card.append(node('h3', 'Origin - the remote repository (e.g. gitlab.rnd)'), node('p',
      'Two paths, one history: peers exchange commits directly (above), origin is the shared copy everything ends in. ' +
      'Fetch reads origin, Pull stages it for review and merge, Push sends committed work (fast-forward only).', 'bs-hint'));
    const bar = node('div', null, 'bs-row');
    const where = node('select', null, 'bs-select');
    where.setAttribute('aria-label', 'Machine');
    const here = node('option', 'This host'); here.value = ''; where.append(here);
    const table = node('div', null, 'bs-list');
    const feedback = node('div', 'Choose a machine, then Refresh.', 'bs-hint');
    feedback.setAttribute('role', 'status');
    let busy = false, keys = [];
    const confirm = (text) => window.AppUIDialog?.confirmAsync
      ? AppUIDialog.confirmAsync(node('p', text)) : Promise.resolve(window.confirm(text));
    async function task(fn) {
      if (busy) return;
      busy = true; card.setAttribute('aria-busy', 'true');
      try { await fn(); } catch (e) { feedback.textContent = e.message; notify?.('Origin: ' + e.message, 'err'); }
      finally { busy = false; card.removeAttribute('aria-busy'); }
    }
    const short = (sha) => (sha ? sha.slice(0, 8) : '-');
    const args = (repo, extra) => Object.assign({repo}, where.value ? {host: where.value} : {}, extra || {});
    function row(d) {
      const r = node('div', null, 'bs-item');
      const left = node('div');
      const title = node('div', null, 'bs-row');
      title.append(node('strong', d.repo), node('span', (d.branch || '?') + ' @ ' + short(d.head), 'bs-pill info'));
      if (!d.ok) {
        title.append(node('span', d.error || 'unavailable', 'bs-pill warn'));
        left.append(title);
        r.append(left);
        return r;
      }
      const state = d.origin_head == null ? ['not fetched / empty', 'info']
        : (!d.ahead && !d.behind) ? ['in sync', 'ok']
        : [(d.ahead ? d.ahead + ' to push' : '') + (d.ahead && d.behind ? ' · ' : '') + (d.behind ? d.behind + ' to pull' : ''), 'warn'];
      title.append(node('span', state[0], 'bs-pill ' + state[1]));
      if (d.github) title.append(node('span', 'GitHub: download-only', 'bs-pill info'));
      left.append(title, node('div', (d.url || 'no origin') + (d.credential ? '  (credential ' + d.credential + ')' : '') +
        '  origin/' + (d.branch || '?') + ' @ ' + short(d.origin_head), 'bs-mono'));
      const right = node('div', null, 'bs-row');
      const act = (label, action, ask) => {
        const b = node('button', label, 'btn'); b.type = 'button';
        b.disabled = !d.url || d.github && action === 'push';
        b.onclick = () => task(async () => {
          if (ask && !await confirm(ask)) { feedback.textContent = 'Cancelled.'; return; }
          const res = await api('origin_sync', args(d.repo, {action, confirm: true}));
          feedback.textContent = d.repo + ': ' + (res.detail || (action === 'push' ? (res.pushed ? 'pushed ' + short(res.head) : 'nothing to push')
            : action === 'pull' ? (res.staged ? 'staged' : 'nothing to pull') : 'fetched'));
          if (action === 'pull' && res.staged && !where.value) { await refreshStatus?.(); onStaged?.(d.repo); }
          await load();
        });
        right.append(b);
        return b;
      };
      act('Fetch', 'fetch');
      act('Pull & review', 'pull');
      const push = act('Push', 'push', 'Push ' + d.repo + ' (' + (d.branch || '?') + ') on ' + (where.value || 'this host') +
        ' to ' + d.url + '? Fast-forward only - origin must not have commits this checkout lacks.');
      push.classList.add('primary');
      r.append(left, right);
      return r;
    }
    async function load() {
      const label = where.value || 'this host';
      feedback.textContent = 'Reading origin state on ' + label + '...';
      const out = [];
      for (const key of keys) {
        try { out.push(Object.assign({ok: true}, await api('origin_status', args(key)))); }
        catch (e) { out.push({repo: key, ok: false, error: e.message}); }
      }
      table.replaceChildren(...out.map(row));
      feedback.textContent = 'Origin state on ' + label + ' (from the last fetch - press Fetch for the remote\'s current state).';
    }
    const refreshBtn = node('button', 'Refresh', 'btn'); refreshBtn.type = 'button';
    refreshBtn.onclick = () => task(load);
    where.onchange = () => task(load);
    bar.append(where, refreshBtn);
    card.append(bar, table, feedback);
    host.append(card);
    api('peer_hosts').then(({hosts}) => { for (const name of hosts || []) where.append(node('option', name)); }).catch(() => {});
    return {
      setRepos(list) { keys = list.slice(); void task(load); },
      refresh: () => task(load),
    };
  } };
})();
