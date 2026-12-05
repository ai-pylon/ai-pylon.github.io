/* Namespaced query and hash route helpers. */
var AppUIRouter = (function() {
  // Optional SHORT ALIASES: map a verbose router param (appui.<id>.<key>) to a
  // short query param (e.g. ?wpath=). When registered via AppUIRouter.alias(),
  // get() reads EITHER form and set() writes the SHORT one — so the address bar
  // stays short with no verbose↔short flicker. Parity with the AppForge shim.
  const _aliases = {};
  const _aliasKey = (appId, key) => `${appId || 'page'}.${key}`;
  function create(appId, onRoute) {
    const scope=AppUILifecycle.createScope();
    const bindings=window._AppUIRouterBindings.create({get:key=>api.get(key),set:(...args)=>api.set(...args)});
    scope.add(bindings);
    const prefix = `appui.${appId || 'page'}.`;
    const hashRoutes = () => new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const notify = () => onRoute?.();
    const hashListener = () => notify();
    const popstateListener = () => { api.restore(); notify(); };
    scope.listen(window,'popstate',popstateListener);
    scope.listen(window,'hashchange',hashListener);

    const api = {
      get(key) {
        const q = new URLSearchParams(window.location.search);
        const v = q.get(prefix + key);
        if (v != null) return v;
        const sh = _aliases[_aliasKey(appId, key)];
        return sh ? q.get(sh) : null;
      },
      set(key, value, {replace = false, silent = false} = {}) {
        const url = new URL(window.location.href);
        const sh = _aliases[_aliasKey(appId, key)];
        const name = sh || (prefix + key);   // write the SHORT alias when registered
        url.searchParams.delete(prefix + key);
        if (sh) url.searchParams.delete(sh);
        if (value === undefined || value === null || value === '') { /* cleared */ }
        else url.searchParams.set(name, String(value));
        history[replace ? 'replaceState' : 'pushState'](history.state, '', url);
        if (!silent) notify();
      },
      getHash(key) { return hashRoutes().get(key); },
      setHash(values, {replace = false, reset = false, silent = false} = {}) {
        const params = reset ? new URLSearchParams() : hashRoutes();
        Object.entries(values || {}).forEach(([key, value]) => {
          if (value === undefined || value === null || value === '') params.delete(key);
          else params.set(key, String(value));
        });
        const url = new URL(window.location.href); url.hash = params.toString();
        history[replace ? 'replaceState' : 'pushState'](history.state, '', url);
        if (!silent) notify();
      },

      /**
       * Declaratively bind elements to URL params.
       * 
       * Usage:
       *   router.bind(container)  — scans for [data-url-param] elements
       *   router.bind(element, 'paramName')  — bind a single element
       * 
       * Supported elements:
       *   <select data-url-param="db">  — syncs selected value ↔ URL
       *   <input data-url-param="search">  — syncs input value ↔ URL
       *   <div data-url-param="table" data-url-value="nodes">  — click sets URL
       * 
       * On page load: reads URL → sets element state.
       * On interaction: updates URL from element.
       * On popstate: restores element state from URL.
       */
      bind(elOrContainer, paramName) { bindings.bind(elOrContainer,paramName); },

      /** Restore all bound elements from current URL. Call after DOM updates. */
      restore(container) { bindings.restore(container); },

      destroy() { scope.destroy(); },
    };

    return api;
  }
  function alias(appId, key, shortName) { _aliases[_aliasKey(appId, key)] = shortName; }
  return {create, alias};
})();
window.AppUIRouter = AppUIRouter;

