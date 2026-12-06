// Capture the actual decoded video frame; never rasterize the surrounding page.
export function captureVideoFrame(video, {createCanvas = () => document.createElement('canvas')} = {}) {
  if (!video || video.readyState < 2 || !(video.videoWidth > 0 && video.videoHeight > 0)) {
    throw new Error('Wait for the video frame to load before capturing it.');
  }
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = createCanvas();
  canvas.width = width; canvas.height = height;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Frame capture is unavailable in this browser.');
    context.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (!dataUrl.startsWith('data:image/jpeg;base64,')) throw new Error('The browser could not encode the video frame.');
    return {dataUrl, width, height, t: Number(video.currentTime) || 0};
  } catch (error) {
    if (error.name === 'SecurityError') {
      throw new Error('This video does not allow frame capture. Open its workspace copy to capture a frame.');
    }
    throw error;
  } finally {
    canvas.width = 0; canvas.height = 0;
  }
}

// Picked files have no server path: seek an isolated decoder for hover previews.
export async function captureVideoFrameAt(video, seconds) {
  const probe = document.createElement('video'); probe.muted = true; probe.preload = 'auto';
  const wait = (event, action) => new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); probe.removeEventListener(event, ready); probe.removeEventListener('error', failed); };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('Frame preview unavailable.')); };
    const timer = setTimeout(failed, 15000);
    probe.addEventListener(event, ready, {once: true}); probe.addEventListener('error', failed, {once: true});
    try { action(); } catch (error) { cleanup(); reject(error); }
  });
  try {
    await wait('loadeddata', () => { probe.src = video.currentSrc || video.src; probe.load(); });
    if (!Number.isFinite(seconds) || seconds < 0 || seconds >= probe.duration) throw new Error('Timestamp is outside this video.');
    if (Math.abs(probe.currentTime - seconds) > 0.01) await wait('seeked', () => { probe.currentTime = seconds; });
    return captureVideoFrame(probe);
  } finally { probe.removeAttribute('src'); probe.load(); }
}
