/* AppUIVisExplorer — a navigable browser over the VIS layer (knowledge/vis).
 *
 * VIS exposes any hierarchy (the tool catalog, the MOM, a doc set…) as
 * vis://<provider>/<path> nodes with open / expand / search operators. This
 * component turns that into a UI any page can mount: provider switch,
 * breadcrumbs, a node header, children as cards (a group-of-groups root renders
 * as SECTIONS via one expand depth=2 call), a search mode, and a leaf detail
 * view. Everything is data-driven — a new app/tool/provider appears without
 * any page change.
 *
 *   const vx = AppUIVisExplorer.create({
 *     container: host,
 *     uri: 'vis://tool_catalog',          // start node (default: first provider root)
 *     providers: true,                    // show the provider switch
 *     route: 'home',                      // deep-link the current node via AppUIRouter
 *                                         //   (?appui.home.node=<uri>; back/forward work)
 *     routeAlias: 'vis',                  // optional short query name (?vis=<uri>)
 *     layout: 'grid' | 'list',
 *     compact: false,                     // true: no provider bar and no breadcrumb (a preview inside a page that already shows the path;
 *                                         //   pair it with route: false so the host owns the URL)
 *     pagePreview: true,                  // a node with attributes.workspace_preview "page" + a same-origin
 *                                         //   /apps/ page_url embeds that page above its details (false: off)
 *     decorate(node, ctx) {               // optional per-node presentation hook
 *       return {icon, hue, title, subtitle, badges:[html], actions:[{label, href|run, title, primary, cls}],
 *               // a node's own `links` [{label, href, title}] (from the provider) are
 *               // appended to the header actions automatically, opening in a new tab
 *               hidden, onClick};         // onClick(e) returning true = handled
 *     },
 *     renderLeaf(node, el, vx) {},        // optional: append extra UI to a leaf's detail
 *     renderMissing(uri, reply, el, vx) {}, // optional: the provider has no such node — render
 *                                         //   the page's own view into el and return true
 *                                         //   (it then becomes the current, routed node)
 *     onNavigate(node, vx) {},            // after a node (or search) renders
 *   });
 *   vx.open(uri); vx.search(q); vx.rerender(); vx.setLayout('list'); vx.current(); vx.destroy();
 */
