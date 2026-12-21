// Library: the "paste a recording link" toolbar (office/meeting_video.download - into the app's store, run as a background
// job) and the left-sidebar list of the recordings the app owns (office/meeting_video.library). Ported from v1
// modules/downloads.js + layout.js.
import {state} from './state.js';
import {baseName, formatTime, op, rawUrl, setStatus} from './util.js';
import {openSrc} from './player.js';

let list = null;
let busy = false;

/** The same file? (a Windows path and a vfs/forward-slash path of it compare equal) */
export function samePath(a, b) {
  const n = p => String(p || '').replace(/^vfs:\/\/(file:\/\/)?/i, '').replace(/\\/g, '/').toLowerCase();
  return !!a && !!b && n(a) === n(b);
}

export function renderDownloadControls(container) {
  const owner = AppUI.services.lifecycle.createViewScope({host: container});
  const toolbar = AppUI.components.Toolbar.create({container, signal: owner.signal, label: 'Video download'});
  owner.add(() => toolbar.destroy());
  const input = toolbar.append({type: 'input', id: 'vp-url',
    placeholder: 'Paste a SharePoint / Stream / Teams recording link to download it with its subtitles...'});
  input.style.cssText = 'flex:1 1 auto;width:min(760px,60vw);min-width:240px';
  input.setAttribute('aria-label', 'Recording link');
  if (input.parentElement && input.parentElement !== container) input.parentElement.style.flex = '1 1 auto';
  toolbar.append({id: 'vp-download', label: 'Download', primary: true, action: () => { if (owner.current()) startDownload(input.value); }});
  owner.listen(input, 'keydown', e => {
    if (owner.current() && !e.isComposing && !e.repeat && e.key === 'Enter') { e.preventDefault(); startDownload(input.value); }
  });
  return () => owner.destroy();
}

export async function startDownload(url) {
  url = String(url || '').trim();
  if (!url) { setStatus('Paste a recording link first'); return; }
  if (busy) { setStatus('A download is already running'); return; }
  busy = true;
  const btn = document.getElementById('vp-download');
  if (btn) btn.disabled = true;
  setStatus('Downloading the recording + subtitles (a long meeting takes a few minutes)...');
  try {
    // a background job: the encrypted-stream fallback of a view-only recording runs for minutes; office/meeting_video.download
    // saves INTO the app's store (the library) - not into a workspace
    const r = await AppUI.services.api.runJob('office/meeting_video', 'download', {url, confirm: true}, {
      label: 'download video ' + url.slice(0, 60), timeout: 3600,
      onProgress: (p, job) => setStatus('Downloading... ' + (p?.detail || job?.status || '')),
    });
    if (!r || !r.ok) { setStatus('Download failed: ' + ((r && (r.error || r._error)) || 'unknown error')); return; }
    const rec = r.record || {};
    setStatus('Downloaded ' + (rec.title || rec.file || '') + ' into the video library');
    await loadVideos();
    if (rec.path) openSrc(rec.path);
  } finally {
    busy = false;
    if (btn) btn.disabled = false;
  }
}

