import { state } from './state.js';
import { _onRailScroll } from "./thumbnails.js";
import { activateSlidesTab, el } from "./helpers.js";
import { gotoSlide, markCurrent, stepSlide, visibleSlides } from "./navigation.js";
import { open } from "./open.js";
import { populateThumbRail, renderVisibleThumbs, resnapshotVisibleHiRes, setFixedThumbHeight } from "./thumbnail-rail.js";
import { renderOutlineList } from "./outline.js";
import { updateDetails } from "./details.js";
import { updateNotes } from "./annotations.js";

// --- Region renderers ---------------------------------------------------
  // The content-top holds NO visible controls any more — every command lives in
  // the menu bar (File / View / View as / Go / Find / Help) or a dialog. We keep
  // the former controls as HIDDEN state holders so all existing handlers and the
  // conversion pipeline keep working unchanged: #view-format (current format),
  // #stream-mode (live-progress flag), #download (output link), #search-input +
  // #search-count (Find dialog state), #page-current + #page-total (pager state),
  // #filename (current file). Only a thin progress bar is visible while working.
  function renderContentTop(host) {
    host.innerHTML = `
      <input id="file-input" type="file" hidden>
      <div class="viewer-state" hidden aria-hidden="true">
        <strong id="filename">No document open</strong>
        <select id="view-format">
          <option value="html">HTML</option>
          <option value="md">Markdown</option>
          <option value="md-marp">Markdown · Marp</option>
          <option value="md-marp-css">Markdown · Marp+CSS</option>
          <option value="md-gitlab">Markdown · GitLab</option>
          <option value="txt">Plain text</option>
        </select>
        <input type="checkbox" id="stream-mode" checked>
        <a id="download" download>Download output</a>
        <input id="page-current" type="text" value="1">
        <span id="page-total">/ 1</span>
        <input id="search-input" type="search">
        <span id="search-count"></span>
      </div>
      <progress id="progress" hidden max="100" value="0" aria-label="Conversion progress"></progress>`;
    // Hidden-state wiring (unchanged behaviour, no visible chrome).
    el('file-input').addEventListener('change', event => { const file = event.target.files[0]; if (file) { open(file); activateSlidesTab(); } event.target.value = ''; });
    el('view-format').addEventListener('change', () => { if (state.source) open(null, state.source); });
    el('stream-mode').addEventListener('change', () => {
      try { AppUIStorage.set('sysdoc_viewer.stream_mode', el('stream-mode').checked ? '1' : '0'); } catch (e) { /* storage unavailable */ }
      if (state.source) open(null, state.source);
    });
    // Restore persisted preferences.
    try {
      const saved = AppUIStorage.get('sysdoc_viewer.stream_mode');
      if (saved !== null) el('stream-mode').checked = saved === '1';
      const savedZoom = parseFloat(AppUIStorage.get('sysdoc_viewer.zoom'));
      if (savedZoom >= 0.5 && savedZoom <= 3) state.zoom = savedZoom;
      state.fitWidth = AppUIStorage.get('sysdoc_viewer.fit_width') === '1';
      state.fitPage = AppUIStorage.get('sysdoc_viewer.fit_page') === '1';
      state.darkPreview = AppUIStorage.get('sysdoc_viewer.dark_preview') === '1';
      { const _vm = AppUIStorage.get('sysdoc_viewer.view_mode'); state.viewMode = ['scroll','single','split'].includes(_vm) ? _vm : 'scroll'; }
      { const _sc = parseInt(AppUIStorage.get('sysdoc_viewer.split_count'), 10); if (_sc >= 2 && _sc <= 4) state.splitCount = _sc; }
      state.serverPng = AppUIStorage.get('sysdoc_viewer.server_png') === '1';
    } catch (e) { /* storage unavailable */ }
  }

  function renderDetails(panel) {
    panel.innerHTML = `
      <div class="details">
        <dl>
          <dt>File</dt><dd id="detail-name">—</dd>
          <dt>Source format</dt><dd id="detail-format">—</dd>
          <dt>Slides / pages</dt><dd id="detail-pages">—</dd>
          <dt>Thumbnails</dt><dd id="detail-thumbs">—</dd>
        </dl>
        <h4>Output formats</h4>
        <ul id="formats" class="formats-list"><li class="doc-hint">Open a document to see available output formats.</li></ul>
        <h4>Warnings</h4>
        <p id="warnings-empty" class="doc-hint">No warnings.</p>
        <ul id="warnings" hidden></ul>
      </div>`;
    updateDetails(state.slideNumbers.length || null);
    renderFormats();
  }

  // Render the converter's per-format capabilities for the current source:
  // which output formats are available, their backend/fidelity, and — when a
  // format is unavailable — the reason (missing dependencies or error).
  function renderFormats() {
    const host = el('formats');
    if (!host) return;
    const caps = state.lastCapabilities;
    const targets = caps?.targets || [];
    if (!targets.length) {
      host.innerHTML = '<li class="doc-hint">Open a document to see available output formats.</li>';
      return;
    }
    host.replaceChildren();
    targets.forEach(target => {
      const li = document.createElement('li');
      li.className = 'format-item' + (target.available ? '' : ' is-unavailable');
      const name = document.createElement('span');
      name.className = 'format-name';
      name.textContent = target.format;
      const meta = document.createElement('span');
      meta.className = 'format-meta';
      if (target.available) {
        const bits = [];
        if (target.fidelity) bits.push(target.fidelity);
        if (target.streaming) bits.push('streaming');
        meta.textContent = bits.join(' · ');
        if (target.backend) li.title = `backend: ${target.backend}`;
      } else {
        const missing = (target.missing_dependencies || []).join(', ');
        const reason = target.availability_error || (missing && `needs ${missing}`) || 'unavailable';
        meta.textContent = reason;
        li.title = reason;
      }
      li.append(name, meta);
      host.appendChild(li);
    });
  }

  function renderSlidesTab(panel) {
    panel.replaceChildren();
    const rail = document.createElement('aside');
    rail.id = 'thumbs';
    rail.setAttribute('aria-label', 'Slide thumbnails');
    rail.setAttribute('role', 'listbox');
    rail.tabIndex = 0;
    rail.addEventListener('scroll', _onRailScroll, {passive: true});
    // Keyboard navigation within the rail (item 6): Up/Down (and Left/Right)
    // move the current slide, Home/End jump to first/last, Enter/Space activates.
    // The active thumb is auto-scrolled into view by markCurrent().
    rail.addEventListener('keydown', event => {
      if (!state.slideNumbers.length) return;
      const k = event.key;
      // Handled keys must stopPropagation so the document-level doc keyHandler
      // (which also maps arrows/Home/End to navigation) doesn't fire too and
      // double-step. preventDefault alone doesn't stop propagation.
      const nav = () => { event.preventDefault(); event.stopPropagation(); };
      if (k === 'ArrowDown' || k === 'ArrowRight') { stepSlide(1); nav(); }
      else if (k === 'ArrowUp' || k === 'ArrowLeft') { stepSlide(-1); nav(); }
      else if (k === 'Home') { const v = visibleSlides(); if (v.length) { gotoSlide(v[0]); markCurrent(v[0]); } nav(); }
      else if (k === 'End') { const v = visibleSlides(); if (v.length) { gotoSlide(v[v.length - 1]); markCurrent(v[v.length - 1]); } nav(); }
      else if (k === 'Enter' || k === ' ') { if (state.currentSlide) gotoSlide(state.currentSlide); nav(); }
    });
    // Resize thumbnails proportionally when the sidebar (rail) width changes —
    // e.g. dragging the sidebar divider. Recomputes the fixed --thumb-h from the
    // new width; render newly-revealed thumbs.
    if (window.ResizeObserver) {
      let lastW = 0;
      let _roPending = false;
      const ro = new ResizeObserver(() => {
        // Defer to the next frame so the layout changes below (thumb height /
        // re-render) don't re-trigger THIS observer synchronously — the cause
        // of the benign "ResizeObserver loop completed with undelivered
        // notifications" console warning.
        if (_roPending) return;
        _roPending = true;
        requestAnimationFrame(() => {
          _roPending = false;
          const w = rail.clientWidth;
          if (Math.abs(w - lastW) < 2) return;   // ignore sub-pixel jitter
          const widened = w > lastW + 8;
          lastW = w;
          setFixedThumbHeight();
          renderVisibleThumbs();
          if (widened) resnapshotVisibleHiRes();
        });
      });
      ro.observe(rail);
    }
    panel.appendChild(rail);
    populateThumbRail();
  }

  function renderOutlineTab(panel) {
    panel.replaceChildren();
    const host = document.createElement('div');
    host.id = 'outline';
    host.className = 'outline';
    host.setAttribute('aria-label', 'Document outline');
    panel.appendChild(host);
    renderOutlineList();
  }

  function renderNotesTab(panel) {
    panel.replaceChildren();
    const host = document.createElement('div');
    host.id = 'notes';
    host.className = 'notes';
    host.setAttribute('aria-label', 'Speaker notes');
    panel.appendChild(host);
    updateNotes();
  }
export { renderContentTop, renderDetails, renderFormats, renderSlidesTab, renderOutlineTab, renderNotesTab };

