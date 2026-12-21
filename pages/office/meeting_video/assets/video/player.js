// Playback: mount a video, keep the transcript in step with it, per-video subtitle offset,
// local (picked / dropped) files. Ported from v1 pages/media/video/modules/playback/*.
import {state} from './state.js';
import {baseName, op, parseV1Json, parseVtt, rawUrl, setStatus} from './util.js';
import {handleVideoKey} from './keyboard.js';

const listeners = new Set();
/** onTranscript(fn): fn() runs whenever a new transcript / video is loaded (panels re-render). */
export function onTranscript(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function changed() { for (const fn of listeners) { try { fn(); } catch (e) { console.warn(e); } } }
/** emitChanged(): panels re-render from state (after notes / chapters / slides / a second track changed). */
export const emitChanged = changed;
const loaded = new Set();
/** onSrcLoaded(fn): fn(src) runs after a workspace video's transcript was loaded (side files: notes, chapters, slide index). */
export function onSrcLoaded(fn) { loaded.add(fn); return () => loaded.delete(fn); }

// ---- subtitle offset (saved per video) --------------------------------------
function readOffsets() { return AppUI.utils.storage.getJSON('vp-subtitle-offsets', {}) || {}; }
export function loadSubtitleOffset(key) {
  state.syncKey = String(key || '');
  state.subtitleOffsetMs = parseInt(readOffsets()[state.syncKey] || '0', 10) || 0;
}
export function saveSubtitleOffset() {
  if (!state.syncKey) return;
  const all = readOffsets();
  if (state.subtitleOffsetMs) all[state.syncKey] = state.subtitleOffsetMs; else delete all[state.syncKey];
  AppUI.utils.storage.setJSON('vp-subtitle-offsets', all);
}

// ---- transcript clock ------------------------------------------------------
export function syncTranscript(presented) {
  const v = state.videoEl;
  if (!v || !state.entries.length || Date.now() < state.userSeekUntil) return;
  const t = (Number.isFinite(presented) ? presented : v.currentTime) + state.subtitleOffsetMs / 1000;
  let lo = 0, hi = state.entries.length - 1, idx = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (state.entries[mid].start <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
  if (idx === state.lastActiveIdx) return;
  markActive(idx, true);
}

/** Make entry `idx` the active cue. The highlight is DATA (state.lastActiveIdx, applied by the row renderer);
 *  a row that is currently in the virtual window is updated in place, and `follow` scrolls it into view
 *  (honouring auto-scroll + playback speed) through the list handle. */
export function markActive(idx, follow) {
  if (state.lastActiveIdx >= 0) {
    const old = document.getElementById('vp-e-' + state.lastActiveIdx);
    if (old) { old.classList.remove('active'); old.removeAttribute('aria-current'); }
  }
  state.lastActiveIdx = idx;
  if (idx < 0) return;
  const el = document.getElementById('vp-e-' + idx);
  if (el) { el.classList.add('active'); el.setAttribute('aria-current', 'true'); }
  state.transcriptView?.reveal(idx, follow);
}
export function seek(seconds, {fromUser = true} = {}) {
  if (!Number.isFinite(seconds)) return;
  if (state.embedded) {
    const frame = document.querySelector('#vp-video-area iframe.vp-embed');
    if (frame) { frame.src = embedSeekUrl(frame.src, seconds); setStatus('OneDrive player: opening ' + Math.floor(Math.max(0, seconds)) + ' seconds.'); }
    return;
  }
  if (!state.videoEl || !Number.isFinite(seconds)) return;
  if (fromUser) state.userSeekUntil = Date.now() + 1000;
  state.videoEl.currentTime = Math.max(0, seconds) + 0.01;
}

export function embedSeekUrl(url, seconds) {
  const target = new URL(url, location.href);
  let nav = {};
  const prior = target.searchParams.get('nav');
  if (prior) {
    try { nav = JSON.parse(atob(prior)); } catch (_e) { try { nav = JSON.parse(prior); } catch (_ignored) {} }
  }
  nav.playbackOptions = {...nav.playbackOptions, startTimeInSeconds: Math.max(0, seconds)};
  const bytes = new TextEncoder().encode(JSON.stringify(nav));
  target.searchParams.set('nav', btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')));
  return target.href;
}

function bindClock(video, owner) {
  const token = ++state.clockToken;
  let frame = null, anim = null;
  const current = () => token === state.clockToken && owner.current();
  const sync = () => { if (current()) syncTranscript(); };
  owner.listen(video, 'timeupdate', sync);
  owner.listen(video, 'seeked', sync);
  owner.listen(video, 'loadeddata', sync);
  owner.listen(video, 'play', start);
  owner.add(() => { if (frame !== null) video.cancelVideoFrameCallback?.(frame); if (anim !== null) cancelAnimationFrame(anim); });
  function start() {
    if (!current() || frame !== null || anim !== null) return;
    if (typeof video.requestVideoFrameCallback === 'function') frame = video.requestVideoFrameCallback(onFrame);
    else anim = requestAnimationFrame(onAnim);
  }
  function onFrame(_now, meta) {
    frame = null; if (!current()) return;
    syncTranscript(meta && Number.isFinite(meta.mediaTime) ? meta.mediaTime : undefined);
    if (!video.paused && !video.ended) frame = video.requestVideoFrameCallback(onFrame);
  }
  function onAnim() {
    anim = null; if (!current()) return;
    syncTranscript();
    if (!video.paused && !video.ended) anim = requestAnimationFrame(onAnim);
  }
}

// ---- mounting --------------------------------------------------------------
let media = null;
function beginMedia(area) {
  media?.destroy();
  const owner = AppUI.services.lifecycle.createViewScope({host: area});
  media = owner;
  owner.add(() => {
    if (media === owner) media = null;
    if (state.mediaHost === area) { state.clockToken++; state.videoEl?.pause?.(); state.videoEl = null; state.mediaHost = null; }
  });
  return owner;
}

function emptyState(area, title, lines) {
  const box = document.createElement('div'); box.className = 'vp-empty';
  const h = document.createElement('h2'); h.textContent = title; box.append(h);
  for (const line of lines) { const p = document.createElement('p'); p.textContent = line; box.append(p); }
  area.replaceChildren(box);
}

function mountVideo(area, url, owner, {vtt} = {}) {
  const video = document.createElement('video');
  video.id = 'vp-video'; video.controls = true; video.preload = 'metadata'; video.src = url;
  video.tabIndex = 0;
  video.setAttribute('aria-label', 'Video player');
  video.setAttribute('aria-keyshortcuts', 'J K L ArrowLeft ArrowRight Space C E');
  video.title = 'J/L: seek 10 seconds; arrows: seek 5 seconds; K/Space: play or pause; C: captions; E: explain slide';
  if (vtt) {                       // native captions too (off by default; the transcript panel is primary)
    const tr = document.createElement('track');
    tr.kind = 'subtitles'; tr.label = 'Transcript'; tr.src = vtt; video.append(tr);
  }
  area.replaceChildren(video);
  const explain = () => video.dispatchEvent(new CustomEvent('video:explain-slide', {bubbles: true}));
  const strip = document.createElement('div'); strip.id = 'vp-chapter-strip'; strip.className = 'vp-chapter-strip'; strip.hidden = true;
  strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', 'Chapters');
  area.append(strip); state.chapterStrip = strip;
  owner.add(() => { if (state.chapterStrip === strip) state.chapterStrip = null; });
  const layout = () => area.dispatchEvent(new CustomEvent('video:layout', {bubbles: true}));
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(layout); ro.observe(video); owner.add(() => ro.disconnect()); }
  const controls = document.createElement('div'); area.append(controls);
  const toolbar = AppUI.components.Toolbar.create({container: controls, label: 'Video actions', signal: owner.signal});
  owner.add(toolbar);
  toolbar.append({label: 'Explain this slide in detail', title: 'Pause and explain this slide (E)', action: explain});
  if (isOneDrive(state.src)) {
    toolbar.append({label: 'Play in OneDrive player', title: 'Open the OneDrive/Stream web player instead (no transcript sync)',
      action: () => showEmbed()});
  }
  owner.listen(video, 'contextmenu', event => {
    event.preventDefault();
    AppUIContextMenu.show(event, [{label: 'Explain this slide in detail (E)', action: explain}], {signal: owner.signal});
  });
  state.videoEl = video; state.mediaHost = area;
  video.playbackRate = parseFloat(AppUI.utils.storage.get('vp-speed') || '1') || 1;
  bindClock(video, owner);
  owner.listen(document, 'keydown', event => {
    if (!owner.current() || state.videoEl !== video) return;
    if (!event.target?.closest?.('#vp-video-area, #vp-entries')) return;
    handleVideoKey(event, video, {seek, status: setStatus, explain});
  });
  owner.listen(video, 'loadedmetadata', () => { if (owner.current()) changed(); });
  owner.listen(video, 'error', () => {
    if (!owner.current()) return;
    const src = state.src;
    if (url.includes('/apps/file/onedrive/v1/stream?') && !video.dataset.rawFallback) {
      video.dataset.rawFallback = 'true'; video.src = rawUrl(src); video.load(); return;
    }
    probeError(url).then(async msg => {
      if (!owner.current()) return;
      // A OneDrive file the page cannot stream still plays in the OneDrive/Stream web player.
      if (isOneDrive(src) && state.src === src) {
        const shown = await showEmbed({reason: msg});
        if (shown === true || state.src !== src) return;
        msg += ' The OneDrive player is not available either: ' + shown;
      }
      if (!owner.current()) return;
      emptyState(area, 'Cannot play this video', [msg]);
      setStatus('Cannot play: ' + msg);
    });
  });
  return video;
}

/** A file in a business OneDrive folder ("OneDrive - <org>"): the OneDrive/Stream web player can show it. */
export function isOneDrive(src) {
  return /(^|[\\/])OneDrive - [^\\/]+[\\/]/i.test(String(src || '').replace(/^vfs:\/\/(file:\/\/\/?)?/i, ''));
}

export function playbackUrl(src) {
  if (!isOneDrive(src)) return rawUrl(src);
  const path = String(src).replace(/^vfs:\/\/(file:\/\/\/?)?/i, '');
  return '/apps/file/onedrive/v1/stream?path=' + encodeURIComponent(path);
}

/** Replace the built-in player with the OneDrive/Stream web player (a cross-origin iframe: no transcript sync,
 *  seeking or frame capture). The embed url carries a short-lived token, so it is fetched right now.
 *  -> true when shown, else the reason (string). */
export async function showEmbed({reason = ''} = {}) {
  const area = document.getElementById('vp-video-area');
  const src = state.src;
  if (!area || !src) return 'no video';
  setStatus('Opening the OneDrive player...');
  const r = await op('embed', {src});
  if (state.src !== src) return 'superseded';
  if (!r || !r.ok) { const why = (r && r.error) || 'no embed url'; setStatus('OneDrive player unavailable: ' + why); return why; }
  const owner = beginMedia(area);
  state.videoEl = null; state.mediaHost = area; state.embedded = true;
  owner.add(() => { state.embedded = false; });
  const bar = document.createElement('div'); bar.className = 'vp-embed-bar';
  const note = document.createElement('span');
  note.textContent = (reason ? 'Built-in playback failed (' + reason + '). ' : '') +
    'OneDrive player: transcript and chapter clicks reload at that time. Automatic transcript sync and frame capture are off.';
  const back = document.createElement('button'); back.type = 'button'; back.className = 'appui-btn';
  back.textContent = 'Built-in player'; back.title = 'Play the file in this page again (transcript sync, seeking, frames)';
  back.addEventListener('click', () => {
    if (state.src !== src) return;
    const o2 = beginMedia(area);
    mountVideo(area, rawUrl(src), o2);
    changed();
    setStatus(state.title);
  });
  bar.append(note, back);
  const frame = document.createElement('iframe');
  frame.className = 'vp-embed'; frame.title = 'OneDrive video player: ' + (state.title || '');
  frame.allow = 'autoplay; fullscreen; picture-in-picture'; frame.allowFullscreen = true;
  frame.src = r.url;
  area.replaceChildren(bar, frame);
  changed();
  setStatus(state.title + ' | OneDrive player' + (reason ? ' (built-in playback failed)' : ''));
  return true;
}

async function probeError(url) {
  if (url.startsWith('blob:')) return 'The browser cannot decode this file (unsupported codec or a damaged file).';
  try {
    const r = await fetch(url, {headers: {Range: 'bytes=0-0'}, credentials: 'same-origin'});
    if (r.status === 409 || r.status === 404) {
      const j = await r.json().catch(() => ({}));
      return j.error || (r.status === 404 ? 'File not found.' : 'The file is not available locally (OneDrive online-only?).');
    }
    if (!r.ok) return 'The file could not be streamed (HTTP ' + r.status + ').';
  } catch (_e) { /* fall through */ }
  return 'The browser cannot decode this file (unsupported codec or a damaged file). Try re-downloading it.';
}

function setTranscript(entries, {tracks = [], track = null, metadata = {}} = {}) {
  state.entries = entries || [];
  state.tracks = tracks; state.track = track; state.metadata = metadata || {};
  state.selection = null; state.lastActiveIdx = -1;
  state.notes = []; state.chapters = []; state.slideIndex = []; state.annotations = []; state.secondary = null;
  state.speakerFilter = '';
  changed();
  syncTranscript();
}

/** Open a workspace / local video by path or vfs url (+ its transcript sidecar). */
export async function openSrc(src, {track = ''} = {}) {
  const area = document.getElementById('vp-video-area');
  if (!area || !src) return;
  const owner = beginMedia(area);
  state.src = String(src); state.title = baseName(src);
  loadSubtitleOffset(state.src);
  try {
    const u = new URL(location.href); u.searchParams.set('src', state.src); u.searchParams.delete('url');
    history.replaceState(null, '', u);
  } catch (_e) { /* embedded / sandboxed */ }
  setStatus('Loading ' + state.title + '...');
  mountVideo(area, playbackUrl(state.src), owner);
  setTranscript([]);
  const r = await op('transcript', {src: state.src, track, as: 'entries'});
  if (!owner.current()) return;
  if (!r.ok) { setStatus('Transcript unavailable: ' + (r.error || '?')); return; }
  if (r.track && r.track.format === 'vtt' && state.videoEl && !state.videoEl.querySelector('track')) {
    const folder = state.src.replace(/[\\/][^\\/]*$/, '');
    const tr = document.createElement('track');
    tr.kind = 'subtitles'; tr.label = r.track.lang || 'Transcript'; tr.src = rawUrl(folder + '/' + r.track.file);
    state.videoEl.append(tr);
  }
  setTranscript(r.entries || [], {tracks: r.tracks || [], track: r.track, metadata: r.metadata || {}});
  setStatus(state.title + (r.entries?.length ? ' | ' + r.entries.length + ' transcript entries' : ' | no transcript'));
  try { window.AppUIEmbed?.post({src: state.src, view: 'video', transcript: !!(r.entries || []).length}); } catch (_e) {}
  for (const fn of loaded) { try { fn(state.src); } catch (e) { console.warn(e); } }
}

/** Open a video (+ optional .vtt / v1 .json transcript) picked or dropped from the local disk. */
export function openLocalFiles(files) {
  const area = document.getElementById('vp-video-area');
  if (!area) return;
  let video = null, sub = null;
  for (const f of files || []) {
    if ((f.type || '').startsWith('video/') || /\.(mp4|m4v|webm|mov)$/i.test(f.name)) video = f;
    else if (/\.(vtt|json)$/i.test(f.name)) sub = f;
  }
  if (video) {
    const owner = beginMedia(area);
    const url = URL.createObjectURL(video);
    owner.add(() => URL.revokeObjectURL(url));
    state.src = ''; state.title = video.name;
    loadSubtitleOffset('local:' + video.name);
    mountVideo(area, url, owner);
    setTranscript([]);
    setStatus('Playing: ' + video.name);
  }
  if (sub) {
    sub.text().then(text => {
      try {
        if (/\.json$/i.test(sub.name)) {
          const parsed = parseV1Json(JSON.parse(text));
          setTranscript(parsed.entries, {metadata: parsed.metadata});
        } else {
          setTranscript(parseVtt(text), {track: {file: sub.name, lang: '', format: 'vtt'}});
        }
        setStatus((state.title ? state.title + ' | ' : '') + state.entries.length + ' transcript entries');
      } catch (e) { setStatus('Cannot read ' + sub.name + ': ' + e.message); }
    });
  }
}

export function pickLocalFiles() {
  const input = document.createElement('input');
  input.type = 'file'; input.multiple = true; input.accept = '.mp4,.m4v,.webm,.mov,.vtt,.json,video/*';
  input.addEventListener('change', () => openLocalFiles(input.files), {once: true});
  input.click();
}
