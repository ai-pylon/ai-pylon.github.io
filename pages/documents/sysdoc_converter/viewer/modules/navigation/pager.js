import {state} from "../state.js";
import {el} from "../helpers.js";

function updatePager() {
    const input = el('page-current'), total = el('page-total');
    // Flowing continuous doc → no page counter (it's one scroll).
    if (state.docIsWord) {
      if (total) total.textContent = '';
      if (input) input.value = '';
      updateStatusBar();
      return;
    }
    if (total) total.textContent = `/ ${state.slideNumbers.length}`;
    if (input) input.value = String(state.currentSlide || state.slideNumbers[0] || 1);
    updateStatusBar();
  }

function updateStatusBar() {
    const name = el('filename')?.textContent;
    if (!name || name === 'No document open') { if (state.statusText) state.shell?.setStatus(state.statusText); return; }
    const parts = [name];
    // A flowing continuous doc (Word / combined spec htm) has no meaningful
    // "pages" — it's one scroll. Only show the page counter for paged docs
    // (decks / PDFs), not when docIsWord (continuous flow).
    if (state.currentView === 'html' && state.slideNumbers.length && !state.docIsWord) {
      parts.push(`page ${state.currentSlide || state.slideNumbers[0] || 1} / ${state.slideNumbers.length}`);
    }
    if (state.statusText) parts.push(state.statusText);
    state.shell?.setStatus(parts.join('  ·  '));
    if (typeof state._reportRefresh === 'function') { try { state._reportRefresh(); } catch (e) {} }
  }
export {updatePager,updateStatusBar};
