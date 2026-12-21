// The Info tab: the open video + its transcript (ported from v1 modules/metadata.js).
import {state} from './state.js';
import {formatTime} from './util.js';

export function renderInfoPanel(container) {
  if (!container) return;
  const box = document.createElement('div'); box.className = 'vp-info';
  const row = (label, value, href) => {
    if (value == null || value === '') return;
    const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = label + ': ';
    d.append(b);
    if (href) { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = value; d.append(a); }
    else d.append(document.createTextNode(String(value)));
    box.append(d);
  };
  const v = state.videoEl;
  if (!v) row('Video', 'none open');
  else {
    row('File', state.title);
    row('Path', state.src || '(local file)');
    row('Duration', formatTime(v.duration || 0));
    row('Resolution', (v.videoWidth || '?') + ' x ' + (v.videoHeight || '?'));
    row('Playback rate', v.playbackRate + 'x');
  }
  const m = state.metadata || {};
  if (m.url) row('Source', String(m.url).slice(0, 120), m.url);
  if (m.title) row('Title', m.title);
  if (m.downloaded_at) row('Downloaded', m.downloaded_at);
  if (state.entries.length) {
    row('Transcript', state.entries.length + ' entries' + (state.track ? ' (' + state.track.file + ')' : ''));
    const speakers = [...new Set(state.entries.map(e => e.speaker).filter(Boolean))];
    if (speakers.length) row('Speakers', speakers.join(', '));
    if (state.tracks.length > 1) row('Tracks', state.tracks.map(t => t.lang || t.file).join(', '));
  }
  container.replaceChildren(box);
}
