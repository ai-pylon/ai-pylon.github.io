// Movie — level-0 sidebar tabs (Genre / Director / Year / Catalog / Stats), windowed grids, lazy posters  v7
window.AppUIReady.then(() => {
  const API = "/v1/apps/personal/movie/";
  const RECORD_API = "/v1/apps/personal/movie/record_";
  const U = window.MVUtil;
  const PAGE = 120;

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  async function post(url, args = {}) {
    const r = await AppUIApi.requestResponse(url, args, { method: "POST", timeout: 60000, decode: (x) => x.json() });
    if (!r.data?.ok) throw new Error(r.data?.error || "Request failed");
    if(typeof r.data.library_available==='boolean'){
      state.libraryAvailable=r.data.library_available;
      for(const selector of ['#mv-bulk','#mv-audit-btn','#mv-poster-btn']){const b=document.querySelector(selector);if(b)b.disabled=!state.libraryAvailable;}
    }
    return r.data;
  }
  const posters = U.createPosters(post, API);
  window.addEventListener("pagehide",()=>{vlist?.destroy();posters.close();},{once:true});

  const _savedLibView = (() => { try { const v = localStorage.getItem("personal-movie.lib-view"); return (v === "list" || v === "detail") ? v : "grid"; } catch (_) { return "grid"; } })();

  // ── State ────────────────────────────────────────────────────────────────
  const state = {
    active: "genre",
    libView: _savedLibView,
    genres: [], directors: [], directorGenres: {}, groupRevision: null, yearGroups: [],
    posterMap: {}, stats: null,
    tabs: {},                       // per-tab: cat, items, total, page, hasMore, query, selected, scrollTop, seq, minRating, watched
    global: { query: "", results: null, seq: 0 },
    cat: { section: "Movie", query: "", genre: "", rating: 0, watched: "all", sort: "title", counts: { Movie: "…" } },
  };
  const tabIds = ["genre", "director", "year", "catalog", "stats"];
  function T(id = state.active) {
    return state.tabs[id] || (state.tabs[id] = { cat: null, items: [], total: 0, page: 0, hasMore: false, loading: false, query: "", selected: null, scrollTop: 0, seq: 0, minRating: 0, watched: "all", error: "" });
  }

  let mainEl, detailEl, app, vlist = null, libTrees = {}, treePromise = null;
  const detailCache = new U.LRU(30);
  let genreWrap=null;const relatedGenres=new Map();


  const routeSchema = {
    tab: {values: tabIds}, section: {values: ['Movie','avdbs']},
    browse: {values:['catalog']}, item: {maxLength: 512}, path: {maxLength: 2048},
    filter: {values: ['genre','director','year','decade','all']}, name: {maxLength:512}, subgenre: {maxLength:512},
  };
  let restoringRoute = false, routeEpoch = 0;
  function writeRoute(replace = false) {
    if (restoringRoute) return;
    ++routeEpoch;
    const t=T(), selected=t.selected, values={tab:state.active,section:'Movie'};
    if(t.catalogBrowse&&['genre','director'].includes(state.active))values.browse='catalog';
    if (selected?.kb?.source_id) values.item=selected.kb.source_id;
    else if (selected?.path) values.path=selected.path;
    if (t.cat && state.active!=='catalog') {values.filter=t.cat.type;values.name=String(t.cat.name);if(t.cat.subgenre)values.subgenre=t.cat.subgenre;}
    const linked=new URL(AppUIUrlFields.link('/apps/personal/movie/',values,routeSchema),location.origin);
    const url=new URL(location.href);
    Object.keys(routeSchema).forEach(key=>url.searchParams.delete(key));
    linked.searchParams.forEach((value,key)=>url.searchParams.set(key,value));
    if(url.href!==location.href)history[replace?'replaceState':'pushState'](history.state,'',url);
  }
  async function restoreRoute() {
    const epoch=++routeEpoch, route=AppUIUrlFields.read(routeSchema), tab=route.tab||((route.item||route.path)?'catalog':'genre');
    if(redirectAvdbs(route))return;
    restoringRoute=true;
    try {
      state.global.results=null;state.cat.section='Movie';
      const t=T(tab);t.cat=route.filter&&route.name?{type:route.filter,name:route.name,subgenre:route.subgenre||null}:null;
      if(tab==='year'&&!t.cat)t.cat={type:'all',name:'All movies',subgenre:null};
      t.catalogBrowse=route.browse==='catalog';t.anchor=route.item||null;t.anchorPath=null;
      t.selected=route.item?mapCatalog({source_id:route.item,title:route.item}):null;
      if(route.path)t.selected={path:route.path,ko_title:route.path.split(/[\\/]/).pop(),kb:{}};
      gotoTab(tab);syncContextTree(tab);renderBody();renderDetail();
      document.querySelectorAll('#app-left [data-sec]').forEach(button=>button.classList.toggle('on',button.dataset.sec===state.cat.section));
      const filters=document.querySelector('#mv-movie-filters');if(filters)filters.style.display=state.cat.section==='Movie'?'':'none';
      if(tab!=='stats')void loadFirst(tab).then(()=>{if(epoch===routeEpoch)focusSelectedCard();});
      restoringRoute=false;
      if(route.path){
        const r=await post(API+'library_items',{query:route.path.split(/[\\/]/).pop(),page_size:500});
        if(epoch!==routeEpoch)return;
        const norm=p=>String(p).replace(/\\/g,'/').toLowerCase();
        const item=r.items.find(x=>norm(x.path)===norm(route.path));
        if(!item)throw new Error('Movie folder is unavailable: '+route.path);
        t.selected=item;renderDetail();vlist?.refresh(false);
      }
    } catch(error){if(epoch===routeEpoch)libraryError(error);}
    finally {if(epoch===routeEpoch)restoringRoute=false;}
  }
  window.addEventListener('popstate',()=>{void restoreRoute();});

  // ── Data loading ─────────────────────────────────────────────────────────
  function absorbLibraryTree(res) {
    state.genres = (res.genres || []).map((g) => typeof g === "string" ? { name: g, subgenres: [], groups: [] } : { name: g.name, subgenres: g.subgenres || [], groups: g.groups || [] });
    state.directors = res.directors || [];
    state.directorGenres = res.director_genres || {};
    state.groupRevision = res.groups_revision;
    state.libraryAvailable=res.library_available!==false;
    for(const selector of ['#mv-bulk','#mv-audit-btn','#mv-poster-btn']){const b=document.querySelector(selector);if(b)b.disabled=!state.libraryAvailable;}
    updateHeader();
    mountSeriesHead();
  }
  function loadTree(force) {
    if (!treePromise || force) {
      treePromise = post(API + "library_tree", force ? { fresh: true } : {}).then((res) => { absorbLibraryTree(res); return res; });
      treePromise.catch(() => { treePromise = null; });
    }
    return treePromise;
  }
  let yearsPromise = null;
  function loadYears(force) {
    if (!yearsPromise || force) yearsPromise = post(API + "library_years", { catalog: true, fresh: !!force }).then((r) => { state.yearGroups = r.decades || []; return r; });
    yearsPromise.catch(() => { yearsPromise = null; });
    return yearsPromise;
  }
  post(API + "poster_map").then((r) => { state.posterMap = r.map || {}; }).catch(() => {});

  function mapCatalog(s) {
    return {
      ko_title: s.title_ko || s.title, en_title: s.title_en || s.title_org || "", year: s.year || "", path: "", subgenre: "",
      has_video: false, video_files: [], subtitle_files: [], poster_files: [], local_poster: "", genre: (s.genres || [])[0] || "",
      kb: { source_id: s.source_id, poster: s.poster, rating: s.rating, genres: s.genres, directors: s.directors, watched: !!s.watched },
      _catalog: true,
    };
  }
  const keyOf = (it) => it ? (it.path || it.kb?.source_id || it.source_id || "") : "";

  function pageArgs(id,page) {
    const result=basePageArgs(id,page),t=T(id);
    if(page===1&&t.anchor){result[1].anchor=t.anchor;if(t.anchorPath)result[1].anchor_path=t.anchorPath;}
    return result;
  }
  function basePageArgs(id, page) {
    const t = T(id), c = t.cat;
    if(t.catalogBrowse&&['genre','director'].includes(id)){
      const a={page,page_size:96,query:t.query};if(c?.type==='genre')a.genre=c.name;if(c?.type==='director')a.director=c.name;return [API+'catalog_list',a];
    }
    if (id === "catalog") {
      const k = state.cat;
      return [API + "catalog_list", { query: k.query, genre: k.genre, rating_min: k.rating || undefined, watched: k.watched === "all" ? undefined : k.watched === "yes", sort: k.sort, page, page_size: 96 }];
    }
    if(id==='year'){
      const a={page,page_size:96,sort:'year_desc',query:t.query};
      if(c?.type==='year'){a.year_from=Number(c.name);a.year_to=Number(c.name);}
      else if(c?.type==='decade'){a.year_from=Number(c.name);a.year_to=Number(c.name)+9;}
      return [API+'catalog_list',a];
    }
    const a = { page, page_size: PAGE };
    if (t.query) a.query = t.query;
    if (c) {
      if (c.type === "genre") { a.genre = c.name; if (c.subgenre) a.subgenre = c.subgenre; }
      else if (c.type === "director") a.director = c.name;
      else if (c.type === "year") a.year = Number(c.name);
      else a.decade = Number(c.name);
    }
    return [API + "library_items", a];
  }

  async function loadPage(id, page) {
    const t = T(id);
    if (t.loading) return;
    if (id !== "catalog" && !t.cat && !t.query) { t.items = []; t.total = 0; t.hasMore = false; refreshBody(id); return; }
    const seq = ++t.seq;
    t.loading = true; t.error = "";
    updateHeader();
    try {
      const [url, args] = pageArgs(id, page);
      const res = await post(url, args);
      if (seq !== t.seq) return;
      const rows = (id === "catalog" || id === "year" || t.catalogBrowse) ? (res.items || []).map(mapCatalog) : (res.items || []);
      t.items = page === 1 ? rows : t.items.concat(rows);
      t.page = Number(res.page||page);if(page===1){t.firstPage=t.page;t.anchor=null;t.anchorPath=null;} t.total = Number(res.total ?? rows.length); t.hasMore = !!res.has_more;
      if (id === "catalog" && page === 1 && !state.cat.query && !state.cat.genre && !state.cat.rating && state.cat.watched === "all") state.cat.counts.Movie = t.total;
    } catch (e) {
      if (seq !== t.seq) return;
      t.error = e.message; t.items = []; t.total = 0; t.hasMore = false;
    } finally {
      if (seq === t.seq) t.loading = false;
    }
    if (state.active === id) refreshBody(id, page === 1);
  }
  function loadFirst(id) { const t = T(id); t.seq++; t.loading = false; t.items = []; t.page = 0;t.firstPage=1; t.hasMore = false; if (state.active === id) { t.scrollTop = 0; renderBody(); } return loadPage(id, 1); }

  // ── Selecting a category (Genre / Director / Year tabs) ──────────────────
  async function selectCat(tab, type, name, subgenre, keepSelected,options={}) {
    const t = T(tab);
    t.cat = { type, name, subgenre: subgenre || null };
    t.catalogBrowse=!!options.catalog;t.anchor=null;t.anchorPath=null;
    if (!keepSelected) t.selected = null;
    if(state.active===tab&&!keepSelected)writeRoute(!new URLSearchParams(location.search).has("tab"));
    const tree = libTrees[tab];
    if (tree) {
      const path = type === "all" ? "all" : type === "genre" ? (subgenre ? `g:${name}/sg:${subgenre}` : `g:${name}`) : type === "year" ? `y:${name}` : type === "decade" ? `dec:${name}` : `d:${name}`;
      try { tree.setActive(path); } catch (_) {}
    }
    document.querySelectorAll(".mv-dir.on").forEach((n) => n.classList.remove("on"));
    if (type === "director") document.querySelectorAll(`.mv-dir[data-name="${CSS.escape(name)}"]`).forEach((n) => n.classList.add("on"));
    if (state.active === tab) { renderDetail(); mountSeriesHead(); }
    await loadFirst(tab);
  }
  function gotoTab(id) { try { app.sidebars.activate("left", id); } catch (_) {} if (state.active !== id) switchTab(id); }

  // ── Library group management (labels, move, bulk) ────────────────────────
  function libraryError(error) {
    const body = document.createElement("p"); body.textContent = error.message || String(error);
    AppUIDialog.show({ title: "Library update", body, buttons: [{ text: "Close" }] });
  }
  async function refreshLibraryTree() {
    await loadTree(true);
    for (const id of ["genre"]) libTrees[id]?.setRoots(buildGenreNodes());
    renderFrame(); renderBody();
  }
  async function labelGroup(relative, kind) {
    if (!await AppUIDialog.confirmAsync("Label " + relative + " as " + (kind === "series" ? "Series" : "Subgenre") + "?")) return;
    try { await post(API + "library_group_kind", { relative, kind, expected_revision: state.groupRevision, confirm: true }); await refreshLibraryTree(); }
    catch (error) { libraryError(error); }
  }
  async function moveSeries(source, destination) {
    try {
      const preview = await post(API + "library_series_move", { source_group: source, destination_genre: destination });
      if (!await AppUIDialog.confirmAsync("Move the Series folder " + preview.source_group + " to " + preview.destination_group + "? Its contents move with it.")) return;
      await post(API + "library_series_move", { source_group: source, destination_genre: destination, plan_token: preview.plan_token, confirm: true });
      const sub = source.split("/").slice(1).join("/");
      await loadTree(true); libTrees.genre?.setRoots(buildGenreNodes());
      await selectCat("genre", "genre", destination, sub);
    } catch (error) { libraryError(error); }
  }
  function openBulkLabel() {
    const groups = [];
    for (const g of state.genres) for (const gr of g.groups) groups.push({ relative: gr.relative, kind: gr.kind, genre: g.name, name: gr.name });
    const body = document.createElement("div");
    body.innerHTML = '<div class="mv-sub" style="margin-bottom:8px">Select subgenre folders, choose a label, then confirm once.</div>' +
      '<input class="mv-input" id="bk-f" placeholder="Filter…" style="margin-bottom:6px">' +
      '<div class="mv-bulk-list">' + groups.map((g, i) => `<label class="mv-bulk-row" data-k="${esc((g.relative).toLowerCase())}"><input type="checkbox" data-i="${i}"> <span>${esc(g.genre)} / ${esc(g.name)}</span> <span class="mv-badge">${g.kind === "series" ? "Series" : "Subgenre"}</span></label>`).join("") + "</div>" +
      '<div class="mv-action-row" style="margin-top:10px"><select class="mv-input" id="bk-kind"><option value="series">Series</option><option value="subgenre">Subgenre</option></select><button class="mv-btn primary" id="bk-go">Label selected</button></div>';
    const f = body.querySelector("#bk-f");
    f.oninput = U.debounce(() => { const q = f.value.trim().toLowerCase(); body.querySelectorAll(".mv-bulk-row").forEach((r) => { r.style.display = !q || r.dataset.k.includes(q) ? "" : "none"; }); }, 150);
    body.querySelector("#bk-go").onclick = async () => {
      const picked = [...body.querySelectorAll("input[type=checkbox]:checked")].map((c) => groups[+c.dataset.i].relative);
      if (!picked.length) return;
      const kind = body.querySelector("#bk-kind").value;
      if (!await AppUIDialog.confirmAsync(`Label ${picked.length} folder(s) as ${kind === "series" ? "Series" : "Subgenre"}?`)) return;
      try { await post(API + "library_group_bulk_kind", { relatives: picked, kind, expected_revision: state.groupRevision, confirm: true }); dlg.abort?.(); await refreshLibraryTree(); }
      catch (e) { libraryError(e); }
    };
    const dlg = new AbortController();
    AppUIDialog.show({ title: "Bulk label folders", body, signal: dlg.signal, buttons: [{ text: "Close" }] });
  }

  // ── Sidebar: Genre tab ───────────────────────────────────────────────────
  function buildGenreNodes() {
    const nodes=state.genres.map((g) => ({
      name: g.name, kind: state.libraryAvailable===false?"catalog":"genre", genre: g.name, path: "g:" + g.name,
      hasChildren: g.subgenres.length > 0,
      children: g.subgenres.length ? g.subgenres.map((sg) => {
        const kind = g.groups?.find((x) => x.name === sg)?.kind || "subgenre";
        return { name: (kind === "series" ? "⠿ " : "") + sg + " · " + (kind === "series" ? "Series" : "Subgenre"), kind, relative: g.name + "/" + sg, path: "g:" + g.name + "/sg:" + sg, hasChildren: false };
      }) : undefined,
    }));
    if(state.libraryAvailable===false)nodes.unshift({name:'All movies (saved catalog)',path:'all',kind:'catalog',hasChildren:false});
    return nodes.concat([...relatedGenres.values()].filter(node=>node.path!=='all'||state.libraryAvailable!==false).filter(node=>!state.genres.some(g=>'g:'+g.name===node.path)));
  }
  function renderGenreTree(wrap) {
    libTrees.genre?.destroy?.();
    libTrees.genre = AppUI.components.Tree.create({
        container: wrap, storageKey: "personal-movie.tree-genre", draggable: true, searchable: true, searchPlaceholder: "Filter…",
        onDragStart: (node, event) => { if (node.kind !== "series") { event.preventDefault(); return; } event.dataTransfer.setData("application/x-pylon-movie-series", node.relative); },
        onDrop: (node, event) => { const source = event.dataTransfer.getData("application/x-pylon-movie-series"); if (node.kind === "genre" && source) moveSeries(source, node.genre); },
        onSelect: (node) => {
          if(node.path==='all'){selectCat('genre','all','All movies',null,false,{catalog:true});return;}
          const rest = node.path.slice(2), i = rest.indexOf("/sg:");
          i >= 0 ? selectCat("genre", "genre", rest.slice(0, i), rest.slice(i + 4),false,{catalog:!!node.catalog}) : selectCat("genre", "genre", rest, null,false,{catalog:!!node.catalog});
        },
      });
      libTrees.genre.setRoots(buildGenreNodes());
  }
  function mountGenreTab(host) {
    host.style.cssText += ";display:flex;flex-direction:column;height:100%";
    const bar = document.createElement("div");
    bar.className = "mv-lib-sortbar";
    bar.innerHTML = '<button class="mv-btn sm" id="mv-bulk" title="Label several subgenre folders as Series in one step">Bulk label…</button> <button class="mv-btn sm" id="mv-rescan" title="Rescan the library folders">↻ Rescan</button>';
    host.appendChild(bar);
    bar.querySelector("#mv-bulk").onclick = openBulkLabel;
    bar.querySelector("#mv-rescan").onclick = () => { treePromise = null; yearsPromise = null; post(API + "library_stats", { fresh: true }).catch(() => {}); refreshLibraryTree().then(() => loadFirst("genre")).catch(libraryError); };
    const wrap = document.createElement("div");
    wrap.style.cssText = "flex:1;min-height:0;overflow:auto";
    host.appendChild(wrap);genreWrap=wrap;
    loadTree().then(() => {
      renderGenreTree(wrap);syncContextTree("genre");
      if(!T("genre").cat&&state.libraryAvailable===false)void selectCat('genre','all','All movies',null,!!T('genre').selected,{catalog:true});
      else if (!T("genre").cat && state.genres.length) selectCat("genre", "genre", state.genres[0].name, null, !!T("genre").selected);
    }).catch((e) => { if(T("genre").catalogBrowse){renderGenreTree(wrap);syncContextTree("genre");}else wrap.innerHTML = `<div class="mv-empty" style="color:var(--error,#c0392b)">Library error: ${esc(e.message)}</div>`; });
  }

  // ── Sidebar: Director tab (filter without re-render, genre chips) ────────
  function mountDirectorTab(host) {
    host.style.cssText += ";display:flex;flex-direction:column;height:100%";
    host.innerHTML = '<div class="mv-lib-sortbar"><input class="mv-input" id="mv-dir-f" type="search" placeholder="Filter directors…"></div><div class="mv-dir-list" id="mv-dir-list" style="flex:1;min-height:0;overflow:auto;padding:6px"></div>';
    const list = host.querySelector("#mv-dir-list");
    loadTree().then(() => {
      const frag = document.createDocumentFragment();
      for (const name of state.directors) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "mv-dir"; b.dataset.name = name; b.dataset.k = name.toLowerCase();
        const gs = state.directorGenres[name] || [];
        b.innerHTML = `<span class="mv-dir-name">🎭 ${esc(name)}</span>` + (gs.length ? `<span class="mv-dir-chips">${gs.slice(0, 4).map((g) => `<span class="mv-badge">${esc(g)}</span>`).join("")}</span>` : "");
        frag.appendChild(b);
      }
      list.appendChild(frag);
      list.onclick = (e) => { const b = e.target.closest(".mv-dir"); if (b) selectCat("director", "director", b.dataset.name, null); };
      syncContextTree("director");
      const cur = T("director").cat; if (cur) list.querySelector(`.mv-dir[data-name="${CSS.escape(cur.name)}"]`)?.classList.add("on");
    }).catch((e) => { list.innerHTML = `<div class="mv-empty">${esc(e.message)}</div>`;syncContextTree("director"); });
    const f = host.querySelector("#mv-dir-f");
    f.oninput = U.debounce(() => {
      const q = f.value.trim().toLowerCase();
      for (const n of list.children) n.style.display = !q || n.dataset.k.includes(q) ? "" : "none";
    }, 250);
  }

  // ── Sidebar: Year tab (decade tree + heat-map) ───────────────────────────
  function mountYearTab(host) {
    host.style.cssText += ";display:flex;flex-direction:column;height:100%";
    const wrap=document.createElement('div');wrap.style.cssText='flex:1;min-height:0;overflow:auto';host.append(wrap);
    if(!T('year').cat)T('year').cat={type:'all',name:'All movies',subgenre:null};
    loadYears().then(res=>{
      libTrees.year=AppUI.components.Tree.create({container:wrap,storageKey:'personal-movie.tree-year',searchable:true,searchPlaceholder:'Filter years',
        onSelect:node=>{const p=node.path;if(p==='all')selectCat('year','all','All movies');else if(p.startsWith('y:'))selectCat('year','year',p.slice(2));else selectCat('year','decade',p.slice(4));}
      });
      const decades=[...state.yearGroups].sort((a,b)=>b.decade-a.decade).map(dg=>({
        name:`${dg.label}  (${dg.count})`,path:'dec:'+dg.decade,hasChildren:true,
        children:[...dg.years].sort((a,b)=>b.year-a.year).map(y=>({name:`${y.year}  (${y.count})`,path:'y:'+y.year,hasChildren:false}))
      }));
      libTrees.year.setRoots([{name:`All movies (${res.total??state.yearGroups.reduce((n,d)=>n+d.count,0)})`,path:'all',hasChildren:!!decades.length,children:decades}]);
      syncContextTree('year');
      const c=T('year').cat;try{libTrees.year.setActive(c.type==='all'?'all':c.type==='year'?'y:'+c.name:'dec:'+c.name);}catch(_){}
      if(state.active==='year'&&!T('year').items.length&&!T('year').loading)void loadFirst('year');
    }).catch(e=>{wrap.innerHTML=`<div class="mv-empty">${esc(e.message)}</div>`;});
  }

  // ── Sidebar: Catalog tab ─────────────────────────────────────────────────
  function mountCatalogTab(host) {
    const k = state.cat;
    host.innerHTML = '<div class="mv-sb">' +
      '<h3>Section</h3><div class="mv-nav">' +
        `<button class="mv-nav-btn${k.section === "Movie" ? " on" : ""}" data-sec="Movie"><span>🎬 Movies</span><span class="mv-cnt" data-cnt="Movie">${esc(k.counts.Movie)}</span></button>` +
      "</div>" +
      '<h3>Search</h3><input class="mv-input" id="mv-search" type="search" placeholder="Title, director, genre…">' +
      '<div id="mv-movie-filters"><h3>Filters</h3>' +
        '<label class="mv-field">Genre<select class="mv-input" id="mv-f-genre"><option value="">All genres</option></select></label>' +
        '<label class="mv-field">Min rating: <b id="mv-f-rating-v">any</b><input type="range" id="mv-f-rating" min="0" max="10" step="0.5" value="0"></label>' +
        '<label class="mv-field">Watched<select class="mv-input" id="mv-f-watched"><option value="all">All</option><option value="yes">Watched</option><option value="no">Not watched</option></select></label>' +
        '<label class="mv-field">Sort<select class="mv-input" id="mv-f-sort"><option value="title">Title</option><option value="year_desc">Newest</option><option value="year">Oldest</option><option value="rating">Rating</option></select></label>' +
      "</div>" +
      '<h3>Actions</h3>' +
      '<button class="mv-btn" id="mv-add-btn" style="width:100%">+ Add Record</button>' +
      '<button class="mv-btn" id="mv-audit-btn" style="width:100%">Match library ↔ catalog</button>' +
      '<button class="mv-btn" id="mv-poster-btn" style="width:100%">Fetch missing posters</button>' +
      '<button class="mv-btn" id="mv-import-btn" style="width:100%">Import legacy KB…</button>' +
    "</div>";
    const gsel = host.querySelector("#mv-f-genre");
    loadTree().then(() => { for (const g of state.genres) gsel.add(new Option(g.name, g.name)); gsel.value = k.genre; }).catch(() => {});
    host.querySelectorAll("[data-sec]").forEach((b) => b.onclick = () => {
      k.section = b.dataset.sec;
      T("catalog").selected=null;writeRoute();
      host.querySelectorAll("[data-sec]").forEach((x) => x.classList.toggle("on", x === b));
      host.querySelector("#mv-movie-filters").style.display = k.section === "Movie" ? "" : "none";
      renderFrame(); renderBody(); renderDetail();
      if (!T("catalog").items.length) loadFirst("catalog");
    });
    const search = host.querySelector("#mv-search");
    const go = U.debounce(() => { k.query = search.value.trim(); loadFirst("catalog"); }, 250);
    search.oninput = go;
    search.onkeydown = (e) => { if (e.key === "Enter") { go.cancel(); k.query = search.value.trim(); loadFirst("catalog"); } };
    const rating = host.querySelector("#mv-f-rating"), rv = host.querySelector("#mv-f-rating-v");
    const apply = U.debounce(() => loadFirst("catalog"), 250);
    rating.oninput = () => { k.rating = Number(rating.value); rv.textContent = k.rating ? "★ " + k.rating + "+" : "any"; apply(); };
    gsel.onchange = () => { k.genre = gsel.value; loadFirst("catalog"); };
    host.querySelector("#mv-f-watched").onchange = (e) => { k.watched = e.target.value; loadFirst("catalog"); };
    host.querySelector("#mv-f-sort").onchange = (e) => { k.sort = e.target.value; loadFirst("catalog"); };
    host.querySelector("#mv-add-btn").onclick = openAddDialog;
    host.querySelector("#mv-audit-btn").onclick = openAudit;
    host.querySelector("#mv-poster-btn").onclick = openPosterFetch;
    host.querySelector("#mv-import-btn").onclick = openImport;
    for(const selector of ['#mv-audit-btn','#mv-poster-btn'])host.querySelector(selector).disabled=state.libraryAvailable===false;
    post(API + "list", { section: "Movie", page: 1, page_size: 1 }).then((r) => { k.counts.Movie = Number(r.total || 0); const n = host.querySelector('[data-cnt="Movie"]'); if (n) n.textContent = k.counts.Movie; }).catch(() => {});
  }

  // ── Sidebar: Stats tab ───────────────────────────────────────────────────
  function mountStatsTab(host) {
    host.innerHTML = '<div class="mv-sb"><h3>Library statistics</h3><div class="mv-sub">Totals by genre and decade, derived from the scanned library.</div><button class="mv-btn" id="mv-stats-refresh" style="width:100%">↻ Refresh</button></div>';
    host.querySelector("#mv-stats-refresh").onclick = () => loadStats(true);
  }
  async function loadStats(fresh) {
    try { state.stats = await post(API + "library_stats", fresh ? { fresh: true } : {}); }
    catch (e) { state.stats = { error: e.message }; }
    if (state.active === "stats") renderBody();
  }

  // ── Main panel ───────────────────────────────────────────────────────────
  const seed = (it) => { const s = it.ko_title || it.en_title || "movie"; let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % 360; };

  function posterArt(it, cls, width) {
    const el = document.createElement("div");
    el.className = "mv-art p23 " + cls;
    const hue = seed(it);
    const lp = it.local_poster || "", sid = it.kb?.source_id || "";
    const url = it.kb?.poster || state.posterMap[`${it.year}:${it.ko_title}`] || "";
    el.dataset.lp = lp; el.dataset.url = url; el.dataset.sid = sid; el.dataset.w = String(width || 240);
    el.innerHTML = `<span class="mv-ph" style="background:linear-gradient(135deg,hsl(${hue},40%,22%),hsl(${(hue + 42) % 360},45%,14%))">🎬</span>` + (it.has_video ? '<span class="mv-vid-dot on mv-art-dot"></span>' : "");
    if (lp || url || sid) posters.observe(el);
    return el;
  }

  function visible() {
    const t = T(), items = t.items;
    if (state.active === "catalog") return items;
    if (!t.minRating && t.watched === "all") return items;
    return items.filter((x) => (!t.minRating || (x.kb?.rating ?? -1) >= t.minRating) && (t.watched === "all" || (t.watched === "yes") === !!x.kb?.watched));
  }
  const isSel = (it) => { const s=T().selected;return s&&((s.kb?.source_id&&s.kb.source_id===it.kb?.source_id)||keyOf(s)===keyOf(it)); };

  function rowHeight(colW) {
    if (state.libView === "list") return 82;
    if (state.libView === "detail") return 160;
    return Math.round((colW - 18) * 1.5) + 115;
  }

  function cardEl(it, i, colW) {
    const el = document.createElement("article");
    const v = state.libView, active = isSel(it) ? " active" : "";
    el.dataset.idx = i;
    const rating = it.kb?.rating != null ? `<span class="mv-badge star">★ ${esc(it.kb.rating)}</span>` : "";
    const watched = it.kb?.watched ? '<span class="mv-badge mv-badge-ok" title="Watched">✓</span>' : "";
    const sg = it.subgenre && !T().cat?.subgenre ? `<span class="mv-badge">${esc(it.subgenre)}</span>` : "";
    const gb = (state.active === "year" || state.active === "catalog" || state.active === "director") && it.genre ? `<span class="mv-badge">${esc(it.genre)}</span>` : "";
    const yb = it.year ? `<span class="mv-badge year">${esc(it.year)}</span>` : "";
    if (v === "list") {
      el.className = "mv-c2 mv-lib-row2" + active;
      el.appendChild(posterArt(it, "xs", 80));
      const rest = document.createElement("div");
      rest.className = "mv-row2-body";
      rest.innerHTML = yb + `<span class="mv-lib-row-title" title="${esc(it.ko_title)}">${esc(it.ko_title)}${it.en_title ? ` <span class="mv-lib-row-en">${esc(it.en_title)}</span>` : ""}</span>` + gb + sg + rating + watched +
        `<span class="mv-vid-dot${it.has_video ? " on" : ""}"></span>`;
      el.appendChild(rest);
    } else if (v === "detail") {
      el.className = "mv-c2 mv-lib-detail-card2" + active;
      el.appendChild(posterArt(it, "sm", 160));
      const ext = (it.video_files?.[0] || "").split(".").pop().toUpperCase();
      const body = document.createElement("div");
      body.className = "mv-lib-detail-body";
      body.innerHTML = `<div class="mv-c2-title" title="${esc(it.ko_title)}">${esc(it.ko_title)}</div>` + (it.en_title ? `<div class="mv-card-en">${esc(it.en_title)}</div>` : "") +
        `<div class="mv-chips">${yb}${sg}${gb}${rating}${watched}${it.has_video ? '<span class="mv-badge mv-badge-ok">● Video</span>' : (it._catalog ? "" : '<span class="mv-badge" style="opacity:.5">○ No file</span>')}</div>` +
        (ext ? `<div class="mv-mono" style="font-size:11px;color:var(--text-muted)">${esc(ext)}${it.subtitle_files?.length ? " · " + it.subtitle_files.length + " sub" : ""}</div>` : "");
      el.appendChild(body);
    } else {
      el.className = "mv-c2 mv-lib-cover-card2" + active;
      const wrap = document.createElement("div"); wrap.className = "mv-art-wrap";
      wrap.appendChild(posterArt(it, "thumb", 240));
      el.appendChild(wrap);
      const info = document.createElement("div");
      info.innerHTML = `<div class="mv-c2-title" title="${esc(it.ko_title)}">${esc(it.ko_title)}</div><div class="mv-card-en">${esc(it.en_title || " ")}</div><div class="mv-chips mv-chips-1">${yb}${gb || sg}${rating}${watched}</div>`;
      el.appendChild(info);
    }
    return el;
  }

  function breadcrumb() {
    if (state.active === "catalog") return "🎬 Catalog";
    const c = T().cat;
    if (!c) return { genre: "Genre", director: "Director", year: "Year" }[state.active] || "Library";
    if (c.type === "director") return c.name;
    if (c.type === "year") return String(c.name);
    if (c.type === "decade") return `${c.name}s`;
    return c.subgenre ? `${c.name} / ${c.subgenre}` : c.name;
  }

  function renderFrame() {
    if (!mainEl) return;
    vlist?.destroy(); vlist = null;
    const t = T(), showFilters = !["stats"].includes(state.active);
    const localFilters = showFilters && state.active !== "catalog";
    mainEl.innerHTML = '<div class="mv-main2">' +
      '<div class="mv-topbar2">' +
        '<div class="mv-titlebox"><h1 id="mv-title"></h1><div class="mv-sub" id="mv-sub"></div></div>' +
        '<input class="mv-input mv-global" id="mv-global" type="search" placeholder="🔎 Search genres, directors, library, catalog…" aria-label="Search everything">' +
        (localFilters ? `<input class="mv-input mv-localq" id="mv-q" type="search" placeholder="Filter this view…" aria-label="Filter this view">` +
          `<select class="mv-input mv-mini" id="mv-minr" aria-label="Minimum rating"><option value="0">★ any</option>${[2, 4, 6, 8].map((n) => `<option value="${n}">★ ${n}+</option>`).join("")}</select>` +
          '<select class="mv-input mv-mini" id="mv-wf" aria-label="Watched filter"><option value="all">All</option><option value="yes">Watched</option><option value="no">Unwatched</option></select>' : "") +
        (showFilters ? '<div class="mv-view-seg" role="group">' +
          ["grid:⊞ Grid", "list:☰ List", "detail:▤ Detail"].map((s) => { const [k, l] = s.split(":"); return `<button type="button" class="mv-btn sm${state.libView === k ? " primary" : ""}" data-libview="${k}">${l}</button>`; }).join("") + "</div>" : "") +
        '<button class="mv-btn sm" id="mv-previous" hidden>Previous movies</button>' +
        '<button class="mv-btn sm" id="mv-details-btn">Movie details</button>' +
      "</div>" +
      '<div class="mv-series-head" id="mv-series" hidden></div>' +
      '<div class="mv-scroll" id="mv-scroll"></div></div>';
    const g = mainEl.querySelector("#mv-global");
    g.value = state.global.query;
    g.oninput = U.debounce(() => runGlobalSearch(g.value.trim()), 250);
    const q = mainEl.querySelector("#mv-q");
    if (q) { q.value = t.query; q.oninput = U.debounce(() => { t.query = q.value.trim(); loadFirst(state.active); }, 250); }
    const mr = mainEl.querySelector("#mv-minr"), wf = mainEl.querySelector("#mv-wf");
    if (mr) { mr.value = String(t.minRating); mr.onchange = () => { t.minRating = Number(mr.value); refreshBody(state.active, true); ensureFill(); }; }
    if (wf) { wf.value = t.watched; wf.onchange = () => { t.watched = wf.value; refreshBody(state.active, true); ensureFill(); }; }
    mainEl.querySelectorAll("[data-libview]").forEach((b) => b.onclick = () => {
      state.libView = b.dataset.libview;
      try { localStorage.setItem("personal-movie.lib-view", state.libView); } catch (_) {}
      mainEl.querySelectorAll("[data-libview]").forEach((x) => x.classList.toggle("primary", x === b));
      if (vlist) { vlist.o.minCol = state.libView === "grid" ? 170 : 0; vlist.refresh(false); }
    });
    mainEl.querySelector("#mv-previous").onclick=loadPrevious;
    mainEl.querySelector("#mv-details-btn").onclick = openMovieDetails;
    mountSeriesHead();
  }

  function updateHeader() {
    if (!mainEl) return;
    const title = mainEl.querySelector("#mv-title"), sub = mainEl.querySelector("#mv-sub");
    if (!title) return;
    const status=mainEl.querySelector('#mv-library-status');if(status)status.hidden=state.libraryAvailable!==false;
    const t = T();
    const previous=mainEl.querySelector("#mv-previous");if(previous){previous.hidden=!(t.firstPage>1)||state.active==="stats";previous.disabled=!!t.loading;}
    if (state.active === "stats") { title.textContent = "📊 Stats"; sub.textContent = "Library overview"; return; }
    const shown = visible().length;
    title.innerHTML = `${esc(breadcrumb())} <span class="mv-count">(${t.total || shown})</span>`;
    const withVideo = t.items.filter((x) => x.has_video).length;
    sub.textContent = t.loading ? "Loading…" : (state.active === "catalog" || state.active === "year" || t.catalogBrowse) ? `${t.items.length} of ${t.total} loaded${state.active === "year" ? " · Newest first" : ""}` : `${withVideo} with video · ${t.items.length - withVideo} missing${t.hasMore ? " · more loading on scroll" : ""}`;
    if(state.libraryAvailable===false&&['genre','director'].includes(state.active))sub.textContent=`${t.items.length} of ${t.total} saved movies loaded · Local files not verified`;
  }

  function saveScroll() { const sc = mainEl?.querySelector("#mv-scroll"); if (sc && vlist) T().scrollTop = sc.scrollTop; }

  function renderBody() {
    if (!mainEl) return;
    let notice=mainEl.querySelector('#mv-library-status');
    if(!notice&&mainEl.querySelector('.mv-topbar2')){notice=document.createElement('p');notice.id='mv-library-status';notice.className='mv-sub';notice.setAttribute('role','status');notice.style.padding='0 16px';mainEl.querySelector('.mv-topbar2').after(notice);}
    if(notice){notice.hidden=state.libraryAvailable!==false;notice.textContent='Media drive unavailable — browsing saved metadata. Reconnect the drive and use Rescan to check local files.';}
    const sc = mainEl.querySelector("#mv-scroll");
    if (!sc) return;
    vlist?.destroy(); vlist = null;
    updateHeader();
    if (state.global.results) return renderSearchResults(sc);
    if (state.active === "stats") return renderStats(sc);
    const t = T();
    if (t.error) { sc.innerHTML = `<div class="mv-empty" style="color:var(--error,#c0392b)">Library error: ${esc(t.error)}</div>`; return; }
    if (!t.items.length) {
      sc.innerHTML = `<div class="mv-empty">${t.loading ? "Loading…" : (state.active !== "catalog" && !t.cat && !t.query) ? "Select an entry in the sidebar." : "Nothing here."}</div>`;
      return;
    }
    vlist = new U.VList(sc, {
      minCol: state.libView === "grid" ? 170 : 0, gap: 12, rowHeight,
      count: () => visible().length,
      render: (i, w) => cardEl(visible()[i], i, w),
      onNearEnd: () => { const tt = T(); if (tt.hasMore && !tt.loading) loadPage(state.active, tt.page + 1); },
    });
    sc.onclick = (e) => {
      const c = e.target.closest("[data-idx]"); if (!c) return;
      const it = visible()[+c.dataset.idx]; if (it) selectItem(it);
    };
    let hoverTimer = 0;
    sc.onmouseover = (e) => {
      const c = e.target.closest("[data-idx]"); clearTimeout(hoverTimer); if (!c) return;
      const it = visible()[+c.dataset.idx]; const sid = it?.kb?.source_id;
      if (sid) hoverTimer = setTimeout(() => getDetail(sid).catch(() => {}), 300);
    };
    sc.scrollTop = t.scrollTop || 0;
    vlist.draw(true);
  }
  function refreshBody(id, reset) {
    if (state.active !== id || !mainEl || state.global.results) return;
    updateHeader();
    if (!vlist) { renderBody(); return; }
    if (!visible().length && !T().items.length) { renderBody(); return; }
    vlist.refresh(!!reset);
    mountSeriesHead();
  }
  // Keep paging while client-side filters hide everything currently loaded.
  function ensureFill() {
    const t = T();
    if (state.active === "catalog" || !t.hasMore || t.loading) return;
    if (visible().length < 30) loadPage(state.active, t.page + 1);
  }


  function syncContextTree(tab=state.active) {
    const t=T(tab),c=t.cat;if(!c&&tab!=='catalog')return;
    if(tab==='genre'){
      if(t.catalogBrowse&&!state.genres.some(g=>g.name===c.name)){
        relatedGenres.set(c.name,{name:c.name+' (catalog)',path:c.type==='all'?'all':'g:'+c.name,kind:'catalog',catalog:true,hasChildren:false});
        if(genreWrap)renderGenreTree(genreWrap);
      }
      const path=c.type==='all'?'all':c.subgenre?'g:'+c.name+'/sg:'+c.subgenre:'g:'+c.name;
      try{libTrees.genre?.setFilter('');libTrees.genre?.expandTo(path);libTrees.genre?.setActive(path);}catch(_){}
    }else if(tab==='year'){
      try{
        libTrees.year?.setFilter('');
        if(c.type!=='all')libTrees.year?.expandTo('all',{includeSelf:true});
        if(c.type==='year')libTrees.year?.expandTo('dec:'+Math.floor(Number(c.name)/10)*10,{includeSelf:true});
        libTrees.year?.setActive(c.type==='all'?'all':c.type==='year'?'y:'+c.name:'dec:'+c.name);
      }catch(_){}
    }else if(tab==='director'){
      const list=document.querySelector('#mv-dir-list');if(!list)return;
      const filter=document.querySelector('#mv-dir-f');if(filter)filter.value='';
      const seen=new Set();for(const b of list.querySelectorAll('.mv-dir')){if(seen.has(b.dataset.name))b.remove();else seen.add(b.dataset.name);}
      let selected=[...list.querySelectorAll('.mv-dir')].find(b=>b.dataset.name===c.name);
      if(t.catalogBrowse&&!selected){selected=document.createElement('button');selected.type='button';selected.className='mv-dir';selected.dataset.name=c.name;selected.dataset.k=c.name.toLowerCase();selected.textContent=c.name;list.append(selected);}
      for(const b of list.querySelectorAll('.mv-dir')){b.style.display='';b.classList.toggle('on',b===selected);}
      if(selected&&t.catalogBrowse){selected.onclick=event=>{event.stopPropagation();selectCat('director',c.type,c.name,null,false,{catalog:true});};selected.scrollIntoView({block:'nearest'});}
    }else if(tab==='catalog'){
      for(const [selector,value] of [['#mv-search',state.cat.query],['#mv-f-genre',state.cat.genre],['#mv-f-rating',String(state.cat.rating)],['#mv-f-watched',state.cat.watched]]){const field=document.querySelector(selector);if(field)field.value=value;}
      const label=document.querySelector('#mv-f-rating-v');if(label)label.textContent='any';
      document.querySelectorAll('#app-left [data-sec]').forEach(b=>b.classList.toggle('on',b.dataset.sec==='Movie'));
      const filters=document.querySelector('#mv-movie-filters');if(filters)filters.style.display='';
    }
  }
  function focusSelectedCard() {
    const selected=T().selected;if(!selected)return;
    const sid=selected.kb?.source_id||selected.source_id;
    const index=visible().findIndex(item=>sid?(item.kb?.source_id||item.source_id)===sid:keyOf(item)===keyOf(selected));
    if(index>=0){vlist?.scrollToIndex(index);vlist?.draw();}
  }
  let similarNavigation=0;
  async function navigateSimilar(item) {
    const navigation=++similarNavigation,tab=state.active,started=routeEpoch,sid=item.kb?.source_id;
    try{
      const rec=await getDetail(sid);
      if(navigation!==similarNavigation||started!==routeEpoch||tab!==state.active)return;
      const sum={...rec.summary,source_id:sid},target=rec.local?{...rec.local,kb:mapCatalog(sum).kb}:mapCatalog(sum),t=T(tab);
      const genres=sum.genres||item.kb?.genres||[],directors=sum.directors||item.kb?.directors||[];
      state.global.results=null;state.global.query='';t.query='';t.minRating=0;t.watched='all';t.catalogBrowse=false;
      if(tab==='genre'){
        const genre=rec.local?.genre||genres.find(name=>state.genres.some(g=>g.name===name))||genres[0];
        t.cat=genre?{type:'genre',name:genre,subgenre:rec.local?.subgenre||null}:{type:'all',name:'All movies',subgenre:null};t.catalogBrowse=!rec.local;
      }else if(tab==='director'){
        const director=directors.includes(t.cat?.name)?t.cat.name:directors[0];
        t.cat=director?{type:'director',name:director,subgenre:null}:{type:'all',name:'All movies',subgenre:null};t.catalogBrowse=true;
      }else if(tab==='year'){
        t.cat=sum.year?{type:'year',name:String(sum.year),subgenre:null}:{type:'all',name:'All movies',subgenre:null};
      }else if(tab==='catalog'){
        Object.assign(state.cat,{section:'Movie',query:'',genre:'',rating:0,watched:'all'});
      }else return;
      t.selected=(tab==='genre'&&!t.catalogBrowse)?target:mapCatalog(sum);t.anchor=sid;t.anchorPath=tab==='genre'&&!t.catalogBrowse?rec.local.path:null;
      renderFrame();syncContextTree(tab);writeRoute();let expected=routeEpoch;void renderDetail();
      await loadFirst(tab);
      if(navigation!==similarNavigation||expected!==routeEpoch||tab!==state.active)return;
      if(tab==='genre'&&!t.catalogBrowse&&!t.items.some(row=>row.kb?.source_id===sid)){
        t.catalogBrowse=true;t.anchor=sid;t.anchorPath=null;t.cat=genres[0]?{type:'genre',name:genres[0],subgenre:null}:{type:'all',name:'All movies',subgenre:null};
        renderFrame();syncContextTree(tab);writeRoute(true);expected=routeEpoch;await loadFirst(tab);
        if(navigation!==similarNavigation||expected!==routeEpoch||tab!==state.active)return;
      }
      focusSelectedCard();syncContextTree(tab);
    }catch(error){if(navigation===similarNavigation&&tab===state.active)libraryError(error);}
  }
  async function loadPrevious() {
    const id=state.active,t=T(id);if(t.loading||!(t.firstPage>1))return;
    const seq=++t.seq;t.loading=true;updateHeader();
    try{
      const [url,args]=pageArgs(id,t.firstPage-1),res=await post(url,args);if(seq!==t.seq)return;
      const rows=(id==='catalog'||id==='year'||t.catalogBrowse)?(res.items||[]).map(mapCatalog):(res.items||[]),known=new Set(t.items.map(keyOf));
      t.items=rows.filter(row=>!known.has(keyOf(row))).concat(t.items);t.firstPage=Number(res.page||t.firstPage-1);t.total=res.total;t.scrollTop=0;
    }catch(error){if(seq===t.seq)libraryError(error);}
    finally{if(seq===t.seq){t.loading=false;if(state.active===id)renderBody();}}
  }

  function selectItem(it) {
    T().selected = it;
    writeRoute();
    mainEl.querySelectorAll(".mv-c2.active").forEach((n) => n.classList.remove("active"));
    const idx = visible().indexOf(it);
    mainEl.querySelector(`[data-idx="${idx}"]`)?.classList.add("active");
    renderDetail();
  }

  // ── Series header ────────────────────────────────────────────────────────
  function mountSeriesHead() {
    const host = mainEl?.querySelector("#mv-series");
    if (!host) return;
    const t = T(), cat = t.cat;
    if (state.libraryAvailable===false || state.active !== "genre" || !cat || cat.type !== "genre" || !cat.subgenre) { host.hidden = true; host.replaceChildren(); return; }
    const genre = state.genres.find((g) => g.name === cat.name), relative = cat.name + "/" + cat.subgenre;
    const kind = genre?.groups?.find((g) => g.name === cat.subgenre)?.kind;
    const years = t.items.map((x) => x.year).filter(Boolean);
    const range = years.length ? `${Math.min(...years)}–${Math.max(...years)}${t.hasMore ? "+" : ""}` : "";
    host.hidden = false;
    host.replaceChildren();
    const info = document.createElement("div");
    info.className = "mv-series-info";
    info.innerHTML = `<span class="mv-drag-handle" title="${kind === "series" ? "Drag this series onto another genre in the sidebar" : ""}">${kind === "series" ? "⠿" : "▸"}</span><b>${esc(cat.subgenre)}</b>` +
      `<span class="mv-badge">${kind === "series" ? "Series" : kind === "subgenre" ? "Subgenre" : "Group"}</span><span class="mv-sub">${t.total || t.items.length} films${range ? " · " + range : ""}</span>`;
    host.appendChild(info);
    const controls = document.createElement("div");
    controls.className = "mv-chips"; controls.dataset.groupControls = "";
    const change = document.createElement("button");
    change.className = "mv-btn sm"; change.textContent = kind === "series" ? "Label as Subgenre" : "Label as Series";
    change.disabled = !kind;
    change.onclick = () => labelGroup(relative, kind === "series" ? "subgenre" : "series");
    controls.append(change);
    if (kind === "series") {
      const target = document.createElement("select");
      target.className = "mv-input"; target.setAttribute("aria-label", "Move series to genre"); target.style.width = "auto";
      for (const g of state.genres) if (g.name !== cat.name) target.add(new Option(g.name, g.name));
      const move = document.createElement("button");
      move.className = "mv-btn sm"; move.textContent = "Move series"; move.disabled = !target.options.length;
      move.onclick = () => moveSeries(relative, target.value);
      controls.append(target, move);
    }
    host.appendChild(controls);
  }

  // ── Stats ────────────────────────────────────────────────────────────────
  function renderStats(sc) {
    const s = state.stats;
    if (!s) { sc.innerHTML = '<div class="mv-empty">Loading…</div>'; loadStats(false); return; }
    if (s.error) { sc.innerHTML = `<div class="mv-empty">${esc(s.error)}</div>`; return; }
    const maxG = Math.max(1, ...s.by_genre.map((g) => g.count)), tot = Math.max(1, s.total);
    const hue = (i) => (i * 37) % 360;
    sc.innerHTML = '<div class="mv-stats">' +
      `<div class="mv-stat-cards"><div class="mv-stat"><b>${s.total}</b><span>films</span></div><div class="mv-stat"><b>${s.with_video==null?"Not verified":s.with_video}</b><span>${s.with_video==null?"local files":"with video"}</span></div><div class="mv-stat"><b>${s.by_genre.length}</b><span>genres</span></div><div class="mv-stat"><b>${s.director_count}</b><span>directors</span></div></div>` +
      '<h3>Decade distribution</h3><div class="mv-decbar">' + s.by_decade.map((d, i) => `<i style="flex:${d.count};background:hsl(${hue(i)},55%,48%)" title="${esc(d.label)}: ${d.count}"><span>${esc(d.label)}</span></i>`).join("") + "</div>" +
      '<div class="mv-declegend">' + s.by_decade.map((d, i) => `<span><i style="background:hsl(${hue(i)},55%,48%)"></i>${esc(d.label)} ${d.count} (${Math.round(d.count * 100 / tot)}%)</span>`).join("") + "</div>" +
      '<h3>By genre</h3>' + s.by_genre.map((g) => `<div class="mv-barrow"><span>${esc(g.genre)}</span><span class="mv-bar"><i style="width:${Math.round(g.count / maxG * 100)}%"></i></span><span class="mv-cnt">${g.count}</span></div>`).join("") +
      '<h3>Most represented directors</h3>' + (s.top_directors.length ? s.top_directors.map((d, i) => `<div class="mv-barrow"><span>${i === 0 ? "🏆 " : ""}${esc(d.director)}</span><span class="mv-bar"><i style="width:${Math.round(d.count / s.top_directors[0].count * 100)}%"></i></span><span class="mv-cnt">${d.count}</span></div>`).join("") : '<div class="mv-sub">No director folders.</div>') +
      "</div>";
  }

  // ── Global (cross-tab) search ────────────────────────────────────────────
  async function runGlobalSearch(q) {
    state.global.query = q;
    const seq = ++state.global.seq;
    if (!q) { state.global.results = null; renderBody(); return; }
    try {
      const res = await post(API + "search_all", { query: q, limit: 30 });
      if (seq !== state.global.seq) return;
      state.global.results = res.results || [];
    } catch (e) { if (seq !== state.global.seq) return; state.global.results = [{ source: "error", label: e.message }]; }
    renderBody();
  }
  function renderSearchResults(sc) {
    const rs = state.global.results;
    const badge = { genre: "Genre", director: "Director", library: "Library", catalog: "Catalog", error: "Error" };
    sc.innerHTML = rs.length ? '<div class="mv-results">' + rs.map((r, i) => {
      const it = r.item || (r.record ? mapCatalog(r.record) : null);
      const meta = it ? `<span class="mv-badge year">${esc(it.year || "")}</span>` : "";
      return `<button type="button" class="mv-result" data-i="${i}"><span class="mv-badge src-${r.source}">${badge[r.source] || r.source}</span>${meta}<span class="mv-result-label">${esc(r.label)}</span></button>`;
    }).join("") + "</div>" : '<div class="mv-empty">No results.</div>';
    sc.onclick = (e) => {
      const b = e.target.closest(".mv-result"); if (!b) return;
      const r = rs[+b.dataset.i]; if (!r) return;
      state.global.results = null; state.global.query = "";
      const gi = mainEl.querySelector("#mv-global"); if (gi) gi.value = "";
      if (r.source === "genre") { gotoTab("genre"); selectCat("genre", "genre", r.genre); }
      else if (r.source === "director") { gotoTab("director"); selectCat("director", "director", r.director); }
      else if (r.source === "library") { T("genre").selected = r.item; gotoTab("genre"); selectCat("genre", "genre", r.item.genre, r.item.subgenre || null, true).then(() => { selectItem(r.item); }); }
      else if (r.source === "catalog") { state.cat.section = "Movie"; state.cat.query = r.record.title_ko || r.record.title; T("catalog").selected = mapCatalog(r.record); gotoTab("catalog"); loadFirst("catalog"); selectItem(T("catalog").selected); }
      else renderBody();
    };
  }

  // ── Detail pane ──────────────────────────────────────────────────────────
  let detailEpoch = 0, detailsDialog = null, movieMediaEpoch = 0;
  function getDetail(sid) {
    let p = detailCache.get(sid);
    if (!p) { p = post(API + "catalog_get", { source_id: sid }); detailCache.set(sid, p); p.catch(() => detailCache.delete(sid)); }
    return p;
  }
  const chips = (arr, cls = "") => (arr || []).map((x) => `<span class="mv-badge ${cls}">${esc(typeof x==='object'?(x.name||x.title||''):x)}</span>`).join("");

  function mountMovieMedia(host, media) {
    if (!host || !media) return;
    const images = (media.images || []).filter((value) => { try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password; } catch (_) { return false; } });
    const section = document.createElement("section"); section.className = "mv-media-gallery"; section.setAttribute("aria-label", "Movie poster and stills");
    if (images.length) {
      let selected = 0; const figure = document.createElement("figure"); figure.style.margin = "0";
      const image = document.createElement("img"); image.alt = "Movie poster or still"; image.loading = "lazy"; image.style.cssText = "max-width:100%;max-height:340px;object-fit:contain";
      const caption = document.createElement("figcaption"), actions = document.createElement("div"); actions.className = "mv-chips";
      const previous = document.createElement("button"), next = document.createElement("button");
      for (const button of [previous, next]) button.className = "mv-btn sm";
      previous.textContent = "Previous image"; next.textContent = "Next image"; previous.setAttribute("aria-label", "Previous movie image"); next.setAttribute("aria-label", "Next movie image");
      const show = () => { image.src = images[selected]; caption.textContent = "Image " + (selected + 1) + " of " + images.length; previous.disabled = selected === 0; next.disabled = selected === images.length - 1; };
      previous.onclick = () => { if (selected > 0) { selected--; show(); } }; next.onclick = () => { if (selected + 1 < images.length) { selected++; show(); } };
      figure.append(image, caption); actions.append(previous, next); section.append(figure, actions); show();
    }
    if (/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}$/.test(media.trailer_embed || "")) {
      const button = document.createElement("button"); button.className = "mv-btn"; button.textContent = "Load trailer";
      button.onclick = () => { const frame = document.createElement("iframe"); frame.title = "Movie trailer"; frame.src = media.trailer_embed; frame.loading = "lazy"; frame.allow = "encrypted-media; fullscreen; picture-in-picture"; frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation"); frame.referrerPolicy = "strict-origin-when-cross-origin"; frame.style.cssText = "width:100%;height:220px;border:0"; button.replaceWith(frame); };
      section.append(button);
    }
    if (section.childElementCount) host.append(section);
  }
  function openMovieDetails() {
    if (detailsDialog || !detailEl) return;
    const original = detailEl, body = document.createElement("div");
    body.append(...original.childNodes); detailEl = body; detailsDialog = new AbortController();
    AppUIDialog.show({ title: "Movie details", body, signal: detailsDialog.signal, buttons: [{ text: "Close" }], onClose: () => { detailsDialog = null; original.replaceChildren(...body.childNodes); detailEl = original; } });
  }
  window.addEventListener("pagehide", () => detailsDialog?.abort(), { once: true });

  function synopsisOf(d) {
    if (!d) return "";
    const s = d.synopsis;
    const txt = (s && typeof s === "object") ? (s.ko || s.en || "") : (s || "");
    return String(txt || d.synopsisKo || d.synopsisEn || d.bodyMarkdown || "").replace(/^##\s*Synopsis\s*/i, "").trim();
  }

  async function renderDetail() {
    if (!detailEl) return;
    const epoch = ++detailEpoch;
    const it = T().selected;
    if (!it) { detailEl.innerHTML = '<div class="mv-detail"><div class="mv-empty">Select a movie to see details.</div></div>'; return; }
    const sid = it.kb?.source_id || "";
    const draw = (rec, loading) => {
      if (epoch !== detailEpoch || !detailEl) return;
      const d = rec?.data || {}, sum = rec?.summary || {};
      const local = it.path ? it : (rec?.local || null);
      const title = d.titleKo || sum.title_ko || it.ko_title, en = d.titleOrg || d.titleEn || sum.title_org || it.en_title;
      const directors = Array.isArray(d.directors) ? d.directors : (sum.directors || it.kb?.directors || []);
      const genres = Array.isArray(d.genres) ? d.genres : (sum.genres || it.kb?.genres || []);
      const cast = Array.isArray(d.cast) ? d.cast : (Array.isArray(d.metadata?.cast)?d.metadata.cast:[]);
      const rating = d.rating ?? sum.rating ?? it.kb?.rating;
      const syn = synopsisOf(d) || sum.synopsis || "";
      const watched = rec ? rec.watched : !!it.kb?.watched;
      const folder=rec?.folder||{path:local?.path||null,available:!!local,status:local?'available':loading?'loading':'unlinked'};
      const folderStatus=folder.available?'Folder available':({loading:'Loading folder information…',library_unavailable:'Library drive/folder unavailable — saved path; movie files are not verified.',missing:'Saved folder is currently missing.',invalid:'No valid movie folder is linked.',unlinked:'No movie folder is linked.'}[folder.status]||'Folder unavailable');
      const video = local?.video_files?.[0] ? local.path + "/" + local.video_files[0] : "";
      detailEl.innerHTML = '<div class="mv-detail">' +
        '<div class="mv-detail-poster"></div>' +
        `<div><h2>${esc(title)}</h2>${en && en !== title ? `<div class="mv-detail-sub" style="margin-top:3px">${esc(en)}</div>` : ""}</div>` +
        `<div class="mv-chips">${(d.year || it.year) ? `<span class="mv-badge year">${esc(d.year || it.year)}</span>` : ""}${rating != null ? `<span class="mv-badge star">★ ${esc(rating)}</span>` : ""}${chips(genres)}${watched ? '<span class="mv-badge mv-badge-ok">✓ Watched</span>' : ""}</div>` +
        `<div class="mv-action-row">${video&&folder.available ? `<button class="mv-action-btn play" data-action="play" data-path="${esc(video)}">Play</button>` : '<button class="mv-action-btn" disabled>Play</button>'}<button class="mv-action-btn" data-action="open_folder" data-path="${esc(folder.path||'')}"${folder.available?'':' disabled'} title="${esc(folderStatus)}">Open folder</button>${sid ? `<button class="mv-action-btn" id="mv-watch">${watched ? "✓ Watched" : "○ Mark watched"}</button>` : ""}</div>` +
        `<section id="mv-folder-section"><div class="mv-sec-lbl">Movie folder</div>${folder.path?`<div id="mv-folder-path" class="mv-box mv-mono" style="font-size:12px;word-break:break-all;user-select:text">${esc(folder.path)}</div><button type="button" class="mv-btn sm" id="mv-copy-folder-path" data-path="${esc(folder.path)}">Copy path</button>`:''}<div id="mv-folder-status" class="mv-sub" role="status">${esc(folderStatus)}</div></section>` +
        (!sid && it.path ? '<div class="mv-box">No catalog record matches this folder. <button class="mv-btn sm" id="mv-stub" style="margin-top:6px">Create stub record</button></div>' : "") +
        (directors.length ? `<div><div class="mv-sec-lbl">Director</div><div class="mv-chips">${directors.map((x) => `<button type="button" class="mv-badge mv-link" data-director="${esc(x)}">${esc(x)}</button>`).join("")}</div></div>` : "") +
        (cast.length ? `<div><div class="mv-sec-lbl">Cast</div><div class="mv-chips">${chips(cast.slice(0, 12))}${cast.length > 12 ? `<span class="mv-badge">+${cast.length - 12}</span>` : ""}</div></div>` : "") +
        (syn ? `<div><div class="mv-sec-lbl">Synopsis</div><div class="mv-box">${esc(syn)}</div></div>` : (loading ? '<div class="mv-sub">Loading details…</div>' : "")) +
        (rec?.similar?.length ? '<div><div class="mv-sec-lbl">Similar films</div><div class="mv-similar"></div></div>' : "") +
        (local&&folder.available ? `<div><div class="mv-sec-lbl">Movie and subtitle files</div>${pairedFiles(local)}</div>` : "") +
        (sid ? `<div><div class="mv-sec-lbl">Record</div><div class="mv-detail-sub mv-mono">${esc(sid)}</div></div>` : "") +
        ((d.source || d.sourceUrl) && /^https?:/.test(d.source || d.sourceUrl) ? `<a class="mv-btn primary" style="text-align:center;text-decoration:none" target="_blank" rel="noopener noreferrer" href="${esc(d.source || d.sourceUrl)}">Open Source Page ↗</a>` : "") +
        "</div>";
      const big = posterArt({ ...it, local_poster: local?.local_poster || it.local_poster, kb: { ...(it.kb || {}), source_id: sid, poster: d.poster || it.kb?.poster } }, "big", 480);
      detailEl.querySelector(".mv-detail-poster").appendChild(big);
      posters.loadNow(big);
      wireDetail(it, sid, rec, local);
    };
    draw(null, !!sid);
    if (!sid) return;
    try {
      const rec = await getDetail(sid);
      if(epoch!==detailEpoch)return;
      draw(rec, false);
      const vis = await post(API + "vis_node", { path: "Movie/" + encodeURIComponent(sid) }).catch(() => null);
      if (epoch === detailEpoch) mountMovieMedia(detailEl.querySelector(".mv-detail"), vis?.attributes?.media);
    } catch (e) {
      if (epoch === detailEpoch) detailEl.querySelector(".mv-detail")?.insertAdjacentHTML("beforeend", `<div class="mv-sub">Could not load record: ${esc(e.message)}</div>`);
    }
  }



  function pairedFiles(local) {
    const videos=local.video_files||[],subtitles=local.subtitle_files||[],used=new Set();
    const stem=name=>name.replace(/\.[^.]+$/,'').toLowerCase();
    let html='';
    for(const video of videos){
      const base=stem(video),matches=subtitles.filter(sub=>{
        const name=stem(sub);if(name!==base&&!name.startsWith(base+'.'))return false;
        return !videos.some(other=>stem(other).length>base.length&&(name===stem(other)||name.startsWith(stem(other)+'.')));
      });
      for(const name of matches)used.add(name);
      html+='<div class="mv-box" style="margin-top:6px"><div class="mv-file-entry video">'+esc(video)+' <button class="mv-btn sm" data-action="play" data-path="'+esc(local.path+'/'+video)+'">Play</button></div>'+matches.map(name=>'<div class="mv-file-entry sub">'+esc(name)+'</div>').join('')+'</div>';
    }
    const unmatched=subtitles.filter(name=>!used.has(name));
    if(unmatched.length)html+='<div class="mv-sub" style="margin-top:8px">Unpaired subtitles</div>'+unmatched.map(name=>'<div class="mv-file-entry sub">'+esc(name)+'</div>').join('');
    return html;
  }
  async function openSubtitlePairs(it,sid,local) {
    const body=document.createElement('div');body.innerHTML='<p>Pair each subtitle with its movie. The subtitle keeps its extension and uses the movie filename. Optional track suffixes keep multiple languages separate.</p><div id="mv-pair-folder" class="mv-box mv-mono" style="word-break:break-all;margin-bottom:8px"></div><div id="mv-pair-rows" style="max-height:45vh;overflow:auto"></div><p id="mv-pair-status" role="status">Loading files…</p><button class="mv-btn primary" id="mv-pair-preview" type="button" disabled>Preview renames</button><div id="mv-pair-plan" class="mv-box" style="white-space:pre-wrap;max-height:30vh;overflow:auto;margin-top:8px" hidden></div><button class="mv-btn primary" id="mv-pair-apply" type="button" hidden>Apply subtitle renames</button>';
    body.querySelector('#mv-pair-folder').textContent=local.path;
    AppUIDialog.show({title:'Pair subtitles with movie files',body,buttons:[{text:'Close'}]});
    const status=body.querySelector('#mv-pair-status'),rows=body.querySelector('#mv-pair-rows'),preview=body.querySelector('#mv-pair-preview'),apply=body.querySelector('#mv-pair-apply'),output=body.querySelector('#mv-pair-plan');let listing=null,plan=null;
    const changed=()=>{plan=null;apply.hidden=true;output.hidden=true;status.textContent='Preview the selected pairs before applying.';};
    const busy=value=>{for(const field of body.querySelectorAll('select,input,button'))field.disabled=value;};
    function fill(data){
      listing=data;rows.replaceChildren();
      for(const pair of data.pairs){
        const row=document.createElement('div');row.className='mv-box';row.style.marginBottom='8px';row.dataset.subtitle=pair.subtitle;
        const name=document.createElement('div');name.className='mv-mono';name.style.wordBreak='break-all';name.textContent=pair.subtitle;
        const label=document.createElement('label');label.className='mv-field';label.textContent='Movie file';const select=document.createElement('select');select.className='mv-input';select.setAttribute('aria-label','Movie for '+pair.subtitle);select.append(new Option('Leave unpaired',''));
        for(const video of data.videos)select.append(new Option(video,video));select.value=pair.video||'';select.onchange=changed;label.append(select);
        const tag=document.createElement('label');tag.className='mv-field';tag.textContent='Track suffix (optional)';const input=document.createElement('input');input.className='mv-input';input.maxLength=64;input.placeholder='en, ko, forced…';input.setAttribute('aria-label','Track suffix for '+pair.subtitle);input.value=pair.track||'';input.oninput=changed;tag.append(input);row.append(name,label,tag);rows.append(row);
      }
      status.textContent=data.pending_journal?'An interrupted subtitle rename needs review (journal '+data.pending_journal.id+').':!data.videos.length?'No supported movie files in this folder.':!data.pairs.length?'No supported subtitle files in this folder.':'Choose the matching movie for each subtitle. Ambiguous pairs are left unselected.';
      preview.disabled=!!data.pending_journal||!data.pairs.length||!data.videos.length;
    }
    preview.onclick=async()=>{
      const pairs=[...rows.children].filter(row=>row.querySelector('select').value).map(row=>({subtitle:row.dataset.subtitle,video:row.querySelector('select').value,track:row.querySelector('input').value.trim()}));
      if(!pairs.length){status.textContent='Choose a movie for at least one subtitle.';return;}
      busy(true);plan=null;apply.hidden=true;output.hidden=true;status.textContent='Preparing rename preview…';
      try{
        const result=await AppUIApi.runJob('personal/movie','subtitle_rename_plan',{path:local.path,pairs},{timeout:180,label:'Preview subtitle pairs'});
        if(!result.ok)throw new Error(result.error||'Subtitle preview failed');
        plan={args:{path:local.path,pairs},result};output.textContent=result.pairs.map(row=>row.changed?row.subtitle+' → '+row.target:row.subtitle+' (already paired)').join('\n');output.hidden=false;apply.hidden=!result.renames.length;status.textContent=result.renames.length+' subtitle file(s) to rename; '+result.unchanged+' already paired.';
      }catch(error){status.textContent=error.message;}finally{busy(false);}
    };
    apply.onclick=async()=>{
      if(!plan||!await AppUIDialog.confirmAsync(local.path+'\n\n'+output.textContent,{title:'Confirm subtitle renames'}))return;
      busy(true);status.textContent='Renaming subtitles…';
      try{
        const result=await AppUIApi.runJob('personal/movie','subtitle_rename_apply',{...plan.args,plan_token:plan.result.plan_token,confirm:true},{timeout:180,label:'Rename paired subtitles'});
        if(!result.ok)throw new Error((result.error||'Subtitle rename failed')+(result.rolled_back?' Changes were rolled back.':result.needs_review?' Review journal '+result.journal_id+' before retrying.':''));
        let updated,refreshUnavailable=false;
        try{updated=await post(API+'subtitle_pairs',{path:local.path});}
        catch(_){
          refreshUnavailable=true;const assignments=new Map(plan.result.pairs.map(row=>[row.subtitle,row]));
          updated={...listing,pairs:listing.pairs.map(row=>{const assigned=assignments.get(row.subtitle);return assigned?{...row,subtitle:assigned.target,video:assigned.video,track:assigned.track,already_paired:true}:row;})};
        }
        local.subtitle_files=updated.pairs.map(row=>row.subtitle);
        for(const tab of Object.values(state.tabs))for(const movie of tab.items)if(movie.path===local.path)movie.subtitle_files=[...local.subtitle_files];
        if(sid)detailCache.delete(sid);fill(updated);plan=null;apply.hidden=true;output.hidden=true;status.textContent='Renamed '+result.renamed+' subtitle file(s). Movie files are unchanged.'+(refreshUnavailable?' Folder refresh is unavailable; reconnect the drive and refresh.':'');
        if(T().selected===it||(sid&&T().selected?.kb?.source_id===sid))void renderDetail();vlist?.refresh(false);
      }catch(error){status.textContent=error.message;plan=null;apply.hidden=true;}finally{busy(false);}
    };
    try{fill(await post(API+'subtitle_pairs',{path:local.path}));}catch(error){status.textContent=error.message;}
  }

  function openMetadata(it,sid,rec) {
    const body=document.createElement('div');
    body.innerHTML='<p>Fetch movie information, review the result, then apply it to this record.</p><label class="mv-field">Provider<select class="mv-input" id="mv-meta-provider"><option value="auto">Automatic</option><option value="tmdb">TMDB</option><option value="cine21">Cine21</option><option value="naver_movie">Naver Movie</option></select></label><label class="mv-field">Search title<input class="mv-input" id="mv-meta-query"></label><label class="mv-field">Movie page URL (optional)<input class="mv-input" id="mv-meta-url" type="url"></label><button class="mv-btn primary" id="mv-meta-fetch" type="button">Fetch metadata</button><p id="mv-meta-status" role="status"></p><div id="mv-meta-preview"></div><button class="mv-btn primary" id="mv-meta-apply" type="button" hidden>Apply metadata</button>';
    body.querySelector('#mv-meta-query').value=[it.ko_title,it.en_title,it.year].filter(Boolean).join(' ');
    if(/^tmdb:\d+(?:-[a-zA-Z0-9-]+)?$/i.test(sid||''))body.querySelector('#mv-meta-provider').value='tmdb';
    const fetch=body.querySelector('#mv-meta-fetch'),apply=body.querySelector('#mv-meta-apply'),status=body.querySelector('#mv-meta-status');let patch=null;
    fetch.onclick=async()=>{
      fetch.disabled=true;apply.hidden=true;patch=null;status.textContent='Fetching movie metadata…';body.querySelector('#mv-meta-preview').replaceChildren();
      try {
        const provider=body.querySelector('#mv-meta-provider').value,url=body.querySelector('#mv-meta-url').value.trim();
        const args={provider,query:body.querySelector('#mv-meta-query').value.trim(),confirm:true};
        if(url)args.url=url;
        else if(['auto','tmdb'].includes(provider)&&/^tmdb:\d+(?:-[a-zA-Z0-9-]+)?$/i.test(sid||''))args.source_id=sid;
        if(!args.query&&!args.url&&!args.source_id)throw new Error('Enter a movie title or page URL.');
        const r=await AppUIApi.runJob('personal/movie','fetch_movie_info',args,{timeout:180,label:'Fetch movie metadata'});
        if(!r.ok)throw new Error(r.error||'Metadata lookup failed');
        const p={title:r.title||rec?.data?.title||it.ko_title};
        for(const [dest,keys] of Object.entries({titleKo:['title_ko','title'],titleEn:['title_en'],titleOrg:['title_org','original_title'],year:['year'],directors:['directors'],genres:['genres'],cast:['cast'],synopsis:['synopsis','overview','synopsis_en'],rating:['rating'],poster:['cover','poster'],source_url:['source_url'],stills:['stills'],trailer_url:['trailer_url']})){
          const value=keys.map(key=>r[key]).find(value=>value!=null&&value!==''&&(!Array.isArray(value)||value.length));
          if(value!==undefined)p[dest]=value;
        }
        patch=p;const preview=body.querySelector('#mv-meta-preview');
        for(const [label,value] of [['Title',p.title],['Original title',p.titleOrg||p.titleEn],['Year',p.year],['Directors',p.directors],['Genres',p.genres],['Cast',p.cast],['Synopsis',p.synopsis],['Source',p.source_url]]){
          if(value==null||value==='')continue;const row=document.createElement('p'),heading=document.createElement('strong');heading.textContent=label+': ';row.append(heading,document.createTextNode(Array.isArray(value)?value.join(', '):typeof value==='object'?Object.values(value).join(' / '):String(value)));preview.append(row);
        }
        status.textContent=sid?'Review this match before applying it. Existing notes, watched status and folder links are retained.':'Preview only. Create a catalog record before applying metadata.';apply.hidden=!sid;
      }catch(error){status.textContent=error.message;}finally{fetch.disabled=false;}
    };
    apply.onclick=async()=>{
      if(!patch||!sid||!await AppUIDialog.confirmAsync('Apply this metadata to '+(it.ko_title||sid)+'?',{title:'Apply movie metadata'}))return;
      apply.disabled=true;fetch.disabled=true;
      try {
        await post(API+'save_movie',{...patch,source_id:sid,section:'Movie',confirm:true});detailCache.delete(sid);
        it.ko_title=patch.titleKo||patch.title;it.year=patch.year||it.year;it.kb={...it.kb,poster:patch.poster||it.kb?.poster,directors:patch.directors||it.kb?.directors,rating:patch.rating??it.kb?.rating};
        status.textContent='Metadata saved.';apply.hidden=true;
        if(T().selected===it){void loadFirst(state.active);void renderDetail();}
      }catch(error){status.textContent=error.message;}finally{apply.disabled=false;fetch.disabled=false;}
    };
    AppUIDialog.show({title:'Fetch movie metadata',body,buttons:[{text:'Close'}]});
  }

  function wireDetail(it, sid, rec, local) {
    const copy=detailEl.querySelector('#mv-copy-folder-path');
    if(copy)copy.onclick=async()=>{try{const result=await AppUICore.copyText(copy.dataset.path);if(result===false)throw new Error('Copy failed');copy.textContent='Copied';}catch(_){copy.textContent='Select the path above to copy';}};
    if(local&&local.video_files?.length){const pair=document.createElement('button');pair.type='button';pair.className='mv-btn';pair.id='mv-pair-subtitles';pair.textContent='Pair subtitles';pair.disabled=rec?.folder?.available===false;pair.onclick=()=>{void openSubtitlePairs(it,sid,local);};detailEl.querySelector('.mv-action-row').append(pair);}
    if(local&&local.video_files?.length&&rec?.folder?.available!==false){
      const frames=document.createElement('button');frames.type='button';frames.className='mv-btn';frames.textContent='Video frames';
      frames.onclick=()=>{const body=document.createElement('div'),choose=document.createElement('select'),host=document.createElement('div');choose.setAttribute('aria-label','Video file');for(const name of local.video_files){const o=document.createElement('option');o.value=name;o.textContent=name;choose.append(o);}body.append(choose,host);let dispose;const mount=()=>{dispose?.();dispose=VideoTools.mount(host,{app:'personal/movie',args:{path:local.path.replace(/[\\/]$/,'')+'/'+choose.value}});};choose.onchange=mount;AppUIDialog.show({title:'Video frames',body,buttons:[{text:'Close'}],onClose:()=>dispose?.()});mount();};detailEl.querySelector('.mv-action-row').append(frames);
    }
    const metadata=document.createElement("button");metadata.type="button";metadata.className="mv-btn";metadata.id="mv-fetch-metadata";metadata.textContent="Fetch metadata";metadata.onclick=()=>openMetadata(it,sid,rec);detailEl.querySelector(".mv-action-row").append(metadata);
    detailEl.querySelectorAll("[data-action]").forEach((btn) => {
      btn.onclick = async () => {
        const orig = btn.textContent; btn.disabled = true; btn.textContent = "…";
        try { await post(API + "file_action", { action: btn.dataset.action, path: btn.dataset.path,confirm:true }); btn.textContent = "✓"; setTimeout(() => { btn.textContent = orig; btn.disabled = false; }, 1500); }
        catch (e) { btn.textContent = "✗ " + e.message.slice(0, 30); setTimeout(() => { btn.textContent = orig; btn.disabled = false; }, 2500); }
      };
    });
    detailEl.querySelectorAll("[data-director]").forEach((b) => b.onclick = () => {
      const name = b.dataset.director;
      if (state.directors.includes(name)) { gotoTab("director"); selectCat("director", "director", name); }
      else { state.global.query = name; const gi = mainEl.querySelector("#mv-global"); if (gi) gi.value = name; runGlobalSearch(name); }
    });
    const w = detailEl.querySelector("#mv-watch");
    if (w) w.onclick = async () => {
      const next = !(rec ? rec.watched : it.kb?.watched);
      w.disabled = true;
      try {
        await post(API + "watch_set", { source_id: sid, watched: next, confirm: true });
        detailCache.delete(sid);
        for (const t of Object.values(state.tabs)) for (const x of t.items) if (x.kb?.source_id === sid) x.kb.watched = next;
        if (it.kb) it.kb.watched = next;
        vlist?.refresh(false); renderDetail();
      } catch (e) { w.disabled = false; libraryError(e); }
    };
    if(local&&sid){const rename=document.createElement('button');rename.type='button';rename.className='mv-btn';rename.textContent='Organize movie folder';rename.onclick=()=>AppUIDialog.form({title:'Organize movie folder',fields:[{name:'destination_parent',label:'Existing destination folder (optional)'}],onSubmit:async values=>{const args={source_id:sid,path:local.path,...values};const preview=await post(API+'movie_folder_plan',args);if(preview.already_normalized)return;const body=document.createElement('div');body.textContent=preview.source_path+' → '+preview.destination_path+' ('+preview.files+' entries)';if(await AppUIDialog.confirmAsync(body,{title:'Confirm folder changes'})){const applied=await AppUIApi.runJob('personal/movie','movie_folder_apply',{...args,plan_token:preview.plan_token,confirm:true},{timeout:300,label:'Reviewed movie folder change'});if(!applied.ok)throw new Error(applied.error||'Folder change needs review');detailCache.delete(sid);await refreshLibraryTree();loadFirst(state.active);}}});detailEl.querySelector('.mv-action-row').append(rename);}
    const stub = detailEl.querySelector("#mv-stub");
    if (stub) stub.onclick = async () => {
      stub.disabled = true;
      try {
        const r = await post(API + "library_stub_kb", { path: it.path, confirm: true });
        it.kb = { source_id: r.source_id, poster: "", rating: null, genres: [], directors: [], watched: false };
        detailCache.delete(r.source_id); writeRoute(true); renderDetail();
      } catch (e) { stub.disabled = false; libraryError(e); }
    };
    const sim = detailEl.querySelector(".mv-similar");
    if (sim && rec?.similar) {
      for (const s of rec.similar.slice(0, 6)) {
        const item = mapCatalog(s);
        const cell = document.createElement("button");
        cell.type = "button"; cell.className = "mv-sim"; cell.title = `${item.ko_title} (${item.year})`;
        cell.appendChild(posterArt(item, "thumb", 160));
        const lbl = document.createElement("span"); lbl.textContent = item.ko_title; cell.appendChild(lbl);
        cell.onclick = () => {cell.disabled=true;void navigateSimilar(item).finally(()=>{cell.disabled=false;});};
        sim.appendChild(cell);
      }
    }
  }

  // ── Dialogs: add record, audit, poster fetch, legacy import ──────────────
  let addDlg = null;
  function openAddDialog() {
    if (!addDlg) {
      addDlg = document.createElement("dialog"); addDlg.className = "mv-dialog";
      addDlg.innerHTML = '<form id="mv-add-form"><div class="mv-dlg-head"><h3>Add Movie Record</h3><button type="button" class="mv-btn sm" id="mv-dlg-x">✕</button></div><div class="mv-dlg-body">' +
        '<label class="mv-field">Section<select class="mv-input" name="section"><option value="Movie">Movie</option></select></label>' +
        '<label class="mv-field">Source ID<input class="mv-input" name="source_id" required placeholder="tmdb:12345"></label>' +
        '<label class="mv-field">Title<input class="mv-input" name="title" required placeholder="2024 Film Title"></label>' +
        '<label class="mv-field">Year<input class="mv-input" name="year" type="number" placeholder="2024"></label>' +
        '<label class="mv-field">Director<input class="mv-input" name="director" placeholder="Director name"></label>' +
        '<label class="mv-field">Source URL<input class="mv-input" name="source_url" placeholder="https://www.themoviedb.org/movie/…"></label>' +
        '<label class="mv-field">Synopsis<textarea name="synopsis" rows="3"></textarea></label></div>' +
        '<div class="mv-dlg-foot"><button type="button" class="mv-btn" id="mv-dlg-cancel">Cancel</button><button type="submit" class="mv-btn primary">Save</button></div></form>';
      document.body.appendChild(addDlg);
    }
    const form = addDlg.querySelector("#mv-add-form");
    form.reset(); form.querySelector('select[name="section"]').value = state.cat.section;
    addDlg.querySelector("#mv-dlg-x").onclick = () => addDlg.close();
    addDlg.querySelector("#mv-dlg-cancel").onclick = () => addDlg.close();
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const payload = { section: fd.get("section"), source_id: String(fd.get("source_id") || "").trim(), title: String(fd.get("title") || "").trim(), confirm: true };
      if (fd.get("year")) payload.year = Number(fd.get("year"));
      for (const k of ["director", "source_url", "synopsis"]) if (String(fd.get(k) || "").trim()) payload[k] = String(fd.get(k)).trim();
      try { await post(API + "save_movie", payload); addDlg.close(); loadFirst("catalog"); }
      catch (e) { window.alert(e.message); }
    };
    addDlg.showModal();
  }

  function openAudit() {
    const body = document.createElement("div");
    body.innerHTML = '<div class="mv-empty">Comparing library folders with catalog records…</div>';
    AppUIDialog.show({ title: "Library ↔ catalog match", body, buttons: [{ text: "Close" }] });
    post(API + "library_audit").then((a) => {
      body.innerHTML = `<div class="mv-chips"><span class="mv-badge mv-badge-ok">${a.matched} matched</span><span class="mv-badge star">${a.unmatched_count} folders without record</span><span class="mv-badge">${a.kb_without_folder} records without folder</span></div>` +
        (a.unmatched.length ? '<div class="mv-bulk-list" style="margin-top:8px">' + a.unmatched.map((u, i) => `<div class="mv-bulk-row"><span class="mv-badge year">${esc(u.year)}</span><span>${esc(u.genre)} / ${esc(u.ko_title)} ${esc(u.en_title)}</span><button class="mv-btn sm" data-stub="${i}">Create stub</button></div>`).join("") + "</div>" : '<div class="mv-empty">Every folder has a catalog record.</div>');
      body.onclick = async (e) => {
        const b = e.target.closest("[data-stub]"); if (!b) return;
        b.disabled = true; b.textContent = "…";
        try { await post(API + "library_stub_kb", { path: a.unmatched[+b.dataset.stub].path, confirm: true }); b.textContent = "✓ created"; }
        catch (err) { b.textContent = "✗"; b.title = err.message; b.disabled = false; }
      };
    }).catch((e) => { body.innerHTML = `<div class="mv-empty">${esc(e.message)}</div>`; });
  }

  async function openPosterFetch() {
    const body = document.createElement("div");
    body.innerHTML = '<div class="mv-empty">Counting missing posters…</div>';
    const stop = { v: false }, ctl = new AbortController();
    AppUIDialog.show({ title: "Fetch missing posters", body, signal: ctl.signal, buttons: [{ text: "Close" }], onClose: () => { stop.v = true; } });
    try {
      const info = await post(API + "poster_fetch_missing", { limit: 1 });
      body.innerHTML = `<p>${info.missing_total} library folders have no image; ${info.fetchable_total} have a catalog poster URL that can be downloaded into the folder.</p><button class="mv-btn primary" id="pf-go"${info.fetchable_total ? "" : " disabled"}>Download ${info.fetchable_total} posters</button><div class="mv-sub" id="pf-prog" style="margin-top:8px"></div>`;
      body.querySelector("#pf-go").onclick = async (e) => {
        e.target.disabled = true;
        let offset = 0, done = 0, failed = 0;
        const prog = body.querySelector("#pf-prog");
        while (!stop.v) {
          const r = await AppUIApi.runJob("personal/movie","poster_fetch_missing", { offset, limit: 8, confirm: true },{timeout:300,label:"Fetch movie poster batch"}).catch((err) => ({ error: err.message }));
          if (r.error) { prog.textContent = "Stopped: " + r.error; return; }
          if (!r.processed) break;
          done += r.downloaded.length; failed += r.failed.length;
          offset += r.failed.length;            // downloaded folders leave the server-side todo list; failed ones stay
          prog.textContent = `${done} downloaded · ${failed} failed · ${done + failed} / ${info.fetchable_total}`;
        }
        prog.textContent += stop.v ? " (cancelled)" : " — done";
        loadFirst(state.active);
      };
    } catch (e) { body.innerHTML = `<div class="mv-empty">${esc(e.message)}</div>`; }
  }

  async function openImport() {
    try {
      const section=state.cat.section;const dry = await AppUIApi.runJob("personal/movie","import_movies_from_legacy_kb",{section},{timeout:300,label:"Preview legacy movie import"});
      const msg = `Legacy Movie.db: ${dry.legacy_total} records — ${dry.created} to create, ${dry.updated} to update, ${dry.unchanged} already identical.`;
      if (!dry.created && !dry.updated) { const p = document.createElement("p"); p.textContent = msg + " Nothing to import."; AppUIDialog.show({ title: "Import legacy KB", body: p, buttons: [{ text: "Close" }] }); return; }
      if (!await AppUIDialog.confirmAsync(msg + " Apply now?")) return;
      const r = await AppUIApi.runJob("personal/movie","import_movies_from_legacy_kb", { section,confirm: true },{timeout:600,label:"Import legacy movies"});
      const p = document.createElement("p"); p.textContent = `Done: ${r.created} created, ${r.updated} updated, ${r.failed.length} failed.`;
      AppUIDialog.show({ title: "Import legacy KB", body: p, buttons: [{ text: "Close" }] });
      loadFirst("catalog");
    } catch (e) { libraryError(e); }
  }

  // ── Tab switching & init ─────────────────────────────────────────────────
  function switchTab(id) {
    if (state.active === id && mainEl?.querySelector("#mv-scroll")) return;
    saveScroll();
    state.active = id;
    writeRoute();
    state.global.results = null;
    if (!mainEl) return;
    renderFrame(); renderBody(); renderDetail();
    if (id === "catalog" && state.cat.section === "Movie" && !T("catalog").items.length && !T("catalog").loading) loadFirst("catalog");
    if (id === "year" && !restoringRoute && !T("year").items.length && !T("year").loading) { if(!T("year").cat)T("year").cat={type:"all",name:"All movies",subgenre:null};void loadFirst("year"); }
    if (id === "stats" && !state.stats) loadStats(false);
  }

  function redirectAvdbs(route) {
    if(String(route.section||'').toLowerCase()!=='avdbs')return false;
    location.replace(AppUIUrlFields.link('/apps/personal/avdbs/',route.item?{item:route.item}:{},{item:{maxLength:512}}));
    return true;
  }
  const initialRoute=AppUIUrlFields.read(routeSchema);
  if(redirectAvdbs(initialRoute))return;
  if(initialRoute.section)state.cat.section=initialRoute.section;
  if(initialRoute.item||initialRoute.path||initialRoute.tab){state.active=initialRoute.tab||"catalog";if(initialRoute.filter&&initialRoute.name)T().cat={type:initialRoute.filter,name:initialRoute.name,subgenre:initialRoute.subgenre||null};}
  restoringRoute=true;
  app = AppUI.createApp({
    id: "personal-movie",
    title: "Movie Library",
    leftSidebar: {
      width: 260,
      tabs: [
        { id: "genre", label: "🎬 Genre", active: state.active === "genre", render: mountGenreTab, activate: () => switchTab("genre") },
        { id: "director", label: "🎭 Director", active: state.active === "director", render: mountDirectorTab, activate: () => switchTab("director") },
        { id: "year", label: "📅 Year", active: state.active === "year", render: mountYearTab, activate: () => switchTab("year") },
        { id: "catalog", label: "📋 Catalog", active: state.active === "catalog", render: mountCatalogTab, activate: () => switchTab("catalog") },
        { id: "stats", label: "📊 Stats", active: state.active === "stats", render: mountStatsTab, activate: () => switchTab("stats") },
      ],
    },
    rightSidebar: {
      width: 340, title: "Details",
      tabs: [{ id: "details", label: "Details", active: true, render: (h) => { detailEl = h; renderDetail(); } }],
    },
    content: { render: (h) => { mainEl = h; renderFrame(); renderBody(); } },
    statusbar: {},
  });
  restoringRoute=false;
  if(initialRoute.item||initialRoute.path||initialRoute.tab)void restoreRoute();
  else writeRoute(true);
});
