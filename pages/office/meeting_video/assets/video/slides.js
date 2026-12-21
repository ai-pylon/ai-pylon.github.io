import {state} from './state.js';
import {formatTime, rawUrl, setStatus} from './util.js';
import {seek} from './player.js';
import {detectLocalSlides} from './slides-local.js';
import {filterSlides} from './rows.js';
import {indexSlides} from './extras.js';

let pending = null;
const panels = new WeakMap();
const panelQuery = new WeakMap();
export function currentSlide(t = state.videoEl?.currentTime || 0) {
  if (state.slidesSource !== state.src || state.slidesVideo !== state.videoEl) return null;
  return state.slides.find(s => s.start <= t && t < s.end) || null;
}

export async function ensureSlides() {
  const src = state.src;
  const video = state.videoEl;
  if (!video) throw new Error('Open a video to detect its slides.');
  if (state.slidesSource === src && state.slidesVideo === video && state.slides.length) return state.slides;
  if (pending?.src === src && pending.video === video) return pending.promise;
  const promise = (async () => {
    if (!src) {
      const slides = await detectLocalSlides(video, () => state.videoEl === video);
      if (state.videoEl === video) { state.slides = slides; state.slidesSource = src; state.slidesVideo = video; }
      return slides;
    }
    const api = (op, args) => AppUI.services.api.operation('platform/work_runner', op, args);
    const submitted = await api('submit', {kind: 'op', app: 'office/meeting_video', op: 'slides', args: {src}, timeout: 1900, confirm: true});
    if (!submitted.ok || !submitted.job?.id) throw new Error(submitted.error || submitted._error || 'Could not queue slide detection');
    while (true) {
      const result = await api('get', {job_id: submitted.job.id});
      if (!result.ok) throw new Error(result.error || result._error || 'Cannot read slide job');
      const job = result.job;
      if (job.status === 'done') {
        if (!job.op_result?.ok) throw new Error(job.op_result?.error || 'Slide detection failed');
        if (state.src === src && state.videoEl === video) { state.slides = job.op_result.slides; state.slidesSource = src; state.slidesVideo = video; }
        return job.op_result.slides;
      }
      if (!['pending', 'running'].includes(job.status)) throw new Error(job.error || 'Slide job ' + job.status);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  })();
  pending = {src, video, promise};
  try { return await promise; } finally { if (pending?.promise === promise) pending = null; }
}

export function renderSlidesPanel(container) {
  panels.get(container)?.destroy();
  const owner = AppUI.services.lifecycle.createViewScope({host: container});
  panels.set(container, owner);
  owner.add(() => { if (panels.get(container) === owner) panels.delete(container); });
  const toolbar = AppUI.components.Toolbar.create({container, orientation: 'vertical', label: 'Detected slides', signal: owner.signal});
  owner.add(toolbar);
  toolbar.append({label: 'Detect slides', action: async () => {
    setStatus('Detecting slides in a background job...');
    try {
      const src = state.src;
      const slides = await ensureSlides();
      if (!owner.current() || state.src !== src) return;
      renderSlidesPanel(container);
      setStatus(slides.length + ' slide/scene spans detected (two-second sampling)');
    } catch (error) { if (owner.current()) setStatus(error.message); }
  }});
  toolbar.append({label: 'Index slides (OCR)', title: 'OCR each slide once; saved next to the video so search, the AI and workspace RAG see the slide text',
    action: () => indexSlides({force: state.slideIndex.length > 0 && !!state.slideIndex.some(s => !s.ocr_done)})});
  if (state.slideIndex.length) {
    const search = toolbar.append({type: 'input', placeholder: 'Search slide text...', ariaLabel: 'Search slide text',
      value: panelQuery.get(container) || '', onInput: value => { panelQuery.set(container, value); drawSlides(list, value); }});
    search.style.cssText = 'width:100%';
  }
  const list = document.createElement('div'); list.className = 'vp-slide-list'; container.append(list);
  function drawSlides(host, query) {
    host.replaceChildren();
    if (state.slideIndex.length) {
      const folder = String(state.src || '').replace(/[\\/][^\\/]*$/, '');
      for (const s of filterSlides(state.slideIndex, query)) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-lib-item vp-slide-item';
        if (s.thumb) { const img = document.createElement('img'); img.loading = 'lazy'; img.alt = ''; img.className = 'vp-slide-thumb'; img.src = rawUrl(folder + '/' + s.thumb); b.append(img); }
        const title = document.createElement('div'); title.className = 'vp-lib-title';
        title.textContent = 'Slide ' + (s.id + 1) + (s.title ? ': ' + s.title : '');
        const meta = document.createElement('div'); meta.className = 'vp-lib-meta'; meta.textContent = formatTime(s.start) + ' - ' + formatTime(s.end);
        const text = document.createElement('div'); text.className = 'vp-slide-text'; text.textContent = String(s.text || '').slice(0, 280);
        b.append(title, meta, text); b.addEventListener('click', () => seek(s.start)); host.append(b);
      }
    } else if (state.slidesSource === state.src && state.slidesVideo === state.videoEl) {
      state.slides.forEach(s => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'vp-lib-item';
        b.textContent = 'Slide ' + (s.id + 1) + ': ' + formatTime(s.start) + ' - ' + formatTime(s.end);
        b.addEventListener('click', () => seek(s.start)); host.append(b);
      });
    }
  }
  drawSlides(list, panelQuery.get(container) || '');  return () => owner.destroy();
}
