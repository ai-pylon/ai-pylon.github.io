/* Review workspace: presentation/selection only; Drive mutations stay in the original confirmed actions. */
(() => {
  'use strict';
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(text,fn)=>{const b=el('button',text,'dd-button dd-small');b.type='button';b.onclick=fn;return b;};
  const path=c=>[c.path,c.name].filter(Boolean).join('/');
  function create(a){
    const names={folders:'Folders',subsets:'Contained',files:'Files',all:'All views',history:'History'};
    let active=globalThis.AppUIStorage?.get('drive-dupes-active-view','folders')||'folders';if(!names[active])active='folders';
    const loaded=new Set(),loading=new Map(),tabs=new Map(),history=[];
    let restoring=false,pending=null,summaryTimer=null,summaryVersion=0,anchor=null,issuesOverlay=null;
    const nav=el('nav',null,'dd-view-tabs');nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Duplicate views');
    for(const [id,name] of Object.entries(names)){
      const b=button(name,()=>show(id));b.setAttribute('role','tab');b.setAttribute('aria-label',name);b.setAttribute('aria-controls','dd-view-'+id);tabs.set(id,b);nav.append(b);
      if(id!=='all'){a.panels[id].id='dd-view-'+id;a.panels[id].dataset.workspaceView=id;a.panels[id].setAttribute('role','tabpanel');}
    }
    a.main.insertBefore(nav,a.panels.folders);
    const intro=[...a.main.children].find(n=>n.tagName==='P'&&!n.classList.contains('dd-eyebrow'));
    if(intro){const help=el('details',null,'dd-workspace-help');help.append(el('summary','How duplicate detection works'));intro.before(help);help.append(intro);}

    const filterBlocks={};
    for(const id of ['folders','subsets','files']){
      const form=a.filters[id],heading=form.previousElementSibling,block=el('section',null,'dd-context-filter');
      block.append(heading,form);a.right.append(block);filterBlocks[id]=block;
    }
    filterBlocks.folders.append(a.cleanupTools,a.preferences);
    const dock=el('section',null,'dd-selection-dock');dock.setAttribute('aria-label','Selection toolbar');dock.setAttribute('role','region');
    const totals=el('strong','No items selected'),space=el('span',null,'dd-muted');space.setAttribute('role','status');
    const review=button('Review selection',()=>reviewSelection()),clear=button('Clear all selections',()=>selectionAction(()=>clearScope('all'))),undo=button('Undo selection',()=>undoSelection()),issuesButton=button('Selection issues',()=>openIssues());
    undo.title='Undo the last checkbox selection (Ctrl/Cmd+Z)';undo.dataset.selectionHistory='ignore';review.dataset.selectionHistory='ignore';issuesButton.dataset.selectionHistory='ignore';
    dock.append(totals,space,review,clear,undo,issuesButton);a.main.append(dock);a.main.classList.add('dd-workspace');
    const issueSection=el('section',null,'dd-selection-issues'),issueHeading=el('h3','Selection issues'),issueList=el('div');issueSection.append(issueHeading,issueList);a.left.append(issueSection);
    const health=el('section',null,'dd-update-health'),healthTitle=el('strong','Checking update status'),healthDetail=el('p',null,'dd-muted'),progress=el('progress'),retry=button('Retry update',()=>a.retry());
    progress.setAttribute('aria-label','Catalog update progress');health.append(healthTitle,healthDetail,progress,retry);a.top.append(health);
    const catalogDetails=el('details',null,'dd-catalog-details');catalogDetails.append(el('summary','Catalog details & selection backup'),...a.summaryNodes);
    for(const p of [...a.top.children].filter(n=>n.tagName==='P'&&!n.getAttribute('role')))catalogDetails.append(p);
    a.top.append(catalogDetails);
    function state(){return a.state();}
    function snap(){const s=state();return {folders:new Map(s.folders),files:new Map(s.files),subsets:new Map(s.subsets),keepers:new Map([...s.subsets].map(([id,v])=>[id,v.keepSel.value]))};}
    function signature(s){return JSON.stringify(['folders','files','subsets'].map(k=>[k,[...s[k].keys()].sort()]).concat([[...s.keepers].sort()]));}
    function commit(before){if(!restoring&&signature(before)!==signature(snap())&&(!history.length||signature(history.at(-1))!==signature(before))){history.push(before);if(history.length>20)history.shift();}selectionChanged();}
    function selectionAction(fn){if(state().working)return;const before=pending||snap();pending=null;restoring=true;try{fn();}finally{restoring=false;commit(before);}}
    function capture(e){
      if(restoring||pending||e.target.closest?.('[data-selection-history="ignore"]'))return;
      pending=snap();setTimeout(()=>{const before=pending;pending=null;if(before)commit(before);},0);
    }
    for(const host of [a.main,a.left,a.right]){host.addEventListener('click',capture,true);host.addEventListener('change',capture,true);}
    function restore(snapshot){
      restoring=true;const s=state();
      try{
        for(const kind of ['folders','files','subsets']){s[kind].clear();snapshot[kind].forEach((v,id)=>s[kind].set(id,v));}
        for(const g of s.folderGroups){for(const c of g.copies){if(c._cb?.isConnected){c._cb.checked=s.folders.has(c.id);if(c._cb.checked)s.folders.set(c.id,{g,c,cb:c._cb});}}a.updateFolder(g);}
        for(const g of s.fileGroups){for(const c of g.copies){if(c._cb?.isConnected){c._cb.checked=s.files.has(c.id);if(c._cb.checked)s.files.set(c.id,{g,c,bytes:g.bytes,box:c._cb});}}g._syncAll?.();}
        for(const g of s.subsetGroups){const v=g._selection;if(!v?.cb.isConnected)continue;v.cb.checked=s.subsets.has(g.folder.id);if(v.cb.checked){v.keepSel.value=snapshot.keepers.get(g.folder.id)||v.keepSel.value;s.subsets.set(g.folder.id,v);}}
        a.updateSelections();
      }finally{restoring=false;selectionChanged();}
    }
    function undoSelection(){if(state().working)return;const current=signature(snap());while(history.length&&signature(history.at(-1))===current)history.pop();if(!history.length){selectionChanged();return;}const before=history.pop();pending=null;restore(before);}
    function clearScope(scope){const saved=snap();for(const k of ['folders','files','subsets'])if(scope==='all'||scope===k)saved[k].clear();if(scope==='history')return;restore(saved);}
    function issues(){
      const s=state(),out=[],allIds=new Set([...s.folders.keys(),...s.subsets.keys()]);
      for(const [kind,map] of [['folders',s.folders],['files',s.files]]){
        const groups=new Map([...map.values()].map(v=>[v.g.key,v.g]));
        for(const g of groups.values()){
          if(g.copies.length<g.copies_total)out.push({kind,g,reason:'Incomplete results: load or inspect all copies before choosing a keeper.'});
          if(g.copies.filter(c=>map.has(c.id)).length===g.copies_total)out.push({kind,g,reason:'Every copy is checked. Uncheck a keeper before trashing this group.'});
        }
      }
      for(const v of s.subsets.values())if(allIds.has(v.keepSel.value))out.push({kind:'subsets',g:v.g,reason:'The kept container is also selected. Choose an unselected keeper.'});
      return out;
    }
    function rowForIssue(issue){return issue.kind==='folders'?issue.g._box:issue.kind==='files'?issue.g._box:issue.g._box;}
    function jump(issue){
      if(issuesOverlay){AppUIDialog.close(issuesOverlay);issuesOverlay=null;}
      show(issue.kind,false);let node=rowForIssue(issue);
      if(!node?.isConnected){a.showSelected(issue.kind);node=rowForIssue(issue);}
      if(node?.isConnected){a.main.querySelectorAll('.dd-row-focus').forEach(n=>n.classList.remove('dd-row-focus'));node.classList.add('dd-row-focus');node.scrollIntoView({behavior:'smooth',block:'center'});node.querySelector('input')?.focus({preventScroll:true});}
    }
    function drawIssues(host){
      host.replaceChildren();const list=issues();
      if(!list.length){host.append(el('p','No selection issues.','dd-muted'));return;}
      for(const item of list){const b=button(names[item.kind]+': '+item.reason,()=>jump(item));b.dataset.selectionHistory='ignore';host.append(b);}
    }
    function openIssues(){const body=el('div',null,'dd-issue-dialog');drawIssues(body);issuesOverlay=AppUIDialog.show({title:'Selection issues',body,width:'720px',buttons:[{text:'Close'}]});}
    function selectionChanged(){
      const s=state(),count=s.folders.size+s.files.size+s.subsets.size;
      totals.textContent=count?`${s.folders.size} folders / ${s.subsets.size} contained / ${s.files.size} files selected`:'No items selected';
      review.disabled=!count;clear.disabled=!count||s.working;undo.disabled=!history.length||s.working;
      const list=issues();issuesButton.textContent='Issues ('+list.length+')';drawIssues(issueList);
      for(const kind of ['folders','files'])for(const g of s[kind==='folders'?'folderGroups':'fileGroups'])g._box?.classList.toggle('dd-selection-issue',list.some(i=>i.g===g));
      for(const [kind,b] of tabs){const n=s[kind]?.size||0;b.textContent=names[kind]+(n?' / '+n:'');}
      clearTimeout(summaryTimer);const version=++summaryVersion,ids=[...new Set([...s.folders.keys(),...s.subsets.keys(),...s.files.keys()])];
      if(!ids.length){space.textContent='';return;}
      space.textContent='Calculating unique selected size...';
      summaryTimer=setTimeout(async()=>{try{const r=await a.api('selection_summary',{ids});if(version===summaryVersion)space.textContent=a.bytes(r.bytes)+' in '+r.files+' unique files'+(r.missing_ids.length?' / '+r.missing_ids.length+' missing items':'')+' / overlaps counted once';}catch(e){if(version===summaryVersion)space.textContent='Size unavailable: '+e.message;}},300);
    }
    function reviewSelection(){
      const body=el('div',null,'dd-selection-review'),s=state();body.append(el('p','Review checkboxes before using the existing trash actions. This estimate counts overlapping selections once.'));
      if(issues().length){const box=el('div');body.append(box);drawIssues(box);}
      for(const kind of ['folders','subsets','files']){
        const selected=[...s[kind].values()];if(!selected.length)continue;
        body.append(el('h3',names[kind]+' ('+selected.length+')'));const list=el('div');body.append(list);let offset=0;
        const more=button('Show more selected items',append);body.append(more);
        function append(){for(const v of selected.slice(offset,offset+100)){const c=v.c||v.g.folder;list.append(el('p',path(c)||c.id,'dd-path'));}offset+=100;more.hidden=offset>=selected.length;}
        append();
      }
      AppUIDialog.show({title:'Review selection',body,width:'850px',buttons:[{text:'Close'}]});
    }
    async function load(kind){if(loaded.has(kind))return;if(loading.has(kind))return loading.get(kind);const p=Promise.resolve(a.load(kind)).then(()=>loaded.add(kind)).finally(()=>loading.delete(kind));loading.set(kind,p);return p;}
    function loadActive(){return active==='all'?Promise.all(['folders','subsets','files','history'].map(load)):load(active);}
    function show(id,fetch=true){
      if(!names[id])return;active=id;anchor=null;globalThis.AppUIStorage?.set('drive-dupes-active-view',id);
      for(const [key,panel] of Object.entries(a.panels))panel.hidden=id!=='all'&&id!==key;
      for(const [key,block] of Object.entries(filterBlocks))block.hidden=id!=='all'&&id!==key;
      for(const [key,b] of tabs){b.setAttribute('aria-selected',String(key===id));b.tabIndex=key===id?0:-1;}
      a.keywordTools.hidden=id==='history';a.mode.hidden=id==='history';a.autoLabel.hidden=id==='history';a.scope.value=id==='all'?'all':id==='history'?'all':id;
      a.folderNav.hidden=id!=='folders'&&id!=='all';a.left.querySelector('h2').textContent=(id==='folders'||id==='all')?'Duplicate folders':'Selection & issues';dock.hidden=id==='history';
      if(fetch)void loadActive().catch(e=>a.tell(e.message));selectionChanged();
    }
    nav.addEventListener('keydown',e=>{const keys=Object.keys(names),index=keys.indexOf(active);let next=null;if(e.key==='ArrowRight')next=keys[(index+1)%keys.length];if(e.key==='ArrowLeft')next=keys[(index+keys.length-1)%keys.length];if(e.key==='Home')next=keys[0];if(e.key==='End')next=keys.at(-1);if(next){e.preventDefault();show(next);tabs.get(next).focus();}});
    a.main.addEventListener('click',e=>{
      const cb=e.target.closest('input[data-file],input[data-folder],input[data-subset]');if(!cb||state().working)return;
      const kind=cb.dataset.file?'file':cb.dataset.folder?'folder':'subset',id=cb.dataset[kind];
      if(e.shiftKey&&anchor?.kind===kind){const boxes=[...a.main.querySelectorAll('input[data-'+kind+']')].filter(b=>!b.closest('[data-workspace-view]')?.hidden);const start=boxes.findIndex(b=>b.dataset[kind]===anchor.id),end=boxes.indexOf(cb);if(start>=0&&end>=0){const on=cb.checked;for(const b of boxes.slice(Math.min(start,end),Math.max(start,end)+1)){if(b.checked!==on){b.checked=on;b.dispatchEvent(new Event('change',{bubbles:true}));}}}}
      else anchor={kind,id};
    });
    for(const host of [a.main,a.left,a.right])host.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&!e.target.closest('textarea,[contenteditable="true"],input:not([type="checkbox"]):not([type="radio"]):not([type="button"])')&&history.length){e.preventDefault();undoSelection();}
    });
    function selectMatches(kind,g,on){selectionAction(()=>{const terms=a.keywords(),fallback=a.matcher(kind);if(!terms.length&&!fallback){a.tell('Enter checkbox keywords or a name/path filter first.');return;}for(const c of g.copies){if(terms.length?!a.matches(path(c).normalize('NFC'),terms):!fallback(c))continue;const cb=c._cb;if(cb?.isConnected&&cb.checked!==on){cb.checked=on;cb.dispatchEvent(new Event('change',{bubbles:true}));}}});}
    function keep(kind,g,id){
      selectionAction(()=>{
        if(kind==='folders'){a.keepFolder(g,id);return;}
        if(kind==='subsets'){const v=g._selection;if(!g.containers.some(c=>c.id===id)||!v)return;v.keepSel.value=id;v.cb.checked=true;v.cb.dispatchEvent(new Event('change',{bubbles:true}));return;}
        if(g.copies.length<g.copies_total)return;
        for(const c of g.copies){c._cb.checked=c.id!==id;c._cb.dispatchEvent(new Event('change',{bubbles:true}));}
      });
    }
    function compare(kind,g,focus){
      const copies=kind==='subsets'?[g.folder,...g.containers]:g.copies;
      const chosen=(focus?[copies.find(c=>c.id===focus),...copies.filter(c=>c.id!==focus)]:copies).filter(Boolean).slice(0,4);
      const body=el('div'),message=el('p','Loading catalog comparison...','dd-muted'),columns=el('div',null,'dd-compare-grid');body.append(message,columns);
      const overlay=AppUIDialog.show({title:'Compare copies',body,width:'1100px',buttons:[{text:'Close'}]});
      async function fill(offset=0){try{
        const r=await a.api('compare',{ids:chosen.map(c=>c.id),offset,limit:50});if(!body.isConnected)return;
        message.textContent=(kind==='subsets'?'Contained-folder comparison. The kept container may include extra files.':'Matching catalog content. Review paths and dates before choosing a keeper.')+' Trash actions still re-check Drive.'+(copies.length>4?' Showing four copies; use Compare on another row to include that copy.':'');
        const matching=kind==='subsets'||r.items.every(item=>item.verifiable&&item.checksum&&item.checksum===r.items[0].checksum);
        if(!matching)message.textContent='These copies have changed or cannot be verified. Refresh the list before choosing a keeper.';
        columns.replaceChildren();
        for(const item of r.items){
          const card=el('section',null,'dd-compare-copy'),title=el('h3',item.name),drive=el('a','Open on Drive');drive.href='https://drive.google.com/open?id='+encodeURIComponent(item.id);drive.target='_blank';drive.rel='noopener noreferrer';
          card.append(title,el('p',path(item),'dd-path'),el('p',a.bytes(item.bytes)+' / '+item.files+' files'),el('p','Modified: '+(item.modified?a.when(Date.parse(item.modified)/1000):'Unknown')),el('p',item.verifiable?'Checksum available':'Contains items without a checksum','dd-muted'),el('code',item.checksum||'No checksum'),drive);
          const choose=button('Keep this copy',()=>{keep(kind,g,item.id);a.tell('Keeper selected. No files have been trashed.');});
          choose.disabled=!matching||state().working||(kind==='subsets'?item.id===g.folder.id:g.copies.length<g.copies_total);card.append(choose);
          if(item.entries){const content=el('div',null,'dd-compare-contents');for(const entry of item.entries){const row=el('div',null,'dd-compare-entry');row.append(el('strong',entry.relative),el('small',a.bytes(entry.bytes)),el('code',entry.digest||'No checksum'));content.append(row);}card.append(content);if(item.next_offset!=null)card.append(button('Next contents',()=>void fill(item.next_offset)));if(offset)card.append(button('First contents',()=>void fill(0)));}
          columns.append(card);
        }
      }catch(e){if(body.isConnected)message.textContent=e.message;}}
      void fill();return overlay;
    }
    function groupActions(kind,g,head){const tools=el('span',null,'dd-group-tools');const b=button('Compare',()=>compare(kind,g));b.dataset.selectionHistory='ignore';tools.append(b);if(kind!=='subsets')tools.append(button('Select matches',()=>selectMatches(kind,g,true)),button('Clear matches',()=>selectMatches(kind,g,false)));head.append(tools);}
    function renderStatus(s){
      let title='Up to date';if(s.sync_error)title='Update needs attention';else if(['pending','claimed'].includes(s.update_job_state))title='Update queued';else if(s.scan_running)title=s.incremental_ready?'Rebuilding full catalog':'Building baseline';else if(s.sync_running)title='Reading changes';else if(!s.incremental_ready)title='Baseline required';
      healthTitle.textContent=title;health.dataset.state=title;progress.hidden=!(s.scan_running||s.sync_running||s.scan_busy);progress.removeAttribute('value');
      const last=s.sync_updated_at||s.published_at;
      healthDetail.textContent=(s.scan_running?`${a.fmt(s.scan_items)} items / ${a.fmt(s.scan_pages)} pages. `:s.sync_running?`${a.fmt(s.sync_items)} changes / ${a.fmt(s.sync_pages)} pages. `:'')+(last?'Last successful catalog update: '+a.when(last)+'. ':'')+(!s.incremental_ready?'The first update builds a baseline; later updates read changes only. ':'')+(s.sync_error?'Retry resumes from the saved checkpoint. '+({drive_read_failed:'Drive could not be read. Check the connection and retry.',drive_provider_unavailable:'The Drive connection is unavailable.'}[s.sync_error]||s.sync_error):'');
      retry.hidden=!s.sync_error;retry.disabled=Boolean(s.scan_busy||s.sync_running);
    }
    show(active,false);selectionChanged();
    return {show,selectionChanged,selectionAction,groupActions,compare,keep,renderStatus,undoSelection,discardUndo(){history.length=0;pending=null;selectionChanged();},async refresh(){loaded.clear();await Promise.all([a.status(),loadActive()]);},async catalogChanged(){history.length=0;loaded.clear();await loadActive();selectionChanged();},markLoaded(kind){loaded.add(kind);}};
  }
  globalThis.DriveDupesWorkspace={create};
})();
