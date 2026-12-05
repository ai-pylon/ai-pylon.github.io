import { state } from './state.js';

// --- In-page document render (no iframe) --------------------------------
  // The converted document renders directly in the page inside #doc-surface,
  // but inside a SHADOW ROOT for complete, native style isolation. Two
  // protections the old sandboxed iframe provided are preserved:
  //   1. SCRIPTS ARE STRIPPED — remove <script>, inline on* handlers, and
  //      javascript: URLs before injecting, so untrusted converted content
  //      cannot execute in our origin.
  //   2. STYLES CANNOT LEAK — a shadow root scopes the deck's CSS natively, so
  //      its `body`/`*`/`@media`/`.page` rules apply ONLY to the document and
  //      never paint the viewer chrome (hand-rolled selector scoping couldn't
  //      handle @media/universal rules — that caused the chrome to darken).
     // the ShadowRoot holding the rendered document
    // the full converted HTML (for Export ZIP / bundle save)
  function docRoot() { return state.docShadow; }

  // The converter's image-dedup pass (image_dedup.py) replaces repeated base64
  // data-URIs with `data:sysdoc-dedup;<id>` placeholders and injects a manifest
  // (`window.__sysdocDedup`) plus a rehydration <script> that restores them on
  // load. Because this viewer STRIPS scripts, that rehydration never runs and
  // every deduped (repeated) image would be blank. So we rehydrate ourselves:
  // read the manifest out of the script text, then rewrite the placeholders in
  // src/href/xlink:href/style back to the real data URIs — before scripts are
  // removed. No script execution is involved.
  function rehydrateDedup(doc) {
    let manifest = null;
    for (const script of doc.querySelectorAll('script')) {
      const text = script.textContent || '';
      const hit = text.match(/window\.__sysdocDedup\s*=\s*(\{[\s\S]*?\})\s*;/);
      if (hit) {
        try { manifest = JSON.parse(hit[1]); } catch (e) { /* malformed manifest */ }
        break;
      }
    }
    if (!manifest || !Object.keys(manifest).length) { state.dedup = null; return; }
    // Lazy mode (IMPROVEMENTS #11): the converter deferred EVERY large image
    // (not just repeats) and set __sysdocDedupLazy=1. Don't hydrate eagerly —
    // stash the manifest so hydrateOnScroll() can restore per-slide as it enters
    // the viewport (wired after the nodes are in the shadow root). Legacy/repeat
    // decks (no lazy flag) keep hydrating up front, unchanged.
    const lazy = /window\.__sysdocDedupLazy\s*=\s*1/.test(
      [...doc.querySelectorAll('script')].map(s => s.textContent || '').join(''));
    if (lazy) { state.dedup = { manifest, lazy: true }; return; }
    state.dedup = { manifest, lazy: false };
    const resolve = id => manifest[id] || null;
    const PREFIX = 'data:sysdoc-dedup;';
    // --- New form (current converter): the dedup pass moves the placeholder OUT
    // of the loading attribute into a data-* attribute (data-sysdoc-dedup-src/
    // -href/-xlink-href/-style) so the browser doesn't try to fetch it before the
    // (stripped-here) rehydration script runs. Restore the real attribute from
    // the manifest ourselves, since our script-strip means that script won't run.
    doc.querySelectorAll('[data-sysdoc-dedup-src]').forEach(node => {
      const real = resolve(node.getAttribute('data-sysdoc-dedup-src'));
      if (real) { node.setAttribute('src', real); node.removeAttribute('data-sysdoc-dedup-src'); }
    });
    doc.querySelectorAll('[data-sysdoc-dedup-href]').forEach(node => {
      const real = resolve(node.getAttribute('data-sysdoc-dedup-href'));
      if (real) { node.setAttribute('href', real); node.removeAttribute('data-sysdoc-dedup-href'); }
    });
    doc.querySelectorAll('[data-sysdoc-dedup-xlink-href]').forEach(node => {
      const real = resolve(node.getAttribute('data-sysdoc-dedup-xlink-href'));
      if (real) { node.setAttribute('xlink:href', real); node.removeAttribute('data-sysdoc-dedup-xlink-href'); }
    });
    doc.querySelectorAll('[data-sysdoc-dedup-style]').forEach(node => {
      const raw = node.getAttribute('data-sysdoc-dedup-style');
      node.setAttribute('style', raw.replace(
        /data:sysdoc-dedup;([A-Za-z0-9_]+)/g, (m, id) => resolve(id) || m));
      node.removeAttribute('data-sysdoc-dedup-style');
    });
    // --- Legacy form (older artifacts): the placeholder stayed inline in the
    // src/href/xlink:href/style value. Keep restoring it for back-compat.
    ['src', 'href', 'xlink:href'].forEach(attr => {
      doc.querySelectorAll(`[${attr.replace(':', '\\:')}^="${PREFIX}"]`).forEach(node => {
        const real = resolve(node.getAttribute(attr).slice(PREFIX.length));
        if (real) node.setAttribute(attr, real);
      });
    });
    doc.querySelectorAll('[style*="' + PREFIX + '"]').forEach(node => {
      node.setAttribute('style', node.getAttribute('style').replace(
        /data:sysdoc-dedup;([A-Za-z0-9_]+)/g, (m, id) => resolve(id) || m));
    });
  }

  // Strip scripts / inline handlers / javascript: URLs from a parsed document
  // (mutates in place). Returns the same document.
  function sanitizeDoc(doc) {
    rehydrateDedup(doc);   // restore deduped images BEFORE removing scripts
    doc.querySelectorAll('script, noscript, template').forEach(n => n.remove());
    doc.querySelectorAll('*').forEach(node => {
      [...node.attributes].forEach(attr => {
        const name = attr.name.toLowerCase();
        const val = (attr.value || '').trim().toLowerCase();
        if (name.startsWith('on')) node.removeAttribute(attr.name);
        else if ((name === 'href' || name === 'src' || name === 'xlink:href')
                 && val.startsWith('javascript:')) node.removeAttribute(attr.name);
      });
    });
    return doc;
  }
  // Viewport-gated hydration for lazy decks (IMPROVEMENTS #11). Called AFTER the
  // deck nodes are inside the shadow root (so getBoundingClientRect / observers
  // see real geometry). Restores each slide's data-sysdoc-dedup-* placeholders
  // from the stashed manifest when the slide scrolls near the viewport. Eager
  // fallback when IntersectionObserver is unavailable, or for non-lazy decks
  // that still carry placeholders (defensive).
  function hydrateOnScroll(shadow) {
    const d = state.dedup;
    if (!shadow || !d || !d.manifest) return;
    const manifest = d.manifest;
    const resolve = id => manifest[id] || null;
    const SEL = '[data-sysdoc-dedup-src],[data-sysdoc-dedup-href],'
      + '[data-sysdoc-dedup-xlink-href],[data-sysdoc-dedup-style]';
    function hydrate(node) {
      if (node.hasAttribute('data-sysdoc-dedup-src')) {
        const v = resolve(node.getAttribute('data-sysdoc-dedup-src'));
        if (v) node.setAttribute('src', v); node.removeAttribute('data-sysdoc-dedup-src');
      }
      if (node.hasAttribute('data-sysdoc-dedup-href')) {
        const v = resolve(node.getAttribute('data-sysdoc-dedup-href'));
        if (v) node.setAttribute('href', v); node.removeAttribute('data-sysdoc-dedup-href');
      }
      if (node.hasAttribute('data-sysdoc-dedup-xlink-href')) {
        const v = resolve(node.getAttribute('data-sysdoc-dedup-xlink-href'));
        if (v) node.setAttribute('xlink:href', v); node.removeAttribute('data-sysdoc-dedup-xlink-href');
      }
      if (node.hasAttribute('data-sysdoc-dedup-style')) {
        node.setAttribute('style', node.getAttribute('data-sysdoc-dedup-style').replace(
          /data:sysdoc-dedup;([A-Za-z0-9_]+)/g, (m, id) => resolve(id) || m));
        node.removeAttribute('data-sysdoc-dedup-style');
      }
    }
    const nodes = [...shadow.querySelectorAll(SEL)];
    if (!nodes.length) return;
    if (!('IntersectionObserver' in window)) { nodes.forEach(hydrate); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach(en => {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        (en.target.matches(SEL) ? [en.target] : [...en.target.querySelectorAll(SEL)]).forEach(hydrate);
      });
    }, { root: null, rootMargin: '400px 0px' });
    // Observe each slide (.page) that holds a placeholder, else the node itself.
    const seen = new Set();
    nodes.forEach(n => { const p = n.closest('.page') || n; if (!seen.has(p)) { seen.add(p); io.observe(p); } });
    state.dedupObserver?.disconnect();
    state.dedupObserver = io;
  }
export { docRoot, sanitizeDoc, hydrateOnScroll };

