/* Windowed tree levels: a level with thousands of siblings renders only the rows near the viewport.
 *
 * Opt-in (AppUITree opts.virtualLevels). The tree nests rows (a folder's children live in its own
 * `.tree-children`), so only a FLAT level can be windowed - AppUIVirtualScroll replaces the level's DOM with the
 * rows of the current window plus two spacers. Rules that keep the tree correct:
 *   - a level is windowed only when it has opts.virtualThreshold (500) or more nodes and none of them is open
 *     or carries inline children (every row has the same height);
 *   - a row of a windowed level that is EXPANDED turns the level back into a plain one (its subtree changes the
 *     row heights, and a window re-render would drop the open subtree) - `devirtualize`, same scroll position;
 *   - programmatic navigation (expandTo / setActive of a row that is not rendered) and optimistic row
 *     inserts/removals also turn the levels back into plain ones (`devirtualizeAll`).
 * The scroll container is the nearest scrolling ancestor; its scrollTop is translated to the level's own offset.
 */
window.AppUITreeVirtual = (() => {
  const DEFAULT_THRESHOLD = 500;
  const FALLBACK_ROW_H = 24;

  function scrollParent(el, stop) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if (oy === 'auto' || oy === 'scroll') return p;
      if (p === stop) break;
    }
    return null;
  }

  function create({ container, opts, buildNode, isExpanded }) {
    const levels = new Set();
    const enabled = () => !!opts.virtualLevels && typeof window.AppUIVirtualScroll !== 'undefined';
    const threshold = () => Math.max(2, Number(opts.virtualThreshold) || DEFAULT_THRESHOLD);

    function eligible(nodes) {
      if (!enabled() || !nodes || nodes.length < threshold()) return false;
      return !nodes.some(n => isExpanded(n.path) || (n.children && n.children.length));
    }

    // release the levels that left the document. A level mounted during a (re)build is still in a DETACHED fragment
    // while its sibling levels are mounted: it is released only once it was connected and then went away (or it
    // never got connected within a grace period - an abandoned build).
    function purge() {
      const now = Date.now();
      levels.forEach(el => {
        const lv = el.__vlevel;
        if (el.isConnected) { if (lv) lv.seen = true; return; }
        if (!lv || lv.seen || now - lv.born > 5000) release(el);
      });
    }

    function release(el) {
      const lv = el && el.__vlevel;
      if (!lv) return false;
      try { lv.ro && lv.ro.disconnect(); } catch (_) {}
      try { lv.vs.destroy(); } catch (_) {}
      delete el.__vlevel;
      delete el.dataset.virtual;
      levels.delete(el);
      return true;
    }

    // Window `nodes` into `levelEl`. Returns false (nothing done) when the level is not eligible / no scroller.
    function mount(levelEl, nodes, depthFor) {
      purge();
      release(levelEl);
      if (!eligible(nodes)) return false;
      // the level is still detached while the tree builds, so its ancestors cannot be measured yet: the tree's own
      // container is the scroller when it scrolls itself, else the nearest scrolling ancestor above it
      const ownOy = getComputedStyle(container).overflowY;
      const scroller = scrollParent(levelEl, container.parentElement)
        || ((ownOy === 'auto' || ownOy === 'scroll') ? container : scrollParent(container, null));
      if (!scroller) return false;
      // row height: measure the first row once (every level row is the same height)
      let rowH = FALLBACK_ROW_H;
      try {
        const probe = buildNode(nodes[0], depthFor(nodes[0]), false);
        levelEl.appendChild(probe);
        rowH = (probe.offsetHeight || FALLBACK_ROW_H);
        levelEl.removeChild(probe);
      } catch (_) {}
      const offset = () => levelEl.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      const proxy = {
        get scrollTop() { return Math.max(0, scroller.scrollTop - offset()); },
        set scrollTop(v) { scroller.scrollTop = v + offset(); },
        get clientHeight() { return scroller.clientHeight; },
        addEventListener: (...a) => scroller.addEventListener(...a),
        removeEventListener: (...a) => scroller.removeEventListener(...a),
      };
      const vs = window.AppUIVirtualScroll.create({
        container: proxy, content: levelEl, rowHeight: rowH, buffer: 30, threshold: 1, layout: 'list',
        renderRow: (node) => buildNode(node, depthFor(node), false),
      });
      let ro = null;
      try { if (window.ResizeObserver) { ro = new ResizeObserver(() => { try { vs.refresh(); } catch (_) {} }); ro.observe(scroller); } } catch (_) {}
      levelEl.__vlevel = { vs, nodes, index: new Map(nodes.map((n,i) => [n.path,i])), depthFor, rowH, scroller, ro, born: Date.now(), seen: levelEl.isConnected };
      levels.add(levelEl);
      levelEl.dataset.virtual = String(nodes.length);
      vs.setItems(nodes);
      return true;
    }

    // Turn a windowed level back into a plain one (all rows), keeping the scroll position.
    function devirtualize(levelEl) {
      const lv = levelEl && levelEl.__vlevel;
      if (!lv) return false;
      const top = lv.scroller.scrollTop;
      release(levelEl);
      delete levelEl.dataset.virtual;
      const frag = document.createDocumentFragment();
      for (const n of lv.nodes) frag.appendChild(buildNode(n, lv.depthFor(n), false));
      levelEl.replaceChildren(frag);
      lv.scroller.scrollTop = top;
      return true;
    }

    function devirtualizeAll() {
      let any = false;
      Array.from(levels).forEach(el => { if (devirtualize(el)) any = true; });
      return any;
    }
    function reveal(path) {
      for (const el of levels) {
        const lv = el.__vlevel;
        const index = lv?.index.get(path);
        if (index != null) { lv.vs.scrollToIndex(index, {align: 'nearest'}); return true; }
      }
      return false;
    }

    // the windowed level that contains `el` (el is a descendant of its levelEl), else null
    function levelOf(el) {
      for (let p = el; p && p !== container.parentElement; p = p.parentElement) {
        if (p.__vlevel) return p;
      }
      return null;
    }

    return { mount, release, devirtualize, devirtualizeAll, reveal, levelOf, purge, count: () => levels.size,
             releaseAll: () => Array.from(levels).forEach(release) };
  }
  return { create };
})();
