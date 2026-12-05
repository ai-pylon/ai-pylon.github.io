import {createChapterNavigation} from './outline-chapters.js';
import { state } from './state.js';
import { el } from "./helpers.js";
import { gotoSlide, markCurrent } from "./navigation.js";
import { hiddenSlides } from "./document-state.js";
import { docRoot } from "./document-safety.js";

// Collapsed chapter ids for the heading outline (persist across re-renders so a
// collapse/expand survives an outline refresh). Module-level, reset on open.
const _collapsed = new Set();
let _chapters = null;
function _chapterNavigation() {
  // Helpers participate in the viewer module graph's cycles. Resolve them on
  // first use, after module initialization, rather than during this import.
  return _chapters || (_chapters = createChapterNavigation({
    state, el, docRoot, _collapsed, _renderVisibleRows, renderOutlineList,
  }));
}
function buildChapterIndex(root) { return _chapterNavigation().buildChapterIndex(root); }
function jumpToChapter(want) { return _chapterNavigation().jumpToChapter(want); }

// --- Outline (left sidebar tab) ----------------------------------------
  // Derive a per-slide outline (number + first heading/title) from the parsed
  // pages so users can jump around a large deck by title.
    // slide number -> title text
  function slideTitleFrom(pageEl) {
    const clean = s => (s || '').trim().replace(/\s+/g, ' ');
    // Prefer an explicit title zone.
    const title = pageEl.querySelector('[data-zone="title"], [data-shape*="Title" i]');
    if (title && clean(title.textContent)) return clean(title.textContent).slice(0, 80);
    // Otherwise the first content shape that isn't footer/header chrome.
    for (const shape of pageEl.querySelectorAll('[data-shape]')) {
      const zone = shape.getAttribute('data-zone');
      if (zone === 'footer' || zone === 'header') continue;
      const text = clean(shape.textContent);
      if (text) return text.slice(0, 80);
    }
    return `Slide ${pageEl.getAttribute('data-page')}`;
  }
  // Populate the small marker dots next to an outline entry: a blue dot for
  // comments, green for speaker notes, and an amber "H" for hidden slides.
  function _fillOutlineMarks(span, n) {
    if (!span) return;
    span.replaceChildren();
    const cnt = (state.slideComments.get(n) || []).length;
    if (cnt) {
      const m = document.createElement('span');
      m.className = 'outline-mark outline-mark-comment';
      m.title = `${cnt} comment${cnt === 1 ? '' : 's'}`;
      m.textContent = '💬';
      span.appendChild(m);
    }
    if ((state.slideNotes.get(n) || '').trim()) {
      const m = document.createElement('span');
      m.className = 'outline-mark outline-mark-note';
      m.title = 'Has speaker notes';
      m.textContent = '📝';
      span.appendChild(m);
    }
    if (hiddenSlides.has(n) || state.pptxHidden.has(n)) {
      const m = document.createElement('span');
      m.className = 'outline-mark outline-mark-hidden';
      m.title = 'Hidden slide';
      m.textContent = 'H';
      span.appendChild(m);
    }
  }
  function renderOutlineList() {
    const host = el('outline'); if (!host) return;
    // WORD (continuous) docs: a flowing document has no slides, so the outline
    // is the DOCUMENT HEADING TREE (chapter navigation) — walk the rendered
    // h1..h6 in the doc shadow root and let each entry scroll its heading into
    // view. This is what makes the continuous reader navigable by chapter.
    if (state.docIsWord) { renderHeadingOutline(host); return; }
    if (!state.slideNumbers.length) { host.innerHTML = '<p class="doc-hint">Open a document to see its outline.</p>'; return; }
    const ol = document.createElement('ol'); ol.className = 'outline-list';
    const root = (typeof docRoot === 'function') ? docRoot() : null;
    let lastSection = null;
    state.slideNumbers.forEach(n => {
      const pageEl = root ? root.querySelector(`.page[data-page="${n}"]`) : null;
      const sec = pageEl ? (pageEl.getAttribute('data-section') || '').trim() : '';
      if (sec && sec !== lastSection) {
        const hdr = document.createElement('li');
        hdr.className = 'outline-section-header';
        hdr.style.cssText = 'font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#64748b;padding:8px 8px 3px;list-style:none;';
        hdr.textContent = sec;
        ol.appendChild(hdr);
        lastSection = sec;
      }
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'outline-item'; btn.dataset.slide = String(n);
      btn.classList.toggle('is-current', n === state.currentSlide);
      btn.classList.toggle('is-hidden', hiddenSlides.has(n));
      btn.innerHTML = `<span class="outline-num">${n}</span><span class="outline-text"></span><span class="outline-marks"></span>`;
      btn.querySelector('.outline-text').textContent = state.slideTitles.get(n) || `Slide ${n}`;
      _fillOutlineMarks(btn.querySelector('.outline-marks'), n);
      btn.addEventListener('click', () => { gotoSlide(n); markCurrent(n); });
      li.appendChild(btn); ol.appendChild(li);
    });
    host.replaceChildren(ol);
  }

  // Heading-based chapter navigation for a continuous Word document. Builds a
  // nested-indent list from the rendered h1..h6 and tags each heading with a
  // stable id so clicking scrolls it into view. Re-derived on each call (cheap).
  function renderHeadingOutline(host) {
    const root = (typeof docRoot === 'function') ? docRoot() : null;
    const scope = root || document;
    const heads = scope ? [...scope.querySelectorAll('h1,h2,h3,h4,h5,h6')] : [];
    // Outline INDENT LEVEL from the heading's CLAUSE NUMBER, not its hN tag.
    // 3GPP headings don't map clause depth to tag depth (e.g. "Annex A" may be a
    // deeper hN than its own "A.1" sub-items → inverted indent). The dotted
    // clause token is the true hierarchy:
    //   "7 Solution Set"        -> 1   (one number group)
    //   "7.1 OpenAPI ..."       -> 2
    //   "7.1.3 ..."             -> 3
    //   "Annex A (normative)"   -> 1   (annex ROOT)
    //   "A.1 Relation ..."      -> 2   (annex sub = letter + 1 number)
    //   "A.2.1 ..."             -> 3
    // Falls back to the hN tag level when there's no recognizable clause number.
    function _clauseLevel(text, tagLevel) {
      const t = (text || '').trim();
      // "Annex X" / "Appendix X" heading → a top-level root (level 1).
      if (/^(annex|appendix)\b/i.test(t)) return 1;
      // Leading clause token: digits or a single annex letter, dot-separated
      // (e.g. 7, 7.1, 7.1.3, A, A.1, A.2.1). Count the groups.
      const m = t.match(/^([0-9]+(?:\.[0-9]+)*|[A-Z](?:\.[0-9]+)*)\b/);
      if (m) {
        const parts = m[1].split('.');
        // A letter-led token (annex clause "A.1") already sits UNDER its "Annex
        // A" root, so its depth = number-of-parts (A.1 → 2, A.2.1 → 3). A pure
        // numeric token (7.1 → 2) is the same: parts.length.
        return Math.max(1, parts.length);
      }
      return tagLevel || 1;
    }
    // skip headings that are header/footer chrome or empty.
    const items = [];
    const chapterIndex = new Map();   // #25: normalized heading text/clause -> {id, el}
    heads.forEach((h, i) => {
      const txt = (h.textContent || '').trim().replace(/\s+/g, ' ');
      if (!txt) return;
      if (h.closest('[data-zone="header"],[data-zone="footer"],.doc-header,.doc-footer')) return;
      if (!h.id) h.id = 'sysdoc-h-' + i;
      const tagLevel = Number(h.tagName.slice(1)) || 1;
      const level = _clauseLevel(txt, tagLevel);
      items.push({ id: h.id, level: level, text: txt.slice(0, 120), el: h });
      // Build the O(1) lookup index keyed by BOTH the full normalized heading
      // text AND, when the heading starts with a clause token, that bare clause
      // number — so a ?find=<clause> (e.g. "6.3.1") or a ?find=<heading text>
      // lands on the heading anchor without a full-document text scan.
      const low = txt.toLowerCase();
      if (!chapterIndex.has(low)) chapterIndex.set(low, { id: h.id, el: h });
      const cm = txt.match(/^([0-9]+(?:\.[0-9]+)*|[A-Z](?:\.[0-9]+)*)\b/);
      if (cm) {
        const clause = cm[1].toLowerCase();
        if (!chapterIndex.has(clause)) chapterIndex.set(clause, { id: h.id, el: h });
        // ALSO key on the heading's NAME-after-clause so a ?find=<ClassName>
        // (e.g. 'RRMPolicyRatio', the fallback locator for a YANG IOC with no
        // clause) lands on its DEFINITION heading "4.3.36 RRMPolicyRatio"
        // rather than the first of N text usages (#6). Strip the leading clause
        // token + any separator, index the remainder.
        const rest = txt.slice(cm[0].length).replace(/^[\s.:\u00a0\t)-]+/, '').trim().toLowerCase();
        if (rest && !chapterIndex.has(rest)) chapterIndex.set(rest, { id: h.id, el: h });
      }
    });
    // Stash for ?find= fast-path (jumpToChapter). Rebuilt on each outline render
    // (the doc DOM is stable after render, so this reflects the current doc).
    try { state._chapterIndex = chapterIndex; } catch (e) { /* ignore */ }
    if (!items.length) {
      // #8: a continuous Word doc with NO headings (e.g. a plain letter or a
      // spec part that is all body text). Rather than a dead "No chapters"
      // message, synthesize a POSITION-based outline so a long flowing doc is
      // still navigable: sample the top-level block elements and offer evenly
      // spaced jump points labelled by their leading text.
      const blocks = scope
        ? [...scope.querySelectorAll('.page.docx-continuous-page > *')]
            .filter(b => (b.textContent || '').trim())
        : [];
      if (!blocks.length) {
        host.innerHTML = '<p class="doc-hint">No chapters/headings found.</p>';
        return;
      }
      // At most ~25 jump points so the list stays usable on a huge doc.
      const MAX = 25;
      const step = Math.max(1, Math.ceil(blocks.length / MAX));
      const ol = document.createElement('ol');
      ol.className = 'outline-list outline-headings outline-positional';
      for (let i = 0; i < blocks.length; i += step) {
        const b = blocks[i];
        if (!b.id) b.id = 'sysdoc-pos-' + i;
        const txt = (b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100)
          || `Position ${i + 1}`;
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'outline-item outline-h';
        btn.dataset.hid = b.id;
        btn.textContent = (i === 0 ? '▲ Top — ' : '') + txt;
        btn.title = txt;
        btn.addEventListener('click', () => {
          const target = b.isConnected ? b : (docRoot() || document).getElementById(b.id);
          if (target) target.scrollIntoView({ behavior: 'auto', block: 'start' });
          host.querySelectorAll('.outline-item.is-current').forEach(x => x.classList.remove('is-current'));
          btn.classList.add('is-current');
        });
        li.appendChild(btn); ol.appendChild(li);
      }
      host.replaceChildren(ol);
      return;
    }
    const minLevel = Math.min(...items.map(it => it.level));
    items.forEach((it, idx) => {
      const next = items[idx + 1];
      it.hasChildren = !!(next && next.level > it.level);
      it.rel = it.level - minLevel;   // 0-based indent level
    });
    // IDEMPOTENT: skip a full rebuild when the heading SET is unchanged — a
    // rebuild resets scroll + resizes the bar (looked like churn). Signature =
    // count + first/last id.
    const sig = items.length + '|' + (items[0] && items[0].id) + '|'
      + (items[items.length - 1] && items[items.length - 1].id);
    if (host._outlineSig === sig && host.querySelector('.outline-tree')) {
      return;   // same chapters already rendered — keep DOM + scroll intact
    }
    const freshDoc = host._outlineSig && host._outlineSig !== sig;
    host._outlineSig = sig;
    // Default: a fresh doc starts COLLAPSED to the top level (only level-0
    // chapters shown) — a 2000+ heading spec must NOT render every row at once
    // (that froze the page). Collapse every parent initially.
    if (freshDoc || !host._outlineInit) {
      _collapsed.clear();
      items.forEach(it => { if (it.hasChildren) _collapsed.add(it.id); });
      host._outlineInit = true;
    }
    // Stash the model on the host so toggles/toolbar re-render from it WITHOUT
    // re-walking the shadow DOM.
    host._outlineItems = items;

    // --- toolbar (dedicated header row; the list scrolls separately) ---
    const bar = document.createElement('div');
    bar.className = 'outline-toolbar';
    const maxLevel = Math.max(...items.map(it => it.rel)) + 1;   // 1-based depth
    function mkBtn(label, title, fn) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'outline-tool-btn';
      b.textContent = label; b.title = title;
      b.addEventListener('click', fn);
      return b;
    }
    bar.appendChild(mkBtn('⊕', 'Expand all', () => {
      _collapsed.clear(); _renderVisibleRows(host);
    }));
    bar.appendChild(mkBtn('⊖', 'Collapse all', () => {
      _collapsed.clear();
      host._outlineItems.forEach(it => { if (it.hasChildren) _collapsed.add(it.id); });
      _renderVisibleRows(host);
    }));
    for (let lv = 1; lv <= Math.min(maxLevel, 4); lv++) {
      bar.appendChild(mkBtn('L' + lv, 'Show to level ' + lv, (function (level) {
        return () => {
          _collapsed.clear();
          host._outlineItems.forEach(it => { if (it.hasChildren && (it.rel + 1) >= level) _collapsed.add(it.id); });
          _renderVisibleRows(host);
        };
      })(lv)));
    }

    // The scrollable list lives in its own element UNDER the toolbar (so the
    // toolbar gets dedicated space, not a floating overlay).
    const listWrap = document.createElement('div');
    listWrap.className = 'outline-tree-wrap';
    const ol = document.createElement('ol');
    ol.className = 'outline-list outline-headings outline-tree';
    listWrap.appendChild(ol);
    host.replaceChildren(bar, listWrap);
    _renderVisibleRows(host);
  }

  // Render ONLY the rows that are currently VISIBLE (not under a collapsed
  // parent). A 2000+ heading doc never puts all rows in the DOM — collapsed
  // subtrees contribute ZERO nodes — so the outline stays light + responsive.
  // Rebuilds the <ol> from the stashed model each call (cheap: visible set is
  // small when collapsed). Preserves scroll by not touching the wrapper.
  function _renderVisibleRows(host) {
    const items = host._outlineItems || [];
    const ol = host.querySelector('.outline-tree');
    if (!ol) return;
    // Compute the visible item list (skip anything under a collapsed parent).
    const visible = [];
    const collapsingAt = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      while (collapsingAt.length && it.rel <= collapsingAt[collapsingAt.length - 1]) collapsingAt.pop();
      if (collapsingAt.length === 0) visible.push(it);
      if (it.hasChildren && _collapsed.has(it.id)) collapsingAt.push(it.rel);
    }
    // Cancel any in-flight chunked build from a previous call.
    if (host._outlineBuildRAF) { cancelAnimationFrame(host._outlineBuildRAF); host._outlineBuildRAF = 0; }
    // Small visible set → build synchronously (instant). Large (e.g. Expand all
    // on a 2000+ heading spec) → build in CHUNKS across animation frames so the
    // UI never freezes; the first chunk paints immediately.
    const CHUNK = 150;
    if (visible.length <= CHUNK) {
      const frag = document.createDocumentFragment();
      for (const it of visible) frag.appendChild(_buildRow(host, it));
      ol.replaceChildren(frag);
      return;
    }
    ol.replaceChildren();
    let i = 0;
    const step = () => {
      const frag = document.createDocumentFragment();
      const end = Math.min(visible.length, i + CHUNK);
      for (; i < end; i++) frag.appendChild(_buildRow(host, visible[i]));
      ol.appendChild(frag);
      if (i < visible.length) {
        host._outlineBuildRAF = requestAnimationFrame(step);
      } else {
        host._outlineBuildRAF = 0;
      }
    };
    step();
  }

  function _buildRow(host, it) {
    const li = document.createElement('li');
    li.className = 'outline-row';
    li.dataset.hid = it.id;
    li.style.paddingLeft = (6 + it.rel * 14) + 'px';
    const tog = document.createElement('button');
    tog.type = 'button'; tog.className = 'outline-toggle';
    if (it.hasChildren) {
      tog.textContent = _collapsed.has(it.id) ? '▸' : '▾';
      tog.setAttribute('aria-label', 'Collapse/expand');
      tog.addEventListener('click', ev => {
        ev.stopPropagation();
        if (_collapsed.has(it.id)) {
          // EXPAND one level only: reveal this node's DIRECT children but keep
          // every descendant parent collapsed. A top-level 3GPP chapter can hold
          // 1400+ headings — expanding the whole subtree at once froze the UI.
          // Showing just the direct children caps each expand to a few dozen rows.
          _collapsed.delete(it.id);
          const all = host._outlineItems || [];
          const start = all.indexOf(it);
          for (let j = start + 1; j < all.length; j++) {
            if (all[j].rel <= it.rel) break;          // left this subtree
            if (all[j].hasChildren) _collapsed.add(all[j].id);   // keep deeper collapsed
          }
        } else {
          _collapsed.add(it.id);
        }
        tog.textContent = _collapsed.has(it.id) ? '▸' : '▾';
        // #23: INCREMENTAL toggle — update only the affected subtree in the DOM
        // instead of rebuilding every visible row. On expand, insert the rows
        // that just became visible right after this one; on collapse, remove the
        // rows of the collapsed subtree. Unaffected rows are never re-created.
        _applyToggle(host, it, li);
      });
    } else {
      tog.classList.add('is-leaf'); tog.textContent = ''; tog.tabIndex = -1;
    }
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'outline-item outline-h';
    btn.dataset.hid = it.id;
    btn.setAttribute('data-level', String(it.level));
    btn.textContent = it.text;
    btn.title = it.text;
    btn.addEventListener('click', () => {
      const target = it.el && it.el.isConnected ? it.el
        : (docRoot() || document).getElementById(it.id);
      if (target) target.scrollIntoView({ behavior: 'auto', block: 'start' });
      host.querySelectorAll('.outline-item.is-current').forEach(b => b.classList.remove('is-current'));
      btn.classList.add('is-current');
    });
    li.appendChild(tog); li.appendChild(btn);
    return li;
  }

  // #23: apply a single expand/collapse to the DOM incrementally.
  //   collapse → remove the DOM rows belonging to `it`'s subtree.
  //   expand   → build the rows that are NOW visible under `it` (respecting any
  //              still-collapsed descendants) and insert them after `it`'s row.
  // `_collapsed` has already been mutated by the caller to reflect the new
  // state; `li` is the toggled row's element.
  function _applyToggle(host, it, li) {
    const all = host._outlineItems || [];
    const start = all.indexOf(it);
    if (start < 0) { _renderVisibleRows(host); return; }
    if (_collapsed.has(it.id)) {
      // COLLAPSE: remove every DOM row whose model item is a descendant of `it`
      // (rel > it.rel until we leave the subtree).
      let node = li.nextElementSibling;
      for (let j = start + 1; j < all.length; j++) {
        if (all[j].rel <= it.rel) break;
        if (node && node.dataset && node.dataset.hid === all[j].id) {
          const next = node.nextElementSibling;
          node.remove();
          node = next;
        }
      }
      return;
    }
    // EXPAND: gather the now-visible descendants (one level, deeper stay
    // collapsed) and insert them in order right after `li`.
    const toInsert = [];
    const collapsingAt = [];
    for (let j = start + 1; j < all.length; j++) {
      const d = all[j];
      if (d.rel <= it.rel) break;                  // left the subtree
      while (collapsingAt.length && d.rel <= collapsingAt[collapsingAt.length - 1]) collapsingAt.pop();
      if (collapsingAt.length === 0) toInsert.push(d);
      if (d.hasChildren && _collapsed.has(d.id)) collapsingAt.push(d.rel);
    }
    if (!toInsert.length) return;
    const frag = document.createDocumentFragment();
    for (const d of toInsert) frag.appendChild(_buildRow(host, d));
    li.after(frag);
  }

  function refreshOutlineState() {
    el('outline')?.querySelectorAll('.outline-item').forEach(btn => {
      const n = Number(btn.dataset.slide);
      const isCur = n === state.currentSlide;
      btn.classList.toggle('is-current', isCur);
      btn.classList.toggle('is-hidden', hiddenSlides.has(n));
      btn.setAttribute('aria-current', isCur ? 'true' : 'false');
      _fillOutlineMarks(btn.querySelector('.outline-marks'), n);
    });
  }
export { slideTitleFrom, renderOutlineList, refreshOutlineState, jumpToChapter, buildChapterIndex };

