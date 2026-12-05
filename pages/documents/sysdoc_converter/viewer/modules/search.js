import { state } from './state.js';
import { applyHidden, markCurrent } from "./navigation.js";
import { docRoot } from "./document-safety.js";
import { el } from "./helpers.js";

// --- Search-in-document -------------------------------------------------
  function clearSearch() {
    const root = docRoot();
    if (root) {
      root.querySelectorAll('mark[data-viewer-hit]').forEach(mark => {
        const parent = mark.parentNode;
        parent.replaceChild(document.createTextNode(mark.textContent), mark);
        parent.normalize();
      });
    }
    state.searchMatches = []; state.searchIndex = -1;
    const count = el('search-count'); if (count) count.textContent = '';
  }

  function runSearch(query) {
    clearSearch();
    const root = docRoot();
    if (!root || !query || query.length < 2) return;
    const needle = query.toLowerCase();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const tag = node.parentNode?.nodeName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'MARK') return NodeFilter.FILTER_REJECT;
        return node.nodeValue.toLowerCase().includes(needle)
          ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const targets = [];
    let node;
    while ((node = walker.nextNode())) targets.push(node);
    for (const textNode of targets) {
      const text = textNode.nodeValue;
      const lower = text.toLowerCase();
      const frag = document.createDocumentFragment();
      let pos = 0, hit;
      while ((hit = lower.indexOf(needle, pos)) !== -1) {
        if (hit > pos) frag.appendChild(document.createTextNode(text.slice(pos, hit)));
        const mark = document.createElement('mark');
        mark.setAttribute('data-viewer-hit', '');
        mark.textContent = text.slice(hit, hit + needle.length);
        frag.appendChild(mark);
        state.searchMatches.push(mark);
        pos = hit + needle.length;
      }
      if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
      textNode.parentNode.replaceChild(frag, textNode);
    }
    if (state.searchMatches.length) focusMatch(_preferredMatchIndex(query));
    else { const count = el('search-count'); if (count) count.textContent = 'No matches'; }
    // Also scan comment + speaker-note text (not part of the rendered deck DOM)
    // so a query that only appears in an annotation still tells the user where
    // to look. These are reported as a suffix on the count line and recorded so
    // the c/n jump commands land on them.
    _annotationSearch(needle);
  }

  // Slides whose comment/note text matched the last query (for reporting).
  let _annoMatchSlides = { comment: [], note: [] };
  function _annotationSearch(needle) {
    _annoMatchSlides = { comment: [], note: [] };
    if (!needle) return;
    state.slideComments.forEach((list, n) => {
      const hit = (list || []).some(c =>
        (c.text || '').toLowerCase().includes(needle)
        || (c.replies || []).some(r => (r.text || '').toLowerCase().includes(needle)));
      if (hit) _annoMatchSlides.comment.push(n);
    });
    state.slideNotes.forEach((txt, n) => {
      if ((txt || '').toLowerCase().includes(needle)) _annoMatchSlides.note.push(n);
    });
    _annoMatchSlides.comment.sort((a, b) => a - b);
    _annoMatchSlides.note.sort((a, b) => a - b);
    const extra = [];
    if (_annoMatchSlides.comment.length) extra.push(`${_annoMatchSlides.comment.length} in comments`);
    if (_annoMatchSlides.note.length) extra.push(`${_annoMatchSlides.note.length} in notes`);
    if (extra.length) {
      const count = el('search-count');
      if (count) {
        const base = count.textContent && count.textContent !== 'No matches' ? count.textContent + ' · ' : '';
        count.textContent = base + extra.join(', ');
      }
    }
  }

  // #9: pick which match a ?find=/search should land on FIRST. For a clause
  // query (a dotted number like "6.3.1", "A.2", or a bare "6"), the first raw
  // text hit is often a Table-of-Contents line or a cross-reference ("see
  // clause 6.3.1") rather than the clause's own HEADING. Prefer the first match
  // that sits inside an h1..h6 whose text STARTS with the clause number (that's
  // the real section heading); fall back to 0 (first hit) for plain text or
  // when no heading match exists.
  function _preferredMatchIndex(query) {
    const q = (query || '').trim();
    // Clause-like: digits/letters with optional dotted parts, e.g. 6, 6.3, 6.3.1, A.2.
    if (!/^[0-9A-Za-z]+(\.[0-9A-Za-z]+)*$/.test(q)) return 0;
    const clause = q.toLowerCase();
    for (let i = 0; i < state.searchMatches.length; i++) {
      const h = state.searchMatches[i].closest?.('h1,h2,h3,h4,h5,h6');
      if (!h) continue;
      // Normalize the heading text: strip leading whitespace + a non-word prefix,
      // then require it to start with the clause number followed by a boundary
      // (space, tab, end) so "6.3.1" doesn't match "6.3.10".
      const ht = (h.textContent || '').trim().replace(/\s+/g, ' ').toLowerCase();
      if (ht === clause || ht.startsWith(clause + ' ') || ht.startsWith(clause + '\t')) {
        return i;
      }
    }
    return 0;
  }

  function focusMatch(index) {
    if (!state.searchMatches.length) return;
    state.searchIndex = (index + state.searchMatches.length) % state.searchMatches.length;
    state.searchMatches.forEach((mark, i) => mark.toggleAttribute('data-viewer-current', i === state.searchIndex));
    const target = state.searchMatches[state.searchIndex];
    // In single/split view only the current slide is visible, so a match on
    // another slide is display:none and can't be scrolled to. Switch the visible
    // slide to the match's slide first, then scroll the match into view.
    if (state.viewMode !== 'scroll') {
      const page = target.closest?.('.page[data-page]');
      const pn = page ? Number(page.getAttribute('data-page')) : NaN;
      if (Number.isFinite(pn) && pn !== state.currentSlide) { markCurrent(pn); applyHidden(); }
    }
    // Defer the scroll a frame so a just-revealed slide is laid out.
    window.requestAnimationFrame(() => target.scrollIntoView({behavior: 'smooth', block: 'center'}));
    const count = el('search-count');
    if (count) {
      const page = target.closest?.('.page[data-page]');
      const pn = page ? page.getAttribute('data-page') : null;
      count.textContent = `${state.searchIndex + 1} / ${state.searchMatches.length}` + (pn ? ` · p${pn}` : '');
    }
  }
export { clearSearch, runSearch, focusMatch };

