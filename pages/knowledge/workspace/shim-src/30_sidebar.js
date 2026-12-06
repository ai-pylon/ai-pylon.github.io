  function buildSidebar(host, spec, side) {
    host.replaceChildren();
    if (!spec || !Array.isArray(spec.tabs) || !spec.tabs.length) {
      host.classList.add('ai-app-hidden');
      return;
    }
    // Lay the sidebar out as a flex COLUMN so the fixed tab row + the flex:1
    // panel stack correctly and the panel (hence the tree) fills the height and
    // can scroll. (Belt-and-braces over shell.css.)
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.minHeight = '0';
    // Restore a persisted width, else the spec default.
    const storeKey = 'sysdoc_viewer.sidebar.' + side;
    let width = spec.width || 220;
    try {
      const saved = parseInt(localStorage.getItem(storeKey), 10);
      if (saved > 0) width = saved;
    } catch (e) { /* storage unavailable */ }
    host.style.width = width + 'px';

    const tabStrip = document.createElement('div');
    tabStrip.className = 'ai-tab-strip';
    // Slide-nav: flank the strip with ◂ ▸ buttons that scroll it when the tabs
    // overflow the (narrow) sidebar. Tabs stay inside tabStrip; the buttons are
    // siblings. Always visible; disabled when there's nothing to scroll.
    const tabRow = document.createElement('div');
    tabRow.className = 'ai-tab-row';
    tabRow.style.cssText = 'display:flex;align-items:stretch;min-width:0;flex:0 0 auto;position:relative';
    tabStrip.style.cssText = 'flex:1 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:none';
    function _nav(dir, glyph, label) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ai-tab-nav'; b.textContent = glyph;
      b.title = label; b.setAttribute('aria-label', label); b.tabIndex = -1;
      // ABSOLUTELY positioned OVERLAY on the strip's edge — NOT a flex sibling.
      // As a flex sibling, hiding/showing the arrows changed the strip's width,
      // which re-triggered the ResizeObserver → a feedback loop the browser
      // silently drops (so _updateNav stopped running and the arrows were stuck
      // visible even when the tabs fit — the reported "bar not removing space").
      // Out of flow, the strip always keeps full width and toggling the arrows
      // never resizes it → overflow is measured correctly and there's no loop.
      b.style.cssText = 'position:absolute;top:0;bottom:0;' + (dir < 0 ? 'left:0;' : 'right:0;') +
        'width:18px;border:0;padding:0;cursor:pointer;z-index:2;display:none;' +
        'background:var(--shell-chrome,var(--bg-elevated,rgba(245,245,245,.92)));' +
        'color:var(--text-muted,#888);font-size:11px;line-height:1';
      b.addEventListener('click', function (e) {
        e.preventDefault();
        const step = Math.max(40, Math.round(tabStrip.clientWidth * 0.8));
        tabStrip.scrollBy({ left: dir * step, behavior: 'smooth' });
      });
      return b;
    }
    const navPrev = _nav(-1, '\u25C2', 'Scroll tabs left');
    const navNext = _nav(1, '\u25B8', 'Scroll tabs right');
    function _updateNav() {
      // Arrows are absolute overlays (see _nav) → toggling them does NOT resize
      // the strip, so there's no ResizeObserver feedback loop and we can run
      // SYNCHRONOUSLY. (An earlier rAF-deferred version risked a stuck
      // "_navScheduled" flag when rAF didn't fire — e.g. a backgrounded tab —
      // which froze the arrows. Synchronous + idempotent is simpler and robust.)
      const of = tabStrip.scrollWidth - tabStrip.clientWidth > 1;
      if (!of) { navPrev.style.display = 'none'; navNext.style.display = 'none'; return; }
      const x = tabStrip.scrollLeft;
      navPrev.style.display = (x <= 1) ? 'none' : '';
      navNext.style.display = (x >= (tabStrip.scrollWidth - tabStrip.clientWidth - 1)) ? 'none' : '';
    }
    tabStrip.addEventListener('scroll', _updateNav, { passive: true });
    // MOUSE-WHEEL navigation: wheel over the tab strip scrolls it HORIZONTALLY
    // (only when it overflows); preventDefault stops the page also scrolling.
    tabStrip.addEventListener('wheel', function (e) {
      if (tabStrip.scrollWidth - tabStrip.clientWidth <= 1) return;
      const delta = (Math.abs(e.deltaY) > Math.abs(e.deltaX)) ? e.deltaY : e.deltaX;
      if (!delta) return;
      e.preventDefault();
      tabStrip.scrollBy({ left: delta, behavior: 'auto' });
    }, { passive: false });
    const panel = document.createElement('div');
    panel.className = 'ai-tab-panel';
    // The panel must be a flex COLUMN that fills the sidebar's remaining height,
    // so the per-tab pane (flex:1) — and the tree host inside it — get a real
    // height and can SCROLL. (The old single-panel layout got its height from
    // shell.css; the new pane wrapper needs the panel to be an explicit flex
    // column or the pane collapses to content height and the scrollbar vanishes.)
    panel.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden';

    // PER-TAB persistent panels. The old code re-rendered EVERY tab into ONE
    // shared ``panel`` on each activate — so switching tabs (or any re-render,
    // e.g. a file click that rebuilt the sidebar) clobbered the content with
    // another tab's output (the "tab content changed to another one" + "same
    // list" + lost-context-menu bugs). Now each tab gets its OWN panel, rendered
    // ONCE (lazy) and then just shown/hidden — so a tab's tree + its context-menu
    // bindings survive untouched across switches.
    const _panels = {};
    const _tabBtns = {};
    let _dragTabId = null;   // id of the tab currently being dragged (reorder)
    // Restore a persisted tab ORDER (from a prior drag-reorder) before building.
    (function _restoreTabOrder() {
      try {
        const saved = JSON.parse(localStorage.getItem(storeKey + '.tabOrder') || 'null');
        if (!Array.isArray(saved) || !saved.length) return;
        const idOf = function (t) { return t.id || t.label; };
        spec.tabs.sort(function (a, b) {
          var ia = saved.indexOf(idOf(a)), ib = saved.indexOf(idOf(b));
          if (ia < 0) ia = 1e6; if (ib < 0) ib = 1e6;   // unknown → keep at end
          return ia - ib;
        });
      } catch (e) { /* storage off / bad json */ }
    })();
    const activate = function (tab, button) {
      tabStrip.querySelectorAll('.ai-tab').forEach(function (b) {
        b.classList.remove('is-active');
      });
      button.classList.add('is-active');
      try { button.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch (e) {}
      const id = tab.id || tab.label;
      Object.keys(_panels).forEach(function (k) { _panels[k].style.display = 'none'; });
      let pane = _panels[id];
      if (!pane) {
        pane = document.createElement('div');
        pane.className = 'ai-tab-pane';
        pane.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0;overflow:auto';
        panel.appendChild(pane);
        _panels[id] = pane;
        if (typeof tab.render === 'function') tab.render(pane);   // render ONCE
      }
      pane.style.display = '';
      if (typeof tab.activate === 'function') tab.activate();
      // Remember the last-active tab for THIS side so a reload reopens it.
      try { localStorage.setItem(storeKey + '.activeTab', id); } catch (e) { /* storage off */ }
    };

    spec.tabs.forEach(function (tab) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ai-tab';
      button.dataset.tabId = tab.id || tab.label;
      button.textContent = tab.label;
      // CLOSE via RIGHT-CLICK context menu (no × button). A closable (detachable)
      // tab — e.g. a gallery-added sidebar — offers "Close" (and "Close others")
      // on right-click; closing removes ONLY this tab from the sidebar (never the
      // page/content). Built-in tabs omit `closable` and have no close action.
      function _closeTab(tid) {
        try { if (typeof window.AppUIOnSidebarTabClose === 'function') window.AppUIOnSidebarTabClose(tid); } catch (_e) {}
        host._removeTab(tid);
      }
      button.addEventListener('contextmenu', function (e) {
        var items = [];
        if (tab.closable) {
          var _tid = tab.id || tab.label;
          items.push({ label: 'Close', action: function () { _closeTab(_tid); } });
          // "Close others" — drop every OTHER closable tab on this side.
          var _others = spec.tabs.filter(function (t) {
            return t.closable && (t.id || t.label) !== _tid; });
          if (_others.length) {
            items.push({ label: 'Close others', action: function () {
              _others.forEach(function (t) { _closeTab(t.id || t.label); }); } });
          }
        }
        if (!items.length) return;   // nothing to offer → let the native menu show
        e.preventDefault(); e.stopPropagation();
        if (window.AppUIContextMenu && window.AppUIContextMenu.show) {
          window.AppUIContextMenu.show(e, items);
        }
      });
      button.addEventListener('click', function () {
        activate(tab, button);
      });
      // DRAG-TO-REORDER: tabs can be dragged within the strip to reorder. On
      // drop we reorder spec.tabs + move the button; panels are untouched
      // (sidebar-area only). (Repositioning to the OTHER side is a later step.)
      button.draggable = true;
      button.addEventListener('dragstart', function (e) {
        _dragTabId = tab.id || tab.label;
        _DRAG.id = _dragTabId; _DRAG.side = side;
        try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', _dragTabId); } catch (_e) {}
        button.style.opacity = '.45';
      });
      button.addEventListener('dragend', function () {
        _dragTabId = null; _DRAG.id = null; _DRAG.side = null; button.style.opacity = '';
        [].forEach.call(tabStrip.querySelectorAll('.ai-tab'), function (b) { b.style.boxShadow = ''; });
      });
      button.addEventListener('dragover', function (e) {
        if (!_dragTabId || (tab.id || tab.label) === _dragTabId) return;
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (_e) {}
        button.style.boxShadow = 'inset 2px 0 0 var(--accent,#5865f2)';
      });
      button.addEventListener('dragleave', function () { button.style.boxShadow = ''; });
      button.addEventListener('drop', function (e) {
        e.preventDefault(); button.style.boxShadow = '';
        if (!_DRAG.id) return;
        if (_DRAG.side === side) { host._reorderTab(_DRAG.id, tab.id || tab.label); }     // same side → reorder
        else if (typeof _onTabMove === 'function') { _onTabMove(_DRAG.id, side); }          // cross side → move here
      });
      tabStrip.appendChild(button);
      _tabBtns[tab.id || tab.label] = { tab: tab, button: button };
    });

    // CROSS-SIDE drop zone: dropping a tab dragged from the OTHER sidebar
    // anywhere on this region moves it here (left↔right). The page supplies the
    // actual move via config.onTabMove (it owns the single-source sidebar list).
    host.addEventListener('dragover', function (e) {
      if (_DRAG.id && _DRAG.side && _DRAG.side !== side) {
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (_e) {}
        host.style.outline = '2px dashed var(--accent,#5865f2)'; host.style.outlineOffset = '-2px';
      }
    });
    host.addEventListener('dragleave', function (e) {
      if (!host.contains(e.relatedTarget)) host.style.outline = '';
    });
    host.addEventListener('drop', function (e) {
      host.style.outline = '';
      if (_DRAG.id && _DRAG.side && _DRAG.side !== side && typeof _onTabMove === 'function') {
        e.preventDefault(); _onTabMove(_DRAG.id, side);
      }
    });

    // Restore the LAST-ACTIVE tab for this side (persisted), else the spec's
    // active:true tab, else the first — so a reload reopens the tab you were on.
    (function _restoreActiveTab() {
      let savedId = null;
      try { savedId = localStorage.getItem(storeKey + '.activeTab'); } catch (e) {}
      let pick = (savedId && _tabBtns[savedId])
        || _tabBtns[(spec.tabs.find(function (t) { return t.active; }) || {}).id]
        || _tabBtns[spec.tabs[0] && (spec.tabs[0].id || spec.tabs[0].label)];
      if (pick) setTimeout(function () { activate(pick.tab, pick.button); }, 0);
    })();

    tabRow.appendChild(navPrev);
    tabRow.appendChild(tabStrip);
    tabRow.appendChild(navNext);
    host.appendChild(tabRow);
    host.appendChild(panel);
    try { requestAnimationFrame(_updateNav); } catch (e) { setTimeout(_updateNav, 0); }
    setTimeout(_updateNav, 120);   // backstop: rAF may be deferred (background tab) or fire pre-layout
    if (typeof ResizeObserver === 'function') { try { new ResizeObserver(_updateNav).observe(tabStrip); } catch (e) {} }

    // Allow programmatic tab activation (e.g. switch to Files after a drop).
    host._activateTab = function (tabId) {
      const idx = spec.tabs.findIndex(function (t) { return (t.id || t.label) === tabId; });
      if (idx < 0) return false;
      const btn = tabStrip.querySelectorAll('.ai-tab')[idx];
      if (btn) { activate(spec.tabs[idx], btn); return true; }
      return false;
    };

    // Remove (detach) a single tab from THIS sidebar — the × on closable tabs.
    // Drops it from the live spec, destroys its panel + button, and activates a
    // neighbour. Impact is the SIDEBAR AREA ONLY; the page/content is untouched.
    host._removeTab = function (tabId) {
      const idx = spec.tabs.findIndex(function (t) { return (t.id || t.label) === tabId; });
      if (idx < 0) return false;
      const wasActive = _panels[tabId] && _panels[tabId].style.display !== 'none';
      // let a tab clean up (e.g. a mounted surface) if it exposed a disposer
      try { if (typeof spec.tabs[idx].dispose === 'function') spec.tabs[idx].dispose(); } catch (e) {}
      spec.tabs.splice(idx, 1);
      if (_panels[tabId]) { try { _panels[tabId].remove(); } catch (e) {} delete _panels[tabId]; }
      const rec = _tabBtns[tabId];
      if (rec && rec.button) { try { rec.button.remove(); } catch (e) {} }
      delete _tabBtns[tabId];
      try { if (localStorage.getItem(storeKey + '.activeTab') === tabId) localStorage.removeItem(storeKey + '.activeTab'); } catch (e) {}
      // activate a neighbour if we removed the active tab
      if (wasActive && spec.tabs.length) {
        const nb = spec.tabs[Math.min(idx, spec.tabs.length - 1)];
        if (nb && _tabBtns[nb.id || nb.label]) activate(nb, _tabBtns[nb.id || nb.label].button);
      }
      try { requestAnimationFrame(_updateNav); } catch (e) {}
      return true;
    };

    // Reorder: move ``dragId`` to just BEFORE ``targetId`` in the strip + spec.
    // Sidebar-area only; panels/content untouched. Persists the new order.
    host._reorderTab = function (dragId, targetId) {
      if (!dragId || dragId === targetId) return false;
      const from = spec.tabs.findIndex(function (t) { return (t.id || t.label) === dragId; });
      let to = spec.tabs.findIndex(function (t) { return (t.id || t.label) === targetId; });
      if (from < 0 || to < 0) return false;
      const moved = spec.tabs.splice(from, 1)[0];
      to = spec.tabs.findIndex(function (t) { return (t.id || t.label) === targetId; });
      spec.tabs.splice(to, 0, moved);
      // move the button in the DOM to match
      const dragBtn = (_tabBtns[dragId] || {}).button;
      const tgtBtn = (_tabBtns[targetId] || {}).button;
      if (dragBtn && tgtBtn && dragBtn !== tgtBtn) { try { tabStrip.insertBefore(dragBtn, tgtBtn); } catch (e) {} }
      try {
        const order = spec.tabs.map(function (t) { return t.id || t.label; });
        localStorage.setItem(storeKey + '.tabOrder', JSON.stringify(order));
      } catch (e) {}
      try { requestAnimationFrame(_updateNav); } catch (e) {}
      return true;
    };

    // Drag-to-resize handle on the inner edge (right edge for the left sidebar,
    // left edge for the right sidebar). Width is clamped and persisted.
    const handle = document.createElement('div');
    handle.className = 'ai-resize-handle ai-resize-' + side;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', side + ' sidebar width');
    host.appendChild(handle);
    const MIN = 140, MAX = 560;
    handle.addEventListener('mousedown', function (e) {
      e.preventDefault();
      const startX = e.clientX, startW = host.getBoundingClientRect().width;
      document.body.style.userSelect = 'none';
      const onMove = function (ev) {
        const delta = ev.clientX - startX;
        let w = side === 'left' ? startW + delta : startW - delta;
        w = Math.max(MIN, Math.min(MAX, w));
        host.style.width = w + 'px';
      };
      const onUp = function () {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.body.style.userSelect = '';
        try { localStorage.setItem(storeKey, String(Math.round(host.getBoundingClientRect().width))); } catch (e2) { /* storage unavailable */ }
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }

