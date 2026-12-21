/* Embeddable Gemini Notebooks Left Sidebar (Sidebar Gallery provider: "gemini-notebooks"). */
(function () {
  'use strict';

  const TYPE = 'gemini-notebooks';
  const BASE = '/v1/apps/google/gemini_notebook/';
  const STYLE_ID = 'gemini-notebooks-sidebar-styles';
  const CSS = `
.gnbs-wrap { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; padding: 10px; gap: 8px; font-size: 12.5px; box-sizing: border-box; color: var(--text-primary, inherit); }
.gnbs-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.gnbs-head h4 { margin: 0; font-size: 13px; }
.gnbs-input { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.32)); background: var(--bg-elevated, transparent); color: inherit; font-family: inherit; font-size: 12px; }
.gnbs-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; }
.gnbs-row { border: 1px solid var(--border, rgba(127,127,127,0.2)); border-radius: 7px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; cursor: pointer; background: transparent; text-align: left; color: inherit; font-family: inherit; }
.gnbs-row:hover { border-color: var(--accent, #3b82f6); background: rgba(59,130,246,0.06); }
.gnbs-title { font-weight: 600; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gnbs-muted { font-size: 11px; opacity: 0.72; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gnbs-btn { padding: 2px 7px; border-radius: 5px; border: 1px solid var(--border, rgba(127,127,127,0.3)); background: transparent; color: inherit; cursor: pointer; font-size: 11px; text-decoration: none; }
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
      timeout: 30000,
      decode: (res) => res.json(),
    });
    if (!r.data || r.data.ok === false) throw new Error((r.data && (r.data.error || r.data._error)) || 'Gemini Notebook error');
    return r.data;
  }

  function mount(host) {
    injectCss();
    let dead = false;
    let all = [];

    host.replaceChildren();
    const wrap = el('div', null, 'gnbs-wrap');
    const head = el('div', null, 'gnbs-head');
    head.append(el('h4', '📓 Notebooks'));
    const openLink = el('a', 'Open ↗', 'gnbs-btn');
    openLink.href = '/apps/google/gemini_notebook/';
    head.append(openLink);

    const search = el('input', null, 'gnbs-input');
    search.type = 'search';
    search.placeholder = 'Filter notebooks…';

    const status = el('div', 'Loading notebooks…', 'gnbs-muted');
    const list = el('div', null, 'gnbs-list');
    wrap.append(head, search, status, list);
    host.append(wrap);

    function render() {
      const q = search.value.trim().toLowerCase();
      const rows = q ? all.filter((n) => (n.title || n.name || n.id || '').toLowerCase().includes(q)) : all;
      status.textContent = rows.length + ' of ' + all.length + ' notebook(s)';
      list.replaceChildren();
      for (const n of rows) {
        const row = el('button', null, 'gnbs-row');
        row.type = 'button';
        row.append(el('div', n.title || n.name || n.id || '(Notebook)', 'gnbs-title'));
        const cnt = n.source_count != null ? (n.source_count + ' sources') : (n.id || '');
        if (cnt) row.append(el('div', cnt, 'gnbs-muted'));
        row.onclick = () => {
          window.location.href = '/apps/google/gemini_notebook/' + (n.id ? '?notebook=' + encodeURIComponent(n.id) : '');
        };
        list.append(row);
      }
    }

    search.addEventListener('input', render);

    api('notebooks', {}).then((res) => {
      if (dead) return;
      all = res.notebooks || res.items || [];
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
        id: 'google/gemini_notebook',
        sidebarType: TYPE,
        title: 'Gemini Notebooks',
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
