// The transcript panel: entries in step with the video, click to seek, shift+click a RANGE (sent to the AI),
// search, speaker filter, speed, auto-scroll, subtitle offset, context menu, copy / SRT export, annotations, notes,
// a second (translated) track. The cue list is VIRTUALISED (AppUIVirtualScroll): only a window of rows is in the DOM;
// the active cue, the search matches, the speaker filter and the selection live in state + the row model (rows.js).
// Ported from v1 pages/media/video/modules/transcript/*.
import {state} from './state.js';
import {formatTime, setStatus} from './util.js';
import {markActive, saveSubtitleOffset, seek, syncTranscript} from './player.js';
import {alignSecondary, buildModel, centerScrollTop, ROW_H, speakersOf} from './rows.js';
import {addNoteAt, deleteNote, loadSecondary, translateDialog} from './extras.js';

const line = e => '[' + formatTime(e.start) + '] ' + (e.speaker ? e.speaker + ': ' : '') + e.text;

// ---- selection (the range the AI is asked about) ----------------------------
export function setSelection(start, end) {
  if (start == null) state.selection = null;
  else {
    const a = Math.min(start, end), b = Math.max(start, end);
    const picked = state.entries.slice(a, b + 1);
    state.selection = {start: a, end: b, timeStart: picked[0]?.start || 0,
      timeEnd: picked[picked.length - 1]?.end || picked[picked.length - 1]?.start || 0,
      text: picked.map(line).join('\n')};
  }
  state.transcriptView?.repaint();      // the range is DATA; the virtual list repaints the rows in its window
}
// ---- export ------------------------------------------------------------------
export function copyTranscript() {
  if (!state.entries.length) { setStatus('No transcript loaded'); return; }
  let text = '', last = null;
  for (const e of state.entries) {
    if (e.speaker && e.speaker !== last) { text += '\n' + e.speaker + ':\n'; last = e.speaker; }
    text += (e.speaker ? '' : '[' + formatTime(e.start) + '] ') + e.text + '\n';
  }
  AppUI.utils.core.copyText(text.trim());
  setStatus('Transcript copied to the clipboard');
}

export function exportSRT() {
  if (!state.entries.length) { setStatus('No transcript loaded'); return; }
  const pad = (n, d = 2) => String(Math.floor(n)).padStart(d, '0');
  const t = s => pad(s / 3600) + ':' + pad((s % 3600) / 60) + ':' + pad(s % 60) + ',' + pad((s % 1) * 1000, 3);
  const srt = state.entries.map((e, i) => {
    const end = e.end > e.start ? e.end : (state.entries[i + 1] ? state.entries[i + 1].start : e.start + 5);
    return (i + 1) + '\n' + t(e.start) + ' --> ' + t(end) + '\n' + (e.speaker ? e.speaker + ': ' : '') + e.text + '\n';
  }).join('\n');
  const name = (state.title || 'transcript').replace(/\.[^.]+$/, '') + '.srt';
  AppUI.utils.core.downloadText(srt, name, 'application/x-subrip');
  setStatus('Exported ' + name);
}

// ---- annotations (AI notes pinned under a cue; DATA, rendered by the row that is in the window) -------------
let annotationId = 0;
export function addAnnotation(afterIdx, label, text, timeStart, timeEnd) {
  if (!(afterIdx >= 0 && afterIdx < state.entries.length)) return;
  state.annotations = state.annotations.filter(a => !(a.idx === afterIdx && a.label.startsWith(label)));
  state.annotations.push({id: 'a' + (++annotationId), idx: afterIdx, text,
    label: label + (timeStart != null && timeEnd != null ? ' (' + formatTime(timeStart) + ' - ' + formatTime(timeEnd) + ')' : '')});
  state.transcriptView?.refresh();
}
export function clearAnnotations() {
  state.annotations = [];
  state.transcriptView?.refresh();
  setStatus('Annotations cleared');
}

