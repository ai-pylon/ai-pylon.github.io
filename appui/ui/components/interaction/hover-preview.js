/** AppUIHoverPreview — lazy image previews for delegated hover/focus targets.
 * create({host, selector, load: async element => ({src, alt}), signal?, delay?}).
 */
window.AppUIHoverPreview = (() => {
  let nextId = 0;
  function create({host, selector, load, signal, delay = 150}) {
    const owner = AppUILifecycle.createScope();
    const box = document.createElement('div');
    box.id = 'appui-hover-preview-' + (++nextId); box.setAttribute('role', 'tooltip'); box.hidden = true;
    box.style.cssText = 'position:fixed;z-index:100000;pointer-events:none;max-width:240px;padding:6px;background:var(--bg-elevated,#222);color:var(--text-primary,#fff);border:1px solid var(--border,#666);border-radius:6px';
    document.body.append(box);
    let anchor = null, timer = null, generation = 0;
    function position() {
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      box.style.left = Math.max(8, Math.min(rect.left, innerWidth - box.offsetWidth - 8)) + 'px';
      box.style.top = Math.max(8, rect.bottom + box.offsetHeight + 8 < innerHeight ? rect.bottom + 8 : rect.top - box.offsetHeight - 8) + 'px';
    }
    function hide() {
      generation++; clearTimeout(timer); timer = null;
      if (anchor) {
        const ids = (anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== box.id);
        if (ids.length) anchor.setAttribute('aria-describedby', ids.join(' ')); else anchor.removeAttribute('aria-describedby');
      }
      anchor = null; box.hidden = true; box.replaceChildren();
    }
    function show(element) {
      if (element === anchor || owner.destroyed) return;
      hide(); anchor = element;
      const token = generation;
      timer = setTimeout(async () => {
        if (owner.destroyed || generation !== token) return;
        if (!element.isConnected) { hide(); return; }
        box.textContent = 'Loading preview...'; box.hidden = false; position();
        element.setAttribute('aria-describedby', [element.getAttribute('aria-describedby'), box.id].filter(Boolean).join(' '));
        try {
          const result = await load(element);
          if (owner.destroyed || generation !== token) return;
          if (!element.isConnected) { hide(); return; }
          if (!result?.src || !/^(data:image\/(jpeg|png|webp);base64,|blob:|https?:\/\/|\/)/i.test(result.src)) throw new Error('Preview unavailable');
          const image = document.createElement('img'); image.alt = result.alt || 'Image preview';
          image.style.cssText = 'display:block;max-width:228px;max-height:150px';
          image.onload = position; image.src = result.src; box.replaceChildren(image); position();
        } catch (_error) { if (generation === token && !owner.destroyed) { box.textContent = 'Preview unavailable'; position(); } }
      }, delay);
    }
    const target = event => { const node = event.target.closest?.(selector); return node && host.contains(node) ? node : null; };
    owner.listen(host, 'mouseover', event => { const node = target(event); if (node) show(node); });
    owner.listen(host, 'focusin', event => { const node = target(event); if (node) show(node); });
    owner.listen(host, 'mouseout', event => { if (anchor && !anchor.contains(event.relatedTarget) && document.activeElement !== anchor) hide(); });
    owner.listen(host, 'focusout', event => { if (anchor && !anchor.contains(event.relatedTarget)) hide(); });
    owner.listen(document, 'keydown', event => { if (event.key === 'Escape') hide(); });
    owner.listen(window, 'resize', hide);
    owner.listen(document, 'scroll', hide, true);
    const observer = new MutationObserver(() => { if (anchor && !host.contains(anchor)) hide(); });
    observer.observe(host, {childList: true, subtree: true}); owner.add(() => observer.disconnect());
    owner.add(() => { hide(); box.remove(); });
    if (signal) { owner.listen(signal, 'abort', () => owner.destroy(), {once: true}); if (signal.aborted) owner.destroy(); }
    return {destroy: () => owner.destroy(), hide};
  }
  return {create};
})();
