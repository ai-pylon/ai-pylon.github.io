// Bounded, playback-aware transcript grounding shared by the AI host hooks.
export function buildVideoContext(state, formatTime) {
  const entries = state.entries || [];
  if (!state.videoEl && !entries.length) return 'No video is open.';
  const cap = (text, n) => String(text || '').slice(0, n);
  const line = e => '[' + formatTime(e.start) + '] ' + (e.speaker ? e.speaker + ': ' : '') + cap(e.text, 1800);
  const lines = (cues, budget) => {
    let text = '';
    for (const cue of cues) {
      const next = line(cue) + '\n';
      if (text.length + next.length > budget) break;
      text += next;
    }
    return text;
  };
  const out = ['Video: ' + cap(state.title || '(untitled)', 500) +
    (state.src ? ' (src for office/meeting_video tools: ' + cap(state.src, 2000) + ')' : ' (a local file - no src)')];
  const playing = Number(state.videoEl?.currentTime);
  const hasTime = Number.isFinite(playing);
  const t = Math.max(0, (hasTime ? playing : 0) + (Number(state.subtitleOffsetMs) || 0) / 1000);
  if (hasTime) out.push('Playback position: ' + formatTime(playing) + ' of ' + formatTime(state.videoEl.duration || 0) +
    ' (transcript time: ' + formatTime(t) + ').');
  if (!entries.length) return out.concat('This video has no transcript.').join('\n\n');
  out.push('Transcript: ' + entries.length + ' entries.');
  const current = entries.filter(e => e.start <= t && (e.end ?? e.start) >= t);
  const active = new Set(current);
  out.push('CURRENT CUE at ' + formatTime(t) + ':\n' + (lines(current, 6000) || 'No cue is active at this timestamp.'));
  if (state.selection) out.push('USER-SELECTED RANGE ' + formatTime(state.selection.timeStart) + ' - ' +
    formatTime(state.selection.timeEnd) + ' (focus on it):\n' + cap(state.selection.text, 8000));
  const slide = state.slidesSource === state.src && state.slidesVideo === state.videoEl && (state.slides || []).find(s => s.start <= playing && playing < s.end);
  const start = slide ? Math.max(0, slide.start + (Number(state.subtitleOffsetMs) || 0) / 1000) : Math.max(0, t - 60);
  const end = slide ? slide.end + (Number(state.subtitleOffsetMs) || 0) / 1000 : t + 30;
  const nearby = entries.filter(e => e.start <= end && (e.end ?? e.start) >= start && !active.has(e));
  out.push((slide ? 'CURRENT SLIDE ' : 'NEAR PLAYBACK ') + formatTime(start) + ' - ' + formatTime(end) + ':\n' +
    (lines(nearby, 18000) || 'No other transcript cues in this window.'));
  const outline = [];
  for (let i = 0; i < Math.min(12, entries.length); i++) {
    const index = Math.floor(i * (entries.length - 1) / Math.max(1, Math.min(12, entries.length) - 1));
    const cue = entries[index];
    outline.push({...cue, text: cap(cue.text, 240)});
  }
  out.push('TRANSCRIPT OUTLINE (sampled excerpts, not a full summary):\n' + lines(outline, 4000));
  out.push('For details outside this window use office/meeting_video.transcript {src, start, end}. Timestamp references seek the video.');
  return out.join('\n\n').slice(0, 40000);
}