// ---- the panel -----------------------------------------------------------------
const views = new WeakMap();
export function renderTranscriptPanel(container) {
  if (!container) return;
  let view = views.get(container);
  if (!view || view.lifetime.destroyed) {
    const lifetime = AppUI.services.lifecycle.createViewScope({host: container});
    view = {lifetime, renders: AppUI.services.lifecycle.createKeyedScopes({parent: lifetime})};
    lifetime.add(view.renders); views.set(container, view);
  }
  const owner = view.renders.begin('content');
  const prevTop = container.querySelector('#vp-entries')?.scrollTop;
  const panel = document.createElement('div'); panel.className = 'vp-panel';
  const controls = document.createElement('div'); controls.className = 'vp-controls';
  panel.append(controls);
  let list = null;
  if (!state.entries.length) {
    state.transcriptView = null;
    const note = document.createElement('div'); note.className = 'vp-note';
    note.textContent = state.videoEl ? 'This video has no transcript (no .vtt / .json next to it).'
      : 'No video open. Pick one from Downloads, open a file, or paste a recording link above.';
    panel.append(note);
    container.replaceChildren(panel);
    mountControls(controls, null, owner, null);
    return () => view.lifetime.destroy();
  }
  list = document.createElement('div'); list.id = 'vp-entries'; list.className = 'vp-entries'; list.tabIndex = 0;
  list.setAttribute('aria-label', 'Transcript. J/L or arrow keys seek; K or Space plays and pauses; C toggles captions.');
  const rows = document.createElement('div'); rows.className = 'vp-rows';
  list.append(rows); panel.append(list);
  container.replaceChildren(panel);
  const handle = createList(list, rows, owner);
  if (prevTop != null) list.scrollTop = prevTop;
  mountControls(controls, list, owner, handle);
  bindEntries(list, owner, handle);
  if (state.lastActiveIdx >= 0) handle.reveal(state.lastActiveIdx, false);
  return () => view.lifetime.destroy();
}

// The virtual list: `model` (rows.js) is rebuilt from state; AppUIVirtualScroll renders the window of it.
function createList(list, rows, owner) {
  let model = buildModel(state.entries), second = [];
  const rebuild = () => {
    model = buildModel(state.entries, {speaker: state.speakerFilter, query: state.query, notes: state.notes,
      annotations: state.annotations, slides: state.slideIndex});
    second = alignSecondary(state.entries, state.secondary?.entries);
  };
  const selected = idx => !!state.selection && idx >= state.selection.start && idx <= state.selection.end;
  function renderRow(idx) {
    const e = state.entries[idx];
    const el = document.createElement('div');
    el.className = 'vp-entry'; el.id = 'vp-e-' + idx; el.dataset.idx = String(idx); el.dataset.speaker = e.speaker || '';
    el.style.height = model.heightOf(idx) + 'px';
    if (idx === state.lastActiveIdx) { el.classList.add('active'); el.setAttribute('aria-current', 'true'); }
    if (state.query && model.matchSet.has(idx)) el.classList.add('vp-match');
    if (selected(idx)) el.classList.add('vp-range');
    const head = document.createElement('div'); head.className = 'vp-time';
    head.textContent = formatTime(e.start) + (e.speaker ? '  ·  ' + e.speaker : '');
    const text = document.createElement('div'); text.className = 'vp-text'; text.textContent = e.text; text.title = e.text;
    el.append(head, text);
    if (second[idx]) {
      const tr = document.createElement('div'); tr.className = 'vp-text vp-second'; tr.textContent = second[idx]; tr.title = second[idx];
      el.classList.add('vp-has-second'); el.append(tr);
    }
    for (const x of model.extras(idx)) {
      const extra = document.createElement('div'); extra.className = 'vp-extra vp-extra-' + x.kind; extra.dataset.kind = x.kind;
      if (x.t != null) extra.dataset.t = String(x.t);
      const label = document.createElement('b'); label.textContent = x.label + ': ';
      const body = document.createElement('span'); body.textContent = x.text; extra.title = x.text;
      extra.append(label, body);
      if (x.kind === 'note' || x.kind === 'annotation') {
        const del = document.createElement('button'); del.type = 'button'; del.className = 'vp-x-del'; del.textContent = '✕';
        del.title = x.kind === 'note' ? 'Delete note' : 'Remove annotation'; del.setAttribute('aria-label', del.title);
        del.dataset.kind = x.kind; del.dataset.id = x.id; extra.append(del);
      }
      el.append(extra);
    }
    return el;
  }
  const vs = AppUIVirtualScroll.create({container: list, content: rows, layout: 'list', rowHeight: ROW_H, buffer: 10,
    threshold: 150, getRowHeight: idx => model.heightOf(idx), renderRow});
  owner.add(() => vs.destroy());
  const setItems = () => { const top = list.scrollTop; vs.setItems(model.visible); list.scrollTop = top; };
  rebuild(); vs.setItems(model.visible);
  const handle = {
    get model() { return model; },
    refresh() { if (!owner.current()) return; rebuild(); setItems(); },       // data changed (filter, notes, ...)
    repaint() { if (owner.current()) vs.refresh(); },                          // only the window's classes changed
    scrollTo(idx, {smooth = false} = {}) {
      const pos = model.position(idx); if (pos < 0) return;
      list.classList.toggle('vp-smooth', smooth);
      list.scrollTop = centerScrollTop(model, pos, list.clientHeight);
    },
    // idx became the active cue: classes follow the data; scroll only while following the video
    reveal(idx, follow) {
      if (!owner.current()) return;
      if (follow && state.autoScroll) {
        const rate = state.videoEl?.playbackRate || 1;
        handle.scrollTo(rate >= 2 ? Math.min(idx + Math.floor(rate), state.entries.length - 1) : idx, {smooth: rate >= 2});
      }
    },
  };
  state.transcriptView = handle;
  owner.add(() => { if (state.transcriptView === handle) state.transcriptView = null; });
  return handle;
}

