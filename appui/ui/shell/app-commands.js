/**
 * AppUI Shell Commands  --  command registration, keyboard shortcuts, view menu.
 * Extracted from shell/app.js for modularity.
 *
 * Exposes: window.AppUIShellCommands
 */
(function() {
  'use strict';

  function normalizeShortcut(shortcut) {
    return AppUIShortcuts.normalize(shortcut);
  }

  /**
   * Build view menu items for the layout.
   * @param {object} config - app config
   * @returns {Array} view menu item definitions
   */
  function _sidebarTabSubmenu(side) {
    const ctrl = _paneControllers[side];
    const tabs = (ctrl && typeof ctrl.getTabs === 'function') ? (ctrl.getTabs() || []) : [];
    const activeId = (ctrl && typeof ctrl.getActiveId === 'function') ? ctrl.getActiveId() : null;
    const regionEl = document.getElementById('app-' + side);
    if (!tabs.length) {
      return [
        {
          id: 'view.sidebar_gallery.' + side,
          label: 'Add from Sidebar Gallery…',
          action: () => { if (_lastGalleryOpts) openSidebarGallery(_lastGalleryOpts); },
        },
      ];
    }
    const items = tabs.map(tab => ({
      id: `view.tab.${side}.${tab.id}`,
      label: tab.label || tab.id,
      checked: () => activeId === tab.id && !(regionEl && regionEl.classList.contains('ai-app-hidden')),
      action: () => {
        if (regionEl && regionEl.classList.contains('ai-app-hidden')) {
          const toggle = side === 'left' ? _lastGalleryOpts?.toggleLeftSidebar : _lastGalleryOpts?.toggleRightSidebar;
          if (typeof toggle === 'function') toggle();
          else regionEl.classList.remove('ai-app-hidden');
        }
        if (ctrl && typeof ctrl.switchTo === 'function') ctrl.switchTo(tab.id);
      },
    }));
    items.push({ separator: true });
    items.push({
      id: 'view.sidebar_gallery.' + side,
      label: 'Add Tab from Sidebar Gallery…',
      action: () => { if (_lastGalleryOpts) openSidebarGallery(_lastGalleryOpts); },
    });
    return items;
  }

  function buildViewMenuItems(config) {
    const viewItems = [];
    viewItems.push({ id: 'view.toggle_left', label: 'Toggle Left Sidebar', shortcut: 'Ctrl+Shift+L' });
    viewItems.push({ id: 'view.toggle_right', label: 'Toggle Right Sidebar', shortcut: 'Ctrl+Shift+R' });
    viewItems.push({ id: 'view.float_left', label: 'Float Left Sidebar' });
    viewItems.push({ id: 'view.float_right', label: 'Float Right Sidebar' });
    if (config.statusBar || config.statusbar) viewItems.push({ id: 'view.toggle_statusbar', label: 'Toggle Status Bar' });
    viewItems.push({ separator: true, _shellSep: true });
    viewItems.push({ id: '_sub_left', label: 'Left Sidebar Tabs', submenu: () => _sidebarTabSubmenu('left') });
    viewItems.push({ id: '_sub_right', label: 'Right Sidebar Tabs', submenu: () => _sidebarTabSubmenu('right') });
    viewItems.push({ id: 'view.sidebar_gallery', label: 'Sidebar Gallery…' });
    viewItems.push({ separator: true, _shellSep: true });
    viewItems.push({ id: 'view.api_inspector', label: 'API Inspector', shortcut: 'Ctrl+Shift+I' });
    viewItems.push({ id: 'view.appui_diagnostics', label: 'AppUI Diagnostics' });
    viewItems.push({ id: 'view.backend', label: 'Backend (where this app runs)…' });
    viewItems.push({ id: 'view.toggle_theme', label: 'Toggle Theme' });
    const contentPanes = collectPaneIds(config).filter(pane => pane.region === 'content');
    if (contentPanes.length) {
      viewItems.push({ separator: true, _shellSep: true });
      viewItems.push({id: '_sub_content', label: 'Content', submenu: contentPanes.map(pane => ({
        id: `view.pane.content.${pane.id}`, label: pane.label || pane.id,
        checked: () => isPaneVisible('content', pane.id),
      }))});
    }
    return viewItems;
  }

  function collectPaneIds(config) {
    const panes = [];
    // Content body tabs/accordion
    const body = config.content?.body || config.content;
    if (body?.type === 'tabs' && body.tabs) {
      body.tabs.forEach(t => panes.push({ id: t.id, label: t.label || t.id, region: 'content' }));
    }
    if (body?.type === 'accordion' && body.sections) {
      body.sections.forEach(s => panes.push({ id: s.id, label: s.label || s.id, region: 'content' }));
    }
    // Left sidebar tabs
    if (config.leftSidebar?.tabs) {
      config.leftSidebar.tabs.forEach(t => panes.push({ id: t.id, label: t.label || t.id, region: 'left' }));
    }
    // Right sidebar tabs
    if (config.rightSidebar?.tabs) {
      config.rightSidebar.tabs.forEach(t => panes.push({ id: t.id, label: t.label || t.id, region: 'right' }));
    }
    return panes;
  }

  // Pane visibility state — set by the shell after content/sidebars render
  let _paneControllers = {};
  let _lastGalleryOpts = null;
  function registerPaneController(region, controller) { _paneControllers[region] = controller; }
  function isPaneVisible(region, id) {
    const c = _paneControllers[region];
    return c?.isPaneVisible ? c.isPaneVisible(id) : true;
  }
  function togglePane(region, id) {
    const c = _paneControllers[region];
    if (c?.togglePane) c.togglePane(id);
  }

  /**
   * Create built-in view command handlers.
   * @param {object} opts - {toggleLeftSidebar, toggleRightSidebar}
   * @returns {Array} command definitions
   */
  function buildViewCommands(opts) {
    _lastGalleryOpts = opts;
    const cmds = [
      { id: 'view.toggle_left', run: () => opts.toggleLeftSidebar() },
      { id: 'view.toggle_right', run: () => opts.toggleRightSidebar() },
      { id: 'view.float_left', run: () => { const f = window.AppUISidebarDockFeature; f?.toggleLeft?.(); } },
      { id: 'view.float_right', run: () => { const f = window.AppUISidebarDockFeature; f?.toggleRight?.(); } },
      { id: 'view.toggle_statusbar', run: () => { const sb = document.getElementById('app-statusbar'); if (sb) sb.hidden = !sb.hidden; } },
      { id: 'view.sidebar_gallery', run: () => openSidebarGallery(opts) },
      { id: 'view.api_inspector', run: () => {
        const toggle = () => window.AppUIApiInspector?.toggle();
        if (window.AppUIApiInspector) toggle();
        else window.AppUIAssets?.load?.('apiInspector').then(toggle);
      } },
      { id: 'view.appui_diagnostics', run: () => window.AppUI?.diagnostics?.open?.() },
      { id: 'view.backend', run: () => openBackendChooser(opts) },
      { id: 'view.toggle_theme', run: () => window.AppUITheme?.toggle?.() },
    ];
    // Add pane toggle commands
    const panes = collectPaneIds(opts.config || {});
    panes.forEach(p => {
      cmds.push({ id: `view.pane.${p.region}.${p.id}`, run: () => togglePane(p.region, p.id) });
    });
    return cmds;
  }

  /**
   * Check if shortcuts are enabled for the given app.
   * @param {string} appId
   * @param {object} config
   * @returns {boolean}
   */
  function areShortcutsEnabled(appId, config) {
    const stored = AppUIStorage.get(`pylon/appui/shortcuts-enabled/${appId || 'global'}`);
    return stored === null ? config.shortcuts !== false : stored === 'true';
  }

  function setShortcutsEnabled(appId, enabled) {
    AppUIStorage.set(`pylon/appui/shortcuts-enabled/${appId || 'global'}`, !!enabled);
  }

  /**
   * Load custom shortcuts from localStorage.
   * @param {string} appId
   * @returns {object} mapping of commandId -> shortcut
   */
  function loadCustomShortcuts(appId) {
    return AppUIStorage.getJSON(`pylon/appui/keybindings/${appId || 'global'}`, {}) || {};
  }

  /**
   * Save a custom shortcut.
   * @param {string} appId
   * @param {string} commandId
   * @param {string} shortcut
   */
  function saveCustomShortcut(appId, commandId, shortcut) {
    const key = `pylon/appui/keybindings/${appId || 'global'}`;
    const stored = Object.assign(Object.create(null),AppUIStorage.getJSON(key,{})||{});
    if (shortcut) stored[commandId] = shortcut;
    else delete stored[commandId];
    AppUIStorage.setJSON(key, stored);
  }

  /**
   * Reset all custom shortcuts for an app.
   * @param {string} appId
   */
  function resetCustomShortcuts(appId) {
    AppUIStorage.remove(`pylon/appui/keybindings/${appId || 'global'}`);
  }

  // --- Sidebar Gallery (View menu) ---------------------------------------
  // A manifest-driven gallery of every app that advertises a `sidebar` block
  // (GET /v1/sidebars). Pick one → it's embedded into this page's RIGHT sidebar
  // region. The gallery helpers live in AppUIPanelApp (panel-app.js, shipped in
  // the 'feedback' bundle); lazy-load it on demand so the shell stays lean.
  async function _ensurePanelApp() {
    if (window.AppUIPanelApp) return window.AppUIPanelApp;
    try { await window.AppUIAssets?.load?.('feedback'); } catch (_e) {}
    return window.AppUIPanelApp || null;
  }

  function _collectLocalSidebarSpecs(config, hostApp) {
    const out = [];
    if (!config) return out;
    for (const side of ['left', 'right']) {
      const sb = config[side + 'Sidebar'];
      if (!sb) continue;
      const tabs = Array.isArray(sb.tabs) && sb.tabs.length
        ? sb.tabs
        : (typeof sb.render === 'function' || sb.type
            ? [{ id: side + '-main', label: sb.title || (side === 'left' ? 'Left Sidebar' : 'Right Sidebar'), render: sb.render, type: sb.type, config: sb.config }]
            : []);
      for (const tab of tabs) {
        if (!tab || (!tab.render && !tab.type)) continue;
        const tabId = tab.id || (side + '-sidebar');
        const label = tab.label || tab.title || sb.title || 'Page Sidebar';
        out.push({
          app_id: hostApp || 'page',
          type: 'page:' + side + ':' + tabId,
          label: label,
          icon: side === 'left' ? '◧' : '◨',
          description: 'Built-in ' + side + ' sidebar of this page (re-open or move Left ↔ Right).',
          position: side,
          width: sb.width || 300,
          local: true,
          embed: function (host) {
            if (typeof tab.render === 'function') {
              tab.render(host);
            } else if (tab.type && window.AppUIShellSidebarRenderer) {
              // Mount registered shell sidebar type
              window.AppUIShellSidebarRenderer.render({
                sidebar: tab,
                container: host,
                position: side,
                renderSlot: (s, c) => typeof s.render === 'function' ? s.render(c) : null,
                discoverPlugins: () => [],
                layout: {},
                writeLayout: () => {},
                setTabs: () => {},
              });
            }
          },
        });
      }
    }
    return out;
  }

  async function openSidebarGallery(opts) {
    const PA = await _ensurePanelApp();
    if (!PA || !PA.openGallery) { window.AppUIToast?.error?.('Sidebar gallery unavailable'); return; }
    const hostApp = (opts.config && (opts.config.appId || opts.config.id)) || null;
    const localSpecs = _collectLocalSidebarSpecs(opts.config, hostApp);
    return PA.openGallery({
      toggleRightSidebar: opts.toggleRightSidebar,
      hostApp,
      extraSpecs: localSpecs,
      // ADD the picked sidebar as a CLOSABLE TAB in the right sidebar (parity
      // with the workspace shim): go through the registered pane controller's
      // addTab so it gets the shared closable + right-click-close behavior,
      // rather than a one-off sub-panel. Falls back to the panel-app default
      // embed if no right pane controller is registered.
      // side: 'left' | 'right' (the gallery card's button; default right).
      addSidebar: function (spec, cfg, side) {
        side = side === 'left' ? 'left' : 'right';
        let ctrl = _paneControllers[side];
        const rEl0 = document.getElementById('app-' + side);
        // a page without a configured sidebar on that side (no pane controller yet):
        // create the tab host there ON DEMAND, so ANY page can add a sidebar
        if ((!ctrl || !ctrl.addTab) && rEl0 && window.AppUISidebarTabs && window.AppUISidebarTabs.create) {
          rEl0.classList.remove('ai-app-hidden');
          if (rEl0.getBoundingClientRect().width < 120) rEl0.style.width = ((spec && spec.width) || 380) + 'px';
          // the page's own (declared) sidebar already in the region becomes the
          // FIRST tab — its nodes are MOVED (a live chat keeps its state) — so
          // the gallery pick sits beside it instead of under it
          const kept = Array.from(rEl0.childNodes).filter(n => n.nodeType === 1 || (n.textContent || '').trim());
          const first = [];
          if (kept.length) {
            const name = rEl0.getAttribute('data-declared-sidebar')
              || (rEl0.querySelector('[data-declared-sidebar]') || {getAttribute: () => ''}).getAttribute('data-declared-sidebar')
              || 'Sidebar';
            kept.forEach(n => n.remove());
            first.push({id: 'page-sidebar', label: name, closable: true, render: function (host) {
              host.style.cssText += ';display:flex;flex-direction:column;min-height:0;height:100%';
              kept.forEach(n => host.appendChild(n));
            }});
          }
          ctrl = window.AppUISidebarTabs.create({container: rEl0, storageKey: 'appui-sidebar-' + side + '-added', tabs: first,
                                                 initialActiveId: first.length ? 'page-sidebar' : ''});
          registerPaneController(side, ctrl);
        }
        if (!ctrl || !ctrl.addTab) return false;
        const id = 'gal-' + (spec.app_id ? spec.app_id.replace(/\//g, '-') + '-' : '') + spec.type;
        ctrl.addTab({
          id: id,
          label: (spec.icon ? spec.icon + ' ' : '') + (spec.label || spec.type),
          closable: true,
          render: function (host) {
            if (typeof spec.embed === 'function') { try { spec.embed(host); } catch (_e) {} return; }
            // a chat: its profile / the page agent + the page's own hooks
            Promise.resolve(PA.mountChat ? PA.mountChat(spec, host, Object.assign({hostApp}, cfg || {})) : false)
              .then(done => { if (!done) PA.embedSidebar(spec, host, { hostApp }); })
              .catch((e) => {
                try { (window.AppUILogger?.console('appui/sidebar-gallery') || console).warn('chat mount failed', spec && (spec.profile || spec.type), e); } catch (_e) {}
                PA.embedSidebar(spec, host, { hostApp });
              });
          },
        });
        try { if (ctrl.switchTo) ctrl.switchTo(id); } catch (_e) {}
        const other = side === 'left' ? 'right' : 'left';
        const toggle = side === 'left' ? opts.toggleLeftSidebar : opts.toggleRightSidebar;
        try { if (typeof toggle === 'function' && rEl0 && rEl0.classList.contains('ai-app-hidden')) toggle(); } catch (_e) {}
        rEl0?.classList.remove('ai-app-hidden');
        // Phone / narrow window: sidebars are drawers there, shown only while open - open this side's on the pick.
        if (document.body.classList.contains('ai-app-compact')) {
          document.body.classList.remove('ai-app-compact-' + other + '-open');
          document.body.classList.add('ai-app-compact-' + side + '-open');
        }
        return true;
      },
    });
  }

  // --- Backend (View menu): where this app's API runs ---------------------------
  // The page stays on this host; its ops and streams go to the chosen pylon host over pylon (ssh / the host's
  // outbound websocket) - providers/pylon routes / route_set edit the remote_apps table the router reads.
  const BACKEND_HERE = '';

  /** The select options for the Backend dialog: this host, each registered host, and the current list when it has a
   * fallback (several hosts) so keeping it is a choice. -> {options, current}. */
  function backendOptions(info, choices) {
    const hosts = (info && info.hosts) || [];
    const label = c => (c.label && c.label !== c.name ? c.name + ' - ' + c.label : c.name) + (c.transport ? ' (' + c.transport + ')' : '');
    const options = [{value: BACKEND_HERE, label: 'This host (where this page is served)'}];
    (choices || []).forEach(c => options.push({value: c.name, label: label(c)}));
    let current = hosts.length ? hosts.join(',') : BACKEND_HERE;
    if (hosts.length > 1) options.push({value: current, label: hosts.join(' → ') + ' (current: first reachable wins)'});
    if (!options.some(o => o.value === current)) options.push({value: current, label: current + ' (current)'});
    return {options, current};
  }

  /** -> {app, info, choices} for the page's app (providers/pylon routes resolves it from the page path, so no
   * /v1/apps listing), or {error}: not an app page, or the caller may not see the routing (a member / anonymous
   * visitor: routes is the admin's). A host older than page resolution ignores page -> the shared listing decides. */
  async function resolveBackend(config) {
    // a signed-out visitor of a public page (the gateway's flag, no call) may not ask routes: skip it, no 401 in the console
    if (window.__PYLON_ANONYMOUS__) return {error: 'sign in to see the backend'};
    const op = args => window.AppUIApi.operation('providers/pylon', 'routes', args, {timeout: 15000});
    const routeArgs = (config && config.appId)
      ? {app: config.appId}
      : {page: location.pathname, page_id: (config && config.id) || ''};
    let r = await op(routeArgs);
    if (!r || r.ok === false) return {error: (r && r.error) || 'unavailable'};
    if (r.app === undefined) {
      const apps = await (window.AppUIShellDeclaredSidebars?.apps?.() || Promise.resolve([])).catch(() => []);
      const found = window.AppUIShellDeclaredSidebars?.appFor?.(apps, config || {});
      if (!found) return {error: 'this page is not an app with an API'};
      r = await op({app: found.app_id});
      if (!r || r.ok === false) return {error: (r && r.error) || 'unavailable'};
    }
    if (!r.app) return {error: 'this page is not an app with an API'};
    return {app: {app_id: r.app.app}, info: r.app, choices: r.choices || []};
  }

  /** Read current Android Home target from ?android_host=<name>&android_via=<via> (no secrets in URL). */
  function currentAndroidTarget() {
    try {
      const p = new URLSearchParams((typeof location !== 'undefined' && location.search) || '');
      const host = (p.get('android_host') || '').trim();
      const via = (p.get('android_via') || '').trim();
      return host ? {host, via} : null;
    } catch (_e) { return null; }
  }

  function androidHomeHref(host, via) {
    const base = ((typeof location !== 'undefined' && location.pathname) || '').split('/apps/')[0];
    if (!host) return base + '/apps/platform/home/';
    const q = new URLSearchParams({android_host: host});
    if (via) q.set('android_via', via);
    return base + '/apps/platform/home/?' + q.toString();
  }

  async function discoverAndroidHosts() {
    try {
      const op = (name, args) => window.AppUIApi.operation('providers/pylon', name, args || {}, {timeout: 12000});
      const local = await op('host_list', {});
      if (!local || local.ok === false || !Array.isArray(local.hosts)) return [];
      const pick = (hosts, via) => (hosts || []).filter(h => h && h.transport === 'agent' &&
        Array.isArray(h.apps) && h.apps.some(a => String(a).startsWith('android/'))).map(h => ({
          name: h.name, via: via || '', apps: h.apps,
          label: h.name + (via ? ' via ' + via : '') + ' (android)'
        }));
      const nested = await Promise.all(local.hosts.filter(h => h && (h.transport === 'https' || h.transport === 'ssh')).map(async h => {
        try {
          const r = await op('call', {host: h.name, app: 'providers/pylon', op: 'host_list', args: {}, confirm: true});
          return r && r.ok && Array.isArray(r.hosts) ? pick(r.hosts, h.name) : [];
        } catch (_e) { return []; }
      }));
      return [...pick(local.hosts, ''), ...nested.flat()];
    } catch (_e) { return []; }
  }

  /** The short name the menubar shows for a backend list: 'here' or the first host (+N for its fallbacks). */
  function backendLabel(hosts) {
    return !hosts || !hosts.length ? 'here' : hosts[0] + (hosts.length > 1 ? ' +' + (hosts.length - 1) : '');
  }

  async function openBackendChooser(opts) {
    const toast = window.AppUIToast;
    try { await window.AppUIAssets?.load?.('dialog'); } catch (_e) {}
    const res = await resolveBackend((opts && opts.config) || {});
    if (res.error) { toast?.error?.('Backend: ' + res.error); return; }
    const {app, info} = res;
    const D = window.AppUIDialog;
    if (!D) { toast?.error?.('Backend: dialogs unavailable'); return; }
    if (app.app_id === 'platform/home') {
      const target = currentAndroidTarget();
      const phones = await discoverAndroidHosts();
      const current = target ? 'android:' + target.via + ':' + target.host : BACKEND_HERE;
      const options = [{value: BACKEND_HERE, label: 'This host (where this page is served)'}];
      phones.forEach(p => options.push({value: 'android:' + p.via + ':' + p.name, label: p.label}));
      if (target && !options.some(o => o.value === current)) {
        options.push({value: current, label: target.host + (target.via ? ' via ' + target.via : '') + ' (android, current)'});
      }
      D.form({
        title: 'Backend - platform/home', width: '460px', submitLabel: 'Switch',
        note: phones.length
          ? 'Choose which host powers Pylon Home. Selecting an Android phone connects through its authenticated owner relay without substituting desktop data.'
          : 'This host serves Pylon Home. No enrolled Android phones were discovered on local or remote registrars.',
        fields: [{name: 'backend', type: 'select', label: 'Home host', options, default: current}],
        onSubmit: values => {
          const v = values.backend || '';
          if (v === current) return true;
          if (!v) {
            location.href = androidHomeHref('', '');
          } else if (v.startsWith('android:')) {
            const parts = v.split(':');
            location.href = androidHomeHref(parts.slice(2).join(':'), parts[1]);
          }
          return true;
        },
      });
      return;
    }
    if (!info.routable) {
      const phones = await discoverAndroidHosts();
      const buttons = phones.slice(0, 3).map(p => ({
        text: 'Open Android Home (' + p.name + (p.via ? ' via ' + p.via : '') + ')',
        onClick: () => { window.open(androidHomeHref(p.name, p.via), '_blank', 'noopener'); }
      }));
      buttons.push({text: 'Close'});
      D.show({title: 'Backend - ' + app.app_id, body: '<p style="margin:0">' + _esc(info.why || 'This app always runs here.') + '</p>',
              buttons});
      return;
    }
    const {options, current} = backendOptions(info, res.choices);
    const group = info.pattern && info.pattern !== app.app_id ? ' Set by the ' + info.pattern + ' entry (it routes the whole group).' : '';
    // the last recorded change of this app's route (providers/pylon route_history; an older host has none) + Undo
    let last = null;
    try {
      const h = await window.AppUIApi.operation('providers/pylon', 'route_history', {app: app.app_id, limit: 1}, {timeout: 8000});
      last = h && h.ok && h.changes && h.changes[0] ? h.changes[0] : null;
    } catch (_e) { last = null; }
    const where = hs => (hs && hs.length ? hs.join(' → ') : 'this host');
    const lastNote = last ? ' Last change: ' + where(last.before) + ' → ' + where(last.after) + ' by ' + (last.user || last.by || '?') +
      (last.at ? ' at ' + new Date(last.at * 1000).toLocaleString() : '') + (last.reason ? ' (' + last.reason + ')' : '') + '.' : '';
    const undoTo = last && (last.after || []).join(',') === current ? (last.before || []).join(',') : null;
    if (undoTo != null && undoTo !== current) {
      const UNDO = '\u0000undo';
      options.push({value: UNDO, label: '\u21B6 Undo the last change (back to ' + where(last.before) + ')'});
      options.undoValue = UNDO;
    }
    D.form({
      title: 'Backend - ' + app.app_id, width: '460px', submitLabel: 'Apply',
      note: 'Where this app\'s operations and streams run. The page stays here; its calls go to the chosen host over ' +
            'pylon (ssh or that host\'s outbound websocket), so its data and files are that host\'s.' + group + lastNote,
      fields: [{name: 'backend', type: 'select', label: 'Run on', options, default: current}],
      onSubmit: values => {
        const undo = options.undoValue && values.backend === options.undoValue;
        const v = undo ? undoTo : values.backend;
        if (v === current) return true;
        const hosts = v ? v.split(',') : [];
        window.AppUIApi.operation('providers/pylon', 'route_set', {app: app.app_id, hosts, confirm: true,
                                                                   reason: undo ? 'Backend dialog: undo' : 'Backend dialog'}, {timeout: 15000})
          .then(res => {
            if (!res || res.ok === false) { toast?.error?.('Backend: ' + ((res && res.error) || 'not changed')); return; }
            toast?.success?.(app.app_id + (hosts.length ? ' now runs on ' + hosts.join(' → ') : ' runs on this host again') +
                             ' (from its next call)');
            opts?.onChange?.(res.hosts || hosts);
          });
        return true;
      },
    });
  }

  /** The menubar's right-hand backend indicator ('⇄ here' / '⇄ <host>'): where this app's API runs; a click opens the
   * Backend dialog. Hidden when the page is no app or the caller may not see the routing. -> {element, destroy}. */
  function mountBackendIndicator(container, config) {
    if (!container) return null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ai-app-backend-btn';
    btn.hidden = true;
    let dead = false;
    const show = (hosts, routable) => {
      if (dead) return;
      btn.textContent = '\u21C4 ' + backendLabel(hosts);
      btn.title = (hosts && hosts.length ? 'Backend: this app runs on ' + hosts.join(' → ') : 'Backend: this app runs on this host') +
                  (routable === false ? ' (it always does)' : ' - click to change');
      btn.dataset.backend = (hosts || []).join(',');
      btn.hidden = false;
    };
    btn.addEventListener('click', () => openBackendChooser({config, onChange: hosts => show(hosts, true)}));
    container.prepend(btn);
    const androidTarget = currentAndroidTarget();
    if (androidTarget && ((config && config.id === 'home') || (typeof location !== 'undefined' && /\/apps\/platform\/home(?:\/|$)/.test(location.pathname || '')))) {
      btn.textContent = '\u21C4 ' + androidTarget.host + ' (android)';
      btn.title = 'Android Home: running on ' + androidTarget.host + (androidTarget.via ? ' via ' + androidTarget.via : '') + ' - click to switch';
      btn.dataset.backend = 'android:' + androidTarget.via + ':' + androidTarget.host;
      btn.hidden = false;
    } else {
      resolveBackend(config).then(res => {
        if (!res.error) show(res.info.hosts || [], res.app && res.app.app_id === 'platform/home' ? true : res.info.routable);
      }).catch(() => {});
    }
    return {element: btn, destroy() { dead = true; btn.remove(); }};
  }

  function _esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  }

  window.AppUIShellCommands = {
    backendOptions,
    backendLabel,
    resolveBackend,
    openBackendChooser,
    mountBackendIndicator,
    normalizeShortcut,
    buildViewMenuItems,
    buildViewCommands,
    areShortcutsEnabled,
    setShortcutsEnabled,
    loadCustomShortcuts,
    saveCustomShortcut,
    resetCustomShortcuts,
    registerPaneController,
    togglePane,
    isPaneVisible,
  };
})();
