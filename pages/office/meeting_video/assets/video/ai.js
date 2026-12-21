// The AI tab + AI menu: the manifest chat profile office/meeting_video.assistant mounted in the tab, grounded in the
// open video (playback time, selected range, transcript); `video.seek` actions and [h:mm:ss] seek links;
// action items / range summary through office/meeting_video.analyze. Ported from v1 modules/ai/*.
import {APP, state} from './state.js';
import {formatTime, op, parseTimestamp, setStatus} from './util.js';
import {seek} from './player.js';
import {addAnnotation} from './transcript.js';
import {buildVideoContext} from './context.js';
import {materialContext} from './material.js';
import {captureVideoFrame, captureVideoFrameAt} from './frame.js';
import {currentSlide, ensureSlides} from './slides.js';
import {createFrameAnalysisCache} from './frame-cache.js';
import {createLiveSlideController} from './live.js';

const line = e => '[' + formatTime(e.start) + '] ' + (e.speaker ? e.speaker + ': ' : '') + e.text;

export function chatContext() {
  const seen = state.seenFrame && state.seenFrame.src === state.src && state.seenFrame.video === state.videoEl
    ? 'FRAME OBSERVED at ' + formatTime(state.seenFrame.t) + ':\n' + state.seenFrame.description.slice(0, 8000) + '\n\n' : '';
  const material = materialContext();
  return (seen + (material ? material + '\n\n' : '') + buildVideoContext(state, formatTime)).slice(0, 40000);
}

const frameConsent = new Set();
let frameBusy = false;
const analyzeFrame = createFrameAnalysisCache({lookup: args => op('frame_memory', args), save: args => op('remember_frame', args),
  describe: args => AppUI.services.api.operation('ai/llm_server', 'describe_image', args)});
export async function seeVideoFrame(options = {}) {
  if (frameBusy) return;
  frameBusy = true;
  try {
    const src = state.src;
    const video = state.videoEl;
    if (options.video && options.video !== video) return;
    const frame = options.frame || captureVideoFrame(video);
    window._AppUIChatPanelView?._appendShotThumb(state.frameHost, frame.dataUrl);
    const key = src || video.currentSrc || state.title;
    const confidential = state.metadata?.confidential === true || /confidential/i.test(state.metadata?.sensitivity || state.metadata?.classification || '');
    if (confidential && !frameConsent.has(key)) {
      if (!window.confirm('Send the displayed video frame and nearby subtitles from this confidential recording to the AI backend?')) return;
      frameConsent.add(key);
    }
    const t = frame.t + (Number(state.subtitleOffsetMs) || 0) / 1000;
    const slide = currentSlide(frame.t);
    const offset = (Number(state.subtitleOffsetMs) || 0) / 1000;
    const start = slide ? slide.start + offset : Math.max(0, t - 60);
    const end = slide ? slide.end + offset : t + 30;
    const cues = state.entries.filter(e => e.start < end && (e.end ?? e.start) >= start);
    const question = (options.question || 'Describe this video frame at ' + formatTime(frame.t) + '. Explain the visible content using the nearby spoken subtitles. Distinguish visible facts from inference.') + '\n' + cues.map(line).join('\n').slice(0, 6000);
    setStatus('Looking at the video frame...');
    const result = await analyzeFrame({src, dataUrl: frame.dataUrl, question, t: frame.t});
    if (state.src === src && state.videoEl === video) state.seenFrame = {src, video, t: frame.t, description: result.description};
    setStatus('Frame at ' + formatTime(frame.t) + ' is available to the assistant' + (result.cached ? ' (cached)' : ''));
    return result.description;
  } catch (error) { setStatus('Frame capture failed: ' + error.message); }
  finally { frameBusy = false; }
}

/**
 * Live explain, one slide: a workspace video asks the server (office/meeting_video.explain_slide) which answers from the
 * explanation cached in the folder metadata or makes ONE LLM call and saves it; a local (picked) file, or a server
 * failure, falls back to the on-page frame analysis.
 */
export async function explainSlideCached(slide) {
  const src = state.src;
  if (src && slide) {
    const r = await op('explain_slide', {src, start: slide.start, end: slide.end, confirm: true});
    if (r.ok && r.description) return r.description;
  }
  return seeVideoFrame({question: 'In two concise sentences explain the current slide and how the nearby spoken subtitles relate to it. Distinguish visible facts from inference.'});
}
let explaining = false;
export async function explainCurrentSlide() {
  if (explaining) return;
  explaining = true;
  try {
    const video = state.videoEl, src = state.src;
    if (!video) throw new Error('Open a video first.');
    video.pause();
    const frame = captureVideoFrame(video);
    setStatus('Finding the current slide span...'); await ensureSlides();
    if (state.videoEl !== video || state.src !== src || Math.abs(video.currentTime - frame.t) > 0.25) return;
    state.app?.sidebars?.activate('right', 'ai');      // the app can still be starting up (state.app null)
    await state.chatReady;
    if (state.videoEl !== video || state.src !== src) return;
    const description = await seeVideoFrame({video, frame, question: 'Explain this slide in detail: its visible text and diagrams, what the speaker says about it, and the meaning of its technical terms. Distinguish observations from inference.'});
    if (!description || state.videoEl !== video || state.src !== src) return;
    const slide = currentSlide(frame.t);
    const span = slide ? formatTime(slide.start) + ' - ' + formatTime(slide.end) : formatTime(frame.t);
    const chat = state.chat?.getChat();
    if (!chat?.send) throw new Error('The assistant is not ready.');
    await chat.send('Explain this slide in detail at [' + formatTime(frame.t) + '] (slide span ' + span + '). Use the observed frame and the transcript for this slide. Explain the slide content, what the speaker said about it, and unfamiliar terms.');
  } catch (error) { setStatus('Slide explanation failed: ' + error.message); }
  finally { explaining = false; }
}

