/* Sidebar drawers for narrow screens + left/right sidebar toggles at the status bar's right.
 *
 * Shared by the AppUI shell (responsive.js) and portable pages whose own shim lays out #app-left / #app-right
 * (knowledge/workspace appends this file to its appui-shim.js). The host keeps its drawer LAYOUT CSS (where an open
 * drawer sits); this component owns the behaviour and the controls:
 *   - narrow mode: matchMedia(query) toggles classes.compact on <body>;
 *   - drawers: classes.leftOpen / classes.rightOpen on <body>; a backdrop, Esc, and edge swipes open/close them;
 *   - toggles: two buttons (◧ ◨) appended to statusHost (every screen size) - or, without a status bar, a floating
 *     rail shown in narrow mode only (classes.hasRail on <body> lets the host keep content clear of it);
 *   - each button shows only while its sidebar has content (watched, so sidebars added later count) and reports
 *     aria-pressed for whether that side is showing.
 *
 * AppUISidebarDrawers.create({main, left, right, statusHost, query, classes, toggles, onOpen, onCompactChange,
 *                             backdropZ, railZ, labels}) -> {rail, refresh, open, close, toggleDrawer, isOpen,
 *                                                            active, destroy}
 */
window.AppUISidebarDrawers = window.AppUISidebarDrawers || (function () {
  'use strict';
  var STYLE_ID = 'appui-sidebar-drawers-style';
  var CSS = [
    '.ai-app-sidebar-rail { display: flex; position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%);',
    '  gap: 4px; padding: 4px; border: 1px solid var(--border, var(--shell-border, #8886)); border-radius: 8px;',
    '  background: var(--bg-secondary, var(--shell-chrome, #f3f3f3)); box-shadow: 0 2px 8px rgba(0, 0, 0, .2); }',
    '.ai-app-sidebar-rail button { border: 0; border-radius: 5px; padding: 6px 12px; font: inherit; cursor: pointer;',
    '  color: inherit; background: var(--bg-active, transparent); }',
    '.ai-status-sidebars { display: inline-flex; gap: 2px; order: 99; margin-left: 4px; }',
    '.ai-status-sidebars button { font: inherit; line-height: 1; padding: 2px 6px; border: 1px solid transparent;',
    '  border-radius: 4px; background: transparent; color: inherit; cursor: pointer; opacity: .65; }',
    '.ai-status-sidebars button[aria-pressed="true"] { opacity: 1; border-color: var(--border-color, var(--shell-border, #80808066)); }',
    '.ai-status-sidebars button:hover { opacity: 1; }',
    '.ai-app-sidebar-rail[hidden], .ai-status-sidebars[hidden], .ai-app-sidebar-rail button[hidden],',
    '.ai-status-sidebars button[hidden], .ai-app-sidebar-backdrop[hidden] { display: none !important; }',
    '.ai-app-sidebar-backdrop { position: absolute; inset: 0; background: rgba(0, 0, 0, .3); }',
  ].join('\n');
  var EDGE = 28, MIN_DX = 60, MAX_MS = 800;

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  function create(o) {
    o = o || {};
    var main = o.main, left = o.left, right = o.right;
    if (!main || !(left || right)) return null;
    ensureStyles();
    var body = document.body;
    var cls = Object.assign({compact: 'ai-app-compact', leftOpen: 'ai-app-compact-left-open',
                             rightOpen: 'ai-app-compact-right-open', hasRail: 'ai-app-has-rail'}, o.classes || {});
    var toggles = o.toggles || {};
    var el = function (side) { return side === 'left' ? left : right; };
    var active = function () { return body.classList.contains(cls.compact); };
    var isOpen = function (side) { return body.classList.contains(side === 'left' ? cls.leftOpen : cls.rightOpen); };
    var has = function (side) { var e = el(side); return !!(e && e.childElementCount); };
    var refresh = function () {};

    function close() { body.classList.remove(cls.leftOpen, cls.rightOpen); refresh(); }
    function open(side) {
      if (!has(side)) return;
      body.classList.remove(side === 'left' ? cls.rightOpen : cls.leftOpen);
      body.classList.add(side === 'left' ? cls.leftOpen : cls.rightOpen);
      if (typeof o.onOpen === 'function') { try { o.onOpen(el(side), side); } catch (e) { /* host hook */ } }
      refresh();
    }
    function toggleDrawer(side) { if (isOpen(side)) close(); else open(side); }
    function shown(side) {
      var e = el(side);
      if (!e) return false;
      if (active()) return isOpen(side);
      var r = e.getBoundingClientRect();
      return !e.classList.contains('ai-app-hidden') && getComputedStyle(e).display !== 'none' && r.width > 1;
    }

    // controls: in the status bar when there is one, else a floating rail (narrow mode only)
    var inStatus = !!o.statusHost;
    var labels = Object.assign(inStatus ? {left: '◧', right: '◨'} : {left: 'Left', right: 'Right'}, o.labels || {});
    var rail = document.createElement('div');
    rail.className = inStatus ? 'ai-status-sidebars' : 'ai-app-sidebar-rail';
    rail.dataset.appuiOwned = 'true';
    rail.setAttribute('aria-label', 'Sidebar controls');
    if (!inStatus) rail.style.zIndex = String(o.railZ || 11);
    var buttons = {};
    ['left', 'right'].forEach(function (side) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = labels[side];
      b.title = 'Toggle the ' + side + ' sidebar';
      b.setAttribute('aria-label', side === 'left' ? 'Left' : 'Right');
      b.addEventListener('click', function () {
        if (typeof toggles[side] === 'function') toggles[side](); else if (active()) toggleDrawer(side);
        refresh();
      });
      buttons[side] = b;
      rail.appendChild(b);
    });
    (inStatus ? o.statusHost : main).appendChild(rail);

    var backdrop = document.createElement('div');
    backdrop.className = 'ai-app-sidebar-backdrop';
    backdrop.dataset.appuiOwned = 'true';
    backdrop.style.zIndex = String(o.backdropZ || 9);
    backdrop.hidden = true;
    backdrop.addEventListener('click', close);
    main.appendChild(backdrop);

    refresh = function () {
      ['left', 'right'].forEach(function (side) {
        buttons[side].hidden = !has(side);
        buttons[side].setAttribute('aria-pressed', String(shown(side)));
      });
      var any = !(buttons.left.hidden && buttons.right.hidden);
      rail.hidden = !any || (!inStatus && !active());
      body.classList.toggle(cls.hasRail, !inStatus && any && active());
      backdrop.hidden = !(active() && (isOpen('left') || isOpen('right')));
    };

    var mq = window.matchMedia ? window.matchMedia(o.query || '(max-width: 850px)') : null;
    var onMedia = function () {
      var m = !!(mq && mq.matches);
      body.classList.toggle(cls.compact, m);
      if (!m) body.classList.remove(cls.leftOpen, cls.rightOpen);
      if (typeof o.onCompactChange === 'function') { try { o.onCompactChange(m); } catch (e) { /* host hook */ } }
      refresh();
    };
    if (mq) { if (mq.addEventListener) mq.addEventListener('change', onMedia); else if (mq.addListener) mq.addListener(onMedia); }
    onMedia();

    var onKey = function (e) { if (e.key === 'Escape' && active() && (isOpen('left') || isOpen('right'))) close(); };
    // Swipe: rightwards from the left edge opens the left drawer, leftwards from the right edge the right one; a swipe
    // toward an open drawer's edge closes it. Only edge starts open, so sideways scrolling inside a page still works.
    var touch = null;
    var onTouchStart = function (e) {
      touch = null;
      if (!active() || e.touches.length !== 1) return;
      touch = {x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now()};
    };
    var onTouchEnd = function (e) {
      var s = touch; touch = null;
      if (!s || !e.changedTouches.length || Date.now() - s.at > MAX_MS) return;
      var dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
      if (Math.abs(dx) < MIN_DX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (isOpen('left') || isOpen('right')) {
        if ((isOpen('left') && dx < 0) || (isOpen('right') && dx > 0)) close();
        return;
      }
      if (dx > 0 && s.x <= EDGE) open('left');
      else if (dx < 0 && s.x >= window.innerWidth - EDGE) open('right');
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('touchstart', onTouchStart, {passive: true});
    document.addEventListener('touchend', onTouchEnd, {passive: true});

    var observer = null;
    if (window.MutationObserver) {
      observer = new MutationObserver(function () { refresh(); });
      [left, right].forEach(function (e) {
        if (e) observer.observe(e, {childList: true, attributes: true, attributeFilter: ['class', 'style']});
      });
      observer.observe(body, {attributes: true, attributeFilter: ['class']});
    }
    refresh();

    return {
      rail: rail, refresh: refresh, open: open, close: close, toggleDrawer: toggleDrawer, isOpen: isOpen, active: active,
      destroy: function () {
        if (mq) { if (mq.removeEventListener) mq.removeEventListener('change', onMedia); else if (mq.removeListener) mq.removeListener(onMedia); }
        if (observer) observer.disconnect();
        document.removeEventListener('keydown', onKey);
        document.removeEventListener('touchstart', onTouchStart);
        document.removeEventListener('touchend', onTouchEnd);
        rail.remove();
        backdrop.remove();
        body.classList.remove(cls.hasRail);
      },
    };
  }

  return {create: create};
})();
