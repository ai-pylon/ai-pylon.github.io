(function () {
  'use strict';
  // URL state is owned by the shared tree route (?library=<vis path>): selecting a
  // tree node, a gallery card or a tab all select the same tree path.
  const base = '/v1/apps/google/youtube/';
  let tree, table, poller, jobPoller, notice, main, vmBadge, vmCount, countEl, runnerSelect, prereqBox, secTitle;
  let localItems = [], remoteItems = [], remoteError = '', jobId = '', disposed = false;
  // Capture runners: 'vm' (Google VM) or a daemon linked to this server (e.g. this PC). Each has its own
  // prerequisites (declared in the app manifest) and its own captures.
  let runners = [], runner = '', setupWatch = 0;
  const runnerRow = () => runners.find(r => r.id === runner) || { id: runner, label: runner || 'VM' };
  const runnerLabel = () => runnerRow().label || runner;
  let selection = 0, treeFingerprint = null, shown = null;

  const mk = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  async function req(url, args = {}) { const r = await AppUIApi.request(url, args); if (!r.ok) throw new Error(r._error || r.error || 'Request failed'); return r; }
  const api = (op, args) => req(base + op, args);
  function msg(text, kind) { if (disposed || !notice) return; notice.textContent = text || ''; notice.dataset.kind = kind || ''; }
  function fmtDur(s) { s = +s || 0; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60); return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0') : m + ':' + String(sec).padStart(2, '0'); }
  function fmtNum(n) { return n != null && n !== '' ? Number(n).toLocaleString() : ''; }
  function fmtDate(d) { const s = String(d || ''); return s.length === 8 ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : s.slice(0, 10); }
  const videoIdOf = text => { const m = String(text || '').match(/(?:v=|youtu\.be\/|shorts\/|live\/)([A-Za-z0-9_-]{11})/); return m ? m[1] : (/^[A-Za-z0-9_-]{11}$/.test(text) ? text : ''); };
  const rowOf = vid => localItems.find(r => r.video_id === vid) || {};
  function chip(text, cls) { const c = mk('span', 'yt-chip' + (cls ? ' ' + cls : ''), text); return c; }
  function stateChip(state) { const c = chip(state || 'unknown', 'yt-state'); c.dataset.state = state || ''; return c; }
  // The stored thumbnail may be a size YouTube never made (maxresdefault 404s);
  // hqdefault exists for every video, then a placeholder.
  function thumbImg(src, cls, vid) {
    const img = mk('img', cls); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
    const fallback = vid ? 'https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg' : '';
    img.onerror = () => {
      if (fallback && img.src !== fallback) { img.src = fallback; return; }
      const ph = mk('div', cls + ' yt-ph', '▶'); img.replaceWith(ph);
    };
    img.src = src || fallback;
    if (!img.src) queueMicrotask(() => img.onerror());
    return img;
  }

  // ---- tree ------------------------------------------------------------------
  const toTreeNode = c => ({ name: c.title, path: c.path, hasChildren: c.has_children, data: c, badge: c.badge });
  const toLocalNode = r => ({ name: r.title, path: r.video_id, hasChildren: true, data: r, badge: r.state === 'complete' ? '' : r.state });
  const childrenOf = async p => (await api('vis_children', { path: p })).children.map(toTreeNode);

  function refreshTree() {
    if (!tree) return;
    const fp = JSON.stringify(localItems.map(r => [r.video_id, r.sha256]));
    if (fp === treeFingerprint) return;
    treeFingerprint = fp;
    tree.setRoots([{ name: 'Local library', path: '', hasChildren: true, badge: String(localItems.length), children: localItems.map(toLocalNode) }]);
  }

  // Select a vis path the same way a tree click does: reveal, persist the route, open.
  async function go(path) {
    if (!path) { tree?.clearRoute(); tree?.setActive(''); showLibrary(); return; }
    await tree?.revealPath(path, { getChildren: (p, i) => i === 0 ? localItems.map(toLocalNode) : childrenOf(p) }).catch(() => {});
    tree?.persistSelection({ path });
    open(path);
  }

  // ---- data ------------------------------------------------------------------
  async function refresh() {
    const [s, r] = await Promise.allSettled([api('status'), api('remote_list', runner ? { runner } : {})]);
    if (disposed) return;
    if (s.status === 'fulfilled') {
      localItems = s.value.items || [];
      if (countEl) countEl.textContent = localItems.length + ' saved';
      refreshTree();
      if (shown === '') showLibrary();
    } else msg(s.reason.message, 'error');
    remoteError = r.status === 'rejected' ? r.reason.message : '';
    remoteItems = r.status === 'fulfilled' ? (r.value.items || []) : [];
    table?.setItems(remoteItems);
    drawRunner();
    if (vmCount) vmCount.textContent = remoteError ? remoteError : remoteItems.length + ' capture(s)';
  }

  // ---- capture runners -------------------------------------------------------------
  async function loadRunners() {
    try {
      const r = await api('runners');
      if (disposed) return;
      runners = r.runners || [];
      if (!runner || !runners.some(x => x.id === runner)) runner = r.default || 'vm';
      if (runnerSelect) {
        runnerSelect.replaceChildren(...runners.map(x => { const o = mk('option', '', x.label + (x.connected ? (x.ready ? '' : ' (needs setup)') : ' (offline)')); o.value = x.id; return o; }));
        runnerSelect.value = runner;
      }
      drawRunner();
    } catch (e) { msg(e.message, 'error'); }
  }

  function drawRunner() {
    const row = runnerRow();
    if (secTitle) secTitle.textContent = 'Captures on ' + runnerLabel();
    if (vmBadge) {
      const off = remoteError || row.connected === false;
      vmBadge.textContent = runnerLabel() + (off ? ': offline' : row.ready === false ? ': needs setup' : row.ready ? ': ready' : '');
      vmBadge.dataset.state = off ? 'off' : row.ready === false ? 'warn' : 'on';
      vmBadge.title = remoteError || row.error || 'Where new captures run';
    }
    if (!prereqBox) return;
    prereqBox.replaceChildren();
    const items = (row.prerequisites && row.prerequisites.items) || [];
    const missing = items.filter(i => !['ok', 'skipped'].includes(i.state));
    prereqBox.hidden = !(row.connected && (row.ready === false || missing.length));
    if (prereqBox.hidden) return;
    const head = mk('div', 'yt-prereq-head');
    head.append(mk('strong', '', row.ready ? 'Optional extras on ' + runnerLabel() : runnerLabel() + ' needs these before it can capture'));
    if (!row.ready) {
      const btn = mk('button', 'yt-btn', setupWatch ? 'Installing…' : 'Install prerequisites'); btn.type = 'button'; btn.disabled = !!setupWatch;
      btn.onclick = installPrereqs; head.append(btn);
    }
    prereqBox.append(head);
    const list = mk('ul', 'yt-prereq-list');
    for (const i of (missing.length ? missing : items)) {
      const li = mk('li', '');
      li.append(mk('code', '', i.name), mk('span', 'yt-chip yt-state', i.optional ? 'optional' : i.state), mk('span', 'yt-muted', ' ' + (i.reason || '') + (i.install ? ' (install: ' + i.install + ')' : '')));
      li.querySelector('.yt-state').dataset.state = i.state === 'ok' ? 'complete' : i.optional ? '' : 'failed';
      list.append(li);
    }
    if (!items.length) list.append(mk('li', 'yt-muted', 'This runner reports only that its capture libraries are missing.'));
    prereqBox.append(list);
  }

  async function installPrereqs() {
    try {
      await api('runner_setup', { runner, confirm: true });
      msg('Installing the capture prerequisites on ' + runnerLabel() + ' as a background job. This can take a few minutes.', 'ok');
      const started = Date.now();
      clearInterval(setupWatch);
      setupWatch = setInterval(async () => {
        await loadRunners();
        if (runnerRow().ready || Date.now() - started > 15 * 60000) {
          clearInterval(setupWatch); setupWatch = 0; drawRunner();
          msg(runnerRow().ready ? runnerLabel() + ' is ready to capture.' : 'Setup has not finished; check again later.', runnerRow().ready ? 'ok' : 'error');
        }
      }, 10000);
      drawRunner();
    } catch (e) { msg(e.message, 'error'); }
  }

  async function tickJob() {
    if (!jobId || disposed) return;
    try {
      const r = await req('/v1/apps/platform/work_runner/wait', { job_id: jobId, timeout_s: 20 });
      const job = r.job || r;
      if (job.status === 'done') {
        const val = job.op_result;
        if (!val?.ok) throw new Error(val?._error || val?.error || 'Local fetch failed');
        msg('Saved to the local library: ' + val.uri, 'ok');
        jobId = ''; await refresh();
      } else if (['error', 'failed', 'cancelled'].includes(job.status)) throw new Error(job.error || job.status);
    } catch (e) { jobId = ''; msg(e.message, 'error'); }
  }

  async function fetchLocal(videoId) {
    if (jobId) { msg('Wait for the current download to finish.'); return; }
    try {
      const r = await req('/v1/apps/platform/work_runner/submit', { kind: 'op', app: 'google/youtube', op: 'fetch', args: { video_id: videoId, runner, confirm: true }, timeout: 600, label: 'Fetch YouTube ' + videoId, confirm: true });
      jobId = r.job?.id || r.job_id;
      msg('Downloading ' + videoId + ' from ' + runnerLabel() + '…');
    } catch (e) { msg(e.message, 'error'); }
  }

  // ---- library (nothing selected) ----------------------------------------------
  function showLibrary() {
    shown = ''; selection++;
    const wrap = mk('div', 'yt-library');
    const filter = mk('input', 'yt-filter'); filter.type = 'search'; filter.placeholder = 'Filter by title or channel…';
    const grid = mk('div', 'yt-grid');
    const draw = () => {
      const q = filter.value.trim().toLowerCase();
      const rows = localItems.filter(r => !q || (r.title + ' ' + r.channel).toLowerCase().includes(q));
      grid.replaceChildren(...rows.map(card));
      if (!rows.length) grid.append(mk('p', 'yt-empty', localItems.length ? 'No video matches the filter.' : 'Your library is empty. Paste a YouTube link above to capture a video.'));
    };
    filter.oninput = draw;
    wrap.append(filter, grid); draw();
    main.replaceChildren(wrap);
  }

  function card(r) {
    const c = mk('button', 'yt-card'); c.type = 'button'; c.title = r.title;
    const media = mk('div', 'yt-card-media');
    media.append(thumbImg(r.thumbnail, 'yt-card-thumb', r.video_id));
    if (r.state && r.state !== 'complete') { const s = stateChip(r.state); s.classList.add('yt-card-state'); media.append(s); }
    const body = mk('div', 'yt-card-body');
    body.append(mk('div', 'yt-card-title', r.title), mk('div', 'yt-card-channel', r.channel || ''));
    const meta = mk('div', 'yt-card-meta');
    meta.append(mk('span', '', fmtNum(r.caption_tracks) + ' transcript' + (+r.caption_tracks === 1 ? '' : 's')), mk('span', '', fmtNum(r.comment_count) + ' comments'));
    body.append(meta);
    c.append(media, body);
    c.onclick = () => go(r.video_id);
    return c;
  }

  // ---- video view ----------------------------------------------------------------
  const TABS = [['overview', 'Overview'], ['transcripts', 'Transcript'], ['comments', 'Comments'], ['metadata', 'Details']];
  function tabOf(path) { const p = path.split('/'); return p[1] === 'transcripts' ? 'transcripts' : p[1] === 'comments' || p[1] === 'comment' ? 'comments' : p[1] === 'metadata' ? 'metadata' : 'overview'; }

  async function open(path) {
    if (!path) { showLibrary(); return; }
    const cur = ++selection; shown = path;
    const vid = path.split('/')[0];
    let video;
    try { video = await api('vis_node', { path: vid }); }
    catch (e) { if (cur === selection) main.replaceChildren(mk('p', 'yt-error', e.message)); return; }
    if (disposed || cur !== selection) return;
    const row = rowOf(vid), meta = (video.attributes || {}).metadata || {};

    const view = mk('div', 'yt-video');
    const back = mk('button', 'yt-back', '← Library'); back.type = 'button'; back.onclick = () => go('');

    const head = mk('header', 'yt-vhead');
    head.append(thumbImg(row.thumbnail || meta.thumbnail || meta.image, 'yt-vthumb', vid));
    const info = mk('div', 'yt-vinfo');
    info.append(mk('h2', 'yt-vtitle', video.title));
    if (meta.channel || row.channel) info.append(mk('div', 'yt-vchannel', meta.channel || row.channel));
    const stats = mk('div', 'yt-vstats');
    const dur = meta.duration || meta.lengthSeconds, views = meta.viewCount || meta.view_count, pub = meta.publishedDate || meta.upload_date, likes = meta.likeCount || meta.like_count;
    if (dur) stats.append(chip(fmtDur(dur)));
    if (views) stats.append(chip(fmtNum(views) + ' views'));
    if (likes) stats.append(chip(fmtNum(likes) + ' likes'));
    if (pub) stats.append(chip(fmtDate(pub)));
    stats.append(stateChip(row.state || video.attributes?.state));
    info.append(stats);
    const actions = mk('div', 'yt-vactions');
    const url = video.attributes?.source_url || row.url;
    if (url) { const a = mk('a', 'yt-btn', 'Watch on YouTube ↗'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; actions.append(a); }
    const copy = mk('button', 'yt-btn', 'Copy link'); copy.type = 'button';
    copy.onclick = () => { const href = tree?.nodeLink({ path }) || location.href; (window.AppUICore?.copyText ? AppUICore.copyText(href) : navigator.clipboard?.writeText(href)); msg('Link copied.', 'ok'); };
    actions.append(copy);
    info.append(actions);
    head.append(info);

    const tabs = mk('nav', 'yt-tabs'); tabs.setAttribute('role', 'tablist');
    const active = tabOf(path), counts = { transcripts: row.caption_tracks, comments: row.comment_count };
    for (const [id, label] of TABS) {
      const t = mk('button', 'yt-tab' + (id === active ? ' active' : ''), label); t.type = 'button'; t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', String(id === active));
      if (counts[id] != null && counts[id] !== '') t.append(mk('span', 'yt-tab-count', fmtNum(counts[id])));
      t.onclick = () => go(id === 'overview' ? vid : vid + '/' + id);
      tabs.append(t);
    }
    const panel = mk('section', 'yt-tabpanel'); panel.setAttribute('role', 'tabpanel');
    view.append(back, head, tabs, panel);
    main.replaceChildren(view);
    main.scrollTop = 0;

    try {
      if (active === 'overview') renderOverview(video, meta, panel);
      else if (active === 'transcripts') await renderTranscripts(vid, path, panel, cur);
      else if (active === 'comments') await renderComments(vid, panel, cur);
      else await renderDetails(vid, panel, cur);
    } catch (e) { if (cur === selection) panel.replaceChildren(mk('p', 'yt-error', e.message)); }
  }

  function linkify(text, el) {
    // Timestamps become seek links on YouTube; everything else stays plain text.
    const url = (rowOf(shown?.split('/')[0]).url || '');
    for (const part of String(text).split(/(\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)/)) {
      if (/^(?:\d{1,2}:)?\d{1,2}:\d{2}$/.test(part) && url) {
        const sec = part.split(':').reduce((a, n) => a * 60 + +n, 0);
        const a = mk('a', 'yt-ts', part); a.href = url + (url.includes('?') ? '&' : '?') + 't=' + sec + 's'; a.target = '_blank'; a.rel = 'noopener noreferrer';
        el.append(a);
      } else el.append(document.createTextNode(part));
    }
  }

  function renderOverview(video, meta, panel) {
    const desc = (video.content || meta.description || '').trim();
    if (!desc) { panel.append(mk('p', 'yt-empty', 'No description.')); return; }
    const p = mk('div', 'yt-desc'); linkify(desc, p); panel.append(p);
  }

  async function renderTranscripts(vid, path, panel, cur) {
    const tracks = (await api('vis_children', { path: vid + '/transcripts' })).children || [];
    if (cur !== selection) return;
    if (!tracks.length) { panel.append(mk('p', 'yt-empty', 'No transcripts were captured for this video.')); return; }
    const want = path.split('/').length > 2 ? path : tracks[0].path;
    const bar = mk('div', 'yt-toolbar');
    const picker = mk('div', 'yt-segment');
    for (const t of tracks) {
      const b = mk('button', 'yt-seg' + (t.path === want ? ' active' : ''), t.title); b.type = 'button';
      b.onclick = () => go(t.path);
      picker.append(b);
    }
    const find = mk('input', 'yt-filter yt-filter-sm'); find.type = 'search'; find.placeholder = 'Find in transcript…';
    bar.append(picker, find);
    const box = mk('div', 'yt-transcript', 'Loading…');
    panel.append(bar, box);
    const node = await api('vis_node', { path: want });
    if (cur !== selection) return;
    // One caption per line; search keeps matching lines.
    const lines = String(node.content || '').split(/\n/).map(s => s.trim()).filter(Boolean);
    const draw = () => {
      const q = find.value.trim().toLowerCase();
      const shownLines = q ? lines.filter(l => l.toLowerCase().includes(q)) : lines;
      box.replaceChildren(...shownLines.map(t => { const p = mk('div', 'yt-line'); linkify(t, p); return p; }));
      if (!shownLines.length) box.append(mk('p', 'yt-empty', q ? 'No line matches.' : 'This transcript is empty.'));
    };
    find.oninput = draw; draw();
  }

  async function renderComments(vid, panel, cur) {
    // The library pages comments (at most 100 per page); load them all.
    const all = [];
    for (let page = 0; page < 50; page++) {
      const r = await api('vis_children', { path: vid + '/comments', page, page_size: 100 });
      if (cur !== selection) return;
      all.push(...(r.children || []));
      if (!r.more) break;
    }
    if (!all.length) { panel.append(mk('p', 'yt-empty', 'No comments were captured.')); return; }
    const bar = mk('div', 'yt-toolbar');
    const find = mk('input', 'yt-filter yt-filter-sm'); find.type = 'search'; find.placeholder = 'Filter comments…';
    const sort = mk('select', 'yt-select');
    for (const [v, l] of [['order', 'Original order'], ['likes', 'Most liked']]) { const o = mk('option', '', l); o.value = v; sort.append(o); }
    const count = mk('span', 'yt-muted');
    bar.append(find, sort, count);
    const list = mk('div', 'yt-comments');
    panel.append(bar, list);
    const draw = () => {
      const q = find.value.trim().toLowerCase();
      let rows = all.filter(c => !q || ((c.title || '') + ' ' + (c.description || '')).toLowerCase().includes(q));
      if (sort.value === 'likes') rows = rows.slice().sort((a, b) => (+b.attributes?.likes || 0) - (+a.attributes?.likes || 0));
      count.textContent = rows.length + ' of ' + all.length;
      list.replaceChildren(...rows.map(c => {
        const reply = c.attributes?.parent && c.attributes.parent !== 'root';
        const el = mk('article', 'yt-comment' + (reply ? ' yt-reply' : ''));
        const h = mk('div', 'yt-comment-head');
        h.append(mk('span', 'yt-comment-author', c.title || 'Anonymous'));
        if (c.attributes?.likes) h.append(mk('span', 'yt-muted', '♥ ' + fmtNum(c.attributes.likes)));
        const body = mk('p', 'yt-comment-text'); linkify(c.description || '', body);
        el.append(h, body);
        return el;
      }));
    };
    find.oninput = draw; sort.onchange = draw; draw();
  }

  async function renderDetails(vid, panel, cur) {
    const node = await api('vis_node', { path: vid + '/metadata' });
    if (cur !== selection) return;
    let meta = {};
    try { meta = JSON.parse(node.content || '{}'); } catch (e) { meta = node.attributes?.metadata || {}; }
    const row = rowOf(vid);
    const facts = [
      ['Video ID', vid], ['Channel', meta.channel], ['Duration', meta.duration && fmtDur(meta.duration)],
      ['Views', fmtNum(meta.viewCount ?? meta.view_count)], ['Likes', fmtNum(meta.likeCount ?? meta.like_count)],
      ['Comments on YouTube', fmtNum(meta.commentCount ?? row.comment_count_total)], ['Comments captured', fmtNum(row.comment_count_captured)],
      ['Published', fmtDate(meta.publishedDate || meta.upload_date)], ['Captured', fmtDate(row.updated)], ['Saved locally', fmtDate(row.fetched)],
      ['Capture state', row.state], ['Library address', 'vis://youtube/' + vid],
    ].filter(([, v]) => v != null && v !== '');
    const dl = mk('dl', 'yt-facts');
    for (const [k, v] of facts) dl.append(mk('dt', '', k), mk('dd', '', String(v)));
    panel.append(dl);
    let warn = [];
    try { warn = JSON.parse(String(row.warnings || '[]').replace(/'/g, '"')); } catch (e) { warn = []; }
    if (warn.length) { const w = mk('div', 'yt-warn'); w.append(mk('strong', '', 'Capture notes')); for (const x of warn) w.append(mk('div', '', x)); panel.append(w); }
  }

  // ---- capture bar ---------------------------------------------------------------
  function captureBar() {
    const bar = mk('div', 'yt-capture');
    const titleRow = mk('div', 'yt-capture-head');
    countEl = mk('span', 'yt-muted', '');
    vmBadge = mk('span', 'yt-vm', '…');
    titleRow.append(mk('h1', 'yt-h1', 'YouTube Library'), countEl, vmBadge);
    const form = mk('form', 'yt-form');
    const urlInput = mk('input', 'yt-url'); urlInput.type = 'url'; urlInput.placeholder = 'Paste a YouTube link to capture its details, transcript and comments'; urlInput.required = true;
    const capture = mk('button', 'yt-btn yt-btn-primary', 'Capture'); capture.type = 'submit';
    runnerSelect = mk('select', 'yt-select yt-runner'); runnerSelect.setAttribute('aria-label', 'Run capture on');
    runnerSelect.onchange = async () => {
      runner = runnerSelect.value; drawRunner();
      api('runner_configure', { default: runner, confirm: true }).catch(() => {});
      await refresh();
    };
    const runOn = mk('label', 'yt-runon'); runOn.append(mk('span', 'yt-muted', 'Run on'), runnerSelect);
    const opts = mk('details', 'yt-opts');
    opts.append(mk('summary', '', 'Options'));
    const lang = mk('select', 'yt-select');
    for (const [v, l] of [['ko', 'Korean'], ['en', 'English'], ['ko,en', 'Korean + English'], ['auto', 'Auto']]) { const o = mk('option', '', l); o.value = v; lang.append(o); }
    const max = mk('input', 'yt-num'); max.type = 'number'; max.min = '0'; max.max = '1000'; max.value = '100';
    const l1 = mk('label', 'yt-opt'); l1.append(mk('span', '', 'Transcript language'), lang);
    const l2 = mk('label', 'yt-opt'); l2.append(mk('span', '', 'Max comments'), max);
    opts.append(l1, l2);
    form.append(urlInput, runOn, capture, opts);
    form.onsubmit = async e => {
      e.preventDefault();
      const url = urlInput.value.trim();
      if (!videoIdOf(url)) { msg('That does not look like a YouTube video link.', 'error'); return; }
      capture.disabled = true;
      try {
        if (runnerRow().ready === false) throw new Error(runnerLabel() + ' needs its prerequisites installed first (see below).');
        const r = await api('capture', { url, runner, language: lang.value, max_comments: +max.value, backend: 'auto', confirm: true });
        msg('Capture started on ' + runnerLabel() + ' (' + (r.job_id || r.video_id || 'queued') + '). It is saved to the library automatically when done.', 'ok');
        urlInput.value = ''; await refresh();
      } catch (err) { msg(err.message, 'error'); }
      finally { capture.disabled = false; }
    };
    notice = mk('p', 'yt-notice'); notice.setAttribute('role', 'status');
    prereqBox = mk('div', 'yt-prereq'); prereqBox.hidden = true;
    bar.append(titleRow, form, prereqBox, notice);
    loadRunners().then(refresh);
    return bar;
  }

  function vmSection() {
    const sec = mk('details', 'yt-vmsec');
    const sum = mk('summary', '');
    secTitle = mk('span', 'yt-vmsec-title', 'Captures');
    sum.append(secTitle);
    vmCount = mk('span', 'yt-muted', '');
    sum.append(vmCount);
    const inv = mk('div', 'yt-vmtable');
    sec.append(sum, inv);
    table = AppUIDataTable.create({
      container: inv, items: [], getId: row => row.video_id,
      columns: [
        { id: 'title', label: 'Video', sortable: true },
        { id: 'channel', label: 'Channel', sortable: true },
        { id: 'state', label: 'Status', sortable: true },
        { id: 'caption_tracks', label: 'Transcripts', sortable: true },
        { id: 'comment_count', label: 'Comments', sortable: true },
        { id: 'local', label: 'In library', render: row => row.local ? (row.local_sha256 === row.sha256 ? 'Yes' : 'Update available') : 'No' },
        { id: 'warnings', label: 'Notes', render: row => (row.warnings || []).join(' | ') },
        { id: 'actions', label: '', actions: row => [
          ...(['complete', 'partial'].includes(row.state) && !(row.local && row.local_sha256 === row.sha256) ? [{ label: row.local ? 'Update' : 'Save to library', action: () => fetchLocal(row.video_id) }] : []),
          ...(row.local ? [{ label: 'Open', action: () => go(row.video_id) }] : [])
        ] }
      ],
      empty: 'No captures here yet.'
    });
    return sec;
  }

  // ---- boot ----------------------------------------------------------------------
  function mountTree(host) {
    treeFingerprint = null;
    const box = mk('div', 'yt-tree-box');
    host.append(box);
    tree = AppUITree.create({
      container: box, searchable: true, searchPlaceholder: 'Search the library…', storageKey: 'web-youtube.tree',
      onSelect: item => open(item.path),
      onRouteEmpty: () => showLibrary(),
      onExpand: (item, done) => (item.path === '' ? Promise.resolve(localItems.map(toLocalNode)) : childrenOf(item.path))
        .then(done).catch(e => { msg(e.message, 'error'); done([]); })
    });
    refreshTree();
    return () => tree?.destroy();
  }

  window.AppUIReady.then(() => AppUI.createApp({
    id: 'google-youtube', title: 'YouTube Library',
    leftSidebar: { width: 300, tabs: [{ id: 'library', label: 'Library', active: true, render: mountTree }] },
    content: { render(el) {
      el.className = 'yt-page';
      main = mk('div', 'yt-main');
      el.append(captureBar(), main, vmSection());
      showLibrary();
      // Links from the previous page version used ?path=<vis path>.
      const legacy = new URL(location.href).searchParams.get('path');
      refresh().then(() => {
        if (!legacy) return;
        const u = new URL(location.href); u.searchParams.delete('path'); history.replaceState(history.state, '', u);
        go(legacy);
      });
      poller = AppUIPollRefresh.create(refresh, 60000, { refreshOnVisible: true }); poller.start();
      jobPoller = AppUIPollRefresh.create(tickJob, 2500, { refreshOnVisible: true }); jobPoller.start();
    } }
  }));

  window.addEventListener('pagehide', () => {
    disposed = true; selection++;
    poller?.stop(); jobPoller?.stop(); clearInterval(setupWatch);
    tree?.destroy(); table?.destroy();
  });
})();
