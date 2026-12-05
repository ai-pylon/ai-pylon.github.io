import { state } from './state.js';
import { el } from "./helpers.js";
import { thumbPng } from "./thumbnails.js";

// --- Details (right sidebar) -------------------------------------------
  function updateDetails(pages, formatOverride) {
    const name = el('detail-name'); if (name) name.textContent = el('filename')?.textContent || '—';
    const flowing = !!state.docIsWord;   // continuous Word / combined-spec HTML
    const count = el('detail-pages');
    const countLabel = count ? count.previousElementSibling : null;   // the <dt>
    if (count) {
      if (flowing) {
        // A flowing doc has no "slides/pages" — report CHAPTER count (rendered
        // h1..h6 in the doc) instead, and relabel the field.
        if (countLabel && countLabel.tagName === 'DT') countLabel.textContent = 'Chapters';
        let chapters = 0;
        try {
          const root = state.docShadow;
          if (root) chapters = root.querySelectorAll('h1,h2,h3,h4,h5,h6').length;
        } catch (e) { /* best-effort */ }
        count.textContent = chapters ? String(chapters) : '—';
      } else {
        if (countLabel && countLabel.tagName === 'DT') countLabel.textContent = 'Slides / pages';
        count.textContent = pages != null ? String(pages) : '—';
      }
    }
    const fmt = el('detail-format');
    if (fmt) {
      if (formatOverride) fmt.textContent = String(formatOverride).toUpperCase();
      else if (state.lastCapabilities?.source_format) fmt.textContent = state.lastCapabilities.source_format.toUpperCase();
      else if (flowing) {
        // Direct-rendered flowing HTML (no capabilities fetch) — show the file's
        // own extension so the field isn't a bare dash.
        const nm = el('filename')?.textContent || '';
        const ext = (nm.split('.').pop() || '').toUpperCase();
        fmt.textContent = ext || 'HTML';
      } else fmt.textContent = '—';
    }
    updateThumbProgress();
  }

  // Surface thumbnail-render progress (rendered / total) in the Details panel —
  // useful telemetry for large decks where thumbnails render lazily over time.
  function updateThumbProgress() {
    const host = el('detail-thumbs');
    if (!host) return;
    const thumbRow = host.previousElementSibling;   // the <dt>Thumbnails</dt>
    // A flowing doc (continuous Word / combined spec) has no slide thumbnails —
    // hide the whole row rather than showing a meaningless "0 / N".
    if (state.docIsWord) {
      host.textContent = '—';
      if (host.style) host.style.display = 'none';
      if (thumbRow && thumbRow.tagName === 'DT' && thumbRow.style) thumbRow.style.display = 'none';
      return;
    }
    if (host.style) host.style.display = '';
    const thumbRow2 = host.previousElementSibling;
    if (thumbRow2 && thumbRow2.tagName === 'DT' && thumbRow2.style) thumbRow2.style.display = '';
    const total = state.slideNumbers.length;
    if (!total) { host.textContent = '—'; return; }
    const rendered = thumbPng.size;
    host.textContent = rendered >= total ? `${total} / ${total}` : `${rendered} / ${total}`;
  }
export { updateDetails, updateThumbProgress };

