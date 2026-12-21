// Files: the left-sidebar workspace TREE (AppUIFileExplorer over file/vfs.list). Shows folders and video files of
// the active workspace (expanded) and the other registered workspaces; a click opens the video in the player, and
// an opened video is revealed (expanded to + highlighted) in the tree.
import {state} from './state.js';
import {openSrc} from './player.js';
import {loadVideos} from './library.js';

const VIDEO = /\.(mp4|m4v|webm|mov)$/i;
const HIDDEN = /^\.|\.pylon\.json$/i;         // .pylon-ws, .kiro, .index.pylon.json, .metadata.pylon.json
let view = null;                                // {scope, explorer, roots}
let rootsPromise = null;

const norm = p => String(p || '').replace(/^vfs:\/\/(file:\/\/\/?)?/i, '').replace(/\\/g, '/').replace(/\/+$/, '');
const leaf = p => norm(p).split('/').pop() || p;

function vfsBackend(signal) {
  let recordings;
  const linkedPaths = new Map();
  return {
    __id: 'media-video:vfs',
    caps: {rename: false, mkdir: false, upload: false, multiUser: false},
    async list(path) {
      const entries = [];
      let offset = 0;
      while (true) {
        const r = await AppUI.services.api.operation('file/vfs', 'list', {url: path, limit: 250, offset,
          extensions: ['.mp4', '.m4v', '.webm', '.mov'], include_dirs: true}, {signal});
        if (!r || !r.ok) throw new Error((r && (r.error || r._error)) || 'cannot list ' + path);
        entries.push(...(r.entries || []));
        if (!r.truncated || !(r.entries || []).length) break;
        offset += r.entries.length;
      }
      const listed = entries.map(e => ({
        name: e.name, type: e.kind === 'dir' ? 'dir' : 'file', path: norm(path) + '/' + e.name,
        size: e.size, mtime: e.mtime,
      }));
      if (!recordings) recordings = AppUI.services.api.operation('office/meeting_video', 'library', {}, {signal}).catch(() => null);
      const library = await recordings;
      for (const rec of library?.videos || []) {
        const linked = (rec.links || []).some(link => {
          const folder = norm(link.workspace_path) + (link.folder ? '/' + link.folder : '');
          return folder.toLowerCase() === norm(path).toLowerCase();
        });
        if (!linked) continue;
        const alias = norm(path) + '/@video-' + rec.id + '.mp4';
        linkedPaths.set(alias.toLowerCase(), rec.path);
        listed.push({name: rec.title + '.mp4', type: 'file', path: alias, size: rec.size});
      }
      return {entries: listed};
    },
    resolvePath(path) { return linkedPaths.get(norm(path).toLowerCase()) || path; },
    read() { return Promise.resolve({content: '', encoding: 'text'}); },
  };
}

async function workspaceRoots(signal) {
  if (!rootsPromise) rootsPromise = fetchWorkspaceRoots().catch(error => { rootsPromise = null; throw error; });
  return rootsPromise;
}

async function fetchWorkspaceRoots() {
  // the REGISTERED workspaces (named), not just the recent list
  const r = await AppUI.services.api.operation('knowledge/workspace', 'workspace.rag.index.workspaces', {});
  if (!r || !r.ok) return [];
  const seen = new Set(), out = [];
  const add = (p, current, name) => {
    const n = norm(p); if (!n || seen.has(n.toLowerCase())) return;
    seen.add(n.toLowerCase()); out.push({path: n, current, name: name || leaf(n)});
  };
  for (const w of r.workspaces || []) if (w.current) add(w.path, true, w.name);
  if (!out.length && r.current) add(r.current, true);
  for (const w of r.workspaces || []) add(w.path, false, w.name);
  // a workspace that CONTAINS another one (a registered C:\Users) would duplicate it, and the tree resolves a path
  // to the first root holding it - leave such catch-all roots out (the active workspace always stays)
  const low = out.map(w => w.path.toLowerCase());
  return out.filter((w, i) => w.current || !low.some((o, j) => j !== i && o.startsWith(low[i] + '/')));
}

export function renderFiles(container) {
  const scope = AppUI.services.lifecycle.createViewScope({host: container});
  const host = document.createElement('div'); host.className = 'vp-tree';
  const note = document.createElement('div'); note.className = 'vp-note'; note.textContent = 'Loading the workspace tree...';
  const actions = document.createElement('div');
  container.replaceChildren(actions, note, host);
  const toolbar = AppUI.components.Toolbar.create({container: actions, signal: scope.signal, label: 'Video files'});
  scope.add(toolbar);
  toolbar.append({label: 'Move into library', action: async () => {
    const src = state.src;
    if (!src || !VIDEO.test(src)) { AppUI.setStatus?.('Open a video in the Files tree first.'); return; }
    if (!window.confirm('Move this video and its sidecars into the video library, leaving a link in its workspace?')) return;
    try {
      const result = await AppUI.services.api.runJob('office/meeting_video', 'adopt', {src, confirm: true}, {label: 'Move video into library'});
      if (!result?.ok) throw new Error(result?.error || result?._error || 'Cannot move video');
      if (!scope.current()) return;
      await loadVideos();
      if (result.record?.path) await openSrc(result.record.path);
    } catch (e) { AppUI.setStatus?.(e.message); }
  }});
  (async () => {
    await AppUIAssets.load('tree', 'contextMenu', 'fileExplorer');
    const list = await workspaceRoots(scope.signal);
    if (!scope.current()) return;
    if (!list.length) { note.textContent = 'No workspace registered.'; return; }
    note.hidden = true;
    const backend = vfsBackend(scope.signal);
    const roots = list.map(w => ({name: w.name + (w.current ? ' (active)' : ''), path: w.path, icon: w.current ? '\ud83d\udcc2' : '\ud83d\udcc1',
      writable: false, expanded: w.current, backend}));
    const explorer = AppUIFileExplorer.create({
      container: host, roots, watchPaths: [], headerTitle: false, toolbarActions: ['refresh'], draggable: false,
      storageKey: 'media-video-tree', routeKey: null, routeId: 'media_video_tree',
      tree: {order: 'folders-first'},
      entryFilter: e => HIDDEN.test(e.name || '') || (e.type !== 'dir' && !VIDEO.test(e.name || '')),
      onSelect: file => { if (scope.current() && VIDEO.test(file.path || '')) openSrc(backend.resolvePath(file.path)); },
      onNotice: (msg, type) => { if (type === 'warn' || type === 'error') AppUI.setStatus?.(msg); },
    });
    view = {scope, explorer, roots};
    scope.add(() => { explorer.destroy(); if (view && view.scope === scope) view = null; });
    if (state.src) revealInTree(state.src);
  })().catch(e => { if (scope.current()) { note.hidden = false; note.textContent = 'Tree unavailable: ' + e.message; } });
  return () => scope.destroy();
}

/** Expand the tree to an opened video and highlight it (when it lies under one of the tree's roots). */
export function revealInTree(src) {
  if (!view || !view.scope.current()) return;
  const p = norm(src), low = p.toLowerCase();
  // the DEEPEST root holding it (C:\Users can be a registered workspace too - never unfold that one for RRP)
  const root = view.roots.filter(r => low.startsWith(r.path.toLowerCase() + '/'))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!root) return;
  const path = root.path + p.slice(root.path.length);     // the root's spelling (the tree matches case-sensitively)
  try { view.explorer.expandTo(path); view.explorer.setActive(path); } catch (_e) { /* not listed yet */ }
}
