/** Internal FileExplorer URL persistence and backend-aware cold-tree navigation. */
const AppUIFileExplorerRouting = (() => {
  function create({ opts, storageKey, roots, defaultBackend, cachedFileLs, getTree,
    _realDir, _rootKeyFor, _buildChildNode, sortEntries, onExpandChildren, onSelect }) {
    let destroyed = false;
    let navigation = 0;
    async function routeListing(path, be, wanted, valid) {
      const read = path => window._AppUITreePolicy.load(() => valid() ? cachedFileLs(path, be) : {entries: []}, {priority: 10});
      let result = await read(path), entries = [], seen = new Set();
      while (valid()) {
        const page = result?.entries || [];
        entries.push(...page.filter(e => !e.data?.morePager));
        const pager = page.find(e => e.data?.morePager);
        if (!pager || entries.some(e => e.name === wanted) || seen.has(pager.path)) {
          if (pager && !seen.has(pager.path)) entries.push(pager);
          return {...result, entries};
        }
        seen.add(pager.path);
        result = await read(pager.path);
      }
      return {entries: []};
    }
    // Built-in URL route persistence. When `routeKey` is set, the explorer
    // persists the selected file path to the URL (?appui.<routeId>.<routeKey>)
    // on selection and RESTORES/reveals it after mount — so EVERY page that uses
    // the shared explorer gets deep-linkable, refresh-surviving selection for
    // free, with no per-page router wiring. `routeId` namespaces the param
    // (defaults to the storageKey). Silently inert if AppUIRouter isn't loaded.
    const routeKey = Object.hasOwn(opts, 'routeKey') ? opts.routeKey : opts.route?.param || 'node';
    const routeId = opts.routeId || window._AppUITreePolicy.namespace(opts.id || storageKey);
    // routeShort: when true, persist/read the deep-link via the BARE key as the
    // query param (e.g. ?wpath=) instead of the verbose ?appui.<id>.<key>= — so
    // the URL stays short and never flickers between the two forms. Opt-in per
    // explorer; the alias target is simply the key itself (no hardcoded map).
    const routeShort = !!opts.routeShort;
    const sharedRoute = window._AppUITreePolicy?.route({id: routeId, param: routeKey || 'node',
      enabled: !!routeKey && opts.route !== false, short: routeShort,
      pathFor: _routePathForNode, reveal: want => goToPath(want)});
    // Map a selected node to the path to PERSIST in the URL. When the owning
    // root declares a `routePrefix` (e.g. 'common' or '<user>'), the stored path
    // is OWNER-QUALIFIED (``<routePrefix>/<node.path>``) so a reload/deep-link is
    // unambiguous even when multiple roots share a relative path (''). Falls back
    // to the raw node path when no routePrefix is set.
    function _routePathForNode(node) {
      const p = (node && node.path) || '';
      try {
        const beRef = node && node.data && node.data.backendRef;
        for (const r of roots) {
          if (r && r.backend === beRef && r.routePrefix) {
            if (node.data?.sourceRoot) return r.routePrefix;
            // Strip the synthetic "__rootN/" tree-key prefix → the REAL relpath.
            const real = p.replace(/^__root\d+\//, '');
            return r.routePrefix.replace(/\/$/, '') + '/' + real;
          }
        }
      } catch (e) { /* best-effort */ }
      // No routePrefix: persist the REAL path (drop the synthetic tree-key).
      return p.replace(/^__root\d+\//, '');
    }
    function _persistRoute(path) {
      navigation++;
      sharedRoute?.persist(path);
    }
    // Reveal (expand + select) the path saved in the URL, DETERMINISTICALLY.
    // Rather than simulate clicks (which race the tree's async lazy-render), we
    // list each ancestor folder via its backend and inject the children with
    // tree.setChildren — awaiting each list so the next segment is guaranteed to
    // exist before we descend. Works on a COLD tree (nothing cached). After the
    // chain is open we select the leaf AND notify the host onSelect (setActive
    // alone only toggles the .active class; the host must learn of the selection
    // so e.g. file_storage shows the file's folder instead of ALL files).
    async function _revealRoute(want, options) {
      if (destroyed) return false;
      options = options || {};
      const valid = () => !destroyed && options.generation === navigation;
      const specs = roots.filter(r => !(r && r.type === 'collection'));
      // OWNER-QUALIFIED path (``<routePrefix>/<relpath>``): if `want` starts with
      // a root's routePrefix, that root is the owner — strip the prefix to get
      // the real tree path. Otherwise fall back to probing roots by first segment.
      let qualifiedRoot = null, qualifiedIdx = -1;
      for (let ri = 0; ri < specs.length; ri++) {
        const r = specs[ri];
        if (r && r.routePrefix) {
          const pfx = r.routePrefix.replace(/\/$/, '') + '/';
          if (want === r.routePrefix || want.indexOf(pfx) === 0) {
            qualifiedRoot = r; qualifiedIdx = ri;
            want = want === r.routePrefix ? '' : want.slice(pfx.length);
            break;
          }
        }
      }
      const parts = want.split('/').filter(Boolean);
      const rootOnly = qualifiedRoot && !parts.length ? qualifiedRoot : specs.find(r => _rootKeyFor(r, roots.indexOf(r)) === want);
      if (rootOnly) {
        getTree()?.setActive(_rootKeyFor(rootOnly, roots.indexOf(rootOnly)));
        return true;
      }
      if (!parts.length) return false;
      const first = parts[0];
      // Determine the owning root: the routePrefix-matched one, else probe each
      // root's first-level listing for `first`. Lists are cached (cheap repeat).
      let chosen = null;
      if (qualifiedRoot) {
        const r = qualifiedRoot, be = r.backend || defaultBackend, base = _realDir(r.path || '');
        const rootKey = _rootKeyFor(r, roots.indexOf(r));
        chosen = { be, base, writable: r.writable !== false, rootKey };
      }
      for (let ri = 0; !chosen && ri < specs.length; ri++) {
        const r = specs[ri];
        const be = r.backend || defaultBackend;
        const base = _realDir(r.path || '');
        try {
          const res = await routeListing(base, be, first, valid);
          if (!valid()) return false;
          const entries = (res && res.entries) || [];
          if (entries.some(e => e.name === first || e.path === (base ? base + '/' + first : first))) {
            const rootKey = _rootKeyFor(r, roots.indexOf(r));
            chosen = { be, base, writable: r.writable !== false, rootKey };
            break;
          }
        } catch (e) { /* try next root */ }
      }
      if (!chosen) return false;  // path not under any visible root (base may be cold → retry)
      const be = chosen.be;
      // Inject level-by-level, starting at the ROOT so each parent row exists
      // before we set its children. `injectKey` is the tree node whose children
      // we replace: the synthetic root key for the base level, then real paths.
      // TREE-KEY NAMESPACING: child tree keys are prefixed with the owning
      // root's synthetic "__rootN" key (matching the lazy-expand builder) so
      // same-named files in sibling empty-path roots (Guest/Common README) don't
      // collide. The real backend path stays in data.file.path. `_pfx` is the
      // "__rootN/" prefix when the root base is empty-ish, else "".
      const _pfx = /^__root\d+$/.test(chosen.rootKey) ? (chosen.rootKey + '/') : '';
      let acc = chosen.base;
      let injectKey = chosen.rootKey;
      for (let i = 0; i < parts.length; i++) {
        let res;
        try { res = await routeListing(acc, be, parts[i], valid); } catch (e) { return; }
        if (!valid()) return false;
        const entries = ((res && res.entries) || []).filter(e => !e.name.startsWith('~$'));
        let children = sortEntries(entries).map(e => {
          const n = _buildChildNode(e, be, chosen.writable);
          n.path = _pfx + n.path;   // namespace the TREE key (data.file.path stays real)
          return n;
        });
        if (onExpandChildren) {
          const aug = await Promise.resolve(onExpandChildren({ path: acc }, children, entries));
          if (!valid()) return false;
          if (Array.isArray(aug)) children = aug;
        }
        try { const tree = getTree(); if (tree && tree.setChildren) tree.setChildren(injectKey, children); } catch (e) { /* best-effort */ }
        // Descend: next level's folder = acc/parts[i]; stop before the leaf.
        if (i < parts.length - 1) {
          acc = acc ? acc + '/' + parts[i] : parts[i];
          injectKey = _pfx + acc;
        }
      }
      // Select the leaf + notify host (same enriched shape a click produces).
      try { const tree = getTree(); if (tree && tree.setActive) tree.setActive(_pfx + want); } catch (e) {}
      // QUIET reveal: skip the host onSelect notification. A reveal triggered BY
      // an already-open file (e.g. the deep-link reveal re-expanding its root)
      // must NOT call onSelect → previewFile again, or it forms an infinite
      // reveal→onSelect→preview→reveal loop (the reported "preview refreshing
      // infinitely"). setActive (highlight only) still runs so the row shows.
      if (options && options.quiet) return true;
      try {
        const ext = (want.indexOf('.') >= 0) ? want.slice(want.lastIndexOf('.')) : '';
        const name = want.indexOf('/') >= 0 ? want.slice(want.lastIndexOf('/') + 1) : want;
        onSelect(Object.assign({ name: name, path: want, ext: ext }, { backend: be, backendRef: be }));
      } catch (e) { /* best-effort */ }
      return true;
    }
    function _restoreRoute() {
      setTimeout(() => sharedRoute?.restore().catch(() => false), 0);
    }

    // Public reveal-by-REAL-PATH: resolve the owning root + expand/activate the
    // node WITHOUT the caller needing the explorer's internal "__rootN/" tree
    // key. ``want`` is a root-relative path, optionally owner-qualified with a
    // root's routePrefix (e.g. "workspace/RRP/sub"). _revealRoute probes the
    // roots (routePrefix match, else first-segment listing) so a path-less root
    // is handled internally. Retries while a cold backend base warms. Returns a
    // Promise<bool> (revealed?). This is the supported alternative to expandTo(
    // "__root0/…") — pages should prefer it and never hardcode a root index.
    function goToPath(want, options) {
      options = {...options, generation: ++navigation};
      want = String(want == null ? '' : want).replace(/^\/+/, '');
      if (!want) return Promise.resolve(false);
      return new Promise(function (resolve) {
        let attempt = 0;
        function tryReveal() {
          if (destroyed || options.generation !== navigation) { resolve(false); return; }
          Promise.resolve(_revealRoute(want, options)).then(function (ok) {
            if (ok) { resolve(true); return; }
            if (attempt++ < 10) setTimeout(tryReveal, 300 + attempt * 150);
            else resolve(false);
          }).catch(function () {
            if (attempt++ < 10) setTimeout(tryReveal, 300 + attempt * 150);
            else resolve(false);
          });
        }
        setTimeout(tryReveal, 0);
      });
    }
    return { _routePathForNode, _persistRoute, _restoreRoute, goToPath,
      nodeLink: node => opts.nodeLink ? opts.nodeLink(node) : sharedRoute?.link(node), destroyRoute: () => { destroyed = true; sharedRoute?.destroy(); } };
  }
  return { create };
})();