export function onChatAction(type, payload) {
  if (type === 'video.see') return seeVideoFrame();
  if (type !== 'video.seek' || !payload) return;
  const t = typeof payload.t === 'number' ? payload.t : parseTimestamp(payload.t || payload.time || '');
  if (Number.isFinite(t)) { seek(t); setStatus('Jumped to ' + formatTime(t)); }
}

// [h:mm:ss] / [mm:ss] in a host -> buttons that seek; a [a - b] range in a reply -> an AI annotation in the transcript
const TS = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;
const RANGE = /\[(\d{1,2}:\d{2}(?::\d{2})?)\s*[-\u2013]\s*(\d{1,2}:\d{2}(?::\d{2})?)\]/;
export function linkifyTimestamps(host, owner, {annotate = false} = {}) {
  const previews = new Map();
  let previewVideo = state.videoEl;
  owner.add(AppUIHoverPreview.create({host, selector: '.vp-ts-link', signal: owner.signal, load: async button => {
    const src = state.src, video = state.videoEl, t = parseTimestamp(button.dataset.ts);
    if (previewVideo !== video) { previews.clear(); previewVideo = video; }
    if (!src && !video) throw new Error('No video is open.');
    const key = (src || video.currentSrc || video.src) + '\n' + t;
    if (!previews.has(key)) {
      if (previews.size >= 12) previews.delete(previews.keys().next().value);
      const request = src ? op('frame', {src, t}) : captureVideoFrameAt(video, t).then(frame => ({ok: true, data_url: frame.dataUrl}));
      const pending = request.then(result => {
        if (!result.ok) throw new Error(result.error || 'Frame unavailable');
        return {src: result.data_url, alt: 'Video frame at ' + formatTime(t)};
      });
      previews.set(key, pending);
      pending.catch(() => { if (previews.get(key) === pending) previews.delete(key); });
    }
    const result = await previews.get(key);
    if (state.src !== src || state.videoEl !== video) throw new Error('Video changed');
    return result;
  }}));
  owner.add(() => previews.clear());
  function walk(node) {
    if (node.nodeType === 3) {
      const text = node.textContent || '';
      const matches = [...text.matchAll(TS)];
      if (!matches.length) return;
      const span = document.createElement('span'); let at = 0;
      for (const m of matches) {
        span.append(text.slice(at, m.index));
        const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-ts-link';
        b.dataset.ts = m[1]; b.textContent = m[0]; b.setAttribute('aria-label', 'Seek to ' + m[1]);
        span.append(b); at = m.index + m[0].length;
      }
      span.append(text.slice(at));
      node.replaceWith(span);
    } else if (node.nodeType === 1 && !node.classList.contains('vp-ts-link') && !/^(TEXTAREA|INPUT|SCRIPT|STYLE|CODE|PRE)$/.test(node.tagName)) {
      [...node.childNodes].forEach(walk);
    }
  }
  owner.listen(host, 'click', e => {
    const b = e.target.closest?.('.vp-ts-link'); if (!b || !host.contains(b)) return;
    e.preventDefault(); seek(parseTimestamp(b.dataset.ts));
  });
  [...host.childNodes].forEach(walk);
  const obs = new MutationObserver(muts => {
    if (!owner.current()) return;
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (annotate && state.entries.length) {
        const r = RANGE.exec(n.textContent || '');
        if (r) {
          const a = parseTimestamp(r[1]), b = parseTimestamp(r[2]);
          let idx = -1;
          for (let i = state.entries.length - 1; i >= 0; i--) if (state.entries[i].start <= b) { idx = i; break; }
          const txt = (n.textContent || '').trim();
          if (idx >= 0) addAnnotation(idx, 'AI', txt.slice(0, 220) + (txt.length > 220 ? '...' : ''), a, b);
        }
      }
      walk(n);
    }
  });
  obs.observe(host, {childList: true, subtree: true});
  owner.add(() => obs.disconnect());
}

