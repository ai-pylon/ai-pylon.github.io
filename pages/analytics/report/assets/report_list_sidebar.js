/* Embeddable Analysis Reports Left Sidebar (Sidebar Gallery provider: "report-list"). */
(function () {
  'use strict';

  const TYPE = 'report-list';
  const BASE = '/v1/apps/analytics/report/';
  const STYLE_ID = 'report-list-sidebar-styles';
  const CSS = `
.rpls-wrap { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; padding: 10px; gap: 8px; font-size: 12.5px; box-sizing: border-box; color: var(--text-primary, inherit); }
.rpls-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.rpls-head h4 { margin: 0; font-size: 13px; }
.rpls-input { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.32)); background: var(--bg-elevated, transparent); color: inherit; font-family: inherit; font-size: 12px; }
.rpls-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; }
.rpls-row { border: 1px solid var(--border, rgba(127,127,127,0.2)); border-radius: 7px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; cursor: pointer; background: transparent; text-align: left; color: inherit; font-family: inherit; }
.rpls-row:hover { border-color: var(--accent, #3b82f6); background: rgba(59,130,246,0.06); }
.rpls-title { font-weight: 600; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rpls-muted { font-size: 11px; opacity: 0.72; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rpls-btn { padding: 2px 7px; border-radius: 5px; border: 1px solid var(--border, rgba(127,127,127,0.3)); background: transparent; color: inherit; cursor: pointer; font-size: 11px; text-decoration: none; }
`;

  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = String(text);
    if (cls) n.className = cls;
    return n;
  }

  async function api(op, body) {
    const r = await AppUIApi.requestResponse(BASE + op, body || {}, {
      method: 'POST',
      timeout: 25000,
      decode: (res) => res.json(),
    });
    if (!r.data || r.data.ok === false) throw new Error((r.data && (r.data.error || r.data._error)) || 'Report list error');
    return r.data;
  }

  function mount(host) {
    injectCss();
    let dead = false;
    let all = [];

    host.replaceChildren();
    const wrap = el('div', null, 'rpls-wrap');
    const head = el('div', null, 'rpls-head');
    head.append(el('h4', '📑 Reports'));
    const openLink = el('a', 'Open ↗', 'rpls-btn');
    openLink.href = '/apps/analytics/report/';
    head.append(openLink);

    const search = el('input', null, 'rpls-input');
    search.type = 'search';
    search.placeholder = 'Filter reports…';

    const status = el('div', 'Loading reports…', 'rpls-muted');
    const list = el('div', null, 'rpls-list');
    wrap.append(head, search, status, list);
    host.append(wrap);

    function render() {
      const q = search.value.trim().toLowerCase();
      const rows = q ? all.filter((r) => [r.title, r.name, r.path].filter(Boolean).join(' ').toLowerCase().includes(q)) : all;
      status.textContent = rows.length + ' of ' + all.length + ' report(s)';
      list.replaceChildren();
      for (const r of rows) {
        const row = el('button', null, 'rpls-row');
        row.type = 'button';
        row.append(el('div', r.title || r.name || r.path || '(Report)', 'rpls-title'));
        if (r.path) row.append(el('div', r.path, 'rpls-muted'));
        row.onclick = () => {
          const target = r.path || r.uri || r.name || '';
          window.location.href = '/apps/analytics/report/' + (target ? '?report=' + encodeURIComponent(target) : '');
        };
        list.append(row);
      }
    }

    search.addEventListener('input', render);

    api('list', {}).then((res) => {
      if (dead) return;
      all = res.reports || res.items || [];
      render();
    }).catch((err) => {
      if (!dead) status.textContent = 'Error: ' + err.message;
    });

    return () => {
      dead = true;
      host.replaceChildren();
    };
  }

  function register() {
    if (window.AppUIPanelApp && typeof AppUIPanelApp.registerSidebarType === 'function') {
      AppUIPanelApp.registerSidebarType({
        id: 'analytics/report',
        sidebarType: TYPE,
        title: 'Reports',
        mount,
        mountSidebar: mount,
      });
    }
  }
  register();
  if (window.AppUIReady && typeof window.AppUIReady.then === 'function') {
    window.AppUIReady.then(register);
  }
})();
