/* GENERATED AppUI shim — portable single-file artifact.
 * Authored in shim-src/*.js; build_app_js.py assembles the ordered partials.
 * Edit the source partials and rebuild, never edit appui-shim.js directly.
 * Vendored as one file by AppForge mirrors, without extra runtime dependencies.
 *
 * Minimal self-contained AppUI shim.
 *
 * The SysDoc viewer was written against the ai-pylon "AppUI" shell
 * (AppUI.createApp({...})). That shell is a platform asset served from
 * /appui/* by the ai-pylon web server on port 9090 — which does not exist in
 * the single-container AppForge deployment.
 *
 * This shim reimplements ONLY the surface app.js actually uses:
 *   AppUI.createApp({ id, title, leftSidebar:{width,tabs[]}, rightSidebar:{...},
 *                     content:{render(el)}, statusBar:{}, menu:{...}, onAction,
 *                     onReady }) -> { setStatus, toggleLeftSidebar,
 *                                     toggleRightSidebar }
 *
 * It mounts into the region elements the page provides (#app-menubar,
 * #app-left, #app-content, #app-right, #app-statusbar) and keeps the ai-app-*
 * class names the viewer's CSS and menu toggles reference.
 */
(function () {
  'use strict';

  // Cross-sidebar drag coordinator (shared across both buildSidebar instances).
  // _DRAG.id = the tab being dragged; _DRAG.side = its origin side. A drop on the
  // OPPOSITE sidebar region triggers a MOVE via _onTabMove(id, toSide).
  var _DRAG = { id: null, side: null };
  var _onTabMove = null;   // set from createApp config.onTabMove(id, toSide)

  // ---- Shared AppUI STATUS LOG --------------------------------------------
  // A status BAR that also keeps a rolling HISTORY (so transient messages — e.g.
  // per-file upload progress — don't need a toast each). AppUI.setStatus(text)
  // writes the bar's text span + appends to history; a bottom-right 📋 button
  // opens the history in a dialog. Part of AppUI so every shim-based page shares
  // the same status facility instead of ad-hoc toasts.
  var _STATUS_LOG = [];
  var _STATUS_MAX = 200;
  function _statusTextEl() {
    var sb = document.getElementById('app-statusbar');
    if (!sb) return null;
    var el = document.getElementById('aui-status-text');
    if (!el) {
      sb.style.display = 'flex'; sb.style.alignItems = 'center';
      el = document.createElement('span');
      el.id = 'aui-status-text';
      el.className = 'aui-status-text';
      sb.insertBefore(el, sb.firstChild);
    }
    return el;
  }
  function _statusSet(text) {
    text = text == null ? '' : String(text);
    var el = _statusTextEl();
    if (el) el.textContent = text;
    if (text) {
      _STATUS_LOG.push({ t: new Date(), text: text });
      if (_STATUS_LOG.length > _STATUS_MAX) _STATUS_LOG.shift();
    }
  }
  function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function _statusShowLog() {
    var body;
    if (_STATUS_LOG.length) {
      body = '<div style="max-height:420px;overflow:auto;font:11px/1.7 ui-monospace,monospace">' +
        _STATUS_LOG.slice().reverse().map(function (e) {
          return '<div><span style="color:var(--text-muted,#888);margin-right:8px">' +
            e.t.toLocaleTimeString() + '</span>' + _esc(e.text) + '</div>';
        }).join('') + '</div>';
    } else {
      body = '<p style="color:var(--text-muted,#888)">No status messages yet.</p>';
    }
    if (window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open)) {
      (AppUIDialog.show || AppUIDialog.open).call(AppUIDialog, { title: 'Status log', body: body, width: '560px' });
    }
  }
  // Minimal shared TOAST — a transient top-right message for WARNINGS/ERRORS
  // (routine progress uses the status bar instead). Self-contained (no AppUI
  // notifications runtime on the shim). Auto-dismisses; errors linger longer.
  function _toast(msg, type) {
    try {
      var host = document.getElementById('aui-toast-host');
      if (!host) {
        host = document.createElement('div');
        host.id = 'aui-toast-host';
        host.className = 'aui-toast-host';
        document.body.appendChild(host);
      }
      var t = document.createElement('div');
      t.className = 'aui-toast aui-toast-' + (type || 'info');
      t.textContent = String(msg == null ? '' : msg);
      host.appendChild(t);
      // Force reflow then show (CSS transition).
      void t.offsetWidth; t.classList.add('is-shown');
      var ttl = (type === 'error') ? 7000 : (type === 'warn' ? 5000 : 3000);
      setTimeout(function () {
        t.classList.remove('is-shown');
        setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 250);
      }, ttl);
    } catch (e) { /* best-effort */ }
  }

  // Mount the 📋 log button in the status bar's RIGHT slot (bottom-right).
  function _mountStatusLogButton() {
    var sb = document.getElementById('app-statusbar');
    if (!sb || document.getElementById('aui-status-log-btn')) return;
    sb.style.display = 'flex'; sb.style.alignItems = 'center';
    var spacer = document.createElement('span');
    spacer.style.cssText = 'flex:1 1 auto';
    var btn = document.createElement('button');
    btn.id = 'aui-status-log-btn';
    btn.type = 'button';
    btn.className = 'aui-status-log-btn';
    btn.title = 'Status log (history)';
    btn.setAttribute('aria-label', 'Open status log');
    btn.textContent = '📋';
    btn.addEventListener('click', function (e) { e.stopPropagation(); _statusShowLog(); });
    sb.appendChild(spacer);
    sb.appendChild(btn);
  }

  function buildMenu(menubar, menu, onAction) {
    // PRESERVE the right-aligned slot (the account widget lives here, appended
    // by the page's syncAccount / buildAccount). replaceChildren() would wipe
    // it, so detach it first and re-append after rebuilding the menu groups —
    // otherwise a rebuild() (e.g. when admin status flips) makes the top-right
    // account button vanish.
    var right = menubar.querySelector('.ai-app-menu-right');
    menubar.replaceChildren();
    Object.keys(menu || {}).forEach(function (menuName) {
      var menuDef = menu[menuName] || [];
      // A menu group may carry a visibility predicate via a leading
      // {menuWhen:fn} marker OR an array-level _when; hide the whole group when
      // false (e.g. the Admin menu for non-admins).
      var menuWhen = menuDef._when || (menuDef[0] && menuDef[0].menuWhen) || null;
      if (typeof menuWhen === 'function' && !menuWhen()) return;
      var items = menuDef.filter(function (it) { return !it.menuWhen; });

      const group = document.createElement('div');
      group.className = 'ai-menu-group';

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ai-menu-title';
      button.textContent = menuName;

      const list = document.createElement('div');
      list.className = 'ai-menu-list';
      list.hidden = true;

      items.forEach(function (item) {
        if (item.separator) {
          const sep = document.createElement('div');
          sep.className = 'ai-menu-sep';
          list.appendChild(sep);
          return;
        }
        // Per-item visibility predicate.
        if (typeof item.when === 'function' && !item.when()) return;
        const entry = document.createElement('button');
        entry.type = 'button';
        entry.className = 'ai-menu-item';
        entry.dataset.id = item.id;
        const labelSpan = document.createElement('span');
        labelSpan.className = 'ai-menu-item-label';
        entry.appendChild(labelSpan);
        if (item.shortcut) {
          entry.classList.add('has-shortcut');
          const sc = document.createElement('span');
          sc.className = 'ai-menu-item-shortcut';
          sc.textContent = item.shortcut;
          entry.appendChild(sc);
        }
        const setLabel = function () {
          let prefix = '';
          if (typeof item.checked === 'function') {
            prefix = item.checked() ? '\u2713 ' : '\u2003';
          }
          labelSpan.textContent = prefix + item.label;
        };
        setLabel();
        entry.addEventListener('click', function () {
          list.hidden = true;
          try {
            if (typeof onAction === 'function') onAction(menuName, item.id);
          } finally {
            setLabel();
          }
        });
        list.appendChild(entry);
      });

      // Open THIS menu: close all others, refresh checkmarks, show it.
      function openThis() {
        menubar.querySelectorAll('.ai-menu-list').forEach(function (l) { if (l !== list) l.hidden = true; });
        list.querySelectorAll('.ai-menu-item').forEach(function (it) {
          const def = (menu[menuName] || []).find(function (d) { return d.id === it.dataset.id; });
          if (def && typeof def.checked === 'function') {
            const lbl = it.querySelector('.ai-menu-item-label') || it;
            lbl.textContent = (def.checked() ? '\u2713 ' : '\u2003') + def.label;
          }
        });
        list.hidden = false;
      }
      button.addEventListener('click', function (event) {
        event.stopPropagation();
        const wasHidden = list.hidden;
        if (wasHidden) openThis(); else list.hidden = true;
      });
      // Hover-switch: once ANY top menu is open, moving the mouse onto another
      // top-menu title opens it (menu-bar behaviour matching the shared AppUI).
      button.addEventListener('mouseenter', function () {
        var anyOpen = menubar.querySelector('.ai-menu-list:not([hidden])');
        if (anyOpen && list.hidden) openThis();
      });

      group.appendChild(button);
      group.appendChild(list);
      menubar.appendChild(group);
    });

    // Re-attach the preserved right-aligned account slot (if any) so it stays
    // visible after a rebuild.
    if (right) menubar.appendChild(right);

    document.addEventListener('click', function () {
      menubar.querySelectorAll('.ai-menu-list').forEach(function (l) {
        l.hidden = true;
      });
    });

    // Return a controller mirroring the shared `pylon/appui` Menu API so the
    // page (and an LLM / keyboard dispatcher) can drive the menu uniformly:
    //   trigger(menuName, itemId)  → invoke an item's action programmatically
    //   getActions()               → flat [{menu,id,label}] capability list
    return {
      trigger: function (menuName, itemId) {
        var list = (menu && menu[menuName]) || [];
        var item = null;
        for (var i = 0; i < list.length; i++) { if (list[i].id === itemId) { item = list[i]; break; } }
        if (!item) return false;
        if (typeof onAction === 'function') onAction(menuName, itemId);
        return true;
      },
      getActions: function () {
        var out = [];
        Object.keys(menu || {}).forEach(function (menuName) {
          (menu[menuName] || []).forEach(function (it) {
            if (it && !it.separator && it.id) out.push({ menu: menuName, id: it.id, label: it.label });
          });
        });
        return out;
      },
      getDefinition: function () { return menu; },
      rebuild: function () { return buildMenu(menubar, menu, onAction); },
    };
  }

  // Account area: a right-aligned widget in the menubar (mirrors the full AppUI's
  // ``ai-app-menu-right`` slot). Part of AppUI itself so every app gets a
  // consistent top-right account indicator without reimplementing it per page.
  // config.account = { signedIn, displayName, user, onSignIn(), onSignOut() }.
  // Returns an update(acct) fn so the app can refresh it after login/logout.
  function buildAccount(menubar, account) {
    if (!menubar) return function () {};
    var right = menubar.querySelector('.ai-app-menu-right');
    if (!right) {
      right = document.createElement('div');
      right.className = 'ai-app-menu-right';
      menubar.appendChild(right);
    }
    function render(acct) {
      acct = acct || {};
      right.replaceChildren();
      if (!account) return;
      var wrap = document.createElement('div');
      wrap.className = 'ai-account';
      if (acct.signedIn) {
        var who = document.createElement('button');
        who.type = 'button';
        who.className = 'ai-account-user';
        who.title = 'View account info';
        who.textContent = '\uD83D\uDC64 ' + (acct.displayName || acct.user || 'signed in');
        who.addEventListener('click', function () { if (typeof acct.onProfile === 'function') acct.onProfile(); });
        var out = document.createElement('button');
        out.type = 'button'; out.className = 'ai-account-btn'; out.textContent = 'Sign out';
        out.addEventListener('click', function () { if (typeof acct.onSignOut === 'function') acct.onSignOut(); });
        wrap.append(who, out);
      } else {
        var inb = document.createElement('button');
        inb.type = 'button'; inb.className = 'ai-account-btn ai-account-signin'; inb.textContent = 'Sign in';
        inb.addEventListener('click', function () { if (typeof acct.onSignIn === 'function') acct.onSignIn(); });
        wrap.appendChild(inb);
      }
      right.appendChild(wrap);
    }
    render(account);
    return render;
  }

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

  // Phone / narrow-window mode (max-width 850px). The desktop layout puts both sidebars beside the content at their
  // saved widths, which on a phone leaves the content with no width at all; there the sidebars become drawers over
  // the content. The behaviour and the ◧ ◨ toggles at the status bar's right are the shared AppUI component
  // AppUISidebarDrawers (appui/src/shell/sidebar-drawers.js, appended to this shim by build_app_js.py); this partial
  // only lays the Workspace's own regions out as drawers.
  var _compactCtl = null;

  function _compactStyles() {
    if (document.getElementById('ws-compact-style')) return;
    var st = document.createElement('style');
    st.id = 'ws-compact-style';
    st.textContent = [
      'body.ws-compact { height: 100vh; height: 100dvh; overflow: hidden; }',
      'body.ws-compact .ai-app-menu { flex-wrap: wrap; }',
      'body.ws-compact #app-main { position: relative; }',
      'body.ws-compact #app-left, body.ws-compact #app-right { position: absolute !important; top: 0; bottom: 0; z-index: 30;',
      '  width: min(340px, calc(100vw - 48px)) !important; max-width: none !important; display: none !important;',
      '  box-shadow: 0 4px 16px rgba(0, 0, 0, .35); overscroll-behavior: contain; }',
      'body.ws-compact #app-left { left: 0; }',
      'body.ws-compact #app-right { right: 0; }',
      'body.ws-compact.ws-left-open #app-left, body.ws-compact.ws-right-open #app-right { display: flex !important; }',
      'body.ws-compact .ai-resize-handle { display: none; }',
      'body.ws-compact #app-content { flex: 1 1 auto; min-width: 0; width: 100% !important; }',
      'body.ws-compact.ws-has-rail #app-content { padding-bottom: 48px; }',
    ].join('\n');
    document.head.appendChild(st);
  }

  // sideToggles: the shell's own toggles (a drawer in narrow mode, collapse otherwise).
  function _mountCompact(main, left, right, sideToggles) {
    if (_compactCtl || !main || !window.AppUISidebarDrawers) return _compactCtl;
    _compactStyles();
    var statusbar = document.getElementById('app-statusbar');
    var drawers = window.AppUISidebarDrawers.create({
      main: main, left: left, right: right,
      statusHost: statusbar && getComputedStyle(statusbar).display !== 'none' ? statusbar : null,
      query: '(max-width: 850px)',
      classes: {compact: 'ws-compact', leftOpen: 'ws-left-open', rightOpen: 'ws-right-open', hasRail: 'ws-has-rail'},
      toggles: sideToggles,
      backdropZ: 29,
      railZ: 31,
    });
    if (!drawers) return null;
    _compactCtl = {
      active: drawers.active,
      toggle: drawers.toggleDrawer,
      open: drawers.open,
      close: drawers.close,
      refresh: drawers.refresh,
    };
    return _compactCtl;
  }

  const AppUI = {
    createApp: function (config) {
      const menubar = document.getElementById('app-menubar');
      const content = document.getElementById('app-content');
      const left = document.getElementById('app-left');
      const right = document.getElementById('app-right');
      const statusbar = document.getElementById('app-statusbar');

      if (config.title) document.title = config.title;
      var _menuCtl = menubar ? buildMenu(menubar, config.menu, config.onAction) : null;
      // Expose a shared-AppUI-compatible Menu facade so callers/LLM can
      // trigger menu actions + enumerate capabilities uniformly.
      if (_menuCtl) {
        AppUI.components = AppUI.components || {};
        AppUI.components.Menu = {
          trigger: _menuCtl.trigger,
          getActions: _menuCtl.getActions,
          getDefinition: _menuCtl.getDefinition,
          rebuild: _menuCtl.rebuild,
        };
      }
      var _updateAccount = menubar ? buildAccount(menubar, config.account) : function () {};
      // Wire the cross-side MOVE coordinator from the page's config (it owns the
      // single-source sidebar list and knows how to re-derive both sides).
      if (typeof config.onTabMove === 'function') _onTabMove = config.onTabMove;
      if (left) buildSidebar(left, config.leftSidebar, 'left');
      if (right) buildSidebar(right, config.rightSidebar, 'right');
      // Phone / narrow window: sidebars become drawers (35_compact.js).
      var _compact = _mountCompact(document.getElementById('app-main'), left, right,
        {left: function () { return shell.toggleLeftSidebar(); }, right: function () { return shell.toggleRightSidebar(); }});
      var _compactRefresh = function () { if (_compact) _compact.refresh(); };

      if (content && config.content && typeof config.content.render === 'function') {
        content.replaceChildren();
        config.content.render(content);
      }

      const shell = {
        setStatus: function (text) {
          _statusSet(text);
        },
        showStatusLog: function () { _statusShowLog(); },
        toggleLeftSidebar: function () {
          if (_compact && _compact.active()) return _compact.toggle('left');
          if (left) left.classList.toggle('ai-app-hidden');
        },
        toggleRightSidebar: function () {
          if (_compact && _compact.active()) return _compact.toggle('right');
          if (right) right.classList.toggle('ai-app-hidden');
        },
        activateLeftTab: function (tabId) {
          if (left && left._activateTab) return left._activateTab(tabId);
          return false;
        },
        activateRightTab: function (tabId) {
          if (right && right._activateTab) return right._activateTab(tabId);
          return false;
        },
        // ADD a tab to the right sidebar at runtime (used by the Sidebar Gallery
        // to ADD a sidebar rather than replace the current one). Pushes onto the
        // live tabs array, rebuilds, reveals the sidebar, and activates the tab.
        addRightTab: function (tab) {
          if (!right || !tab || !tab.id) return false;
          config.rightSidebar = config.rightSidebar || {tabs: []};
          config.rightSidebar.tabs = config.rightSidebar.tabs || [];
          var existing = config.rightSidebar.tabs.filter(function (t) { return t.id === tab.id; })[0];
          if (existing) { Object.assign(existing, tab); }
          else config.rightSidebar.tabs.push(tab);
          buildSidebar(right, config.rightSidebar, 'right');
          right.classList.remove('ai-app-hidden');
          if (right._activateTab) right._activateTab(tab.id);
          _compactRefresh();
          if (_compact && _compact.active()) _compact.open('right');
          return true;
        },
        // Remove a right-sidebar tab by id (the × on closable tabs). Sidebar-only.
        removeRightTab: function (tabId) {
          if (right && right._removeTab) return right._removeTab(tabId);
          return false;
        },
        // Symmetric LEFT-sidebar add/remove (so any panel can live on either side).
        addLeftTab: function (tab) {
          if (!left || !tab || !tab.id) return false;
          config.leftSidebar = config.leftSidebar || {tabs: []};
          config.leftSidebar.tabs = config.leftSidebar.tabs || [];
          var ex = config.leftSidebar.tabs.filter(function (t) { return t.id === tab.id; })[0];
          if (ex) { Object.assign(ex, tab); } else config.leftSidebar.tabs.push(tab);
          buildSidebar(left, config.leftSidebar, 'left');
          left.classList.remove('ai-app-hidden');
          if (left._activateTab) left._activateTab(tab.id);
          _compactRefresh();
          if (_compact && _compact.active()) _compact.open('left');
          return true;
        },
        removeLeftTab: function (tabId) {
          if (left && left._removeTab) return left._removeTab(tabId);
          return false;
        },
        // Re-derive BOTH sidebars from fresh tab lists (used after a cross-side
        // MOVE: the page recomputes left/right from its single-source list +
        // the new side override, then calls this to rebuild both regions).
        setSidebars: function (lists) {
          lists = lists || {};
          if (left && lists.left) { config.leftSidebar = config.leftSidebar || {}; config.leftSidebar.tabs = lists.left; buildSidebar(left, config.leftSidebar, 'left'); left.classList.remove('ai-app-hidden'); }
          if (right && lists.right) { config.rightSidebar = config.rightSidebar || {}; config.rightSidebar.tabs = lists.right; buildSidebar(right, config.rightSidebar, 'right'); if (lists.right.length) right.classList.remove('ai-app-hidden'); }
          _compactRefresh();
          if (lists.activate) { var sideCtl = (lists.activateSide === 'left') ? left : right; if (sideCtl && sideCtl._activateTab) sideCtl._activateTab(lists.activate); }
          return true;
        },
        updateAccount: function (acct) { try { _updateAccount(acct); } catch (e) { /* no-op */ } },
        menu: _menuCtl,
      };

      // The real framework AppUI exposes the sidebar toggles on the GLOBAL
      // AppUI (see pylon/appui/src/index.js), and app.js's View menu calls
      // AppUI.toggleLeftSidebar()/toggleRightSidebar() accordingly. The shim
      // previously only put them on the returned shell, so the global calls
      // were undefined and the View→"Toggle sidebar" items silently no-op'd.
      // Mirror the contract: delegate the global methods to the current shell.
      AppUI.toggleLeftSidebar = function () { return shell.toggleLeftSidebar(); };
      AppUI.toggleRightSidebar = function () { return shell.toggleRightSidebar(); };
      // Shared status facility on the GLOBAL AppUI + the bottom-right log button.
      AppUI.setStatus = function (text) { return _statusSet(text); };
      AppUI.showStatusLog = function () { return _statusShowLog(); };
      AppUI.toast = function (text, type) { return _toast(text, type); };
      // Log-only (append to history WITHOUT writing the bar text) — for a page
      // that renders its own status text span but still wants its messages in
      // the shared 📋 history.
      AppUI.logStatus = function (text) {
        if (text) { _STATUS_LOG.push({ t: new Date(), text: String(text) });
          if (_STATUS_LOG.length > _STATUS_MAX) _STATUS_LOG.shift(); }
      };
      try { _mountStatusLogButton(); } catch (e) { /* no statusbar region */ }

      if (typeof config.onReady === 'function') {
        // Match AppUI: onReady fires after the shell is mounted.
        setTimeout(function () {
          config.onReady();
        }, 0);
      }
      return shell;
    },
  };

  window.AppUI = AppUI;

  // ---- AppUIDialog: one framework-level modal primitive -------------------
  // So every app's dialogs share ONE design (overlay + card + title + body +
  // right-aligned actions + an inline error line) instead of bespoke per-page
  // boxes. API:
  //   var dlg = AppUIDialog.open({
  //     title, render(body, dlg) | bodyHTML,
  //     actions: [{ label, primary, danger, onClick(dlg) }],  // onClick may return
  //                                                            // false to keep open
  //     onClose, width });
  //   dlg.error(msg) -> show inline error (keeps dialog open)
  //   dlg.close()
  // AppUIDialog.form({title, fields:[{name,label,type,placeholder,value}],
  //                   submitLabel, onSubmit(values, dlg)}) -> builds a form dialog.
  var _openDialog = null;
  var AppUIDialog = {
    open: function (opts) {
      opts = opts || {};
      if (_openDialog) { try { _openDialog.close(); } catch (e) {} }
      var ov = document.createElement('div');
      ov.className = 'ai-dialog-ov';
      var card = document.createElement('div');
      card.className = 'ai-dialog';
      if (opts.width) card.style.maxWidth = (typeof opts.width === 'number' ? opts.width + 'px' : opts.width);
      var head = document.createElement('div'); head.className = 'ai-dialog-head';
      var h = document.createElement('h3'); h.className = 'ai-dialog-title'; h.textContent = opts.title || '';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'ai-dialog-x'; x.textContent = '\u2715'; x.title = 'Close';
      head.append(h, x);
      // Use a <form> for the body so password inputs are form-contained (quiets
      // the Chromium "Password field is not contained in a form" warning and
      // lets password managers work). Submit is prevented; the primary action
      // handles Enter.
      var body = document.createElement('form'); body.className = 'ai-dialog-body';
      body.addEventListener('submit', function (e) {
        e.preventDefault();
        var prim = foot.querySelector('.ai-dialog-primary'); if (prim) prim.click();
      });
      var err = document.createElement('div'); err.className = 'ai-dialog-err'; err.setAttribute('role', 'alert'); err.hidden = true;
      var foot = document.createElement('div'); foot.className = 'ai-dialog-foot';
      card.append(head, body, err, foot);
      ov.appendChild(card);
      document.body.appendChild(ov);

      var dlg = {
        el: ov, body: body,
        error: function (msg) { err.textContent = msg || ''; err.hidden = !msg; },
        close: function () { try { document.body.removeChild(ov); } catch (e) {} if (_openDialog === dlg) _openDialog = null; if (typeof opts.onClose === 'function') opts.onClose(); },
      };
      _openDialog = dlg;

      if (typeof opts.render === 'function') opts.render(body, dlg);
      else if (opts.bodyHTML != null) body.innerHTML = opts.bodyHTML;

      (opts.actions || []).forEach(function (a) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'ai-dialog-btn' + (a.primary ? ' ai-dialog-primary' : '') + (a.danger ? ' ai-dialog-danger' : '');
        b.textContent = a.label;
        b.disabled = !!a.disabled;
        b.addEventListener('click', function () {
          if (b.disabled) return;
          dlg.error('');
          var keep = (typeof a.onClick === 'function') ? a.onClick(dlg) : undefined;
          if (keep !== false && !a.keepOpen) dlg.close();
        });
        foot.appendChild(b);
      });

      x.addEventListener('click', function () { dlg.close(); });
      ov.addEventListener('mousedown', function (e) { if (e.target === ov && opts.dismissable !== false) dlg.close(); });
      ov.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') dlg.close();
        // Enter is handled by the <form> submit (so it fires once, and a
        // textarea's Enter stays a newline).
      });
      // Focus the first input or the primary action.
      setTimeout(function () {
        var f = body.querySelector('input,select,textarea') || foot.querySelector('.ai-dialog-primary');
        if (f) f.focus();
      }, 0);
      return dlg;
    },
    form: function (opts) {
      opts = opts || {};
      return AppUIDialog.open({
        title: opts.title, width: opts.width,
        render: function (body) {
          if (opts.intro) { var p = document.createElement('p'); p.className = 'ai-dialog-hint'; p.textContent = opts.intro; body.appendChild(p); }
          (opts.fields || []).forEach(function (f) {
            var wrap = document.createElement('label'); wrap.className = 'ai-dialog-field';
            if (f.label) { var lb = document.createElement('span'); lb.className = 'ai-dialog-label'; lb.textContent = f.label; wrap.appendChild(lb); }
            var inp;
            if (f.type === 'textarea') { inp = document.createElement('textarea'); }
            else { inp = document.createElement('input'); inp.type = f.type || 'text'; }
            inp.id = 'aidlg-' + f.name; inp.name = f.name;
            if (f.placeholder) inp.placeholder = f.placeholder;
            if (f.value != null) inp.value = f.value;
            // Per-field autocomplete so password managers label fields correctly
            // (e.g. 'username' + 'current-password'); defaults to 'off'.
            inp.setAttribute('autocomplete', f.autocomplete || 'off');
            wrap.appendChild(inp);
            body.appendChild(wrap);
          });
        },
        actions: [
          { label: opts.cancelLabel || 'Cancel' },
          { label: opts.submitLabel || 'OK', primary: true, keepOpen: true, onClick: function (dlg) {
              var values = {};
              (opts.fields || []).forEach(function (f) { var el = document.getElementById('aidlg-' + f.name); values[f.name] = el ? el.value : ''; });
              if (typeof opts.onSubmit === 'function') opts.onSubmit(values, dlg);
            } },
        ],
      });
    },
    // --- shared-AppUI-compatible API ------------------------------------
    // The platform `pylon/appui` dialog exposes show/confirm/prompt (+ form).
    // Mirroring that surface here (mapped onto `open`) keeps call sites
    // PORTABLE: code written against show/confirm/prompt works against both
    // this shim and the shared component, so an eventual convergence onto the
    // shared dialog is a drop-in rather than a rewrite. See IMPROVEMENTS_TODO
    // "convergence". `open`/`form` remain the native (richer) API.
    show: function (opts) {
      opts = opts || {};
      // Shared contract: {title, body, buttons:[{text, action, primary}], width, closable}
      var actions = (opts.buttons || [{ text: 'OK' }]).map(function (btn) {
        return {
          label: btn.text, primary: btn.primary, danger: btn.danger, disabled: btn.disabled,
          keepOpen: btn.keepOpen,
          onClick: function (dlg) { if (typeof btn.action === 'function') return btn.action(dlg); },
        };
      });
      return AppUIDialog.open({
        title: opts.title, width: opts.width,
        dismissable: opts.closable !== false,
        bodyHTML: (typeof opts.body === 'string') ? opts.body : undefined,
        render: (typeof opts.body === 'function') ? opts.body
              : (opts.body && opts.body.nodeType ? function (b) { b.appendChild(opts.body); } : undefined),
        actions: actions,
      });
    },
    confirm: function (message, onYes, opts) {
      opts = opts || {};
      return AppUIDialog.show({
        title: opts.title || 'Confirm',
        body: '<p class="ai-dialog-hint">' + String(message == null ? '' : message)
              .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</p>',
        buttons: [
          { text: opts.cancelLabel || 'Cancel' },
          { text: opts.okLabel || 'OK', primary: true, action: function () { if (typeof onYes === 'function') onYes(); } },
        ],
      });
    },
    prompt: function (message, def, onValue, opts) {
      opts = opts || {};
      return AppUIDialog.form({
        title: opts.title || message || 'Enter a value',
        intro: opts.title ? message : undefined,
        fields: [{ name: 'value', label: opts.label || '', value: def || '', placeholder: opts.placeholder || '' }],
        submitLabel: opts.okLabel || 'OK', cancelLabel: opts.cancelLabel || 'Cancel',
        onSubmit: function (vals, dlg) { if (typeof onValue === 'function') onValue(vals.value); dlg.close(); },
      });
    },
    close: function () { if (_openDialog) _openDialog.close(); },
  };
  window.AppUIDialog = AppUIDialog;
})();