const panels = new WeakMap();
export function renderAIPanel(container) {
  if (!container || panels.get(container)) return;
  const owner = AppUI.services.lifecycle.createViewScope({host: container});
  panels.set(container, owner);
  owner.add(() => panels.delete(container));
  const host = document.createElement('div'); host.className = 'vp-ai-host'; host.textContent = 'Loading the assistant...';
  const controls = document.createElement('div');
  const explanation = document.createElement('div'); explanation.className = 'vp-note'; explanation.setAttribute('role', 'status');
  explanation.textContent = 'Live explanations are off.';
  state.frameHost = host;
  owner.add(() => { if (state.frameHost === host) state.frameHost = null; });
  container.replaceChildren(controls, explanation, host);
  let liveToggle, enableVersion = 0;
  const live = createLiveSlideController({
    snapshot: () => ({video: state.videoEl, playing: !!state.videoEl && !state.videoEl.paused && !frameBusy, slide: currentSlide()}),
    analyze: slide => explainSlideCached(slide),
    render: (text, slide) => { if (owner.current()) explanation.textContent = 'Slide ' + formatTime(slide.start) + ': ' + text; },
    onEnabled: enabled => { if (liveToggle) liveToggle.checked = enabled; if (!enabled) explanation.textContent = 'Live explanations are off.'; }
  });
  owner.add(live);
  owner.listen(document, 'timeupdate', () => live.tick(), true);
  owner.listen(document, 'play', () => live.tick(), true);
  const toolbar = AppUI.components.Toolbar.create({container: controls, label: 'Live explanation controls', signal: owner.signal});
  owner.add(toolbar);
  liveToggle = toolbar.append({type: 'checkbox', label: 'Live slide explanations', checked: false, onChange: async checked => {
    const version = ++enableVersion, video = state.videoEl;
    if (!checked) { live.setEnabled(false); return; }
    explanation.textContent = 'Preparing slide spans...';
    try {
      await ensureSlides();
      if (!owner.current() || version !== enableVersion || state.videoEl !== video) return;
      explanation.textContent = 'Live explanations will appear while playing.'; live.setEnabled(true);
    } catch (error) { if (owner.current() && version === enableVersion) { live.setEnabled(false); setStatus(error.message); } }
  }});
  const hostActions = [{label: 'See video frame', icon: '\ud83d\udcf7', run: seeVideoFrame}];
  if (window.AppUIHostHooks?.register) window.AppUIHostHooks.register('video.assistant', {context: chatContext, onAction: onChatAction, hostActions: () => hostActions});
  state.chatReady = AppUIAssets.load('feedback', 'aiSidebar').then(async () => {
    if (!owner.current()) return;
    if (!window.AppUIChatPanel?.mountProfile) { host.textContent = 'The assistant is unavailable.'; return; }
    host.textContent = '';
    const panel = await window.AppUIChatPanel.mountProfile(host, APP + '.assistant', {
      title: 'Video AI', configKey: 'pages/media_video', context: chatContext, onAction: onChatAction,
      capabilities: {hostActions}});
    state.chat = panel;
    owner.add(() => { try { panel?.destroy?.(); } catch (_e) {} if (state.chat === panel) state.chat = null; });
    linkifyTimestamps(host, owner, {annotate: true});
    return panel;
  }).catch(() => { if (owner.current()) host.textContent = 'The assistant failed to load.'; });
  return () => owner.destroy();
}

function transcriptArgs(extra) {
  const args = Object.assign({}, extra);
  if (state.src) args.src = state.src;
  else args.text = state.entries.map(line).join('\n');
  return args;
}

export async function extractActionItems() {
  if (!state.entries.length) { setStatus('No transcript loaded'); return; }
  setStatus('Extracting action items...');
  const r = await op('analyze', transcriptArgs({kind: 'action_items'}));
  if (!r.ok) { setStatus('Action items failed: ' + (r.error || '?')); return; }
  setStatus('Action items extracted');
  const body = document.createElement('div'); body.className = 'vp-action-items';
  body.innerHTML = AppUI.components.ChatView.renderMessages([{role: 'assistant', content: String(r.content || '')}], {markdown: true});
  const owner = AppUI.services.lifecycle.createViewScope({host: body});
  AppUI.components.Dialog.show({title: 'Action items - ' + (state.title || 'video'), body, width: '680px',
    buttons: [{text: 'Copy', action: () => AppUI.utils.core.copyText(String(r.content || ''))}, {text: 'Close'}],
    onClose: () => owner.destroy()});
  linkifyTimestamps(body, owner);
}

export async function summarizeSelection() {
  const s = state.selection;
  if (!s) { setStatus('Select a transcript range first (click an entry, then shift+click another)'); return; }
  setStatus('Summarizing ' + formatTime(s.timeStart) + ' - ' + formatTime(s.timeEnd) + '...');
  const r = await op('analyze', state.src
    ? {src: state.src, kind: 'summary', start: s.timeStart, end: s.timeEnd}
    : {text: s.text, kind: 'summary'});
  if (!r.ok) { setStatus('Summary failed: ' + (r.error || '?')); return; }
  addAnnotation(s.end, 'Summary', String(r.content || ''), s.timeStart, s.timeEnd);
  setStatus('Summary added under the selected range');
}
