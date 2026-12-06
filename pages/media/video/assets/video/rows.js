// Pure row model of the transcript list (no DOM): which cues are visible (speaker filter), their search matches,
// the extra lines under a cue (notes, AI annotations, matching slide text), row heights and offsets, and the
// chapter / slide helpers. The virtual list renders only a window of this DATA, so highlight / search / filter
// never depend on which rows are in the DOM.
export const ROW_H = 62;       // a cue: time/speaker line + two clamped text lines (fixed so the scroll geometry is exact)
export const EXTRA_H = 26;     // one extra line (note, annotation, slide hit, translation is part of the cue row)

/** Index of the last cue starting at or before t (-1 before the first). */
export function cueAt(entries, t) {
  let lo = 0, hi = entries.length - 1, idx = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (entries[mid].start <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
  return idx;
}

/** The cue a note / slide at time t hangs under. */
export function anchorOf(entries, t) { return Math.max(0, cueAt(entries, t)); }

/** First cue starting at or after t (the last cue when none). */
export function firstCueFrom(entries, t) {
  let lo = 0, hi = entries.length - 1, idx = entries.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (entries[mid].start >= t) { idx = mid; hi = mid - 1; } else lo = mid + 1; }
  return Math.max(0, idx);
}

export function speakersOf(entries) { return [...new Set(entries.map(e => e.speaker).filter(Boolean))]; }

/** Second-track text per cue: same-length tracks align by index, otherwise by nearest start within 1.5 s. */
export function alignSecondary(entries, second) {
  const out = new Array(entries.length).fill('');
  if (!second || !second.length) return out;
  if (second.length === entries.length) { second.forEach((e, i) => { out[i] = e.text; }); return out; }
  entries.forEach((e, i) => {
    const j = cueAt(second, e.start + 0.05);
    const near = [second[j], second[j + 1]].filter(Boolean).sort((a, b) => Math.abs(a.start - e.start) - Math.abs(b.start - e.start))[0];
    const hit = near && Math.abs(near.start - e.start) <= 1.5 ? near : null;
    out[i] = hit ? hit.text : '';
  });
  return out;
}

/**
 * buildModel(entries, opts) -> {visible, extras(idx), matches, matchSet, offsets, heightOf(idx), totalHeight, position(idx)}
 * opts: {speaker, query, notes:[{id,t,text,by}], annotations:[{idx,label,text}], slides:[{id,start,title,text}]}
 */
export function buildModel(entries, {speaker = '', query = '', notes = [], annotations = [], slides = []} = {}) {
  const q = String(query || '').toLowerCase().trim();
  const extrasBy = new Map();
  const push = (idx, item) => { if (!extrasBy.has(idx)) extrasBy.set(idx, []); extrasBy.get(idx).push(item); };
  for (const n of notes) {
    if (n.deleted || !entries.length) continue;
    push(anchorOf(entries, n.t), {kind: 'note', id: n.id, t: n.t, label: n.by === 'ai' ? 'AI note' : 'Note', text: n.text});
  }
  for (const a of annotations) if (a.idx >= 0 && a.idx < entries.length) push(a.idx, {kind: 'annotation', id: a.id, label: a.label, text: a.text});
  const matchSet = new Set();
  entries.forEach((e, i) => { if (q && String(e.text || '').toLowerCase().includes(q)) matchSet.add(i); });
  for (const [idx, list] of extrasBy) if (q && list.some(x => String(x.text).toLowerCase().includes(q))) matchSet.add(idx);
  if (q && entries.length) {
    for (const s of slides) {
      if (String(s.text || '').toLowerCase().includes(q) || String(s.title || '').toLowerCase().includes(q)) {
        const idx = firstCueFrom(entries, s.start);
        matchSet.add(idx);
        push(idx, {kind: 'slide', id: 'slide-' + s.id, label: 'Slide ' + (s.id + 1), text: s.title || String(s.text).split('\n')[0]});
      }
    }
  }
  const visible = [];
  entries.forEach((e, i) => { if (!speaker || e.speaker === speaker) visible.push(i); });
  const extras = idx => extrasBy.get(idx) || [];
  const heightOf = idx => ROW_H + EXTRA_H * extras(idx).length;
  const offsets = new Array(visible.length + 1); offsets[0] = 0;
  visible.forEach((idx, p) => { offsets[p + 1] = offsets[p] + heightOf(idx); });
  const position = idx => {            // visible is ascending -> binary search
    let lo = 0, hi = visible.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (visible[mid] === idx) return mid; if (visible[mid] < idx) lo = mid + 1; else hi = mid - 1; }
    return -1;
  };
  const matches = [...matchSet].filter(i => position(i) >= 0).sort((a, b) => a - b);
  return {visible, extras, matches, matchSet, offsets, heightOf, totalHeight: offsets[visible.length], position};
}

/** scrollTop that centres row `pos` in a viewport of `viewH` px (clamped). */
export function centerScrollTop(model, pos, viewH) {
  if (pos < 0 || pos >= model.visible.length) return 0;
  const h = model.offsets[pos + 1] - model.offsets[pos];
  return Math.max(0, Math.min(model.totalHeight - viewH, model.offsets[pos] - (viewH - h) / 2));
}

/** Seek-bar markers: [{start, title, pct}] for chapters of a video `duration` seconds long. */
export function chapterMarkers(chapters, duration) {
  if (!(duration > 0)) return [];
  return (chapters || []).filter(c => c.start >= 0 && c.start <= duration)
    .map(c => ({start: c.start, title: c.title, pct: Math.min(100, (c.start / duration) * 100)}));
}

export function chapterAt(chapters, t) {
  let hit = -1;
  (chapters || []).forEach((c, i) => { if (c.start <= t) hit = i; });
  return hit;
}

/** Filter indexed slides by their OCR text / title. */
export function filterSlides(slides, query) {
  const q = String(query || '').toLowerCase().trim();
  return !q ? slides : slides.filter(s => (String(s.title || '') + '\n' + String(s.text || '')).toLowerCase().includes(q));
}
