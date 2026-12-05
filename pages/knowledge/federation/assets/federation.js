(function () {
  'use strict';
  // knowledge/federation page (#27): manage which workspaces are federated
  // (user-managed membership, D2), see every member's state, and TEST
  // cross-member search + cross-DB edges. All writes go through a confirm
  // dialog that first shows the op's own dry-run preview.
  const APP = 'knowledge/federation';
  let scope, root, message, cards, wsTable, memberTable, edgeTable, hitTable, candTable, edgeTitle, busy = false;
  let query = '', mode = 'hybrid', edgeMember = '', linkWs = '', freshness = {};

  function fmtBytes(n) {
    if (n == null) return '';
    const u = ['B', 'KB', 'MB', 'GB']; let i = 0; let v = Number(n);
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i ? v.toFixed(1) : String(v)) + ' ' + u[i];
  }

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function badge(on, yes, no) {
    const b = el('span', on == null ? '?' : (on ? yes : no), 'fed-badge');
    if (on != null) b.dataset.on = String(!!on);
    return b;
  }
  async function api(op, args = {}, {allowFail = false} = {}) {
    const result = await AppUIApi.operation(APP, op, args, {signal: scope.signal});
    if (!result.ok && !allowFail) throw new Error(result.error || result._error || (op + ' failed'));
    return result;
  }
  function show(text, error = false) { message.textContent = text; message.dataset.error = String(error); }
  function fail(error) { if (error && error.name !== 'AbortError' && scope.current()) show(error.message, true); }

  // #23: the scheduled code-index freshness probe lives in knowledge/code_nav;
  // soft — if it's absent/unreachable the Freshness column just stays blank.
  async function freshnessStatus() {
    try {
      const r = await AppUIApi.operation('knowledge/code_nav', 'freshness_watch', {action: 'status'},
        {signal: scope.signal});
      return (r && r.ok && r.status) || null;
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      return null;
    }
  }
  function freshnessCell(r) {
    const f = freshness[r.name];
    if (!f) return el('span', r.domain === 'code' ? 'not checked' : '', 'fed-note');
    const when = f.checked_at ? new Date(f.checked_at * 1000).toLocaleString() : '';
    let b;
    if (f.state === 'current') b = badge(true, 'current', 'current');
    else if (f.state === 'vectors_stale') {
      // NEXT #15: symbols are at HEAD but the vectors were embedded from an older build
      b = badge(false, '', 'vectors stale (embedded ' + String(f.vectors_commit || '?').slice(0, 7) + ')');
    } else if (f.state === 'stale') {
      const n = f.commits_behind != null ? f.commits_behind + ' behind' : 'stale';
      b = badge(false, '', n + (f.changed != null ? ', ' + (f.changed + (f.deleted || 0)) + ' paths' : ''));
    } else b = badge(null);
    b.title = (f.reason ? f.reason + ' — ' : '') + 'checked ' + when;
    return b;
  }

  async function reload() {
    const [ws, ls, ed, cd, fw] = await Promise.all([api('workspaces'), api('list', {fresh: true}), api('edges'),
      api('candidates'), freshnessStatus()]);
    if (!scope.current()) return;
    candTable.setItems(cd.candidates || []);
    freshness = (fw && fw.members) || {};
    const members = ls.members || [];
    const stale = members.filter(m => ['stale', 'vectors_stale'].includes((freshness[m.name] || {}).state)).length;
    const edges = ed.edges || [];
    cards.setItems([
      {label: 'Members', value: members.length,
       description: members.filter(m => m.reachable).length + ' reachable'},
      {label: 'Workspaces federated', value: (ws.workspaces || []).filter(w => w.federated).length,
       description: 'of ' + (ws.workspaces || []).length + ' registered'},
      {label: 'Remote members', value: members.filter(m => m.remote).length, description: 'searched in place over SSH'},
      {label: 'Cross-DB edges', value: edges.length,
       description: edges.filter(e => e.type === 'links-to').length + ' links-to'
         + (stale ? ' · ' + stale + ' stale code index(es)' : '')}]);
    wsTable.setItems(ws.workspaces || []);
    memberTable.setItems(members);
    if (edgeMember) await showEdges(edgeMember);
  }

  function confirmWrite(title, op, args, describe) {
    if (busy) return;
    void api(op, args, {allowFail: true}).then(preview => {
      if (!scope.current()) return;
      const body = el('div');
      body.append(el('p', describe));
      const dr = preview.dry_run;
      if (dr) {
        const pre = el('pre', JSON.stringify(dr, null, 2), 'fed-snippet');
        pre.style.maxHeight = '260px'; pre.style.overflow = 'auto';
        body.append(pre);
      } else if (preview._error || preview.error) {
        body.append(el('p', preview._error || preview.error, 'fed-message'));
      }
      AppUIDialog.show({title, body, signal: scope.signal, buttons: [{text: 'Cancel'},
        {text: 'Apply', primary: true, action: () => { void run(op, {...args, confirm: true}); }}]});
    }).catch(fail);
  }
  async function run(op, args) {
    if (busy || !scope.current()) return;
    busy = true; show('Working…');
    try {
      const r = await api(op, args);
      let note = r.note || 'Done.';
      if (Array.isArray(r.links)) {
        const ok = r.links.filter(x => x.member).length;
        note = 'Federated ' + r.workspace + ' + ' + ok + ' of ' + r.links.length + ' link database(s).';
        const missing = r.links.filter(x => !x.member).map(x => x.link);
        if (missing.length) note += ' No database for: ' + missing.join(', ') + '.';
      }
      show(note);
      await reload();
    } catch (error) { fail(error); } finally { busy = false; }
  }

  async function checkFreshness() {
    if (busy || !scope.current()) return;
    busy = true; show('Checking code index freshness (one git round-trip per repo)…');
    try {
      const r = await AppUIApi.operation('knowledge/code_nav', 'freshness_watch', {action: 'run', confirm: true},
        {signal: scope.signal});
      if (!r || !r.ok) throw new Error((r && (r._error || r.error)) || 'freshness check failed');
      const stale = r.stale || [];
      show('Checked ' + r.probed + ' code index(es): ' + (stale.length ? stale.length + ' stale (' + stale.join(', ') + ')' : 'all current or unknown') + '.');
      busy = false;
      await reload();
    } catch (error) { fail(error); } finally { busy = false; }
  }

  async function showEdges(member) {
    edgeMember = member;
    edgeTitle.textContent = 'Cross-DB edges of ' + member;
    const r = await api('edges', {db: member});
    if (scope.current()) edgeTable.setItems(r.edges || []);
  }

  async function search() {
    if (!query.trim()) { show('Type a query first.', true); return; }
    show('Searching…');
    const op = mode === 'fts' ? 'search' : 'vsearch';
    const args = {query, limit: 30};
    if (mode === 'vector') args.hybrid = false;
    const r = await api(op, args);
    if (!scope.current()) return;
    const rows = (r.results || []).map((h, i) => ({i, db: h.db, leg: h.leg || 'fts', remote: !!h.remote, node: h.node || {}}));
    hitTable.setItems(rows);
    let note = rows.length + ' hit(s) across ' + new Set(rows.map(x => x.db)).size + ' member(s)';
    if (op === 'vsearch' && r.vector === false) note += ' — vector leg unavailable (embeddings not signed in?), FTS only';
    if (r.remote_errors) note += ' — remote errors: ' + Object.keys(r.remote_errors).join(', ');
    show(note + '.');
  }

  function mount(host) {
    root = host; root.classList.add('fed-page');
    scope = AppUILifecycle.createViewScope({host, pagehide: true});
    const heading = el('div'); root.append(heading);
    scope.add(AppUIToolbar.create({container: heading, title: 'Federation',
      subtitle: 'Which workspaces and databases are federated, and cross-member search', signal: scope.signal,
      items: [{label: 'Reload', action: () => { void reload().then(() => show('Reloaded.')).catch(fail); }}]}));
    message = el('p', 'Loading…', 'fed-message'); message.setAttribute('role', 'status'); root.append(message);
    const summary = el('div'); root.append(summary);
    cards = AppUIStatCards.create({container: summary, columns: 4, compact: true, signal: scope.signal}); scope.add(cards);

    // --- workspaces (federate / unfederate) -------------------------------
    const wsPanel = el('section', null, 'fed-panel'); root.append(wsPanel);
    wsPanel.append(el('h2', 'Workspaces'));
    const wsHost = el('div', null, 'fed-table'); wsPanel.append(wsHost);
    wsTable = AppUIDataTable.create({container: wsHost, signal: scope.signal, getId: r => r.path, maxRows: 500,
      empty: 'No registered workspaces', columns: [
        {id: 'name', label: 'Workspace', width: '180px', sortable: true},
        {id: 'path', label: 'Path', width: '320px'},
        {id: 'has_index', label: 'Index', width: '80px', render: r => badge(r.has_index, 'yes', 'none')},
        {id: 'federated', label: 'Federated', width: '95px', sortable: true, render: r => badge(r.federated, 'yes', 'no')},
        {id: 'links_to', label: 'Links-to', width: '80px', sortable: true},
        {id: 'act', label: '', width: '200px', export: false, actions: r => [
          {label: r.federated ? 'Re-federate' : 'Federate', disabled: r.has_index === false,
           title: r.has_index === false ? 'Index the workspace first (workspace_rag.index)' : 'Register its index + its link databases',
           action: () => confirmWrite('Federate ' + r.name, 'federate', {workspace: r.path},
             'Register this workspace\'s index and each linked repo/doc database as members, with a links-to edge to each.')},
          {label: 'Unfederate', disabled: !r.federated,
           action: () => confirmWrite('Unfederate ' + r.name, 'unfederate', {workspace: r.path},
             'Drop this workspace member and its cross-edges. Linked databases stay registered.')}]}]});
    scope.add(wsTable);
    wsPanel.append(el('p', 'Membership is your choice (nothing is federated automatically). Federate also registers what the workspace links to.', 'fed-note'));

    // --- members -------------------------------------------------------------
    const iPanel = el('section', null, 'fed-panel'); root.append(iPanel);
    iPanel.append(el('h2', 'Available indexes'));
    const iBar = el('div'); iPanel.append(iBar);
    scope.add(AppUIToolbar.create({container: iBar, signal: scope.signal, items: [
      {type: 'input', ariaLabel: 'Workspace to link into', placeholder: 'workspace name (for Link)',
       onInput: v => { linkWs = v; }}]}));
    const iHost = el('div', null, 'fed-table'); iPanel.append(iHost);
    candTable = AppUIDataTable.create({container: iHost, signal: scope.signal, getId: r => r.path, maxRows: 500,
      empty: 'No built indexes declared by any app', columns: [
        {id: 'label', label: 'Index', width: '260px', sortable: true},
        {id: 'app', label: 'Built by', width: '170px', sortable: true, filterable: true},
        {id: 'bytes', label: 'Size', width: '90px', sortable: true, render: r => el('span', fmtBytes(r.bytes))},
        {id: 'federated', label: 'Federated', width: '95px', render: r => badge(r.federated, 'yes', 'no')},
        {id: 'path', label: 'Path', width: '320px'},
        {id: 'act', label: '', width: '210px', export: false, actions: r => [
          {label: r.federated ? 'Re-federate' : 'Federate',
           action: () => confirmWrite('Federate ' + r.name, 'attach', {path: r.path},
             'Register this index as a federation member so cross-topic search reaches it.')},
          {label: 'Link into workspace', disabled: false,
           action: () => {
             if (!linkWs.trim()) { show('Type a workspace name in the box above first.', true); return; }
             confirmWrite('Link ' + r.name + ' into ' + linkWs, 'attach', {path: r.path, workspace: linkWs.trim()},
               'Add a link to this index in the workspace (and federate it), so the topic reaches it.');
           }}]}]});
    scope.add(candTable);
    iPanel.append(el('p', 'Indexes the apps have built (declared in their manifests). Nothing is federated or linked until you choose.', 'fed-note'));

    // --- members -------------------------------------------------------------
    const mPanel = el('section', null, 'fed-panel'); root.append(mPanel);
    mPanel.append(el('h2', 'Members'));
    const mHost = el('div', null, 'fed-table'); mPanel.append(mHost);
    memberTable = AppUIDataTable.create({container: mHost, signal: scope.signal, getId: r => r.name, maxRows: 1000,
      empty: 'No members yet', columns: [
        {id: 'name', label: 'Member', width: '180px', sortable: true},
        {id: 'domain', label: 'Domain', width: '100px', sortable: true, filterable: true},
        {id: 'node_count', label: 'Nodes', width: '90px', sortable: true},
        {id: 'reachable', label: 'Reachable', width: '95px', render: r => badge(r.reachable, 'yes', 'no')},
        {id: 'remote', label: 'Where', width: '80px', render: r => el('span', r.remote ? 'remote' : 'local')},
        {id: 'last_sync', label: 'Last sync', width: '150px', sortable: true},
        {id: 'freshness', label: 'Index freshness', width: '150px',
         getValue: r => (freshness[r.name] || {}).state || '', render: r => freshnessCell(r)},
        {id: 'db_path', label: 'Database', width: '340px'},
        {id: 'act', label: '', width: '230px', export: false, actions: r => [
          {label: 'Edges', action: () => { void showEdges(r.name).catch(fail); }},
          {label: 'Check freshness', disabled: r.domain !== 'code',
           title: r.domain === 'code' ? 'Probe every code index now (indexed commit vs HEAD)' : 'Only code indexes track a commit',
           action: () => { void checkFreshness(); }},
          {label: 'Unregister', action: () => confirmWrite('Unregister ' + r.name, 'unregister', {name: r.name},
            'Drop this member and its cross-edges from the registry (the database file is not touched).')}]}]});
    scope.add(memberTable);

    // --- edges ------------------------------------------------------------
    const ePanel = el('section', null, 'fed-panel'); root.append(ePanel);
    edgeTitle = el('h2', 'Cross-DB edges (pick a member\'s Edges)'); ePanel.append(edgeTitle);
    const eHost = el('div', null, 'fed-table'); ePanel.append(eHost);
    edgeTable = AppUIDataTable.create({container: eHost, signal: scope.signal, getId: r => r.id, maxRows: 1000,
      empty: 'No edges', columns: [
        {id: 'type', label: 'Type', width: '110px', sortable: true, filterable: true},
        {id: 'source_db', label: 'From', width: '160px', sortable: true},
        {id: 'source_node_id', label: 'Node', width: '70px'},
        {id: 'target_db', label: 'To', width: '160px', sortable: true},
        {id: 'target_node_id', label: 'Node', width: '70px'},
        {id: 'metadata', label: 'Detail', width: '360px', render: r => el('span', typeof r.metadata === 'string' ? r.metadata : JSON.stringify(r.metadata || ''), 'fed-snippet')}]});
    scope.add(edgeTable);
    ePanel.append(el('p', 'Node 0 on a links-to edge means the database as a whole (a workspace links to that repo or doc set).', 'fed-note'));

    // --- search test bench -------------------------------------------------
    const sPanel = el('section', null, 'fed-panel'); root.append(sPanel);
    sPanel.append(el('h2', 'Search across members'));
    const sBar = el('div'); sPanel.append(sBar);
    scope.add(AppUIToolbar.create({container: sBar, signal: scope.signal, items: [
      {type: 'input', ariaLabel: 'Search query', placeholder: 'e.g. partition weight', onInput: v => { query = v; }},
      {type: 'select', ariaLabel: 'Search mode', value: mode, options: [
        {value: 'hybrid', label: 'Hybrid (vector + FTS)'}, {value: 'vector', label: 'Vector only'}, {value: 'fts', label: 'Full-text only'}],
       onChange: v => { mode = v; }},
      {label: 'Search', primary: true, action: () => { void search().catch(fail); }}]}));
    const hHost = el('div', null, 'fed-table'); sPanel.append(hHost);
    hitTable = AppUIDataTable.create({container: hHost, signal: scope.signal, getId: r => r.i, maxRows: 200,
      empty: 'No results', columns: [
        {id: 'db', label: 'Member', width: '160px', sortable: true, filterable: true},
        {id: 'leg', label: 'Leg', width: '70px', sortable: true},
        {id: 'key', label: 'Key', width: '260px', getValue: r => r.node.key || r.node.title || '',
         render: r => el('span', r.node.key || r.node.title || ('#' + (r.node.id ?? '')))},
        {id: 'text', label: 'Text', width: '460px', getValue: r => r.node.content || r.node.snippet || '',
         render: r => el('span', String(r.node.snippet || r.node.content || r.node.description || '').slice(0, 220), 'fed-snippet')}]});
    scope.add(hitTable);

    void reload().then(() => show('Ready.')).catch(fail);
  }
  window.AppUIReady.then(() => AppUI.createApp({id: 'knowledge-federation', title: 'Federation', statusbar: {}, content: {render: mount}}));
})();
