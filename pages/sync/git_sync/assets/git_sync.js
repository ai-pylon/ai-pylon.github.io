(() => {
  'use strict';
  const APP_ID = 'sync/git_sync';
  let app, root, statusEl, peerSel, repoSel, overviewEl, contentEl, allData = null;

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

  async function refresh() {
    tell('Checking all repositories (server, client, personal) against peer…');
    try {
      const peer = peerSel?.value || '';
      const res = await api('compare_all', { peer });
      allData = res;
      if (peerSel && Array.isArray(res.peers) && res.peers.length) {
        const cur = res.peer_name || peerSel.value;
        peerSel.replaceChildren(...res.peers.map((p) => Object.assign(el('option', p), { value: p, selected: p === cur })));
      }
      if (repoSel && res.repos) {
        const curRepo = repoSel.value || 'server';
        const rnames = Object.keys(res.repos);
        repoSel.replaceChildren(...rnames.map((r) => Object.assign(el('option', r), { value: r, selected: r === curRepo })));
      }
      renderOverview(res);
      const selected = repoSel?.value || 'server';
      const detail = res.repos?.[selected] || Object.values(res.repos || {})[0];
      if (detail && detail.ok) render(detail);
      else contentEl.replaceChildren(el('p', detail?.error || 'No repository data.', 'gs-muted'));
      tell(`Checked ${Object.keys(res.repos || {}).length} repo(s) against peer "${res.peer_name || peer || 'vm'}".`);
    } catch (e) {
      tell('Compare failed: ' + e.message);
    }
  }

  function renderOverview(res) {
    if (!overviewEl) return;
    overviewEl.replaceChildren();
    const curRepo = repoSel?.value || 'server';
    for (const [name, d] of Object.entries(res.repos || {})) {
      const card = el('div', null, 'gs-ov-card' + (name === curRepo ? ' active' : ''));
      card.onclick = () => {
        if (repoSel) repoSel.value = name;
        if (repoSel && res.repos) {
        const curRepo = repoSel.value || 'server';
        const rnames = Object.keys(res.repos);
        repoSel.replaceChildren(...rnames.map((r) => Object.assign(el('option', r), { value: r, selected: r === curRepo })));
      }
      renderOverview(res);
        if (d && d.ok) render(d);
      };
      const head = el('div', null, 'gs-ov-head');
      head.append(el('span', name));
      const pAhead = (d?.commits_only_on_peer || []).length;
      const lAhead = (d?.commits_only_on_local || []).length;
      const pDirty = d?.peer?.dirty_count || 0;
      const lDirty = d?.local?.dirty_count || 0;
      if (!d || !d.ok) head.append(el('span', 'error', 'gs-pill err'));
      else if (d.peer?.ok === false) head.append(el('span', 'peer no-git', 'gs-pill'));
      else if (d.merge_clean === false) head.append(el('span', 'conflicts', 'gs-pill err'));
      else if (pAhead || lAhead || pDirty || lDirty) head.append(el('span', `+${pAhead} vm / +${lAhead} local`, 'gs-pill warn'));
      else head.append(el('span', 'in sync', 'gs-pill ok'));
      card.append(head);

      const loc = d?.local;
      if (loc && loc.ok) {
        card.append(el('div', `local: ${loc.branch}@${loc.head_sha}${lDirty ? ` (${lDirty} dirty)` : ''}`, 'gs-ov-row'));
      }
      const peer = d?.peer;
      if (peer && peer.ok) {
        card.append(el('div', `peer:  ${peer.branch}@${peer.head_sha}${pDirty ? ` (${pDirty} dirty)` : ''}`, 'gs-ov-row'));
      } else if (peer && peer.error) {
        card.append(el('div', `peer:  ${peer.error.slice(0, 48)}`, 'gs-ov-row'));
      }
      overviewEl.append(card);
    }
  }

  async function runAction(label, op, extra = {}) {
    if (!await AppUIDialog.confirmAsync(`${label}?`)) return;
    tell(`${label}…`);
    try {
      const r = await api(op, { peer: peerSel.value || 'vm', repo: repoSel.value || 'server', confirm: true, ...extra });
      tell(`${label} succeeded (${r.head_sha || r.branch || 'ok'}).`);
      await refresh();
    } catch (e) {
      tell(`${label} failed: ${e.message}`);
    }
  }

  function renderNodeCard(title, info) {
    const card = el('section', null, 'gs-card');
    if (!info || info.ok === false) {
      card.append(el('h3', title), el('p', info?.error || 'Unavailable', 'gs-muted'));
      return card;
    }
    const h = el('h3', `${title} (${info.hostname || ''})`);
    h.append(el('span', info.branch || '?', 'gs-pill'), el('span', info.head_sha || '?', 'gs-pill ok'));
    const dirty = info.dirty_count || 0;
    h.append(el('span', dirty ? `${dirty} uncommitted` : 'clean', dirty ? 'gs-pill warn' : 'gs-pill ok'));
    card.append(h);
    card.append(el('div', info.head_subject || '', 'gs-muted'));

    if (dirty && Array.isArray(info.dirty_files)) {
      card.append(el('strong', 'Uncommitted working tree changes:'));
      const ul = el('ul', null, 'gs-list');
      for (const f of info.dirty_files) {
        const li = el('li');
        li.append(el('span', f.xy, 'gs-code'), el('span', f.path));
        ul.append(li);
      }
      card.append(ul);
    }
    return card;
  }

  function render(d) {
    contentEl.replaceChildren();
    const cols = el('div', null, 'gs-cols');
    cols.append(renderNodeCard('Local', d.local), renderNodeCard(`Peer: ${d.peer_name || 'vm'}`, d.peer));
    contentEl.append(cols);

    const divCard = el('section', null, 'gs-card');
    const h = el('h3', `Branch Divergence (${d.local?.branch || 'main'} ↔ ${d.peer_ref || 'peer'})`);
    if (d.merge_clean === true) h.append(el('span', 'Clean 3-way merge', 'gs-pill ok'));
    else if (d.merge_clean === false) h.append(el('span', `${(d.conflict_files || []).length} conflict(s)`, 'gs-pill err'));
    divCard.append(h);

    const actions = el('div', null, 'gs-actions');
    actions.append(
      btn('Commit & Push Peer (VM)', () => runAction(`Commit & push dirty files on peer "${peerSel.value || 'vm'}"`, 'peer_commit_push'), Boolean(d.peer?.dirty_count)),
      btn('Merge Peer → Local', () => runAction(`Merge ${d.peer_ref || 'peer'} into local ${d.local?.branch || 'main'}`, 'merge_from_peer'), (d.commits_only_on_peer || []).length > 0),
      btn('Update Peer from origin/main', () => runAction(`Merge origin/main into peer "${peerSel.value || 'vm'}"`, 'peer_pull_main')),
      btn('Commit & Push Local', () => runAction('Commit & push local changes', 'commit_push')),
    );
    divCard.append(actions);

    if (d.conflict_files && d.conflict_files.length) {
      divCard.append(el('strong', 'Potential merge conflicts:'));
      const ul = el('ul', null, 'gs-list');
      for (const c of d.conflict_files) ul.append(el('li', c));
      divCard.append(ul);
    }

    const cCols = el('div', null, 'gs-cols');
    for (const [label, list] of [
      [`Commits only on Peer (${(d.commits_only_on_peer || []).length})`, d.commits_only_on_peer || []],
      [`Commits only on Local (${(d.commits_only_on_local || []).length})`, d.commits_only_on_local || []],
    ]) {
      const box = el('div');
      box.append(el('strong', label));
      if (!list.length) {
        box.append(el('p', 'In sync (0 commits ahead).', 'gs-muted'));
      } else {
        const ul = el('ul', null, 'gs-list');
        for (const c of list) {
          const li = el('li');
          li.append(el('span', c.sha, 'gs-code'), el('span', c.subject));
          ul.append(li);
        }
        box.append(ul);
      }
      cCols.append(box);
    }
    divCard.append(cCols);

    if (d.diff_files && d.diff_files.length) {
      divCard.append(el('strong', `Changed files on Peer vs Local (${d.diff_files.length}):`));
      const ul = el('ul', null, 'gs-list');
      for (const f of d.diff_files) {
        const li = el('li');
        li.append(el('span', f.status, 'gs-code'), el('span', f.path));
        ul.append(li);
      }
      divCard.append(ul);
    }

    contentEl.append(divCard);

    if (Array.isArray(d.graph_lines) && d.graph_lines.length) {
      const gCard = el('section', null, 'gs-card');
      const gh = el('h3', 'Git Branch Tree');
      if (d.merge_base) gh.append(el('span', `merge-base: ${d.merge_base}`, 'gs-pill'));
      gCard.append(gh);
      const box = el('div', null, 'gs-graph');
      for (const row of d.graph_lines) {
        const line = el('div', null, 'gs-grow' + (d.merge_base && row.sha === d.merge_base ? ' is-base' : ''));
        line.append(el('span', row.graph || '', 'gs-gcol'));
        if (row.sha) {
          line.append(el('span', row.sha, 'gs-code'));
          for (const ref of (row.refs || [])) {
            const cls = ref.includes('HEAD') ? 'gs-ref head' : (ref.includes('vm/') ? 'gs-ref vm' : 'gs-ref origin');
            line.append(el('span', ref, cls));
          }
          if (d.merge_base && row.sha === d.merge_base) {
            line.append(el('span', 'merge-base', 'gs-ref origin'));
          }
          line.append(el('span', row.subject || '', 'gs-gsubj'));
          if (row.date) line.append(el('span', row.date, 'gs-gdate'));
        }
        box.append(line);
      }
      gCard.append(box);
      contentEl.append(gCard);
    }
  }

  function mount(host) {
    root = el('div', null, 'gs-main');
    const bar = el('div', null, 'gs-bar');
    peerSel = document.createElement('select');
    peerSel.append(Object.assign(el('option', 'vm'), { value: 'vm' }));
    peerSel.onchange = refresh;
    repoSel = document.createElement('select');
    for (const r of ['server', 'client', 'personal']) {
      repoSel.append(Object.assign(el('option', r), { value: r }));
    }
    repoSel.onchange = () => {
      if (allData?.repos?.[repoSel.value]?.ok) {
        renderOverview(allData);
        render(allData.repos[repoSel.value]);
      } else {
        void refresh();
      }
    };
    bar.append(
      el('strong', 'Peer:'), peerSel,
      el('strong', 'Repo:'), repoSel,
      btn('Refresh All Repos', refresh),
      btn('Auto Sync All Repos', async () => {
        if (!await AppUIDialog.confirmAsync(`Auto-sync ALL discovered Git repos with peer "${peerSel.value || 'vm'}"? (Commits dirty peer edits, merges clean branches, pushes main, and updates peer. Conflicts/dirty local repos are safely skipped.)`)) return;
        tell('Auto-syncing all Git repos…');
        try {
          const r = await api('sync_all', { peer: peerSel.value || 'vm', confirm: true });
          const summary = Object.entries(r.results || {}).map(([k, v]) => `${k}: ${v.skipped ? 'skipped (' + v.reason + ')' : (v.ok ? (v.steps || ['ok']).join(' → ') : 'ERR: ' + v.error)}`).join(' | ');
          tell(summary || 'Auto sync complete.');
          await refresh();
        } catch (e) {
          tell('Auto sync failed: ' + e.message);
        }
      }, true),
    );
    statusEl = el('div', 'Loading…', 'gs-status');
    overviewEl = el('div', null, 'gs-overview');
    contentEl = el('div');
    root.append(bar, statusEl, overviewEl, contentEl);
    host.append(root);
    void refresh();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'sync-git_sync',
      title: 'Git Sync',
      menu: { View: [{ id: 'refresh', label: 'Refresh & Fetch' }] },
      onAction: (_m, id) => { if (id === 'refresh') void refresh(); },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
