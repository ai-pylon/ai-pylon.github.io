export function createChapterNavigation({state, el, docRoot, _collapsed, _renderVisibleRows, renderOutlineList}) {
// Build the O(1) chapter index (normalized heading text / bare clause / heading
// name-after-clause → {id, el}) from the rendered doc's headings. Decoupled from
// the Outline UI so ?find= works even when the outline host/tab isn't present
// (the bug: jumpToChapter fell back to a text search and landed on a cross-ref).
// Idempotent + cheap; stashed on state._chapterIndex.
function buildChapterIndex(root) {
  const scope = root || ((typeof docRoot === 'function') ? docRoot() : null) || document;
  const heads = scope ? [...scope.querySelectorAll('h1,h2,h3,h4,h5,h6')] : [];
  const idx = new Map();
  heads.forEach((h, i) => {
    const txt = (h.textContent || '').trim().replace(/\s+/g, ' ');
    if (!txt) return;
    if (h.closest && h.closest('[data-zone="header"],[data-zone="footer"],.doc-header,.doc-footer')) return;
    if (!h.id) h.id = 'sysdoc-h-' + i;
    const low = txt.toLowerCase();
    if (!idx.has(low)) idx.set(low, { id: h.id, el: h });
    // Unnumbered bullet headings ("–\tRadioBearerConfig" — every ASN.1 IE in
    // TS 38.331) are also keyed by the bare name, so ?find=<Name> is plain ASCII.
    const bare = low.replace(/^[\u2013\u2014\u2022-]\s*/, '');
    if (bare !== low && bare && !idx.has(bare)) idx.set(bare, { id: h.id, el: h });
    const cm = txt.match(/^([0-9]+(?:\.[0-9]+)*|[A-Z](?:\.[0-9]+)*)\b/);
    if (cm) {
      const clause = cm[1].toLowerCase();
      if (!idx.has(clause)) idx.set(clause, { id: h.id, el: h });
      const rest = txt.slice(cm[0].length).replace(/^[\s.:\u00a0\t)-]+/, '').trim().toLowerCase();
      if (rest && !idx.has(rest)) idx.set(rest, { id: h.id, el: h });
    }
  });
  try { state._chapterIndex = idx; } catch (e) { /* ignore */ }
  return idx;
}

// #25: O(1) chapter jump for a ?find=<clause|heading text> deep-link. Consults
// the precomputed chapter index (built by renderHeadingOutline/buildChapterIndex)
// and, on a hit, scrolls that heading into view directly — no full-document text
// scan. Returns true on a hit (caller then SKIPS runSearch), false otherwise.
function jumpToChapter(want) {
  const q = String(want || '').trim().toLowerCase();
  if (!q) return false;
  let idx = state._chapterIndex;
  // Build on demand if the outline hasn't (e.g. the outline host/tab wasn't
  // present at render) — so a ?find= jump never silently falls back to a text
  // scan just because the sidebar wasn't rendered.
  if (!idx || !idx.size) idx = buildChapterIndex(null);
  if (!idx || !idx.size) return false;
  let hit = idx.get(q);
  if (!hit) {
    // The index may predate the end of a STREAMED render (the outline builds it
    // early, before later chapters exist) — rebuild once against the full doc.
    const fresh = buildChapterIndex(null);
    if (fresh && fresh.size > idx.size) { idx = fresh; hit = idx.get(q); }
  }
  if (!hit) {
    // Try the leading clause token of the query (e.g. "6.3.1 Foo" → "6.3.1").
    const m = q.match(/^([0-9]+(?:\.[0-9]+)*|[a-z](?:\.[0-9]+)*)\b/);
    if (m) hit = idx.get(m[1]);
  }
  if (!hit) return false;
  const root = (typeof docRoot === 'function') ? docRoot() : null;
  const target = (hit.el && hit.el.isConnected)
    ? hit.el : (root || document).getElementById(hit.id);
  if (!target) return false;
  // EXPAND the outline to reveal + highlight this chapter so the user can SEE
  // where they landed in the chapter tree (not just a scrolled document).
  try { _revealOutlineChapter(hit.id); } catch (e) { /* outline optional */ }
  // Scroll to the heading. The combined doc uses content-visibility:auto on
  // page-frames, so frames above the target lay out LAZILY — the first
  // scrollIntoView uses the estimated contain-intrinsic-size and can land off
  // (e.g. near a later chapter). RE-ASSERT the scroll across a few frames as the
  // real heights settle, so the heading ends up correctly at the top.
  const doScroll = () => {
    try { target.scrollIntoView({ behavior: 'auto', block: 'start' }); } catch (e) { /* ignore */ }
  };
  doScroll();
  let tries = 0;
  const settle = () => {
    doScroll();
    if (++tries < 6) requestAnimationFrame(settle);
  };
  requestAnimationFrame(settle);
  // Also re-assert once more after layout likely finished (large doc).
  setTimeout(doScroll, 150);
  setTimeout(doScroll, 500);
  return true;
}

// Expand the Outline sidebar to REVEAL the chapter with heading id `hid`:
// un-collapse all its ANCESTORS, re-render the visible rows, then scroll the
// row into view + mark it current. The outline model (`host._outlineItems`) is
// a FLAT list with a per-item `rel` depth, so ancestors of an item are the
// nearest preceding items with a strictly smaller `rel` at each level up.
function _revealOutlineChapter(hid) {
  const host = el('outline');
  if (!host) return;
  // Build the index on the outline model if the outline hasn't rendered yet
  // (e.g. the tab wasn't active) — render it now so there's a tree to reveal.
  if (!host._outlineItems) { try { renderOutlineList(); } catch (e) {} }
  const items = host._outlineItems || [];
  if (!items.length) return;
  const idx = items.findIndex(it => it.id === hid);
  if (idx < 0) return;
  // Walk BACK from the target, collecting the ancestor at each shallower depth,
  // and UN-collapse each so the target becomes visible.
  let needRel = items[idx].rel;
  for (let j = idx - 1; j >= 0 && needRel > 0; j--) {
    if (items[j].rel < needRel) {
      _collapsed.delete(items[j].id);   // reveal this ancestor's children
      needRel = items[j].rel;
    }
  }
  _renderVisibleRows(host);
  // After the (possibly chunked) re-render, scroll the target row into view and
  // mark it current. Defer so the row exists in the DOM.
  const highlight = () => {
    const rowBtn = host.querySelector('.outline-item[data-hid="' + (window.CSS && CSS.escape ? CSS.escape(hid) : hid) + '"]');
    if (!rowBtn) return false;
    host.querySelectorAll('.outline-item.is-current').forEach(b => b.classList.remove('is-current'));
    rowBtn.classList.add('is-current');
    try { rowBtn.scrollIntoView({ behavior: 'auto', block: 'center' }); } catch (e) { /* ignore */ }
    return true;
  };
  if (!highlight()) {
    // chunked build still in flight — retry a few frames.
    let tries = 0;
    const retry = () => { if (highlight() || ++tries > 8) return; requestAnimationFrame(retry); };
    requestAnimationFrame(retry);
  }
}



return {buildChapterIndex, jumpToChapter};
}
