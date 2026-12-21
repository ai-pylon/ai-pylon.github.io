/**
 * AppUITree  --  lazy tree with default context menus and app/tree-scoped URL routing
 *
 * Usage:
 *   const tree = AppUITree.create({
 *     container: document.getElementById('tree'),
 *     onSelect: (node) => { console.log('selected', node.path); },
 *     onExpand: (node, callback) => {
 *       fetch('/api/children?path=' + node.path).then(r => r.json()).then(children => {
 *         callback(children); // [{name, path, icon, hasChildren, data}]
 *       });
 *     },
 *     onDrop: (node, data) => { console.log('dropped on', node.path, data); },
 *     draggable: true,
 *     storageKey: 'myTree:expanded'
 *   });
 *   tree.setRoots([{name: 'Root', path: '/', hasChildren: true}]);
 *   tree.setActive('/some/path');
 *   tree.expandTo('/some/deep/path');
 *
 * Node: {name, path, icon, hasChildren, data}
 *   - name: display text
 *   - path: unique identifier / path string
 *   - icon: optional emoji or HTML
 *   - hasChildren: boolean, whether twisty should appear
 *   - data: any page-specific state
 *
 * Options:
 *   - container: DOM element for the tree
 *   - onSelect(node): called when a node is clicked
 *   - checkable: true or predicate(node), enables independent checkboxes
 *   - checkedPaths: initial checked node paths (no implicit descendant cascade)
 *   - onCheck(node, checked, paths): called when a checkbox changes
 *   - onExpand(node, callback): called when a node is expanded; callback receives children array
 *   - onDrop(node, transferData): called when something is dropped on a node
 *   - draggable: boolean (default false)  --  make tree nodes draggable
 *   - onDragStart(node, event): called when drag starts on a node
 *   - storageKey: localStorage key for expanded state (default: 'uitree:expanded')
 *   - indent: pixels per depth level (default: 12)
 *   - basePadding: base left padding (default: 8)
 *   - alignLeafIndent: reserve the disclosure-column width for leaves so
 *     file and folder names line up (default: true)
 *   - autoScrollActive: scroll the highlighted/active item into view (default true)
 *   - id: stable tree id (defaults to container.id or storageKey); routes include the app and tree
 *   - route: {param: 'node'} by default; false disables URL writes/restoration (urlRoute:false is the same)
 *     route.expandTimeoutMs: how long a restore waits for one level's onExpand (default 10000; raise it for remote listings)
 *   - autoSelectRoute: false reveals and highlights a routed node without calling onSelect
 *   - contextMenu: false disables the default menu; legacy callbacks keep their behavior
 *   - contextMenuItems(node, kind): page items, merged by default; contextMenuMode: replace | exclusive
 *   - matchFn(node, lowercasedQuery): optional custom filter predicate (default
 *     matches node.name only); return true to keep the node. Used with
 *     searchable / setFilter so a tree can match on more than the name.
 *   - decorateRow(node, rowEl, {nameEl, iconEl, twist}): optional hook to append
 *     inline controls/badges a declarative field can't express (e.g. a "write"
 *     pill or a colored type dot). Runs after the standard row is built.
 *     tree.refreshDecorations() reapplies it in place; keep decorators idempotent.
 */
