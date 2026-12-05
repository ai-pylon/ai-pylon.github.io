import { state } from './state.js';
import { el, message } from "./helpers.js";

// --- Notes (right sidebar tab) -----------------------------------------
  // Show speaker notes for the current slide (the converter emits them as a
  // data-notes attribute / .slide-notes block on each page).
    // slide number -> notes text
     // slide numbers hidden in the source deck (show="0")
    // slide number -> [{author,text,created,replies}]
  function updateNotes() {
    const host = el('notes'); if (!host) return;
    const n = state.currentSlide || state.slideNumbers[0];
    const text = state.slideNotes.get(n);
    if (!state.slideNumbers.length) { host.innerHTML = '<p class="doc-hint">Open a document to see its notes.</p>'; return; }
    if (text) {
      host.innerHTML = `<div class="notes-head">Slide ${n}</div><div class="notes-body"></div>`;
      host.querySelector('.notes-body').textContent = text;
    } else {
      host.innerHTML = `<p class="doc-hint">No speaker notes for slide ${n}.</p>`;
    }
  }
  function reportWarnings(items) {
    const list = el('warnings');
    if (!list) return;
    list.replaceChildren(...items.map(item => {
      const li = document.createElement('li'); li.textContent = message(item); return li;
    }));
    list.hidden = !items.length;
    const empty = el('warnings-empty'); if (empty) empty.hidden = !!items.length;
  }
export { updateNotes, reportWarnings };

