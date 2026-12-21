// Chapters: markers on a strip under the seek bar (same width as the video) + the Outline tab (chapters + notes).
import {state} from './state.js';
import {formatTime, setStatus} from './util.js';
import {seek} from './player.js';
import {chapterAt, chapterMarkers} from './rows.js';
import {addNoteAt, deleteNote, makeChapters} from './extras.js';

export function renderChapterStrip() {
  const strip = state.chapterStrip, video = state.videoEl;
  if (!strip) return;
  strip.replaceChildren();
  const duration = (video && Number.isFinite(video.duration) && video.duration) || state.entries[state.entries.length - 1]?.end || 0;
  const marks = chapterMarkers(state.chapters, duration);
  strip.hidden = !marks.length;
  if (!marks.length) return;
  const width = video?.getBoundingClientRect?.().width;
  strip.style.width = width ? Math.round(width) + 'px' : '';
  for (const m of marks) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-chapter-mark';
    b.style.left = m.pct + '%'; b.title = formatTime(m.start) + '  ' + m.title;
    b.setAttribute('aria-label', 'Chapter at ' + formatTime(m.start) + ': ' + m.title);
    b.addEventListener('click', () => seek(m.start));
    strip.append(b);
  }
}

const panels = new WeakMap();
export function renderOutlinePanel(container) {
  panels.get(container)?.destroy();
  const owner = AppUI.services.lifecycle.createViewScope({host: container});
  panels.set(container, owner);
  owner.add(() => { if (panels.get(container) === owner) panels.delete(container); });
  const box = document.createElement('div'); box.className = 'vp-outline';
  const bar = document.createElement('div'); bar.className = 'vp-controls';
  const toolbar = AppUI.components.Toolbar.create({container: bar, label: 'Outline actions', signal: owner.signal});
  owner.add(toolbar);
  toolbar.append({label: state.chapters.length ? 'Regenerate chapters' : 'Generate chapters',
    title: 'LLM over the transcript (+ slide titles when the slides are indexed); stored in the folder metadata',
    action: () => makeChapters({refresh: state.chapters.length > 0})});
  toolbar.append({label: 'Add note', title: 'Bookmark the current moment', action: () => addNoteAt()});
  box.append(bar);
  const t = state.videoEl?.currentTime || 0;
  const active = chapterAt(state.chapters, t);
  const head = (text) => { const h = document.createElement('div'); h.className = 'vp-lib-head'; h.textContent = text; box.append(h); };
  head('Chapters');
  if (!state.chapters.length) {
    const none = document.createElement('div'); none.className = 'vp-note';
    none.textContent = state.entries.length ? 'No chapters yet. Generate them from the transcript.' : 'No transcript.';
    box.append(none);
  }
  state.chapters.forEach((c, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-lib-item' + (i === active ? ' active' : '');
    const title = document.createElement('div'); title.className = 'vp-lib-title'; title.textContent = c.title;
    const meta = document.createElement('div'); meta.className = 'vp-lib-meta'; meta.textContent = formatTime(c.start) + ' - ' + formatTime(c.end || c.start);
    b.append(title, meta); b.addEventListener('click', () => { seek(c.start); setStatus('Chapter: ' + c.title); });
    box.append(b);
  });
  const notes = state.notes.filter(n => !n.deleted);
  head('Notes (' + notes.length + ')');
  for (const n of notes) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-lib-item';
    const title = document.createElement('div'); title.className = 'vp-lib-title'; title.textContent = n.text; title.style.whiteSpace = 'normal';
    const meta = document.createElement('div'); meta.className = 'vp-lib-meta'; meta.textContent = formatTime(n.t) + (n.by === 'ai' ? ' - AI' : '');
    b.append(title, meta);
    b.addEventListener('click', () => seek(n.t));
    b.addEventListener('contextmenu', e => {
      e.preventDefault();
      AppUI.components.ContextMenu?.show(e, [{label: 'Delete note', action: () => deleteNote(n.id)}], {signal: owner.signal});
    });
    box.append(b);
  }
  container.replaceChildren(box);
  return () => owner.destroy();
}
