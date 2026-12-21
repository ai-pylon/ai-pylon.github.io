/* AppUIFeedTree — reusable 3-level Group -> Source -> Item sidebar tree with:
 *   - Built-in filter pills, search input, and "Mark read on scroll" toggle
 *   - Right-click context menus (AppUIContextMenu) for Group, Source, and Item
 *     including "Mark read above" and "Mark read below"
 *   - Paginated "Load" and "Load infinitely" (configurable interval, default 5000ms)
 *   - Keyboard navigation (j/k, s, m, o)
 *
 * Usage:
 *   const tree = AppUIFeedTree.create(hostEl, {
 *     storageKey: 'my_app_feed_tree',
 *     autoLoadIntervalMs: 5000,
 *     initialDisplayLimit: 50,
 *     displayStep: 100,
 *     actions: [{ label: '+ Add', primary: true, onClick: ... }],
 *     onSelectGroup: (group) => {},
 *     onSelectSource: (source) => {},
 *     onSelectItem: (item, source) => {},
 *     onFilterChange: ({ filter, query }) => {},
 *     onMarkItems: async (ids, patch, meta) => {},
 *     onLoadMore: async (source) => ({ added, totalItems, totalResults, hasMore }),
 *     onAutoLoadStatus: (msg, isError) => {},
 *     getGroupMenuItems: (group) => [],
 *     getSourceMenuItems: (source) => [],
 *     getItemMenuItems: (item, source) => [],
 *   });
 *   tree.setData({ groups, itemsBySource, counts: { all, unread, starred } });
 */
