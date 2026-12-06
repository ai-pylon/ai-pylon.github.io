(() => {
  'use strict';
  const APP_ID = 'sync/github_sync';
  let app, root, statusEl, pagesEl, gridEl, logEl;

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
  const tell = (msg) => {
    if (statusEl) statusEl.textContent = msg;
    app?.setStatus?.(msg);
  };

  async function refresh() {
    tell('Checking GitHub status across all repos & GitHub Pages…');
    try {
      const d = await api('status');
      renderPages(d.pages);
      renderRepos(d.repos || []);
      tell(`Loaded ${(d.repos || []).length} repo(s).`);
    } catch (e) {
      tell('Status failed: ' + e.message);
    }
  }

  async function fetchAll() {
    tell('Running git fetch --prune across all GitHub repos…');
    try {
      await api('fetch_all');
      await refresh();
    } catch (e) {
      tell('Fetch failed: ' + e.message);
    }
  }

  async function pushRepo(name) {
    if (!await AppUIDialog.confirmAsync(`Run sanctioned cli push for "${name}"?`)) return;
    tell(`Pushing ${name} via cli push…`);
    logEl.textContent = `Pushing ${name}…`;
    try {
      const r = await api('push', { repo: name, confirm: true });
      logEl.textContent = r.output || 'Push complete.';
      tell(`Push "${name}" succeeded.`);
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell(`Push "${name}" failed: ${e.message}`);
    }
  }

  function renderPages(p) {
    pagesEl.replaceChildren();
    pagesEl.append(el('strong', 'GitHub Pages:'));
    if (!p || !p.ok) {
      pagesEl.append(el('span', p?.error || 'Unavailable', 'ghs-pill warn'));
      return;
    }
    const site = el('a', p.site_url || 'https://ai-pylon.github.io/', 'ghs-link');
    site.href = p.site_url || 'https://ai-pylon.github.io/';
    site.target = '_blank';
    site.rel = 'noopener';
    pagesEl.append(site);
    const lat = p.latest;
    if (lat) {
      const ok = lat.conclusion === 'success';
      const cls = ok ? 'ghs-pill ok' : (lat.status === 'completed' ? 'ghs-pill err' : 'ghs-pill warn');
      pagesEl.append(
        el('span', `${lat.status}${lat.conclusion ? ' (' + lat.conclusion + ')' : ''}`, cls),
        el('span', (lat.headSha || '').slice(0, 7), 'ghs-pill'),
      );
      if (lat.url) {
        const runLink = el('a', 'Actions Run ↗', 'ghs-link');
        runLink.href = lat.url;
        runLink.target = '_blank';
        runLink.rel = 'noopener';
        pagesEl.append(runLink);
      }
    }
  }

  function renderRepos(repos) {
    gridEl.replaceChildren();
    for (const r of repos) {
      const card = el('section', null, 'ghs-card');
      const head = el('div', null, 'ghs-head');
      head.append(el('h3', r.name || r.folder || '?'));
      head.append(el('span', `${r.branch || '?'}@${r.head_sha || '?'}`, 'ghs-pill'));
      if (r.ahead) head.append(el('span', `↑${r.ahead} ahead`, 'ghs-pill warn'));
      if (r.behind) head.append(el('span', `↓${r.behind} behind`, 'ghs-pill warn'));
      if (!r.ahead && !r.behind && r.github_repo) head.append(el('span', 'synced', 'ghs-pill ok'));
      if (r.dirty_count) head.append(el('span', `${r.dirty_count} dirty`, 'ghs-pill warn'));
      card.append(head);

      if (r.github_url) {
        const a = el('a', r.github_repo, 'ghs-link');
        a.href = r.github_url;
        a.target = '_blank';
        a.rel = 'noopener';
        card.append(a);
      } else {
        card.append(el('div', 'Host-only / non-GitHub origin', 'ghs-meta'));
      }

      if (r.head_subject) card.append(el('div', r.head_subject, 'ghs-meta'));

      if (Array.isArray(r.remote_branches) && r.remote_branches.length) {
        const chips = el('div', null, 'ghs-chips');
        for (const b of r.remote_branches) chips.append(el('span', b, 'ghs-chip'));
        card.append(chips);
      }

      if (Array.isArray(r.open_prs) && r.open_prs.length) {
        for (const pr of r.open_prs) {
          const a = el('a', `PR #${pr.number}: ${pr.title}`, 'ghs-link');
          a.href = pr.url;
          a.target = '_blank';
          a.rel = 'noopener';
          card.append(a);
        }
      }

      if (r.pushable) {
        const actions = el('div', null, 'ghs-bar');
        actions.append(btn(`Push ${r.name}`, () => pushRepo(r.name), Boolean(r.ahead)));
        card.append(actions);
      }
      gridEl.append(card);
    }
  }

  function mount(host) {
    root = el('div', null, 'ghs-main');
    const bar = el('div', null, 'ghs-bar');
    bar.append(
      btn('Refresh', refresh, true),
      btn('Fetch All', fetchAll),
      btn('Push All Shared Repos', () => pushRepo('all')),
    );
    statusEl = el('div', 'Loading…', 'ghs-status');
    pagesEl = el('div', null, 'ghs-banner');
    gridEl = el('div', null, 'ghs-grid');
    logEl = el('pre', '', 'ghs-log');
    root.append(bar, statusEl, pagesEl, gridEl, logEl);
    host.append(root);
    void refresh();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'sync-github_sync',
      title: 'GitHub Sync',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }, { id: 'fetch', label: 'Fetch All' }] },
      onAction: (_m, id) => {
        if (id === 'refresh') void refresh();
        if (id === 'fetch') void fetchAll();
      },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