const AppUITree = (function() {
  'use strict';

  // Diagnostic logging for tree expand/collapse/toggle — OFF by default so it
  // never spams the console in normal use. Opt in with
  //   localStorage.setItem('appui.treeDebug','1')   (persists)   or
  //   window.__APPUI_TREE_DEBUG = true               (this session)
  // then reload. (These logs traced a deep-link re-expand bug; kept behind the
  // flag so they're recoverable without shipping console noise.)
  let _TREE_DEBUG = null;
  function _treeDebug() {
    if (_TREE_DEBUG === null) {
      try {
        _TREE_DEBUG = !!(window.__APPUI_TREE_DEBUG) ||
          (typeof localStorage !== 'undefined' && localStorage.getItem('appui.treeDebug') === '1');
      } catch (e) { _TREE_DEBUG = false; }
    }
    return _TREE_DEBUG;
  }
  function _dbg() {
    if (!_treeDebug()) return;
    try { console.log.apply(console, arguments); } catch (e) { /* ignore */ }
  }

  function create(opts) {
    opts = Object.assign({}, opts || {});
    if (opts.urlRoute === false && opts.route === undefined) opts.route = false;
    const container = opts.container;
    if (!container) throw new Error('AppUITree: container is required');

    const storageKey = opts.storageKey || null;
    const indent = Number.isFinite(opts.indent) ? opts.indent : 12;
    const basePadding = Number.isFinite(opts.basePadding) ? opts.basePadding : 8;
    const alignLeafIndent = opts.alignLeafIndent !== false;
    const isDraggable = !!opts.draggable;
    const autoScrollActive = opts.autoScrollActive !== false;
    const checkedPaths = new Set(opts.checkedPaths || []);
    const rowDecorations = new WeakMap();
    function setCheckedPaths(paths) {
      checkedPaths.clear();
      for (const path of paths || []) checkedPaths.add(path);
      container.querySelectorAll('.tree-checkbox').forEach(input => {
        input.checked = checkedPaths.has(input.closest('.tree-row').dataset.path);
      });
    }

    let expandedState = {};
    if (storageKey) {
      expandedState = AppUIStorage.getJSON(storageKey, {}) || {};
    }
    const restoreLimit = opts.restoreLimit === false ? Infinity : Math.max(0, Number(opts.restoreLimit ?? 30));
    const savedOpen = Object.keys(expandedState).filter(path => expandedState[path]);
    const deferredRestore = new Set(savedOpen.slice(0, Math.max(0, savedOpen.length - restoreLimit)));
    const restoreRows = new WeakMap();
    const restoreObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        restoreObserver.unobserve(entry.target);
        const restore = restoreRows.get(entry.target);
        if (!destroyed && restore) restore();
      }
    }) : null;
    opts._restoreVisible = function (row, node, restore) {
      const more = node.data?.loadMore && opts.autoLoadMore !== false;
      if (restoreObserver && (deferredRestore.has(node.path) || more)) {
        restoreRows.set(row, () => {
          if (deferredRestore.has(node.path) || (more && expandedState[node.path] !== false)) restore();
        });
        restoreObserver.observe(row);
      }
    };

    let destroyed = false;
    let activationTimer = null;
    const scrollFrames = new Set();
    // Pending chunked-append rAF ids, cancelled on destroy / collapse so a huge
    // folder's in-flight build stops cleanly.
    const buildFrames = new Set();
    // FREEZE FIX: build a node's children in CHUNKS across animation frames when
    // there are many siblings. A folder with thousands of entries otherwise
    // appends thousands of row subtrees in ONE synchronous pass → the tab
    // freezes (same class of bug as the sysdoc outline). Small sets build
    // synchronously (instant); large sets paint the first chunk immediately and
    // stream the rest, keeping the UI responsive. `depthFor(child)` yields the
    // child's depth (roots use 0; children use parent depth + 1).
    const _CHUNK = 120;
    // opts.virtualLevels: a level with thousands of siblings is windowed (tree-virtual.js); null until built below
    let virtual = null;
    function _appendChildren(childContainer, childNodes, depthFor) {
      const nodes = childNodes || [];
      const owner = childContainer.parentElement?.querySelector(':scope > .tree-row')?.dataset.path;
      if (owner != null) {
        for (const old of childrenByPath.get(owner) || []) forgetNode(old);
        childrenByPath.set(owner, nodes.map(n => n.path));
      }
      for (const node of nodes) { parentOf.set(node, owner != null ? nodesByPath.get(owner) : null); nodesByPath.set(node.path, node); }
      if (virtual) { virtual.release(childContainer); if (virtual.mount(childContainer, nodes, depthFor)) return; }
      if (nodes.length <= _CHUNK) {
        const frag = document.createDocumentFragment();
        for (const c of nodes) frag.appendChild(_buildNode(c, depthFor(c), false));
        childContainer.appendChild(frag);
        return;
      }
      let i = 0;
      // Tag this container's in-flight build so a collapse/re-expand supersedes it.
      const token = (childContainer.__buildTok = (childContainer.__buildTok || 0) + 1);
      const step = () => {
        if (destroyed || childContainer.__buildTok !== token) return;
        const frag = document.createDocumentFragment();
        const end = Math.min(nodes.length, i + _CHUNK);
        for (; i < end; i++) frag.appendChild(_buildNode(nodes[i], depthFor(nodes[i]), false));
        childContainer.appendChild(frag);
        if (i < nodes.length) {
          const f = requestAnimationFrame(step);
          buildFrames.add(f);
        }
      };
      const f = requestAnimationFrame(step);
      buildFrames.add(f);
    }
    function listen(target, event, callback) {
      const guarded = e => {if (!destroyed) callback(e);};
      target.addEventListener(event, guarded);
      return guarded;
    }
    let activePath = null;
    let roots = [];
    let _filteredRoots = null; // null = no filter active
    let filterText = '';
    const policy = window._AppUITreePolicy;
    const nodesByPath = new Map();
    const rowsByPath = new Map(), childrenByPath = new Map();
    // the children each node's onExpand / setChildren delivered, kept for the FILTER: a lazily loaded row (a
    // provider's collections, a folder's files) is searchable once loaded, even after its parent collapsed
    const loadedKids = new Map();
    const activeRows = new Set(), rowKey = path => String(path ?? '').replace(/\\/g, '/');
    opts._clearActive = () => { for (const row of activeRows) row.classList.remove('active'); activeRows.clear(); };
    opts._activateRow = row => activeRows.add(row);
    let parentOf = new WeakMap();
    const expandTasks = new Map();
    let restoreAbort = null;
    let routeGeneration = 0, filterTimer = null, menuGeneration = 0;
    let filterGeneration = 0;
    function rowsFor(path) {
      const key = rowKey(path), rows = rowsByPath.get(key);
      if (!rows) return [];
      for (const row of rows) if (!container.contains(row)) rows.delete(row);
      if (!rows.size) rowsByPath.delete(key);
      return [...rows];
    }
    function forgetRows(el) {
      const rows = el.matches?.('.tree-row') ? [el] : [...(el.querySelectorAll?.('.tree-row') || [])];
      for (const row of rows) if (!container.contains(row)) {
        const key = rowKey(row.dataset.path), set = rowsByPath.get(key); set?.delete(row); if (!set?.size) rowsByPath.delete(key);
        activeRows.delete(row);
      }
    }
    const rowObserver = typeof MutationObserver === 'function' ? new MutationObserver(records => {
      for (const record of records) for (const el of record.removedNodes) forgetRows(el);
    }) : null;
    rowObserver?.observe(container, {childList: true, subtree: true});
    function forgetNode(path) {
      for (const child of childrenByPath.get(path) || []) forgetNode(child);
      childrenByPath.delete(path); nodesByPath.delete(path);
    }
    // Routes are keyed by the tree's DOM identity (?<dom-key>=<node path>), the same
    // for every page; the older storageKey-based id is still read from old links.
    const routeId = opts.route?.id || policy?.namespace(opts.id || (policy.domKey ? policy.domKey(container) : container.id || storageKey || policy.elementId(container)));
    const legacyRouteId = !opts.route?.id && policy ? policy.namespace(opts.id || container.id || storageKey || policy.elementId(container)) : null;
    // A parent is implied when the child path extends it ('' is the prefix of every path).
    const impliedBy = (path, parent) => parent === '' || path.startsWith(parent.endsWith('/') ? parent : parent + '/');
    // The ancestor chain a link can be restored from without a stored trail:
    // the deepest root that prefixes `want`, then one path segment per level.
    function chainFor(want) {
      const root = roots.filter(n => impliedBy(want, n.path)).sort((a,b) => b.path.length - a.path.length)[0];
      if (!root) return null;
      const chain = [root.path];
      const rest = root.path === '' ? want : want.slice(root.path.length + (root.path.endsWith('/') ? 0 : 1));
      let acc = root.path.replace(/\/$/, '');
      for (const part of rest.split('/')) { acc = acc ? acc + '/' + part : part; chain.push(acc); }
      return chain;
    }
    function trailFor(node) {
      node = nodesByPath.get(node.path) || node;
      const trail = [];
      const seen = new Set();
      for (let parent = parentOf.get(node); parent && !seen.has(parent); parent = parentOf.get(parent)) {
        seen.add(parent); trail.unshift(parent.path);
      }
      if (trail.every(parent => parent !== '' && impliedBy(node.path, parent))) return [];
      const derived = chainFor(node.path);
      return derived && JSON.stringify(derived.slice(0, -1)) === JSON.stringify(trail) ? [] : trail;
    }
    async function restoreNode(want, trail, context = {}) {
      // a level that answers slower than this (a remote listing) ends the restore; route.expandTimeoutMs raises it
      const expandTimeoutMs = Math.max(1000, Number(opts.route?.expandTimeoutMs) || 10000);
      if (destroyed) return false;
      if (want == null) { setActive(''); opts.onRouteEmpty?.(); return true; }
      restoreAbort?.abort(); const request = new AbortController(); restoreAbort = request;
      const signal = request.signal;
      context.signal?.addEventListener('abort',()=>request.abort(),{once:true});
      if(context.signal?.aborted)return false;
      const generation = ++routeGeneration;
      let chain = trail.length ? trail.concat(want) : [want];
      if (!trail.length && !nodesByPath.has(want)) chain = chainFor(want) || chain;
      for (const [index, path] of chain.slice(0, -1).entries()) {
        const node = nodesByPath.get(path);
        if (!node || destroyed) return false;
        const children = node.children || (opts.onExpand ? await policy.load(() => new Promise(resolve => {
          const timer = setTimeout(() => resolve(null), expandTimeoutMs);
          try { opts.onExpand(node, children => { clearTimeout(timer); resolve(children); }); }
          catch (_) { clearTimeout(timer); resolve(null); }
        }), {signal, priority: 10}) : null);
        if (destroyed || generation !== routeGeneration || signal.aborted || !children) return false;
        setChildren(path, children);
        const seen = new Set();
        while (!nodesByPath.has(chain[index + 1])) {
          const current = childrenByPath.has(path) ? childrenByPath.get(path).map(p=>nodesByPath.get(p)).filter(Boolean) : node.children || [];
          const pager = current.find(n => n.data?.more || n.data?.morePager || n.data?.kind === 'more' || n.data?.loadMore);
          if (!pager || seen.has(pager.path)) return false;
          seen.add(pager.path);
          const result = await policy.load(() => opts.onLoadMore ? opts.onLoadMore(pager, node) : selectHost?.(pager), {signal, priority: 10});
          if (destroyed || generation !== routeGeneration || signal.aborted) return false;
          if(Array.isArray(result))setChildren(path,result);
        }
      }
      if (!nodesByPath.has(want) || destroyed || signal.aborted || generation !== routeGeneration) return false;
      setActive(want);
      if (opts.autoSelectRoute !== false) selectHost?.(nodesByPath.get(want));
      return true;
    }
    const selectHost = opts.onSelect;
    const restore = (want, trail, context) => opts.route?.reveal ? opts.route.reveal(want, trail, context) : restoreNode(want, trail, context);
    const legacyMenu = typeof opts.contextMenu==='function'?opts.contextMenu:null;
    const behavior = opts.nodeBehavior || window.AppUINodeBehavior?.create({id:routeId,
      route:opts.route===false?false:{...(opts.route||{}),param:opts.route?.param||'node',trailFor,legacy:legacyRouteId&&legacyRouteId!==routeId?[legacyRouteId]:[]},
      restore, open:node=>{setActive(node.path);expandTo(node.path,{includeSelf:false});return selectHost?.(node);},
      actions:(opts.contextMenuItems||legacyMenu)?node=>opts.contextMenuItems?opts.contextMenuItems(node,roots.includes(node)?'root':node.hasChildren!==false?'folder':'file'):legacyMenu(node):undefined,onCommand:opts.onContextCommand||opts.onCommand,menuMode:opts.contextMenuMode,
      hideDefaults:opts.hideContextMenuItems,copyPathFor:opts.copyPathFor|| (n=>n.data?.file?.path??n.data?.rootBase??n.path),
      expandAll,collapseAll,refresh:node=>opts.onRefresh?opts.onRefresh(node):refresh(),onError:opts.onError});
    const route = behavior?.route || policy?.route({id:routeId,param:opts.route?.param||'node',enabled:opts.route!==false,reveal:restore,trailFor,legacy:legacyRouteId&&legacyRouteId!==routeId?[legacyRouteId]:[]});
    opts._nodeLink = node => behavior?.link(node) || route?.link(node) || null;
    opts.onSelect = node => {restoreAbort?.abort();routeGeneration++;menuGeneration++;if(behavior)behavior.persist(node);else route?.persist(node);return selectHost?.(node);};
    function defaultMenuItems(node) {return behavior?.defaults(node)||policy?.menu(node,{link:n=>route.link(n),expandAll,collapseAll,refresh})||[];}
    if(opts.contextMenu!==false&&!opts.onContextMenu&&behavior){
      opts.contextMenu=null;
      opts.onContextMenu=(node,event)=>behavior.showContext(node,event);
    }

    // Search support
    let _searchEl = null;
    if (opts.searchable) {
      _searchEl = document.createElement('input');
      _searchEl.type = 'text';
      _searchEl.className = 'tree-search';
      _searchEl.placeholder = opts.searchPlaceholder || 'Search...';
      _searchEl.style.cssText = 'width:100%;padding:5px 8px;border:1px solid var(--border);border-radius:4px;background:var(--bg-elevated);color:var(--text-primary);font-size:12px;margin-bottom:6px;box-sizing:border-box;';
      container.before(_searchEl);
      listen(_searchEl, 'input', () => { clearTimeout(filterTimer); const query = _searchEl.value; filterTimer = setTimeout(() => setFilter(query), 120); });
    }

    function setFilter(query) {
      if (destroyed) return;
      clearTimeout(filterTimer);
      const generation = ++filterGeneration;
      filterText = String(query || '').trim().toLowerCase();
      if (_searchEl) _searchEl.value = String(query || '');
      if (filterText && (nodesByPath.size > 2000 || roots.length > 2000)) {
        const marks = new Set(), steps = filterSteps(roots, filterText, marks);
        return new Promise(resolve => {
          function advance() {
            if (destroyed || generation !== filterGeneration) { resolve(false); return; }
            const began = performance.now(); let step, count = 0;
            do { step = steps.next(); count++; } while (!step.done && count < 500 && performance.now() - began < 5);
            if (!step.done) { setTimeout(advance, 0); return; }
            for (const path of marks) { expandedState[path] = true; deferredRestore.delete(path); }
            _filteredRoots = step.value; _saveState(); _render(); resolve(true);
          }
          advance();
        });
      }
      _filteredRoots = filterText ? _filterNodes(roots, filterText) : null;
      _saveState();
      _render();
    }

    function* filterSteps(nodes, query, marks, seen = new Set()) {
      const result = [], match = typeof opts.matchFn === 'function' ? opts.matchFn : n => (n.name || '').toLowerCase().includes(query);
      for (const node of nodes) {
        const own = node.children?.length ? node.children : node.data?.children || [];
        // a lazy node's children are the ones its onExpand delivered (never an ancestor again: no cycle)
        const lazy = !own.length && !seen.has(node.path) ? loadedKids.get(node.path) || [] : [];
        const kids = own.length ? own : lazy;
        if (lazy.length) seen.add(node.path);
        const children = kids.length ? yield* filterSteps(kids, query, marks, seen) : [];
        if (lazy.length) seen.delete(node.path);
        if (match(node, query) || children.length) {
          const clone = {...node};
          if (children.length) {
            // matches under a lazy node are drawn INLINE: expanding it would ask onExpand for the whole list again
            if (node.children?.length || lazy.length) clone.children = children;
            else clone.data = {...clone.data, children};
            clone.hasChildren = true; marks.add(clone.path);
          }
          result.push(clone);
        }
        yield;
      }
      return result;
    }

    function _filterNodes(nodes, query, seen = new Set()) {
      const result = [];
      // A caller may match on more than the name (e.g. the catalog tree matches
      // a tool's description too) via opts.matchFn(node, query) → boolean. The
      // query passed in is already lowercased. Default stays name-only.
      const matchFn = (typeof opts.matchFn === 'function') ? opts.matchFn : null;
      for (const node of nodes) {
        const nameMatch = matchFn ? !!matchFn(node, query) : (node.name || '').toLowerCase().includes(query);
        // Children can live inline (node.children — what the renderer expands)
        // OR under node.data.children; recurse whichever is present so the
        // filter's auto-expand matches how the tree actually renders.
        const own = (node.children && node.children.length) ? node.children
          : (node.data?.children || []);
        // a lazy node: the children its onExpand / setChildren delivered (never an ancestor again: no cycle)
        const lazy = !own.length && !seen.has(node.path) ? (loadedKids.get(node.path) || []) : [];
        const kids = own.length ? own : lazy;
        if (lazy.length) seen.add(node.path);
        const children = kids.length ? _filterNodes(kids, query, seen) : [];
        if (lazy.length) seen.delete(node.path);
        if (nameMatch || children.length > 0) {
          const clone = Object.assign({}, node);
          if (children.length > 0) {
            // Write the filtered children back to WHERE this node carries them,
            // so the renderer (node.children) and any data.children consumer agree;
            // matches under a lazy node are drawn INLINE (its onExpand would list everything again).
            if ((node.children && node.children.length) || lazy.length) clone.children = children;
            else clone.data = Object.assign({}, clone.data, { children });
            clone.hasChildren = true;
            // Auto-expand matching groups
            expandedState[clone.path] = true; deferredRestore.delete(clone.path);
          }
          result.push(clone);
        }
      }
      return result;
    }

    function _saveState() {
      if (storageKey) AppUIStorage.setJSON(storageKey, expandedState);
    }

    function _isExpanded(path) {
      return !!expandedState[path] && !deferredRestore.has(path);
    }

    function _setExpanded(path, expanded) {
      if (destroyed) return;
      deferredRestore.delete(path);
      if (expanded) { delete expandedState[path]; expandedState[path] = true; }
      // a COLLAPSE is remembered explicitly (false), so a node that carries INLINE children - drawn
      // expanded by default - stays collapsed across a re-render / reload (absent = never toggled)
      else { expandedState[path] = false; expandTasks.get(path)?.abort(); }
      _saveState();
    }

    // true when the user collapsed this node (vs. never toggled it)
    function _isCollapsed(path) { return deferredRestore.has(path) || expandedState[path] === false; }

    function setRoots(nodes) {
      if (destroyed) return;
      routeGeneration++; menuGeneration++;
      filterGeneration++;
      restoreAbort?.abort(); expandTasks.forEach(ctl => ctl.abort()); expandTasks.clear();
      nodesByPath.clear();
      childrenByPath.clear(); rowsByPath.clear(); parentOf = new WeakMap();
      loadedKids.clear();                        // new roots: what was loaded under the old ones is stale
      roots = nodes || [];
      _filteredRoots = filterText ? _filterNodes(roots, filterText) : null;
      _render();
      if(opts.route?.autoRestore!==false)route?.restore().catch(error => _dbg('Tree route unavailable', error));
    }

    function _render() {
      restoreObserver?.disconnect();
      if (destroyed) return;
      if (virtual) virtual.releaseAll();
      nodesByPath.clear(); childrenByPath.clear(); rowsByPath.clear(); activeRows.clear();
      container.replaceChildren();
      const displayRoots = _filteredRoots !== null ? _filteredRoots : roots;
      _appendChildren(container, displayRoots, () => 0);
    }

    const buildNode = AppUITreeRendering.create({ rowDecorations, checkedPaths, getActivePath: () => activePath, setActivePath: value => { activePath = value; }, _isExpanded, _isCollapsed, basePadding, indent, alignLeafIndent, listen, _dbg, _toggleNode, container, opts, isDraggable, _clearDragOver, _setExpanded, appendChildren: (c, nodes, depth) => _appendChildren(c, nodes, () => depth) });
    function _buildNode(node, depth, isRoot) {
      nodesByPath.set(node.path, node);
      const wrap = buildNode(node, depth, isRoot), row = wrap.querySelector(':scope > .tree-row');
      if (row) { const key = rowKey(node.path); if (!rowsByPath.has(key)) rowsByPath.set(key, new Set()); rowsByPath.get(key).add(row); if (row.classList.contains('active')) activeRows.add(row); }
      return wrap;
    }

    function _toggleNode(node, container, twist, depth, forceOpen, row) {
      const expanded = _isExpanded(node.path);
      // a row of a WINDOWED level opens: its subtree changes the row heights, so the level becomes a plain one
      // first; the rebuilt row finds itself expanded and re-enters here with forceOpen
      if (virtual && !forceOpen && !expanded) {
        const vlevel = virtual.levelOf(container.parentElement);
        if (vlevel) { _setExpanded(node.path, true); virtual.devirtualize(vlevel); return; }
      }
      _dbg("[tree] toggle", (node && node.path), expanded ? (forceOpen ? "(re-expand)" : "→collapse") : "→expand", "forceOpen=" + !!forceOpen);
      if (expanded && !forceOpen) {
        // Collapse
        _setExpanded(node.path, false);
        twist.__spinTok = (twist.__spinTok || 0) + 1; twist.classList.remove('is-loading');
        container.replaceChildren();
        if (virtual) virtual.purge();
        twist.textContent = '▸';
        row?.setAttribute('aria-expanded', 'false');
        return;
      }

      // Expand
      _setExpanded(node.path, true);
      twist.textContent = '▾';
      row?.setAttribute('aria-expanded', 'true');

      // INLINE children and no onExpand (e.g. the charts library): build them again. A collapse
      // emptied the container and nothing else would refill it - the node showed open but empty.
      // (A tree WITH onExpand keeps asking it: its inline children may only be a first seed.)
      if (!opts.onExpand && node.children && node.children.length) {
        container.replaceChildren();
        _appendChildren(container, node.children, () => depth + 1);
        return;
      }

      if (!opts.onExpand) return;

      // Show a spinner on the twist while children load (async backends like the
      // GitLab link tree or a remote scope can take a moment). Restore the arrow
      // when done() fires. Guard with a token so a fast collapse/re-expand can't
      // let a stale callback flip the arrow back.
      const _spinTok = (twist.__spinTok = (twist.__spinTok || 0) + 1);
      twist.textContent = '';
      twist.classList.add('is-loading');
      let _spun = true;
      const _stopSpin = () => {
        if (!_spun || twist.__spinTok !== _spinTok) return;
        _spun = false;
        twist.classList.remove('is-loading');
        twist.textContent = _isExpanded(node.path) ? '▾' : '▸';
      };

      expandTasks.get(node.path)?.abort();
      const ctl = new AbortController(); expandTasks.set(node.path, ctl);
      const run = policy?.load || (task => Promise.resolve().then(task));
      run(() => new Promise(resolve => {
        const timer = setTimeout(() => { _stopSpin(); resolve(null); }, 30000);
        const done = childNodes => {
          clearTimeout(timer); resolve(childNodes);
          if (Array.isArray(childNodes)) loadedKids.set(node.path, childNodes);
          if (destroyed || ctl.signal.aborted || !_isExpanded(node.path) || twist.__spinTok !== _spinTok) return;
          _stopSpin(); container.replaceChildren(); _appendChildren(container, childNodes, () => depth + 1);
        };
        try { opts.onExpand(node, done); } catch (_) { clearTimeout(timer); _stopSpin(); resolve(null); }
      }), {signal: ctl.signal, priority: forceOpen ? 0 : 5}).finally(() => {
        if (expandTasks.get(node.path) === ctl) expandTasks.delete(node.path);
      });
    }

    function _clearDragOver() {
      container.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
    }

    function setActive(path) {
      if (destroyed) return;
      activePath = path;
      const normalized = path ? path.replace(/\\/g, '/') : '';
      opts._clearActive();
      let _matched = false;
      rowsFor(path).forEach(r => {
        const rpath = (r.dataset.path || '').replace(/\\/g, '/');
        if (rpath === normalized || r.dataset.path === path) {
          _matched = true;
          r.classList.add('active');
          activeRows.add(r);
          if (autoScrollActive) {
            // Defer until after the current render/expand layout has settled;
            // otherwise a newly revealed child can still be outside the
            // sidebar's scroll viewport.
            let frame;
            frame = requestAnimationFrame(() => {
              scrollFrames.delete(frame);
              if (!destroyed && r.isConnected) r.scrollIntoView({block: 'nearest', inline: 'nearest'});
            });
            scrollFrames.add(frame);
          }
        }
      });
      // not rendered: it may sit outside the window of a windowed level - make those levels plain and look again
      if (!_matched && path && virtual?.reveal(path)) {
        for (const row of rowsFor(path)) { row.classList.add('active'); _matched = true; }
      }
    }

    function highlight(path) {
      setActive(path);
    }

    function expandTo(path, options) {
      if (destroyed) return;
      // Diagnostic: surface every programmatic expand request (helps trace why a
      // deep-link group does/doesn't open). Gated behind the tree-debug flag.
      _dbg("[tree] expandTo", path, options || {});
      if (virtual) virtual.devirtualizeAll();   // the target row may be outside a window
      // Mark all ancestors as expanded, then re-render
      const includeSelf = !!(options && options.includeSelf);
      const normalized = path.replace(/\\/g, '/');
      const parts = normalized.split('/');
      // FAST PATH — avoid the full _render() tree rebuild (which re-toggles every
      // root + every open folder, the visible "tree refreshes when it expands"
      // churn) when nothing actually needs to change: if every ancestor (and the
      // target, when includeSelf) is ALREADY expanded, just ensure the row is
      // active and return. _render() only needs to run when an expand-state bit
      // actually flips.
      let _needsRender = false;
      {
        let acc = '';
        for (let i = 0; i < parts.length - (includeSelf ? 0 : 1); i++) {
          acc += (i > 0 ? '/' : '') + parts[i];
          if (acc && !_isExpanded(acc) && !_isExpanded(acc.replace(/\//g, '\\'))) { _needsRender = true; break; }
        }
      }
      if (!_needsRender) {
        // Already in the desired expand-state → no rebuild. Just (re)activate the
        // target row if it's present (cheap, class-only; no re-render).
        try {
          let found = container.querySelector('.tree-row[data-path="' + CSS.escape(path) + '"]')
                   || container.querySelector('.tree-row[data-path="' + CSS.escape(normalized) + '"]');
          if (found) { setActive(found.dataset.path); }
        } catch (e) {}
        return;
      }
      let accumulated = '';
      for (let i = 0; i < parts.length - (includeSelf ? 0 : 1); i++) {
        accumulated += (i > 0 ? '/' : '') + parts[i];
        if (accumulated) {
          // Try both forward-slash and backslash versions
          _setExpanded(accumulated, true);
          _setExpanded(accumulated.replace(/\//g, '\\'), true);
        }
      }
      // Also expand with original separators
      const origParts = path.split(/[\/\\]/);
      let origAcc = '';
      for (let i = 0; i < origParts.length - (includeSelf ? 0 : 1); i++) {
        origAcc += (i > 0 ? '\\' : '') + origParts[i];
        if (origAcc) _setExpanded(origAcc, true);
      }
      _render();
      // Retry setActive until node appears (async children loading)
      let retries = 0;
      if (activationTimer) clearTimeout(activationTimer);
      function tryActivate() {
        if (destroyed) return;
        // Try matching with both separators
        let found = container.querySelector('.tree-row[data-path="' + CSS.escape(path) + '"]');
        if (!found) found = container.querySelector('.tree-row[data-path="' + CSS.escape(normalized) + '"]');
        if (!found) found = container.querySelector('.tree-row[data-path="' + CSS.escape(path.replace(/\//g, '\\')) + '"]');
        if (found) {
          setActive(found.dataset.path);
        } else if (retries < 20) {
          retries++;
          activationTimer = setTimeout(tryActivate, 200);
        }
      }
      tryActivate();
    }

    function refresh() {
      if (destroyed) return;
      _render();
      if (activePath) setActive(activePath);
    }

    // Reveal a deep path by EXPANDING each ancestor and INJECTING its children,
    // then highlight + scroll the leaf — the generic deep-link / tree-navigation
    // primitive shared by every lazy AppUITree (NRM, MOM, …).
    //
    // `path`   — the full node path of the target leaf (same separator the tree
    //            uses for node.path), INCLUDING the rootPath prefix. e.g.
    //            "28.541/ManagedElement/GNBDUFunction/RRMPolicyRatio".
    // `opts.rootPath` — the node path whose children are the FIRST descend level
    //            (e.g. the spec node "28.541"); the leading part of `path`. The
    //            remaining segments after it are the ones we descend. Default ''.
    // `opts.getChildren(ancestorPath, index)` — REQUIRED for a lazy tree: returns
    //            (or resolves to) the child node array to inject UNDER
    //            `ancestorPath` (the node just opened); `index` is 0 for the
    //            rootPath level, 1 for its child, … Return falsy to stop.
    //            Omit for an already-rendered tree (falls back to expandTo).
    // `opts.select` — setActive the leaf when done (default true).
    // Returns Promise<bool> (revealed the leaf?).
    async function revealPath(path, opts2) {
      if (destroyed) return false;
      opts2 = opts2 || {};
      const getChildren = opts2.getChildren;
      const sep = path.indexOf('\\') >= 0 && path.indexOf('/') < 0 ? '\\' : '/';
      const rootPath = opts2.rootPath != null ? String(opts2.rootPath) : '';
      let rest = path;
      if (rootPath && path.indexOf(rootPath + sep) === 0) rest = path.slice(rootPath.length + 1);
      else if (rootPath && path === rootPath) rest = '';
      const segs = rest.split(/[\/\\]/).filter(Boolean);
      if (!segs.length) return false;
      if (typeof getChildren !== 'function') { expandTo(path, { includeSelf: false }); return true; }
      // ancestorPath starts at rootPath; inject its children (segment 0's level),
      // then descend: ancestorPath grows by one segment each step.
      let ancestorPath = rootPath;
      for (let i = 0; i < segs.length; i++) {
        let kids = null;
        try { kids = await Promise.resolve(getChildren(ancestorPath, i)); } catch (e) { kids = null; }
        if (!kids || !kids.length) { return i > 0; }
        try { setChildren(ancestorPath, kids); } catch (e) { /* best-effort */ }
        ancestorPath = ancestorPath ? ancestorPath + sep + segs[i] : segs[i];
        if (i === segs.length - 1) break;   // leaf reached; its own children not needed
      }
      if (opts2.select !== false) setActive(path);
      return true;
    }

    function setChildren(path, children) {
      if (destroyed) return;
      loadedKids.set(path, children || []);
      for (const old of childrenByPath.get(path) || []) forgetNode(old);
      childrenByPath.set(path, (children || []).map(n => n.path));
      for (const child of children || []) nodesByPath.set(child.path, child);
      _setExpanded(path, true);
      const normalized = path.replace(/\\/g, '/');
      const rows = rowsFor(path);
      for (const row of rows) {
        const rpath = (row.dataset.path || '').replace(/\\/g, '/');
        if (rpath === normalized || row.dataset.path === path) {
          const wrap = row.closest('.tree-node-wrap');
          if (!wrap) break;
          const childContainer = wrap.querySelector('.tree-children');
          if (!childContainer) break;
          const twist = row.querySelector('.twisty');
          if (twist) twist.textContent = '▾';
          row.setAttribute('aria-expanded', 'true');
          const pl = parseInt(row.style.paddingLeft) || 0;
          const depth = Math.round((pl - basePadding) / indent);
          childContainer.replaceChildren();
          _appendChildren(childContainer, children, () => depth + 1);
          break;
        }
      }
    }

    function getExpanded() {
      return { ...expandedState };
    }

    function setExpanded(states) {
      if (destroyed) return;
      deferredRestore.clear();
      expandedState = states || {};
      _saveState();
    }

    // every expandable node the tree knows: inline children in the node data (all depths, rendered or not - a
    // collapsed or windowed level has no DOM rows) plus the rendered rows (lazy children loaded by onExpand).
    // -> [{path, depth}] (depth 0 = a root)
    function _expandablePaths(maxDepth) {
      const out = new Map();
      (function walk(nodes, depth) {
        (nodes || []).forEach(n => {
          if (!n || !n.path) return;
          const kids = (n.children && n.children.length) ? n.children : (n.data && n.data.children) || [];
          if (n.hasChildren === false && !kids.length) return;
          if (maxDepth == null || depth < maxDepth) out.set(n.path, depth);
          if (kids.length) walk(kids, depth + 1);
        });
      })(roots, 0);
      container.querySelectorAll('.tree-node-wrap').forEach(wrap => {
        const row = wrap.querySelector(':scope > .tree-row') || wrap.querySelector('.tree-row');
        if (!row || !row.dataset.path || !row.classList.contains('tree-folder') || out.has(row.dataset.path)) return;
        let depth = 0;
        for (let p = wrap.parentElement; p && p !== container; p = p.parentElement) if (p.classList && p.classList.contains('tree-node-wrap')) depth++;
        if (maxDepth == null || depth < maxDepth) out.set(row.dataset.path, depth);
      });
      return out;
    }

    function collapseAll() {
      if (destroyed) return;
      deferredRestore.clear();
      restoreAbort?.abort(); routeGeneration++; expandTasks.forEach(ctl => ctl.abort()); expandTasks.clear();
      // a node with INLINE children is drawn open unless it is explicitly collapsed (false): clearing the state alone
      // re-opened all of them (the coverage tree did not react to 'Collapse all' at all)
      const next = {};
      _expandablePaths().forEach((_d, path) => { next[path] = false; });
      expandedState = next;
      _saveState();
      _render();
    }

    // expandAll(maxDepth?): open every node the tree knows - inline children at every depth, and the rendered rows
    // (lazy children that were never loaded cannot be opened); maxDepth limits it to that many levels below the roots
    function expandAll(maxDepth) {
      if (destroyed) return;
      deferredRestore.clear();
      const depth = typeof maxDepth === 'number' && maxDepth > 0 ? maxDepth : null;
      virtual?.devirtualizeAll?.();
      // repeat until nothing new opens: rendering an opened level draws rows whose (already loaded) children were not
      // visible to the previous pass (bounded; children that were never loaded stay closed - no request per node)
      for (let pass = 0; pass < 12; pass++) {
        let added = 0;
        _expandablePaths(depth).forEach((_d, path) => {
          if (expandedState[path] !== true) { added++; delete expandedState[path]; expandedState[path] = true; }
        });
        // nodes collapsed earlier (explicit false) that are neither drawn nor in the node data - lazily loaded children
        // under a closed parent: they were seen as expandable, so 'Expand all' opens them too (not with a depth limit:
        // their depth is unknown)
        if (depth == null) Object.keys(expandedState).forEach(path => { if (expandedState[path] === false) { added++; expandedState[path] = true; } });
        if (!added && pass) break;
        _render();
        if (!added) break;
      }
      _saveState();
    }

    virtual = AppUITreeVirtual.create({ container, opts, buildNode: (...a) => _buildNode(...a), isExpanded: _isExpanded });
    const _mutations = AppUITreeMutations.create({ container, basePadding, indent, _buildNode, isDestroyed: () => destroyed });
    // an optimistic row insert/remove edits the level's DOM directly: a windowed level becomes a plain one first
    const insertNode = (...a) => { virtual.devirtualizeAll(); return _mutations.insertNode(...a); };
    const removeNode = (...a) => { virtual.devirtualizeAll(); forgetNode(a[0]); return _mutations.removeNode(...a); };

    function expandToLevel(level) {
      if (destroyed) return;
      // Collapse everything, then expand nodes at depth < level
      expandedState = {};
      function _walkNodes(nodes, depth) {
        if (depth >= level) return;
        (nodes || []).forEach(node => {
          if (node.hasChildren !== false) {
            expandedState[node.path] = true;
          }
        });
      }
      _walkNodes(roots, 0);
      // For deeper levels, we need the loaded children  --  re-render triggers expansion
      _saveState();
      _render();
    }

    const keyboard = AppUITreeKeyboard.bind({container, listen});

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      filterGeneration++;
      restoreAbort?.abort(); expandTasks.forEach(ctl => ctl.abort()); expandTasks.clear();
      routeGeneration++; menuGeneration++; clearTimeout(filterTimer); rowObserver?.disconnect(); rowsByPath.clear(); childrenByPath.clear();
      if (virtual) virtual.releaseAll();
      if (activationTimer) clearTimeout(activationTimer);
      activationTimer = null;
      scrollFrames.forEach(frame => cancelAnimationFrame(frame));
      scrollFrames.clear();
      buildFrames.forEach(frame => cancelAnimationFrame(frame));
      buildFrames.clear();
      keyboard.destroy();
      if(behavior)behavior.destroy();else route?.destroy();nodesByPath.clear();
      restoreObserver?.disconnect();
      _searchEl?.remove();
      _searchEl = null;
      roots = []; _filteredRoots = null; filterText = ''; activePath = null; expandedState = {}; loadedKids.clear();
      container.replaceChildren();
    }

    return {
      destroy,
      isDestroyed: function () { return destroyed; },
      setRoots,
      setCheckedPaths,
      getCheckedPaths: () => [...checkedPaths],
      refreshDecorations() {
        if (destroyed) return;
        container.querySelectorAll('.tree-row').forEach(row => rowDecorations.get(row)?.());
      },
      setFilter,
      setActive,
      highlight,
      setChildren,
      expandTo,
      revealPath,
      refresh,
      getExpanded,
      diagnostics: () => ({id: routeId, nodes: nodesByPath.size, rows: [...rowsByPath.values()].reduce((n, rows) => n + [...rows].filter(r => container.contains(r)).length, 0)}),
      defaultMenuItems,nodeBehavior:behavior,
      nodeLink: node => behavior?.link(node)||route?.link(node),
      persistSelection:node=>behavior?behavior.persist(node):route?.persist(node),
      routeValue:()=>route?.current?.(),restoreRoute:()=>route?.restore(),clearRoute:()=>route?.clear?.(),
      showContextMenu:(node,event)=>behavior?.showContext(node,event),
      bindNode:(element,nodeOrGetter,settings)=>behavior?.bind(element,nodeOrGetter,settings),
      setExpanded,
      collapseAll,
      expandAll,
      expandToLevel,
      insertNode,
      removeNode
    };
  }

  return { create };
})();
window.AppUITree = AppUITree;

/**
 * Connect an AppUIEventBus to this tree for live file updates.
 * Handles: dir_created, deleted, renamed events on the 'files' channel.
 *
 * Usage: AppUITree.connectEventBus(tree, bus, rootPath)
 */
AppUITree.connectEventBus = function(tree, bus, rootPath) {
    // Handle directory creation
    bus.on('files', 'dir_created', (data) => {
        const path = data.path || '';
        if (!path.startsWith(rootPath)) return;
        const sep = path.includes('/') ? '/' : '\\';
        const parent = path.substring(0, path.lastIndexOf(sep));
        const name = path.substring(path.lastIndexOf(sep) + 1);
        tree.insertNode(parent, { name, type: 'dir' });
    });

    // Handle deletion
    bus.on('files', 'deleted', (data) => {
        const path = data.path || '';
        if (!path.startsWith(rootPath)) return;
        tree.removeNode(path);
    });

    // Handle rename
    bus.on('files', 'renamed', (data) => {
        const oldPath = data.old_path || '';
        const newPath = data.path || '';
        if (!oldPath.startsWith(rootPath) && !newPath.startsWith(rootPath)) return;
        // Remove old, insert new
        tree.removeNode(oldPath);
        const sep = newPath.includes('/') ? '/' : '\\';
        const parent = newPath.substring(0, newPath.lastIndexOf(sep));
        const name = newPath.substring(newPath.lastIndexOf(sep) + 1);
        const type = data.is_dir ? 'dir' : 'file';
        tree.insertNode(parent, { name, type });
    });
};
