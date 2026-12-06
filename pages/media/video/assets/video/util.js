// Helpers: formatting, the op/raw-file seams and a client-side transcript parser (for a picked local file).
import {APP} from './state.js';

export const esc = value => AppUI.utils.text.esc(value == null ? '' : String(value));

export function formatTime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  return Math.floor(sec / 3600) + ':' + String(Math.floor((sec % 3600) / 60)).padStart(2, '0') + ':' +
    String(sec % 60).padStart(2, '0');
}

/** '1:02:03', '02:03', '1:02:03.5' -> seconds (NaN when invalid). */
export function parseTimestamp(ts) {
  const parts = String(ts || '').trim().replace(',', '.').split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n))) return NaN;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts.length === 1 ? parts[0] : NaN;
}

export function op(name, args, options) {
  return AppUI.services.api.operation(APP, name, args || {}, options);
}

/** A same-origin, Range-capable url for a workspace / local file (the workspace hub's raw route). */
export function rawUrl(src) {
  return '/apps/knowledge/workspace/v1/vfs/raw?url=' + encodeURIComponent(String(src || ''));
}

export function baseName(p) {
  return String(p || '').split(/[\\/]/).pop() || '';
}

function cleanCue(text) {
  const div = document.createElement('div');
  div.innerHTML = String(text).replace(/<[^>]+>/g, '');
  return (div.textContent || '').trim();
}

/** WebVTT -> entries (mirrors impl/transcripts.parse_vtt, for a file picked from disk). */
export function parseVtt(text) {
  const out = [];
  for (const block of String(text || '').replace(/^\ufeff/, '').split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).filter(line => line.trim());
    if (!lines.length || /^(WEBVTT|NOTE|STYLE|REGION)/.test(lines[0].trim())) continue;
    const at = lines.findIndex(line => /-->/.test(line));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->');
    const start = parseTimestamp(a), end = parseTimestamp(String(b).trim().split(/\s/)[0]);
    if (!Number.isFinite(start)) continue;
    const body = lines.slice(at + 1).join('\n');
    const voice = /<v(?:\.[^\s>]*)?\s+([^>]+)>/i.exec(body);
    const txt = lines.slice(at + 1).map(cleanCue).filter(Boolean).join(' ');   // Teams wraps one sentence over lines
    if (txt) out.push({start, end: Number.isFinite(end) ? end : start, speaker: voice ? voice[1].trim() : '', text: txt});
  }
  return out.sort((x, y) => x.start - y.start);
}

/** The v1 transcript JSON -> entries (mirrors impl/transcripts.parse_v1_json). */
export function parseV1Json(data) {
  const meta = (data && data._metadata) || {};
  const off = Number(meta.media_start_offset_seconds || 0);
  const entries = ((data && data.entries) || []).map(e => {
    const s = Math.max(0, (parseTimestamp(e.startOffset || '0:00:00') || 0) - off);
    return {start: s < 0.25 ? 0 : s, end: Math.max(0, (parseTimestamp(e.endOffset || '') || s) - off),
      speaker: e.speakerDisplayName || (e.roomId ? String(e.roomId).split('-')[0] : ''), text: String(e.text || '').trim()};
  }).filter(e => e.text);
  return {entries: entries.sort((x, y) => x.start - y.start), metadata: meta};
}

export function setStatus(text) {
  try { AppUI.setStatus(text); } catch (_e) { /* no status bar (embedded) */ }
}