(function (global) {
  'use strict';

  const STYLE_ID = 'appui-feed-tree-styles';
  const CSS_TEXT = `
.aft-root { display: flex; flex-direction: column; height: 100%; overflow: hidden; font-size: 13px; }
.aft-top { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-bottom: 1px solid rgba(127,127,127,0.18); flex-shrink: 0; }
.aft-actions { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.aft-btn { padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(127,127,127,0.3); background: transparent; color: inherit; cursor: pointer; font-size: 12px; font-family: inherit; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; }
.aft-btn:hover:not(:disabled) { background: rgba(127,127,127,0.12); }
.aft-btn:disabled { opacity: 0.5; cursor: default; }
.aft-btn-primary { background: #3b82f6; border-color: #3b82f6; color: #fff; font-weight: 600; }
.aft-btn-primary:hover:not(:disabled) { background: #2563eb; }
.aft-search { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 6px; border: 1px solid rgba(127,127,127,0.3); background: transparent; color: inherit; font-size: 12px; font-family: inherit; }
.aft-filter-bar { display: flex; gap: 4px; align-items: center; }
.aft-pill { flex: 1; padding: 4px 6px; border-radius: 5px; border: 1px solid rgba(127,127,127,0.25); background: transparent; color: inherit; cursor: pointer; font-size: 11px; font-family: inherit; display: inline-flex; align-items: center; justify-content: center; gap: 4px; white-space: nowrap; }
.aft-pill:hover { background: rgba(127,127,127,0.1); }
.aft-pill.active { background: rgba(59,130,246,0.18); border-color: rgba(59,130,246,0.55); font-weight: 600; }
.aft-scroll-toggle { flex: 0 0 auto; padding: 4px 6px; }
.aft-scroll-toggle.active { background: rgba(34,197,94,0.18); border-color: rgba(34,197,94,0.55); color: #22c55e; }
.aft-badge { font-size: 10px; padding: 1px 5px; border-radius: 9px; background: rgba(127,127,127,0.2); font-weight: 600; flex-shrink: 0; }
.aft-badge-unread { background: rgba(59,130,246,0.2); color: #3b82f6; }
.aft-err-dot { width: 7px; height: 7px; border-radius: 50%; background: #ef4444; flex-shrink: 0; }
.aft-tree { flex: 1; overflow-y: auto; padding: 4px 0 14px; }
.aft-group { display: flex; flex-direction: column; }
.aft-group-row { display: flex; align-items: center; gap: 5px; padding: 6px 10px; cursor: pointer; user-select: none; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.8; }
.aft-group-row:hover { background: rgba(127,127,127,0.1); opacity: 1; }
.aft-group-row.selected { background: rgba(59,130,246,0.12); opacity: 1; }
.aft-group.aft-drop-target > .aft-group-row,
.aft-group-row.aft-drop-target { background: rgba(59,130,246,0.22); outline: 1px dashed #3b82f6; opacity: 1; }
.aft-source-row.aft-dragging { opacity: 0.45; }
.aft-source-row[draggable="true"] { cursor: grab; }
.aft-source-row { display: flex; align-items: center; gap: 5px; padding: 5px 10px 5px 18px; cursor: pointer; user-select: none; font-size: 12.5px; font-weight: 600; border-left: 2px solid transparent; }
.aft-source-row:hover { background: rgba(127,127,127,0.09); }
.aft-source-row.selected { background: rgba(59,130,246,0.12); border-left-color: #3b82f6; }
.aft-chev { width: 12px; font-size: 10px; text-align: center; flex-shrink: 0; opacity: 0.75; }
.aft-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.aft-children { display: flex; flex-direction: column; }
.aft-children[hidden] { display: none !important; }
.aft-item-row { display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 32px; cursor: pointer; border-left: 2px solid transparent; min-width: 0; font-size: 12px; }
.aft-item-row:hover { background: rgba(127,127,127,0.08); }
.aft-item-row.active { background: rgba(59,130,246,0.14); border-left-color: #3b82f6; font-weight: 600; }
.aft-item-row.read { opacity: 0.62; }
.aft-unread-dot { width: 6px; height: 6px; border-radius: 50%; background: #3b82f6; flex-shrink: 0; }
.aft-item-row.read .aft-unread-dot { visibility: hidden; }
.aft-item-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.aft-item-date { font-size: 10px; opacity: 0.58; white-space: nowrap; flex-shrink: 0; }
.aft-item-star { font-size: 11px; color: #f59e0b; flex-shrink: 0; }
.aft-empty-note { padding: 4px 10px 6px 34px; font-size: 11px; opacity: 0.55; font-style: italic; }
.aft-empty { padding: 30px 14px; text-align: center; opacity: 0.65; font-size: 12.5px; }
.aft-more-row { display: flex; gap: 4px; margin: 4px 10px 6px 32px; }
.aft-more-btn { display: block; width: calc(100% - 42px); margin: 4px 10px 6px 32px; padding: 4px 8px; border-radius: 5px; border: 1px dashed rgba(127,127,127,0.35); background: transparent; color: inherit; cursor: pointer; font-size: 11px; font-family: inherit; text-align: left; opacity: 0.82; }
.aft-more-row .aft-more-btn { margin: 0; width: auto; flex: 1; }
.aft-more-row .aft-auto-btn { flex: 0 0 auto; padding: 4px 7px; text-align: center; }
.aft-more-btn:hover:not(:disabled) { background: rgba(59,130,246,0.12); border-color: rgba(59,130,246,0.55); opacity: 1; }
.aft-more-btn.active { border-style: solid; border-color: #ef4444; color: #ef4444; background: rgba(239,68,68,0.12); opacity: 1; }
.aft-more-btn:disabled { opacity: 0.45; cursor: default; }
`;

  function injectStyles() {
    if (typeof document === 'undefined') return;
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS_TEXT;
    document.head.appendChild(style);
  }

  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (cls) n.className = cls;
    return n;
  }

  function readBoolPref(key, fallback) {
    if (!key) return fallback;
    try {
      const v = localStorage.getItem(key);
      if (v === '1' || v === 'true') return true;
      if (v === '0' || v === 'false') return false;
    } catch (_) {}
    return fallback;
  }

  function writeBoolPref(key, val) {
    if (!key) return;
    try {
      localStorage.setItem(key, val ? '1' : '0');
    } catch (_) {}
  }

  function create(host, options) {
    injectStyles();
    const opts = options || {};
    const autoLoadIntervalMs = Math.max(1000, Number(opts.autoLoadIntervalMs) || 5000);
    const initialDisplayLimit = Math.max(10, Number(opts.initialDisplayLimit) || 100);
    const displayStep = Math.max(10, Number(opts.displayStep) || 100);
    const scrollPrefKey = opts.storageKey ? opts.storageKey + ':markReadOnScroll' : '';
    const syncUrl = opts.syncUrl !== false; // default true for all AppUI apps
    const urlParams = Object.assign({ group: 'group', source: 'source', item: 'item' }, opts.urlParams || {});

    function readUrlState() {
      if (!syncUrl || typeof location === 'undefined') return { groupId: '', sourceId: '', itemId: null };
      try {
        const sp = new URLSearchParams(location.search);
        return {
          groupId: sp.get(urlParams.group) || '',
          sourceId: sp.get(urlParams.source) || '',
          itemId: sp.get(urlParams.item) || null,
        };
      } catch (_) {
        return { groupId: '', sourceId: '', itemId: null };
      }
    }

    function writeUrlState(replace) {
      if (!syncUrl || typeof history === 'undefined' || typeof location === 'undefined') return;
      try {
        const u = new URL(location.href);
        if (state.selectedGroupId) u.searchParams.set(urlParams.group, state.selectedGroupId);
        else u.searchParams.delete(urlParams.group);
        if (state.selectedSourceId) u.searchParams.set(urlParams.source, state.selectedSourceId);
        else u.searchParams.delete(urlParams.source);
        if (state.selectedItemId) u.searchParams.set(urlParams.item, state.selectedItemId);
        else u.searchParams.delete(urlParams.item);
        const nextHref = u.pathname + (u.search ? u.search : '') + u.hash;
        if (nextHref === location.pathname + location.search + location.hash) return;
        const snapshot = {
          aft: true,
          groupId: state.selectedGroupId,
          sourceId: state.selectedSourceId,
          itemId: state.selectedItemId,
        };
        if (replace) history.replaceState(snapshot, '', nextHref);
        else history.pushState(snapshot, '', nextHref);
      } catch (_) {}
    }

    function itemPermalink(item, source) {
      if (typeof location === 'undefined') return '';
      try {
        const u = new URL(location.href);
        if (source && source.groupId) u.searchParams.set(urlParams.group, source.groupId);
        if (source && source.id) u.searchParams.set(urlParams.source, source.id);
        if (item && item.id) u.searchParams.set(urlParams.item, item.id);
        return u.toString();
      } catch (_) {
        return '';
      }
    }

    const initialUrl = readUrlState();

    const state = {
      groups: [],
      itemsBySource: new Map(),
      counts: { all: 0, unread: 0, starred: 0 },
      filter: 'all',
      query: '',
      selectedGroupId: initialUrl.groupId,
      selectedSourceId: initialUrl.sourceId,
      selectedItemId: initialUrl.itemId,
      urlRestored: false,
      collapsedGroups: {},
      collapsedSources: {},
      displayLimit: {},
      visibleEntries: [], // [{ item, source }]
      markReadOnScroll: readBoolPref(scrollPrefKey, !!opts.markReadOnScroll),
      autoLoad: null, // { sourceId, label, timerId, addedTotal, batches, stopped }
      busySourceId: null,
      draggingSource: null,
      fetchingPages: new Set(), // sourceIds currently fetching next cached page on scroll
      scrollPendingIds: new Set(),
      lastScrollTop: 0,
    };

    let searchTimer = null;
    let scrollTimer = null;

    // Build root DOM
    host.replaceChildren();
    const root = el('div', null, 'aft-root');
    const top = el('div', null, 'aft-top');

    if (Array.isArray(opts.actions) && opts.actions.length) {
      const actionsRow = el('div', null, 'aft-actions');
      for (const act of opts.actions) {
        const b = el('button', act.label, 'aft-btn' + (act.primary ? ' aft-btn-primary' : ''));
        b.type = 'button';
        if (act.title) b.title = act.title;
        b.addEventListener('click', () => act.onClick && act.onClick());
        actionsRow.append(b);
      }
      top.append(actionsRow);
    }

    const searchInput = el('input', null, 'aft-search');
    searchInput.type = 'search';
    searchInput.placeholder = opts.searchPlaceholder || 'Filter items…';
    searchInput.setAttribute('aria-label', searchInput.placeholder);
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      state.query = searchInput.value.trim();
      searchTimer = setTimeout(() => {
        if (opts.onFilterChange) opts.onFilterChange({ filter: state.filter, query: state.query });
      }, 200);
    });
    top.append(searchInput);

    const filterBar = el('div', null, 'aft-filter-bar');
    top.append(filterBar);

    const treeEl = el('div', null, 'aft-tree');
    treeEl.setAttribute('role', 'tree');
    treeEl.setAttribute('aria-label', opts.ariaLabel || 'Feed tree');

    root.append(top, treeEl);
    host.append(root);

    function emitAutoStatus(msg, isError) {
      if (opts.onAutoLoadStatus) opts.onAutoLoadStatus(msg, !!isError);
    }

    function renderFilterBar() {
      filterBar.replaceChildren();
      const pills = [
        { key: 'all', label: 'All', count: state.counts.all || 0 },
        { key: 'unread', label: 'Unread', count: state.counts.unread || 0 },
        { key: 'starred', label: '★', count: state.counts.starred || 0 },
      ];
      for (const p of pills) {
        const b = el('button', null, 'aft-pill' + (state.filter === p.key ? ' active' : ''));
        b.type = 'button';
        b.append(el('span', p.label));
        if (p.count > 0) {
          b.append(el('span', p.count, 'aft-badge' + (p.key === 'unread' ? ' aft-badge-unread' : '')));
        }
        b.addEventListener('click', () => {
          state.filter = p.key;
          renderFilterBar();
          if (opts.onFilterChange) opts.onFilterChange({ filter: state.filter, query: state.query });
        });
        filterBar.append(b);
      }

      if (opts.onMarkItems) {
        const scrollBtn = el(
          'button',
          'Scroll✓',
          'aft-pill aft-scroll-toggle' + (state.markReadOnScroll ? ' active' : '')
        );
        scrollBtn.type = 'button';
        scrollBtn.title = state.markReadOnScroll
          ? 'Mark read on scroll: ON (click to disable)'
          : 'Mark read on scroll: OFF (click to enable)';
        scrollBtn.addEventListener('click', () => {
          state.markReadOnScroll = !state.markReadOnScroll;
          writeBoolPref(scrollPrefKey, state.markReadOnScroll);
          renderFilterBar();
          emitAutoStatus(
            state.markReadOnScroll
              ? 'Mark read on scroll enabled — items scrolled past the top will be marked read.'
              : 'Mark read on scroll disabled.'
          );
        });
        filterBar.append(scrollBtn);
      }
    }

    function stopAutoLoad(message) {
      if (!state.autoLoad) return;
      state.autoLoad.stopped = true;
      if (state.autoLoad.timerId) clearTimeout(state.autoLoad.timerId);
      state.autoLoad = null;
      if (message) emitAutoStatus(message, false);
      renderTree();
    }

    async function loadOneBatch(source) {
      if (!opts.onLoadMore || !source || state.busySourceId) return null;
      state.busySourceId = source.id;
      renderTree();
      try {
        const res = await opts.onLoadMore(source);
        if (res && res.totalItems) {
          state.displayLimit[source.id] = Math.max(
            state.displayLimit[source.id] || initialDisplayLimit,
            res.totalItems
          );
        }
        return res;
      } finally {
        state.busySourceId = null;
        renderTree();
      }
    }

    function startAutoLoad(source) {
      if (!opts.onLoadMore || !source) return;
      if (state.autoLoad) stopAutoLoad();
      const job = {
        sourceId: source.id,
        label: source.label || source.id,
        timerId: null,
        addedTotal: 0,
        batches: 0,
        stopped: false,
      };
      state.autoLoad = job;
      renderTree();

      async function step() {
        if (job.stopped || state.autoLoad !== job) return;
        emitAutoStatus('Auto-loading ' + job.label + ' (batch #' + (job.batches + 1) + ')…', false);
        try {
          const res = await opts.onLoadMore(source);
          if (job.stopped || state.autoLoad !== job) return;
          job.batches += 1;
          job.addedTotal += (res && res.added) || 0;
          if (res && res.totalItems) {
            state.displayLimit[source.id] = Math.max(
              state.displayLimit[source.id] || initialDisplayLimit,
              res.totalItems
            );
            renderTree();
          }
          const totalHint = res && res.totalResults
            ? Number(res.totalItems || 0).toLocaleString() + ' / ' + Number(res.totalResults).toLocaleString()
            : Number((res && res.totalItems) || 0).toLocaleString() + ' cached';
          if (!res || res.hasMore === false) {
            stopAutoLoad(
              'Auto-load complete for ' + job.label + ': +' + job.addedTotal.toLocaleString() +
              ' item(s) (' + totalHint + ').'
            );
            return;
          }
          emitAutoStatus(
            'Auto-loading ' + job.label + ': ' + totalHint +
            ' (+' + job.addedTotal.toLocaleString() + ' this run) — next batch in ' +
            Math.round(autoLoadIntervalMs / 1000) + 's…',
            false
          );
          job.timerId = setTimeout(step, autoLoadIntervalMs);
        } catch (err) {
          stopAutoLoad();
          emitAutoStatus('Auto-load stopped on error: ' + (err && err.message ? err.message : String(err)), true);
        }
      }

      step();
    }

    function openContextMenu(e, menuItems) {
      if (!menuItems || !menuItems.length || !global.AppUIContextMenu) return;
      e.preventDefault();
      e.stopPropagation();
      global.AppUIContextMenu.show({ x: e.clientX, y: e.clientY }, menuItems);
    }

    function showGroupMenu(group, e) {
      const sources = group.sources || [];
      const anyCollapsed = sources.some((s) => !!state.collapsedSources[s.id]);
      const items = [];
      if (opts.getGroupMenuItems) {
        const extra = opts.getGroupMenuItems(group) || [];
        items.push(...extra);
      }
      if (items.length) items.push({ separator: true });
      items.push({
        label: anyCollapsed ? 'Expand all' : 'Collapse all',
        action: () => {
          state.collapsedGroups[group.id] = false;
          for (const s of sources) state.collapsedSources[s.id] = !anyCollapsed;
          renderTree();
        },
      });
      openContextMenu(e, items);
    }

    function showSourceMenu(source, e) {
      const isAuto = !!(state.autoLoad && state.autoLoad.sourceId === source.id);
      const items = [];
      if (opts.onLoadMore) {
        items.push({
          label: 'Load older (1 batch)',
          disabled: source.hasMore === false || !!state.busySourceId || isAuto,
          action: () => loadOneBatch(source),
        });
        items.push(
          isAuto
            ? { label: '■ Stop auto-load', danger: true, action: () => stopAutoLoad('Stopped auto-load.') }
            : {
                label: '∞ Load infinitely (every ' + Math.round(autoLoadIntervalMs / 1000) + 's)',
                disabled: source.hasMore === false,
                action: () => startAutoLoad(source),
              }
        );
      }
      if (opts.getSourceMenuItems) {
        const extra = opts.getSourceMenuItems(source) || [];
        if (items.length && extra.length) items.push({ separator: true });
        items.push(...extra);
      }
      openContextMenu(e, items);
    }

    function showItemMenu(item, source, sourceItems, idxInSource, e) {
      const items = [];
      if (opts.getItemMenuItems) {
        const extra = opts.getItemMenuItems(item, source) || [];
        items.push(...extra);
      } else {
        items.push({
          label: 'Open',
          action: () => {
            state.selectedGroupId = source.groupId || '';
            state.selectedSourceId = source.id;
            state.selectedItemId = item.id;
            writeUrlState(false);
            renderTree();
            if (opts.onSelectItem) opts.onSelectItem(item, source);
          },
        });
        if (item.url) {
          items.push({
            label: 'Open original link',
            action: () => window.open(item.url, '_blank', 'noopener,noreferrer'),
          });
        }
      }
      if (syncUrl && global.AppUICore && AppUICore.copyText) {
        items.push({
          label: 'Copy item route link',
          action: () => {
            const link = itemPermalink(item, source);
            if (link) AppUICore.copyText(link);
          },
        });
      }
      if (opts.onMarkItems) {
        if (items.length) items.push({ separator: true });
        items.push({
          label: item.read ? 'Mark unread' : 'Mark read',
          action: () => opts.onMarkItems([item.id], { read: !item.read }, { reason: 'menu', source }),
        });

        const aboveUnread = sourceItems.slice(0, idxInSource).filter((x) => !x.read).map((x) => x.id);
        const belowUnread = sourceItems.slice(idxInSource + 1).filter((x) => !x.read).map((x) => x.id);

        items.push({
          label: 'Mark read above' + (aboveUnread.length ? ' (' + aboveUnread.length + ')' : ''),
          disabled: aboveUnread.length === 0,
          action: () => opts.onMarkItems(aboveUnread, { read: true }, { reason: 'above', source }),
        });
        items.push({
          label: 'Mark read below' + (belowUnread.length ? ' (' + belowUnread.length + ')' : ''),
          disabled: belowUnread.length === 0,
          action: () => opts.onMarkItems(belowUnread, { read: true }, { reason: 'below', source }),
        });
      }
      openContextMenu(e, items);
    }

    function renderTree() {
      treeEl.replaceChildren();
      state.visibleEntries = [];

      if (!state.groups.length) {
        treeEl.append(el('div', opts.emptyText || 'No items yet.', 'aft-empty'));
        return;
      }

      for (const group of state.groups) {
        const groupEl = el('div', null, 'aft-group');
        const groupCollapsed = !!state.collapsedGroups[group.id];
        const sources = group.sources || [];
        const groupUnread = typeof group.unreadCount === 'number'
          ? group.unreadCount
          : sources.reduce((acc, s) => acc + (s.unreadCount || 0), 0);

        const groupRow = el(
          'div',
          null,
          'aft-group-row' + (state.selectedGroupId === group.id && !state.selectedSourceId ? ' selected' : '')
        );
        groupRow.setAttribute('role', 'treeitem');
        groupRow.setAttribute('aria-expanded', String(!groupCollapsed));
        groupRow.append(
          el('span', groupCollapsed ? '▸' : '▾', 'aft-chev'),
          el('span', group.label, 'aft-label')
        );
        if (groupUnread > 0) groupRow.append(el('span', groupUnread, 'aft-badge aft-badge-unread'));
        groupRow.addEventListener('click', () => {
          state.collapsedGroups[group.id] = !groupCollapsed;
          state.selectedGroupId = group.id;
          state.selectedSourceId = '';
          state.selectedItemId = null;
          writeUrlState(false);
          renderTree();
          if (opts.onSelectGroup) opts.onSelectGroup(group);
        });
        groupRow.addEventListener('contextmenu', (e) => showGroupMenu(group, e));
        if (opts.onMoveSource) {
          const allowDrop = (e) => {
            if (!state.draggingSource || state.draggingSource.groupId === group.id) return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            groupEl.classList.add('aft-drop-target');
          };
          const clearDrop = () => groupEl.classList.remove('aft-drop-target');
          const handleDrop = (e) => {
            clearDrop();
            const src = state.draggingSource;
            state.draggingSource = null;
            if (!src || src.groupId === group.id) return;
            e.preventDefault();
            e.stopPropagation();
            state.collapsedGroups[group.id] = false;
            opts.onMoveSource(src, group);
          };
          groupEl.addEventListener('dragover', allowDrop);
          groupEl.addEventListener('dragleave', (e) => {
            if (!groupEl.contains(e.relatedTarget)) clearDrop();
          });
          groupEl.addEventListener('drop', handleDrop);
        }
        groupEl.append(groupRow);

        const groupChildren = el('div', null, 'aft-children');
        groupChildren.hidden = groupCollapsed;

        if (!sources.length && !groupCollapsed) {
          groupChildren.append(el('div', opts.onMoveSource ? 'Empty group — drag a blog here' : 'Empty group', 'aft-empty-note'));
        }

        for (const source of sources) {
          const sourceCollapsed = !!state.collapsedSources[source.id];
          const sourceItems = state.itemsBySource.get(source.id) || [];

          const sourceRow = el(
            'div',
            null,
            'aft-source-row' + (state.selectedSourceId === source.id ? ' selected' : '')
          );
          sourceRow.setAttribute('role', 'treeitem');
          sourceRow.setAttribute('aria-expanded', String(!sourceCollapsed));
          sourceRow.append(el('span', sourceCollapsed ? '▸' : '▾', 'aft-chev'));
          if (source.error) {
            const dot = el('span', null, 'aft-err-dot');
            dot.title = source.error;
            sourceRow.append(dot);
          }
          sourceRow.append(el('span', source.label, 'aft-label'));
          if (source.unreadCount > 0) {
            sourceRow.append(el('span', source.unreadCount, 'aft-badge aft-badge-unread'));
          }
          sourceRow.addEventListener('click', () => {
            state.collapsedSources[source.id] = !sourceCollapsed;
            state.selectedGroupId = group.id;
            state.selectedSourceId = source.id;
            state.selectedItemId = null;
            writeUrlState(false);
            renderTree();
            if (opts.onSelectSource) opts.onSelectSource(source);
          });
          sourceRow.addEventListener('contextmenu', (e) => showSourceMenu(source, e));
          if (opts.onMoveSource) {
            sourceRow.draggable = true;
            sourceRow.addEventListener('dragstart', (e) => {
              state.draggingSource = source;
              sourceRow.classList.add('aft-dragging');
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                try { e.dataTransfer.setData('text/plain', source.id); } catch (_) {}
              }
            });
            sourceRow.addEventListener('dragend', () => {
              state.draggingSource = null;
              sourceRow.classList.remove('aft-dragging');
              treeEl.querySelectorAll('.aft-drop-target').forEach((n) => n.classList.remove('aft-drop-target'));
            });
          }
          groupChildren.append(sourceRow);

          const itemsWrap = el('div', null, 'aft-children');
          itemsWrap.hidden = sourceCollapsed;

          if (!sourceCollapsed) {
            if (!sourceItems.length) {
              itemsWrap.append(el('div', 'No matching items', 'aft-empty-note'));
            } else {
              const limit = state.displayLimit[source.id] || initialDisplayLimit;
              const shown = sourceItems.slice(0, limit);
              shown.forEach((item, idx) => {
                state.visibleEntries.push({ item, source });
                const itemRow = el(
                  'div',
                  null,
                  'aft-item-row' +
                    (item.read ? ' read' : '') +
                    (item.id === state.selectedItemId ? ' active' : '')
                );
                itemRow.dataset.itemId = item.id;
                itemRow.dataset.sourceId = source.id;
                itemRow.dataset.read = item.read ? '1' : '0';
                itemRow.setAttribute('role', 'treeitem');
                itemRow.title = item.title;
                itemRow.append(
                  el('span', null, 'aft-unread-dot'),
                  el('span', item.title, 'aft-item-title')
                );
                if (item.starred) itemRow.append(el('span', '★', 'aft-item-star'));
                if (item.dateText) itemRow.append(el('span', item.dateText, 'aft-item-date'));

                itemRow.addEventListener('click', () => {
                  state.selectedGroupId = group.id;
                  state.selectedSourceId = source.id;
                  state.selectedItemId = item.id;
                  writeUrlState(false);
                  renderTree();
                  if (opts.onSelectItem) opts.onSelectItem(item, source);
                });
                itemRow.addEventListener('contextmenu', (e) => showItemMenu(item, source, sourceItems, idx, e));
                itemsWrap.append(itemRow);
              });

              if (sourceItems.length > shown.length) {
                const moreLocal = el(
                  'button',
                  'Show more (' + (sourceItems.length - shown.length) + ' more loaded)…',
                  'aft-more-btn'
                );
                moreLocal.type = 'button';
                moreLocal.addEventListener('click', () => {
                  state.displayLimit[source.id] = limit + displayStep;
                  renderTree();
                });
                itemsWrap.append(moreLocal);
              } else if (source.hasMoreCached && opts.onFetchPage) {
                const isFetching = state.fetchingPages.has(source.id);
                const morePage = el(
                  'button',
                  isFetching ? 'Loading more posts…' : 'Load more cached posts…',
                  'aft-more-btn'
                );
                morePage.type = 'button';
                morePage.disabled = isFetching;
                morePage.addEventListener('click', () => fetchNextPage(source));
                itemsWrap.append(morePage);
              }
            }

            if (opts.onLoadMore && source.hasMore !== false && !state.query && state.filter === 'all') {
              const isAuto = !!(state.autoLoad && state.autoLoad.sourceId === source.id);
              const countHint = source.totalCount
                ? ' (' + Number(source.itemCount || 0).toLocaleString() + ' / ' + Number(source.totalCount).toLocaleString() + ')'
                : '';
              const row = el('div', null, 'aft-more-row');
              const loadBtn = el('button', '↓ Load' + countHint, 'aft-more-btn');
              loadBtn.type = 'button';
              loadBtn.disabled = !!state.busySourceId || isAuto;
              loadBtn.addEventListener('click', () => loadOneBatch(source));

              const autoBtn = el(
                'button',
                isAuto ? '■ Stop' : '∞ ' + Math.round(autoLoadIntervalMs / 1000) + 's',
                'aft-more-btn aft-auto-btn' + (isAuto ? ' active' : '')
              );
              autoBtn.type = 'button';
              autoBtn.title = isAuto
                ? 'Stop infinite loading'
                : 'Load older items infinitely every ' + Math.round(autoLoadIntervalMs / 1000) + ' seconds';
              autoBtn.addEventListener('click', () => {
                if (isAuto) stopAutoLoad('Stopped auto-load for ' + source.label + '.');
                else startAutoLoad(source);
              });

              row.append(loadBtn, autoBtn);
              itemsWrap.append(row);
            }
          }

          groupChildren.append(itemsWrap);
        }

        groupEl.append(groupChildren);
        treeEl.append(groupEl);
      }
    }

    // Mark read on scroll: any unread item scrolled above the top edge of treeEl is batch-marked read
    function checkScrolledPastItems() {
      if (!state.markReadOnScroll || !opts.onMarkItems) return;
      const curTop = treeEl.scrollTop;
      const scrolledDown = curTop > state.lastScrollTop;
      state.lastScrollTop = curTop;
      if (!scrolledDown || curTop <= 2) return;

      const boxTop = treeEl.getBoundingClientRect().top;
      const passedIds = [];
      const rows = treeEl.querySelectorAll('.aft-item-row[data-read="0"]');
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (rect.bottom < boxTop + 4) {
          const id = row.dataset.itemId;
          if (id && !state.scrollPendingIds.has(id)) {
            passedIds.push(id);
            state.scrollPendingIds.add(id);
            // Optimistic visual update
            row.classList.add('read');
            row.dataset.read = '1';
          }
        }
      }
      if (!passedIds.length) return;
      Promise.resolve(opts.onMarkItems(passedIds, { read: true }, { reason: 'scroll' })).finally(() => {
        for (const id of passedIds) state.scrollPendingIds.delete(id);
      });
    }

    async function fetchNextPage(source) {
      if (!opts.onFetchPage || !source || state.fetchingPages.has(source.id)) return;
      state.fetchingPages.add(source.id);
      renderTree();
      try {
        await opts.onFetchPage(source);
        const curLimit = state.displayLimit[source.id] || initialDisplayLimit;
        const countNow = (state.itemsBySource.get(source.id) || []).length;
        if (countNow > curLimit) state.displayLimit[source.id] = countNow;
      } finally {
        state.fetchingPages.delete(source.id);
        renderTree();
      }
    }

    function checkInfiniteScroll() {
      const remaining = treeEl.scrollHeight - treeEl.scrollTop - treeEl.clientHeight;
      if (remaining > 180) return;

      // Expand local displayLimit or fetch next page for expanded sources near the bottom
      let expandedLocal = false;
      for (const g of state.groups) {
        if (state.collapsedGroups[g.id]) continue;
        for (const s of g.sources || []) {
          if (state.collapsedSources[s.id]) continue;
          const items = state.itemsBySource.get(s.id) || [];
          const limit = state.displayLimit[s.id] || initialDisplayLimit;
          if (items.length > limit) {
            state.displayLimit[s.id] = limit + displayStep;
            expandedLocal = true;
          } else if (s.hasMoreCached && opts.onFetchPage && !state.fetchingPages.has(s.id)) {
            fetchNextPage(s);
            return;
          }
        }
      }
      if (expandedLocal) renderTree();
    }

    treeEl.addEventListener('scroll', () => {
      checkInfiniteScroll();
      if (!state.markReadOnScroll) {
        state.lastScrollTop = treeEl.scrollTop;
        return;
      }
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(checkScrolledPastItems, 180);
    }, { passive: true });

    // Keyboard navigation
    function onKeyDown(e) {
      if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const key = e.key.toLowerCase();
      if (!state.visibleEntries.length) return;
      const idx = state.visibleEntries.findIndex((x) => x.item.id === state.selectedItemId);
      if (key === 'j' || key === 'k') {
        e.preventDefault();
        const nextIdx = key === 'j'
          ? Math.min(state.visibleEntries.length - 1, idx + 1)
          : Math.max(0, idx <= 0 ? 0 : idx - 1);
        const entry = state.visibleEntries[nextIdx];
        if (entry) {
          state.selectedGroupId = entry.source.groupId || '';
          state.selectedSourceId = entry.source.id;
          state.selectedItemId = entry.item.id;
          writeUrlState(false);
          renderTree();
          const row = treeEl.querySelector('[data-item-id="' + entry.item.id + '"]');
          if (row) row.scrollIntoView({ block: 'nearest' });
          if (opts.onSelectItem) opts.onSelectItem(entry.item, entry.source);
        }
        return;
      }
      const cur = idx >= 0 ? state.visibleEntries[idx] : null;
      if (!cur) return;
      if (key === 's' && opts.onMarkItems) {
        e.preventDefault();
        opts.onMarkItems([cur.item.id], { starred: !cur.item.starred }, { reason: 'keyboard', source: cur.source });
      } else if (key === 'm' && opts.onMarkItems) {
        e.preventDefault();
        opts.onMarkItems([cur.item.id], { read: !cur.item.read }, { reason: 'keyboard', source: cur.source });
      } else if (key === 'o' && cur.item.url) {
        e.preventDefault();
        window.open(cur.item.url, '_blank', 'noopener,noreferrer');
      }
    }

    function findByRoute(route) {
      let matchedGroup = null;
      let matchedSource = null;
      let matchedItem = null;
      for (const g of state.groups) {
        if (route.groupId && g.id === route.groupId) matchedGroup = g;
        for (const s of g.sources || []) {
          if (route.sourceId && s.id === route.sourceId) {
            matchedSource = s;
            matchedGroup = g;
          }
          if (route.itemId) {
            const list = state.itemsBySource.get(s.id) || [];
            const found = list.find((it) => it.id === route.itemId);
            if (found) {
              matchedItem = found;
              matchedSource = s;
              matchedGroup = g;
            }
          }
        }
      }
      return { matchedGroup, matchedSource, matchedItem };
    }

    function applyRoute(route, fromPopState) {
      state.selectedGroupId = route.groupId || '';
      state.selectedSourceId = route.sourceId || '';
      state.selectedItemId = route.itemId || null;
      const { matchedGroup, matchedSource, matchedItem } = findByRoute(route);
      if (matchedGroup) {
        state.selectedGroupId = matchedGroup.id;
        state.collapsedGroups[matchedGroup.id] = false;
      }
      if (matchedSource) {
        state.selectedSourceId = matchedSource.id;
        state.collapsedSources[matchedSource.id] = false;
      }
      renderTree();
      if (matchedItem && matchedSource) {
        if (opts.onSelectItem) opts.onSelectItem(matchedItem, matchedSource);
      } else if (route.itemId && opts.onRestoreItem) {
        opts.onRestoreItem(route.itemId, matchedSource);
      } else if (matchedSource && !route.itemId) {
        if (opts.onSelectSource) opts.onSelectSource(matchedSource);
      } else if (matchedGroup && !route.sourceId && !route.itemId) {
        if (opts.onSelectGroup) opts.onSelectGroup(matchedGroup);
      } else if (fromPopState && opts.onClearSelection) {
        opts.onClearSelection();
      }
    }

    function onPopState() {
      if (!syncUrl) return;
      applyRoute(readUrlState(), true);
    }

    document.addEventListener('keydown', onKeyDown);
    if (syncUrl && typeof window !== 'undefined') {
      window.addEventListener('popstate', onPopState);
    }
    renderFilterBar();

    return {
      setData({ groups, itemsBySource, counts }) {
        if (groups) state.groups = groups;
        if (itemsBySource) state.itemsBySource = itemsBySource;
        if (counts) state.counts = counts;
        renderFilterBar();
        renderTree();
        if (syncUrl && !state.urlRestored && state.groups.length) {
          state.urlRestored = true;
          const r = readUrlState();
          if (r.groupId || r.sourceId || r.itemId) {
            applyRoute(r, false);
          }
        }
      },
      setSelection({ groupId, sourceId, itemId, updateUrl }) {
        if (groupId !== undefined) state.selectedGroupId = groupId;
        if (sourceId !== undefined) state.selectedSourceId = sourceId;
        if (itemId !== undefined) state.selectedItemId = itemId;
        if (updateUrl !== false) writeUrlState(false);
        renderTree();
      },
      expandSource(sourceId) {
        delete state.collapsedSources[sourceId];
        renderTree();
      },
      getFilter() {
        return { filter: state.filter, query: state.query };
      },
      loadOneBatch,
      startAutoLoad,
      stopAutoLoad,
      isAutoLoading(sourceId) {
        return !!(state.autoLoad && (!sourceId || state.autoLoad.sourceId === sourceId));
      },
      setMarkReadOnScroll(enabled) {
        state.markReadOnScroll = !!enabled;
        writeBoolPref(scrollPrefKey, state.markReadOnScroll);
        renderFilterBar();
      },
      destroy() {
        stopAutoLoad();
        clearTimeout(searchTimer);
        clearTimeout(scrollTimer);
        document.removeEventListener('keydown', onKeyDown);
        if (syncUrl && typeof window !== 'undefined') {
          window.removeEventListener('popstate', onPopState);
        }
        if (global.AppUIContextMenu) global.AppUIContextMenu.close();
      },
    };
  }

  global.AppUIFeedTree = { create };
})(typeof window !== 'undefined' ? window : globalThis);
