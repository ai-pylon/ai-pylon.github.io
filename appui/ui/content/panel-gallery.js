'use strict';
/* Private AppUIPanelApp controller; load through the feedback bundle. */
window._AppUIPanelGallery = {create: function ({listSidebars, listChatProfiles, _embedIntoRight}) {
  const STYLE_ID = 'appui-panel-gallery-styles';
  const CSS_TEXT = `
.apg-root { display: flex; flex-direction: column; gap: 8px; min-width: min(760px, 88vw); max-width: 100%; font-size: 12.5px; }
.apg-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.apg-search { flex: 1; min-width: 200px; padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.32)); background: var(--bg-elevated, transparent); color: var(--text-primary, inherit); font-size: 12.5px; font-family: inherit; outline: none; }
.apg-search:focus { border-color: var(--accent, #3b82f6); box-shadow: 0 0 0 2px rgba(59,130,246,0.18); }
.apg-tabs { display: flex; gap: 4px; flex-wrap: wrap; }
.apg-tab { padding: 4px 9px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.28)); background: transparent; color: var(--text-primary, inherit); cursor: pointer; font-size: 11.5px; font-family: inherit; display: inline-flex; align-items: center; gap: 4px; }
.apg-tab:hover { background: rgba(127,127,127,0.12); }
.apg-tab.active { background: rgba(59,130,246,0.18); border-color: var(--accent, #3b82f6); color: var(--accent, #60a5fa); font-weight: 600; }
.apg-count { font-size: 11px; color: var(--text-muted, #94a3b8); white-space: nowrap; }
.apg-table-wrap { max-height: 62vh; overflow-y: auto; border: 1px solid var(--border, rgba(127,127,127,0.24)); border-radius: 8px; background: var(--bg, transparent); }
.apg-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.apg-table thead th { position: sticky; top: 0; z-index: 2; text-align: left; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted, #94a3b8); padding: 7px 10px; background: var(--bg-elevated, #1b1e28); border-bottom: 1px solid var(--border, rgba(127,127,127,0.25)); }
@media (prefers-color-scheme: light) { .apg-table thead th { background: var(--bg-elevated, #f3f4f6); } }
.apg-col-name { width: 30%; }
.apg-col-desc { width: 36%; }
.apg-col-side { width: 11%; }
.apg-col-open { width: 23%; text-align: right !important; }
.apg-side-badge { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; font-weight: 600; padding: 2px 6px; border-radius: 5px; background: rgba(127,127,127,0.16); color: var(--text-muted, #94a3b8); white-space: nowrap; border: 0; cursor: pointer; font-family: inherit; }
.apg-side-badge[data-side="left"] { background: rgba(14,165,233,0.16); color: #38bdf8; }
.apg-side-badge[data-side="right"] { background: rgba(139,92,246,0.16); color: #a78bfa; }
.apg-side-badge:hover { filter: brightness(1.15); }
.apg-side-filters { display: inline-flex; gap: 3px; align-items: center; }
.apg-group-row td { padding: 6px 10px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted, #94a3b8); background: rgba(127,127,127,0.08); border-top: 1px solid rgba(127,127,127,0.16); border-bottom: 1px solid rgba(127,127,127,0.14); cursor: pointer; user-select: none; }
.apg-group-row.apg-group-rec td { color: #f59e0b; background: rgba(245,158,11,0.09); }
.apg-group-row:hover td { background: rgba(127,127,127,0.14); color: var(--text-primary, inherit); }
.apg-rec-badge { font-size: 9.5px; font-weight: 700; padding: 1px 5px; border-radius: 4px; background: rgba(245,158,11,0.18); color: #f59e0b; margin-left: 5px; flex-shrink: 0; }
.apg-chev { display: inline-block; width: 14px; font-size: 10px; }
.apg-item-row td { padding: 6px 10px; border-bottom: 1px solid rgba(127,127,127,0.12); vertical-align: middle; }
.apg-item-row:hover td { background: rgba(59,130,246,0.06); }
.apg-name-cell { display: flex; align-items: center; gap: 7px; padding-left: 10px; min-width: 0; }
.apg-icon { width: 22px; height: 22px; border-radius: 5px; display: inline-flex; align-items: center; justify-content: center; font-size: 13px; background: rgba(127,127,127,0.14); flex-shrink: 0; }
.apg-name-text { min-width: 0; display: flex; flex-direction: column; }
.apg-title { font-weight: 600; font-size: 12.5px; color: var(--text-primary, inherit); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.apg-sub { font-size: 10px; color: var(--text-dim, #6b7280); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.apg-desc { font-size: 11.5px; color: var(--text-muted, #94a3b8); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.apg-acts { display: flex; justify-content: flex-end; align-items: center; gap: 4px; }
.apg-acts .ai-btn { padding: 3px 7px; font-size: 11px; border-radius: 5px; white-space: nowrap; }
.apg-gear { padding: 3px 6px; border-radius: 5px; border: 1px solid var(--border, rgba(127,127,127,0.28)); background: transparent; color: inherit; cursor: pointer; font-size: 11px; }
.apg-gear:hover, .apg-gear.active { background: rgba(59,130,246,0.14); border-color: rgba(59,130,246,0.5); }
.apg-opts-row td { padding: 8px 14px 10px 38px; background: rgba(127,127,127,0.05); border-bottom: 1px solid rgba(127,127,127,0.16); }
.apg-opts-row[hidden] { display: none !important; }
.apg-opts-inner { display: flex; flex-direction: column; gap: 6px; }
.apg-textarea { width: 100%; box-sizing: border-box; font-size: 11.5px; padding: 5px 7px; border: 1px solid var(--border, rgba(127,127,127,0.3)); border-radius: 6px; background: var(--bg-elevated, transparent); color: var(--text-primary, inherit); resize: vertical; font-family: inherit; }
.apg-check { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; cursor: pointer; color: var(--text-muted, #94a3b8); }
.apg-empty { padding: 28px 16px; text-align: center; color: var(--text-muted, #94a3b8); display: flex; flex-direction: column; align-items: center; gap: 8px; }
`;

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS_TEXT;
    document.head.appendChild(s);
  }

  function classifySpec(spec) {
    if (spec.local && String(spec.type || '').startsWith('page:')) {
      return 'page';
    }
    if (spec._isProfile || spec.type === 'ai-sidebar' || spec.type === 'chat' || spec.type === 'rag-ask') {
      return 'ai';
    }
    if (String(spec.app_id || '').startsWith('personal/')) {
      return 'personal';
    }
    return 'sidebar';
  }

  function defaultIcon(spec, cat) {
    if (spec.icon) return spec.icon;
    if (cat === 'page') return '◧';
    if (cat === 'ai') return '✨';
    if (cat === 'personal') return '📌';
    return '◨';
  }

  async function openGallery(opts) {
    opts = opts || {};
    injectStyles();
    const Dialog = (window.AppUI && window.AppUI.components && window.AppUI.components.Dialog)
      || (window.AppUIDialog && (window.AppUIDialog.show ? window.AppUIDialog : null));
    if (!Dialog || typeof Dialog.show !== 'function') {
      (window.AppUIToast && window.AppUIToast.error) ? window.AppUIToast.error('Gallery needs AppUI dialogs')
        : (window.alert && window.alert('Gallery needs AppUI dialogs'));
      return;
    }

    const body = document.createElement('div');
    body.className = 'apg-root';
    body.innerHTML = '<div class="apg-empty">Loading sidebars…</div>';
    const dlg = Dialog.show({title: 'Sidebar Gallery', body, width: '820px', buttons: [{text: 'Close'}]});
    const closeDlg = () => {
      try {
        if (dlg && typeof dlg.close === 'function') return dlg.close();
        if (window.AppUIDialog && window.AppUIDialog.close) return window.AppUIDialog.close(dlg);
        const x = document.querySelector('.appui-dialog-close'); if (x) x.click();
      } catch (_e) { /* best-effort */ }
    };

    let specs = [];
    try { specs = await listSidebars(opts.baseUrl || ''); } catch (_e) { specs = []; }
    let profileSpecs = [];
    if (opts.includeProfiles !== false) {
      try { profileSpecs = await listChatProfiles(opts.baseUrl || ''); } catch (_e) { profileSpecs = []; }
    }

    const extra = Array.isArray(opts.extraSpecs) ? opts.extraSpecs : [];
    const extraKey = new Set(extra.map(s => (s.app_id || '') + '::' + s.type));
    const extraLabels = new Set(extra.map(s => String(s.label || '').trim().toLowerCase()));
    const ownApp = opts.hostApp || null;
    const seen = new Set();
    specs = specs.filter(s => {
      if (extraKey.has((s.app_id || '') + '::' + s.type)) return false;
      if (extraLabels.has(String(s.label || '').trim().toLowerCase())) return false;
      if (s.local && s.app_id !== ownApp) return false;
      const k = (s.app_id || '') + '::' + s.type;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const allSpecs = extra.concat(specs, profileSpecs).map(s => ({
      spec: s,
      cat: classifySpec(s),
      recommended: false,
      recReason: '',
      recPosition: '',
      recOrder: 9999,
    }));

    // Resolve per-app recommended sidebars from manifest (sidebars_recommended / sidebars_shown) or opts.recommended
    let rawRecs = Array.isArray(opts.recommended) ? opts.recommended.slice() : [];
    if (!rawRecs.length && window.AppUIShellDeclaredSidebars && typeof AppUIShellDeclaredSidebars.apps === 'function') {
      try {
        const apps = await AppUIShellDeclaredSidebars.apps();
        const curApp = AppUIShellDeclaredSidebars.appFor(apps, { id: opts.hostApp || '' });
        if (curApp) {
          if (Array.isArray(curApp.sidebars_recommended) && curApp.sidebars_recommended.length) {
            rawRecs = curApp.sidebars_recommended.slice();
          } else if (Array.isArray(curApp.sidebars_shown) && curApp.sidebars_shown.length) {
            rawRecs = curApp.sidebars_shown.map(e => ({ type: e.type, position: e.position }));
          }
        }
      } catch (_e) {}
    }
    const recMap = new Map();
    rawRecs.forEach((item, idx) => {
      const t = typeof item === 'string' ? item.trim() : (item && item.type ? String(item.type).trim() : '');
      if (!t || recMap.has(t)) return;
      recMap.set(t, {
        order: idx,
        reason: (item && typeof item === 'object' && item.reason) ? String(item.reason) : '',
        position: (item && typeof item === 'object' && item.position) ? String(item.position) : '',
      });
    });
    for (const entry of allSpecs) {
      const hit = recMap.get(entry.spec.type) || (entry.spec.profile ? recMap.get(entry.spec.profile) : null);
      if (hit) {
        entry.recommended = true;
        entry.recReason = hit.reason;
        entry.recPosition = hit.position;
        entry.recOrder = hit.order;
      }
    }
    const recommendedSpecs = allSpecs
      .filter(e => e.recommended)
      .sort((a, b) => a.recOrder - b.recOrder);

    body.replaceChildren();
    if (!allSpecs.length) {
      const empty = document.createElement('div');
      empty.className = 'apg-empty';
      empty.textContent = 'No sidebar-capable apps found.';
      body.append(empty);
      return;
    }

    let activeCat = 'all';
    let activeSide = 'all'; // 'all' | 'left' | 'right'
    let query = '';
    const collapsed = {};

    const bar = document.createElement('div');
    bar.className = 'apg-bar';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'apg-search';
    searchInput.placeholder = 'Filter sidebars & AI assistants…';
    searchInput.setAttribute('aria-label', 'Filter sidebars');
    const tabsEl = document.createElement('div');
    tabsEl.className = 'apg-tabs';
    const sideFilterEl = document.createElement('div');
    sideFilterEl.className = 'apg-side-filters';
    const countEl = document.createElement('span');
    countEl.className = 'apg-count';
    bar.append(searchInput, tabsEl, sideFilterEl, countEl);

    const tableWrap = document.createElement('div');
    tableWrap.className = 'apg-table-wrap';
    body.append(bar, tableWrap);

    const groupsMeta = [
      { id: 'page', label: 'This Page' },
      { id: 'personal', label: 'Personal' },
      { id: 'sidebar', label: 'Platform & Tools' },
      { id: 'ai', label: 'AI Assistants' },
    ];

    function entryPreferredSide(entry) {
      return (entry.recPosition || entry.spec.position) === 'left' ? 'left' : 'right';
    }

    function renderSideFilters() {
      sideFilterEl.replaceChildren();
      const leftCount = allSpecs.filter(e => entryPreferredSide(e) === 'left').length;
      const rightCount = allSpecs.length - leftCount;
      const defs = [
        { id: 'all', label: 'All sides' },
        { id: 'left', label: '◧ Left (' + leftCount + ')' },
        { id: 'right', label: 'Right ◨ (' + rightCount + ')' },
      ];
      for (const d of defs) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'apg-tab' + (activeSide === d.id ? ' active' : '');
        b.textContent = d.label;
        b.addEventListener('click', () => {
          activeSide = d.id;
          renderSideFilters();
          renderTable();
        });
        sideFilterEl.append(b);
      }
    }

    function renderTabs() {
      tabsEl.replaceChildren();
      const defs = [{ id: 'all', label: 'All' }];
      if (recommendedSpecs.length) defs.push({ id: 'recommended', label: '★ Recommended' });
      defs.push(...groupsMeta);
      for (const d of defs) {
        const n = d.id === 'all'
          ? allSpecs.length
          : (d.id === 'recommended' ? recommendedSpecs.length : allSpecs.filter(x => x.cat === d.id).length);
        if (d.id !== 'all' && n === 0) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'apg-tab' + (activeCat === d.id ? ' active' : '');
        b.textContent = d.label + ' (' + n + ')';
        b.addEventListener('click', () => {
          activeCat = d.id;
          renderTabs();
          renderTable();
        });
        tabsEl.append(b);
      }
    }

    function appendItemRows(tbody, entry) {
      const { spec, cat } = entry;
      const tr = document.createElement('tr');
      tr.className = 'apg-item-row';

      // Name column
      const tdName = document.createElement('td');
      const nameWrap = document.createElement('div');
      nameWrap.className = 'apg-name-cell';
      const icon = document.createElement('span');
      icon.className = 'apg-icon';
      icon.textContent = defaultIcon(spec, cat);
      const textCol = document.createElement('div');
      textCol.className = 'apg-name-text';
      const title = document.createElement('div');
      title.className = 'apg-title';
      title.textContent = spec.label || spec.type || 'Sidebar';
      title.title = title.textContent;
      if (entry.recommended) {
        const rb = document.createElement('span');
        rb.className = 'apg-rec-badge';
        rb.textContent = '★';
        rb.title = entry.recReason || 'Recommended for this app';
        title.append(rb);
      }
      const sub = document.createElement('div');
      sub.className = 'apg-sub';
      sub.textContent = (spec.app_id || '') + (spec.type ? ' · ' + spec.type : '');
      textCol.append(title, sub);
      nameWrap.append(icon, textCol);
      tdName.append(nameWrap);

      // Description column
      const tdDesc = document.createElement('td');
      const desc = document.createElement('div');
      desc.className = 'apg-desc';
      desc.textContent = entry.recReason || spec.description || 'Embeddable sidebar panel.';
      desc.title = desc.textContent;
      tdDesc.append(desc);

      // Optional expandable options sub-row for needs_host
      const nh = (spec.needs_host && typeof spec.needs_host === 'object') ? spec.needs_host : null;
      const hasOpts = !!(nh && (nh.system || (nh.context && typeof opts.pageContext === 'function')));
      let optsRow = null, sysInput = null, useCtx = null;
      if (hasOpts) {
        optsRow = document.createElement('tr');
        optsRow.className = 'apg-opts-row';
        optsRow.hidden = true;
        const tdOpt = document.createElement('td');
        tdOpt.colSpan = 4;
        const inner = document.createElement('div');
        inner.className = 'apg-opts-inner';
        if (nh.system) {
          sysInput = document.createElement('textarea');
          sysInput.rows = 2;
          sysInput.className = 'apg-textarea';
          sysInput.placeholder = 'Optional system prompt for this panel…';
          inner.append(sysInput);
        }
        if (nh.context && typeof opts.pageContext === 'function') {
          const lbl = document.createElement('label');
          lbl.className = 'apg-check';
          useCtx = document.createElement('input');
          useCtx.type = 'checkbox';
          useCtx.checked = true;
          lbl.append(useCtx, document.createTextNode('Use this page’s context'));
          inner.append(lbl);
        }
        tdOpt.append(inner);
        optsRow.append(tdOpt);
      }

      // Actions column
      const tdActs = document.createElement('td');
      const acts = document.createElement('div');
      acts.className = 'apg-acts';
      if (hasOpts) {
        const gear = document.createElement('button');
        gear.type = 'button';
        gear.className = 'apg-gear';
        gear.textContent = '⚙';
        gear.title = 'Panel options (system prompt / page context)';
        gear.addEventListener('click', (e) => {
          e.stopPropagation();
          optsRow.hidden = !optsRow.hidden;
          gear.classList.toggle('active', !optsRow.hidden);
        });
        acts.append(gear);
      }

      const preferred = entryPreferredSide(entry);

      // Default side indicator column (click to filter by side)
      const tdSide = document.createElement('td');
      const sideBadge = document.createElement('button');
      sideBadge.type = 'button';
      sideBadge.className = 'apg-side-badge';
      sideBadge.dataset.side = preferred;
      sideBadge.textContent = preferred === 'left' ? '◧ Left' : 'Right ◨';
      sideBadge.title = 'Default side: ' + preferred + ' (click to filter)';
      sideBadge.addEventListener('click', (e) => {
        e.stopPropagation();
        activeSide = activeSide === preferred ? 'all' : preferred;
        renderSideFilters();
        renderTable();
      });
      tdSide.append(sideBadge);

      const sideButtons = [];
      [['left', '◧ Left'], ['right', 'Right ◨']].forEach(([side, text]) => {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'ai-btn' + (side === preferred ? ' ai-btn-primary' : '');
        open.textContent = text;
        open.title = 'Open in the ' + side + ' sidebar';
        open.dataset.side = side;
        if (side === 'left' && typeof opts.addSidebar !== 'function') open.hidden = true;
        open.addEventListener('click', async () => {
          sideButtons.forEach(b => { b.disabled = true; });
          open.textContent = '…';
          const cfg = {};
          if (sysInput && sysInput.value.trim()) cfg.system = sysInput.value.trim();
          if (useCtx && useCtx.checked && typeof opts.pageContext === 'function') cfg.context = opts.pageContext;
          let ok = false;
          if (typeof opts.addSidebar === 'function') {
            try { ok = (await opts.addSidebar(spec, cfg, side)) !== false; } catch (_e) { ok = false; }
          } else {
            ok = await _embedIntoRight(opts, spec, cfg);
          }
          closeDlg();
          if (!ok) window.AppUIToast && window.AppUIToast.error && window.AppUIToast.error('Could not open ' + spec.label);
        });
        sideButtons.push(open);
        acts.append(open);
      });
      tdActs.append(acts);

      tr.append(tdName, tdDesc, tdSide, tdActs);
      tbody.append(tr);
      if (optsRow) tbody.append(optsRow);
    }

    function renderTable() {
      tableWrap.replaceChildren();
      const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
      const filtered = allSpecs.filter(entry => {
        if (activeSide !== 'all' && entryPreferredSide(entry) !== activeSide) return false;
        if (activeCat === 'recommended' && !entry.recommended) return false;
        if (activeCat !== 'all' && activeCat !== 'recommended' && entry.cat !== activeCat) return false;
        if (!terms.length) return true;
        const s = entry.spec;
        const hay = [s.label, s.description, entry.recReason, s.app_id, s.type].filter(Boolean).join(' ').toLowerCase();
        return terms.every(t => hay.includes(t));
      });

      countEl.textContent = filtered.length + ' / ' + allSpecs.length;
      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'apg-empty';
        empty.append(document.createTextNode('No sidebars match the current filter.'));
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.className = 'ai-btn';
        reset.textContent = 'Clear filter';
        reset.addEventListener('click', () => {
          query = '';
          activeCat = 'all';
          activeSide = 'all';
          searchInput.value = '';
          renderTabs();
          renderSideFilters();
          renderTable();
        });
        empty.append(reset);
        tableWrap.append(empty);
        return;
      }

      const table = document.createElement('table');
      table.className = 'apg-table';
      table.innerHTML =
        '<thead><tr>'
        + '<th class="apg-col-name">Sidebar</th>'
        + '<th class="apg-col-desc">Description</th>'
        + '<th class="apg-col-side">Default</th>'
        + '<th class="apg-col-open">Dock</th>'
        + '</tr></thead>';
      const tbody = document.createElement('tbody');

      const showGroups = activeCat === 'all' && activeSide === 'all' && !terms.length;
      if (showGroups) {
        const recSet = new Set(recommendedSpecs);
        if (recommendedSpecs.length) {
          const isCollapsed = !!collapsed.__recommended;
          const gtr = document.createElement('tr');
          gtr.className = 'apg-group-row apg-group-rec';
          const gtd = document.createElement('td');
          gtd.colSpan = 4;
          const chev = document.createElement('span');
          chev.className = 'apg-chev';
          chev.textContent = isCollapsed ? '▸' : '▾';
          gtd.append(chev, document.createTextNode('★ Recommended for this app (' + recommendedSpecs.length + ')'));
          gtr.append(gtd);
          gtr.addEventListener('click', () => {
            collapsed.__recommended = !isCollapsed;
            renderTable();
          });
          tbody.append(gtr);
          if (!isCollapsed) recommendedSpecs.forEach(e => appendItemRows(tbody, e));
        }
        for (const g of groupsMeta) {
          const rows = filtered.filter(e => e.cat === g.id && !recSet.has(e));
          if (!rows.length) continue;
          const isCollapsed = !!collapsed[g.id];
          const gtr = document.createElement('tr');
          gtr.className = 'apg-group-row';
          const gtd = document.createElement('td');
          gtd.colSpan = 4;
          const chev = document.createElement('span');
          chev.className = 'apg-chev';
          chev.textContent = isCollapsed ? '▸' : '▾';
          gtd.append(chev, document.createTextNode(g.label + ' (' + rows.length + ')'));
          gtr.append(gtd);
          gtr.addEventListener('click', () => {
            collapsed[g.id] = !isCollapsed;
            renderTable();
          });
          tbody.append(gtr);
          if (!isCollapsed) rows.forEach(e => appendItemRows(tbody, e));
        }
      } else {
        filtered.forEach(e => appendItemRows(tbody, e));
      }

      table.append(tbody);
      tableWrap.append(table);
    }

    searchInput.addEventListener('input', () => {
      query = searchInput.value.trim();
      renderTable();
    });

    renderTabs();
    renderSideFilters();
    renderTable();
    setTimeout(() => searchInput.focus(), 30);
  }

  return {openGallery};
}};