function mountControls(host, list, owner, handle) {
  const toolbar = AppUI.components.Toolbar.create({container: host, label: 'Transcript controls', signal: owner.signal});
  owner.add(toolbar);
  const guard = fn => (...args) => { if (owner.current()) return fn(...args); };
  if (!list) {
    toolbar.append({id: 'vp-translate', label: 'Translate...', title: 'Needs a transcript', action: () => setStatus('No transcript to translate')});
    return;
  }
  // search: matches are computed on the DATA (cue text, notes, slide OCR text); Enter / Shift+Enter walk them and seek
  let pos = -1;
  const search = toolbar.append({type: 'input', id: 'vp-search', placeholder: 'Search transcript, notes, slides...',
    ariaLabel: 'Search transcript', onInput: guard(value => {
      state.query = String(value || '').trim();
      handle.refresh();
      const matches = handle.model.matches;
      pos = matches.length ? 0 : -1;
      if (matches.length) handle.scrollTo(matches[0]);
      setStatus(state.query ? matches.length + ' match(es) for "' + state.query + '"' : '');
    })});
  search.value = state.query;
  search.style.cssText = 'flex:1;min-width:80px';
  owner.listen(search, 'keydown', e => {
    if (!owner.current() || e.isComposing) return;
    const matches = handle.model.matches;
    if (e.key === 'Enter' && matches.length) {
      e.preventDefault();
      pos = (pos + (e.shiftKey ? -1 : 1) + matches.length) % matches.length;
      const i = matches[pos]; markActive(i, false);
      handle.scrollTo(i);
      seek(state.entries[i].start);
    } else if (e.key === 'Escape') {
      search.value = ''; search.dispatchEvent(new Event('input')); search.blur();
    }
  });
  toolbar.append({type: 'checkbox', id: 'vp-autoscroll', label: 'Auto', checked: state.autoScroll,
    title: 'Follow the video', onChange: guard(v => { state.autoScroll = !!v; })});
  toolbar.append({type: 'select', id: 'vp-speed', ariaLabel: 'Playback speed', value: AppUI.utils.storage.get('vp-speed') || '1',
    options: ['0.5', '0.75', '1', '1.25', '1.5', '2', '3'].map(v => ({value: v, label: v + 'x'})),
    onChange: guard(v => { AppUI.utils.storage.set('vp-speed', v); if (state.videoEl) state.videoEl.playbackRate = parseFloat(v); })});
  toolbar.append({type: 'text', label: 'Sync'});
  const offset = toolbar.append({type: 'input', inputType: 'number', id: 'vp-offset', ariaLabel: 'Subtitle offset in milliseconds',
    value: state.subtitleOffsetMs, onChange: guard(v => {
      state.subtitleOffsetMs = Math.max(-5000, Math.min(5000, parseInt(v, 10) || 0));
      offset.value = state.subtitleOffsetMs; saveSubtitleOffset();
      state.lastActiveIdx = -1; syncTranscript();
      setStatus('Subtitle sync: ' + (state.subtitleOffsetMs > 0 ? '+' : '') + state.subtitleOffsetMs + ' ms');
    })});
  Object.assign(offset, {min: '-5000', max: '5000', step: '100', title: 'Positive values show the transcript earlier; saved for this video'});
  offset.style.width = '64px';
  toolbar.append({type: 'text', label: 'ms'});
  const speakers = speakersOf(state.entries);
  if (speakers.length > 1) toolbar.append({type: 'select', id: 'vp-speaker', ariaLabel: 'Filter by speaker', value: state.speakerFilter,
    options: [{value: '', label: 'All speakers'}, ...speakers.map(s => ({value: s, label: s}))],
    onChange: guard(s => { state.speakerFilter = s || ''; handle.refresh(); })});
  if (state.tracks.length > 1) toolbar.append({type: 'select', id: 'vp-track', ariaLabel: 'Transcript track',
    value: state.track?.file || '', options: state.tracks.map(t => ({value: t.file, label: t.lang || t.file})),
    onChange: guard(file => import('./player.js').then(m => m.openSrc(state.src, {track: file})))});
  if (state.tracks.length > 1) toolbar.append({type: 'select', id: 'vp-second', ariaLabel: 'Second subtitle track (shown under each cue and on the video)',
    value: state.secondary?.file || '', options: [{value: '', label: '2nd track: none'},
      ...state.tracks.filter(t => t.file !== state.track?.file).map(t => ({value: t.file, label: '2nd: ' + (t.lang || t.file)}))],
    onChange: guard(file => loadSecondary(file))});
  toolbar.append({id: 'vp-note', label: 'Note', title: 'Bookmark the current moment with a note', action: guard(() => addNoteAt())});
  toolbar.append({id: 'vp-translate', label: 'Translate...', title: 'Translate the subtitles into another language (LLM, 50 cues per call)', action: guard(() => translateDialog())});
  toolbar.append({id: 'vp-export', label: 'SRT', title: 'Export the transcript as SRT', action: guard(exportSRT)});
  toolbar.append({id: 'vp-copy', label: 'Copy', title: 'Copy the transcript', action: guard(copyTranscript)});
}

