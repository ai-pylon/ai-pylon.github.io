/* Embeddable Music Library Left Sidebar (Sidebar Gallery provider: "music-library").
 * Browse Classical & Music catalog folders, tags, and albums from any AppUI page.
 */
(function () {
  'use strict';

  const TYPE = 'music-library';
  const BASE = '/v1/apps/personal/library/music/';
  const STYLE_ID = 'music-library-sidebar-styles';
  const CSS = `
.mls-wrap { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; padding: 10px; gap: 8px; font-size: 12.5px; box-sizing: border-box; color: var(--text-primary, inherit); }
.mls-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.mls-head h4 { margin: 0; font-size: 13px; }
.mls-segs { display: flex; gap: 4px; }
.mls-seg { flex: 1; padding: 4px 6px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.3)); background: transparent; color: inherit; cursor: pointer; font-size: 11.5px; font-family: inherit; }
.mls-seg.active { background: color-mix(in srgb, var(--accent, #3b82f6) 18%, transparent); border-color: var(--accent, #3b82f6); color: var(--accent, #60a5fa); font-weight: 600; }
.mls-input { width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border, rgba(127,127,127,0.32)); background: var(--bg-elevated, transparent); color: inherit; font-family: inherit; font-size: 12px; }
.mls-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; }
.mls-row { border: 1px solid var(--border, rgba(127,127,127,0.2)); border-radius: 7px; padding: 6px 8px; display: flex; flex-direction: column; gap: 3px; cursor: pointer; background: transparent; text-align: left; color: inherit; font-family: inherit; }
.mls-row:hover { border-color: var(--accent, #3b82f6); background: rgba(59,130,246,0.06); }
.mls-title { font-weight: 600; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mls-muted { font-size: 11px; opacity: 0.72; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mls-btn { padding: 2px 7px; border-radius: 5px; border: 1px solid var(--border, rgba(127,127,127,0.3)); background: transparent; color: inherit; cursor: pointer; font-size: 11px; text-decoration: none; }
.mls-tags { display: flex; flex-wrap: wrap; gap: 4px; max-height: 70px; overflow-y: auto; }
.mls-tag { padding: 2px 6px; border-radius: 999px; border: 1px solid var(--border, rgba(127,127,127,0.28)); background: transparent; color: inherit; cursor: pointer; font-size: 10.5px; font-family: inherit; }
.mls-tag.active { background: color-mix(in srgb, var(--accent, #3b82f6) 20%, transparent); border-color: var(--accent, #3b82f6); color: var(--accent, #60a5fa); }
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
    if (window.AppUIApi && AppUIApi.requestResponse) {
      const r = await AppUIApi.requestResponse(BASE + op, body || {}, {
        method: 'POST',
        timeout: 30000,
        decode: (res) => res.json(),
      });
      if (!r.data || r.data.ok === false) throw new Error((r.data && (r.data.error || r.data._error)) || 'Music library error');
      return r.data;
    }
    const r = await fetch(BASE + op, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const d = await r.json();
    if (!d || d.ok === false) throw new Error((d && (d.error || d._error)) || 'Music library error');
    return d;
  }

  function openAlbumUrl(section, sourceId) {
    const p = new URLSearchParams();
    if (section && section !== 'Classical') p.set('section', section);
    if (sourceId) p.set('item', sourceId);
    const qs = p.toString();
    return '/apps/personal/library/music/' + (qs ? '?' + qs : '');
  }

  function mount(host) {
    injectCss();
    let dead = false;
    let timer = null;
    let section = 'Classical';
    let activeTag = '';

    host.replaceChildren();
    const wrap = el('div', null, 'mls-wrap');

    const head = el('div', null, 'mls-head');
    head.append(el('h4', '🎼 Music Library'));
    const openLink = el('a', 'Open ↗', 'mls-btn');
    openLink.href = '/apps/personal/library/music/';
    head.append(openLink);

    const segs = el('div', null, 'mls-segs');
    const secButtons = {};
    ['Classical', 'Music'].forEach((sec) => {
      const b = el('button', sec === 'Classical' ? '🎻 Classical' : '🎵 Music', 'mls-seg' + (sec === section ? ' active' : ''));
      b.type = 'button';
      b.onclick = () => {
        section = sec;
        Object.entries(secButtons).forEach(([k, btn]) => btn.classList.toggle('active', k === section));
        void load();
      };
      secButtons[sec] = b;
      segs.append(b);
    });

    const search = el('input', null, 'mls-input');
    search.type = 'search';
    search.placeholder = 'Search albums, composers, artists…';

    const tagsEl = el('div', null, 'mls-tags');
    const status = el('div', 'Loading music library…', 'mls-muted');
    const list = el('div', null, 'mls-list');

    wrap.append(head, segs, search, tagsEl, status, list);
    host.append(wrap);

    function renderTags(tags) {
      tagsEl.replaceChildren();
      const top = (Array.isArray(tags) ? tags : []).slice(0, 14);
      for (const t of top) {
        const name = typeof t === 'string' ? t : (t.name || t.tag || '');
        if (!name) continue;
        const b = el('button', name, 'mls-tag' + (activeTag === name ? ' active' : ''));
        b.type = 'button';
        b.onclick = () => {
          activeTag = activeTag === name ? '' : name;
          renderTags(top);
          void load();
        };
        tagsEl.append(b);
      }
    }

    async function loadTree() {
      try {
        const tr = await api('tree', {});
        if (dead) return;
        const counts = tr.counts || {};
        if (counts.Classical != null) secButtons.Classical.textContent = '🎻 Classical (' + counts.Classical + ')';
        if (counts.Music != null) secButtons.Music.textContent = '🎵 Music (' + counts.Music + ')';
        if (Array.isArray(tr.tags) && tr.tags.length) renderTags(tr.tags);
      } catch (_) {}
    }

    async function load() {
      const q = search.value.trim();
      status.textContent = q ? 'Searching…' : 'Loading ' + section + '…';
      try {
        const body = { section, page: 1, page_size: 40 };
        if (q) body.query = q;
        if (activeTag) body.tag = activeTag;
        const res = await api('list', body);
        if (dead) return;
        const items = res.items || [];
        const total = res.total != null ? res.total : items.length;
        status.textContent = items.length ? (items.length + ' of ' + total + ' album(s)') : 'No matching albums.';
        list.replaceChildren();
        for (const it of items) {
          const row = el('button', null, 'mls-row');
          row.type = 'button';
          row.append(el('div', it.title || it.name || it.source_id || '(Untitled)', 'mls-title'));
          const sub = [it.artist || it.composer || it.performer, it.folder].filter(Boolean).join(' · ');
          if (sub) row.append(el('div', sub, 'mls-muted'));
          row.onclick = () => {
            if (window.AppUISelectionBus && typeof AppUISelectionBus.publish === 'function') {
              AppUISelectionBus.publish('music-library:select', { section, item: it });
            }
            window.location.href = openAlbumUrl(section, it.source_id || it.id);
          };
          list.append(row);
        }
      } catch (err) {
        if (!dead) status.textContent = 'Error: ' + err.message;
      }
    }

    search.addEventListener('input', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(load, 220);
    });

    void loadTree();
    void load();
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
      host.replaceChildren();
    };
  }

  function register() {
    if (window.AppUIPanelApp && typeof AppUIPanelApp.registerSidebarType === 'function') {
      AppUIPanelApp.registerSidebarType({
        id: 'personal/library/music',
        sidebarType: TYPE,
        title: 'Music Library',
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
