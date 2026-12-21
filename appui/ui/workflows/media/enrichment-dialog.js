/* Provider comparison matrix: choose exact field values; recipe fallbacks stay optional. */
(function () {
  'use strict';
  /* Editable provider search text: titles searched alone, narrowed by year; shared by enrichment and torrent fetching. */
  AppUIMediaWorkflow.searchTextEditor=function(options,config){
    const {el,btn}=AppUIMediaWorkflow.controls(options);
    if(!document.getElementById('mw-search-text-css')){const css=el('style');css.id='mw-search-text-css';css.textContent='.mw-search-text{border:1px solid var(--border);border-radius:6px;padding:6px 10px;margin:6px 0}.mw-search-text summary{cursor:pointer;font-weight:600}.mw-search-text textarea{width:100%;box-sizing:border-box;font-family:var(--font-mono,monospace);resize:vertical}.mw-search-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px}.mw-search-bar input{width:6em;min-width:0}.mw-search-note{color:var(--text-secondary);font-size:12px}';document.head.append(css);}
    const yearPattern=/^(?:18|19|20)\d{2}$/,trailingYear=/\b(?:18|19|20)\d{2}$/;
    const panel=el('details',null,'mw-search-text');panel.open=config.open!==false;panel.append(el('summary',config.title||'Search text sent to providers'));
    panel.append(el('p','One title per line, each searched without a year. Results are narrowed by Year, allowing a one-year difference only for an exact title or IMDb match. If nothing matches, "Title Year" is tried last. Known IDs are looked up before any search.','mw-search-note'));
    const box=el('textarea',null,'mw-input');box.rows=config.rows||3;box.spellcheck=false;box.placeholder='Loading search text...';box.setAttribute('aria-label','Search titles, one per line');
    const year=el('input',null,'mw-input');year.inputMode='numeric';year.maxLength=4;year.placeholder='Any';year.setAttribute('aria-label','Year used to narrow results');
    const note=el('span','','mw-search-note'),order=el('div','','mw-search-note'),bar=el('div',null,'mw-search-bar'),yearLabel=el('label','Year ');yearLabel.append(year);
    let defaults=[],defaultYear='',loaded=false;
    const titles=()=>[...new Set(box.value.split(/\r?\n/).map(q=>q.replace(/\s+/g,' ').trim()).filter(Boolean))];
    const yearValue=()=>yearPattern.test(year.value.trim())?year.value.trim():'';
    const titlesEdited=()=>loaded&&titles().join('\n')!==defaults.join('\n');
    const yearEdited=()=>loaded&&yearValue()!==defaultYear;
    function state(){
      const y=yearValue(),list=titles(),plan=[...new Set([...list,...(y?list.filter(t=>!trailingYear.test(t)).map(t=>t+' '+y):[])])];
      note.textContent=!loaded?'':titlesEdited()||yearEdited()?'Edited - the next fetch uses this text and year.':'Derived from the item titles and year.';
      order.textContent=plan.length?'Search order: '+plan.join('  >  '):'';
      year.setCustomValidity(year.value.trim()&&!y?'Enter a 4-digit year or leave empty':'');
    }
    box.oninput=year.oninput=state;
    bar.append(yearLabel,btn('Reset',()=>{box.value=defaults.join('\n');year.value=defaultYear;state();}));
    if(config.onFetch)bar.append(btn(config.fetchLabel||'Fetch with this text',config.onFetch));
    bar.append(note);panel.append(box,bar,order);
    return {
      el:panel,
      async load(){
        try{
          const r=await options.api(options.queryAction,{id:config.itemId,category:options.category});if(r?.ok===false)throw Error(r.error||'Search text unavailable');
          defaults=(r.queries||[]).map(String);defaultYear=String(r.year||'');loaded=true;
          if(!box.value.trim())box.value=defaults.join('\n');if(!year.value.trim())year.value=defaultYear;box.placeholder='Title';
          config.onLookups?.(r.lookups||{});state();
        }catch(error){note.textContent=error.message;}
      },
      args(){const out={};if(titlesEdited())out.queries=titles();if(yearEdited())out.year=yearValue();return out;},
    };
  };
  AppUIMediaWorkflow.openEnrichment = async function (options) {
    const {el,btn,appUrl,tell}=AppUIMediaWorkflow.controls(options);
    const result=await options.api('enrich_recipe_get',{category:options.category||'movie'});
    if(result?.ok===false)throw Error(result.error||'Recipe unavailable');
    const recipe={...(result.recipe||{}),fields:{...(options.requiredFields||{}),...(result.recipe?.fields||{})}},rows=new Map(),providers=new Map((options.providers||[]).map(p=>[p.id,p]));
    const chain=raw=>[...new Set((Array.isArray(raw)?raw:String(raw||'').split(/[\s,;]+/)).map(p=>String(p).trim().toLowerCase()).filter(p=>p&&p!=='keep'))];
    for(const raw of Object.values(recipe.fields||{}))for(const id of chain(raw))if(!providers.has(id))providers.set(id,{id,label:id});
    const label=id=>providers.get(id)?.label||id;
    const fieldLabel=key=>options.fieldLabels?.[key]||key.replace(/_/g,' ');
    const controller=new AbortController(),previews={},errors={};
    const groupId='mw-choice-'+Math.random().toString(36).slice(2);
    let current=options.item,closed=false,busy=false,overlay,menuVersion=0,fetchProgress=null;
    for(const [id,data] of Object.entries(current.provider_snapshots||{}))if(data&&typeof data==='object')previews[id.replace(/^personal\//,'')]=data;
    const headerStates=new Map(),fetching=new Set(),cachedProviders=new Set(Object.keys(previews));
    const body=el('div',null,'mw-panel mw-enrichment');
    if(!document.getElementById('mw-matrix-css')){
      const css=el('style');css.id='mw-matrix-css';css.textContent='.mw-matrix-scroll{min-width:0;overflow:auto;max-height:62vh;border:1px solid var(--border);border-radius:6px}.mw-matrix{border-collapse:separate;border-spacing:0;width:100%;font-size:13px}.mw-matrix th,.mw-matrix td{padding:10px;vertical-align:top;border-right:1px solid var(--border);border-bottom:1px solid var(--border);min-width:180px;max-width:230px;overflow-wrap:anywhere}.mw-matrix thead th{position:sticky;top:0;z-index:3;background:var(--bg-elevated);text-align:left}.mw-matrix th:first-child{position:sticky;left:0;z-index:2;min-width:125px;max-width:160px;background:var(--bg-elevated)}.mw-matrix thead th:first-child{z-index:4}.mw-matrix td[data-provider]{cursor:pointer}.mw-matrix td.selected{background:var(--bg-secondary);box-shadow:inset 0 0 0 2px var(--accent)}.mw-matrix-choice{display:flex;align-items:center;gap:6px;margin-bottom:8px;font-weight:600}.mw-matrix img{width:96px;max-height:130px;object-fit:contain;display:block}.mw-matrix details{font-size:12px}.mw-matrix details pre{max-height:220px;overflow:auto;white-space:pre-wrap}.mw-matrix-rank{display:inline-block;padding:1px 6px;border:1px solid var(--accent);border-radius:8px;font-size:11px;margin-left:auto}.mw-matrix-menu{margin-left:auto;padding:1px 6px!important}.mw-matrix-note{color:var(--text-secondary);font-size:12px}.mw-matrix-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.mw-matrix-toolbar input{flex:1;min-width:180px}.mw-matrix-recipe{border-top:1px solid var(--border);padding-top:8px}.mw-matrix-recipe summary{cursor:pointer}.mw-matrix-rule{display:grid;grid-template-columns:140px minmax(0,1fr);gap:10px;padding:8px 0}.mw-matrix-priority{display:flex;gap:4px;align-items:center;flex-wrap:wrap}.mw-matrix-priority select{max-width:180px}.mw-matrix-current{min-width:180px}.mw-matrix-recipe .mw-row{margin:6px 0}.mw-matrix td{user-select:text}.mw-matrix-queries{border:1px solid var(--border);border-radius:6px;padding:6px 10px}.mw-matrix-queries summary{cursor:pointer;font-weight:600}.mw-matrix-queries textarea{width:100%;box-sizing:border-box;font-family:var(--font-mono,monospace);resize:vertical}.mw-matrix-queries .mw-matrix-toolbar{margin-top:6px}@media(max-width:600px){.mw-matrix th,.mw-matrix td{min-width:160px}.mw-matrix th:first-child{min-width:100px}.mw-matrix-rule{grid-template-columns:1fr}}';document.head.append(css);
    }
    body.append(el('p','Click a value to use it. Right-click a provider cell to set its fallback priority; numbered badges show the order. Current keeps the existing value.'));
    const toolbar=el('div',null,'mw-matrix-toolbar'),filter=el('input',null,'mw-input');filter.type='search';filter.placeholder='Find a field...';filter.setAttribute('aria-label','Find enrichment field');
    const fetchAll=btn('Fetch all previews',()=>fetchPreviews([...providers.keys()]));
    const clearSelection=btn('Clear selection',()=>{for(const row of rows.values())row.choice='keep';render();});
    const status=el('span','Cached values are shown. Fetch previews to compare fresh values.','mw-matrix-note');status.setAttribute('role','status');toolbar.append(filter,fetchAll,clearSelection,status);body.append(toolbar);
    const lookupNotes=new Map();
    const search=options.queryAction?AppUIMediaWorkflow.searchTextEditor(options,{itemId:current.id,fetchLabel:'Fetch all with this text',onFetch:()=>fetchPreviews([...providers.keys()]),onLookups(lookups){for(const [id,node] of lookupNotes){const plan=lookups[id]||[];node.textContent=plan.length?'First: '+plan.join(', '):'Search text only';}}}):null;
    if(search)body.append(search.el);
    const progressHost=el('div');progressHost.hidden=true;body.append(progressHost);
    const scroll=el('div',null,'mw-matrix-scroll'),table=el('table',null,'mw-matrix');table.setAttribute('aria-label','Enrichment provider comparison');scroll.append(table);body.append(scroll);
    const head=el('thead'),header=el('tr');head.append(header);table.append(head);
    header.append(el('th','Field'),el('th','Current value'));
    for(const [id,provider] of providers){
      const th=el('th'),link=el('a',label(id));link.href=appUrl(provider.appId||'personal/'+id);link.target='_blank';link.rel='noopener';
      const state=el('div',null,'mw-matrix-note');state.dataset.providerStatus=id;state.setAttribute('aria-live','polite');headerStates.set(id,state);
      const lookup=el('div',null,'mw-matrix-note');lookupNotes.set(id,lookup);
      th.append(link,state,lookup,btn('Fetch',()=>fetchPreviews([id])));header.append(th);
    }
    for(const th of header.children)th.scope='col';
    const tbody=el('tbody');table.append(tbody);
    const advanced=el('details',null,'mw-matrix-recipe');advanced.append(el('summary','Auto-Enrich recipe settings'));
    advanced.append(el('p','Optional: order providers for automatic enrichment. Value selection in the table does not change this order.'));
    const overwrite=el('input');overwrite.type='checkbox';overwrite.checked=!!recipe.overwrite;
    const overwriteLabel=el('label','Replace existing values during automatic enrichment');overwriteLabel.prepend(overwrite);advanced.append(overwriteLabel);
    const rules=el('div');advanced.append(rules,btn('Save recipe',saveRecipe));body.append(advanced);
    function value(info,key){return key==='stream'?info?.embed_url||info?.stream_url:key==='imdb_rating'?info?.imdb_rating??info?.rating:info?.[key];}
    function present(v){return v!=null&&v!==''&&(!Array.isArray(v)||v.length>0);}
    function format(v){return Array.isArray(v)?v.map(x=>x&&typeof x==='object'?x.name_ko||x.name||x.title||JSON.stringify(x):String(x)).join(', '):v&&typeof v==='object'?JSON.stringify(v,null,2):String(v??'');}
    function display(host,v,key){
      host.replaceChildren();if(!present(v)){host.append(el('span','No value','mw-matrix-note'));return;}
      if(['poster','cover','thumbnail'].includes(key)&&typeof v==='string'){
        try{const url=new URL(v,location.href);if(['http:','https:'].includes(url.protocol)){const img=el('img');img.src=url.href;img.alt=key+' preview';img.loading='lazy';img.referrerPolicy='no-referrer';host.append(img);return;}}catch(_){}
      }
      const text=format(v);if(text.length>180){const details=el('details');details.append(el('summary',text.slice(0,120)+'...'),el('pre',text));host.append(details);}else host.append(el('span',text));
    }
    function drafts(){return Object.fromEntries([...rows].map(([key,row])=>[key,chain(row.input.value)]));}
    function selected(){return [...rows].filter(([,row])=>row.choice!=='keep');}
    function providerStatuses(){
      for(const [id,node] of headerStates){
        const info=previews[id];let state='Not fetched',kind='empty';
        if(fetching.has(id)){state='Fetching...';kind='loading';}
        else if(errors[id]){state=info?'Fetch failed - cached values':'Fetch failed';kind='error';}
        else if(info){state=info.stale?'Stale cache':info.partial?'Partial metadata':cachedProviders.has(id)||info.cached?'Cached':'Ready';kind=info.stale?'stale':info.partial?'partial':'ready';}
        const transport=info?.via==='cdp'?'CDP':info?.via==='http'?'HTTP':info?.via==='suggestion'?'Suggestions':'';
        node.textContent=state+(transport?' - '+transport:'');node.dataset.state=kind;
        const fetched=Number(info?.fetched_at);node.title=errors[id]||info?.warning||(Number.isFinite(fetched)&&fetched>0?'Fetched '+new Date(fetched*1000).toLocaleString():'');
      }
    }
    function actions(){
      if(!overlay)return;
      const apply=overlay.querySelector('.ui-dialog-primary');const selections=selected(),missing=selections.some(([key,row])=>!present(value(previews[row.choice],key)));
      apply.textContent='Apply '+selections.length+' selected field'+(selections.length===1?'':'s');apply.disabled=busy||!selections.length||missing;
      for(const button of overlay.querySelectorAll('.ui-dialog-footer button'))if(button!==apply&&button.textContent!=='Close')button.disabled=busy;
      for(const button of body.querySelectorAll('button'))button.disabled=busy||button.dataset.boundary==='disabled';
      clearSelection.disabled=busy||!selections.length;
      for(const radio of body.querySelectorAll('input[type=radio]'))radio.disabled=busy||radio.dataset.unavailable==='true';
    }
    function choose(key,id){
      const row=rows.get(key);if(row.choice===id)return;row.choice=id;
      render();
      if(id!=='keep'&&!previews[id]&&!busy)void fetchPreviews([id]);
    }
    async function priorityMenu(event,key,id,anchor) {
      event?.preventDefault?.();event?.stopPropagation?.();if(closed||busy)return;
      const version=++menuVersion;
      try {
        await AppUIAssets.load('contextMenu');
        if(closed||busy||version!==menuVersion)return;
        const row=rows.get(key),order=chain(row.input.value),old=order.indexOf(id);
        function setRank(rank){if(closed||busy)return;const next=chain(row.input.value).filter(p=>p!==id);next.splice(Math.min(rank,next.length),0,id);row.input.value=next.join(', ')||'keep';render();message('Priority updated for '+fieldLabel(key)+'. Save recipe to keep this order.');}
        const items=[{label:fieldLabel(key)+' - '+label(id),disabled:true},{separator:true}];
        const count=Math.min(providers.size,order.length+(old<0?1:0));
        for(let rank=0;rank<count;rank++)items.push({label:rank===0?'Set priority 1 (first choice)':'Set priority '+(rank+1)+' (fallback)',disabled:old===rank,action:()=>setRank(rank)});
        items.push({label:'Remove from fallback order',disabled:old<0,action(){row.input.value=chain(row.input.value).filter(p=>p!==id).join(', ')||'keep';render();message('Priority removed. Save recipe to keep this order.');}},{separator:true},{label:'Use this value now',disabled:!present(value(previews[id],key)),action:()=>choose(key,id)},{label:'Fetch provider preview',action:()=>fetchPreviews([id])});
        const rect=anchor.getBoundingClientRect();
        AppUIContextMenu.show({target:anchor,clientX:event?.clientX??rect.left,clientY:event?.clientY??rect.bottom},items,{signal:controller.signal});
      }catch(error){if(!closed)tell(error.message,'err');}
    }
    function drawCell(td,key,id){
      const row=rows.get(key),data=id==='keep'?value(current,key):value(previews[id],key);td.replaceChildren();td.classList.toggle('selected',row.choice===id);
      const control=el('div',null,'mw-matrix-choice'),radio=el('input');radio.type='radio';radio.name=groupId+'-'+key;radio.value=id;radio.checked=row.choice===id;radio.dataset.unavailable=String(id!=='keep'&&!!previews[id]&&!present(data));radio.disabled=radio.dataset.unavailable==='true';radio.setAttribute('aria-label',(id==='keep'?'Keep current':('Use '+label(id)))+' for '+key);radio.onchange=()=>choose(key,id);
      control.append(radio,el('span',id==='keep'?'Keep current':radio.disabled?'No value':row.choice===id?'Selected':'Use this value'));
      if(id!=='keep'){const rank=chain(row.input.value).indexOf(id);if(rank>=0){const badge=el('span',String(rank+1),'mw-matrix-rank');badge.title='Fallback priority '+(rank+1);badge.setAttribute('aria-label','Priority '+(rank+1)+' for '+fieldLabel(key));control.append(badge);}const menu=btn('...',event=>priorityMenu(event,key,id,td));menu.classList.add('mw-matrix-menu');menu.setAttribute('aria-label','Priority menu for '+label(id)+' - '+fieldLabel(key));control.append(menu);}
      td.append(control);
      const preview=el('div');display(preview,data,key);td.append(preview);
      if(id!=='keep'&&previews[id]?.partial){const note=el('div','Partial metadata','mw-matrix-note');note.title=previews[id].warning||'Some fields are unavailable from this provider';td.append(note);}
      if(id!=='keep'&&!previews[id])preview.replaceChildren(el('span',errors[id]||'Not fetched yet','mw-matrix-note'));
      if(id!=='keep'){td.tabIndex=0;td.setAttribute('aria-haspopup','menu');td.oncontextmenu=event=>priorityMenu(event,key,id,td);td.onkeydown=event=>{if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))void priorityMenu(event,key,id,td);};}
      td.onclick=event=>{if(radio.disabled)return;const sel=getSelection();if(sel&&!sel.isCollapsed&&td.contains(sel.anchorNode))return;if(!event.target.closest('input,label,a,button,summary,details'))choose(key,id);};
    }
    function render(){
      providerStatuses();
      for(const [key,row] of rows){
        drawCell(row.current,key,'keep');for(const [id,cell] of row.cells)drawCell(cell,key,id);
        const priorities=chain(row.input.value);row.priorities.replaceChildren();
        const change=next=>{row.input.value=[...new Set(next)].join(', ')||'keep';render();};
        priorities.forEach((id,index)=>{
          const group=el('div',null,'mw-matrix-priority'),picker=el('select',null,'mw-select');picker.setAttribute('aria-label',(index===0?'First provider':'Fallback '+index)+' for '+key);
          for(const provider of providers.keys()){const option=el('option',label(provider));option.value=provider;option.selected=provider===id;picker.append(option);}
          picker.onchange=()=>{const next=[...priorities];next[index]=picker.value;change(next);};
          const up=btn('Up',()=>{const next=[...priorities];[next[index-1],next[index]]=[next[index],next[index-1]];change(next);});up.dataset.boundary=index===0?'disabled':'';up.disabled=index===0;up.setAttribute('aria-label','Move '+id+' earlier for '+key);
          group.append(el('span',String(index+1)+'.'),picker,up,btn('Remove',()=>change(priorities.filter((_,i)=>i!==index))));row.priorities.append(group);
        });
        const add=el('select',null,'mw-select');add.setAttribute('aria-label','Add fallback for '+key);const empty=el('option','Add provider...');empty.value='';add.append(empty);
        for(const id of providers.keys())if(!priorities.includes(id)){const option=el('option',label(id));option.value=id;add.append(option);}
        add.onchange=()=>{if(add.value)change([...priorities,add.value]);};row.priorities.append(add);
      }
      actions();
    }
    for(const [key,raw] of Object.entries(recipe.fields||{})){
      const priorities=chain(raw),tr=el('tr');tr.dataset.field=key;const name=el('th',fieldLabel(key));name.scope='row';tr.append(name);
      const currentCell=el('td',null,'mw-enrich-current mw-matrix-current');tr.append(currentCell);const cells=new Map();
      for(const id of providers.keys()){const td=el('td');td.dataset.provider=id;cells.set(id,td);tr.append(td);}tbody.append(tr);
      const input=el('input');input.type='hidden';input.value=priorities.join(', ')||'keep';input.setAttribute('aria-label','Providers for '+key);
      const rule=el('div',null,'mw-matrix-rule'),priorityHost=el('div');rule.append(el('strong',fieldLabel(key)),priorityHost,input);rules.append(rule);
      rows.set(key,{tr,current:currentCell,cells,input,priorities:priorityHost,choice:'keep'});
    }
    filter.oninput=()=>{const q=filter.value.trim().toLowerCase();for(const [key,row] of rows)row.tr.hidden=!(key+' '+fieldLabel(key)).toLowerCase().includes(q);};
    function message(text){if(!closed)status.textContent=text;}
    async function fetchPreviews(ids){
      if(busy||closed)return;busy=true;for(const id of ids)fetching.add(id);providerStatuses();actions();message('Fetching '+ids.map(label).join(', ')+'...');
      fetchProgress?.destroy();progressHost.hidden=false;fetchProgress=AppUIProgressBar.create({label:'Fetching provider previews',max:ids.length,value:0,indeterminate:true,meta:'0 / '+ids.length+' providers',detail:'Waiting for the provider job...'});progressHost.replaceChildren(fetchProgress.el);
      try{
        const r=await AppUIApi.runJob(options.appId,'enrich_preview',{id:current.id,providers:ids,refresh:true,confirm:true,...(search?search.args():{})},{timeout:1800,signal:controller.signal,onProgress(progress,job){
          if(closed)return;
          if(!progress||job?.status==='pending'||job?.status==='claimed'){fetchProgress.update({indeterminate:true,detail:job?.status==='pending'?'Queued - waiting to fetch providers...':'Fetching provider previews...'});return;}
          const total=Number(progress.total)||ids.length,done=Math.min(total,Math.max(0,Number(progress.done)||0));
          fetchProgress.update({max:total,value:done,indeterminate:done===0,meta:done+' / '+total+' providers',detail:progress.detail||'Fetching provider previews...'});
        }});
        if(closed)return;if(!r?.ok)throw Error(r?.error||r?._error||'Preview failed');
        for(const id of ids){delete previews[id];delete errors[id];cachedProviders.delete(id);}for(const [id,info] of Object.entries(r.providers||{})){previews[id]={fetched_at:Date.now()/1000,...info};if(info.cached||info.stale)cachedProviders.add(id);}Object.assign(errors,r.errors||{});
        for(const [key,row] of rows)if(ids.includes(row.choice)&&!present(value(previews[row.choice],key)))row.choice='keep';
        const failures=Object.keys(r.errors||{}).length;
        if(failures===ids.length)fetchProgress.update({indeterminate:false,value:ids.length,tone:'error',meta:ids.length+' / '+ids.length+' providers - all failed',detail:'No previews fetched. Provider columns show the errors.'});
        else if(failures)fetchProgress.update({indeterminate:false,value:ids.length,tone:'warning',meta:ids.length+' / '+ids.length+' providers - '+failures+' failed',detail:'Fetch complete with some provider errors.'});
        else fetchProgress.complete('Provider previews ready.',ids.length+' / '+ids.length+' providers');
        message(Object.keys(r.errors||{}).length?'Some providers could not be fetched. Their columns show the errors.':'Previews ready. Click the values you want to use.');render();
      }catch(error){if(!closed){fetchProgress.fail(error.message);for(const id of ids)errors[id]=error.message;message(error.message);render();}}
      finally{busy=false;for(const id of ids)fetching.delete(id);if(!closed){providerStatuses();actions();}}
    }
    async function apply(){
      if(busy||closed)return;const selections=selected();if(!selections.length)return;
      if(selections.some(([key,row])=>!present(value(previews[row.choice],key)))){message('Fetch a value for each selected field before applying.');return;}
      busy=true;actions();message('Applying selected values...');
      try{
        const fields=Object.fromEntries(selections.map(([key,row])=>[key,[row.choice]]));
        const r=await AppUIApi.runJob(options.appId,'enrich_selective',{id:current.id,fields,prefetched:{...previews},overwrite:true,save_recipe:false,category:options.category,confirm:true},{timeout:1800,signal:controller.signal});
        if(closed)return;if(!r?.ok)throw Error(r?.error||r?._error||'Apply failed');
        if(r.item)current=r.item;else current={...current,...Object.fromEntries(selections.map(([key,row])=>[key,value(previews[row.choice],key)]))};
        for(const [key] of selections)rows.get(key).choice='keep';render();message('Updated '+((r.applied_fields||[]).join(', ')||'selected fields')+'.');await options.onDone?.();
      }catch(error){if(!closed){message(error.message);tell(error.message,'err');}}
      finally{busy=false;if(!closed)actions();}
    }
    async function saveRecipe(){
      if(busy||closed)return;busy=true;actions();message('Saving default recipe...');
      try{const r=await options.api('enrich_recipe_save',{fields:drafts(),overwrite:overwrite.checked,category:options.category,confirm:true});if(r?.ok===false)throw Error(r.error||r._error||'Recipe save failed');message('Default recipe saved. Item values were not changed.');}
      catch(error){message(error.message);}finally{busy=false;if(!closed)actions();}
    }
    if(search)void search.load();
    render();overlay=AppUIDialog.show({title:'Compare enrichment - '+(current.code||current.title||current.slug),body,width:'1600px',buttons:[{text:'Apply selected fields',primary:true,action(){void apply();return false;}},{text:'Save recipe',action(){void saveRecipe();return false;}},{text:'Close'}],onClose(){closed=true;menuVersion++;controller.abort();fetchProgress?.destroy();}});actions();return overlay;
  };
})();