function bindEntries(list, owner, handle) {
  owner.listen(list, 'mousedown', e => {
    const extra = e.target.closest('.vp-extra');
    if (extra) {                                   // a note / annotation under a cue
      e.preventDefault();
      const del = e.target.closest('.vp-x-del');
      if (del) {
        if (del.dataset.kind === 'note') deleteNote(del.dataset.id);
        else { state.annotations = state.annotations.filter(a => a.id !== del.dataset.id); handle.refresh(); }
      } else if (extra.dataset.t != null) seek(parseFloat(extra.dataset.t));
      return;
    }
    const el = e.target.closest('.vp-entry'); if (!el || e.button !== 0) return;
    e.preventDefault();
    const idx = +el.dataset.idx;
    if (e.shiftKey && state.lastActiveIdx >= 0) {      // a RANGE -> the AI's focus
      setSelection(state.lastActiveIdx, idx);
      setStatus('Selected ' + formatTime(state.selection.timeStart) + ' - ' + formatTime(state.selection.timeEnd) + ' (ask the AI about it, or AI > Summarize selection)');
      return;
    }
    setSelection(null);
    markActive(idx, false);
    seek(state.entries[idx].start);
  });
  owner.listen(list, 'contextmenu', e => {
    const el = e.target.closest('.vp-entry'); if (!el) return;
    e.preventDefault();
    const idx = +el.dataset.idx, entry = state.entries[idx];
    AppUI.components.ContextMenu?.show(e, [
      {label: 'Add to AI selection', action() {
        const s = state.selection; setSelection(s ? Math.min(s.start, idx) : idx, s ? Math.max(s.end, idx) : idx); }},
      {label: 'Select only this for AI', action() { setSelection(idx, idx); }},
      {label: 'Clear selection', action() { setSelection(null); }},
      {separator: true},
      {label: 'Add note here...', action() { addNoteAt(entry.start); }},
      {separator: true},
      {label: 'Copy text', action() { AppUI.utils.core.copyText(entry.text); }},
      {label: 'Copy with timestamp', action() { AppUI.utils.core.copyText(line(entry)); }},
    ], {signal: owner.signal});
  });
  // arrow keys step through the (filtered) entries when focus is not in a form control
  owner.listen(document, 'keydown', e => {
    if (!owner.current() || e.defaultPrevented || e.isComposing || !state.entries.length || !list.isConnected) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (e.target.closest && e.target.closest('.ai-chat, [data-chat-panel]')) return;
    e.preventDefault();
    const model = handle.model;
    let pos = model.position(state.lastActiveIdx);
    if (pos < 0) pos = 0;
    pos = e.key === 'ArrowDown' ? Math.min(model.visible.length - 1, pos + 1) : Math.max(0, pos - 1);
    const i = model.visible[pos];
    markActive(i, false);
    handle.scrollTo(i);
    seek(state.entries[i].start);
  });
}