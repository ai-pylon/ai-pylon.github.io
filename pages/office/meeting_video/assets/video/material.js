// Material: the documents beside a recording (slides / PDFs / notes in the video's folder - a seminar folder of
// "video + material"). Listed in the right-sidebar "Material" tab, ranked by the words they share with the video's
// title; a click opens one in the workspace. The list also goes into the assistant's context (context.js).
import {state} from './state.js';
import {baseName, setStatus} from './util.js';

const DOC = /\.(pptx?|docx?|xlsx?|pdf|md|txt|htm|html)$/i;
const ICON = {ppt: '\ud83d\udcca', pptx: '\ud83d\udcca', doc: '\ud83d\udcdd', docx: '\ud83d\udcdd', xls: '\ud83d\udcc8',
  xlsx: '\ud83d\udcc8', pdf: '\ud83d\udcd5', md: '\ud83d\uddd2\ufe0f', txt: '\ud83d\uddd2\ufe0f', htm: '\ud83c\udf10', html: '\ud83c\udf10'};
const MAX = 40;
let loading = null;                               // the src whose material is being listed

const words = s => new Set(String(s || '').toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[^a-z0-9]+/)
  .filter(w => w.length > 2 && !/^\d+$/.test(w)));

function folderOf(src) { return String(src || '').replace(/[\\/][^\\/]*$/, ''); }

/** List the documents in the open video's folder into state.material (twins of the video itself are skipped:
 *  its .summary.md / .slides.md exports are derived, not material). */
export async function loadMaterial(src) {
  state.material = []; state.materialSrc = src || ''; state.materialRecord = '';
  if (!src) { renderMaterial(); return; }
  loading = src;
  const folder = folderOf(src);
  const [r, lib] = await Promise.all([
    AppUI.services.api.operation('file/vfs', 'list', {url: folder, limit: 5000}),
    AppUI.services.api.operation('office/meeting_video', 'record_of', {src}).catch(() => null)]);
  if (loading !== src || state.src !== src) return;
  // a LIBRARY recording carries its session documents as references (they stay where they were)
  const norm = p => String(p || '').replace(/\\/g, '/').toLowerCase();
  const rec = lib?.record;
  state.materialRecord = rec ? rec.id : '';
  const refs = ((rec && rec.material) || []).map(m => ({name: m.name, path: m.path, size: null, ref: true,
    ext: (m.name.match(/\.([^.]+)$/) || ['', ''])[1].toLowerCase(), shared: 99}));
  if ((!r || !r.ok) && !refs.length) { state.materialError = (r && (r.error || r._error)) || 'cannot list the folder'; renderMaterial(); return; }
  state.materialError = '';
  const stem = baseName(src).replace(/\.[^.]+$/, '').toLowerCase();
  const title = words(baseName(src));
  const seen = new Set(refs.map(m => norm(m.path)));
  const docs = ((r && r.ok && r.entries) || []).filter(e => e.kind !== 'dir' && DOC.test(e.name) && !e.name.startsWith('.') &&
    !e.name.toLowerCase().startsWith(stem + '.'))
    .map(e => {
      const shared = [...words(e.name)].filter(w => title.has(w)).length;
      return {name: e.name, path: folder + (folder.includes('/') && !folder.includes('\\') ? '/' : '\\') + e.name,
        size: e.size, mtime: e.mtime, ext: (e.name.match(/\.([^.]+)$/) || ['', ''])[1].toLowerCase(), shared};
    })
    .filter(m => !seen.has(norm(m.path)))
    .concat(refs)
    .sort((a, b) => b.shared - a.shared || a.name.localeCompare(b.name));
  state.materialTotal = docs.length;
  state.material = docs.slice(0, MAX);
  renderMaterial();
}

export function renderMaterial(container) {
  const host = container || state.panels.material;
  if (!host || !host.isConnected) return;
  host.replaceChildren();
  const head = document.createElement('div'); head.className = 'vp-lib-head'; head.textContent = 'Material beside this video';
  host.append(head);
  const note = text => { const n = document.createElement('div'); n.className = 'vp-note'; n.textContent = text; host.append(n); };
  if (!state.src) { note('Open a workspace video to see the documents in its folder.'); return; }
  if (state.materialSrc !== state.src) { note('Loading...'); return; }
  if (state.materialError) { note('Cannot list the folder: ' + state.materialError); return; }
  if (state.materialRecord) {                          // a LIBRARY recording: its material is editable
    const add = document.createElement('button'); add.type = 'button'; add.className = 'appui-btn';
    add.textContent = 'Add document\u2026'; add.title = 'Add a slide deck / PDF of this session (a path to the document)';
    add.style.margin = '4px 8px';
    add.addEventListener('click', () => AppUI.components.Dialog.prompt('Document path (pptx / docx / xlsx / pdf / md):', '',
      value => { if (value) editMaterial({add: [value]}); }));
    host.append(add);
  }
  if (!state.material.length) { note('No documents (slides, PDFs, notes) in this video\'s folder.'); return; }
  for (const m of state.material) {
    const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:stretch';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-lib-item'; b.title = m.path;
    b.style.flex = '1 1 auto';
    const t = document.createElement('div'); t.className = 'vp-lib-title'; t.textContent = (ICON[m.ext] || '\ud83d\udcc4') + ' ' + m.name;
    t.style.whiteSpace = 'normal';
    const meta = document.createElement('div'); meta.className = 'vp-lib-meta';
    meta.textContent = [m.ext.toUpperCase(), m.size ? (m.size / 1048576).toFixed(1) + ' MB' : '', m.ref ? 'recorded' : 'in folder']
      .filter(Boolean).join(' \u00b7 ');
    b.append(t, meta);
    b.addEventListener('click', () => openMaterial(m));
    row.append(b);
    if (m.ref && state.materialRecord) {
      const x = document.createElement('button'); x.type = 'button'; x.className = 'vp-lib-item'; x.textContent = '\u2715';
      x.title = 'Not material of this session - remove it from the recording'; x.setAttribute('aria-label', 'Remove ' + m.name);
      x.style.cssText = 'flex:0 0 32px;text-align:center';
      x.addEventListener('click', () => editMaterial({remove: [m.path]}));
      row.append(x);
    }
    host.append(row);
  }
  if (state.materialTotal > state.material.length) note((state.materialTotal - state.material.length) + ' more documents in this folder.');
}

async function editMaterial(change) {
  const src = state.src, id = state.materialRecord;
  if (!id) return;
  const r = await AppUI.services.api.operation('office/meeting_video', 'set_material', Object.assign({id, confirm: true}, change));
  if (!r || !r.ok) { setStatus('Material not changed: ' + ((r && (r.error || r._error)) || 'unknown error')); return; }
  setStatus('Material updated (' + (r.material || []).length + ' documents)');
  if (state.src === src) loadMaterial(src);
}

function openMaterial(m) {
  const nav = window.AppUIWorkspaceNav;
  if (nav?.open) { nav.open({path: m.path, newTab: true}); setStatus('Opened ' + m.name + ' in the workspace'); return; }
  window.open('/apps/knowledge/workspace/?vfs=' + encodeURIComponent(m.path), '_blank', 'noopener');
}

/** The material lines for the assistant's page context. */
export function materialContext() {
  if (!state.src || state.materialSrc !== state.src || !state.material.length) return '';
  return 'MATERIAL beside this video (documents in its folder - slides / PDFs of the same session; read one with ' +
    'documents/sysdoc_converter.convert {url: <path>, format: "md"} when the question is about its content):\n' +
    state.material.slice(0, 20).map(m => '- ' + m.name + ' (' + m.path + ')').join('\n');
}
