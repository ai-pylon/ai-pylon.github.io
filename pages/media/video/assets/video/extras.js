// Side files of the open video, and the actions on them: notes / bookmarks (#53), chapters (#49), the OCR slide
// index (#47), a translated second subtitle track (#54), the meeting-notes export (#52). All data lives in
// `state`; panels re-render through emitChanged(). Slow ops (LLM / OCR) run as work_runner jobs (jobs.js).
import {state} from './state.js';
import {formatTime, op, rawUrl, setStatus} from './util.js';
import {emitChanged} from './player.js';
import {runOpJob} from './jobs.js';

const folderOf = src => String(src || '').replace(/[\\/][^\\/]*$/, '');
const stale = src => state.src !== src;

export async function loadSidecars() {
  const src = state.src;
  if (!src) return;
  const safe = p => p.catch(error => ({ok: false, error: String(error?.message || error)}));    // an older host without these ops
  const [notes, chapters, slides] = await Promise.all([safe(op('notes', {src})), safe(op('chapters', {src})), safe(op('slide_index', {src}))]);
  if (stale(src)) return;
  state.notes = notes.ok ? notes.notes || [] : [];
  state.chapters = chapters.ok ? chapters.chapters || [] : [];
  state.slideIndex = slides.ok && slides.exists ? slides.slides || [] : [];
  emitChanged();
}

// ---- notes ---------------------------------------------------------------------
export async function refreshNotes() {
  const src = state.src, r = await op('notes', {src});
  if (stale(src) || !r.ok) return;
  state.notes = r.notes || [];
  state.transcriptView?.refresh();
  emitChanged();
}

export function addNoteAt(t) {
  if (!state.src) { setStatus('Notes are saved next to a workspace video - open it from the workspace or Downloads.'); return; }
  const at = Math.max(0, Number.isFinite(Number(t)) ? Number(t) : (state.videoEl?.currentTime || 0));
  const src = state.src;
  AppUI.components.Dialog.prompt('Note at ' + formatTime(at), '', async text => {
    text = String(text || '').trim();
    if (!text || stale(src)) return;
    const r = await op('add_note', {src, t: at, text, confirm: true});
    if (!r.ok) { setStatus('Cannot save the note: ' + (r.error || '?')); return; }
    await refreshNotes();
    setStatus('Note saved at ' + formatTime(at));
  });
}

export async function deleteNote(id) {
  const src = state.src, r = await op('delete_note', {src, id, confirm: true});
  if (!r.ok) { setStatus('Cannot delete the note: ' + (r.error || '?')); return; }
  await refreshNotes();
}

// ---- second (translated) subtitle track ---------------------------------------------
function dropSecondaryTrack() { state.videoEl?.querySelectorAll('track[data-second]').forEach(t => t.remove()); }

export async function loadSecondary(file) {
  const src = state.src;
  dropSecondaryTrack();
  if (!file) { state.secondary = null; state.transcriptView?.refresh(); emitChanged(); return; }
  const r = await op('transcript', {src, track: file, as: 'entries'});
  if (stale(src)) return;
  if (!r.ok) { setStatus('Cannot load the track: ' + (r.error || '?')); return; }
  const lang = (r.track && r.track.lang) || file;
  state.secondary = {file, lang, entries: r.entries || []};
  if (state.videoEl && r.track?.format === 'vtt') {
    const tr = document.createElement('track');
    tr.kind = 'subtitles'; tr.label = lang; tr.srclang = String(lang).slice(0, 8); tr.src = rawUrl(folderOf(src) + '/' + file);
    tr.dataset.second = '1'; state.videoEl.append(tr);
  }
  state.transcriptView?.refresh();
  emitChanged();
  setStatus('Second track: ' + lang + ' (also selectable in the video captions menu)');
}

export function translateDialog() {
  if (!state.src) { setStatus('Translation needs a workspace video (its subtitles are saved next to it).'); return; }
  if (!state.entries.length) { setStatus('No transcript to translate'); return; }
  const src = state.src;
  AppUI.components.Dialog.prompt('Translate the subtitles into (language tag, e.g. ko, en, ja, zh-CN)', 'ko', async lang => {
    lang = String(lang || '').trim();
    if (!lang || stale(src)) return;
    setStatus('Translating into ' + lang + ' in a background job (50 cues per LLM call)...');
    try {
      const r = await runOpJob('translate', {src, lang, track: state.track?.file || '', confirm: true}, {isCurrent: () => !stale(src)});
      const t = await op('transcript', {src, as: 'entries', track: state.track?.file || ''});
      if (stale(src)) return;
      if (t.ok) { state.tracks = t.tracks || state.tracks; }
      await loadSecondary(r.file);
      setStatus('Translated ' + (r.cues || '') + ' cues into ' + lang + (r.untranslated ? ' (' + r.untranslated + ' left in the original)' : ''));
    } catch (error) { setStatus('Translation failed: ' + error.message); }
  });
}

// ---- chapters --------------------------------------------------------------------
export async function makeChapters({refresh = false} = {}) {
  const src = state.src;
  if (!src) { setStatus('Chapters are stored next to a workspace video.'); return; }
  if (!state.entries.length) { setStatus('No transcript to build chapters from'); return; }
  setStatus('Building chapters (LLM over the transcript' + (state.slideIndex.length ? ' + slide titles' : '') + ')...');
  try {
    const r = await runOpJob('make_chapters', {src, refresh, confirm: true}, {isCurrent: () => !stale(src)});
    if (stale(src)) return;
    state.chapters = r.chapters || [];
    emitChanged();
    setStatus(state.chapters.length + ' chapters' + (r.cached ? ' (stored)' : ' (saved in the folder metadata)'));
  } catch (error) { setStatus('Chapters failed: ' + error.message); }
}

// ---- slide OCR index ----------------------------------------------------------------
export async function indexSlides({force = false} = {}) {
  const src = state.src;
  if (!src) { setStatus('Slide OCR needs a workspace video (the index is saved next to it).'); return null; }
  setStatus('Detecting + OCR-ing slides in a background job...');
  try {
    const r = await runOpJob('index_slides', {src, force, confirm: true}, {timeout: 3600, isCurrent: () => !stale(src)});
    if (stale(src)) return null;
    state.slideIndex = r.slides || [];
    state.transcriptView?.refresh();
    emitChanged();
    setStatus(state.slideIndex.length + ' slides indexed' + (r.cached ? ' (stored)' : '') + (r.ocr_failed ? '; OCR failed for ' + r.ocr_failed : ''));
    return r;
  } catch (error) { setStatus('Slide index failed: ' + error.message); return null; }
}

// ---- meeting notes -------------------------------------------------------------------
export async function exportMeetingNotes({docx = false} = {}) {
  const src = state.src;
  if (!src) { setStatus('Meeting notes are written next to a workspace video.'); return; }
  setStatus('Writing the meeting notes (summary + action items + slides)...');
  try {
    const r = await runOpJob('export_notes', {src, docx, confirm: true}, {timeout: 3600, isCurrent: () => !stale(src)});
    setStatus('Saved ' + r.file + (r.docx ? ' + ' + r.docx : '') + (r.docx_error ? ' (docx: ' + r.docx_error + ')' : '') +
      (r.warnings?.length ? ' - ' + r.warnings.join('; ') : ''));
  } catch (error) { setStatus('Meeting notes failed: ' + error.message); }
}
