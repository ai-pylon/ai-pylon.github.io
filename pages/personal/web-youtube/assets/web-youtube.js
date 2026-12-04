(function () {
  'use strict';
  let router, tree, table, poller, jobPoller, notice, details;
  let localItems = [], remoteItems = [], jobId = '', disposed = false;
  let selection = 0, treeFingerprint = null;
  const base = '/v1/apps/personal/web-youtube/';

  const mk = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  async function req(url, args = {}) { const r = await AppUIApi.request(url, args); if (!r.ok) throw new Error(r._error || r.error || 'Request failed'); return r; }
  const api = (op, args) => req(base + op, args);
  function msg(text) { if (!disposed && notice) notice.textContent = text; }
  function fmtDur(s) { s = +s || 0; const h = Math.floor(s/3600), m = Math.floor((s%3600)/60), sec = Math.floor(s%60); return h ? h+':'+String(m).padStart(2,'0')+':'+String(sec).padStart(2,'0') : m+':'+String(sec).padStart(2,'0'); }
  function fmtNum(n) { return n != null ? Number(n).toLocaleString() : ''; }
  function fmtDate(d) { const s = String(d||''); return s.length===8 ? s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8) : (s||'').slice(0,10); }

  // ---- tree helpers --------------------------------------------------------
  const toTreeNode = c => ({ name: c.title, path: c.path, hasChildren: c.has_children, data: c, badge: c.badge });
  const toLocalNode = r => ({ name: r.title, path: r.video_id, hasChildren: true, data: r, badge: r.state });

  function refreshTree() {
    if (!tree) return;
    const fp = JSON.stringify(localItems.map(r => [r.video_id, r.sha256]));
    if (fp === treeFingerprint) return;
    treeFingerprint = fp;
    tree.setRoots([{ name: 'Local library', path: '', hasChildren: true, badge: String(localItems.length),
                     children: localItems.map(toLocalNode) }]);
    if (router?.get('path')) tree.revealPath(router.get('path'), { getChildren: async p => (await api('vis_children', {path:p})).children.map(toTreeNode) }).catch(() => {});
  }

  async function refresh() {
    const [s, r] = await Promise.allSettled([api('status'), api('remote_list')]);
    if (disposed) return;
    if (s.status === 'fulfilled') { localItems = s.value.items || []; refreshTree(); }
    if (r.status === 'fulfilled') { remoteItems = r.value.items || []; table.setItems(remoteItems); }
    const failed = [s,r].find(x => x.status==='rejected');
    if (failed) msg(failed.reason.message);
  }

  async function tickJob() {
    if (!jobId || disposed) return;
    try {
      const r = await req('/v1/apps/platform/work_runner/wait', {job_id:jobId, timeout_s:20});
      const job = r.job || r;
      if (job.status === 'done') {
        const val = job.op_result;
        if (!val?.ok) throw new Error(val?._error || val?.error || 'Local fetch failed');
        msg('Available locally: ' + val.uri);
        jobId = ''; await refresh(); tree?.expandAll();
      } else if (['error','failed','cancelled'].includes(job.status)) throw new Error(job.error || job.status);
    } catch (e) { jobId = ''; msg(e.message); }
  }

  async function fetchLocal(row) {
    if (jobId) { msg('Wait for the current local fetch.'); return; }
    try {
      const r = await req('/v1/apps/platform/work_runner/submit', {kind:'op', app:'personal/web-youtube', op:'fetch', args:{video_id:row.video_id, confirm:true}, timeout:600, label:'Fetch YouTube '+row.video_id, confirm:true});
      jobId = r.job?.id || r.job_id;
      msg('Fetching locally: ' + jobId);
    } catch (e) { msg(e.message); }
  }

  // ---- navigation ----------------------------------------------------------
  function navigate(path) { if (router.get('path')===path) openNode(path); else router.set('path', path); }

  // ---- detail renderers ----------------------------------------------------
  function renderVideo(item, el) {
    const attrs = item.attributes || {};
    const meta = attrs.metadata || {};
    const catalogRow = localItems.find(r => r.video_id === attrs.video_id) || {};
    const thumb = catalogRow.thumbnail || meta.image || meta.thumbnail || '';

    const header = mk('div', 'yt-dh');
    if (thumb) {
      const img = mk('img', 'yt-dh-thumb');
      img.src = thumb; img.alt = '';
      img.onerror = () => img.style.display = 'none';
      header.append(img);
    }
    const info = mk('div', 'yt-dh-info');
    info.append(mk('h3', 'yt-dh-title', item.title));
    const channel = meta.channel || catalogRow.channel || '';
    if (channel) info.append(mk('p', 'yt-dh-channel', channel));

    const stats = mk('div', 'yt-dh-stats');
    const duration = meta.duration || meta.lengthSeconds;
    if (duration) stats.append(mk('span', '', '⏱ ' + fmtDur(duration)));
    const views = meta.viewCount || meta.view_count;
    if (views) stats.append(mk('span', '', '👁 ' + fmtNum(views)));
    const pub = meta.publishedDate || meta.upload_date;
    if (pub) stats.append(mk('span', '', '📅 ' + fmtDate(pub)));
    const state = attrs.state || catalogRow.state || '';
    if (state) { const b = mk('span', 'yt-state', state); b.dataset.state = state; stats.append(b); }
    if (stats.children.length) info.append(stats);

    const srcUrl = attrs.source_url || catalogRow.url || '';
    if (srcUrl) {
      const a = mk('a', 'yt-dh-link', 'Open on YouTube ↗');
      a.href = srcUrl; a.target = '_blank'; a.rel = 'noopener';
      info.append(a);
    }
    header.append(info);
    el.append(header);

    const desc = (item.content || meta.description || '').trim();
    if (desc) el.append(mk('p', 'yt-desc', desc.length > 400 ? desc.slice(0,400)+'…' : desc));

    const vid = attrs.video_id || '';
    if (vid) {
      const nav = mk('div', 'yt-dh-nav');
      const capCount = catalogRow.caption_tracks ?? 0;
      const cmtCount = catalogRow.comment_count ?? 0;
      const tbtn = mk('button', 'yt-nav-btn', 'Transcripts (' + capCount + ')');
      tbtn.onclick = () => navigate(vid + '/transcripts');
      const cbtn = mk('button', 'yt-nav-btn', 'Comments (' + cmtCount + ')');
      cbtn.onclick = () => navigate(vid + '/comments');
      nav.append(tbtn, cbtn);
      el.append(nav);
    }
  }

  function renderMetadata(item, el) {
    let meta = {};
    try { meta = JSON.parse(item.content || '{}'); } catch (e) { meta = item.attributes?.metadata || {}; }
    const tbl = mk('table', 'yt-meta-tbl');
    const KEYS = ['title','channel','duration','viewCount','likeCount','commentCount','publishedDate','upload_date','description'];
    for (const k of KEYS) {
      if (meta[k] == null) continue;
      const tr = document.createElement('tr');
      tr.append(mk('td', 'yt-meta-k', k), mk('td', 'yt-meta-v', String(meta[k]).slice(0,500)));
      tbl.append(tr);
    }
    el.append(tbl);
  }

  function renderTranscript(item, el) {
    const attrs = item.attributes || {};
    if (attrs.language) {
      const badge = mk('span', 'yt-track-badge', attrs.language + (attrs.automatic ? ' · auto' : ' · manual'));
      el.append(badge);
    }
    const wrap = mk('div', 'yt-transcript');
    const text = item.content || '';
    for (const para of text.split(/\n{2,}/)) {
      if (!para.trim()) continue;
      const p = mk('p', '');
      p.innerHTML = esc(para.trim()).replace(/\n/g, '<br>');
      wrap.append(p);
    }
    if (!wrap.children.length) wrap.append(mk('p', 'yt-empty', 'No transcript text.'));
    el.append(wrap);
  }

  async function renderComments(path, el) {
    el.append(mk('p', 'yt-loading', 'Loading comments…'));
    try {
      const r = await api('vis_children', { path, page_size: 100 });
      el.replaceChildren();
      const comments = r.children || [];
      if (!comments.length) { el.append(mk('p', 'yt-empty', 'No comments captured.')); return; }
      el.append(mk('p', 'yt-count', comments.length + ' comment(s)'));
      for (const c of comments) {
        const isReply = c.attributes?.parent && c.attributes.parent !== 'root';
        const card = mk('div', 'yt-ccard' + (isReply ? ' yt-reply' : ''));
        const head = mk('div', 'yt-ccard-head');
        head.append(mk('span', 'yt-ccard-author', c.title || 'Anonymous'));
        const likes = c.attributes?.likes;
        if (likes) head.append(mk('span', 'yt-ccard-likes', '♥ ' + fmtNum(likes)));
        const body = mk('p', 'yt-ccard-text', c.description || '');
        card.append(head, body);
        el.append(card);
      }
    } catch (e) { el.replaceChildren(mk('p', 'yt-error', e.message)); }
  }

  async function renderTrackList(path, el) {
    try {
      const r = await api('vis_children', { path });
      const list = mk('div', 'yt-track-list');
      for (const track of (r.children || [])) {
        const btn = mk('button', 'yt-track-btn', track.title);
        btn.onclick = () => navigate(track.path);
        list.append(btn);
      }
      if (!list.children.length) list.append(mk('p', 'yt-empty', 'No transcript tracks.'));
      el.append(list);
    } catch (e) { el.append(mk('p', 'yt-error', e.message)); }
  }

  async function openNode(path) {
    if (!path) { details.replaceChildren(mk('p', 'yt-hint', 'Select a video or node from the library tree.')); return; }
    const cur = ++selection;
    tree?.setActive(path);
    details.replaceChildren(mk('p', 'yt-loading', 'Loading…'));
    try {
      const item = await api('vis_node', { path });
      if (disposed || cur !== selection) return;
      const panel = mk('div', 'yt-panel');

      if (item.kind === 'video') {
        renderVideo(item, panel);
      } else if (item.kind === 'metadata') {
        panel.append(mk('h4', 'yt-panel-title', 'Metadata'));
        renderMetadata(item, panel);
      } else if (item.kind === 'transcript') {
        panel.append(mk('h4', 'yt-panel-title', path.split('/').pop()));
        renderTranscript(item, panel);
      } else if (item.kind === 'transcripts') {
        panel.append(mk('h4', 'yt-panel-title', 'Transcripts'));
        await renderTrackList(path, panel);
      } else if (item.kind === 'comments') {
        panel.append(mk('h4', 'yt-panel-title', 'Comments'));
        await renderComments(path, panel);
      } else if (item.kind === 'comment') {
        const card = mk('div', 'yt-ccard');
        const head = mk('div', 'yt-ccard-head');
        head.append(mk('span', 'yt-ccard-author', item.title));
        const likes = item.attributes?.likes;
        if (likes) head.append(mk('span', 'yt-ccard-likes', '♥ ' + fmtNum(likes)));
        card.append(head, mk('p', 'yt-ccard-text', item.content || ''));
        panel.append(card);
      } else {
        if (item.description) panel.append(mk('p', '', item.description));
        if (item.content) panel.append(mk('pre', 'yt-pre', item.content.slice(0, 2000)));
      }

      const uri = mk('p', 'yt-vis-uri', 'vis://youtube/' + path);
      panel.append(uri);
      details.replaceChildren(panel);
      details.scrollIntoView({ block: 'start' });
      tree?.revealPath(path, { getChildren: async p => (await api('vis_children', {path:p})).children.map(toTreeNode) }).catch(() => {});
    } catch (e) {
      if (cur === selection) { details.replaceChildren(mk('p', 'yt-error', e.message)); msg(e.message); }
    }
  }

  // ---- tree sidebar --------------------------------------------------------
  function mountTree(host) {
    treeFingerprint = null;
    const box = mk('div', 'yt-tree-box');
    host.append(box);
    tree = AppUITree.create({
      container: box, searchable: true,
      searchPlaceholder: 'Search saved videos…', storageKey: 'web-youtube.tree',
      onSelect: item => navigate(item.path),
      onExpand: (item, done) => api('vis_children', { path: item.path })
        .then(r => done((r.children || []).map(toTreeNode)))
        .catch(e => { msg(e.message); done([]); })
    });
    refreshTree();
    return () => tree?.destroy();
  }

  // ---- boot ----------------------------------------------------------------
  window.AppUIReady.then(() => AppUI.createApp({
    id: 'personal-web-youtube', title: 'YouTube Library',
    leftSidebar: { width: 300, tabs: [{ id: 'library', label: 'Library', active: true, render: mountTree }] },
    content: { render(el) {
      el.className = 'yt-page';

      // Capture form
      const captureWrap = mk('div', 'yt-capture-wrap');
      const formRow = mk('div', 'yt-form-row');

      const urlInput = mk('input', 'yt-url-input');
      urlInput.type = 'text'; urlInput.placeholder = 'YouTube URL…'; urlInput.style.flex = '1';

      const langSelect = mk('select', 'yt-select');
      for (const [v,l] of [['ko','Korean (ko)'],['en','English (en)'],['ko,en','ko + en'],['auto','Auto']]) {
        const o = document.createElement('option'); o.value = v; o.textContent = l; langSelect.append(o);
      }
      langSelect.value = 'ko';

      const cmtInput = mk('input', 'yt-num-input');
      cmtInput.type = 'number'; cmtInput.value = '100'; cmtInput.min = '0'; cmtInput.max = '1000'; cmtInput.title = 'Max comments';

      const captureBtn = mk('button', 'yt-btn yt-btn-primary', 'Capture on VM');
      const fetchBtn = mk('button', 'yt-btn', 'Fetch locally');
      const refreshBtn = mk('button', 'yt-btn', 'Refresh');

      const urlLbl = mk('label', 'yt-form-lbl'); urlLbl.append(mk('span','yt-lbl-txt','URL'), urlInput);
      const langLbl = mk('label', 'yt-form-lbl'); langLbl.append(mk('span','yt-lbl-txt','Language'), langSelect);
      const cmtLbl = mk('label', 'yt-form-lbl'); cmtLbl.append(mk('span','yt-lbl-txt','Max comments'), cmtInput);
      formRow.append(urlLbl, langLbl, cmtLbl, captureBtn, fetchBtn, refreshBtn);

      notice = mk('p', 'yt-notice'); notice.setAttribute('role', 'status');
      captureWrap.append(formRow, notice);

      captureBtn.onclick = async () => {
        const url = urlInput.value.trim();
        if (!url) { msg('Enter a YouTube URL.'); return; }
        captureBtn.disabled = true;
        try {
          const r = await api('capture', { url, language: langSelect.value, max_comments: +cmtInput.value, backend: 'auto', confirm: true });
          msg('VM capture queued: ' + (r.job_id || r.video_id || '…') + ' — poll with Refresh');
          urlInput.value = '';
          await refresh();
        } catch (e) { msg(e.message); }
        finally { captureBtn.disabled = false; }
      };
      fetchBtn.title = 'Download capture.json from VM into local library';
      fetchBtn.onclick = async () => {
        const url = urlInput.value.trim();
        if (!url) { msg('Enter a YouTube URL or video ID to fetch locally.'); return; }
        const vidMatch = url.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/);
        const vidId = vidMatch ? vidMatch[1] : (url.length === 11 ? url : '');
        if (!vidId) { msg('Enter a full YouTube URL to fetch locally.'); return; }
        fetchBtn.disabled = true;
        try {
          const r = await api('fetch', { video_id: vidId, confirm: true });
          if (r.ok) { msg('Fetched locally: ' + r.uri); urlInput.value = ''; await refresh(); tree?.expandAll(); }
          else msg('Fetch failed: ' + (r._error || r.error || 'unknown'));
        } catch (e) { msg(e.message); }
        finally { fetchBtn.disabled = false; }
      };
      refreshBtn.onclick = refresh;

      // Detail panel
      details = mk('section', 'yt-detail');
      details.append(mk('p', 'yt-hint', 'Select a video from the library tree.'));

      // VM captures table
      const vmWrap = mk('div', 'yt-vm-wrap');
      vmWrap.append(mk('h3', 'yt-section-h', 'VM captures'));
      const inventory = mk('div');
      vmWrap.append(inventory);

      el.append(captureWrap, details, vmWrap);

      table = AppUIDataTable.create({
        container: inventory, items: [], getId: row => row.video_id,
        columns: [
          { id: 'title', label: 'Video', sortable: true },
          { id: 'channel', label: 'Channel', sortable: true },
          { id: 'state', label: 'Status', sortable: true },
          { id: 'caption_tracks', label: 'Tracks', sortable: true },
          { id: 'comment_count', label: 'Comments', sortable: true },
          { id: 'local', label: 'Local', render: row => row.local ? (row.local_sha256===row.sha256 ? '✓ current' : '↑ update') : '—' },
          { id: 'warnings', label: 'Notes', render: row => (row.warnings||[]).join(' | ') },
          { id: 'actions', label: '', actions: row => [
            ...(['complete','partial'].includes(row.state) ? [{label:'Fetch locally', action:()=>fetchLocal(row)}] : []),
            ...(row.local ? [{label:'View', action:()=>navigate(row.video_id)}] : [])
          ]}
        ],
        empty: 'No captures on the VM yet. Enter a YouTube URL above to start.'
      });

      AppUIRouter.alias('personal-web-youtube', 'path', 'path');
      router = AppUIRouter.create('personal-web-youtube', () => openNode(router.get('path') || ''));
      openNode(router.get('path') || '');
      poller = AppUIPollRefresh.create(refresh, 60000, { refreshOnVisible: true }); poller.start();
      jobPoller = AppUIPollRefresh.create(tickJob, 2500, { refreshOnVisible: true }); jobPoller.start();
      refresh();
    }}
  }));

  window.addEventListener('pagehide', () => {
    disposed = true; selection++;
    router?.destroy(); poller?.stop(); jobPoller?.stop();
    tree?.destroy(); table?.destroy();
  });
})();
