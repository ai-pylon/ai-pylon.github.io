// Music & Classical Catalog — Left Drive File Tree + Center Catalog/Folder Browser + Right Music Player Sidebar
window.AppUIReady.then(() => {
  const CATALOG_API = "/v1/apps/personal/library/music/";
  const PLAYER_API = "/v1/apps/personal/library/music/";
  const RECORD_API = "/v1/apps/personal/library/music/record_";
  const GDRIVE_API = "/v1/apps/google/drive/";
  const VIEW_KEY = "music-catalog:view-mode";

  const DRIVE_ROOTS = [
    { name: "Music2 (Drive)", path: "vfs://gdrive://Music2", icon: "\uD83D\uDCC1", hasChildren: true, data: { folder: true } },
    { name: "Classical (Drive)", path: "vfs://gdrive://Music/Classical", icon: "🎻", hasChildren: true, data: { folder: true } },
    { name: "Music (Drive)", path: "vfs://gdrive://Music", icon: "🎵", hasChildren: true, data: { folder: true } },
  ];

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const renderMd = (text) => window._AppUICoreMarkdown ? window._AppUICoreMarkdown.renderMarkdown(text) : esc(text);

  let features=null,selectionEpoch=0,catalogGeneration=0;const catalogResponses=new Map();
  async function postJson(url,args={}){
    const get=()=>rawPostJson(url,args);let result;
    if(features&&url===RECORD_API+'item_get')return features.cachedDetail(args.source_id,get);
    if(features&&url===CATALOG_API+'drive_lookup')return features.cachedDrive(args.source_id,get);
    result=await get();
    if(features&&['record_annotate','save_album','link_drive_folder','apply_album_preview','link_album_work','mark_played'].some(op=>url.endsWith('/'+op)))features.invalidate(result.source_id||args.source_id);
    return result;
  }
  async function rawPostJson(url, args = {}) {
    if(url===CATALOG_API+'list'){
      try {
        const key=JSON.stringify(args),previous=catalogResponses.get(key),query=new URLSearchParams();for(const [name,value] of Object.entries(args))if(value!==undefined&&value!==null)query.set(name,String(value));
        let etag=null;const response=await AppUIApi.requestResponse('/apps/personal/library/music/library/catalog?'+query,null,{method:'GET',headers:previous?{'If-None-Match':previous.etag}:{},decode:res=>{etag=res.headers.get('ETag');return res.status===304?null:res.json();}});
        if(response.status===304&&previous)return structuredClone(previous.data);
        if(response.data?.ok){
          if(etag){catalogResponses.set(key,{etag,data:response.data});while(catalogResponses.size>30)catalogResponses.delete(catalogResponses.keys().next().value);}
          return response.data;
        }
        if(response.status!==502&&!/agent host/i.test(response.data?.error||''))throw new Error(response.data?.error||'Catalog unavailable');
      } catch (err) {
        if (!/agent host|502/i.test(String(err && err.message || err))) throw err;
      }
    }

    const r = await AppUIApi.requestResponse(url, args, {
      method: "POST",
      timeout: 60000,
      decode: (x) => x.json(),
    });
    if (!r.data?.ok) throw new Error(r.data?.error || r.data?._error || "Request failed");
    return r.data;
  }

  function toDriveVfsUrl(d) {
    const direct = (d && d.vfs_folder) || (d && d.metadata && d.metadata.vfsFolder);
    if (typeof direct === "string" && direct.startsWith("vfs://")) return direct;
    const folder = String((d && d.folder) || "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!folder) return "";
    if (/^music\/classical\//i.test(folder)) return "vfs://gdrive://Music/Classical/" + folder.slice("music/classical/".length);
    if (/^music\//i.test(folder)) return "vfs://gdrive://Music/" + folder.slice("music/".length);
    return "vfs://gdrive://Music/Classical/" + folder;
  }

  const savedView = (() => {
    try { const v = localStorage.getItem(VIEW_KEY); return (v === "list" || v === "detail" || v === "grid") ? v : "grid"; } catch (_) { return "grid"; }
  })();

  const state = {
    mode: "catalog", // "catalog" | "folder"
    section: "Classical",
    folder: "",
    tag: "",
    query: "",
    view: savedView, // "grid" | "list" | "detail"
    page: 1,
    pageSize: 48,
    items: [],
    total: 0,
    counts: { Classical: "…", Music: "…" },
    allTags: [],
    filterArtist: "",
    selected: null,
    folderUrl: "",
    folderDisplayPath: "",
    folderDisplayName: "",
    folderEntries: [],
  };

  let app, mainEl, detailEl, catSbEl, tagBarEl, tagsTabEl, _suppressRoute = false;

  function readRoute() {
    const p = new URLSearchParams(window.location.search);
    let drive = (p.get("drive") || "").trim();
    const secRaw = (p.get("section") || "").trim();
    const section = secRaw === "Music" ? "Music" : "Classical";
    let folder = (p.get("folder") || "").trim();
    if (!drive && folder.startsWith("vfs://")) { drive = folder; folder = ""; }
    folder = folder.replace(/^\/+|\/+$/g, "");
    const tag = (p.get("tag") || "").trim();
    const query = (p.get("q") || "").trim();
    const vRaw = (p.get("view") || "").trim();
    const view = (vRaw === "list" || vRaw === "detail" || vRaw === "grid") ? vRaw : state.view;
    const page = Math.max(1, parseInt(p.get("page") || "1", 10) || 1);
    const item = (p.get("item") || "").trim();
    return { drive, section, folder, tag, query, view, page, item };
  }

  function syncUrl(push = true) {
    if (_suppressRoute) return;
    const p = new URLSearchParams();
    if (state.mode === "folder" && state.folderUrl) {
      p.set("drive", state.folderUrl);
    } else {
      if (state.section && state.section !== "Classical") p.set("section", state.section);
      if (state.folder) p.set("folder", state.folder);
      if (state.tag) p.set("tag", state.tag);
      if (state.query) p.set("q", state.query);
      if (state.view && state.view !== "grid") p.set("view", state.view);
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
      state.tag = route.tag || "";
      state.query = route.query;
      state.view = route.view || state.view;
      state.page = route.page;
      const inp = catSbEl && catSbEl.querySelector("#mc-search");
      if (inp) inp.value = state.query;
      renderTagBar();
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

  function filterByTag(tagName) {
    const t = String(tagName || "").trim();
    state.mode = "catalog";
    state.tag = state.tag === t ? "" : t;
    state.folder = "";
    state.page = 1;
    renderTagBar();
    loadCatalog();
  }

  function renderTagsTab(host) {
    if (host) tagsTabEl = host;
    if (!tagsTabEl) return;
    const prevQ = tagsTabEl.querySelector("#mc-tags-filter")?.value || "";
    const col = document.createElement("div");
    col.style.cssText = "flex:1;min-height:0;height:100%;padding:10px;display:flex;flex-direction:column;gap:8px;box-sizing:border-box;overflow:hidden";

    const top = document.createElement("div");
    top.style.cssText = "flex:0 0 auto;display:flex;gap:6px;align-items:center";
    top.innerHTML =
      '<input class="cv-input" id="mc-tags-filter" type="search" placeholder="Filter tags…" value="' + esc(prevQ) + '" style="flex:1;min-width:0;padding:6px 8px">' +
      (state.tag ? '<button type="button" class="cv-btn sm" id="mc-tags-clr" title="Clear active tag">✕</button>' : '');

    const listWrap = document.createElement("div");
    listWrap.style.cssText = "flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:5px";

    const drawList = (q) => {
      const ql = String(q || "").trim().toLowerCase();
      const rows = (state.allTags || []).filter((t) => !ql || t.name.toLowerCase().includes(ql));
      if (!rows.length) {
        listWrap.innerHTML = '<div class="cv-empty" style="padding:20px 8px">' +
          (state.allTags.length ? 'No matching tags.' : 'No tags yet. Add tags in Detail view or the right Details panel.') +
        '</div>';
        return;
      }
      listWrap.innerHTML = rows.map((t) => {
        const on = state.tag.toLowerCase() === t.name.toLowerCase() ? " on" : "";
        return '<button type="button" class="cv-nav-btn' + on + '" data-tab-tag="' + esc(t.name) + '"><span>#' + esc(t.name) + '</span><span class="cv-cnt">' + t.count + '</span></button>';
      }).join("");
      listWrap.querySelectorAll("[data-tab-tag]").forEach((b) => {
        b.onclick = () => filterByTag(b.getAttribute("data-tab-tag"));
      });
    };

    col.replaceChildren(top, listWrap);
    tagsTabEl.replaceChildren(col);
    drawList(prevQ);

    const inp = top.querySelector("#mc-tags-filter");
    if (inp) inp.oninput = () => drawList(inp.value);
    const clr = top.querySelector("#mc-tags-clr");
    if (clr) clr.onclick = () => { state.tag = ""; state.page = 1; renderTagBar(); loadCatalog(); };
  }

  function renderTagBar() {
    renderTagsTab();
    if (!tagBarEl) return;
    if (!state.allTags.length && !state.tag) {
      tagBarEl.style.display = "none";
      tagBarEl.innerHTML = "";
      return;
    }
    tagBarEl.style.display = "flex";
    tagBarEl.innerHTML =
      '<span style="font-size:10.5px;color:var(--text-muted);font-weight:600;margin-right:2px">🏷</span>' +
      state.allTags.slice(0, 20).map((t) => {
        const on = state.tag.toLowerCase() === t.name.toLowerCase() ? " accent" : "";
        return '<button type="button" class="cv-badge mc-artist-btn' + on + '" data-sb-tag="' + esc(t.name) + '">#' + esc(t.name) + ' (' + t.count + ')</button>';
      }).join("");
    tagBarEl.querySelectorAll("[data-sb-tag]").forEach((b) => {
      b.onclick = () => filterByTag(b.getAttribute("data-sb-tag"));
    });
  }

  function filterByArtist(artistName) {
    const q = String(artistName || "").trim();
    if (!q) return;
    state.mode = "catalog";
    state.folder = "";
    state.filterArtist=q;state.query="";state.workId="";
    state.page = 1;
    const inp = catSbEl && catSbEl.querySelector("#mc-search");
    if (inp) inp.value = q;
    loadCatalog();
  }

  function setViewMode(mode) {
    if (mode !== "grid" && mode !== "list" && mode !== "detail") return;
    state.view = mode;
    try { localStorage.setItem(VIEW_KEY, mode); } catch (_) {}
    syncUrl(false);
    if (state.mode === "catalog") renderMain();
  }

  function artTileHtml(item, sizeClass) {
    const cover = String(item.cover || "").trim();
    if (/^https?:\/\//i.test(cover)) {
      return '<div class="mc-art ' + sizeClass + '"><img data-cover-src="' + esc(cover) + '" alt="" loading="lazy"></div>';
    }
    let h = 0;
    const seed = String(item.title || item.source_id || "music");
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    const hue = h % 360;
    const hue2 = (hue + 38) % 360;
    const glyph = (item.section || state.section) === "Classical" ? "🎻" : "🎵";
    return '<div class="mc-art ' + sizeClass + '" style="background:linear-gradient(135deg,hsl(' + hue + ',45%,28%),hsl(' + hue2 + ',50%,18%))"><span>' + glyph + '</span></div>';
  }

  function ensureRightOpen(tabId) {
    try {
      const rEl = document.getElementById("app-right");
      if (rEl && rEl.classList.contains("ai-app-hidden")) AppUI.toggleRightSidebar();
      if (tabId && app?.sidebars?.activate) app.sidebars.activate("right", tabId);
    } catch (_) {}
  }

  function showPlaybackConnection(){
    window.MusicPlayerSidebar?.showConnection();
  }
  function playInSidebar(vfsUrl) {
    const album=state.items.find(row=>toDriveVfsUrl(row)===vfsUrl)||(state.selected&&toDriveVfsUrl(state.selected)===vfsUrl?state.selected:null);if(album)features?.queuePlayback(album);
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
      draggable: true,
      onDragStart: (n, e) => {
        if (!e?.dataTransfer || !n?.path) return;
        e.dataTransfer.setData("application/x-pylon-music", JSON.stringify({ kind: "drive", url: n.path, name: n.name }));
        e.dataTransfer.setData("text/plain", n.path);
      },
      contextMenu: (n) => {
        if (!n?.path) return [];
        return [
          { label: "▶ Play in Sidebar Player", action: () => playInSidebar(n.path) },
          { label: "📁 Open Folder Here", action: () => openDriveFolder(n.path) },
          { separator: true },
          { label: "↗ Open in New Tab", action: () => window.open(window.location.pathname + "?drive=" + encodeURIComponent(n.path), "_blank", "noopener") },
          { label: "🎵 Open in Full Music Player", action: () => window.open("/apps/personal/library/music/?folder=" + encodeURIComponent(n.path), "_blank", "noopener") },
          { separator: true },
          { label: "📋 Copy VFS Path", action: () => { try { navigator.clipboard.writeText(n.path); } catch (_) {} } },
        ];
      },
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
      data: { section: n.section, folder: depth === 0 ? "" : n.path, driveFolder: n.drive_folder },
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
    tagBarEl = document.createElement("div");
    tagBarEl.style.cssText = "display:none;flex:0 0 auto;flex-wrap:wrap;gap:4px;align-items:center;max-height:76px;overflow-y:auto;padding-bottom:4px;border-bottom:1px solid var(--border)";
    col.replaceChildren(searchRow, tagBarEl, treeWrap);
    host.replaceChildren(col);

    const inp = searchRow.querySelector("#mc-search");
    const go = () => { state.mode = "catalog"; state.query = inp.value.trim(); state.page = 1; loadCatalog(); };
    let searchTimer;inp.oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(go,250);};
    inp.onkeydown = (e) => { if (e.key === "Enter"){clearTimeout(searchTimer);go();} };
    const notesLabel=document.createElement('label'),notesCheck=document.createElement('input');notesCheck.type='checkbox';notesCheck.checked=state.searchMode==='notes';notesCheck.setAttribute('aria-label','Search album notes');notesCheck.onchange=()=>{state.searchMode=notesCheck.checked?'notes':'';go();};notesLabel.append(notesCheck,document.createTextNode('Notes'));searchRow.append(notesLabel);
    searchRow.querySelector("#mc-go").onclick = go;

    postJson(CATALOG_API + "tree", {})
      .then((res) => {
        if (res.counts) state.counts = res.counts;
        if (Array.isArray(res.tags)) { state.allTags = res.tags; renderTagBar(); }
        treeWrap.innerHTML = "";
        const catPathToDrive = (node) => {
          const linkedFolder = node.data?.driveFolder;
          if (linkedFolder !== undefined) return linkedFolder || "";
          const p = node.path;
          if (!p || p.includes("(Uncategorized)") || p.includes("(Other)")) return "";
          if (p === "Classical") return "vfs://gdrive://Music/Classical";
          if (p.startsWith("Classical/")) return "vfs://gdrive://Music/Classical/" + p.slice("Classical/".length);
          if (p === "Music") return "vfs://gdrive://Music";
          if (p.startsWith("Music/")) return "vfs://gdrive://Music/" + p.slice("Music/".length);
          return "";
        };
        const tree = AppUITree.create({
          container: treeWrap,
          searchable: true,
          searchPlaceholder: "Filter tree folders…",
          storageKey: "music-catalog:catalog-tree",
          urlParam: "folder",
          autoSelectRoute: false,
          draggable: true,
          onDragStart: (n, e) => {
            if (!e?.dataTransfer || !n?.path) return;
            const vfsUrl = catPathToDrive(n);
            e.dataTransfer.setData("application/x-pylon-music", JSON.stringify({ kind: "catalog", path: n.path, url: vfsUrl, name: n.name }));
            e.dataTransfer.setData("text/plain", vfsUrl || n.path);
          },
          contextMenu: (n) => {
            if (!n?.path) return [];
            const vfsUrl = catPathToDrive(n);
            const items = [
              {
                label: "🎼 Show Albums Here",
                action: () => {
                  state.mode = "catalog";
                  state.section = n.data?.section || "Classical";
                  state.folder = n.data?.folder || "";
                  state.page = 1;
                  loadCatalog();
                },
              },
            ];
            if (vfsUrl) {
              items.push(
                { label: "▶ Play Folder in Sidebar", action: () => playInSidebar(vfsUrl) },
                { label: "📁 Open Matching Drive Folder", action: () => openDriveFolder(vfsUrl) }
              );
            }
            items.push(
              { separator: true },
              {
                label: "↗ Open in New Tab",
                action: () => {
                  const p = new URLSearchParams();
                  if (n.data?.section && n.data.section !== "Classical") p.set("section", n.data.section);
                  if (n.data?.folder) p.set("folder", n.data.folder);
                  window.open(window.location.pathname + (p.toString() ? "?" + p.toString() : ""), "_blank", "noopener");
                },
              },
              { label: "📋 Copy Path", action: () => { try { navigator.clipboard.writeText(vfsUrl || n.path); } catch (_) {} } }
            );
            return items;
          },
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
    state.folderDisplayPath = vfsUrl;
    state.folderDisplayName = "";
    if (opts.push !== false) syncUrl(true);
    renderMain("Loading Drive folder…");
    try {
      const r = await postJson(PLAYER_API + "browse", { url: vfsUrl, fresh: true });
      state.folderEntries = r.entries || [];
      state.folderDisplayPath = r.display_path || vfsUrl;
      state.folderDisplayName = r.display_name || "";
      if (r.display_path && r.display_path !== vfsUrl) {
        state.folderUrl = r.display_path;
        syncUrl(false);
      }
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
            ? '<a class="cv-btn primary" href="/apps/google/drive/" target="_blank" rel="noopener" style="text-decoration:none">🔑 Google Drive 다시 로그인 (/apps/google/drive/)</a>'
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
    const shownPath = state.folderDisplayPath || state.folderUrl;
    const folderName = state.folderDisplayName || shownPath.split("/").filter(Boolean).at(-1) || shownPath;

    mainEl.innerHTML =
      '<div class="cv-main">' +
        '<div class="cv-topbar">' +
          '<div style="min-width:0">' +
            '<h1>📁 ' + esc(folderName) + '</h1>' +
            '<div class="cv-sub cv-mono" title="' + esc(shownPath) + '">' + esc(shownPath) + '</div>' +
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

    const actions=mainEl.querySelector('.cv-pager');
    const connection=document.createElement('button');connection.type='button';connection.className='cv-btn';connection.textContent='Playback connection';connection.onclick=showPlaybackConnection;actions.prepend(connection);
    for(const [label,append] of [['Play folder & subfolders',false],['Add folder & subfolders',true]]){
      const button=document.createElement('button');button.type='button';button.className='cv-btn';button.textContent=label;
      button.onclick=()=>window.MusicPlayerSidebar.scanFolder(state.folderUrl,{append});actions.append(button);
    }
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
    else if (state.view === "list") {
      bodyHtml = '<div class="cv-list">' + state.items.map((item, idx) => {
        const active = state.selected && state.selected.source_id === item.source_id ? " active" : "";
        const vfs = toDriveVfsUrl(item);
        const artist0 = (item.artists && item.artists[0]) || "";
        return (
          '<div class="mc-list-row' + active + '" data-idx="' + idx + '">' +
            '<span class="cv-badge accent">' + esc(item.section || state.section) + '</span>' +
            '<span class="mc-list-title" title="' + esc(item.title) + '">' + esc(item.title) +
              ((item.tags && item.tags.length)
                ? ' ' + item.tags.slice(0, 3).map((t) => '<button type="button" class="cv-badge accent mc-artist-btn" style="margin-left:4px" data-tag="' + esc(t) + '">#' + esc(t) + '</button>').join("")
                : '') +
            '</span>' +
            (artist0 ? '<button type="button" class="cv-badge mc-artist-btn" data-artist="' + esc(artist0) + '" title="Filter by artist">👤 ' + esc(artist0) + '</button>' : '<span></span>') +
            '<span class="mc-list-yr">' + esc(item.year || (item.updated_at || "").slice(0, 4)) + '</span>' +
            (vfs ? '<button type="button" class="cv-btn sm primary" data-play="' + esc(vfs) + '" title="Play in sidebar">▶</button>' : '<span class="mc-unlinked" title="No Drive folder linked">—</span>') +
          '</div>'
        );
      }).join("") + '</div>';
    } else if (state.view === "detail") {
      bodyHtml = '<div class="mc-detail-list">' + state.items.map((item, idx) => {
        const active = state.selected && state.selected.source_id === item.source_id ? " active" : "";
        const vfs = toDriveVfsUrl(item);
        const artists = item.artists || [];
        return (
          '<article class="mc-detail-card' + active + '" data-idx="' + idx + '">' +
            artTileHtml(item, "md") +
            '<div class="mc-detail-body">' +
              '<div class="mc-detail-head">' +
                '<div class="cv-card-title" style="-webkit-line-clamp:1" title="' + esc(item.title) + '">' + esc(item.title) + '</div>' +
                '<div class="mc-detail-actions">' +
                  (vfs ? '<button type="button" class="cv-btn sm primary" data-play="' + esc(vfs) + '">▶ Play</button>' : '') +
                  (vfs ? '<button type="button" class="cv-btn sm" data-open="' + esc(vfs) + '">📁 Drive</button>' : '') +
                '</div>' +
              '</div>' +
              '<div class="cv-chips">' +
                '<span class="cv-badge accent">' + esc(item.section || state.section) + '</span>' +
                (item.year ? '<span class="cv-badge">' + esc(item.year) + '</span>' : '') +
                artists.slice(0, 4).map((a) => '<button type="button" class="cv-badge mc-artist-btn" data-artist="' + esc(a) + '">👤 ' + esc(a) + '</button>').join("") +
              '</div>' +
              '<div class="cv-chips" style="align-items:center">' +
                '<span style="font-size:11px;color:var(--text-muted)">🏷</span>' +
                ((item.tags && item.tags.length)
                  ? item.tags.map((t) => '<button type="button" class="cv-badge accent mc-artist-btn" data-tag="' + esc(t) + '">#' + esc(t) + '</button>').join("")
                  : '<span style="font-size:11px;color:var(--text-muted)">No tags</span>') +
                '<button type="button" class="cv-btn sm" data-quick-tag="' + idx + '" style="padding:1px 6px;font-size:10.5px">+ Tag</button>' +
              '</div>' +
              (item.summary ? '<div class="mc-summary">' + esc(item.summary) + '</div>' : '') +
              '<div class="cv-mono" style="font-size:11px;color:var(--text-muted)">' + esc(item.folder || item.source_id) + '</div>' +
            '</div>' +
          '</article>'
        );
      }).join("") + '</div>';
    } else {
      bodyHtml = '<div class="cv-grid">' + state.items.map((item, idx) => {
        const active = state.selected && state.selected.source_id === item.source_id ? " active" : "";
        const vfs = toDriveVfsUrl(item);
        const artist0 = (item.artists && item.artists[0]) || "";
        return (
          '<article class="cv-card' + active + '" data-idx="' + idx + '">' +
            '<div class="mc-thumb-top">' +
              artTileHtml(item, "thumb") +
              (vfs ? '<button type="button" class="cv-btn sm primary mc-thumb-play" data-play="' + esc(vfs) + '" title="Play in sidebar">▶</button>' : '') +
            '</div>' +
            '<div class="cv-card-title" title="' + esc(item.title) + '">' + esc(item.title) + '</div>' +
            '<div class="cv-chips">' +
              '<span class="cv-badge accent">' + esc(item.section || state.section) + '</span>' +
              (item.year ? '<span class="cv-badge">' + esc(item.year) + '</span>' : '') +
              (artist0 ? '<button type="button" class="cv-badge mc-artist-btn" data-artist="' + esc(artist0) + '">👤 ' + esc(artist0) + '</button>' : '') +
              (item.tags || []).slice(0, 3).map((t) => '<button type="button" class="cv-badge mc-artist-btn" data-tag="' + esc(t) + '">#' + esc(t) + '</button>').join("") +
            '</div>' +
            '<div class="cv-card-meta">' +
              '<span class="cv-mono">' + esc(item.folder ? item.folder.split("/").slice(-2).join(" / ") : item.source_id) + '</span>' +
            '</div>' +
          '</article>'
        );
      }).join("") + '</div>';
    }

    mainEl.innerHTML =
      '<div class="cv-main">' +
        '<div class="cv-topbar">' +
          '<div style="min-width:0">' +
            '<h1>' + label + ' <span style="font-weight:400;color:var(--text-muted);font-size:14px">(' + state.total + ')</span></h1>' +
            '<div class="cv-sub">' +
              (state.tag ? 'Tag: <strong>#' + esc(state.tag) + '</strong> <button type="button" class="cv-btn sm" id="mc-clear-tag">✕</button> ' : '') +
              (state.query ? 'Filter: <strong>' + esc(state.query) + '</strong> · <button type="button" class="cv-btn sm" id="mc-clear-q">✕ Clear</button>' : (!state.tag ? 'Click an album to inspect &amp; play in the right sidebar, or browse Google Drive on the left.' : '')) +
            '</div>' +
          '</div>' +
          '<div class="cv-pager">' +
            '<button type="button" class="cv-btn sm" id="mc-playback-connection">Playback connection</button>' +
            '<div class="mc-view-seg" role="group" aria-label="View mode">' +
              '<button type="button" class="cv-btn sm' + (state.view === "grid" ? " primary" : "") + '" data-view="grid" title="Thumbnail view">⊞ Thumb</button>' +
              '<button type="button" class="cv-btn sm' + (state.view === "list" ? " primary" : "") + '" data-view="list" title="Compact list view">☰ List</button>' +
              '<button type="button" class="cv-btn sm' + (state.view === "detail" ? " primary" : "") + '" data-view="detail" title="Detailed view">▤ Detail</button>' +
            '</div>' +
            (state.folder ? '<button type="button" class="cv-btn sm" id="mc-clear-fld">✕ All ' + esc(state.section) + '</button>' : '') +
            '<button type="button" class="cv-btn sm" id="mc-prev"' + (state.page <= 1 ? " disabled" : "") + '>← Prev</button>' +
            '<span style="font-size:12px;color:var(--text-muted)">Page ' + state.page + ' / ' + totalPages + '</span>' +
            '<button type="button" class="cv-btn sm" id="mc-next"' + (state.page >= totalPages ? " disabled" : "") + '>Next →</button>' +
          '</div>' +
        '</div>' +
        bodyHtml +
      '</div>';

    const clrTag = mainEl.querySelector("#mc-clear-tag");
    if (clrTag) clrTag.onclick = () => { state.tag = ""; state.page = 1; renderTagBar(); loadCatalog(); };
    const clrQ = mainEl.querySelector("#mc-clear-q");
    if (clrQ) clrQ.onclick = () => {
      state.query = "";
      state.page = 1;
      const inp = catSbEl && catSbEl.querySelector("#mc-search");
      if (inp) inp.value = "";
      loadCatalog();
    };
    const clr = mainEl.querySelector("#mc-clear-fld");
    if (clr) clr.onclick = () => { state.folder = ""; state.page = 1; loadCatalog(); };
    const connection=mainEl.querySelector('#mc-playback-connection');if(connection)connection.onclick=showPlaybackConnection;
    mainEl.querySelectorAll("[data-view]").forEach((b) => {
      b.onclick = () => setViewMode(b.getAttribute("data-view"));
    });
    mainEl.querySelector("#mc-prev").onclick = () => { if (state.page > 1) { state.page--; loadCatalog(); } };
    mainEl.querySelector("#mc-next").onclick = () => { if (state.page < totalPages) { state.page++; loadCatalog(); } };
    mainEl.querySelectorAll("[data-artist]").forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); filterByArtist(b.getAttribute("data-artist")); };
    });
    mainEl.querySelectorAll("[data-tag]").forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); filterByTag(b.getAttribute("data-tag")); };
    });
    mainEl.querySelectorAll("[data-quick-tag]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const item = state.items[Number(b.getAttribute("data-quick-tag"))];
        if (!item) return;
        const inp = document.createElement("input");
        inp.type = "text";
        inp.className = "cv-input";
        inp.placeholder = "tag1, tag2 (Enter)";
        inp.style.cssText = "width:150px;padding:2px 6px;font-size:11px";
        b.replaceWith(inp);
        inp.focus();
        inp.onclick = (ev) => ev.stopPropagation();
        const finish = async (save) => {
          const raw = save ? inp.value.trim() : "";
          if (!raw) { renderMain(); return; }
          const added = raw.split(",").map((s) => s.trim().replace(/^#+/, "")).filter(Boolean);
          if (!added.length) { renderMain(); return; }
          inp.disabled = true;
          try {
            const cur = await postJson(RECORD_API + "item_get", { section: item.section || state.section, source_id: item.source_id });
            const ann = cur.annotations || {};
            const merged = Array.from(new Set([...(ann.tags || []), ...added]));
            await postJson(RECORD_API + "annotate", {
              source_id: item.source_id,
              tags: merged,
              note: ann.note || "",
              expected_revision: Number.isInteger(ann.revision) ? ann.revision : 0,
              confirm: true,
            });
            item.tags = merged;
            void postJson(CATALOG_API + "tree", { fresh: true }).then((tr) => {
              if (Array.isArray(tr.tags)) { state.allTags = tr.tags; renderTagBar(); }
            }).catch(() => {});
          } catch (_) {}
          renderMain();
        };
        inp.onkeydown = (ev) => {
          ev.stopPropagation();
          if (ev.key === "Enter") { ev.preventDefault(); void finish(true); }
          else if (ev.key === "Escape") { ev.preventDefault(); void finish(false); }
        };
        inp.onblur = () => void finish(true);
      };
    });
    mainEl.querySelectorAll("[data-play]").forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); playInSidebar(b.getAttribute("data-play")); };
    });
    mainEl.querySelectorAll("[data-open]").forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); openDriveFolder(b.getAttribute("data-open")); };
    });
    mainEl.querySelectorAll("[data-idx]").forEach((el) => {
      el.onclick = () => selectAlbum(state.items[Number(el.getAttribute("data-idx"))]);
    });
    features?.decorateCatalog();
  }

  async function selectAlbum(item, opts = {}) {
    const epoch=++selectionEpoch;
    state.selected = item;
    if (opts.push !== false) syncUrl(true);
    if (state.mode === "catalog") renderMain();
    ensureRightOpen("details");
    if (!detailEl) return;
    detailEl.innerHTML = '<div class="cv-detail"><div class="cv-empty">Loading album details…</div></div>';
    try {
      const res = await postJson(RECORD_API + "item_get", { section: item.section || state.section, source_id: item.source_id });
      if(epoch!==selectionEpoch)return;
      const d = res.data || {};
      const ann = res.annotations || {};
      let curTags = Array.isArray(ann.tags) ? [...ann.tags] : [];
      let curNote = String(ann.note || "");
      let curRev = Number.isInteger(ann.revision) ? ann.revision : 0;
      const vfsUrl = toDriveVfsUrl(d);if(vfsUrl)item.vfs_folder=vfsUrl;
      const driveFolderLabel = vfsUrl.replace(/^vfs:\/\/gdrive:\/\//, "") || d.metadata?.driveFolderName;
      const artists = Array.isArray(d.artist) ? d.artist : (d.artist ? [d.artist] : []);
      Object.assign(item,{title:d.title||item.title,artists,folder:d.folder||item.folder||'',work_ids:d.work_ids||[]});
      const body = String(d.bodyMarkdown || d.body || d.summary || "").trim();
      const titleText = d.title || item.title;

      const fetchedAlbum = state._fetchedAlbum && state._fetchedAlbum.source_id === item.source_id ? state._fetchedAlbum.data : null;
      const coverSrc = (d.cover && /^https?:\/\//i.test(String(d.cover).trim()))
        ? String(d.cover).trim()
        : (fetchedAlbum && fetchedAlbum.cover ? fetchedAlbum.cover : "");

      detailEl.innerHTML =
        '<div class="cv-detail">' +
          (coverSrc
            ? '<a href="' + esc(coverSrc) + '" target="_blank" rel="noopener" title="Open full cover image"><img class="mc-detail-cover" src="' + esc(coverSrc) + '" alt=""></a>'
            : '') +
          '<h2>' + esc(titleText) + '</h2>' +
          '<div class="cv-chips">' +
            '<span class="cv-badge accent">' + esc(item.section || state.section) + '</span>' +
            (d.year ? '<span class="cv-badge">' + esc(d.year) + '</span>' : '') +
            (d.recording ? '<span class="cv-badge">' + esc(d.recording) + '</span>' : '') +
            artists.map((a) => '<button type="button" class="cv-badge mc-artist-btn" data-artist="' + esc(a) + '" title="Filter catalog by ' + esc(a) + '">👤 ' + esc(a) + '</button>').join("") +
          '</div>' +
          (fetchedAlbum
            ? '<div class="mc-fetched-info">' +
                (fetchedAlbum.label || fetchedAlbum.year ? '<div class="cv-sec-lbl" style="margin-bottom:2px">' + esc(fetchedAlbum._provider || 'Discogs') + '</div><div style="font-size:12px;color:var(--text-muted)">' + (fetchedAlbum.label ? esc(fetchedAlbum.label) : '') + (fetchedAlbum.cat_no ? ' · ' + esc(fetchedAlbum.cat_no) : '') + (fetchedAlbum.year ? ' · ' + esc(fetchedAlbum.year) : '') + '</div>' : '') +
                (fetchedAlbum.genres && fetchedAlbum.genres.length ? '<div class="cv-chips" style="margin-top:4px">' + fetchedAlbum.genres.map((g) => '<span class="cv-badge">' + esc(g) + '</span>').join("") + '</div>' : '') +
                (fetchedAlbum.tracklist && fetchedAlbum.tracklist.length ? '<div class="cv-sec-lbl" style="margin-top:8px">Tracklist</div><div class="cv-box cv-mono" style="font-size:11px;max-height:120px;overflow-y:auto">' + fetchedAlbum.tracklist.map((t) => esc(t)).join('<br>') + '</div>' : '') +
                '<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-top:6px"><span style="font-size:11px;color:var(--text-muted)">Re-fetch:</span><button type="button" class="cv-btn sm mc-fetch-btn" data-provider="discogs">Discogs</button><button type="button" class="cv-btn sm mc-fetch-btn" data-provider="musicbrainz">MusicBrainz</button></div>' +
              '</div>'
            : '<div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin:2px 0"><span style="font-size:11px;color:var(--text-muted)">🔍 Fetch:</span><button type="button" class="cv-btn sm mc-fetch-btn" data-provider="discogs">Discogs</button><button type="button" class="cv-btn sm mc-fetch-btn" data-provider="musicbrainz">MusicBrainz</button></div>') +
          (vfsUrl
            ? '<div style="display:flex;flex-direction:column;gap:6px">' +
                '<button type="button" class="cv-btn primary" id="mc-play-here">▶ Play in Sidebar Player</button>' +
                '<button type="button" class="cv-btn" id="mc-open-folder">📁 Open Drive Folder Here</button>' +
                '<div style="display:flex;gap:6px">' +
                  '<button type="button" class="cv-btn sm" id="mc-extract-tracks" style="flex:1" title="Scan Drive disc/track files & CUE and save tracklist to Notes">📝 Drive 트랙 추출</button>' +
                  '<button type="button" class="cv-btn sm" id="mc-enrich-web" style="flex:1" title="Search Apple Music & MusicBrainz for cover/tracklist">🌐 메타 보강</button>' +
                '</div>' +
                '<div id="mc-enrich-out" style="display:none;flex-direction:column;gap:6px"></div>' +
              '</div>'
            : '<div class="cv-box" id="mc-drive-box" style="display:flex;flex-direction:column;gap:8px">' +
                '<div id="mc-drive-status" style="font-size:12px;color:var(--text-muted)">🔍 Google Drive에서 폴더 자동 검색 중…</div>' +
                '<div id="mc-drive-hits" style="display:flex;flex-direction:column;gap:6px"></div>' +
                '<div style="display:flex;gap:6px">' +
                  '<button type="button" class="cv-btn sm" id="mc-find-drive">↻ 다시 검색</button>' +
                  '<button type="button" class="cv-btn sm" id="mc-enrich-web">🌐 메타 보강</button>' +
                '</div>' +
                '<div id="mc-enrich-out" style="display:none;flex-direction:column;gap:6px"></div>' +
              '</div>') +
          '<div>' +
            '<div class="cv-sec-lbl">🏷 Tags</div>' +
            '<div id="mc-tags-list" class="cv-chips" style="margin-bottom:6px"></div>' +
            '<div style="display:flex;gap:6px">' +
              '<input class="cv-input" id="mc-tag-inp" type="text" placeholder="Add tag (e.g. favorite, chopin)…" style="flex:1;min-width:0;padding:6px 8px">' +
              '<button type="button" class="cv-btn sm primary" id="mc-tag-add">+ Add</button>' +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div class="cv-sec-lbl">📝 Personal Note</div>' +
            '<textarea class="cv-input" id="mc-note-inp" rows="2" placeholder="Write a personal note…" style="resize:vertical">' + esc(curNote) + '</textarea>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:5px">' +
              '<span id="mc-ann-msg" style="font-size:11px;color:var(--text-muted)"></span>' +
              '<button type="button" class="cv-btn sm" id="mc-note-save">Save Note</button>' +
            '</div>' +
          '</div>' +
          (driveFolderLabel
            ? '<div><div class="cv-sec-lbl">Drive Folder</div><div class="cv-box cv-mono" style="font-size:11px">' + esc(driveFolderLabel) + '</div></div>'
            : '') +
          (body ? '<div><div class="cv-sec-lbl">Notes &amp; Metadata</div><div class="cv-box" style="white-space:normal">' + renderMd(body) + '</div></div>' : '') +
          (vfsUrl
            ? '<div id="mc-files-section"><div class="cv-sec-lbl" style="display:flex;align-items:center;justify-content:space-between">📂 Files<button type="button" class="cv-btn sm" id="mc-files-load" style="padding:1px 7px;font-size:10px">Load</button></div><div id="mc-files-list" style="font-size:11.5px;color:var(--text-muted)"></div></div>'
            : '') +
          (vfsUrl ? (function() {
            const genre = esc(item.section || "Classical");
            const artist = esc((item.artists || [])[0] || "");
            const album = esc(titleText || item.title || "");
            return '<div id="mc-move-section">' +
              '<div class="cv-sec-lbl" style="display:flex;align-items:center;justify-content:space-between">' +
                '📦 Move Folder' +
                '<button type="button" class="cv-btn sm" id="mc-move-toggle" style="padding:1px 7px;font-size:10px">▾</button>' +
              '</div>' +
              '<div id="mc-move-body" style="display:none">' +
                '<div style="display:grid;grid-template-columns:80px 1fr;gap:4px 8px;align-items:center;font-size:11.5px;margin-bottom:6px">' +
                  '<label style="color:var(--text-muted)">Genre</label>' +
                  '<input class="cv-input" id="mc-mv-genre" value="' + genre + '" style="font-size:11.5px;padding:2px 6px">' +
                  '<label style="color:var(--text-muted)">Artist Type</label>' +
                  '<input class="cv-input" id="mc-mv-atype" value="" placeholder="e.g. Pianists" style="font-size:11.5px;padding:2px 6px">' +
                  '<label style="color:var(--text-muted)">Artist</label>' +
                  '<input class="cv-input" id="mc-mv-artist" value="' + artist + '" style="font-size:11.5px;padding:2px 6px">' +
                  '<label style="color:var(--text-muted)">Album</label>' +
                  '<input class="cv-input" id="mc-mv-album" value="' + album + '" style="font-size:11.5px;padding:2px 6px">' +
                '</div>' +
                '<div id="mc-mv-preview" style="font-size:11px;color:var(--text-muted);font-family:var(--font-mono,monospace);padding:4px 6px;background:var(--bg-secondary);border-radius:4px;margin-bottom:6px;word-break:break-all"></div>' +
                '<div style="display:flex;align-items:center;gap:6px">' +
                  '<button type="button" class="cv-btn primary" id="mc-mv-move">Move</button>' +
                  '<span id="mc-mv-msg" style="font-size:11px;color:var(--text-muted)"></span>' +
                '</div>' +
              '</div>' +
            '</div>';
          })() : '') +
        '</div>';

      detailEl.querySelectorAll("[data-artist]").forEach((b) => {
        b.onclick = () => filterByArtist(b.getAttribute("data-artist"));
      });

      const tagsListEl = detailEl.querySelector("#mc-tags-list");
      const tagInp = detailEl.querySelector("#mc-tag-inp");
      const tagAddBtn = detailEl.querySelector("#mc-tag-add");
      const noteInp = detailEl.querySelector("#mc-note-inp");
      const noteSaveBtn = detailEl.querySelector("#mc-note-save");
      const annMsg = detailEl.querySelector("#mc-ann-msg");

      const persistAnnotations = async (nextTags, nextNote) => {
        if (annMsg) annMsg.textContent = "Saving…";
        try {
          const r = await postJson(RECORD_API + "annotate", {
            source_id: item.source_id,
            tags: nextTags,
            note: nextNote,
            expected_revision: curRev,
            confirm: true,
          });
          curTags = Array.isArray(r.annotations?.tags) ? r.annotations.tags : nextTags;
          curNote = String(r.annotations?.note ?? nextNote);
          if (Number.isInteger(r.annotations?.revision)) curRev = r.annotations.revision;
          item.tags = [...curTags];
          const inList = state.items.find((x) => x.source_id === item.source_id);
          if (inList) inList.tags = [...curTags];
          renderDetailTags();
          if (annMsg) annMsg.textContent = "Saved ✓";
          void postJson(CATALOG_API + "tree", { fresh: true }).then((tr) => {
            if (Array.isArray(tr.tags)) { state.allTags = tr.tags; renderTagBar(); }
          }).catch(() => {});
          if (state.mode === "catalog") renderMain();
        } catch (err) {
          if (annMsg) annMsg.textContent = "Error: " + (err.message || String(err));
        }
      };

      const renderDetailTags = () => {
        if (!tagsListEl) return;
        if (!curTags.length) {
          tagsListEl.innerHTML = '<span style="font-size:11.5px;color:var(--text-muted)">No tags yet</span>';
          return;
        }
        tagsListEl.innerHTML = curTags.map((t) =>
          '<span class="cv-badge accent" style="gap:4px">' +
            '<button type="button" style="border:0;background:none;color:inherit;cursor:pointer;padding:0;font:inherit" data-det-tag="' + esc(t) + '">#' + esc(t) + '</button>' +
            '<button type="button" style="border:0;background:none;color:inherit;cursor:pointer;padding:0 2px;font-size:12px;opacity:.75" data-del-tag="' + esc(t) + '" title="Remove tag">×</button>' +
          '</span>'
        ).join("");
        tagsListEl.querySelectorAll("[data-det-tag]").forEach((b) => {
          b.onclick = () => filterByTag(b.getAttribute("data-det-tag"));
        });
        tagsListEl.querySelectorAll("[data-del-tag]").forEach((b) => {
          b.onclick = () => {
            const rem = b.getAttribute("data-del-tag");
            void persistAnnotations(curTags.filter((x) => x !== rem), curNote);
          };
        });
      };
      renderDetailTags();

      const addTag = () => {
        const raw = (tagInp?.value || "").trim().replace(/^#+/, "");
        if (!raw) return;
        const parts = raw.split(",").map((s) => s.trim().replace(/^#+/, "")).filter(Boolean);
        const merged = Array.from(new Set([...curTags, ...parts]));
        tagInp.value = "";
        void persistAnnotations(merged, curNote);
      };
      if (tagAddBtn) tagAddBtn.onclick = addTag;
      if (tagInp) tagInp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } };
      if (noteSaveBtn) noteSaveBtn.onclick = () => void persistAnnotations(curTags, noteInp?.value || "");
      const ph = detailEl.querySelector("#mc-play-here");
      if (ph) ph.onclick = () => playInSidebar(vfsUrl);
      const of = detailEl.querySelector("#mc-open-folder");
      if (of) of.onclick = () => openDriveFolder(vfsUrl);

      const filesLoadBtn = detailEl.querySelector("#mc-files-load");
      const filesListEl = detailEl.querySelector("#mc-files-list");
      if (filesLoadBtn && filesListEl && vfsUrl) {
        const loadFiles = async () => {
          filesLoadBtn.disabled = true;
          filesListEl.textContent = "Loading…";
          try {
            const lr = await postJson("/v1/apps/file/vfs/list", { url: vfsUrl, limit: 200 });
            const entries = lr.entries || lr.files || lr.items || [];
            if (!entries.length) {
              filesListEl.textContent = "No files found.";
            } else {
              filesListEl.innerHTML = entries.map((e) => {
                const nm = e.name || e.filename || "";
                const isDir = e.kind === "dir" || e.is_dir || e.type === "directory" || (e.mimeType || "").includes("folder");
                const sz = (!isDir && e.size != null) ? (' <span style="color:var(--text-muted)">' + (e.size < 1024 ? e.size + ' B' : e.size < 1048576 ? Math.round(e.size/1024) + ' KB' : (e.size/1048576).toFixed(1) + ' MB') + '</span>') : '';
                const icon = isDir ? '📁' : (/(\.flac|\.mp3|\.m4a|\.wav|\.ogg|\.opus|\.aif)$/i.test(nm) ? '🎵' : '📄');
                return '<div style="display:flex;gap:5px;align-items:baseline;padding:2px 0;border-bottom:1px solid var(--border)">' +
                  '<span>' + icon + '</span>' +
                  '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(nm) + '">' + esc(nm) + '</span>' +
                  sz + '</div>';
              }).join("");
              filesLoadBtn.textContent = "↻";
              filesLoadBtn.disabled = false;
            }
          } catch (err) {
            filesListEl.textContent = "Error: " + (err.message || String(err));
            filesLoadBtn.disabled = false;
          }
        };
        filesLoadBtn.onclick = loadFiles;
      }

      const moveToggle = detailEl.querySelector("#mc-move-toggle");
      const moveBody = detailEl.querySelector("#mc-move-body");
      if (moveToggle && moveBody && vfsUrl) {
        const mvGenre = detailEl.querySelector("#mc-mv-genre");
        const mvAtype = detailEl.querySelector("#mc-mv-atype");
        const mvArtist = detailEl.querySelector("#mc-mv-artist");
        const mvAlbum = detailEl.querySelector("#mc-mv-album");
        const mvPreview = detailEl.querySelector("#mc-mv-preview");
        const mvMoveBtn = detailEl.querySelector("#mc-mv-move");
        const mvMsg = detailEl.querySelector("#mc-mv-msg");

        const buildPath = () => {
          const parts = [mvGenre.value.trim(), mvAtype.value.trim(), mvArtist.value.trim(), mvAlbum.value.trim()].filter(Boolean);
          return parts.join("/");
        };
        const updatePreview = () => { if (mvPreview) mvPreview.textContent = buildPath() || "(incomplete)"; };
        const lookupArtistType = (name) => {
          const data = _artistsData;
          if (!data) return "";
          const nl = name.trim().toLowerCase();
          const match = (data.artists || []).find(a => a.name.toLowerCase() === nl);
          return match ? (match.type || "") : "";
        };
        if (mvArtist) mvArtist.addEventListener("input", () => {
          const t = lookupArtistType(mvArtist.value);
          if (t && mvAtype && !mvAtype.value.trim()) mvAtype.value = t;
          updatePreview();
        });
        if (mvArtist) mvArtist.addEventListener("change", () => {
          const t = lookupArtistType(mvArtist.value);
          if (t && mvAtype) mvAtype.value = t;
          updatePreview();
        });
        [mvGenre, mvAtype, mvAlbum].forEach(inp => { if (inp) inp.addEventListener("input", updatePreview); });
        // Auto-fill type on open if artist already matches
        loadArtists().then(() => {
          if (mvArtist && mvAtype && !mvAtype.value.trim()) {
            const t = lookupArtistType(mvArtist.value);
            if (t) { mvAtype.value = t; updatePreview(); }
          }
        });
        updatePreview();

        moveToggle.onclick = () => {
          const open = moveBody.style.display !== "none";
          moveBody.style.display = open ? "none" : "block";
          moveToggle.textContent = open ? "▾" : "▴";
        };

        if (mvMoveBtn) mvMoveBtn.onclick = async () => {
          const targetPath = buildPath();
          if (!targetPath) { mvMsg.textContent = "Fill in all fields"; return; }
          if (!confirm("Drive 폴더를 이동합니다:\n→ " + targetPath + "\n\n계속하시겠습니까?")) return;
          mvMoveBtn.disabled = true;
          mvMsg.textContent = "Moving…";
          try {
            const preview=await postJson(CATALOG_API+'move_folder_preview',{source_id:item.source_id,target_path:targetPath});
            const pre=document.createElement('pre');pre.textContent=JSON.stringify(preview.plan,null,2);
            if(!await AppUIDialog.confirmAsync(pre,{title:'Confirm folder creation and rename'})){mvMoveBtn.disabled=false;mvMsg.textContent='Move cancelled';return;}
            const r=await postJson(CATALOG_API+'move_folder_apply',{source_id:item.source_id,target_path:targetPath,plan_hash:preview.plan_hash,confirm:true});
            if (r.ok) {
              mvMsg.style.color = "var(--accent)";
              mvMsg.textContent = "✓ Moved to " + targetPath;
              item.vfs_folder = r.vfs_folder;
              const inList = state.items.find(x => x.source_id === item.source_id);
              if (inList) inList.vfs_folder = r.vfs_folder;
            } else {
              mvMsg.style.color = "var(--error,red)";
              mvMsg.textContent = "Error: " + (r.error || "failed");
              mvMoveBtn.disabled = false;
            }
          } catch (err) {
            mvMsg.style.color = "var(--error,red)";
            mvMsg.textContent = "Error: " + (err.message || String(err));
            mvMoveBtn.disabled = false;
          }
        };
      }

      const enrichOut = detailEl.querySelector("#mc-enrich-out");
      const extBtn = detailEl.querySelector("#mc-extract-tracks");
      if (extBtn && enrichOut) {
        extBtn.onclick = async () => {
          extBtn.disabled = true;
          enrichOut.style.display = "flex";
          enrichOut.innerHTML = '<div class="cv-box" style="font-size:11.5px;color:var(--text-muted)">🔍 Drive 폴더에서 디스크/트랙 목록 추출 중…</div>';
          try {
            const r = await postJson(CATALOG_API + "extract_tracks_from_drive", {
              source_id: item.source_id,
              vfs_folder: vfsUrl,
              save: true,
              confirm: true,
            });
            enrichOut.innerHTML = '<div class="cv-box" style="font-size:11.5px;color:var(--accent)">✓ ' + r.disc_count + '개 디스크 / ' + r.track_count + '개 트랙 저장 완료!</div>';
            setTimeout(() => selectAlbum(item, { push: false }), 500);
          } catch (err) {
            enrichOut.innerHTML = '<div class="cv-box" style="font-size:11.5px;color:var(--error,#f48771)">추출 실패: ' + esc(err.message) + '</div>';
          } finally {
            extBtn.disabled = false;
          }
        };
      }

      const webBtn = detailEl.querySelector("#mc-enrich-web");
      if (webBtn && enrichOut) {
        webBtn.onclick = async () => {
          webBtn.disabled = true;
          enrichOut.style.display = "flex";
          enrichOut.innerHTML = '<div class="cv-box" style="font-size:11.5px;color:var(--text-muted)">🌐 Apple Music / MusicBrainz 검색 중…</div>';
          try {
            const r = await postJson(CATALOG_API + "enrich_album", { source_id: item.source_id, provider: "auto" });
            const cands = r.candidates || [];
            if (!cands.length) {
              enrichOut.innerHTML = '<div class="cv-box" style="font-size:11.5px;color:var(--text-muted)">일치하는 외부 앨범 후보를 찾지 못했습니다.</div>';
            } else {
              enrichOut.innerHTML = cands.slice(0, 6).map((c) =>
                '<div style="display:flex;align-items:center;gap:6px;padding:6px 8px;border:1px solid var(--border);border-radius:7px;background:var(--bg-elevated)">' +
                  (c.cover ? '<img src="' + esc(c.cover) + '" style="width:34px;height:34px;border-radius:4px;object-fit:cover;flex:0 0 auto">' : '') +
                  '<div style="flex:1;min-width:0">' +
                    '<div class="cv-mono" style="font-size:11.5px;font-weight:600" title="' + esc(c.title) + '">' + esc(c.title) + '</div>' +
                    '<div style="font-size:10.5px;color:var(--text-muted)">' + esc(c.provider) + (c.year ? ' · ' + c.year : '') + (c.trackCount ? ' · ' + c.trackCount + ' tracks' : '') + '</div>' +
                  '</div>' +
                  '<button type="button" class="cv-btn sm primary" data-apply-prov="' + esc(c.provider) + '" data-apply-id="' + esc(c.id) + '">📌 적용</button>' +
                '</div>'
              ).join("");
              enrichOut.querySelectorAll("[data-apply-id]").forEach((b) => {
                b.onclick = async () => {
                  b.disabled = true;
                  b.textContent = "저장중…";
                  try {
                    await postJson(CATALOG_API + "enrich_album", {
                      source_id: item.source_id,
                      provider: b.getAttribute("data-apply-prov"),
                      candidate_id: b.getAttribute("data-apply-id"),
                      save: true,
                      confirm: true,
                    });
                    selectAlbum(item, { push: false });
                  } catch (err) {
                    b.textContent = "실패";
                    b.disabled = false;
                  }
                };
              });
            }
          } catch (err) {
            enrichOut.innerHTML = '<div class="cv-box" style="font-size:11.5px;color:var(--error,#f48771)">검색 오류: ' + esc(err.message) + '</div>';
          } finally {
            webBtn.disabled = false;
          }
        };
      }

      detailEl.querySelectorAll(".mc-fetch-btn").forEach(function(btn) {
        btn.onclick = async function() {
          const provider = btn.dataset.provider || "discogs";
          const origText = btn.textContent;
          btn.disabled = true;
          btn.textContent = "⏳…";
          try {
            const r = await postJson(CATALOG_API + "fetch_album_info", {
              source_id: item.source_id, provider: provider, confirm: true,
            });
            if (r.ok) {
              r._provider = provider.charAt(0).toUpperCase() + provider.slice(1);
              state._fetchedAlbum = { source_id: item.source_id, data: r };
              selectAlbum(item, { push: false });
            } else {
              btn.textContent = "✗ " + (r.error || "failed").slice(0, 30);
              btn.disabled = false;
              setTimeout(function() { btn.textContent = origText; }, 3000);
            }
          } catch (err) {
            btn.textContent = "✗ " + err.message.slice(0, 30);
            btn.disabled = false;
            setTimeout(function() { btn.textContent = origText; }, 3000);
          }
        };
      });

      const findBtn = detailEl.querySelector("#mc-find-drive");
      if (findBtn) {
        const normTxt = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9가-힣]+/g, " ").trim();
        const saveLink = async (fpath, fname) => {
          await postJson(CATALOG_API + "link_drive_folder", {
            source_id: item.source_id,
            vfs_folder: fpath,
            folder_name: fname,
            confirm: true,
          });
          item.vfs_folder = fpath;
          const matchInList = state.items.find((x) => x.source_id === item.source_id);
          if (matchInList) matchInList.vfs_folder = fpath;
          if (state.mode === "catalog") renderMain();
        };
        const renderLinkedBox = (fpath, fname, autoSaved) => {
          const box = detailEl.querySelector("#mc-drive-box");
          if (!box) return;
          box.innerHTML =
            '<div style="font-size:11.5px;color:var(--accent);font-weight:600">' +
              (autoSaved ? '✓ Drive 폴더 자동 연결 및 저장 완료' : '✓ Drive 폴더 연결 저장 완료') +
            '</div>' +
            '<div class="cv-mono" style="font-size:11px;color:var(--text-muted)" title="' + esc(fname) + '">📁 ' + esc(fname) + '</div>' +
            '<div style="display:flex;flex-direction:column;gap:6px">' +
              '<button type="button" class="cv-btn primary" id="mc-play-linked">▶ Play in Sidebar Player</button>' +
              '<button type="button" class="cv-btn" id="mc-open-linked">📁 Open Drive Folder Here</button>' +
              '<a class="cv-btn" style="text-align:center;text-decoration:none" href="/apps/personal/library/music/?folder=' + encodeURIComponent(fpath) + '">Open Full Music Player ↗</a>' +
            '</div>';
          box.querySelector("#mc-play-linked").onclick = () => playInSidebar(fpath);
          box.querySelector("#mc-open-linked").onclick = () => openDriveFolder(fpath);
        };
        const runDriveLookup = async () => {
          const hitsEl = detailEl.querySelector("#mc-drive-hits");
          const statusEl = detailEl.querySelector("#mc-drive-status");
          if (!hitsEl || !statusEl) return;
          findBtn.disabled = true;
          statusEl.textContent = "🔍 Google Drive에서 폴더 자동 검색 중…";
          hitsEl.innerHTML = "";
          try {
            const isMusicFolder = (f) => {
              const mt = String(f.mimeType || f.mime || "");
              const nm = String(f.name || "");
              return mt.includes("folder") && !/^(legacy_|local_|catalog_|url_|apple-|sony_|dg_|decca_|philips_|emi_)/i.test(nm);
            };
            const search=await postJson(CATALOG_API+'drive_lookup',{source_id:item.source_id});
            let files=(search.files||[]).filter(isMusicFolder);
            if (!files.length) {
              statusEl.textContent = "일치하는 Drive 폴더를 찾지 못했습니다. 왼쪽 Drive Tree에서 직접 탐색해 주세요.";
              return;
            }
            const tNorm = normTxt(titleText);
            const tTokens = tNorm.split(" ").filter((w) => w.length >= 3);
            const scored = files.map((f) => {
              const fNorm = normTxt(f.name || "");
              const exact = fNorm === tNorm || fNorm.includes(tNorm) || tNorm.includes(fNorm);
              const overlap = tTokens.length ? tTokens.filter((w) => fNorm.includes(w)).length / tTokens.length : 0;
              return { f, exact, overlap };
            }).sort((a, b) => (b.exact - a.exact) || (b.overlap - a.overlap));

            statusEl.textContent = "후보 폴더 " + scored.length + "개 발견 — 선택하면 자동 저장됩니다:";
            hitsEl.innerHTML = scored.map(({ f }, idx) => {
              const fname = f.name || f.title || "Folder";
              const fpath = f.id ? "vfs://gdrive://" + f.id : "";
              return (
                '<div data-hit-idx="' + idx + '" style="border:1px solid var(--border);border-radius:7px;background:var(--bg-elevated);overflow:hidden">' +
                  '<div style="display:flex;align-items:center;gap:5px;padding:6px 8px">' +
                    '<div class="cv-mono" style="flex:1;font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(fname) + '">📁 ' + esc(fname) + '</div>' +
                    (fpath
                      ? '<button type="button" class="cv-btn sm" data-hit-expand="' + esc(fpath) + '" data-hit-idx="' + idx + '" title="파일 목록 펼치기">▾</button>' +
                        '<button type="button" class="cv-btn sm primary" data-hit-play="' + esc(fpath) + '" data-hit-name="' + esc(fname) + '" title="연결 저장 후 재생">▶</button>' +
                        '<button type="button" class="cv-btn sm" data-hit-open="' + esc(fpath) + '" data-hit-name="' + esc(fname) + '" title="연결 저장 후 열기">📁</button>' +
                        '<button type="button" class="cv-btn sm" data-hit-save="' + esc(fpath) + '" data-hit-name="' + esc(fname) + '" title="이 폴더로 연결 저장">📌</button>'
                      : '') +
                  '</div>' +
                  '<div data-files-for="' + idx + '" style="display:none;padding:0 8px 6px;font-size:11px;color:var(--text-muted)"></div>' +
                '</div>'
              );
            }).join("");
            hitsEl.querySelectorAll("[data-hit-play]").forEach((b) => {
              b.onclick = async () => {
                const fp = b.getAttribute("data-hit-play"), fn = b.getAttribute("data-hit-name");
                try { await saveLink(fp, fn); renderLinkedBox(fp, fn, false); } catch (_) {}
                playInSidebar(fp);
              };
            });
            hitsEl.querySelectorAll("[data-hit-open]").forEach((b) => {
              b.onclick = async () => {
                const fp = b.getAttribute("data-hit-open"), fn = b.getAttribute("data-hit-name");
                try { await saveLink(fp, fn); renderLinkedBox(fp, fn, false); } catch (_) {}
                openDriveFolder(fp);
              };
            });
            hitsEl.querySelectorAll("[data-hit-save]").forEach((b) => {
              b.onclick = async () => {
                const fp = b.getAttribute("data-hit-save"), fn = b.getAttribute("data-hit-name");
                try { await saveLink(fp, fn); renderLinkedBox(fp, fn, false); } catch (_) {}
              };
            });
            hitsEl.querySelectorAll("[data-hit-expand]").forEach((btn) => {
              btn.onclick = async () => {
                const fp = btn.getAttribute("data-hit-expand");
                const idx = btn.getAttribute("data-hit-idx");
                const filesDiv = hitsEl.querySelector('[data-files-for="' + idx + '"]');
                if (!filesDiv) return;
                if (filesDiv.style.display !== "none") { filesDiv.style.display = "none"; btn.textContent = "▾"; return; }
                filesDiv.style.display = "block";
                btn.textContent = "▴";
                if (filesDiv.dataset.loaded) return;
                filesDiv.textContent = "Loading…";
                try {
                  const fid = fp.replace(/^vfs:\/\/gdrive:\/\//, "");
                  const [pathRes, lr] = await Promise.all([
                    postJson(GDRIVE_API + "resolve_path", { file_id: fid }).catch(() => ({})),
                    postJson("/v1/apps/file/vfs/list", { url: fp, limit: 200 }),
                  ]);
                  const fullPath = pathRes.path || pathRes.full_path || "";
                  const entries = lr.entries || lr.files || lr.items || [];
                  let html = "";
                  if (fullPath) html += '<div style="font-size:10px;color:var(--text-muted);padding:2px 0 4px;word-break:break-all">📂 ' + esc(fullPath) + '</div>';
                  if (!entries.length) { html += '<span>No files found.</span>'; }
                  else {
                    html += entries.map(e => {
                      const nm = e.name || e.filename || "";
                      const isDir = e.kind === "dir" || e.is_dir || e.type === "directory" || (e.mimeType || "").includes("folder");
                      const sz = (!isDir && e.size != null) ? ' <span style="color:var(--text-muted)">' + (e.size < 1048576 ? Math.round(e.size/1024) + 'K' : (e.size/1048576).toFixed(1) + 'M') + '</span>' : '';
                      const icon = isDir ? '📁' : (/(\.flac|\.mp3|\.m4a|\.wav|\.ogg|\.opus|\.aif)$/i.test(nm) ? '🎵' : '📄');
                      return '<div style="display:flex;gap:4px;align-items:baseline;padding:1px 0;border-bottom:1px solid var(--border)">' +
                        '<span>' + icon + '</span>' +
                        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(nm) + '">' + esc(nm) + '</span>' + sz + '</div>';
                    }).join("");
                  }
                  filesDiv.innerHTML = html;
                  filesDiv.dataset.loaded = "1";
                } catch (err) { filesDiv.textContent = "Error: " + (err.message || String(err)); }
              };
            });
          } catch (err) {
            statusEl.textContent = "Search error: " + (err.message || String(err));
          } finally {
            findBtn.disabled = false;
          }
        };
        findBtn.onclick = runDriveLookup;
        void runDriveLookup();
      }
      if(features)await features.enhanceDetail(item,res);
    } catch (e) {
      detailEl.innerHTML = '<div class="cv-detail"><div class="cv-empty">Error: ' + esc(e.message) + '</div></div>';
    }
  }

  async function loadCatalog(opts = {}) {
    if (opts.push !== false) syncUrl(true);
    renderMain("Loading " + (state.folder || state.section) + "…");
    try {
      const generation=++catalogGeneration;
      const listQ=state.query||undefined;
      const res = await postJson(CATALOG_API + "list", {
        section: state.section,
        folder: state.folder || undefined,
        tag: state.tag || undefined,
        confirmed:state.confirmed??undefined,captured_year:state.capturedYear||undefined,collection:state.collection||undefined,query: listQ,artist:state.filterArtist||undefined,work_id:state.workId||undefined,sort:state.sort||undefined,search_mode:state.searchMode||undefined,needs_attention:state.needsAttention||undefined,
        page: state.page,
        page_size: state.pageSize,
      });
      if(generation!==catalogGeneration)return;
      state.items = res.items || [];
      state.total = Number(res.total || 0);
      if (Array.isArray(res.tags)) { state.allTags = res.tags; renderTagBar(); }
      if (!state.query && !state.folder && !state.tag) state.counts[state.section] = state.total;
      renderMain();
    } catch (e) {
      renderMain("Error: " + e.message);
    }
  }

  // Inject shared CatalogView CSS + independent 3-pane scrolling rules
  if (!document.getElementById("appui-catalog-view-css")) {
    const tmp = document.createElement("style");
    tmp.id = "appui-catalog-view-css";
    tmp.textContent = "#app-left,#app-right,#app-content{min-height:0;overflow:hidden}#app-content-body{flex:1;min-height:0;overflow-y:auto}.cv-sb{padding:14px 12px;display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;box-sizing:border-box;overflow-y:auto}.cv-sb h3{margin:0;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted)}.cv-nav{display:flex;flex-direction:column;gap:6px}.cv-nav-btn{display:flex;align-items:center;justify-content:space-between;padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-size:13px;font-weight:500;cursor:pointer}.cv-nav-btn.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,var(--bg-elevated));color:var(--accent);font-weight:600}.cv-cnt{font-size:11px;padding:2px 7px;border-radius:999px;background:var(--bg-secondary);color:var(--text-muted)}.cv-input{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-primary);font-size:12.5px}.cv-btn{padding:7px 11px;border-radius:8px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);font-size:12px;font-weight:500;cursor:pointer}.cv-btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}.cv-btn.sm{padding:4px 8px;font-size:11px}.cv-main{padding:18px 22px 32px;max-width:1280px;margin:0 auto;display:flex;flex-direction:column;gap:14px}.cv-topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 18px;border:1px solid var(--border);border-radius:12px;background:var(--bg-elevated)}.cv-topbar h1{margin:0;font-size:18px;font-weight:700}.cv-sub{font-size:12px;color:var(--text-muted);margin-top:2px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.cv-pager{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.mc-view-seg{display:inline-flex;gap:3px;padding:2px;border:1px solid var(--border);border-radius:9px;background:var(--bg-secondary)}.cv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}.cv-card{border:1px solid var(--border);border-radius:11px;background:var(--bg-elevated);padding:12px;display:flex;flex-direction:column;gap:8px;cursor:pointer}.cv-card:hover,.cv-card.active,.mc-list-row:hover,.mc-list-row.active,.mc-detail-card:hover,.mc-detail-card.active{border-color:var(--accent)}.mc-thumb-top{position:relative}.mc-thumb-play{position:absolute;right:8px;bottom:8px;box-shadow:0 2px 8px rgba(0,0,0,.35)}.mc-art{border-radius:8px;overflow:hidden;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,.88);user-select:none;flex-shrink:0;background:var(--bg-secondary)}.mc-art.thumb{width:100%;aspect-ratio:1/1;font-size:40px}.mc-art.md{width:96px;height:96px;font-size:30px}.mc-art img{width:100%;height:100%;object-fit:contain;display:block}.mc-detail-cover{width:100%;max-height:320px;object-fit:contain;border-radius:10px;background:var(--bg-secondary);border:1px solid var(--border);display:block}.mc-list-row{display:grid;grid-template-columns:76px minmax(0,1fr) minmax(0,180px) 48px 34px;align-items:center;gap:10px;padding:7px 11px;border:1px solid var(--border);border-radius:8px;background:var(--bg-elevated);cursor:pointer}.mc-list-title{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mc-list-yr{font-size:11.5px;color:var(--text-muted);text-align:right}.mc-unlinked{text-align:center;color:var(--text-muted);font-size:11px}.mc-detail-list{display:flex;flex-direction:column;gap:10px}.mc-detail-card{display:flex;gap:12px;padding:12px;border:1px solid var(--border);border-radius:11px;background:var(--bg-elevated);cursor:pointer;align-items:flex-start}.mc-detail-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}.mc-detail-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.mc-detail-actions{display:flex;gap:5px;flex-shrink:0}.mc-summary{font-size:12px;color:var(--text-secondary);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.mc-artist-btn{cursor:pointer;transition:border-color .15s,background .15s;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mc-artist-btn:hover{border-color:var(--accent);color:var(--accent)}.cv-card-title{font-size:13.5px;font-weight:600;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.cv-card-meta{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--text-muted);padding-top:6px;border-top:1px solid var(--border)}.cv-badge{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:600;background:var(--bg-secondary);color:var(--text-secondary);border:1px solid var(--border)}.cv-badge.accent{background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent);border-color:color-mix(in srgb,var(--accent) 35%,transparent)}.cv-list{display:flex;flex-direction:column;gap:5px}.cv-row{display:grid;grid-template-columns:80px minmax(0,1fr) auto;align-items:center;gap:10px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-elevated);cursor:pointer}.cv-row:hover{border-color:var(--accent)}.cv-detail{padding:16px 14px;display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;box-sizing:border-box;overflow-y:auto}.cv-detail h2{margin:0;font-size:16px;line-height:1.3}.cv-chips{display:flex;flex-wrap:wrap;gap:5px}.cv-sec-lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--text-muted);margin-bottom:4px;font-weight:600}.cv-box{padding:10px 12px;border-radius:9px;border:1px solid var(--border);background:var(--bg-secondary);font-size:12.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word}.cv-mono{font-family:var(--font-mono,ui-monospace,Consolas,monospace);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cv-empty{padding:36px 16px;text-align:center;color:var(--text-muted);font-size:13px}";
    document.head.append(tmp);
  }

  let _lastDupReport = null;
  let _dupTab = "format";
  let _dupFilter = "";
  let _dupHashMode = "audio";
  let _dupLimit = 100;
  const DUP_URL_KEY = "mp-dup-url";
  const DUP_MARK_KEY = "mp-dup-review-marks";
  function dupRead(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch (_) { return fallback; } }
  function dupWrite(key, value) { try { localStorage.setItem(key, value); return true; } catch (_) { return false; } }
  function dupMarks() { try { const rows = JSON.parse(dupRead(DUP_MARK_KEY, "[]")); return new Set(Array.isArray(rows) ? rows.filter(x => typeof x === "string").slice(-1000) : []); } catch (_) { return new Set(); } }
  function fmtBytes(b) {
    const n = Number(b || 0);
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
    if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
    if (n >= 1024) return (n / 1024).toFixed(0) + " KB";
    return n + " B";
  }
  function dupParent(url) { return String(url || "").replace(/^vfs:\/\/gdrive:\/\//, "").split("/").slice(0, -1).join("/") || "My Drive"; }
  async function dupOpenWeb(url, button) {
    const popup = window.open("about:blank", "_blank");
    if (popup) popup.opener = null;
    try {
      const r = await postJson(CATALOG_API + "drive_duplicates_open_folder", { url });
      const target = new URL(r.url);
      if (target.origin !== "https://drive.google.com" || !target.pathname.startsWith("/drive/")) throw new Error("Invalid Drive link");
      if (!popup) throw new Error("Allow popups to open Google Drive");
      popup.location.replace(target.href);
    } catch (err) {
      if (popup) popup.close();
      button.textContent = "Open failed"; button.title = err.message;
      const feedback = mainEl.querySelector("#mc-dup-feedback");
      if (feedback) feedback.textContent = err.message;
    }
  }
  function dupFolderRow(f, marks) {
    const marked = marks.has(f.url);
    return '<div class="mc-dup-row" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px;border:1px solid var(--border);border-radius:7px">' +
      '<div style="flex:1;min-width:140px;overflow-wrap:anywhere"><div class="cv-sub">' + esc(dupParent(f.url)) + '</div><strong>' + esc(f.name || f.url) + '</strong>' +
      '<div class="cv-sub">' + esc((f.formats || []).join(", ")) + ' · ' + (f.file_count || 0) + ' files · ' + fmtBytes(f.total_bytes) + '</div></div>' +
      (f.keep_recommended ? '<span class="cv-badge accent" title="Recommendation uses folder-name quality hints, not measured audio">Keep recommended · quality ' + Number(f.quality_score || 0) + '</span>' : '') +
      '<button class="cv-btn sm" type="button" data-dup-play="' + esc(f.url) + '" title="Play folder">Play</button>' +
      '<button class="cv-btn sm" type="button" data-dup-open="' + esc(f.url) + '" title="Open in Google Drive">Open in Drive</button>' +
      '<button class="cv-btn sm" type="button" data-dup-mark="' + esc(f.url) + '" aria-pressed="' + marked + '" title="Local review marker only; no files are deleted">' + (marked ? 'Unmark removal' : 'Mark for removal') + '</button></div>';
  }
  function renderDuplicatesMain(rep, tab = _dupTab) {
    if (!mainEl || !rep) return;
    _lastDupReport = rep; _dupTab = tab; state.mode = "duplicates";
    const s = rep.summary || {}, marks = dupMarks();
    const categories = {
      format: ["Album copies", rep.same_album_diff_format || [], s.same_album_format_groups_total || 0],
      folders: [rep.hash_mode === "full" ? "Exact folders" : "Exact audio folders", rep.exact_folders || [], s.exact_folders_total || 0],
      files: ["Exact files", rep.exact_files || [], s.exact_files_total || 0],
      unverified: ["Unverified name + size", rep.unverified_files || [], s.unverified_file_groups_total || 0]
    };
    const [label, groups, total] = categories[tab] || categories.format;
    const cards = groups.map((g) => {
      const title = g.normalized_title || g.name || g.folders?.[0]?.name || g.files?.[0]?.name || "Duplicate group";
      const search = [title, ...(g.folders || g.files || []).map(f => f.name + " " + f.url)].join(" ").toLowerCase();
      const rows = g.folders ? g.folders.map(f => dupFolderRow(f, marks)).join("") : (g.files || []).map(f => '<div style="padding:8px;overflow-wrap:anywhere">' + esc(f.url) + ' <button class="cv-btn sm" type="button" title="Open in Google Drive" data-dup-open="' + esc(f.folder_url) + '">Open parent in Drive</button></div>').join("");
      return '<section class="cv-box" data-dup-search="' + esc(search) + '"><strong>' + esc(title) + '</strong><div class="cv-sub">' + Number(g.count || 0) + ' copies · ' + (tab === "unverified" ? 'Unconfirmed: matching name and size only; review manually' : fmtBytes(g.wasted_bytes) + ' potentially reclaimable') + '</div>' + rows + '</section>';
    }).join("");
    mainEl.innerHTML = '<div class="cv-main"><div class="cv-topbar" style="flex-wrap:wrap"><div style="min-width:0;overflow-wrap:anywhere"><h1>Google Drive Duplicate Report</h1><div class="cv-sub">' + esc(rep.root_url || "") + ' · ' + (s.folders_scanned || 0) + ' folders / ' + (s.files_scanned || 0) + ' files' + (rep.truncated ? ' · Scan incomplete' : '') + '</div></div><button type="button" class="cv-btn sm" id="mc-dup-back">Catalog</button></div>' +
      '<p class="cv-sub">Review only. Removal marks stay in this browser; audio is never changed. Album and quality matches are estimates.</p>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' + Object.entries(categories).map(([id, c]) => '<button class="cv-btn sm' + (id === tab ? ' primary' : '') + '" type="button" data-dtab="' + id + '">' + c[0] + ' (' + c[1].length + ' of ' + c[2] + ')</button>').join("") + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><input class="cv-input" id="mc-dup-search" aria-label="Search duplicate groups" placeholder="Search album, name or path" style="flex:1;min-width:140px"><select class="cv-input" id="mc-dup-hash" aria-label="Folder comparison mode"><option value="audio">Audio only</option><option value="full">All files (strict)</option></select></div>' +
      '<div id="mc-dup-feedback" role="status" class="cv-sub"></div><div class="mc-detail-list">' + (cards || '<div class="cv-empty">No matching groups in this category.</div>') + '</div><p class="cv-sub" id="mc-dup-search-count"></p>' +
      (groups.length < total ? '<button type="button" class="cv-btn" id="mc-dup-more">Load more · showing ' + groups.length + ' of ' + total + '</button>' : '') + '</div>';
    mainEl.querySelector("#mc-dup-back").onclick = () => { state.mode = "catalog"; loadCatalog(); };
    mainEl.querySelectorAll("[data-dtab]").forEach(b => b.onclick = () => renderDuplicatesMain(rep, b.dataset.dtab));
    mainEl.querySelectorAll("[data-dup-play]").forEach(b => b.onclick = () => playInSidebar(b.dataset.dupPlay));
    mainEl.querySelectorAll("[data-dup-open]").forEach(b => b.onclick = () => void dupOpenWeb(b.dataset.dupOpen, b));
    mainEl.querySelectorAll("[data-dup-mark]").forEach(b => b.onclick = () => {
      const updated = dupMarks(), url = b.dataset.dupMark;
      if (updated.has(url)) updated.delete(url); else updated.add(url);
      if (!dupWrite(DUP_MARK_KEY, JSON.stringify([...updated].slice(-1000)))) { mainEl.querySelector("#mc-dup-feedback").textContent = "Browser storage unavailable; marker could not be saved."; return; }
      b.setAttribute("aria-pressed", String(updated.has(url))); b.textContent = updated.has(url) ? "Unmark removal" : "Mark for removal";
      mainEl.querySelector("#mc-dup-feedback").textContent = updated.size + " local review marks. No files changed.";
    });
    const search = mainEl.querySelector("#mc-dup-search"); search.value = _dupFilter;
    const filter = () => {
      _dupFilter = search.value; let count = 0;
      mainEl.querySelectorAll("[data-dup-search]").forEach(card => { card.hidden = !card.dataset.dupSearch.includes(_dupFilter.trim().toLowerCase()); if (!card.hidden) count++; });
      mainEl.querySelector("#mc-dup-search-count").textContent = count + " matching loaded groups (" + groups.length + " loaded of " + total + ")";
    }; search.oninput = filter; filter();
    const refresh = async (limit, mode) => {
      const feedback = mainEl.querySelector("#mc-dup-feedback"); feedback.textContent = "Loading report…";
      try { const next = await postJson(CATALOG_API + "drive_duplicates_report", { limit, hash_mode: mode }); _dupLimit = limit; _dupHashMode = mode; renderDuplicatesMain(next, tab); }
      catch (err) { feedback.textContent = err.message; }
    };
    const mode = mainEl.querySelector("#mc-dup-hash"); mode.value = rep.hash_mode || _dupHashMode; mode.onchange = () => void refresh(_dupLimit, mode.value);
    const more = mainEl.querySelector("#mc-dup-more");
    if (more) { more.disabled = _dupLimit >= 10000; if (more.disabled) more.textContent = "Report limit reached (10,000 groups); narrow the scan root"; more.onclick = () => { more.disabled = true; void refresh(Math.min(10000, _dupLimit + 100), mode.value); }; }
  }

  function renderDuplicatesSidebar(host) {
    const col = document.createElement("div");
    col.style.cssText = "flex:1;min-height:0;height:100%;padding:10px;display:flex;flex-direction:column;gap:8px;box-sizing:border-box;overflow-y:auto";
    col.innerHTML = '<div class="cv-sec-lbl">Drive Duplicate Scanner</div><a href="/apps/platform/work_runner/" target="_blank" rel="noopener">Work Runner</a>' +
      '<label for="mc-dup-url">Library folder (Google Drive VFS URL)</label><input class="cv-input" id="mc-dup-url" type="text" placeholder="Select a library folder or enter its VFS URL">' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap"><select class="cv-input" id="mc-dup-max" aria-label="Folders per scan"><option value="0">Unlimited folders</option><option value="200">200 folders per batch</option><option value="500">500 folders per batch</option></select><button type="button" class="cv-btn primary sm" id="mc-dup-scan">Scan</button><button type="button" class="cv-btn sm" id="mc-dup-stop" hidden>Stop</button></div>' +
      '<div id="mc-dup-summary" role="status" class="cv-box" style="font-size:12px;overflow-wrap:anywhere">Loading saved report…</div><div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="cv-btn sm" id="mc-dup-resume" hidden>Resume scan</button><button type="button" class="cv-btn sm" id="mc-dup-open-rep" hidden>View report</button></div>';
    host.replaceChildren(col);
    const sum = col.querySelector("#mc-dup-summary"), open = col.querySelector("#mc-dup-open-rep"), resume = col.querySelector("#mc-dup-resume"), scan = col.querySelector("#mc-dup-scan"), stop = col.querySelector("#mc-dup-stop"), input = col.querySelector("#mc-dup-url");
    input.value = dupRead(DUP_URL_KEY, state.folderUrl || "");
    input.onchange = () => dupWrite(DUP_URL_KEY, input.value.trim());
    let timer = null, busy = false;
    const requestReport = () => postJson(CATALOG_API + "drive_duplicates_report", { limit: _dupLimit, hash_mode: _dupHashMode });
    const update = (text, html = false) => {
      if ((html ? sum.innerHTML : sum.textContent) === text) return;
      if (html) sum.innerHTML = text; else sum.textContent = text;
      if (sum.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) sum.animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 300 });
    };
    const scanningUi = on => { scan.disabled = on; resume.disabled = on; scan.textContent = on ? "Scanning…" : "Scan"; stop.hidden = !on; };
    const summary = rep => {
      if (!rep.summary) { update("No saved scan. Select a library folder and scan."); open.hidden = true; resume.hidden = true; return; }
      _lastDupReport = rep; const s = rep.summary;
      update('<strong>Total potentially reclaimable: ' + fmtBytes(s.total_reclaimable_bytes) + '</strong><div class="cv-sub">Overlap adjusted; review estimates before removal.</div><div>' + esc(rep.root_url || "") + '</div><div>' + (s.folders_scanned || 0) + ' folders / ' + (s.files_scanned || 0) + ' files</div><div>Album copies: ' + s.same_album_format_groups_total + ' groups (' + fmtBytes(s.format_wasted_bytes) + ')</div><div>Exact folders: ' + s.exact_folders_total + ' (' + fmtBytes(s.exact_folder_wasted_bytes) + ')</div><div>Exact files: ' + s.exact_files_total + ' (' + fmtBytes(s.exact_file_wasted_bytes) + ')</div><div>Unverified name + size: ' + s.unverified_file_groups_total + '</div>' + (rep.truncated ? '<div>Scan incomplete; resume to continue.</div>' : ''), true);
      open.hidden = false; resume.hidden = !rep.remaining_folders;
    };
    const progress = rep => {
      const p = rep.progress || {}, elapsed = Math.max(1, Date.now()/1000 - Number(p.started_at || Date.now()/1000));
      const done = Math.max(0, Number(p.folders_done || 0) - Number(p.initial_folders || 0)), rate = done / elapsed;
      const eta = rate > 0 ? Math.ceil(Number(p.pending_count || 0) / rate) : null;
      const root = p.root_url || rep.scan_root_url || "";
      update((root !== input.value.trim() ? 'Different scan root: ' + root + '. ' : '') + 'Scanning ' + (p.folders_done || 0) + ' folders / ' + (p.files_done || 0) + ' files · ' + (p.pending_count || 0) + ' pending · ~' + rate.toFixed(1) + ' folders/sec · ' + (eta === null ? 'estimating remaining time' : 'est. ' + eta + ' sec for known queue (may grow)'));
    };
    const poll = () => {
      if (timer) clearInterval(timer); scanningUi(true);
      timer = setInterval(async () => {
        if (!col.isConnected) { clearInterval(timer); return; }
        if (busy) return; busy = true;
        try {
          const rep = await requestReport();
          if (rep.progress?.running) progress(rep);
          else { clearInterval(timer); timer = null; scanningUi(false); if (rep.progress?.error) update('Scan error: ' + rep.progress.error); else { summary(rep); if (rep.summary && state.mode === 'duplicates') renderDuplicatesMain(rep, _dupTab); } }
        } catch (err) { update('Status unavailable: ' + err.message); }
        finally { busy = false; }
      }, 3000);
    };
    const start = async continuing => {
      const url = continuing ? (_lastDupReport?.root_url || input.value.trim()) : input.value.trim();
      if (!url) { update('Choose a library folder first.'); return; }
      input.value = url; dupWrite(DUP_URL_KEY, url); scanningUi(true); update('Starting background scan…');
      try { const r = await postJson(CATALOG_API + 'drive_duplicates_scan', { url, max_folders: Number(col.querySelector('#mc-dup-max').value), resume: continuing, background: true, fresh: false }); if (r.progress) progress(r); poll(); }
      catch (err) { scanningUi(false); update('Scan error: ' + err.message); }
    };
    scan.onclick = () => void start(false); resume.onclick = () => void start(true);
    open.onclick = () => { if (_lastDupReport) renderDuplicatesMain(_lastDupReport, _dupTab); };
    stop.onclick = async () => { stop.disabled = true; try { await postJson(CATALOG_API + 'drive_duplicates_stop', {}); update('Stop requested; waiting for checkpoint.'); } catch (err) { update(err.message); } finally { stop.disabled = false; } };
    requestReport().then(rep => { summary(rep); if (rep.progress?.running) { progress(rep); poll(); } }).catch(err => update('Report unavailable: ' + err.message));
  }

  // ---- Artists tab -------------------------------------------------------
  let artistsTabEl = null;
  let _artistsData = null; // {artists, by_type, types} — shared with Move section

  async function loadArtists(refresh = false) {
    if (_artistsData && !refresh) return _artistsData;
    try {
      const r = await postJson(CATALOG_API + "list_artists", { refresh });
      if (r.ok) { _artistsData = r; return r; }
    } catch (_) {}
    return null;
  }

  function renderArtistsTab(host){if(host)features.renderArtists(host).catch(e=>AppUIDialog.show({title:'Artists',body:document.createTextNode(e.message)}));}
  features=MusicLibraryFeatures.create({state,api:async(op,args={})=>{if(['batch_drive_suggestions','refresh_album_preview'].includes(op)){const result=await AppUIApi.runJob('personal/music_player',op,args,{timeout:600,label:'Music library '+op});if(!result.ok)throw new Error(result.error||'Music library job failed');return result;}return postJson(CATALOG_API+op,args);},openAlbum:selectAlbum,loadCatalog,renderMain,getMain:()=>mainEl,getDetail:()=>detailEl,showDetails:()=>ensureRightOpen('details'),play:playInSidebar,openFolder:openDriveFolder,driveUrl:toDriveVfsUrl});
  window.addEventListener('pagehide',()=>features.close(),{once:true});

  app = AppUI.createApp({
    id: "personal-music-player",
    appId: "personal/library/music",
    title: "Music Player",
    leftSidebar: {
      width: 290,
      tabs: [
        { id: "catalog", label: "🎼 Catalog", active: true, render: renderCatalogSidebar },
        { id: "tags", label: "🏷 Tags", render: renderTagsTab },
        { id: 'works',label:'Works',render:host=>features.renderWorks(host).catch(e=>AppUIDialog.show({title:'Works',body:document.createTextNode(e.message)})) },
        { id: "artists", label: "👤 Artists", render: renderArtistsTab },
        { id: "drive-tree", label: "📁 Drive", render: renderDriveTree },
        { id: "dupes", label: "🧹 Dupes", render: renderDuplicatesSidebar },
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
    content: { render: (h) => { mainEl = h; queueMicrotask(()=>applyRoute(readRoute())); } },
    statusbar: {},
  });

  window.addEventListener("popstate", () => applyRoute(readRoute()));
  ensureRightOpen();
});
