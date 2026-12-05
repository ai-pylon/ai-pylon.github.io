/* AppUIOverflowBar: a one-row bar of buttons that never scrolls sideways - the buttons that do not fit move into a "⋯" menu.

   AppUIOverflowBar.attach(bar, {label?, keep?})  -> {update(), destroy()}
     bar    a flex row element (its direct children are the items)
     keep   CSS selector of children that always stay visible (default '[data-keep]'); the bar's last child that is a
            spacer (no size) is ignored
   Items are hidden from the END (skipping `keep` ones) until the row fits; the "⋯" button lists them by their title /
   aria-label / text, and choosing one clicks the original element (so handlers, state and focus stay the original's).
   Re-measured on resize (ResizeObserver) and when children change (MutationObserver). */
(function () {
  'use strict';
  if (window.AppUIOverflowBar) return;

  var STYLE_ID = 'appui-overflow-bar-style';
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.aob-more{flex:0 0 auto}' +
      '.aob-pop{position:fixed;z-index:10050;min-width:180px;max-width:320px;max-height:60vh;overflow:auto;padding:4px;' +
      'background:var(--bg-elevated,#fff);color:var(--text-primary,#222);border:1px solid var(--border,#ccc);border-radius:6px;' +
      'box-shadow:0 6px 24px rgba(0,0,0,.18)}' +
      '.aob-pop button{display:flex;gap:8px;align-items:center;width:100%;text-align:left;background:none;border:0;padding:6px 10px;' +
      'border-radius:4px;color:inherit;font:inherit;font-size:13px;cursor:pointer}' +
      '.aob-pop button:hover,.aob-pop button:focus{background:var(--bg-hover,rgba(0,0,0,.06));outline:none}' +
      '.aob-pop .aob-ico{width:18px;text-align:center;flex:0 0 auto}';
    document.head.appendChild(st);
  }

  function labelOf(el) {
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function attach(bar, opts) {
    opts = opts || {};
    ensureStyle();
    var keepSel = opts.keep || '[data-keep]';
    var hidden = [];
    var pop = null;
    var busy = false;
    var more = document.createElement('button');
    more.type = 'button';
    more.className = (opts.moreClass || (bar.firstElementChild && bar.firstElementChild.className) || 'btn sm') + ' aob-more';
    more.textContent = '\u22EF';
    more.title = opts.label || 'More';
    more.setAttribute('aria-label', opts.label || 'More');
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('data-aob', '1');
    more.style.display = 'none';
    bar.appendChild(more);
    bar.style.overflowX = 'hidden';

    function items() {
      return Array.prototype.filter.call(bar.children, function (c) { return c !== more && c.getAttribute('data-aob') !== '1'; });
    }
    function fits() { return bar.scrollWidth <= bar.clientWidth + 1; }

    function update() {
      if (busy) return;
      busy = true;
      try {
        closePop();
        hidden.forEach(function (c) { c.style.display = c.__aobDisplay || ''; });
        hidden = [];
        more.style.display = 'none';
        if (fits()) return;
        more.style.display = '';
        var cand = items().filter(function (c) {
          if (c.matches && c.matches(keepSel)) return false;
          if (getComputedStyle(c).display === 'none') return false;
          var r = c.getBoundingClientRect();
          return r.width > 0;
        });
        // keep the 'more' button right after the last visible item
        for (var i = cand.length - 1; i >= 0 && !fits(); i--) {
          var c = cand[i];
          c.__aobDisplay = c.style.display;
          c.style.display = 'none';
          hidden.unshift(c);
        }
        if (!hidden.length) more.style.display = 'none';
        else {
          var last = null;
          items().forEach(function (c) { if (c.style.display !== 'none' && !(c.matches && c.matches(keepSel))) last = c; });
          var firstKeepAfter = last ? last.nextElementSibling : bar.firstElementChild;
          if (firstKeepAfter !== more) bar.insertBefore(more, firstKeepAfter);
        }
      } finally {
        busy = false;
      }
    }

    function closePop() {
      if (pop) { pop.remove(); pop = null; document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true); }
      more.setAttribute('aria-expanded', 'false');
    }
    function outside(ev) { if (pop && !pop.contains(ev.target) && ev.target !== more) closePop(); }
    function onKey(ev) { if (ev.key === 'Escape') { closePop(); more.focus(); } }

    more.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (pop) { closePop(); return; }
      pop = document.createElement('div');
      pop.className = 'aob-pop';
      pop.setAttribute('role', 'menu');
      hidden.forEach(function (c) {
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        var ico = (c.textContent || '').trim();
        var lab = labelOf(c);
        var icon = document.createElement('span');
        icon.className = 'aob-ico';
        icon.textContent = ico.length <= 2 ? ico : '';
        var text = document.createElement('span');
        text.textContent = lab || ico || '(item)';
        b.appendChild(icon);
        b.appendChild(text);
        if (c.disabled) b.disabled = true;
        b.addEventListener('click', function () { closePop(); c.click(); });
        pop.appendChild(b);
      });
      document.body.appendChild(pop);
      var r = more.getBoundingClientRect();
      var w = pop.offsetWidth;
      pop.style.top = Math.round(r.bottom + 4) + 'px';
      pop.style.left = Math.round(Math.max(4, Math.min(window.innerWidth - w - 4, r.right - w))) + 'px';
      more.setAttribute('aria-expanded', 'true');
      document.addEventListener('mousedown', outside, true);
      document.addEventListener('keydown', onKey, true);
      var first = pop.querySelector('button');
      if (first) first.focus();
    });

    // re-measure on the NEXT frame: changing the layout inside a ResizeObserver callback makes the browser report
    // "ResizeObserver loop completed with undelivered notifications"
    var raf = 0;
    function schedule() {
      if (raf) return;
      raf = (window.requestAnimationFrame || setTimeout)(function () { raf = 0; update(); });
    }
    var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () { schedule(); }) : null;
    if (ro) ro.observe(bar);
    var mo = new MutationObserver(function (muts) {
      if (busy) return;
      if (muts.some(function (m) { return m.type === 'childList' || m.attributeName === 'hidden'; })) schedule();
    });
    // children added / removed, and an item shown or hidden by its owner (the `hidden` attribute; our own collapse uses
    // inline display, which is not observed, so it cannot loop)
    mo.observe(bar, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']});
    update();
    return {
      update: update,
      destroy: function () {
        if (raf) (window.cancelAnimationFrame || clearTimeout)(raf);
        if (ro) ro.disconnect();
        mo.disconnect();
        closePop();
        hidden.forEach(function (c) { c.style.display = c.__aobDisplay || ''; });
        more.remove();
      },
      hidden: function () { return hidden.slice(); },
    };
  }

  window.AppUIOverflowBar = {attach: attach};
})();
