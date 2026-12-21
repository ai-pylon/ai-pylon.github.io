/* Embeddable Know-How Topics Left Sidebar (Sidebar Gallery provider: "knowhow-topics"). */
(function () {
  'use strict';

  const TYPE = "knowhow-topics";
  const BASE = "/v1/apps/platform/knowhow_manager/";
  const APP_URL = "/apps/platform/knowhow_manager/";
  const STYLE_ID = 'appui-generic-list-sidebar-styles';
  const CSS = `
.agls-wrap { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; padding: 10px; gap: 8px; font-size: 12.5px; box-sizing: border-box; color: var(--text-primary, inherit); }
.agls-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.agls-head h4 { margin: 0; font-size: 13px; }
.agls-input { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.32)); background: var(--bg-elevated, transparent); color: inherit; font-family: inherit; font-size: 12px; }
.agls-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; }
.agls-row { border: 1px solid var(--border, rgba(127,127,127,0.2)); border-radius: 7px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; cursor: pointer; background: transparent; text-align: left; color: inherit; font-family: inherit; }
.agls-row:hover { border-color: var(--accent, #3b82f6); background: rgba(59,130,246,0.06); }
.agls-title { font-weight: 600; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agls-muted { font-size: 11px; opacity: 0.72; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agls-btn { padding: 2px 7px; border-radius: 5px; border: 1px solid var(--border, rgba(127,127,127,0.3)); background: transparent; color: inherit; cursor: pointer; font-size: 11px; text-decoration: none; }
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
    if (!r.data || r.data.ok === false) throw new Error((r.data && (r.data.error || r.data._error)) || 'Request failed');
    return r.data;
  }

  function extractItems(res) {
    const keys = ["findings", "items"];
    for (const k of keys) {
      if (Array.isArray(res[k])) return res[k];
    }
    for (const v of Object.values(res)) {
      if (Array.isArray(v)) return v;
    }
    return [];
  }

  function itemTitle(it) {
    if (typeof it === 'string') return it;
    return String(it.title || it.label || it.name || it.topic || it.meeting || it.code || it.id || it.path || '(Item)');
  }

  function itemSub(it) {
    if (typeof it === 'string') return '';
    const parts = [it.subtitle, it.description, it.category, it.folder, it.path, it.status, it.count != null ? (it.count + ' items') : ''].filter(Boolean);
    return parts.slice(0, 2).join(' · ');
  }

  function mount(host) {
    injectCss();
    let dead = false;
    let all = [];

    host.replaceChildren();
    const wrap = el('div', null, 'agls-wrap');
    const head = el('div', null, 'agls-head');
    head.append(el('h4', "\ud83d\udca1 Know-How Topics"));
    const openLink = el('a', 'Open ↗', 'agls-btn');
    openLink.href = APP_URL;
    head.append(openLink);

    const search = el('input', null, 'agls-input');
    search.type = 'search';
    search.placeholder = "Filter know-how topics\u2026";

    const status = el('div', 'Loading…', 'agls-muted');
    const list = el('div', null, 'agls-list');
    wrap.append(head, search, status, list);
    host.append(wrap);

    function render() {
      const q = search.value.trim().toLowerCase();
      const rows = q ? all.filter((it) => (itemTitle(it) + ' ' + itemSub(it)).toLowerCase().includes(q)) : all;
      const shown = rows.slice(0, 80);
      status.textContent = shown.length + ' of ' + all.length + ' item(s)';
      list.replaceChildren();
      for (const it of shown) {
        const row = el('button', null, 'agls-row');
        row.type = 'button';
        row.append(el('div', itemTitle(it), 'agls-title'));
        const sub = itemSub(it);
        if (sub) row.append(el('div', sub, 'agls-muted'));
        row.onclick = () => { window.location.href = APP_URL; };
        list.append(row);
      }
    }

    search.addEventListener('input', render);

    api("finding_list", {"limit": 60}).then((res) => {
      if (dead) return;
      all = extractItems(res);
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
        id: "platform/knowhow_manager",
        sidebarType: TYPE,
        title: "Know-How Topics",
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
