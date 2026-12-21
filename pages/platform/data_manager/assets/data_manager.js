(function(){
'use strict';
// Data Manager: the data folder's contents and its backups into a OneDrive-synced folder.
const BASE='/v1/apps/platform/data_manager/';
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const btn=(text,fn)=>{const e=node('button',text);e.type='button';e.addEventListener('click',fn);return e;};
const mb=b=>b==null?'?':b>=1073741824?(b/1073741824).toFixed(2)+' GB':(b/1048576).toFixed(1)+' MB';
const when=t=>t?new Date(t*1000).toLocaleString():'never';
async function api(op,args={}){
 const r=await fetch(BASE+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args),cache:'no-store'});
 if(!r.ok)throw Error('Request failed: HTTP '+r.status);
 const j=await r.json();if(!j||j.ok!==true)throw Error((j&&(j.error||j._error))||'Operation refused');return j;
}
async function confirmYes(text){
 if(window.AppUIDialog&&AppUIDialog.confirmAsync){const p=node('p',text);p.style.whiteSpace='pre-wrap';try{return await AppUIDialog.confirmAsync(p);}catch(_){}}
 return window.confirm(text);
}
function table(head,rows){
 const w=node('div',undefined,'am-table'),t=node('table'),h=node('tr');head.forEach(x=>h.append(node('th',x)));
 const th=node('thead');th.append(h);t.append(th);const b=node('tbody');
 rows.forEach(r=>{const tr=node('tr');r.forEach(c=>tr.append(c instanceof Node?(()=>{const td=node('td');td.append(c);return td;})():node('td',String(c))));b.append(tr);});
 t.append(b);w.append(t);return w;
}
function mount(el){
 el.classList.add('am');
 let st=null,busy=false,timer=null,disposed=false;
 const state=node('p','Loading…','am-muted'),feedback=node('p','','am-feedback'),backupsBox=node('div'),planBox=node('div'),jobLine=node('p','','am-state');
 state.setAttribute('role','status');feedback.setAttribute('role','alert');
 const say=(t,e=false)=>{feedback.textContent=t;feedback.classList.toggle('am-error',e);};
 async function act(label,fn){if(busy)return;busy=true;say(label+'…');try{await fn();}catch(e){say(e.message||label+' failed.',true);}finally{busy=false;}}
 // settings
 const tdir=node('input'),keep=node('input'),maxmb=node('input'),auto=node('select');
 tdir.setAttribute('aria-label','Backup folder');tdir.placeholder='e.g. your OneDrive folder\\pylon-server\\backups\\data';tdir.style.width='min(100%,40rem)';
 keep.type='number';keep.min='1';keep.max='100';keep.setAttribute('aria-label','Archives to keep');
 maxmb.type='number';maxmb.min='0';maxmb.setAttribute('aria-label','Largest file in MB');
 for(const [v,l] of [[0,'off'],[6,'every 6 hours'],[12,'every 12 hours'],[24,'daily'],[168,'weekly']]){const o=node('option',l);o.value=String(v);auto.append(o);}
 auto.setAttribute('aria-label','Automatic backups');
 const grid=node('div',undefined,'am-grid');
 for(const [l,i] of [['Backup folder (OneDrive syncs it)',tdir],['Archives to keep',keep],['Skip files larger than (MB, 0 = no limit)',maxmb],['Automatic backup',auto]]){const lab=node('label',l);lab.append(i);grid.append(lab);}
 const save=btn('Save settings',()=>act('Saving',async()=>{
  const body={confirm:true,target_dir:tdir.value.trim(),keep:Number(keep.value),max_file_mb:Number(maxmb.value),auto_hours:Number(auto.value)};
  await api('set_settings',body);say('Settings saved.');await load();}));
 const useOd=btn('Use OneDrive',()=>{if(st&&st.onedrive_default)tdir.value=st.onedrive_default;else say('No OneDrive folder found on this PC.',true);});
 // actions
 const run=btn('Back up now',()=>act('Starting backup',async()=>{
  if(!await confirmYes('Back up the data folder now into\n'+tdir.value+'\n\nSecret files are sealed with Windows DPAPI (only this Windows user can open them); the credential vault stays encrypted.'))return say('Cancelled.');
  await api('backup',{confirm:true});say('Backup started.');poll();}));
 const plan=btn('Preview (dry run)',()=>act('Planning',async()=>{const p=await api('plan');renderPlan(p);say('');}));
 const prune=btn('Prune old archives',()=>act('Pruning',async()=>{
  if(!await confirmYes('Delete the archives beyond the newest '+keep.value+'?'))return say('Cancelled.');
  const r=await api('prune',{confirm:true});say('Deleted '+r.deleted.length+' archive(s).');await load();}));
 function renderPlan(p){
  planBox.replaceChildren(node('h3','What a backup would hold: '+p.files+' files, '+mb(p.bytes)),
   table(['Area','Files','Size'],p.areas.map(a=>[a.area,a.files,mb(a.bytes)])),
   node('h3','Left out by the exclusions'),table(['Pattern','Files','Size'],p.excluded.map(e=>[e.pattern,e.files,mb(e.bytes)])),
   node('h3','Too big (over the size limit)'),node('p',p.too_big.map(t=>t.file+' ('+mb(t.bytes)+')').join(', ')||'none','am-muted'),
   node('h3','Sealed with DPAPI (never stored in plain form)'),node('p',(p.sealed.join(', ')||'none')+(p.dpapi?'':' - DPAPI unavailable here: these are left out'),'am-muted'));
 }
 function renderBackups(){
  const rows=(st.backups||[]).map(b=>{const v=btn('Verify',()=>act('Verifying',async()=>{const r=await api('verify',{name:b.name});say(r.ok?'OK: '+r.files+' files match the manifest ('+r.sealed+' sealed).':'FAILED: '+(r.error||('missing '+r.missing.length+', mismatched '+r.mismatch.length)),!r.ok);}));return [b.name,when(b.modified),mb(b.bytes),v];});
  backupsBox.replaceChildren(rows.length?table(['Archive','Written','Size',''],rows):node('p','No archives in the backup folder yet.','am-muted'));
 }
 function renderJob(j){
  if(!j||j.status==='idle'){jobLine.textContent='';return;}
  if(j.status==='running')jobLine.textContent='Backing up… '+(j.done||0)+' / '+(j.total||'?')+' files'+(j.current?' · '+j.current:'');
  else if(j.status==='done'){const r=j.result||{};jobLine.textContent='Last run: '+r.name+' · '+r.files+' files · '+mb(r.bytes)+' · '+r.sealed+' sealed · '+r.seconds+' s'+((r.errors||[]).length?' · '+r.errors.length+' file(s) unreadable':'');}
  else jobLine.textContent='Last run failed: '+(j.error||'?');
 }
 async function load(){
  try{st=await api('status');const s=st.settings;
   if(document.activeElement!==tdir)tdir.value=s.target_dir||'';keep.value=s.keep;maxmb.value=s.max_file_mb;auto.value=String(s.auto_hours||0);
   state.textContent='Data folder '+st.data_root+' · last backup '+when(st.last_at)+(st.age_hours!=null?' ('+st.age_hours+' h ago)':'')+' · '+(st.target_exists?'backup folder ready':'backup folder does not exist yet (created on the first backup)');
   renderBackups();renderJob(st.job);}
  catch(e){state.textContent='Unable to read status: '+e.message;}
 }
 async function poll(){clearTimeout(timer);if(disposed)return;try{const j=await api('job');renderJob(j);if(j.status==='running'){timer=setTimeout(poll,1500);return;}await load();}catch(_){timer=setTimeout(poll,3000);}}
 const sCard=node('section',undefined,'am-card'),aCard=node('section',undefined,'am-card'),bCard=node('section',undefined,'am-card');
 const acts=node('div',undefined,'am-actions');acts.append(run,plan,prune);
 sCard.append(node('h2','Settings'),grid,node('div',undefined,'am-actions'));sCard.lastChild.append(save,useOd);
 aCard.append(node('h2','Back up'),node('p','Logs, caches, temporary files and video media are left out; SQLite databases are copied consistently; an archive appears in the folder only when it is complete, so OneDrive uploads finished backups only.','am-muted'),acts,jobLine,planBox);
 bCard.append(node('h2','Archives in the backup folder'),backupsBox);
 el.append(node('h1','Data Manager'),node('p','This host\u2019s data folder and its backups. Nothing secret leaves this PC in plain form.','am-muted'),state,sCard,aCard,bCard,feedback);
 // ---- sync with other Pylon hosts ----
 const syncCard=node('section',undefined,'am-card'),syncList=node('div'),syncOut=node('div');
 const tName=node('input'),tApps=node('input'),tEx=node('input'),tDir=node('select'),tAuto=node('select');
 tName.placeholder='deploy target (appforge, remote, a PC)';tName.setAttribute('aria-label','Sync target');
 tApps.placeholder='apps: knowledge/*, ai/llm_server (empty = all)';tApps.setAttribute('aria-label','Apps to sync');
 tEx.placeholder='except: knowledge/kb';tEx.setAttribute('aria-label','Apps not to sync');
 for(const [v,l] of [['two-way','two-way (merge, conflicts held)'],['push','one-way: this host wins'],['pull','one-way: the target wins']]){const o=node('option',l);o.value=v;tDir.append(o);}
 for(const [v,l] of [[0,'manual'],[1,'hourly'],[6,'every 6 hours'],[24,'daily']]){const o=node('option',l);o.value=String(v);tAuto.append(o);}
 tDir.setAttribute('aria-label','Direction');tAuto.setAttribute('aria-label','Schedule');
 const list=v=>v.split(',').map(x=>x.trim()).filter(Boolean);
 async function typedName(target,text){
  if(!(window.AppUIDialog&&AppUIDialog.confirmAsync)){const v=window.prompt(text+'\n\nType '+target+' to continue:');return v!==null&&v.trim()===target;}
  const b=node('div'),p=node('p',text),i=node('input');p.style.whiteSpace='pre-wrap';i.setAttribute('aria-label','Type the target name to confirm');
  b.append(p,node('p','Type '+target+' to continue:'),i);const ok=await AppUIDialog.confirmAsync(b);return ok&&i.value.trim()===target;
 }
 // a call that writes to a target: a protected one (appforge, vm) answers confirm_required -> ask for the typed name
 async function guarded(op,args,target,what){
  try{return await api(op,args);}catch(e){
   if(!/is protected/.test(e.message))throw e;
   if(!await typedName(target,what+'\n\n'+target+' is protected.'))throw Error('Cancelled.');
   return api(op,Object.assign({},args,{confirm_target:target}));
  }
 }
 const saveT=btn('Save target',()=>act('Saving target',async()=>{
  const t=tName.value.trim();if(!t)return say('Enter a deploy target name.',true);
  await api('set_sync_target',{confirm:true,target:t,apps:list(tApps.value),exclude_apps:list(tEx.value),direction:tDir.value,auto_hours:Number(tAuto.value)});
  say('Sync settings saved for '+t+'.');await loadSync();}));
 async function showPlan(t){
  const r=await api('sync_plan',{target:t});
  const rows=Object.entries(r.apps).map(([a,p])=>[a,p.state+(p.first?' (first sync)':''),p.direction||'',p.to_target==null?'':p.to_target,p.to_here==null?'':p.to_here,(p.conflicts||[]).length||(p.error||'')]);
  syncOut.replaceChildren(node('h3','Plan for '+t+' (nothing written)'),rows.length?table(['App','State','Direction','Files to '+t,'Files to here','Conflicts'],rows):node('p','No app matches the selection.','am-muted'));
 }
 async function runSync(t){
  await guarded('sync_run',{confirm:true,target:t},t,'Sync the selected apps with '+t+' now? Apps without conflicts are written to both sides (each keeps its previous copy); apps with conflicts are held.');
  say('Sync with '+t+' started…');
  let j;do{await new Promise(r=>setTimeout(r,2000));j=await api('sync_job',{target:t});jobLine.textContent='Syncing '+t+'… '+(j.done||0)+' / '+(j.total||'?')+(j.current?' · '+j.current:'');}while(j.status==='running'&&!disposed);
  if(j.status==='failed')throw Error('Sync failed: '+j.error);
  const r=j.result||{};jobLine.textContent='';
  say('Sync with '+t+': '+r.synced.length+' synced, '+r.same+' already equal, '+r.held.length+' held for review, '+Object.keys(r.failed||{}).length+' failed.',Object.keys(r.failed||{}).length>0);
  await loadSync();
 }
 async function review(t,app){
  const d=await api('sync_conflict',{target:t,app});
  const box=node('div',undefined,'am-card'),sels={};
  box.append(node('h3',app+' on '+t+': '+d.conflicts.length+' conflicting file(s)'),node('p',d.take_local+' file(s) come from here and '+d.take_remote+' from '+t+' without conflict.','am-muted'));
  for(const path of d.conflicts){
   const s=node('select');for(const [v,l] of [['local','keep this host\u2019s'],['incoming','take '+t+'\u2019s'],['both','keep both (theirs as .conflict-'+t+')'],['delete','delete']]){const o=node('option',l);o.value=v;s.append(o);}
   sels[path]=s;s.setAttribute('aria-label','Choice for '+path);
   const view=btn('Compare',()=>act('Loading',async()=>{const f=(await api('sync_conflict',{target:t,app,path})).file;
    const side=x=>x.exists?(x.text!=null?x.text:'(binary, '+mb(x.bytes)+', sha256 '+x.sha256.slice(0,12)+')'):'(absent)';
    pre.textContent='--- this host\n'+side(f.local)+'\n\n--- '+t+'\n'+side(f.incoming);say('');}));
   const pre=node('pre','','am-log');const row=node('div',undefined,'am-actions');row.append(node('span',path,'am-key'),s,view);box.append(row,pre);
  }
  box.append(btn('Apply choices',()=>act('Applying',async()=>{
   const choices={};for(const [p,s] of Object.entries(sels))choices[p]=s.value;
   await guarded('sync_resolve',{confirm:true,target:t,app,token:d.token,choices},t,'Write the merged '+app+' to this host and '+t+'?');
   say(app+' resolved and synced.');syncOut.replaceChildren();await loadSync();})));
  syncOut.replaceChildren(box);
 }
 async function loadSync(){
  try{const r=await api('sync_targets');const names=Object.keys(r.targets);
   syncList.replaceChildren(names.length?table(['Target','Apps','Direction','Schedule','Last sync','Held',''],names.map(n=>{const s=r.targets[n],a=node('div',undefined,'am-actions');
    a.append(btn('Plan',()=>act('Planning',()=>showPlan(n))),btn('Sync now',()=>act('Syncing',()=>runSync(n))),btn('Edit',()=>{tName.value=n;tApps.value=(s.apps||[]).join(', ');tEx.value=(s.exclude_apps||[]).join(', ');tDir.value=s.direction;tAuto.value=String(s.auto_hours||0);}));
    const held=node('div');(s.held||[]).forEach(app=>held.append(btn('Review '+app,()=>act('Loading',()=>review(n,app)))));
    return [n,(s.apps||[]).join(', ')||'all',s.direction,s.auto_hours?'every '+s.auto_hours+' h':'manual',s.last&&s.last.at?when(s.last.at):'never',held,a];})):node('p','No sync target yet.','am-muted'));}
  catch(e){syncList.replaceChildren(node('p','Unable to read sync targets: '+e.message,'am-error'));}
 }
 const tForm=node('div',undefined,'am-actions');tForm.append(tName,tApps,tEx,tDir,tAuto,saveT);
 syncCard.append(node('h2','Sync with other Pylon hosts'),node('p','Per app, with AppForge, REMOTE or another PC (any Deploy target). Two-way merges per file against the last synced state and holds real conflicts for you to decide; secret files never travel. OneDrive is the one-way end (the backups above).','am-muted'),syncList,node('h3','Add or edit a target'),tForm,syncOut);
 el.append(syncCard);
 // ---- history (git-like daily snapshots: impl/history.py) ----
 const hCard=node('section',undefined,'am-card'),hList=node('div'),hOut=node('div'),hPrefix=node('input');
 hPrefix.placeholder='only under (e.g. apps/knowledge/kb/)';hPrefix.setAttribute('aria-label','Path prefix');hPrefix.style.width='min(100%,24rem)';
 const pick={a:null,b:null};
 async function showDiff(a,b){
  const r=await api('history_diff',{a:a||'',b,prefix:hPrefix.value.trim()});
  const lst=(k)=>{const d=node('details');d.append(node('summary',k+': '+r.counts[k]));const p=node('pre',(r[k]||[]).join('\n')+(r.counts[k]>(r[k]||[]).length?'\n… ('+(r.counts[k]-(r[k]||[]).length)+' more)':''),'am-log');d.append(p);return d;};
  hOut.replaceChildren(node('h3','Changes from '+(a||'nothing')+' to '+b+(hPrefix.value.trim()?' under '+hPrefix.value.trim():'')),lst('added'),lst('changed'),lst('removed'));
 }
 async function restore(name){
  const pre=hPrefix.value.trim();
  if(!await confirmYes('Restore snapshot '+name+(pre?' (only '+pre+')':' (the whole data folder)')+' into\n<data>/.history-restore/'+name+'/ ?\n\nThe live data is never touched; copy what you need from there.'))return say('Cancelled.');
  const r=await api('history_restore',{confirm:true,snapshot:name,prefix:pre});
  say('Restored '+r.files+' file(s) into '+r.dest+((r.skipped_sealed||[]).length?' ('+r.skipped_sealed.length+' sealed skipped)':'')+'.');
 }
 async function loadHistory(){
  try{const r=await api('history_list');const names=r.snapshots.slice(-30).reverse();
   const rows=names.map((n,i)=>{const a=node('div',undefined,'am-actions');const prev=names[i+1]||null;
    a.append(btn('Changes',()=>act('Comparing',()=>showDiff(prev,n))),btn('Restore…',()=>act('Restoring',()=>restore(n))));
    const sel=node('input');sel.type='checkbox';sel.setAttribute('aria-label','Pick '+n+' for a comparison');
    sel.addEventListener('change',()=>{if(sel.checked){pick.a=pick.b;pick.b=n;}});return [sel,n,a];});
   hList.replaceChildren(node('p',r.snapshots.length+' snapshot(s) in '+r.store+' · kept: every one of the last '+r.retention.recent_hours+' h, then daily '+r.retention.daily+' d, weekly '+r.retention.weekly+' w, monthly '+r.retention.monthly+' m'+(r.last?' · last: '+r.last.files+' files, '+r.last.new_objects+' new objects ('+mb(r.last.new_bytes)+')':''),'am-muted'),
    rows.length?table(['','Snapshot',''],rows):node('p','No snapshot yet.','am-muted'));}
  catch(e){hList.replaceChildren(node('p','Unable to read the history: '+e.message,'am-error'));}
 }
 const hActs=node('div',undefined,'am-actions');
 hActs.append(hPrefix,btn('Compare the two picked',()=>act('Comparing',async()=>{
   if(!pick.a||!pick.b)return say('Tick two snapshots first.',true);const [a,b]=[pick.a,pick.b].sort();await showDiff(a,b);})),
  btn('Take a snapshot now',()=>act('Starting',async()=>{
   if(!await confirmYes('Take a history snapshot of the data folder now? Only new content is uploaded.'))return say('Cancelled.');
   await api('history_snapshot',{confirm:true});say('Snapshot started.');
   let j;do{await new Promise(r=>setTimeout(r,2000));j=await api('history_job');jobLine.textContent='Snapshot… '+(j.done||0)+' / '+(j.total||'?');}while(j.status==='running'&&!disposed);
   jobLine.textContent='';if(j.status==='failed')throw Error('Snapshot failed: '+j.error);
   say('Snapshot '+j.result.name+': '+j.result.files+' files, '+j.result.new_objects+' new objects.');await loadHistory();})));
 hCard.append(node('h2','History'),node('p','Git-like snapshots of the data folder (after every sync that changed data and daily): each one complete, a content stored once. Compare two, or restore one beside the live data.','am-muted'),hActs,hList,hOut);
 el.append(hCard);
 loadHistory();
 loadSync();
 load().then(()=>{if(st&&st.job&&st.job.status==='running')poll();});
 const t=setInterval(()=>{if(!el.isConnected){disposed=true;clearInterval(t);clearTimeout(timer);}},5000);
}
window.AppUIReady.then(()=>AppUI.createApp({id:'platform-data-manager',title:'Data Manager',content:{render:mount},statusbar:{}}));
})();
