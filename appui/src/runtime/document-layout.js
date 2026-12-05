/* Page-box measurement and fit-to-width for document previewers. */
window.AppUIDocumentLayout = (function () {
  'use strict';
  // A FLOWING document (a wiki/web page, a plain html twin) has no page box: it must keep its natural
  // flow at the pane width - fit-to-width scaling made it one giant clipped "page" (no horizontal
  // scrollbar for a wide table/pre, and blank space below it from the scaled-height estimate).
  var PAGE_LIKE = '.page, [data-page], .docx-page-frame, .pdf-page-frame, .slide, section, svg';
  var _flowCss = false;
  function isFlowing(c) {
    if (!c || !c.matches || (c.getAttribute && c.getAttribute('data-boxed'))) return false;
    try { if (c.matches(PAGE_LIKE)) return false; } catch (e) { return false; }
    // its OWN declared box only (declaredDimensions also peeks into a child, and a wiki thumb has one)
    var st = (c.getAttribute && c.getAttribute('style')) || '';
    return !(/(?:^|;)\s*width\s*:\s*[\d.]+(px|pt)/i.test(st) && /(?:^|;)\s*(min-)?height\s*:\s*[\d.]+(px|pt)/i.test(st));
  }
  function _ensureFlowCss() {
    if (_flowCss || typeof document === 'undefined') return;
    _flowCss = true;
    var st = document.createElement('style');
    st.setAttribute('data-appui', 'document-flow');
    // wide blocks scroll INSIDE themselves (a scrollbar under the table/pre, not 20000px down the page)
    st.textContent =
      '.appui-doc-flow{max-width:100%;box-sizing:border-box;padding:12px 16px;overflow-wrap:break-word}' +
      '.appui-doc-flow table{display:block;max-width:100%;overflow-x:auto}' +
      '.appui-doc-flow pre{max-width:100%;overflow-x:auto;white-space:pre}' +
      '.appui-doc-flow img{max-width:100%;height:auto}';
    (document.head || document.documentElement).appendChild(st);
  }
  function _fitFlowing(ph, c) {
    _ensureFlowCss();
    if (c.classList) c.classList.add('appui-doc-flow');
    c.style.transform = 'none'; c.style.position = 'static'; c.style.margin = '0';
    ph.style.width = '100%'; ph.style.maxWidth = '100%'; ph.style.height = 'auto';
    ph.style.overflowX = 'auto';
  }
  // MediaWiki collapsibles (.mw-collapsible / .mw-collapsed, .mw-customtoggle-X -> #mw-customcollapsible-X)
  // are wired by the wiki's own JavaScript, which a previewer strips. Recreate the [Collapse]/[Expand]
  // toggles on a mounted document root. Idempotent (data-appui-collapsible).
  function wireCollapsibles(root) {
    if (!root || !root.querySelectorAll) return 0;
    var n = 0;
    function parts(el) {
      if (el.tagName === 'TABLE') {
        var rows = [].slice.call(el.rows || []);
        return {head: rows[0] || null, body: rows.slice(1)};
      }
      var content = [].slice.call(el.children).filter(function (k) { return k.classList.contains('mw-collapsible-content'); });
      if (content.length) return {head: null, body: content};
      return {head: null, body: [].slice.call(el.children).filter(function (k) { return !k.classList.contains('mw-collapsible-toggle'); })};
    }
    function setState(el, collapsed, link) {
      parts(el).body.forEach(function (k) { k.style.display = collapsed ? 'none' : ''; });
      el.classList.toggle('mw-collapsed', collapsed);
      if (link) link.textContent = collapsed ? (el.getAttribute('data-expandtext') || 'Expand') : (el.getAttribute('data-collapsetext') || 'Collapse');
    }
    [].forEach.call(root.querySelectorAll('.mw-collapsible'), function (el) {
      if (el.getAttribute('data-appui-collapsible')) return;
      el.setAttribute('data-appui-collapsible', '1');
      var collapsed = el.classList.contains('mw-collapsed');
      var custom = /^mw-customcollapsible-/.test(el.id || '');
      var link = null;
      if (!custom) {
        var tog = document.createElement('span');
        tog.className = 'mw-collapsible-toggle';
        tog.style.cssText = 'float:right;font-weight:normal;font-size:90%;margin-left:8px;user-select:none';
        link = document.createElement('a');
        link.href = '#'; link.setAttribute('role', 'button');
        tog.appendChild(document.createTextNode('['));
        tog.appendChild(link);
        tog.appendChild(document.createTextNode(']'));
        var p = parts(el);
        var cell = p.head && p.head.cells && p.head.cells.length ? p.head.cells[p.head.cells.length - 1] : null;
        if (cell) cell.insertBefore(tog, cell.firstChild);
        else el.insertBefore(tog, el.firstChild);
        link.addEventListener('click', function (ev) {
          ev.preventDefault();
          setState(el, !el.classList.contains('mw-collapsed'), link);
        });
      }
      setState(el, collapsed, link);
      el.__appuiToggleLink = link;
      n++;
    });
    [].forEach.call(root.querySelectorAll('[class*="mw-customtoggle-"]'), function (t) {
      if (t.getAttribute('data-appui-collapsible')) return;
      t.setAttribute('data-appui-collapsible', '1');
      t.style.cursor = 'pointer';
      t.addEventListener('click', function (ev) {
        ev.preventDefault();
        (t.className.match(/mw-customtoggle-([^\s]+)/g) || []).forEach(function (cls) {
          var target = root.querySelector('#mw-customcollapsible-' + cls.slice('mw-customtoggle-'.length));
          if (target) setState(target, !target.classList.contains('mw-collapsed'), null);
        });
      });
    });
    // EXPAND ALL / COLLAPSE ALL: one bar at the top of a document with collapsible sections
    var all = root.querySelectorAll('.mw-collapsible');
    if (all.length && !root.querySelector('.appui-collapse-all')) {
      var bar = document.createElement('div');
      bar.className = 'appui-collapse-all';
      bar.style.cssText = 'display:flex;gap:6px;justify-content:flex-end;margin:0 0 6px;font-size:12px';
      [['Expand all', false], ['Collapse all', true]].forEach(function (spec) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = spec[0];
        b.setAttribute('aria-label', spec[0] + ' collapsible sections');
        b.style.cssText = 'padding:2px 10px;border:1px solid #c8ccd1;border-radius:4px;background:#f8f9fa;color:#202122;cursor:pointer';
        b.addEventListener('click', function () {
          [].forEach.call(root.querySelectorAll('.mw-collapsible'), function (el) { setState(el, spec[1], el.__appuiToggleLink || null); });
        });
        bar.appendChild(b);
      });
      root.insertBefore(bar, root.firstChild);
    }
    return n;
  }
  function fit(ph, c, paneW, preserveDeclaredBox) {
    if (c.__flow || isFlowing(c)) { c.__flow = true; _fitFlowing(ph, c); return; }
    var nw, nh;
    if (c.__natW > 1 && c.__natH > 1) { nw = c.__natW; nh = c.__natH; }
    else {
      // Measure the natural (unscaled) box. When _applyDeclaredBox PINNED an
      // explicit width/height on a dimensionless slide (stream head with no
      // `.page` rule), keep that box (position:relative) so we read the true
      // slide size (e.g. 1280×720) — NOT position:static, which would collapse
      // an absolutely-positioned-only slide back to the pane width (wrong
      // aspect). A page that already has CSS dims is measured the normal way.
      var _pinned = preserveDeclaredBox && !!(c.getAttribute && c.getAttribute('data-boxed'));
      c.style.transform = 'none';
      if (!_pinned) { c.style.position = 'static'; c.style.margin = '0'; }
      else { c.style.position = 'relative'; c.style.margin = '0'; }
      nw = c.offsetWidth || c.getBoundingClientRect().width;
      nh = Math.max(c.offsetHeight || 0, c.scrollHeight || 0) || c.getBoundingClientRect().height;
      if (nw > 1 && nh > 1) { c.__natW = nw; c.__natH = nh; }
    }
    if (nw > 1 && nh > 1) {
      var scale = Math.min(4, paneW / nw);
      c.style.position = 'absolute'; c.style.left = '0'; c.style.top = '0';
      c.style.transformOrigin = 'top left'; c.style.transform = 'scale(' + scale + ')';
      ph.style.width = Math.round(nw * scale) + 'px';
      ph.style.height = Math.round(nh * scale) + 'px';
      ph.style.maxWidth = '100%';
    }
  }

  function declaredDimensions(pg) {
    try {
      var w = 0, h = 0;
      var _len = function (s, prop) {
        var m = s.match(new RegExp('(?:^|;)\\s*' + prop + '\\s*:\\s*([\\d.]+)(px|pt)', 'i'));
        if (!m) return 0;
        var v = parseFloat(m[1]);
        return m[2].toLowerCase() === 'pt' ? v * 96 / 72 : v;
      };
      var st = pg.getAttribute && pg.getAttribute('style') || '';
      w = _len(st, 'width');
      h = _len(st, 'height') || _len(st, 'min-height');  // docx pages use min-height
      if ((!w || !h) && pg.getAttribute) {
        w = w || parseFloat(pg.getAttribute('width') || '0') || 0;
        h = h || parseFloat(pg.getAttribute('height') || '0') || 0;
      }
      // A page may size itself from an inner slide frame; peek one level.
      if ((!w || !h)) {
        var inner = pg.querySelector && pg.querySelector('[style*="width"][style*="height"]');
        if (inner) {
          var is = inner.getAttribute('style') || '';
          if (!w) w = _len(is, 'width');
          if (!h) h = _len(is, 'height');
        }
      }
      return (w > 1 && h > 1) ? { w: w, h: h } : null;
    } catch (e) { return null; }
  }
  return {fit: fit, declaredDimensions: declaredDimensions, isFlowing: isFlowing, wireCollapsibles: wireCollapsibles};
})();
