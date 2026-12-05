import { state } from './state.js';
import { el, status } from "./helpers.js";
import { updatePager } from "./navigation.js";

// --- Copy text/markdown to clipboard -----------------------------------
  async function copyText() {
    const pre = el('output')?.querySelector('pre');
    const button = el('copy-text');
    if (!pre) return;
    try {
      await AppUICore.copyText(pre.textContent);
      if (button) { const prior = button.textContent; button.textContent = 'Copied'; setTimeout(() => { button.textContent = prior; }, 1200); }
    } catch (e) {
      // Fallback for clipboard-restricted contexts: select the text.
      const range = document.createRange(); range.selectNodeContents(pre);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      status('Press Ctrl+C to copy the selected text.');
    }
  }

  // Track the current view so menu commands (Copy vs Export slide, pager, zoom)
  // and status/pager updates can reason about HTML vs text/markdown. There is no
  // visible toolbar any more — all commands live in the menu bar / dialogs.
  
  function configureToolbar(view) {
    state.currentView = view || 'html';
    if (state.currentView === 'html') updatePager();
  }
export { copyText, configureToolbar };

