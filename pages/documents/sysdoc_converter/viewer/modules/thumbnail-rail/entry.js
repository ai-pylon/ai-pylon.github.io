import {railScope} from "./lifecycle.js";
import {state} from "../state.js";
import {_evictThumbs,_touchThumb,queueSnapshot,serverPngUrl} from "../thumbnails.js";
import {activateRightTab} from "../helpers.js";
import {applyHidden,gotoSlide,markCurrent} from "../navigation.js";
import {hiddenSlides,thumbsRail} from "../document-state.js";
import {updateThumbProgress} from "../details.js";

function buildThumb(_pageHtml, n, railWidth) {   // _pageHtml unused: snapshot reads the live node
    const scope = railScope();
    const holder = document.createElement('button');
    const current = () => !!scope?.current() && holder.isConnected && thumbsRail()?.contains(holder);
    holder.type = 'button';
    holder.className = 'thumb';
    holder.dataset.slide = String(n);
    holder.id = `thumb-${n}`;
    holder.title = `Go to slide ${n}`;
    holder.setAttribute('role', 'option');
    holder.setAttribute('aria-label', `Slide ${n}`);
    holder.tabIndex = -1;   // rail (listbox) owns keyboard focus; options are not tab stops
    // Fixed size: width comes from CSS (100% of the fixed-width rail); height is
    // a fixed value computed ONCE from the deck's aspect ratio (set as the rail's
    // --thumb-h variable). No per-thumb JS height calc → thumbnails never resize
    // and building N thumbs costs no per-item layout.
    const preview = document.createElement('div');
    preview.className = 'thumb-preview';
    const label = document.createElement('span');
    label.className = 'thumb-num';
    label.textContent = String(n);
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'thumb-toggle';
    toggle.checked = true;
    toggle.title = 'Show this slide';
    toggle.setAttribute('aria-label', `Show slide ${n}`);
    toggle.addEventListener('click', event => {
      event.stopPropagation();
      if (!current()) return;
      if (toggle.checked) hiddenSlides.delete(n); else hiddenSlides.add(n);
      applyHidden();
    });
    holder.addEventListener('click', () => {if (current()) gotoSlide(n);});
    holder.append(preview, label, toggle);
    // Badges: indicate the slide carries review comments and/or speaker notes.
    // Comments badge also jumps to the Comments tab; notes badge to Notes.
    const _badges = document.createElement('span');
    _badges.className = 'thumb-badges';
    if (state.slideComments.has(n)) {
      const cnt = (state.slideComments.get(n) || []).length;
      const cb = document.createElement('span');
      cb.className = 'thumb-badge thumb-badge-comment';
      cb.textContent = cnt > 1 ? `comments ${cnt}` : 'comment';
      cb.title = `${cnt} comment${cnt === 1 ? '' : 's'} — open Comments`;
      cb.addEventListener('click', e => { e.stopPropagation(); if (!current()) return; markCurrent(n); gotoSlide(n); activateRightTab('comments', 'Comments'); });
      _badges.appendChild(cb);
    }
    if ((state.slideNotes.get(n) || '').trim()) {
      const nb = document.createElement('span');
      nb.className = 'thumb-badge thumb-badge-note';
      nb.textContent = 'note';
      nb.title = 'Has speaker notes — open Notes';
      nb.addEventListener('click', e => { e.stopPropagation(); if (!current()) return; markCurrent(n); gotoSlide(n); activateRightTab('notes', 'Notes'); });
      _badges.appendChild(nb);
    }
    if (_badges.childNodes.length) holder.appendChild(_badges);
    // Render the thumbnail as a pixel-accurate snapshot of the settled live
    // slide. A neutral placeholder shows until it's ready (usually a few hundred
    // ms). We deliberately do NOT show an interim live clone: a clone rendered
    // mid-settle can differ from the final slide (e.g. a title momentarily
    // centered), producing a visible shift when the PNG replaces it.
    //
    // `_render(force, targetW)` renders once; when called again with force=true
    // and a larger targetW it re-snapshots at higher resolution (e.g. the rail
    // was widened) and swaps the <img> src in place — no flicker, fixed box.
    holder._render = (force, targetW) => {
      if (!current()) return;
      if (preview.dataset.rendering) return;
      if (preview.dataset.done && !force) return;
      preview.dataset.rendering = '1';
      if (!preview.querySelector('.thumb-img')) preview.classList.add('is-loading');
      _touchThumb(n);
      const place = url => {
        if (!current()) return;
        let im = preview.querySelector('.thumb-img');
        if (!im) { im = document.createElement('img'); im.className = 'thumb-img'; im.alt = `Slide ${n}`; im.decoding = 'async'; preview.replaceChildren(im); }
        im.src = url;
        preview.classList.remove('is-loading');
        preview.dataset.done = '1';
        delete preview.dataset.rendering;
        _evictThumbs();
        updateThumbProgress();
      };
      const fail = () => { if (!current()) return; preview.classList.remove('is-loading'); delete preview.dataset.rendering; };
      const clientSnap = () => current() ? queueSnapshot(n, {force: !!force, targetW}).then(place).catch(fail) : undefined;
      if (state.serverPng) {
        // Prefer the server-rendered PNG artifact; fall back to a client snapshot
        // if this slide has no server PNG (or the job failed).
        serverPngUrl(n).then(url => url ? place(url) : clientSnap()).catch(clientSnap);
      } else {
        clientSnap();
      }
    };
    return holder;
  }

function _makeRailThumb(html, n, railWidth) {
    const thumb = buildThumb(html, n, railWidth);
    thumb.classList.toggle('is-current', n === state.currentSlide);
    thumb.classList.toggle('is-hidden', hiddenSlides.has(n));
    thumb.classList.toggle('is-pptx-hidden', state.pptxHidden.has(n));
    if (state.pptxHidden.has(n)) thumb.title = `Slide ${n} (hidden in the deck)`;
    thumb.setAttribute('aria-current', n === state.currentSlide ? 'true' : 'false');
    thumb.querySelector('.thumb-toggle').checked = !hiddenSlides.has(n);
    return thumb;
  }
export {buildThumb,_makeRailThumb};
