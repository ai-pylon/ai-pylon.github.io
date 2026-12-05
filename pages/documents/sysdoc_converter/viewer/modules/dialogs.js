import {docRoot} from './document-safety.js';
import { state } from './state.js';
import { el, status } from "./helpers.js";
import { focusMatch, runSearch } from "./search.js";
import { gotoSlide, markCurrent } from "./navigation.js";

// --- Find dialog --------------------------------------------------------
  // Search moved out of the content-top into a modal dialog (menu Find… or
  // Ctrl+F). It drives the same runSearch/focusMatch/clearSearch as before; the
  // hidden #search-input holds the query so streamed pages re-highlight.
  function dialogApi() { return window.AppUI?.components?.Dialog || null; }
  let findScope;
  // A format is disabled in the View-as submenu when the hidden #view-format
  // option is marked disabled (convert() sets that from converter capabilities).
  function isFormatDisabled(fmt) {
    const opt = el('view-format')?.querySelector(`option[value="${fmt}"]`);
    return !!(opt && opt.disabled);
  }
  function openFindDialog() {
    findScope?.destroy();
    const D = dialogApi();
    const prior = el('search-input')?.value || '';
    if (!D) {   // graceful fallback if the dialog component is unavailable
      const q = window.prompt('Find in document', prior);
      if (q !== null) { el('search-input').value = q; runSearch(q.trim()); }
      return;
    }
    let scope;
    const overlay = D.show({
      title: 'Find in document',
      onClose: () => scope?.destroy(),
      width: '380px',
      body: `
        <div class="find-dialog">
          <input id="find-q" type="search" placeholder="Search text" 
                 style="width:100%;padding:7px 9px;border:1px solid var(--border,#bac8dc);border-radius:5px;font:inherit">
          <div class="find-row" style="display:flex;align-items:center;gap:8px;margin-top:10px">
            <button id="find-prev" type="button">↑ Prev</button>
            <button id="find-next" type="button">↓ Next</button>
            <span id="find-count" class="doc-hint" style="margin-left:auto" aria-live="polite"></span>
          </div>
        </div>`,
      buttons: [{text: 'Close'}],
    });
    const generation = state.generation, root = docRoot();
    scope = AppUI.services.lifecycle.createViewScope({host: overlay,
      isCurrent: () => findScope === scope && state.generation === generation && docRoot() === root,
    });
    findScope = scope;
    scope.add(() => {D.close(overlay); if (findScope === scope) findScope = null;});
    const q = overlay.querySelector('#find-q'); q.value = prior;
    const count = overlay.querySelector('#find-count');
    const sync = () => { if (count) count.textContent = el('search-count')?.textContent || ''; };
    let t = null;
    scope.add(() => clearTimeout(t));
    scope.listen(q, 'input', () => { clearTimeout(t); const v = q.value.trim(); el('search-input').value = q.value; t = setTimeout(() => { if (scope.current()) {runSearch(v); sync();} else scope.destroy(); }, 180); });
    scope.listen(q, 'keydown', e => {
      if (e.key === 'Enter') { focusMatch(state.searchIndex + (e.shiftKey ? -1 : 1)); sync(); e.preventDefault(); }
    });
    scope.listen(overlay.querySelector('#find-next'), 'click', () => { focusMatch(state.searchIndex + 1); sync(); });
    scope.listen(overlay.querySelector('#find-prev'), 'click', () => { focusMatch(state.searchIndex - 1); sync(); });
    q.focus(); q.select();
    if (prior.trim()) { runSearch(prior.trim()); sync(); }
  }

  // --- Go to page dialog --------------------------------------------------
  function openGotoDialog() {
    if (!state.slideNumbers.length) { status('Open a document first.'); return; }
    const D = dialogApi();
    const generation = state.generation, root = docRoot();
    const go = raw => {
      if (state.generation !== generation || docRoot() !== root) return;
      const n = parseInt(raw, 10);
      if (Number.isFinite(n) && state.slideNumbers.includes(n)) { gotoSlide(n); markCurrent(n); }
      else status(`No page ${raw}. Pages 1-${state.slideNumbers.length}.`);
    };
    if (D && D.prompt) {
      D.prompt(`Go to page (1-${state.slideNumbers.length})`, String(state.currentSlide || state.slideNumbers[0] || 1), go);
    } else {
      const raw = window.prompt(`Go to page (1-${state.slideNumbers.length})`, String(state.currentSlide || state.slideNumbers[0] || 1));
      if (raw !== null) go(raw);
    }
  }
export { isFormatDisabled, openFindDialog, openGotoDialog };