// ---- AppUIRouter: minimal namespaced query-string router -----------------
// The AppForge pod doesn't load the full /appui foundation router, but the
// shared AppUIFileExplorer uses AppUIRouter.create(id).set/get to persist the
// selected file path to the URL (deep-link + refresh-survive). This shim
// provides the SAME contract + URL format (``?appui.<id>.<key>=<value>``) so
// selecting a file in the tree updates the URL and a reload reveals it. If the
// real foundation router is already loaded, keep it.
(function () {
  if (window.AppUIRouter && window.AppUIRouter.create) return;
  // Optional SHORT ALIASES: map a verbose router param (appui.<id>.<key>) to a
  // short query param (e.g. ?wpath=). When an alias is registered, get() reads
  // EITHER form and set() writes the SHORT one — so the address bar stays short
  // with NO promote→verbose→normalize round-trip (which caused a visible URL
  // flicker on refresh). Registered via AppUIRouter.alias(appId, key, short).
  var _aliases = {};   // (appId + '.' + key) -> shortParamName
  function _aliasKey(appId, key) { return (appId || 'page') + '.' + key; }
  function create(appId, onRoute) {
    var prefix = 'appui.' + (appId || 'page') + '.';
    function notify() { try { if (typeof onRoute === 'function') onRoute(); } catch (e) {} }
    var api = {
      get: function (key) {
        try {
          var q = new URLSearchParams(window.location.search);
          var v = q.get(prefix + key);
          if (v != null) return v;
          var sh = _aliases[_aliasKey(appId, key)];
          return sh ? q.get(sh) : null;
        } catch (e) { return null; }
      },
      set: function (key, value, opts) {
        opts = opts || {};
        try {
          var url = new URL(window.location.href);
          var sh = _aliases[_aliasKey(appId, key)];
          var name = sh || (prefix + key);   // write the SHORT alias when registered
          url.searchParams.delete(prefix + key);
          if (sh) url.searchParams.delete(sh);
          if (value === undefined || value === null || value === '') { /* cleared above */ }
          else url.searchParams.set(name, String(value));
          history[opts.replace ? 'replaceState' : 'pushState'](history.state, '', url);
          if (!opts.silent) notify();
        } catch (e) { /* best-effort */ }
      },
      getHash: function (key) {
        try { return new URLSearchParams(window.location.hash.replace(/^#/, '')).get(key); }
        catch (e) { return null; }
      },
    };
    window.addEventListener('popstate', notify);
    return api;
  }
  function alias(appId, key, shortName) { _aliases[_aliasKey(appId, key)] = shortName; }
  window.AppUIRouter = { create: create, alias: alias };
})();

// ---- AppUIContextMenu: shared-contract right-click menu ------------------
// Mirrors the platform `pylon/appui` components/context-menu.js API so the page
// can build structured item arrays instead of hand-rolled HTML + positioning,
// and so an eventual convergence onto the shared component is a drop-in:
//   AppUIContextMenu.show(event|{x,y}, [{label, action, danger, disabled,
//                                        separator, submenu:[...]}], {onCommand})
// Item.command + {onCommand} is supported for parity (command dispatch); most
// callers use item.action. Styled by the pod's existing `.fs-menu`/`.fs-danger`
// CSS (self-contained element, appended to <body>).
(function () {
  var menu = null, sub = null, bindTimer = null;
  // Keep the shared platform component when its bundle is already loaded.
  if (window.AppUIContextMenu?.show && window.AppUIContextMenu?.close) return;
  function close() {
    if (bindTimer) { clearTimeout(bindTimer); bindTimer = null; }
    if (sub) { try { sub.remove(); } catch (e) {} sub = null; }
    if (menu) { try { menu.remove(); } catch (e) {} menu = null; }
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
  }
  function onOutside(e) { if (menu && !menu.contains(e.target) && (!sub || !sub.contains(e.target))) close(); }
  function onKey(e) { if (e.key === 'Escape') close(); }

  function _build(items, onCommand) {
    var el = document.createElement('div');
    el.className = 'fs-menu ai-ctxmenu';
    (items || []).forEach(function (item) {
      if (!item || item.separator) { el.appendChild(document.createElement('hr')); return; }
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = item.label || '';
      if (item.disabled) b.disabled = true;
      if (item.danger) b.className = 'fs-danger';
      if (item.submenu) {
        b.classList.add('ai-ctx-has-sub');
        b.addEventListener('mouseenter', function () { _openSub(b, item.submenu, onCommand); });
        b.addEventListener('click', function (e) { e.stopPropagation(); _openSub(b, item.submenu, onCommand); });
      } else {
        b.addEventListener('mouseenter', function () { if (sub) { try { sub.remove(); } catch (e) {} sub = null; } });
        b.addEventListener('click', function () {
          if (b.disabled) return;
          close();
          if (item.command && typeof onCommand === 'function') onCommand(item.command, item.params || {}, { type: 'context-menu', item: item });
          else if (typeof item.action === 'function') item.action();
        });
      }
      el.appendChild(b);
    });
    return el;
  }
  function _place(el, x, y) {
    document.body.appendChild(el);
    var px = Math.min(x || 0, window.innerWidth - el.offsetWidth - 8);
    var py = Math.min(y || 0, window.innerHeight - el.offsetHeight - 8);
    el.style.position = 'fixed';
    el.style.left = Math.max(8, px) + 'px';
    el.style.top = Math.max(8, py) + 'px';
  }
  function _openSub(parentBtn, items, onCommand) {
    if (sub) { try { sub.remove(); } catch (e) {} sub = null; }
    sub = _build(items, onCommand);
    var r = parentBtn.getBoundingClientRect();
    _place(sub, r.right - 2, r.top);
  }
  function show(ev, items, opts) {
    opts = opts || {};
    close();
    var x = (ev && ev.clientX != null) ? ev.clientX : (ev && ev.x != null ? ev.x : 0);
    var y = (ev && ev.clientY != null) ? ev.clientY : (ev && ev.y != null ? ev.y : 0);
    menu = _build(items, opts.onCommand);
    _place(menu, x, y);
    bindTimer = setTimeout(function () {
      bindTimer = null;
      if (!menu) return;
      document.addEventListener('pointerdown', onOutside, true);
      document.addEventListener('keydown', onKey, true);
    });
    return menu;
  }
  window.AppUIContextMenu = { show: show, close: close };
})();

/* AppUIRagResults — shared RAG search-result rendering (WORKSPACE_APP_TODO #17).
 *
 * The workspace RAG tab (apps/knowledge/workspace page/src/77_rag.js) and the
 * standalone workspace_rag page (apps/knowledge/workspace_rag wsrag.js) each
 * hand-rolled the SAME hit UI: a cosine-score badge, cross-encoder rerank score
 * + a rank-movement (up/down) badge, a code vs prose hit card, and the "what
 * does rerank do" explainer. This factors that into ONE component so both pages
 * render identical result cards and the explainer lives in one place.
 *
 * API (all pure string/DOM helpers — no network, no page coupling):
 *   AppUIRagResults.esc(s)                      -> HTML-escaped string
 *   AppUIRagResults.scoreBadge(score)           -> cosine-similarity chip HTML
 *   AppUIRagResults.rerankBadges(hit, wasRank, nowRank) -> rr-score + up/down HTML
 *   AppUIRagResults.isSymbol(hit)               -> true for a code_func/class hit
 *   AppUIRagResults.rerankHelpHtml()            -> the "what rerank does" panel HTML
 *   AppUIRagResults.rankComparison(response, baseline) ->
 *       {applied, baseRankByNode, moved}; baseline is an optional search response.
 *   AppUIRagResults.hitCard(hit, opts)          -> one result card's HTML
 *       opts: { rel, line, reranked, wasRank, nowRank, openAttrs, contextAttrs }
 *         openAttrs    — extra attributes for the ↗ open link (caller wires click).
 *         contextAttrs — extra attributes for a 💬 "use as chat context" link
 *                        (caller wires click → add the hit's uri/rel to the next
 *                        turn's context). Omitted → no context link (#14).
 *
 * Styling is inline (theme vars) so it works on any AppUI page without a CSS
 * dependency. Both consumers keep their own click wiring; this only produces the
 * markup + the shared badges/explainer.
 */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function isSymbol(h) {
    if (!h) return false;
    if (h.type === "code_func" || h.type === "code_class") return true;
    var d = h.data || {};
    return h.type == null && !!d.qualified_name;
  }

  function scoreBadge(score) {
    return '<span style="font-family:ui-monospace,monospace;font-size:11px;color:var(--text-primary,#e6edf3);' +
      'background:color-mix(in srgb,var(--accent,#7aa2f7) 22%,transparent);border-radius:8px;padding:1px 6px" title="vector cosine similarity">' +
      esc(score) + '</span>';
  }

  // Keep the baseline's null state: no successful baseline is different from
  // a successful search with zero hits. Node IDs can be arbitrary strings.
  function rankComparison(response, baseline) {
    var ranks = null;
    if (baseline && baseline.ok) {
      ranks = Object.create(null);
      (baseline.results || []).forEach(function (hit, index) {
        if (hit.node_id != null) ranks[hit.node_id] = index + 1;
      });
    }
    var hits = (response && response.results) || [];
    var moved = 0;
    if (ranks) hits.forEach(function (hit, index) {
      var was = ranks[hit.node_id];
      if (was != null && was !== index + 1) moved++;
    });
    return {
      applied: /rerank/.test((response && response.mode) || ""),
      baseRankByNode: ranks,
      moved: moved,
    };
  }

  // rerank visibility: the cross-encoder score + how far rerank moved this hit
  // from the plain vector order (↑N up / ↓N down / = unchanged / new).
  function rerankBadges(hit, wasRank, nowRank) {
    var out = "";
    if (hit && hit.rerank_score != null) {
      out += '<span style="font-family:ui-monospace,monospace;font-size:10px;color:#d8b65a;' +
        'background:rgba(216,182,90,.14);border-radius:8px;padding:1px 6px" ' +
        'title="cross-encoder relevance score (what rerank ordered by)">rr ' +
        esc((+hit.rerank_score).toFixed(3)) + '</span>';
    }
    if (wasRank == null && nowRank != null) {
      out += '<span style="font-size:11px;color:#2e8b57;font-weight:700" title="new in the reranked top results">new</span>';
    } else if (wasRank != null && nowRank != null) {
      var delta = wasRank - nowRank;
      if (delta > 0) out += '<span style="font-size:11px;color:#2e8b57;font-weight:700" title="moved up from #' + wasRank + '">\u2191' + delta + '</span>';
      else if (delta < 0) out += '<span style="font-size:11px;color:var(--danger,#e0636e);font-weight:700" title="moved down from #' + wasRank + '">\u2193' + (-delta) + '</span>';
      else out += '<span style="font-size:11px;color:var(--text-muted,#9aa0a6)" title="unchanged">=</span>';
    }
    return out;
  }

  function rerankHelpHtml() {
    return '<div style="font-size:12px;line-height:1.55;color:var(--text-secondary,#c4ccd4);' +
      'border:1px solid var(--border,#3f4147);border-radius:8px;padding:10px">' +
      '<div style="font-weight:600;margin-bottom:4px;color:var(--text-primary,#e6edf3)">What \u201crerank\u201d does</div>' +
      'Search runs in two stages. <b>1. Recall (vector cosine)</b> \u2014 your query is embedded and ' +
      'compared to every passage\u2019s vector; fast, but it scores query and passage <i>separately</i>, so ' +
      'it can rank a passage that merely shares vocabulary above the one that truly answers you. ' +
      '<b>2. Rerank (cross-encoder, optional)</b> \u2014 the top matches are re-scored by a model that ' +
      'reads the query and passage <i>together</i> and outputs a direct relevance score, reordering the ' +
      'shortlist. Off by default (adds a model call, slower); turn it on for a hard query. When on, each ' +
      'result shows its cross-encoder score and a <b>\u2191/\u2193</b> badge for how far rerank moved it.' +
      '</div>';
  }

  // One result card. opts.openAttrs (optional) → an "open" link is rendered with
  // those extra attributes (the caller wires the click).
  function hitCard(hit, opts) {
    opts = opts || {};
    var sym = isSymbol(hit);
    var data = hit.data || {};
    var rel = opts.rel || hit.file || hit.rel_path || hit.doc_name || "";
    var line = (opts.line != null) ? opts.line : (sym ? data.line_start : null);
    var title = hit.title || hit.section || (rel ? String(rel).split("/").pop() : "(passage)");
    var repoTag = (data.repo)
      ? '<span style="font-family:ui-monospace,monospace;font-size:10px;color:var(--text-secondary,#c4ccd4);' +
        'border:1px solid var(--border,#3f4147);border-radius:8px;padding:0 5px" title="code symbol from a linked repo">code:' + esc(data.repo) + '</span>'
      : "";
    var symTag = sym
      ? '<span style="font-family:ui-monospace,monospace;font-size:10px;color:#d8b65a;' +
        'background:rgba(216,182,90,.14);border-radius:8px;padding:0 5px">' + esc((data.kind && data.kind !== "code.function") ? data.kind : "function") + '</span>'
      : "";
    var rr = opts.reranked ? rerankBadges(hit, opts.wasRank, opts.nowRank) : "";
    var section = (hit.section && hit.section !== title)
      ? '<div style="font-size:10px;color:var(--text-muted,#9aa0a6);margin-top:1px;word-break:break-word">\u00a7 ' + esc(hit.section) + '</div>' : "";
    var open = opts.openAttrs
      ? '<a href="#" class="airag-open" ' + opts.openAttrs +
        ' style="font-size:12px;color:var(--accent,#7aa2f7);margin-top:5px;display:inline-block">\u2197 open</a>' : "";
    // #14: a "use as chat context" affordance mirroring the tree menu's — hands
    // the chat the hit's ws-uri/rel so the model reads/searches it on demand.
    var ctx = opts.contextAttrs
      ? '<a href="#" class="airag-context" ' + opts.contextAttrs +
        ' title="add this passage\u2019s document to the chat context"' +
        ' style="font-size:11px;color:var(--text-secondary,#c4ccd4);margin-top:5px;margin-left:12px;display:inline-block">\uD83D\uDCAC context</a>' : "";
    return '<div class="airag-hit" style="border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;margin-bottom:6px;' +
      'background:var(--bg-elevated,transparent);color:var(--text-primary,inherit)">' +
      '<div style="display:flex;gap:6px;align-items:baseline;flex-wrap:wrap">' +
        scoreBadge(hit.score) + rr + symTag + repoTag +
        '<span style="font-weight:600;font-size:13px;word-break:break-word">' + esc(title) + '</span></div>' +
      section +
      (rel ? '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin-top:2px;word-break:break-all">' + esc(rel) + (line ? ":" + esc(line) : "") + '</div>' : "") +
      '<div style="font-size:12px;line-height:1.45;color:var(--text-primary,#e6edf3);opacity:.9;margin-top:5px;white-space:pre-wrap;' +
        'word-break:break-word;max-height:6.5em;overflow:hidden">' + esc(hit.snippet || "") + '</div>' +
      open + ctx +
    '</div>';
  }

  window.AppUIRagResults = {
    esc: esc, isSymbol: isSymbol, scoreBadge: scoreBadge, rankComparison: rankComparison,
    rerankBadges: rerankBadges, rerankHelpHtml: rerankHelpHtml, hitCard: hitCard,
  };
})();

/** Scope document styles under a caller-owned root; external imports are omitted. */
var AppUIDocumentStyles = (() => {
  function scope(cssText, { selector = '.fs-doc', omitDarkMedia = false } = {}) {

    // Parse via a detached <style> so the browser gives us structured rules.
    var tmp = document.createElement('style'); tmp.textContent = cssText || '';
    document.head.appendChild(tmp);
    var sheet = tmp.sheet, out = '';
    var scopeSel = function (sel) {
      return sel.split(',').map(function (s) {
        s = s.trim(); if (!s) return s;
        // Map document-global selectors onto the scope root itself.
        if (/^(html|body|:root)\b/i.test(s)) {
          var rest = s.replace(/^(html|body|:root)/i, '').trim();
          return rest ? (selector + ' ' + rest) : selector;
        }
        return selector + ' ' + s;
      }).join(', ');
    };
    var walk = function (rules) {
      var txt = '';
      [].slice.call(rules || []).forEach(function (r) {
        if (r.type === 1) {   // style rule
          txt += scopeSel(r.selectorText) + '{' + r.style.cssText + '}';
        } else if (r.type === 4 || r.type === 12) {   // @media / @supports
          // DROP `@media (prefers-color-scheme: dark)` blocks. The preview
          // forces the doc background light/transparent (see the override
          // below), but prefers-color-scheme matches the OS/browser — so a
          // doc's dark-mode palette (e.g. silver #e8ebef headings meant for a
          // dark page) would paint light-on-light = unreadable. Rendering the
          // doc's LIGHT (default) palette matches the light preview surface.
          if (omitDarkMedia && r.type === 4 && /prefers-color-scheme\s*:\s*dark/i.test(r.conditionText || '')) {
            return;   // skip the dark-scheme block entirely
          }
          txt += '@' + (r.type === 4 ? 'media ' + r.conditionText : 'supports ' + r.conditionText) + '{' + walk(r.cssRules) + '}';
        } else if (r.cssText && r.type !== 3) {   // keyframes/font-face/etc: keep as-is (not layout-global)
          txt += r.cssText;
        }
      });
      return txt;
    };
    try { out = walk(sheet.cssRules); } catch (e) { out = ''; }
    document.head.removeChild(tmp);
    return out;
    }
  return { scope };
})();
if (typeof window !== 'undefined') window.AppUIDocumentStyles = AppUIDocumentStyles;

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

/** Deferred native modules with one initialized feature instance per caller. */
(function (global) {
  if (global.AppUILazyFeature) return;

  function create(options) {
    if (!options || typeof options.src !== 'string' || !options.src.trim()) {
      throw new TypeError('Lazy feature requires a module URL');
    }
    var initialize = options.initialize;
    if (initialize !== undefined && typeof initialize !== 'function') {
      throw new TypeError('Lazy feature initialize must be a function');
    }
    var url = new URL(options.src, document.baseURI).href;
    var pending;
    var nativeRetries = 0;

    function load() {
      if (!pending) {
        pending = Promise.resolve().then(function () {
          if (global.AppUIAssets && global.AppUIAssets.loadModule) {
            return global.AppUIAssets.loadModule(url);
          }
          var requestUrl = url;
          if (nativeRetries) {
            var retryUrl = new URL(url);
            retryUrl.searchParams.set('_appui_retry', nativeRetries);
            requestUrl = retryUrl.href;
          }
          return import(requestUrl).catch(function (error) {
            nativeRetries++;
            throw error;
          });
        }).then(function (module) {
          return initialize ? initialize(module) : module;
        }).catch(function (error) {
          // Network and initialization failures may be retried on the next action.
          pending = null;
          throw error;
        });
      }
      return pending;
    }

    function call(name, args) {
      return load().then(function (feature) {
        if (!feature || typeof feature[name] !== 'function') {
          throw new TypeError('Lazy feature has no method: ' + name);
        }
        return feature[name].apply(feature, args || []);
      });
    }

    function mount(name, host, options) {
      options = options || {};
      var destroyed = false, owned;
      function release(value) {
        if (typeof value === 'function') value();
        else if (value && typeof value.destroy === 'function') value.destroy();
      }
      host.textContent = options.loadingText || 'Loading…';
      var ready = load().then(function (feature) {
        if (destroyed) return;
        if (!feature || typeof feature[name] !== 'function') {
          throw new TypeError('Lazy feature has no method: ' + name);
        }
        return feature[name](host);
      }).then(function (cleanup) {
        if (destroyed) release(cleanup);
        else owned = cleanup;
      }).catch(function (error) {
        if (destroyed) return;
        if (options.onError) options.onError(error, host);
        else host.textContent = 'Unable to open this panel. Open it again to retry.';
      });
      return { ready: ready, destroy: function () {
        if (destroyed) return;
        destroyed = true;
        var cleanup = owned;
        owned = null;
        release(cleanup);
      } };
    }

    return { load: load, call: call, mount: mount };
  }

  window.AppUILazyFeature = { create: create };
})(window);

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
