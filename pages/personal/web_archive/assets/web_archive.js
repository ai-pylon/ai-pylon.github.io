window.AppUIReady.then(() => {
  const appId = "personal/web_archive";
  const base = "/v1/apps/" + appId + "/";
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (cls) n.className = cls;
    return n;
  };
  const btn = (label, fn, cls) => {
    const b = el("button", label, cls);
    b.type = "button";
    b.onclick = fn;
    return b;
  };

  async function api(op, args = {}) {
    const r = await AppUIApi.requestResponse(base + op, args, {
      method: "POST",
      timeout: 120000,
      decode: (res) => res.json(),
    });
    if (!r.data || !r.data.ok) {
      throw new Error(r.data?.error || "Web Archive request failed");
    }
    if (["capture_url","tag_article","annotate_article","refresh_comments","save_images","delete_article"].includes(op)) invalidateArticle(r.data.source_id||args.source_id);
    return r.data;
  }

  const articleCache=new Map(),articleReads=new Map();let hoverTimer=null,pendingTimer=null,articleEpoch=0;
  function invalidateArticle(id){articleCache.delete(id);articleReads.delete(id);}
  function readArticle(id,force=false){
    if(force)invalidateArticle(id);
    if(articleCache.has(id)){const value=articleCache.get(id);articleCache.delete(id);articleCache.set(id,value);return Promise.resolve(value);}
    if(articleReads.has(id))return articleReads.get(id);
    const request=api('article',{source_id:id}).then(value=>{
      if(articleReads.get(id)===request){articleCache.set(id,value);let bytes=0;for(const row of articleCache.values())bytes+=(row.body?.length||0)+(row.body_html?.length||0);while(articleCache.size>20||bytes>16*1024*1024){const key=articleCache.keys().next().value,old=articleCache.get(key);bytes-=(old.body?.length||0)+(old.body_html?.length||0);articleCache.delete(key);}}
      return value;
    }).finally(()=>{if(articleReads.get(id)===request)articleReads.delete(id);});articleReads.set(id,request);return request;
  }
  let readState={};try{readState=JSON.parse(localStorage.getItem('wa_read_state_v1')||'{}');}catch(_){readState={};}
  function markRead(item,read=true){if(read)readState[item.source_id]=Date.now();else delete readState[item.source_id];try{const keys=Object.keys(readState);if(keys.length>5000)for(const id of keys.sort((a,b)=>readState[a]-readState[b]).slice(0,keys.length-5000))delete readState[id];localStorage.setItem('wa_read_state_v1',JSON.stringify(readState));}catch(_){}if(sidebarTreeEl)for(const row of sidebarTreeEl.querySelectorAll('[data-source-id]'))if(row.dataset.sourceId===item.source_id)row.classList.toggle('wa-read',read);}
  const imageObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){const image=entry.target;image.src=image.dataset.lazySrc;delete image.dataset.lazySrc;imageObserver.unobserve(image);}},{rootMargin:'200px'}):null;
  function renderArticleBody(host,row){
    const body=el('div',null,'wa-article-body');
    if(row.body_html)body.innerHTML=AppUITextUtils.sanitizeDom(row.body_html);else{body.classList.add('wa-article-body--plain');body.textContent=row.body||row.summary||'No article body.';}
    for(const image of body.querySelectorAll('img[src]')){image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer';if(imageObserver){image.dataset.lazySrc=image.getAttribute('src');image.removeAttribute('src');image.style.minHeight='24px';imageObserver.observe(image);}}
    host.append(body);return body;
  }
  function renderVideo(host,row){
    const id=row.metadata?.videoId;if(row.adapter!=='youtube'||!/^[A-Za-z0-9_-]{11}$/.test(id||''))return;
    const panel=el('section',null,'wa-video'),player=el('div');
    function play(seconds=0){const frame=el('iframe');frame.title='Archived YouTube video';frame.src='https://www.youtube-nocookie.com/embed/'+id+'?start='+Math.max(0,Math.floor(seconds));frame.loading='lazy';frame.referrerPolicy='no-referrer';frame.setAttribute('allowfullscreen','');frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');player.replaceChildren(frame);}
    panel.append(btn('Load video',()=>play()),player);
    const tracks=row.metadata?.captions||[];
    if(tracks.length){
      const select=el('select'),text=el('div',null,'wa-transcript');select.setAttribute('aria-label','Transcript language');
      tracks.forEach((track,index)=>{const option=el('option',track.title||track.language||'Track '+(index+1));option.value=index;select.append(option);});
      function showTrack(){const track=tracks[Number(select.value)]||tracks[0];text.replaceChildren();if(track.segments?.length){for(const segment of track.segments){const seconds=Math.max(0,Number(segment.startMs||0)/1000),line=el('p'),link=el('a',Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0'));link.href='https://www.youtube.com/watch?v='+id+'&t='+Math.floor(seconds)+'s';link.onclick=event=>{event.preventDefault();play(seconds);};line.append(link,document.createTextNode(' '+(segment.text||'')));text.append(line);}}else text.textContent=track.text||'';}
      select.onchange=showTrack;showTrack();panel.append(select,text);
    }
    if(row.metadata?.enrichment?.state==='pending')panel.append(el('p','Video transcript capture is pending.'));
    host.append(panel);
  }
  async function pollPending(){
    clearTimeout(pendingTimer);try{const result=await api('pending_captures');let host=navHost?.querySelector('.wa-pending');if(host){host.replaceChildren(...result.items.filter(r=>['pending','running','error'].includes(r.state)).slice(-5).map(r=>el('p',r.adapter+': '+r.state,'wa-meta')));}if(result.pending)pendingTimer=setTimeout(pollPending,2000);else if(result.items.some(r=>r.state==='done')){await loadArchiveItems(archiveQuery);if(sidebarTreeEl)renderTree(archiveItems,archiveQuery,sidebarTreeEl,expanded);}}catch(_){pendingTimer=setTimeout(pollPending,10000);}
  }
  async function submitCapture(url,options={},queue=false){
    const plan=await api('capture_preview',{url});
    if(plan.existing&&plan.action==='refresh'&&!await AppUIDialog.confirmAsync('Refresh the existing article? Its previous version and comments will be retained.'))return null;
    const result=await api(queue?'queue_capture':'capture_url',{url,confirm:true,enrich_video:true,...options});
    if(queue){setFeedback('Capture queued.');pollPending();return result;}
    archiveAdapter='';archiveQuery='';await loadArchiveItems('');if(sidebarTreeEl)renderTree(archiveItems,'',sidebarTreeEl,expanded);const item=archiveItems.find(r=>r.source_id===result.source_id);if(item)openArticle(item,null,sidebarTreeEl,false);setFeedback('Captured: '+result.title);return result;
  }
  let navHost, bodyHost, feedbackEl;
  const state = { tab: "ingest", keepStatus: "queued", section: "", ytSelectedId: null };
  let ytSelection = 0;

  function setFeedback(msg, isError = false) {
    if (!feedbackEl) return;
    feedbackEl.textContent = msg || "";
    feedbackEl.className = isError ? "wa-feedback error" : "wa-feedback";
    feedbackEl.hidden = !msg;
  }

  // ── Sidebar: capture form + tree ─────────────────────────────────────
  let sidebarTreeEl = null;
  let sidebarDetailFn = null;
  let sidebarCollapsed = false;

  function renderNav() {
    if (!navHost) return;
    navHost.textContent = '';

    // Collapse strip — always visible
    const toggleBar = el('div', null, 'wa-sidebar-toggle-bar');
    const toggleBtn = btn(sidebarCollapsed ? '»' : '«', () => {
      sidebarCollapsed = !sidebarCollapsed;
      renderNav();
    }, 'wa-sidebar-toggle-btn');
    toggleBar.append(toggleBtn);
    navHost.append(toggleBar);

    if (sidebarCollapsed) return;

    const wrap = el('div', null, 'wa-sidebar');

    // ── Capture form ──
    const captureWrap = el('div', null, 'wa-sidebar-capture');
    const urlInput = el('input');
    urlInput.type = 'url'; urlInput.placeholder = 'https://…'; urlInput.className = 'wa-sidebar-url';
    const probe=el('span','','wa-source-probe');probe.setAttribute('role','status');let probeTimer,probeVersion=0;
    const imageOption=el('input');imageOption.type='checkbox';imageOption.setAttribute('aria-label','Save images on capture');const imageLabel=el('label','Save images');imageLabel.prepend(imageOption);
    const videoOption=el('input');videoOption.type='checkbox';videoOption.setAttribute('aria-label','Capture fresh video transcript');const videoLabel=el('label','Capture fresh video transcript');videoLabel.prepend(videoOption);videoLabel.hidden=true;
    const captureBtn=btn('Capture',async()=>{if(!urlInput.value.trim())return;captureBtn.disabled=true;try{const r=await submitCapture(urlInput.value.trim(),{offline_images:imageOption.checked,vm_capture:videoOption.checked});if(r)urlInput.value='';}catch(error){setFeedback(error.message,true);}finally{captureBtn.disabled=false;}},'wa-sidebar-capture-btn');
    const queueBtn=btn('Queue for later',async()=>{if(!urlInput.value.trim())return;queueBtn.disabled=true;try{await submitCapture(urlInput.value.trim(),{offline_images:imageOption.checked,vm_capture:videoOption.checked},true);urlInput.value='';}catch(error){setFeedback(error.message,true);}finally{queueBtn.disabled=false;}});
    urlInput.setAttribute('aria-label','Capture URL');urlInput.addEventListener('keydown',event=>{if(event.key==='Enter')captureBtn.click();});
    urlInput.oninput=()=>{clearTimeout(probeTimer);const version=++probeVersion;probeTimer=setTimeout(async()=>{if(!urlInput.value.trim()){probe.textContent='';return;}try{const r=await api('capture_preview',{url:urlInput.value.trim()});if(version!==probeVersion||!probe.isConnected)return;probe.textContent=(adapterLabels[r.adapter]||r.adapter)+(r.can_parse_fast?' · Fast source':' · Rendered source')+(r.existing?' · Already archived':'');videoLabel.hidden=r.adapter!=='youtube';}catch(error){if(version===probeVersion)probe.textContent=error.message;}},250);};
    captureWrap.append(urlInput,captureBtn,queueBtn,probe,imageLabel,videoLabel);
    wrap.append(captureWrap);

    // ── Search ──
    const searchInput = el('input');
    searchInput.type = 'search'; searchInput.placeholder = 'Search…'; searchInput.className = 'wa-archive-search';
    searchInput.setAttribute('aria-label','Search archive');searchInput.value=archiveQuery;
    searchInput.oninput=()=>{clearTimeout(archiveSearchTimer);const query=searchInput.value.trim();archiveSearchTimer=setTimeout(async()=>{try{await loadArchiveItems(query);if(sidebarTreeEl)renderTree(archiveItems,query,sidebarTreeEl,expanded);}catch(error){setFeedback(error.message,true);}},250);};
    wrap.append(searchInput);
    const filters=el('div',null,'wa-tree-filters'),adapter=el('select'),sort=el('select');adapter.setAttribute('aria-label','Article adapter');sort.setAttribute('aria-label','Sort articles');
    for(const value of ['', 'generic_web','dogdrip','clien','fmkorea','naver_blog','naver_cafe','teamblind','youtube','manual']){const option=el('option',value?adapterLabels[value]||value:'All sources');option.value=value;adapter.append(option);}adapter.value=archiveAdapter;
    for(const [value,label] of [['captured_at','Capture date'],['comment_count','Comment count'],['title','Title']]){const option=el('option',label);option.value=value;sort.append(option);}sort.value=archiveSort;
    adapter.onchange=async()=>{archiveAdapter=adapter.value;await loadArchiveItems(archiveQuery);renderTree(archiveItems,archiveQuery,sidebarTreeEl,expanded);};sort.onchange=async()=>{archiveSort=sort.value;await loadArchiveItems(archiveQuery);renderTree(archiveItems,archiveQuery,sidebarTreeEl,expanded);};filters.append(adapter,sort);wrap.append(filters);
    wrap.append(el('div',null,'wa-pending'));

    // ── Tree ──
    sidebarTreeEl = el('div', null, 'wa-sidebar-tree');
    wrap.append(sidebarTreeEl);

    // ── Footer nav ──
    const footer = el('div', null, 'wa-sidebar-footer');
    for (const [id, label] of [['archive','All articles'],['keep','Keep Queue'],['youtube','YouTube'],['ingest','Manual'],['duplicates','Dupes'],['search','Search all captures']]) {
      footer.append(btn(label, () => { state.tab = id;if(id==='archive'){archiveAdapter='';loadArchiveItems('').then(()=>renderTree(archiveItems,'',sidebarTreeEl,expanded));}renderView(); },
        'wa-sidebar-footer-btn' + (state.tab === id ? ' active' : '')));
    }
    wrap.append(footer);
    navHost.append(wrap);

    // Load tree content
    if (archiveItems.length) {
      renderTree(archiveItems, '', sidebarTreeEl, expanded);
    } else {
      sidebarTreeEl.append(el('p', 'Loading…', 'wa-meta'));
      loadArchiveItems('').then(() => {
        if (sidebarTreeEl) renderTree(archiveItems, '', sidebarTreeEl, expanded);
      });
    }
  }

  function renderIngest() {
    bodyHost.textContent = "";
    bodyHost.append(feedbackEl);

    const urlPanel = el("section", null, "wa-panel");
    urlPanel.append(el("h2", "Capture Web / FMKorea / Naver Blog URL"));
    const urlRow = el("div", null, "wa-row");
    urlRow.append(el("label", "URL"));
    const urlInput = el("input");
    urlInput.type = "url";
    urlInput.placeholder = "https://...";
    urlRow.append(urlInput);

    const previewPre = el("pre", "", "wa-pre");
    const urlActions = el("div", null, "wa-actions");
    urlActions.append(btn("Classify URL", async () => {
      try {
        const res = await api("classify", { url: urlInput.value.trim() });
        previewPre.textContent = JSON.stringify(res, null, 2);
        setFeedback("Matched adapter: " + res.adapter + " (" + res.section + ")");
      } catch (err) {
        setFeedback(err.message, true);
      }
    }));
    urlActions.append(btn("Capture into archive", async () => {
      try {
        const res = await submitCapture(urlInput.value.trim());
        if(!res)return;
        previewPre.textContent = JSON.stringify(res, null, 2);
        setFeedback("Captured " + res.source_id + " (" + res.title + ")");
      } catch (err) {
        setFeedback(err.message, true);
      }
    }));
    urlPanel.append(urlRow, urlActions, previewPre);

    const manualPanel = el("section", null, "wa-panel");
    manualPanel.append(el("h2", "Save Manual Note / Excerpt"));
    const mTitle = el("input");
    mTitle.placeholder = "Title";
    const mUrl = el("input");
    mUrl.placeholder = "Source URL (optional)";
    const mBody = el("textarea");
    mBody.placeholder = "Markdown body...";
    const r1 = el("div", null, "wa-row"); r1.append(el("label", "Title"), mTitle);
    const r2 = el("div", null, "wa-row"); r2.append(el("label", "Source URL"), mUrl);
    const r3 = el("div", null, "wa-row"); r3.append(el("label", "Body"), mBody);
    manualPanel.append(r1, r2, r3, btn("Save Manual Entry", async () => {
      try {
        const res = await api("manual_save", {
          title: mTitle.value.trim(),
          source_url: mUrl.value.trim(),
          body: mBody.value,
          confirm: true,
        });
        setFeedback("Saved manual item: " + res.source_id);
        mTitle.value = ""; mUrl.value = ""; mBody.value = "";
      } catch (err) {
        setFeedback(err.message, true);
      }
    }));

    bodyHost.append(urlPanel, manualPanel);
  }

  // A list cache is shared by tab visits, while searches always use fresh results.
  let viewVersion=0;
  function panel(title) {
    const node = el('section',null,'wa-panel'); node.append(el('h2',title)); return node;
  }
  function sourceLink(url,label='Open source') {
    const a=el('a',label); try { const u=new URL(url);if(!['http:','https:'].includes(u.protocol))return el('span','Source unavailable');a.href=u.href; }
    catch (_) { return el('span','Source unavailable'); }
    a.target='_blank';a.rel='noopener noreferrer';return a;
  }
  function startBody() { bodyHost.replaceChildren(feedbackEl); }
  async function renderKeep() {
    const version=++viewVersion;
    const res=await api('keep_list',{status:state.keepStatus,limit:100});
    if(version!==viewVersion)return;
    startBody();const p=panel('Keep URL dispatch');
    p.append(btn('Refresh Keep',async()=>{try{await AppUIApi.request('/v1/apps/personal/gkeep/refresh_catalog_bg',{confirm:true});setFeedback('Keep refresh queued.');}catch(e){setFeedback(e.message,true);}}),
      btn('Dispatch pending URLs',async()=>{try{await api('keep_dispatch',{confirm:true});await renderKeep();}catch(e){setFeedback(e.message,true);}}));
    const filters=el('div',null,'wa-actions');
    for(const status of ['all','queued','pending','submitted','failed','review','captured'])filters.append(btn(status,()=>{state.keepStatus=status;renderView();}));
    p.append(filters);
    for(const item of res.items||[]){
      const c=el('article',null,'wa-card');c.append(el('h3',item.title||item.url||item.key),el('p',item.status||'queued'));
      if(item.url)c.append(sourceLink(item.url,item.url));
      if(item.dispatched_to)c.append(el('p','Dispatched to '+item.dispatched_to+' · '+(item.dispatched_at||''),'wa-meta'));
      if(item.result_source_id)c.append(el('p','Saved as '+item.result_source_id,'wa-meta'));
      if(item.error)c.append(el('p',item.error,'wa-feedback error'));
      if(['failed','review'].includes(item.status))c.append(btn('Retry reviewed URL',async()=>{if(!await AppUIDialog.confirmAsync('Retry this URL after reviewing its error and any previous capture receipt?'))return;try{await api('keep_retry',{keys:[item.key],confirm:true});setFeedback('Reviewed retry queued.');await renderKeep();}catch(e){setFeedback(e.message,true);}}));
      p.append(c);
    }
    if(!res.items?.length)p.append(el('p','No URLs in this view.'));
    bodyHost.append(p);
  }
  const renderComments = (comments, capturedAt) => AppUIComments.create({comments, capturedAt});

  function articleCard(item) {
    const card = el('article', null, 'wa-card wa-article-card');

    // Header: badge + title + meta
    const head = el('div', null, 'wa-article-head');
    const badge = el('span', item.section, 'yt-badge');
    const title = el('h3', item.title, 'wa-article-title');
    head.append(badge, title);
    const meta = el('div', null, 'wa-meta');
    meta.append(el('span', item.source_id));
    card.append(head, meta);
    if (item.summary) card.append(el('p', item.summary, 'wa-article-summary'));

    // Action bar
    const actions = el('div', null, 'wa-actions wa-article-actions');
    const detail = el('div', null, 'wa-article-detail');
    detail.hidden = true;
    let loadedRow = null;

    function renderDetail(row) {
      loadedRow = row;
      const nodes = [];

      // Source link
      const src = sourceLink(row.source_url);
      src.className = 'wa-article-source';
      nodes.push(src);

      // Body
      const bodyDiv = el('div', null, 'wa-article-body');
      if (row.body_html) {
        bodyDiv.innerHTML = AppUITextUtils.sanitizeDom(row.body_html);
      } else {
        bodyDiv.classList.add('wa-article-body--plain');
        bodyDiv.textContent = row.body || row.summary || 'No article body.';
      }
      nodes.push(bodyDiv);

      // Comments
      if (row.comments && row.comments.length) {
        nodes.push(renderComments(row.comments, row.captured_at));
      }

      detail.replaceChildren(...nodes);
    }

    // Read / Close toggle
    const readBtn = btn('Read', async () => {
      if (!detail.hidden && loadedRow) { detail.hidden = true; readBtn.textContent = 'Read'; return; }
      if (loadedRow) { detail.hidden = false; readBtn.textContent = 'Close'; return; }
      readBtn.disabled = true; readBtn.textContent = 'Loading…';
      try {
        const row = await readArticle(item.source_id);
        renderDetail(row);
        detail.hidden = false;
        readBtn.textContent = 'Close';
      } catch (e) {
        detail.replaceChildren(el('p', e.message, 'wa-feedback error'));
        detail.hidden = false;
      } finally { readBtn.disabled = false; }
    });

    // Re-fetch
    const refetchBtn = btn('Re-fetch', async () => {
      if (!item.source_url && !loadedRow?.source_url) { setFeedback('No source URL to re-fetch', true); return; }
      const url = loadedRow?.source_url || item.source_url;
      refetchBtn.disabled = true; refetchBtn.textContent = 'Fetching…';
      try {
        await api('capture_url', { url, confirm: true });
        // Reload article data
        const row = await readArticle(item.source_id);
        item.title = row.title; item.summary = row.summary;
        title.textContent = row.title;
        meta.firstChild.textContent = item.source_id;
        if (item.summary) { const s = card.querySelector('.wa-article-summary'); if (s) s.textContent = row.summary; }
        if (!detail.hidden) renderDetail(row);
        setFeedback('Re-fetched ' + item.source_id);
      } catch (e) { setFeedback(e.message, true); }
      finally { refetchBtn.disabled = false; refetchBtn.textContent = 'Re-fetch'; }
    });

    // Raw JSON toggle
    let rawPre = null;
    const rawBtn = btn('Raw JSON', () => {
      if (!loadedRow) return;
      if (rawPre && rawPre.parentNode) { rawPre.remove(); rawPre = null; rawBtn.textContent = 'Raw JSON'; return; }
      rawPre = el('pre', JSON.stringify(loadedRow, null, 2), 'wa-raw-json');
      detail.append(rawPre);
      rawBtn.textContent = 'Hide JSON';
    });

    actions.append(readBtn, refetchBtn, rawBtn);
    card.append(actions, detail);
    return card;
  }
  // ── Archive tree state (module-level, shared with sidebar) ───────────
  let archiveItems = [];
  let archiveTotal = 0;
  let archiveLoading = false;
  let archiveSelectedId = null;
  let archiveSearchTimer = null;
  let archiveCursor=null,archiveAdapter='',archiveSort='captured_at',archiveQuery='',archiveGeneration=0;
  const expanded = {};
  const adapterLabels = { fmkorea: 'FMKorea', naver_blog: 'Naver Blog', naver_cafe: 'Naver Cafe', generic_web: 'Web', other: 'Other' };

  async function loadArchiveItems(query,append=false) {
    if(append&&(archiveLoading||!archiveCursor))return archiveItems;
    const generation=append?archiveGeneration:++archiveGeneration;archiveLoading=true;archiveQuery=query||'';
    try{const result=await api('list',{query:archiveQuery||undefined,page_size:100,cursor:append?archiveCursor:undefined,adapter:archiveAdapter||undefined,sort:archiveSort});if(generation!==archiveGeneration)return archiveItems;
      archiveItems=append?[...new Map([...archiveItems,...result.items].map(r=>[r.source_id,r])).values()]:result.items;archiveTotal=result.total;archiveCursor=result.next_cursor;return archiveItems;
    }finally{if(generation===archiveGeneration)archiveLoading=false;}
  }
  // ── Context menu ──────────────────────────────────────────────────
  function showContextMenu(item,x,y) {
    AppUIContextMenu.show({x,y},[
      {label:'Open article',action:()=>openArticle(item,null,sidebarTreeEl,false)},
      {label:'Open source',disabled:!item.source_url,action:()=>window.open(item.source_url,'_blank','noopener,noreferrer')},
      {label:readState[item.source_id]?'Mark unread':'Mark read',action:()=>markRead(item,!readState[item.source_id])},
      {label:'Copy article link',action:()=>AppUICore.copyText(location.origin+location.pathname+'?article='+encodeURIComponent(item.source_id))},
      {label:'Copy source URL',disabled:!item.source_url,action:()=>AppUICore.copyText(item.source_url)},
      {separator:true},
      {label:'Re-fetch',action:async()=>{try{await api('capture_url',{url:item.source_url,enrich_video:true,confirm:true});invalidateArticle(item.source_id);await loadArchiveItems(archiveQuery);renderTree(archiveItems,archiveQuery,sidebarTreeEl,expanded);if(archiveSelectedId===item.source_id)openArticle(item,null,sidebarTreeEl,true);}catch(error){setFeedback(error.message,true);}}},
      {label:'Delete',danger:true,action:async()=>{if(!await AppUIDialog.confirmAsync('Delete '+item.title+'? A recovery copy will be retained.',{danger:true}))return;try{await api('delete_article',{source_id:item.source_id,confirm:true});archiveItems=archiveItems.filter(r=>r.source_id!==item.source_id);renderTree(archiveItems,archiveQuery,sidebarTreeEl,expanded);if(archiveSelectedId===item.source_id){archiveSelectedId=null;state.tab='archive';renderView();}}catch(error){setFeedback(error.message,true);}}},
    ]);
  }

  function renderSidebarItem(item, treeEl) {
    const row = el('div', null, 'wa-tree-item' + (item.source_id === archiveSelectedId ? ' active' : ''));
    row.title = item.title + (item.captured_at ? '\n' + item.captured_at.replace('T', ' ').slice(0, 16) : '');
    // Date: show MM-DD HH:mm from captured_at ISO string
    const ca = item.captured_at || '';
    const datePart = ca.slice(5, 10);   // MM-DD
    const timePart = ca.slice(11, 16);  // HH:mm
    const dateStr = datePart ? datePart + (timePart ? ' ' + timePart : '') : '';
    if (dateStr) row.append(el('span', dateStr, 'wa-tree-item-date'));
    const _siteLabels = { fmkorea: 'FM', naver_blog: 'NB', naver_cafe: 'NC', teamblind: 'TB', clien: 'CL', generic_web: 'W', manual: 'M' };
    const siteLabel = _siteLabels[item.adapter] || (item.adapter || '').slice(0, 2).toUpperCase();
    if (siteLabel) row.append(el('span', siteLabel, 'wa-tree-item-site'));
    if (item.category) row.append(el('span', item.category, 'wa-tree-item-category'));
    row.append(el('span', item.title, 'wa-tree-item-title'));
    if (item.comment_count) row.append(el('span', item.comment_count, 'wa-tree-item-comments'));
    row.dataset.sourceId=item.source_id;row.tabIndex=0;row.setAttribute('role','treeitem');row.classList.toggle('wa-read',!!readState[item.source_id]);
    row.onmouseenter=()=>{clearTimeout(hoverTimer);hoverTimer=setTimeout(()=>{if(articleReads.size<20)readArticle(item.source_id).catch(()=>{});},320);};row.onmouseleave=()=>clearTimeout(hoverTimer);
    row.onclick = () => openArticle(item, row, treeEl, false);
    row.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      showContextMenu(item, e.clientX, e.clientY);
    });
    return row;
  }

  const _MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  function _makeGroup(key, label, count, expandedState, indent) {
    if (!(key in expandedState)) expandedState[key] = true;
    const group = el('div', null, 'wa-tree-group');
    const header = el('div', null, indent ? 'wa-tree-group-header wa-tree-month-header' : 'wa-tree-group-header');
    const chevron = el('span', expandedState[key] ? '▾' : '▸', 'wa-tree-chevron');
    header.append(chevron, el('span', label, 'wa-tree-group-label'), el('span', String(count), 'wa-tree-badge'));
    const children = el('div', null, 'wa-tree-children');
    children.hidden = !expandedState[key];
    header.onclick = () => {
      expandedState[key] = !expandedState[key];
      chevron.textContent = expandedState[key] ? '▾' : '▸';
      children.hidden = !expandedState[key];
    };
    group.append(header, children);
    return { group, children };
  }

  function renderTree(items,query,treeEl,expandedState) {
    if(!treeEl)return;const scroll=treeEl.scrollTop;treeEl.replaceChildren();treeEl.setAttribute('role','tree');treeEl.setAttribute('aria-label','Archived articles');treeEl.style.height=Math.max(240,window.innerHeight-420)+'px';treeEl.style.overflowY='auto';
    const flat=[];
    if(query||archiveSort!=='captured_at'){for(const item of items)flat.push({item});}
    else{const years=new Map();for(const item of items){const year=(item.captured_at||'Unknown').slice(0,4),month=(item.captured_at||'Unknown').slice(0,7);if(!years.has(year))years.set(year,new Map());const months=years.get(year);if(!months.has(month))months.set(month,[]);months.get(month).push(item);}
      for(const [year,months] of years){const key='y:'+year;if(!(key in expandedState))expandedState[key]=true;flat.push({key,label:year,count:[...months.values()].reduce((n,r)=>n+r.length,0)});if(!expandedState[key])continue;for(const [month,rows] of months){const mk='m:'+month;if(!(mk in expandedState))expandedState[mk]=true;flat.push({key:mk,label:month,count:rows.length,month:true});if(expandedState[mk])for(const item of rows)flat.push({item});}}}
    treeEl._waRows=flat;const pad=el('div'),windowEl=el('div',null,'wa-tree-window'),footer=el('div',null,'wa-tree-page-status');pad.style.position='relative';pad.style.height=(flat.length*36)+'px';windowEl.style.position='absolute';windowEl.style.left='0';windowEl.style.right='0';pad.append(windowEl);treeEl.append(pad,footer);
    function paint(){const start=Math.max(0,Math.floor(treeEl.scrollTop/36)-5),end=Math.min(flat.length,start+Math.ceil((treeEl.clientHeight||360)/36)+12);windowEl.style.top=(start*36)+'px';const fragment=document.createDocumentFragment();for(let i=start;i<end;i++){const entry=flat[i];let row;if(entry.item)row=renderSidebarItem(entry.item,treeEl);else{row=btn((expandedState[entry.key]?'▾ ':'▸ ')+entry.label+' ('+entry.count+')',()=>{expandedState[entry.key]=!expandedState[entry.key];renderTree(items,query,treeEl,expandedState);},'wa-tree-group-header');row.setAttribute('role','treeitem');row.setAttribute('aria-expanded',String(expandedState[entry.key]));}row.style.height='36px';row.style.boxSizing='border-box';fragment.append(row);}windowEl.replaceChildren(fragment);footer.textContent=archiveLoading?'Loading more…':items.length+' of '+archiveTotal+' loaded';if(archiveCursor&&!archiveLoading&&treeEl.scrollTop+treeEl.clientHeight>=pad.offsetHeight-220){loadArchiveItems(archiveQuery,true).then(()=>renderTree(archiveItems,archiveQuery,treeEl,expandedState)).catch(error=>setFeedback(error.message,true));}}
    treeEl.onscroll=paint;treeEl.scrollTop=scroll;paint();
  }

  function openArticle(item, rowEl, treeEl, _skipPush) {
    const epoch=++articleEpoch;archiveSelectedId = item.source_id;markRead(item,true);
    if (!_skipPush) {
      history.pushState({ source_id: item.source_id }, '', '?article=' + encodeURIComponent(item.source_id));
    }
    if (treeEl) treeEl.querySelectorAll('.wa-tree-item').forEach(r => r.classList.remove('active'));
    if (rowEl) rowEl.classList.add('active');
    state.tab = 'article';
    startBody();
    bodyHost.append(feedbackEl);
    const detailPane = el('div', null, 'wa-archive-detail-pane');
    bodyHost.append(detailPane);
    sidebarDetailFn = (newItem, newRow) => openArticle(newItem, newRow, treeEl, false);

    const hdr = el('div', null, 'wa-article-pane-header');
    const badge = el('span', item.section || item.adapter, 'yt-badge');
    const title = el('h3', item.title, 'wa-article-title');
    const metaEl = el('div', null, 'wa-meta');
    const commentCountEl = el('span', '', 'wa-meta-comment-count');
    metaEl.append(el('span', item.source_id), el('span', ' · '), el('span', item.adapter || ''), el('span', ' · '), el('span', (item.captured_at || '').slice(0, 10)), commentCountEl);
    hdr.append(badge, title);
    detailPane.append(hdr, metaEl);

    // ── Tags / category row ──
    const tagsRow = el('div', null, 'wa-article-tags-row');
    detailPane.append(tagsRow);
    let _itemCategory = item.category || '';
    let _itemTags = Array.isArray(item.tags) ? [...item.tags] : [];
    let _tagsEditOpen = false;

    function renderTagsRow() {
      tagsRow.textContent = '';
      if (_itemCategory) tagsRow.append(el('span', _itemCategory, 'wa-category-label'));
      const tagsWrap = el('div', null, 'wa-tags');
      for (const t of _itemTags) tagsWrap.append(el('span', t, 'wa-tag'));
      tagsRow.append(tagsWrap);
      const editBtn = btn(_tagsEditOpen ? 'Cancel' : '✎ Edit tags', () => {
        _tagsEditOpen = !_tagsEditOpen;
        renderTagsRow();
      });
      editBtn.style.fontSize = '11px'; editBtn.style.padding = '2px 7px';
      tagsRow.append(editBtn);
      if (_tagsEditOpen) {
        const form = el('div', null, 'wa-tags-edit-form');
        const catRow = el('div', null, 'wa-tags-edit-row');
        const catInput = el('input'); catInput.placeholder = 'Category (single)'; catInput.value = _itemCategory;
        catRow.append(el('span', 'Category:', 'wa-meta'), catInput);
        const tagRow = el('div', null, 'wa-tags-edit-row');
        const tagInput = el('input'); tagInput.placeholder = 'Tags (comma-separated)'; tagInput.value = _itemTags.join(', ');
        tagRow.append(el('span', 'Tags:', 'wa-meta'), tagInput);
        const suggestions=el('datalist');suggestions.id='wa-tag-suggestions';tagInput.setAttribute('list',suggestions.id);let tagTimer;tagInput.addEventListener('input',()=>{clearTimeout(tagTimer);tagTimer=setTimeout(async()=>{const parts=tagInput.value.split(','),prefix=parts.pop().trim();try{const result=await api('tag_suggestions',{prefix});if(!tagInput.isConnected)return;const lead=parts.length?parts.join(',')+', ':'';suggestions.replaceChildren(...result.tags.map(row=>{const option=el('option');option.value=lead+row.tag;return option;}));}catch(_){}},200);});tagRow.append(suggestions);

        const saveBtn = btn('Save', async () => {
          const newCat = catInput.value.trim();
          const newTags = tagInput.value.split(',').map(t => t.trim()).filter(Boolean);
          saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
          try {
            await api('tag_article', { source_id: item.source_id, category: newCat, tags: newTags, confirm: true });
            _itemCategory = newCat; _itemTags = newTags;
            item.category = newCat; item.tags = newTags;
            _tagsEditOpen = false;
            renderTagsRow();
            if (sidebarTreeEl) renderTree(archiveItems.map(x => x.source_id === item.source_id ? { ...x, category: newCat, tags: newTags } : x), '', sidebarTreeEl, expanded);
            archiveItems = archiveItems.map(x => x.source_id === item.source_id ? { ...x, category: newCat, tags: newTags } : x);
            setFeedback('Tags saved');
          } catch(e) { setFeedback(e.message, true); }
          finally { saveBtn.disabled = false; saveBtn.textContent = 'Save'; }
        });
        form.append(catRow, tagRow, saveBtn);
        tagsRow.append(form);
      }
    }
    renderTagsRow();

    const actions = el('div', null, 'wa-actions');
    let loadedRow = null, rawPre = null;

    const saveImgCheck = document.createElement('input');
    saveImgCheck.type = 'checkbox'; saveImgCheck.id = 'wa-save-img-' + item.source_id;
    try { saveImgCheck.checked = !!localStorage.getItem('wa_save_images_on_fetch'); } catch(_) {}
    saveImgCheck.onchange = () => { try { if (saveImgCheck.checked) localStorage.setItem('wa_save_images_on_fetch','1'); else localStorage.removeItem('wa_save_images_on_fetch'); } catch(_) {} };
    const saveImgCheckLabel = el('label', 'Save images', null);
    saveImgCheckLabel.htmlFor = saveImgCheck.id;
    saveImgCheckLabel.style.cssText = 'font-size:12px;cursor:pointer;display:flex;align-items:center;gap:4px;';
    saveImgCheckLabel.prepend(saveImgCheck);

    const refetchBtn = btn('Re-fetch', async () => {
      const url = loadedRow?.source_url || item.source_url;
      if (!url) { setFeedback('No source URL', true); return; }
      refetchBtn.disabled = true; refetchBtn.textContent = 'Fetching…';
      try {
        await api('capture_url', { url, confirm: true });
        if (saveImgCheck.checked) {
          refetchBtn.textContent = 'Saving images…';
          await api('save_images', { source_id: item.source_id, confirm: true });
        }
        invalidateArticle(item.source_id);loadedRow = null; await loadBody();
        setFeedback('Re-fetched ' + item.source_id + (saveImgCheck.checked ? ' (images saved)' : ''));
      } catch(e) { setFeedback(e.message, true); }
      finally { refetchBtn.disabled = false; refetchBtn.textContent = 'Re-fetch'; }
    });

    const rawBtn = btn('Raw JSON', () => {
      if (!loadedRow) return;
      if (rawPre?.parentNode) { rawPre.remove(); rawPre = null; rawBtn.textContent = 'Raw JSON'; return; }
      rawPre = el('pre', JSON.stringify(loadedRow, null, 2), 'wa-raw-json');
      detailPane.append(rawPre);
      rawBtn.textContent = 'Hide JSON';
    });

    const saveImgBtn = btn('Save images', async () => {
      saveImgBtn.disabled = true; saveImgBtn.textContent = 'Saving…';
      try {
        const res = await api('save_images', { source_id: item.source_id, confirm: true });
        setFeedback(res.message || (res.ok ? 'Images saved' : res.error), !res.ok);
        if (res.ok) { invalidateArticle(item.source_id);loadedRow = null; await loadBody(); }
      } catch(e) { setFeedback(e.message, true); }
      finally { saveImgBtn.disabled = false; saveImgBtn.textContent = 'Save images'; }
    });

    const commentsBtn=btn('Refresh comments',async()=>{commentsBtn.disabled=true;try{const result=await api('refresh_comments',{source_id:item.source_id,confirm:true});invalidateArticle(item.source_id);if(result.updated){await loadBody();setFeedback('Comments: '+(result.comment_diff?.added||0)+' added, '+(result.comment_diff?.removed||0)+' removed. Previous comments are in history.');}else setFeedback(result.reason||result.error||'No rendered comments available.');}catch(error){setFeedback(error.message,true);}finally{commentsBtn.disabled=false;}});actions.append(commentsBtn);
    const notesPanel=el('section',null,'wa-notes'),notes=el('textarea'),notesSave=btn('Save notes',async()=>{if(!loadedRow)return;notesSave.disabled=true;try{const result=await api('annotate_article',{source_id:item.source_id,notes:notes.value,expected_revision:loadedRow.revision||0,confirm:true});loadedRow.revision=result.revision;loadedRow.notes=notes.value;setFeedback('Notes saved.');}catch(error){setFeedback(error.message,true);}finally{notesSave.disabled=false;}});notes.setAttribute('aria-label','Article notes');notesPanel.append(el('label','Notes'),notes,notesSave);detailPane.append(notesPanel);
    const versions=el('select'),versionPane=el('div',null,'wa-version-preview');versions.setAttribute('aria-label','Article history');versions.onchange=async()=>{versionPane.replaceChildren();if(!versions.value)return;try{const old=await api('article_version',{source_id:item.source_id,version:versions.value});if(epoch!==articleEpoch)return;versionPane.append(el('h4','Previous capture'));renderArticleBody(versionPane,old);if(old.comments?.length)versionPane.append(renderComments(old.comments,old.captured_at));}catch(error){setFeedback(error.message,true);}};detailPane.append(versions,versionPane);
    actions.append(refetchBtn, saveImgCheckLabel, saveImgBtn, rawBtn);
    detailPane.append(actions);

    const bodyArea = el('div', null, 'wa-article-pane-body');
    detailPane.append(bodyArea);

    async function loadBody() {
      bodyArea.textContent = 'Loading…';
      try {
        const row = await readArticle(item.source_id);if(epoch!==articleEpoch||!bodyArea.isConnected)return;loadedRow=row;
        title.textContent = row.title || item.title;
        notes.value=row.notes||'';versions.replaceChildren(el('option','Current capture'));versions.firstChild.value='';for(const version of row.versions||[]){const option=el('option',version);option.value=version;versions.append(option);}
        bodyArea.textContent = '';
        const srcLink = sourceLink(row.source_url); srcLink.className = 'wa-article-source';
        bodyArea.append(srcLink);
        renderArticleBody(bodyArea,row);renderVideo(bodyArea,row);
        if (row.comments?.length) bodyArea.append(renderComments(row.comments, row.captured_at));
        // Update comment count in meta area
        const cnt = row.comment_count ?? row.comments?.length ?? 0;
        if (cnt) commentCountEl.textContent = ` · ${cnt}개 댓글`;
        // Update tree row comment count badge
        if (rowEl) {
          let badge = rowEl.querySelector('.wa-tree-item-comments');
          if (cnt) {
            if (!badge) { badge = el('span', null, 'wa-tree-item-comments'); rowEl.append(badge); }
            badge.textContent = cnt;
          } else if (badge) {
            badge.remove();
          }
        }
        // Keep archiveItems cache in sync
        const idx = archiveItems.findIndex(x => x.source_id === item.source_id);
        if (idx >= 0) archiveItems[idx] = { ...archiveItems[idx], comment_count: cnt };
      } catch(e) { bodyArea.textContent = e.message; }
    }
    loadBody();
  }

  async function renderArchive() {
    // Archive tab is now the sidebar tree; body shows a prompt
    startBody();
    bodyHost.append(feedbackEl);
    bodyHost.append(el('p', 'Select an article from the left sidebar.', 'wa-meta'));
  }
  async function renderDuplicates() {
    const version=++viewVersion,res=await api('duplicates');if(version!==viewVersion)return;
    startBody();const p=panel('Duplicate canonical URLs ('+res.count+')');
    if(res.truncated)p.append(el('p','Scan limited to 10,000 articles.'));
    if(!res.count)p.append(el('p','No duplicate captures.'));
    for(const group of res.duplicate_groups||[]){
      const box=el('section',null,'wa-card');box.append(sourceLink(group.page_key,group.page_key));
      for(const item of group.items){
        const row=el('article',null,'wa-card');row.append(el('h3',item.title),el('p',item.source_id,'wa-meta'));
        row.append(btn('Keep this one',async()=>{
          const others=group.items.filter(x=>x.source_id!==item.source_id).map(x=>x.source_id);
          if(!await AppUIDialog.confirmAsync('Keep '+item.title+' and remove '+others.length+' duplicate(s)? Recovery copies will be retained.',{danger:true}))return;
          try{await api('duplicate_resolve',{keep_source_id:item.source_id,remove_source_ids:others,confirm:true});await renderDuplicates();}catch(e){setFeedback(e.message,true);}
        }));
        row.append(btn('Remove',async()=>{
          const keeper=group.items.find(x=>x.source_id!==item.source_id);
          if(!await AppUIDialog.confirmAsync('Remove '+item.title+'? Keep '+keeper.title+'. A recovery copy will be retained.',{danger:true}))return;
          try{await api('duplicate_resolve',{keep_source_id:keeper.source_id,remove_source_ids:[item.source_id],confirm:true});await renderDuplicates();}catch(e){setFeedback(e.message,true);}
        }));box.append(row);
      }p.append(box);
    }bodyHost.append(p);
  }
  async function renderYoutube() {
    archiveAdapter='youtube';archiveQuery='';await loadArchiveItems('');renderNav();await renderArchive();
    const sync=btn('Sync saved videos',async()=>{sync.disabled=true;try{const result=await api('import_youtube',{confirm:true});setFeedback('Imported '+result.imported+' saved video(s)');await loadArchiveItems('');renderNav();}catch(error){setFeedback(error.message,true);}finally{sync.disabled=false;}});
    bodyHost.prepend(sync);
  }
  async function renderSearch() {
    startBody();const box=panel('Search all articles and videos'),input=el('input'),results=el('div');input.setAttribute('aria-label','Search all captures');let generation=0;
    async function search(){const version=++generation;try{const data=await api('list',{query:input.value,page_size:50});if(version!==generation)return;results.replaceChildren(...data.items.map(articleCard));if(!data.items.length)results.append(el('p','No matches.'));}catch(error){setFeedback(error.message,true);}}
    let timer;input.oninput=()=>{clearTimeout(timer);timer=setTimeout(search,250);};input.onkeydown=e=>{if(e.key==='Enter'){clearTimeout(timer);search();}};box.append(input,btn('Search',search),results);bodyHost.append(box);
  }

  async function renderView() {
    viewVersion++;
    renderNav();
    setFeedback("");
    try {
      if (state.tab === "ingest") renderIngest();
      else if (state.tab === "keep") await renderKeep();
      else if (state.tab === "youtube") await renderYoutube();
      else if (state.tab === "duplicates") await renderDuplicates();
      else if (state.tab === "search") await renderSearch();
      else await renderArchive(); // default: article or prompt
    } catch (err) {
      setFeedback(err.message, true);
    }
  }

  AppUI.createApp({
    id: "personal-web-archive",
    title: "Web Archive",
    leftSidebar: {
      width: 260,
      tabs: [{ id: "nav", label: "Browse", active: true, render: (host) => { navHost = host; } }],
    },
    content: {
      render: (host) => {
        bodyHost = el("div", null, "wa-body");
        feedbackEl = el("div", "", "wa-feedback");
        feedbackEl.setAttribute("role", "status");
        feedbackEl.hidden = true;
        host.append(bodyHost);
      },
    },
    statusbar: {},
  });

  async function restoreArticle(id){try{await loadArchiveItems('');let item=archiveItems.find(row=>row.source_id===id);if(!item){const row=await readArticle(id);item={source_id:row.source_id,title:row.title,source_url:row.source_url,adapter:row.adapter,section:row.section,captured_at:row.captured_at};}openArticle(item,null,sidebarTreeEl,true);}catch(error){setFeedback(error.message,true);}}
  const initialArticle=new URLSearchParams(location.search).get('article');if(initialArticle)restoreArticle(initialArticle);
  window.addEventListener('popstate',event=>{const id=event.state?.source_id;if(id)restoreArticle(id);else{archiveSelectedId=null;state.tab='archive';renderView();}});
  document.addEventListener('keydown',async event=>{if(event.isComposing||event.ctrlKey||event.altKey||event.metaKey||event.target.closest('input,textarea,select,[contenteditable="true"]'))return;const key=event.key.toLowerCase();if(!['j','k','enter','r','o'].includes(key))return;const current=archiveItems.findIndex(row=>row.source_id===archiveSelectedId);if(key==='j'||key==='k'){event.preventDefault();let index=Math.max(0,current+(key==='j'?1:-1));if(index>=archiveItems.length&&archiveCursor)await loadArchiveItems(archiveQuery,true);index=Math.min(index,archiveItems.length-1);const item=archiveItems[index];if(item){openArticle(item,null,sidebarTreeEl,false);const row=(sidebarTreeEl?._waRows||[]).findIndex(entry=>entry.item?.source_id===item.source_id);if(row>=0){sidebarTreeEl.scrollTop=row*36;sidebarTreeEl.dispatchEvent(new Event('scroll'));}}return;}const item=archiveItems[current];if(!item)return;if(key==='enter'){event.preventDefault();openArticle(item,null,sidebarTreeEl,false);}if(key==='r'){event.preventDefault();try{await api('capture_url',{url:item.source_url,enrich_video:true,confirm:true});invalidateArticle(item.source_id);openArticle(item,null,sidebarTreeEl,true);}catch(error){setFeedback(error.message,true);}}if(key==='o'&&item.source_url){event.preventDefault();window.open(item.source_url,'_blank','noopener,noreferrer');}});
  const bus = new AppUIEventBus(['vis'],{onStatus:status=>{bodyHost.dataset.visStatus=status;}});
  let refreshTimer;
  bus.onAny((channel,event,data)=>{if((channel==='vis'&&['web_archive','youtube'].includes(data?.provider))||(channel==='_system'&&event==='reconnected')){clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>{articleCache.clear();articleReads.clear();loadArchiveItems(archiveQuery).then(()=>{if(sidebarTreeEl)renderTree(archiveItems,archiveQuery,sidebarTreeEl,expanded);}).catch(()=>{});},100);}});
  window.addEventListener('pagehide',()=>{bus.close();imageObserver?.disconnect();clearTimeout(refreshTimer);clearTimeout(hoverTimer);clearTimeout(pendingTimer);AppUIContextMenu.close();},{once:true});
  api('capture_warmup').catch(()=>{});pollPending();
  renderView();
}).catch((err) => {
  const host = document.getElementById("app-content-body");
  if (host) host.textContent = "Web Archive unavailable: " + String(err.message || err);
});