/* Shared tree route and menu policy; backend traversal belongs to its adapter. */
window._AppUITreePolicy = window._AppUITreePolicy || (() => {
  let sequence = 0;
  let activeLoads = 0;
  const loads = [];
  function pump() {
    while (activeLoads < 4 && loads.length) {
      const item = loads.shift(); item.signal?.removeEventListener('abort', item.abort);
      if (item.signal?.aborted) { item.resolve(null); continue; }
      activeLoads++;
      Promise.resolve().then(item.task).then(item.resolve, item.reject).finally(() => { activeLoads--; pump(); });
    }
  }
  function load(task, {signal, priority = 0} = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { resolve(null); return; }
      const item = {task, signal, priority, resolve, reject};
      item.abort = () => { const at = loads.indexOf(item); if (at >= 0) { loads.splice(at, 1); resolve(null); } };
      signal?.addEventListener('abort', item.abort, {once: true});
      loads.push(item); loads.sort((a,b) => b.priority - a.priority); pump();
    });
  }
  function namespace(id) {
    const app = location.pathname.match(/\/apps\/([^/]+\/[^/]+)/)?.[1] || location.pathname;
    return app + '.' + (id || 'tree' + (++sequence));
  }
  function elementId(el) {
    const parts = [];
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const key = node.id || node.getAttribute('data-tab-id') || node.getAttribute('data-panel-id');
      if (key) { parts.unshift(key); break; }
      const siblings = node.parentElement ? [...node.parentElement.children].filter(n => n.tagName === node.tagName) : [node];
      parts.unshift(node.tagName.toLowerCase() + ':' + siblings.indexOf(node));
    }
    return parts.join('/') || 'tree';
  }
  function validTrail(trail) {
    return Array.isArray(trail) && trail.length <= 64 && trail.every(p => typeof p === 'string' && p.length <= 4096)
      && new Set(trail).size === trail.length && JSON.stringify(trail).length <= 8192;
  }
  function route({id, param = 'node', enabled = true, short = false, reveal, trailFor, pathFor = n => n.path}) {
    const owner = id || namespace();
    if (short) AppUIRouter.alias(owner, param, param);
    const router = enabled ? AppUIRouter.create(owner, () => restore()) : null;
    function path(node) { return typeof node === 'string' ? node : pathFor(node); }
    function persist(node) {
      if (String(path(node)).length > 4096 || (trailFor && !validTrail(trailFor(node)))) return false;
      router?.set(param, path(node), {replace: true, silent: true});
      if (trailFor) {
        const trail = trailFor(node);
        router?.set(param + '.parents', trail.length ? JSON.stringify(trail) : null, {replace: true, silent: true});
      }
    }
    function link(node) {
      if (!enabled) return null;
      if (String(path(node)).length > 4096 || (trailFor && !validTrail(trailFor(node)))) return null;
      const url = new URL(location.href);
      url.searchParams.set(short ? param : 'appui.' + owner + '.' + param, path(node));
      if (trailFor) {
        const name = 'appui.' + owner + '.' + param + '.parents', trail = trailFor(node);
        if (trail.length) url.searchParams.set(name, JSON.stringify(trail));
        else url.searchParams.delete(name);
      }
      return url.href;
    }
    async function restore() {
      const want = router?.get(param);
      let trail = [];
      const raw = router?.get(param + '.parents') || '[]';
      if (raw.length > 8192 || String(want || '').length > 4096) return false;
      try { trail = JSON.parse(raw); } catch (_) { return false; }
      if (!validTrail(trail)) return false;
      if (want != null && reveal) return reveal(want, Array.isArray(trail) ? trail : []);
      return false;
    }
    return {persist, restore, link, destroy: () => router?.destroy()};
  }
  function merge(defaults, custom, mode) {
    custom = custom || [];
    if (mode === 'replace' || mode === 'exclusive' || custom.exclusive) return custom;
    return custom.length ? defaults.concat({separator: true}, custom) : defaults;
  }
  function menu(node, {link, pathFor = n => n.data?.file?.path ?? n.data?.rootBase ?? n.path,
    expandAll, collapseAll, refresh}) {
    const copy = value => window.AppUICore.copyText(String(value ?? ''));
    const href = link?.(node);
    return [
      {label: 'Copy name', action: () => copy(node.name)},
      {label: 'Copy path', action: () => copy(pathFor(node))},
      {label: 'Copy link to this node', disabled: !href, action: () => copy(href)},
      {label: 'Open in new tab', disabled: !href, action: () => window.open(href, '_blank', 'noopener')},
      {separator: true},
      {label: 'Expand all', action: expandAll},
      {label: 'Collapse all', action: collapseAll},
      {label: 'Refresh', action: refresh},
    ];
  }
  return {namespace, elementId, validTrail, route, menu, merge, load, loadStats: () => ({active: activeLoads, queued: loads.length})};
})();
