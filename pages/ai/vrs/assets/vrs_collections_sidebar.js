/* Embeddable VRS Collections Left Sidebar (Sidebar Gallery provider: "vrs-collections"). */
(function () {
  'use strict';

  const TYPE = 'vrs-collections';
  const BASE = '/v1/apps/ai/vrs/';
  const STYLE_ID = 'vrs-collections-sidebar-styles';
  const CSS = `
.vrsc-wrap { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; padding: 10px; gap: 8px; font-size: 12.5px; box-sizing: border-box; color: var(--text-primary, inherit); }
.vrsc-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.vrsc-head h4 { margin: 0; font-size: 13px; }
.vrsc-input { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.32)); background: var(--bg-elevated, transparent); color: inherit; font-family: inherit; font-size: 12px; }
.vrsc-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; }
.vrsc-row { border: 1px solid var(--border, rgba(127,127,127,0.2)); border-radius: 7px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; cursor: pointer; background: transparent; text-align: left; color: inherit; font-family: inherit; }
.vrsc-row:hover { border-color: var(--accent, #3b82f6); background: rgba(59,130,246,0.06); }
.vrsc-title { font-weight: 600; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vrsc-muted { font-size: 11px; opacity: 0.72; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vrsc-btn { padding: 2px 7px; border-radius: 5px; border: 1px solid var(--border, rgba(127,127,127,0.3)); background: transparent; color: inherit; cursor: pointer; font-size: 11px; text-decoration: none; }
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
    if (!r.data || r.data.ok === false) throw new Error((r.data && (r.data.error || r.data._error)) || 'VRS error');
    return r.data;
  }

  function mount(host) {
    injectCss();
    let dead = false;
    let all = [];

    host.replaceChildren();
    const wrap = el('div', null, 'vrsc-wrap');
    const head = el('div', null, 'vrsc-head');
    head.append(el('h4', '📚 VRS Collections'));
    const openLink = el('a', 'Open ↗', 'vrsc-btn');
    openLink.href = '/apps/ai/vrs/';
    head.append(openLink);

    const search = el('input', null, 'vrsc-input');
    search.type = 'search';
    search.placeholder = 'Filter collections…';

    const status = el('div', 'Loading collections…', 'vrsc-muted');
    const list = el('div', null, 'vrsc-list');
    wrap.append(head, search, status, list);
    host.append(wrap);

    function render() {
      const q = search.value.trim().toLowerCase();
      const rows = q
        ? all.filter((c) => [c.title, c.name, c.uri, c.provider].filter(Boolean).join(' ').toLowerCase().includes(q))
        : all;
      status.textContent = rows.length + ' of ' + all.length + ' collection(s)';
      list.replaceChildren();
      for (const c of rows) {
        const row = el('button', null, 'vrsc-row');
        row.type = 'button';
        row.append(el('div', c.title || c.name || c.uri || '(Collection)', 'vrsc-title'));
        const sub = [c.provider, c.uri].filter(Boolean).join(' · ');
        if (sub) row.append(el('div', sub, 'vrsc-muted'));
        row.onclick = () => {
          window.location.href = '/apps/ai/vrs/' + (c.uri ? '?uri=' + encodeURIComponent(c.uri) : '');
        };
        list.append(row);
      }
    }

    search.addEventListener('input', render);

    api('collections', {}).then((res) => {
      if (dead) return;
      all = res.collections || [];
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
        id: 'ai/vrs',
        sidebarType: TYPE,
        title: 'VRS Collections',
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
