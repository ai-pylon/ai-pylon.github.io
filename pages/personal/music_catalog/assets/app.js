// Music & Classical Catalog — Left Drive File Tree + Center Catalog/Folder Browser + Right Music Player Sidebar
window.AppUIReady.then(() => {
  const CATALOG_API = "/v1/apps/personal/music_catalog/";
  const PLAYER_API = "/v1/apps/personal/music_player/";
  const KB_API = "/v1/apps/knowledge/kb_core/";

  const DRIVE_ROOTS = [
    { name: "Classical (Drive)", path: "vfs://gdrive://Music/Classical", icon: "🎻", hasChildren: true, data: { folder: true } },
    { name: "Music (Drive)", path: "vfs://gdrive://Music", icon: "🎵", hasChildren: true, data: { folder: true } },
  ];

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  async function postJson(url, args = {}) {
    const r = await AppUIApi.requestResponse(url, args, {
      method: "POST",
      timeout: 60000,
      decode: (x) => x.json(),
    });
    if (!r.data?.ok) throw new Error(r.data?.error || "Request failed");
    return r.data;
  }

  function toDriveVfsUrl(d) {
    const direct = d && d.metadata && d.metadata.vfsFolder;
    if (typeof direct === "string" && direct.startsWith("vfs://")) return direct;
    const folder = String((d && d.folder) || "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!folder) return "";
    if (/^music\/classical\//i.test(folder)) return "vfs://gdrive://Music/Classical/" + folder.slice("music/classical/".length);
    if (/^music\//i.test(folder)) return "vfs://gdrive://Music/" + folder.slice("music/".length);
    return "vfs://gdrive://Music/Classical/" + folder;
  }

  const state = {
    mode: "catalog", // "catalog" | "folder"
    section: "Classical",
    folder: "",
    query: "",
    page: 1,
    pageSize: 48,
    items: [],
    total: 0,
    counts: { Classical: "…", Music: "…" },
    selected: null,
    folderUrl: "",
    folderEntries: [],
  };

  let app, mainEl, detailEl, catSbEl, _suppressRoute = false;

  function readRoute() {
    const p = new URLSearchParams(window.location.search);
    const drive = (p.get("drive") || "").trim();
    const secRaw = (p.get("section") || "").trim();
    const section = secRaw === "Music" ? "Music" : "Classical";
    const folder = (p.get("folder") || "").trim().replace(/^\/+|\/+$/g, "");
    const query = (p.get("q") || "").trim();
    const page = Math.max(1, parseInt(p.get("page") || "1", 10) || 1);
    const item = (p.get("item") || "").trim();
    return { drive, section, folder, query, page, item };
  }

  function syncUrl(push = true) {
    if (_suppressRoute) return;
    const p = new URLSearchParams();
    if (state.mode === "folder" && state.folderUrl) {
      p.set("drive", state.folderUrl);
    } else {
      if (state.section && state.section !== "Classical") p.set("section", state.section);
      if (state.folder) p.set("folder", state.folder);
      if (state.query) p.set("q", state.query);
      if (state.page > 1) p.set("page", String(state.page));
      if (state.selected && state.selected.source_id) p.set("item", state.selected.source_id);
    }
    const qs = p.toString();
    const next = window.location.pathname + (qs ? "?" + qs : "");
    const cur = window.location.pathname + window.location.search;
    if (next === cur) return;
    try {
      if (push) window.history.pushState(null, "", next);
      else window.history.replaceState(null, "", next);
    } catch (_) {}
  }

  function applyRoute(route) {
    _suppressRoute = true;
    try {
      state.section = route.section;
      state.folder = route.folder;
      state.query = route.query;
      state.page = route.page;
      const inp = catSbEl && catSbEl.querySelector("#mc-search");
      if (inp) inp.value = state.query;
      if (route.drive) {
        if (app?.sidebars?.activate) app.sidebars.activate("left", "drive-tree");
        void openDriveFolder(route.drive, { push: false });
      } else {
        state.mode = "catalog";
        if (!route.item) state.selected = null;
        void loadCatalog({ push: false });
        if (route.item) {
          void selectAlbum({ section: route.section, source_id: route.item, title: route.item }, { push: false });
        }
      }
    } finally {
      _suppressRoute = false;
    }
  }

  function ensureRightOpen(tabId) {
    try {
      const rEl = document.getElementById("app-right");
      if (rEl && rEl.classList.contains("ai-app-hidden")) AppUI.toggleRightSidebar();
      if (tabId && app?.sidebars?.activate) app.sidebars.activate("right", tabId);
    } catch (_) {}
  }

  function playInSidebar(vfsUrl) {
    ensureRightOpen("music-player-queue");
    if (window.MusicPlayerSidebar && typeof window.MusicPlayerSidebar.playFolder === "function") {
      void window.MusicPlayerSidebar.playFolder(vfsUrl);
    }
  }

  function playTracksInSidebar(tracks, idx = 0) {
    ensureRightOpen("music-player-queue");
    if (window.MusicPlayerSidebar && typeof window.MusicPlayerSidebar.playTracks === "function") {
      void window.MusicPlayerSidebar.playTracks(tracks, idx);
    }
  }

  function renderDriveTree(host) {
    const col = document.createElement("div");
    col.style.cssText = "flex:1;min-height:0;height:100%;padding:10px;display:flex;flex-direction:column;gap:8px;box-sizing:border-box;overflow:hidden";
    const hdr = document.createElement("div");
    hdr.style.cssText = "flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:6px";
    hdr.innerHTML = '<strong style="font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-muted)">Google Drive Music</strong>';
    const catBtn = document.createElement("button");
    catBtn.type = "button";
    catBtn.className = "cv-btn sm";
    catBtn.textContent = "🎼 Catalog";
    catBtn.onclick = () => { state.mode = "catalog"; loadCatalog(); };
    hdr.append(catBtn);

    const treeWrap = document.createElement("div");
    treeWrap.style.cssText = "flex:1;min-height:0;overflow-y:auto;overflow-x:hidden";
    col.replaceChildren(hdr, treeWrap);
    host.replaceChildren(col);

    const tree = AppUITree.create({
      container: treeWrap,
      searchable: true,
      searchPlaceholder: "Filter Drive folders…",
      storageKey: "music-catalog:drive-tree",
      urlParam: "drive",
      autoSelectRoute: false,
      onExpand: async (n, done) => {
        try {
          const r = await postJson(PLAYER_API + "browse", { url: n.path, fresh: true });
          const kids = (r.entries || [])
            .filter((e) => e.kind === "dir")
            .map((e) => ({ name: e.name, path: e.url, icon: "📁", hasChildren: true, data: { folder: true } }));
          done(kids);
        } catch (_) {
          done([]);
        }
      },
      onSelect: (n) => {
        if (n.data?.folder) openDriveFolder(n.path);
      },
    });
    tree.setRoots(DRIVE_ROOTS);
  }

  function mapCatNode(n, depth = 0) {
    const hasKids = Array.isArray(n.children) && n.children.length > 0;
    const icon = depth === 0 ? (n.section === "Classical" ? "🎻" : "🎵")
      : (depth === 1 ? "📁" : "👤");
    return {
      name: n.name,
      path: n.path,
      icon,
      badge: String(n.count || 0),
      hasChildren: hasKids,
      children: hasKids ? n.children.map((c) => mapCatNode(c, depth + 1)) : undefined,
      data: { section: n.section, folder: depth === 0 ? "" : n.path },
    };
  }

  function renderCatalogSidebar(host) {
    catSbEl = host;
    const col = document.createElement("div");
    col.style.cssText = "flex:1;min-height:0;height:100%;padding:10px;display:flex;flex-direction:column;gap:8px;box-sizing:border-box;overflow:hidden";
    const searchRow = document.createElement("div");
    searchRow.style.cssText = "flex:0 0 auto;display:flex;gap:6px";
    searchRow.innerHTML =
      '<input class="cv-input" id="mc-search" type="search" placeholder="Search albums, artists…" value="' + esc(state.query) + '" style="flex:1;min-width:0">' +
      '<button type="button" class="cv-btn primary sm" id="mc-go">Go</button>';

    const treeWrap = document.createElement("div");
    treeWrap.style.cssText = "flex:1;min-height:0;overflow-y:auto;overflow-x:hidden";
    treeWrap.innerHTML = '<div class="cv-empty" style="padding:18px 8px">Loading catalog tree…</div>';
    col.replaceChildren(searchRow, treeWrap);
    host.replaceChildren(col);

    const inp = searchRow.querySelector("#mc-search");
    const go = () => { state.mode = "catalog"; state.query = inp.value.trim(); state.page = 1; loadCatalog(); };
    inp.onkeydown = (e) => { if (e.key === "Enter") go(); };
    searchRow.querySelector("#mc-go").onclick = go;

    postJson(CATALOG_API + "tree", {})
      .then((res) => {
        if (res.counts) state.counts = res.counts;
        treeWrap.innerHTML = "";
        const tree = AppUITree.create({
          container: treeWrap,
          searchable: true,
          searchPlaceholder: "Filter tree folders…",
          storageKey: "music-catalog:catalog-tree",
          urlParam: "folder",
          autoSelectRoute: false,
          onSelect: (n) => {
            if (!n || !n.data) return;
            state.mode = "catalog";
            state.section = n.data.section || "Classical";
            state.folder = n.data.folder || "";
            state.page = 1;
            loadCatalog();
          },
        });
        tree.setRoots((res.roots || []).map((r) => mapCatNode(r, 0)));
      })
      .catch((e) => {
        treeWrap.innerHTML = '<div class="cv-empty" style="padding:18px 8px">Tree error: ' + esc(e.message) + '</div>';
      });
  }

  async function openDriveFolder(vfsUrl, opts = {}) {
    state.mode = "folder";
    state.folderUrl = vfsUrl;
    if (opts.push !== false) syncUrl(true);
    renderMain("Loading Drive folder…");
    try {
      const r = await postJson(PLAYER_API + "browse", { url: vfsUrl, fresh: true });
      state.folderEntries = r.entries || [];
      renderFolderView();
    } catch (e) {
      renderDriveError(vfsUrl, e.message || String(e));
    }
  }

  function renderDriveError(vfsUrl, msg) {
    if (!mainEl) return;
    const isAuth = /auth|expired|revoked|invalid_grant|token/i.test(msg);
    mainEl.innerHTML =
      '<div class="cv-main">' +
        '<div class="cv-topbar">' +
          '<div style="min-width:0">' +
            '<h1>⚠️ Drive Folder Unavailable</h1>' +
            '<div class="cv-sub cv-mono">' + esc(vfsUrl) + '</div>' +
          '</div>' +
          '<div class="cv-pager">' +
            '<button type="button" class="cv-btn" id="mc-err-retry">↻ Retry</button>' +
            '<button type="button" class="cv-btn" id="mc-err-cat">🎼 Catalog</button>' +
          '</div>' +
        '</div>' +
        '<div class="cv-empty" style="display:flex;flex-direction:column;align-items:center;gap:12px">' +
          '<div>' + esc(msg) + '</div>' +
          (isAuth
            ? '<a class="cv-btn primary" href="/apps/file/gdrive/" target="_blank" rel="noopener" style="text-decoration:none">🔑 Google Drive 다시 로그인 (/apps/file/gdrive/)</a>'
            : '') +
        '</div>' +
      '</div>';
    mainEl.querySelector("#mc-err-retry").onclick = () => openDriveFolder(vfsUrl);
    mainEl.querySelector("#mc-err-cat").onclick = () => { state.mode = "catalog"; loadCatalog(); };
  }

  function renderFolderView() {
    if (!mainEl) return;
    const dirs = state.folderEntries.filter((e) => e.kind === "dir");
    const tracks = state.folderEntries.filter((e) => e.kind === "track");
    const files = state.folderEntries.filter((e) => e.kind === "file");
    const folderName = state.folderUrl.split("/").filter(Boolean).at(-1) || state.folderUrl;

    mainEl.innerHTML =
      '<div class="cv-main">' +
        '<div class="cv-topbar">' +
          '<div style="min-width:0">' +
            '<h1>📁 ' + esc(folderName) + '</h1>' +
            '<div class="cv-sub cv-mono">' + esc(state.folderUrl) + '</div>' +
          '</div>' +
          '<div class="cv-pager">' +
            (tracks.length ? '<button type="button" class="cv-btn primary" id="mc-play-all">▶ Play All (' + tracks.length + ')</button>' : '') +
            '<button type="button" class="cv-btn" id="mc-back-cat">🎼 Catalog</button>' +
          '</div>' +
        '</div>' +
        (dirs.length
          ? '<div class="cv-grid">' + dirs.map((d, i) =>
              '<article class="cv-card" data-dir="' + i + '"><div class="cv-card-title">📁 ' + esc(d.name) + '</div></article>'
            ).join("") + '</div>'
          : '') +
        (tracks.length
          ? '<div class="cv-list">' + tracks.map((t, i) =>
              '<div class="cv-row" data-tr="' + i + '">' +
                '<span class="cv-badge accent">▶ ' + String(i + 1).padStart(2, "0") + '</span>' +
                '<span class="cv-card-title" style="-webkit-line-clamp:1">' + esc(t.name) + '</span>' +
                '<span style="font-size:11px;color:var(--text-muted)">' + (t.size ? (t.size / 1048576).toFixed(1) + " MB" : "") + '</span>' +
              '</div>'
            ).join("") + '</div>'
          : (!dirs.length ? '<div class="cv-empty">No playable audio files in this folder.</div>' : '')) +
        (files.length
          ? '<div class="cv-list" style="opacity:.75">' + files.map((f) =>
              '<div class="cv-row" style="cursor:default">' +
                '<span class="cv-badge">' + (f.name.toLowerCase().endsWith(".cue") ? "💿 CUE" : "📄 File") + '</span>' +
                '<span class="cv-card-title" style="-webkit-line-clamp:1">' + esc(f.name) + '</span>' +
                '<span style="font-size:11px;color:var(--text-muted)">' + (f.size ? (f.size / 1048576).toFixed(1) + " MB" : "") + '</span>' +
              '</div>'
            ).join("") + '</div>'
          : '') +
      '</div>';

    const playAll = mainEl.querySelector("#mc-play-all");
    if (playAll) playAll.onclick = () => playTracksInSidebar(tracks, 0);
    mainEl.querySelector("#mc-back-cat").onclick = () => { state.mode = "catalog"; loadCatalog(); };
    mainEl.querySelectorAll("[data-dir]").forEach((el) => {
      el.onclick = () => openDriveFolder(dirs[Number(el.getAttribute("data-dir"))].url);
    });
    mainEl.querySelectorAll("[data-tr]").forEach((el) => {
      el.onclick = () => playTracksInSidebar(tracks, Number(el.getAttribute("data-tr")));
    });
  }

  function renderMain(loadingMsg) {
    if (!mainEl) return;
    const totalPages = Math.max(1, Math.ceil((state.total || 0) / state.pageSize));
    const label = state.folder
      ? (state.section === "Classical" ? "🎻 " : "🎵 ") + state.folder.replace(/\//g, " / ")
      : (state.section === "Classical" ? "🎻 Classical" : "🎵 Music");

    let bodyHtml = "";
    if (loadingMsg) bodyHtml = '<div class="cv-empty">' + esc(loadingMsg) + '</div>';
    else if (!state.items.length) bodyHtml = '<div class="cv-empty">No albums found.</div>';
    else {
      bodyHtml = '<div class="cv-grid">' + state.items.map((item, idx) => {
        const active = state.selected && state.selected.source_id === item.source_id ? " active" : "";
        return (
          '<article class="cv-card' + active + '" data-idx="' + idx + '">' +
            '<div class="cv-card-top"><span class="cv-badge accent">' + esc(item.section || state.section) + '</span></div>' +
            '<div class="cv-card-title" title="' + esc(item.title) + '">' + esc(item.title) + '</div>' +
            '<div class="cv-card-meta">' +
              '<span class="cv-mono">' + esc(item.source_id) + '</span>' +
              '<span>' + esc((item.updated_at || item.captured_at || "").slice(0, 10)) + '</span>' +
            '</div>' +
          '</article>'
        );
      }).join("") + '</div>';
    }

    mainEl.innerHTML =
      '<div class="cv-main">' +
        '<div class="cv-topbar">' +
          '<div>' +
            '<h1>' + label + ' <span style="font-weight:400;color:var(--text-muted);font-size:14px">(' + state.total + ')</span></h1>' +
            '<div class="cv-sub">Click an album to inspect &amp; play in the right sidebar, or browse Google Drive on the left.</div>' +
          '</div>' +
          '<div class="cv-pager">' +
            (state.folder ? '<button type="button" class="cv-btn sm" id="mc-clear-fld">✕ All ' + esc(state.section) + '</button>' : '') +
            '<button type="button" class="cv-btn sm" id="mc-prev"' + (state.page <= 1 ? " disabled" : "") + '>← Prev</button>' +
            '<span style="font-size:12px;color:var(--text-muted)">Page ' + state.page + ' / ' + totalPages + '</span>' +
            '<button type="button" class="cv-btn sm" id="mc-next"' + (state.page >= totalPages ? " disabled" : "") + '>Next →</button>' +
          '</div>' +
        '</div>' +
        bodyHtml +
      '</div>';

    const clr = mainEl.querySelector("#mc-clear-fld");
    if (clr) clr.onclick = () => { state.folder = ""; state.page = 1; loadCatalog(); };
    mainEl.querySelector("#mc-prev").onclick = () => { if (state.page > 1) { state.page--; loadCatalog(); } };
    mainEl.querySelector("#mc-next").onclick = () => { if (state.page < totalPages) { state.page++; loadCatalog(); } };
    mainEl.querySelectorAll("[data-idx]").forEach((el) => {
      el.onclick = () => selectAlbum(state.items[Number(el.getAttribute("data-idx"))]);
    });
  }

  async function selectAlbum(item, opts = {}) {
    state.selected = item;
    if (opts.push !== false) syncUrl(true);
    if (state.mode === "catalog") renderMain();
    ensureRightOpen("details");
    if (!detailEl) return;
    detailEl.innerHTML = '<div class="cv-detail"><div class="cv-empty">Loading album details…</div></div>';
    try {
      const res = await postJson(KB_API + "item_get", { section: item.section || state.section, source_id: item.source_id });
      const d = res.data || {};
      const vfsUrl = toDriveVfsUrl(d);
      const artists = Array.isArray(d.artist) ? d.artist : (d.artist ? [d.artist] : []);
      const body = String(d.bodyMarkdown || d.body || d.summary || "").trim();

      detailEl.innerHTML =
        '<div class="cv-detail">' +
          '<h2>' + esc(d.title || item.title) + '</h2>' +
          '<div class="cv-chips">' +
            '<span class="cv-badge accent">' + esc(item.section || state.section) + '</span>' +
            (d.year ? '<span class="cv-badge">' + esc(d.year) + '</span>' : '') +
            (d.recording ? '<span class="cv-badge">' + esc(d.recording) + '</span>' : '') +
            artists.map((a) => '<span class="cv-badge">' + esc(a) + '</span>').join("") +
          '</div>' +
          (vfsUrl
            ? '<div style="display:flex;flex-direction:column;gap:6px">' +
                '<button type="button" class="cv-btn primary" id="mc-play-here">▶ Play in Sidebar Player</button>' +
                '<button type="button" class="cv-btn" id="mc-open-folder">📁 Open Drive Folder Here</button>' +
                '<a class="cv-btn" style="text-align:center;text-decoration:none" href="/apps/personal/music_player/?folder=' + encodeURIComponent(vfsUrl) + '">Open Full Music Player ↗</a>' +
              '</div>'
            : '') +
          (d.folder ? '<div><div class="cv-sec-lbl">Drive Folder</div><div class="cv-box cv-mono" style="font-size:11px">' + esc(d.folder) + '</div></div>' : '') +
          (body ? '<div><div class="cv-sec-lbl">Notes &amp; Metadata</div><div class="cv-box">' + esc(body) + '</div></div>' : '') +
        '</div>';

      const ph = detailEl.querySelector("#mc-play-here");
      if (ph) ph.onclick = () => playInSidebar(vfsUrl);
      const of = detailEl.querySelector("#mc-open-folder");
      if (of) of.onclick = () => openDriveFolder(vfsUrl);
    } catch (e) {
      detailEl.innerHTML = '<div class="cv-detail"><div class="cv-empty">Error: ' + esc(e.message) + '</div></div>';
    }
  }

  async function loadCatalog(opts = {}) {
    if (opts.push !== false) syncUrl(true);
    renderMain("Loading " + (state.folder || state.section) + "…");
    try {
      const res = await postJson(CATALOG_API + "list", {
        section: state.section,
        folder: state.folder || undefined,
        query: state.query || undefined,
        page: state.page,
        page_size: state.pageSize,
      });
      state.items = res.items || [];
      state.total = Number(res.total || 0);
      if (!state.query && !state.folder) state.counts[state.section] = state.total;
      renderMain();
    } catch (e) {
      renderMain("Error: " + e.message);
    }
  }

  // Inject shared CatalogView CSS + independent 3-pane scrolling rules
  if (!document.getElementById("appui-catalog-view-css")) {
    const tmp = document.createElement("style");
    tmp.id = "appui-catalog-view-css";
    tmp.textContent = "#app-left,#app-right,#app-content{min-height:0;overflow:hidden}#app-content-body{flex:1;min-height:0;overflow-y:auto}.cv-sb{padding:14px 12px;display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;box-sizing:border-box;overflow-y:auto}.cv-sb h3{margin:0;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted)}.cv-nav{display:flex;flex-direction:column;gap:6px}.cv-nav-btn{display:flex;align-items:center;justify-content:space-between;padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-size:13px;font-weight:500;cursor:pointer}.cv-nav-btn.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,var(--bg-elevated));color:var(--accent);font-weight:600}.cv-cnt{font-size:11px;padding:2px 7px;border-radius:999px;background:var(--bg-secondary);color:var(--text-muted)}.cv-input{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-primary);font-size:12.5px}.cv-btn{padding:7px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-size:12px;font-weight:500;cursor:pointer}.cv-btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}.cv-btn.sm{padding:4px 8px;font-size:11px}.cv-main{padding:18px 22px 32px;max-width:1280px;margin:0 auto;display:flex;flex-direction:column;gap:14px}.cv-topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 18px;border:1px solid var(--border);border-radius:12px;background:var(--bg-elevated)}.cv-topbar h1{margin:0;font-size:18px;font-weight:700}.cv-sub{font-size:12px;color:var(--text-muted);margin-top:2px}.cv-pager{display:flex;align-items:center;gap:8px}.cv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}.cv-card{border:1px solid var(--border);border-radius:11px;background:var(--bg-elevated);padding:13px 14px;display:flex;flex-direction:column;gap:8px;cursor:pointer}.cv-card:hover,.cv-card.active{border-color:var(--accent)}.cv-card-title{font-size:13.5px;font-weight:600;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.cv-card-meta{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--text-muted);padding-top:6px;border-top:1px solid var(--border)}.cv-badge{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:600;background:var(--bg-secondary);color:var(--text-secondary);border:1px solid var(--border)}.cv-badge.accent{background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent);border-color:color-mix(in srgb,var(--accent) 35%,transparent)}.cv-list{display:flex;flex-direction:column;gap:5px}.cv-row{display:grid;grid-template-columns:80px minmax(0,1fr) auto;align-items:center;gap:10px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-elevated);cursor:pointer}.cv-row:hover{border-color:var(--accent)}.cv-detail{padding:16px 14px;display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;box-sizing:border-box;overflow-y:auto}.cv-detail h2{margin:0;font-size:16px;line-height:1.3}.cv-chips{display:flex;flex-wrap:wrap;gap:5px}.cv-sec-lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted);margin-bottom:4px;font-weight:600}.cv-box{padding:10px 12px;border-radius:9px;border:1px solid var(--border);background:var(--bg-secondary);font-size:12.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word}.cv-mono{font-family:var(--font-mono,ui-monospace,Consolas,monospace);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cv-empty{padding:36px 16px;text-align:center;color:var(--text-muted);font-size:13px}";
    document.head.append(tmp);
  }

  app = AppUI.createApp({
    id: "personal-music-catalog",
    title: "Music & Classical Catalog",
    leftSidebar: {
      width: 290,
      tabs: [
        { id: "catalog", label: "🎼 Catalog Tree", active: true, render: renderCatalogSidebar },
        { id: "drive-tree", label: "📁 Drive Tree", render: renderDriveTree },
      ],
    },
    rightSidebar: {
      width: 350,
      title: "Player & Details",
      tabs: [
        { id: "music-player-queue", label: "♫ Player", active: true, render: (h) => { if (window.MusicPlayerSidebar) window.MusicPlayerSidebar.mount(h); } },
        { id: "details", label: "📋 Details", render: (h) => { detailEl = h; h.innerHTML = '<div class="cv-detail"><div class="cv-empty">Select a catalog album to view metadata and play.</div></div>'; } },
      ],
    },
    content: { render: (h) => { mainEl = h; applyRoute(readRoute()); } },
    statusbar: {},
  });

  window.addEventListener("popstate", () => applyRoute(readRoute()));
  ensureRightOpen();
});