export function renderLibrary(container) {
  const scope = AppUI.services.lifecycle.createViewScope({host: container});
  const head = document.createElement('div'); head.className = 'vp-lib-head'; head.textContent = 'Video library';
  const body = document.createElement('div');
  const empty = document.createElement('div'); empty.className = 'vp-note'; empty.textContent = 'Loading...';
  const rows = document.createElement('div');
  body.append(empty, rows);
  container.replaceChildren(head, body);
  const grid = AppUI.components.GridView.create({container: rows, signal: scope.signal, columns: 1, viewMode: 'grid',
    persistKey: false, selectable: false, gap: 0, padding: 0,
    renderItem(v, owner) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-lib-item';
      b.title = v.path + (v.uri ? '\n' + v.uri : '');
      if (v.exists === false) { b.disabled = true; b.title = 'File missing: ' + v.path; }
      if (state.src && samePath(v.path, state.src)) b.classList.add('active');
      b.dataset.src = v.path || '';
      if (v.poster) {
        const image = document.createElement('img'); image.loading = 'lazy'; image.alt = '';
        image.width = 160; image.src = rawUrl(v.folder + '/' + v.poster); b.append(image);
      }
      let warmed = false;
      const warm = () => {
        if (warmed || !v.path || !scope.current()) return;
        warmed = true;
        op('prepare_playback', {src: v.path}, {signal: owner.signal}).catch(() => {});
      };
      owner.listen(b, 'pointerenter', warm);
      owner.listen(b, 'focus', warm);
      owner.listen(b, 'pointerdown', warm);
      const t = document.createElement('div'); t.className = 'vp-lib-title'; t.textContent = v.title || baseName(v.path) || 'video';
      t.style.whiteSpace = 'normal';
      const m = document.createElement('div'); m.className = 'vp-lib-meta';
      const links = (v.links || []).map(l => l.workspace).filter(Boolean);
      m.textContent = [((v.size || 0) / 1048576).toFixed(0) + ' MB', (v.added_at || '').slice(0, 10),
        v.duration ? formatTime(v.duration) : '', v.width && v.height ? v.width + ' x ' + v.height : '',
        v.audio ? 'split audio' : '', (v.material || []).length ? (v.material.length + ' material') : '',
        links.length ? 'in ' + links.join(', ') : '', v.exists === false ? 'missing' : ''].filter(Boolean).join(' \u00b7 ');
      b.append(t, m);
      owner.listen(b, 'click', () => { if (scope.current() && owner.current() && v.path) openSrc(v.path); });
      const item = document.createElement('div'); item.append(b);
      const actions = document.createElement('div'); item.append(actions);
      const toolbar = AppUI.components.Toolbar.create({container: actions, signal: owner.signal, label: 'Recording actions'});
      owner.add(toolbar);
      if (v.audio) toolbar.append({label: 'Merge', action: () => recordAction(v, 'merge')});
      toolbar.append({label: 'Fetch transcript', action: () => AppUI.components.Dialog.prompt(
        'Teams / Stream link (leave empty to use the recording source):', '',
        url => { if (url !== null && url !== undefined) recordAction(v, 'fetch_subtitles', {url}); })});
      return item;
    }});
  scope.add(grid);
  list = {scope, grid, empty};
  scope.add(() => { if (list && list.scope === scope) list = null; });
  const bus = new AppUIEventBus(['files']);
  let refreshTimer;
  bus.on('files', '*', () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { if (scope.current()) loadVideos(); }, 150);
  });
  scope.add(() => { clearTimeout(refreshTimer); bus.close(); });
  scope.listen(document, 'visibilitychange', () => { if (!document.hidden) loadVideos(); });
  loadVideos();
  return () => scope.destroy();
}

async function recordAction(record, action, extra = {}) {
  if (!window.confirm(action === 'merge' ? 'Merge this recording and replace its separate video/audio parts?' :
    'Fetch and save transcript tracks for this recording?')) return;
  try {
    const r = await AppUI.services.api.runJob('office/meeting_video', action, {id: record.id, ...extra, confirm: true},
      {label: action + ' ' + record.title, timeout: 3600});
    if (!r?.ok) throw new Error(r?.error || r?._error || 'operation failed');
    setStatus(action === 'merge' ? 'Recording merged.' : 'Transcript: ' + ((r.files || []).join(', ') || r.note || 'No tracks found.'));
    await loadVideos();
    if (samePath(state.src, record.path)) await openSrc(r.file || record.path);
  } catch (e) { setStatus(e.message); }
}

export async function loadVideos() {
  const view = list; if (!view || !view.scope.current()) return;
  const r = await op('library', {}, {signal: view.scope.signal});
  if (!view.scope.current()) return;
  if (!r.ok) { view.grid.setItems([]); view.empty.hidden = false; view.empty.textContent = 'Cannot list the library: ' + (r.error || '?'); return; }
  view.grid.setItems(r.videos || []);
  view.empty.textContent = 'The library is empty - paste a recording link above.';
  view.empty.hidden = (r.videos || []).length > 0;
}
