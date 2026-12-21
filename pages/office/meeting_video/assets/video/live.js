// Opt-in scheduling policy, independent of DOM/player/LLM implementations.
export function createLiveSlideController({snapshot, analyze, render, onEnabled = () => {}, delay = 500,
  schedule = setTimeout, cancel = clearTimeout}) {
  let enabled = false, video = null, timer = null, waiting = '', busy = false, generation = 0, destroyed = false;
  const seen = new Map();
  const keyOf = slide => slide ? slide.start + ':' + slide.end : '';
  function clear() { if (timer !== null) cancel(timer); timer = null; waiting = ''; }
  function setEnabled(value) {
    clear(); generation++; enabled = !!value && !destroyed;
    const current = snapshot();
    if (current.video !== video) { video = current.video; seen.clear(); }
    enabled = enabled && !!video; onEnabled(enabled);
    if (enabled) tick();
  }
  function tick() {
    if (!enabled || destroyed) return;
    const current = snapshot();
    if (current.video !== video) { setEnabled(false); return; }
    const key = keyOf(current.slide);
    if (!current.playing || !key) { clear(); return; }
    if (seen.has(key)) { const text = seen.get(key); if (text) render(text, current.slide); return; }
    if (busy || waiting === key) return;
    clear(); waiting = key;
    const version = generation;
    timer = schedule(async () => {
      timer = null; waiting = '';
      const now = snapshot();
      if (!enabled || destroyed || version !== generation || now.video !== video || !now.playing || keyOf(now.slide) !== key) return;
      busy = true; seen.set(key, '');
      const analyzedVideo = video;
      try {
        const text = await analyze(now.slide);
        const after = snapshot();
        if (text && analyzedVideo === video && after.video === video) seen.set(key, text);
        if (enabled && !destroyed && generation === version && after.video === video && keyOf(after.slide) === key && text) render(text, now.slide);
      } catch (_error) { /* do not retry a failed slide on every timeupdate */ }
      finally { busy = false; if (enabled && !destroyed) tick(); }
    }, delay);
  }
  return {setEnabled, tick, destroy() { destroyed = true; setEnabled(false); seen.clear(); }};
}
