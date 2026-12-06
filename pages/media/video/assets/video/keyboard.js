// Pure keyboard policy: native controls, editors and modified keys keep theirs.
export function handleVideoKey(event, video, {seek, status, explain}) {
  if (!video || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const target = event.target;
  if (target?.isContentEditable || target?.closest?.('input, textarea, select, button, a, [role="textbox"], [role="slider"], [contenteditable="true"]')) return false;
  const key = String(event.key || '').toLowerCase();
  if (!['j', 'k', 'l', ' ', 'arrowleft', 'arrowright', 'c', 'e'].includes(key)) return false;
  if (key === 'e' && !explain) return false;
  event.preventDefault();
  if (event.repeat && ['k', ' ', 'c', 'e'].includes(key)) return true;
  if (key === 'e') explain();
  else if (key === 'j' || key === 'l' || key === 'arrowleft' || key === 'arrowright') {
    const delta = key === 'j' ? -10 : key === 'l' ? 10 : key === 'arrowleft' ? -5 : 5;
    const end = Number.isFinite(video.duration) ? video.duration : Infinity;
    seek(Math.max(0, Math.min(end, video.currentTime + delta)));
  } else if (key === 'c') {
    const tracks = Array.from(video.textTracks || []).filter(track => ['captions', 'subtitles'].includes(track.kind));
    if (!tracks.length) status('No caption track available');
    else {
      const enabled = tracks.some(track => track.mode === 'showing');
      tracks.forEach((track, i) => { track.mode = !enabled && i === 0 ? 'showing' : 'disabled'; });
      status(enabled ? 'Captions off' : 'Captions on');
    }
  } else if (video.paused || video.ended) {
    Promise.resolve(video.play()).catch(() => status('Playback could not start'));
  } else video.pause();
  return true;
}
