// Scan a picked local file in an isolated decoder; leave the visible player paused.
export async function detectLocalSlides(video, isCurrent = () => true) {
  const probe = document.createElement('video');
  const canvas = document.createElement('canvas');
  probe.muted = true; probe.preload = 'auto';
  const wait = (name, action) => new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer); probe.removeEventListener(name, ready); probe.removeEventListener('error', failed);
      error ? reject(error) : resolve();
    };
    const ready = () => finish();
    const failed = () => finish(new Error('Cannot decode the local video for slide detection.'));
    const timer = setTimeout(() => finish(new Error('Local slide detection timed out.')), 15000);
    probe.addEventListener(name, ready, {once: true}); probe.addEventListener('error', failed, {once: true});
    try { action(); } catch (error) { finish(error); }
  });
  try {
    await wait('loadeddata', () => { probe.src = video.currentSrc || video.src; probe.load(); });
    if (!Number.isFinite(probe.duration) || probe.duration <= 0) throw new Error('The video duration is unavailable.');
    canvas.width = 160; canvas.height = Math.max(1, Math.round(160 * probe.videoHeight / probe.videoWidth));
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (!context) throw new Error('Frame comparison is unavailable.');
    const cuts = [0]; let previous = null;
    for (let t = 0; t < probe.duration; t += 2) {
      if (!isCurrent()) throw new Error('The video changed during slide detection.');
      if (Math.abs(probe.currentTime - t) > 0.01) await wait('seeked', () => { probe.currentTime = t; });
      context.drawImage(probe, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      if (previous) {
        let difference = 0;
        for (let i = 0; i < pixels.length; i += 4) for (let c = 0; c < 3; c++) difference += Math.abs(pixels[i + c] - previous[i + c]);
        if (difference / (pixels.length / 4 * 3 * 255) > 0.12) cuts.push(t);
      }
      previous = pixels;
    }
    return cuts.map((start, id) => ({id, start, end: cuts[id + 1] ?? probe.duration}));
  } finally { probe.removeAttribute('src'); probe.load(); canvas.width = 0; canvas.height = 0; }
}