const AppUIVisExplorer = (() => {
  const API = '/v1/apps/knowledge/vis/';
  const KIND_ICON = {group: '📁', app: '🧩', namespace: '📂', tool: '🔧', node_type: '🗂️', moc: '📦', attribute: '🏷️',
    doc: '📄', section: '§', file: '📄', folder: '📁'};
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  }
  function defaultApi(op, args) {
    return fetch(API + op, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(args || {})})
      .then(r => r.json());
  }
  // the address grammar is AppUIProviderUri (vis://<provider>://<path>, the old vis://<provider>/<path> too)
  const PU = () => window.AppUIProviderUri;
  function providerOf(uri) { if (PU()) return PU().providerOf(uri); const m = /^vis:\/\/([^/:]+)/.exec(uri || ''); return m ? m[1] : ''; }
  function pathOf(uri) { if (PU()) { const a = PU().split(uri); return a ? a.path : ''; } return String(uri || '').replace(/^vis:\/\/[^/:]+(:\/\/|\/)?/, '').replace(/\/+$/, ''); }
  function visUri(provider, path) { return 'vis://' + provider + '://' + String(path || '').replace(/^\/+|\/+$/g, ''); }
  // PROVIDERS_NEXT2 #21: every explorer asked knowledge/vis providers on create (a workspace deep link mounts two in
  // the preview pane, next to the page's own list) - with the default api ONE request is shared while in flight and
  // its answer reused for 30 s; a page api (opts.api) is the page's business
  let _provShared = null;
  function _providersOnce(api) {
    if (api !== defaultApi) return api('providers', {});
    if (_provShared && (!_provShared.at || Date.now() - _provShared.at < 30000)) return _provShared.p;
    const rec = {at: 0, p: null};
    rec.p = defaultApi('providers', {}).then(r => { rec.at = Date.now(); if (!(r && r.ok)) _provShared = null; return r; },
                                             e => { _provShared = null; throw e; });
    _provShared = rec;
    return rec.p;
  }

  function create(opts = {}) {
    if (!opts.container) throw new Error('AppUIVisExplorer.create requires a container');
    _AppUIVisExplorerStyles.inject();
    const api = opts.api || defaultApi;
    // Deep links go through AppUI's URL router (namespaced query params), never a
    // hand-rolled hash: ?appui.<route>.node=<uri>, or ?<routeAlias>=<uri>.
    let nodeBehavior = null;
    const scope = window.AppUILifecycle ? AppUILifecycle.createScope() : null;
    const root = document.createElement('div');
    root.className = 'vx' + (opts.layout === 'list' ? ' list' : '') + (opts.compact ? ' vx-compact' : '');
    opts.container.appendChild(root);
    root.innerHTML = '<div class="vx-top" data-r="prov"></div><div class="vx-crumbs" data-r="crumbs"></div>' +
      '<div data-r="head"></div><div data-r="body"></div>';
    const R = k => root.querySelector('[data-r="' + k + '"]');

    let providers = [];
    let cur = null;          // last opened node (open result)
    let mode = 'node';       // 'node' | 'search'
    let lastQuery = '';
    let seq = 0;             // drops stale responses
    let destroyed = false;
    const sectionCache = new Map();   // uri -> expand(depth 2) result

    const view = _AppUIVisExplorerView.create({
      opts, R, api, sectionCache, open,
      getState: () => ({providers, cur, mode, lastQuery, seq, destroyed}),
      getApi: () => api_, kindIcon: kind => KIND_ICON[kind] || '•', esc, providerOf,
    });
    const {grid, msg, renderProviders, renderCrumbs, renderHead, renderBody} = view;

    function routeSet(uri) {
      nodeBehavior?.persist({uri});
    }
    function routeUri() { return nodeBehavior?.current()||''; }

    async function open(uri, {push = true} = {}) {
      if (destroyed) return;
      const my = ++seq;
      mode = 'node';
      R('body').innerHTML = cur ? R('body').innerHTML : msg('⏳', 'Loading…');
      root.style.opacity = '.6';
      let r;
      // a UI can show far more than the LLM-sized default content budget
      try { r = await api('open', {uri, budget: opts.contentBudget || 20000}); } catch (e) { r = {ok: false, error: String(e)}; }
      if (my !== seq || destroyed) return;
      root.style.opacity = '';
      if (!r || !r.ok) {
        // renderMissing(uri, reply, bodyEl, vx) → true = the page rendered its own view of a
        // node the provider doesn't have (e.g. an app with no LLM tools isn't in the tool
        // catalog). The node still becomes current + routed, so breadcrumbs / a companion
        // tree / back-forward stay in step with the URL.
        if (opts.renderMissing) {
          const prov = providerOf(uri), base = visUri(prov, '');
          const segs = pathOf(uri).split('/').filter(Boolean);
          const ancestors = [{uri: base, path: '', title: prov, kind: 'group'}].concat(
            segs.slice(0, -1).map((s, i) => ({uri: visUri(prov, segs.slice(0, i + 1).join('/')),
              path: segs.slice(0, i + 1).join('/'), title: s, kind: 'group'})));
          const stub = {uri, path: segs.join('/'), kind: 'missing', title: segs[segs.length - 1] || uri,
            ancestors, error: (r && (r.error || r._error)) || ''};
          R('head').innerHTML = '';
          let handled = false;
          try { handled = opts.renderMissing(uri, r, R('body'), api_) === true; } catch (_e) { handled = false; }
          if (handled) {
            cur = stub;
            if (push) routeSet(uri);
            renderProviders(); renderCrumbs(stub);
            if (opts.onNavigate) opts.onNavigate(stub, api_);
            return;
          }
        }
        R('head').innerHTML = '';
        R('body').innerHTML = msg('⚠️', esc((r && (r.error || r._error)) || 'could not open ' + uri));
        return;
      }
      // `open` returns no `path` (children/ancestors do) — derive it so the
      // node, header and decorate() all see the same shape.
      if (r.path == null) r.path = pathOf(r.uri || uri);
      cur = r;
      if (push) routeSet(r.uri);
      renderProviders(); renderCrumbs(r); renderHead(r);
      renderPagePreview(r);
      await renderBody(r, my);
      if (my === seq && opts.onNavigate) opts.onNavigate(r, api_);
    }
    // A node whose provider asks for its OWN page as the preview (attributes.workspace_preview = "page" + page_url, e.g.
    // a meeting recording -> the office/meeting_video player) shows that page embedded above the node's details - the
    // same contract the Workspace honours, so every VIS consumer (bench, pylon hosts page, ...) gets the player.
    // Only a same-origin /apps/ page is embedded; opts.pagePreview: false turns it off.
    function pagePreviewUrl(node) {
      const a = (node && node.attributes) || {};
      if (opts.pagePreview === false || a.workspace_preview !== 'page' || !(a.preview_url || a.page_url)) return null;
      try {
        // preview_url: the provider's embed-ready view (e.g. ?embed=1&panes=content,right); else its full page
        const u = new URL(String(a.preview_url || a.page_url), location.origin);
        if (u.origin !== location.origin || u.pathname.indexOf('/apps/') !== 0) return null;
        u.searchParams.set('embed', '1');
        return u;
      } catch (_e) { return null; }
    }
    function renderPagePreview(node) {
      const u = pagePreviewUrl(node);
      if (!u) return;
      const box = document.createElement('div');
      box.className = 'vx-page';
      box.style.cssText = 'display:flex;flex-direction:column;margin:8px 0 12px;border:1px solid var(--border,#3f4147);border-radius:6px;overflow:hidden';
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;gap:8px;align-items:center;padding:4px 8px;font-size:11px;color:var(--text-muted,#949ba4);border-bottom:1px solid var(--border,#3f4147)';
      const lab = document.createElement('span');
      lab.textContent = 'Preview by ' + u.pathname.replace(/^\/apps\//, '').replace(/\/$/, '');
      const full = document.createElement('a');
      const a = node.attributes || {};
      const fullUrl = new URL(String(a.page_url || u.href), location.origin);
      fullUrl.searchParams.delete('embed'); fullUrl.searchParams.delete('panes');
      full.href = fullUrl.pathname + fullUrl.search; full.target = '_blank'; full.rel = 'noopener';
      full.textContent = '\u2197 open full'; full.style.cssText = 'margin-left:auto;color:var(--accent,#5865f2);text-decoration:none';
      bar.append(lab, full);
      const frame = document.createElement('iframe');
      frame.src = u.pathname + u.search;
      frame.title = (node.title || 'preview') + ' - preview';
      frame.setAttribute('allow', 'autoplay; fullscreen; clipboard-write');
      frame.style.cssText = 'width:100%;height:' + (opts.pageHeight || '62vh') + ';min-height:360px;border:0;background:var(--bg-primary,#1e1e1e)';
      box.append(bar, frame);
      R('head').appendChild(box);
    }
    async function search(q, {under} = {}) {
      q = (q || '').trim();
      if (!q) { if (mode === 'search' && cur) return open(cur.uri, {push: false}); return; }
      const my = ++seq;
      mode = 'search'; lastQuery = q;
      const where = under || (cur ? visUri(providerOf(cur.uri), '') : undefined);
      let r;
      try { r = await api('search', {query: q, under: where, limit: opts.searchLimit || 40}); } catch (e) { r = {ok: false, error: String(e)}; }
      if (my !== seq || destroyed) return;
      renderCrumbs(cur || {});
      R('head').innerHTML = '';
      const body = R('body');
      if (!r || !r.ok) { body.innerHTML = msg('⚠️', esc((r && r.error) || 'search failed')); return; }
      const hits = r.hits || [];
      if (!hits.length) { body.innerHTML = msg('🔭', 'No matches for “' + esc(q) + '” in ' + esc(r.provider || 'this provider') + '.'); }
      else {
        const g = grid(hits, {search: true});
        body.replaceChildren(g.el);
      }
      if (opts.onNavigate) opts.onNavigate({search: q, hits, provider: r.provider}, api_);
    }

    nodeBehavior=window.AppUINodeBehavior?.create({id:typeof opts.route==='string'?opts.route:window.AppUINodePolicy.namespace(opts.id||opts.container.id||window.AppUINodePolicy.elementId(opts.container)),
      route:opts.route===false?false:{param:'node',alias:opts.routeAlias},pathFor:n=>n.uri,
      open:node=>open(node.uri),restore:uri=>{const target=uri||opts.uri||providers[0]?.root;return target?open(target,{push:false}):false;},
      actions:opts.contextMenuItems,refresh:()=>api_.refresh(),onError:opts.onError});
    if(scope&&nodeBehavior)scope.add(()=>nodeBehavior.destroy());

    const api_ = {
      open, search,nodeBehavior,
      nodeLink:node=>nodeBehavior?.link(node),bindNode:(element,node)=>nodeBehavior?.bind(element,node),
      rerender() {
        if (!cur) return;
        if (mode === 'search') return search(lastQuery);
        renderProviders(); renderCrumbs(cur); renderHead(cur); return renderBody(cur, seq);
      },
      refresh() { sectionCache.clear(); return cur ? open(cur.uri, {push: false}) : undefined; },
      setLayout(l) { root.classList.toggle('list', l === 'list'); },
      current() { return cur; },
      mode() { return mode; },
      providers() { return providers.slice(); },
      api,
      el: root,
      destroy() {
        destroyed = true;
        if (scope) scope.destroy(); else nodeBehavior?.destroy();
        root.remove();
      },
    };

    (async () => {
      try {
        const pr = await _providersOnce(api);
        providers = (pr && pr.providers) || [];
      } catch (_e) { providers = []; }
      if (destroyed) return;
      const start = opts.uri || (providers[0] && providers[0].root);
      if (nodeBehavior?.current()) void nodeBehavior.restore();
      else if (start) open(start, {push: false});
      else R('body').innerHTML = msg('🔌', 'No VIS providers are registered.');
    })();
    return api_;
  }
  // kindIcon: the explorer's per-kind icon, so a companion tree matches it
  return {create, providerOf, kindIcon: kind => KIND_ICON[kind] || '•'};
})();
window.AppUIVisExplorer = AppUIVisExplorer;
