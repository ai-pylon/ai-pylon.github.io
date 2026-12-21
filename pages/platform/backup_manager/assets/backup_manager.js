(function(){
'use strict';
// Backup Manager: this hub's backup drive, the daily run of every producer, the size watch and the restore drill.
const BASE='/v1/apps/platform/backup_manager/';
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const btn=(text,fn)=>{const e=node('button',text);e.type='button';e.addEventListener('click',fn);return e;};
const gb=b=>b==null?'?':b>=1073741824?(b/1073741824).toFixed(2)+' GB':(b/1048576).toFixed(1)+' MB';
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
 const state=node('p','Loading…','am-muted'),feedback=node('p','','am-feedback'),jobLine=node('p','','am-state');
 const runBox=node('div'),sizeBox=node('div'),drillBox=node('div');
 state.setAttribute('role','status');feedback.setAttribute('role','alert');
 const say=(t,e=false)=>{feedback.textContent=t;feedback.classList.toggle('am-error',e);};
 async function act(label,fn){if(busy)return;busy=true;say(label+'…');try{await fn();}catch(e){say(e.message||label+' failed.',true);}finally{busy=false;}}
 // settings
 const every=node('select'),notify=node('input'),fullDays=node('input'),peers=node('input');
 for(const [v,l] of [[0,'off'],[12,'every 12 hours'],[24,'daily'],[48,'every 2 days'],[168,'weekly']]){const o=node('option',l);o.value=String(v);every.append(o);}
 every.setAttribute('aria-label','Backup schedule');
 notify.type='number';notify.min='1';notify.max='100000';notify.setAttribute('aria-label','Notify above (GB)');
 fullDays.type='number';fullDays.min='0';fullDays.max='365';fullDays.setAttribute('aria-label','Full data zip every (days)');
 peers.setAttribute('aria-label','Peers backed up here');peers.placeholder='appforge, remote';peers.style.width='min(100%,24rem)';
 const grid=node('div',undefined,'am-grid');
 for(const [l,i] of [['Run all backup steps',every],['Notify when the backups pass (GB)',notify],['Full data zip every (days)',fullDays],['Peers whose apps / platform are backed up here',peers]]){const lab=node('label',l);lab.append(i);grid.append(lab);}
 const save=btn('Save settings',()=>act('Saving',async()=>{
  const list=peers.value.split(',').map(x=>x.trim()).filter(Boolean);
  await api('set_settings',{confirm:true,every_hours:Number(every.value),notify_gb:Number(notify.value),full_zip_days:Number(fullDays.value),peers:list});
  say('Settings saved.');await load();}));
 // actions
 const runNow=btn('Run all steps now',()=>act('Starting',async()=>{
  if(!await confirmYes('Run every backup step now, in order?\n\ndata history (and the full data zip when due), source tree, git history, apps and platform of this host and each peer - into\n'+(st&&st.root||'the backup drive')))return say('Cancelled.');
  await api('run',{confirm:true});say('Backup run started.');poll();}));
 const runFull=btn('Run with a full data zip',()=>act('Starting',async()=>{
  if(!await confirmYes('Run every backup step now AND write a full data zip (several GB, takes a while)?'))return say('Cancelled.');
  await api('run',{confirm:true,full_zip:true});say('Backup run (with full zip) started.');poll();}));
 const check=btn('Measure size now',()=>act('Measuring',async()=>{const r=await api('check_size');renderSize({size:r.sizes,size_at:Date.now()/1000,settings:{notify_gb:r.limit_gb}});say('Measured: '+gb(r.sizes.total)+(r.over?' - over the limit':'')+'.',r.over);}));
 const drill=btn('Restore drill now',()=>act('Drilling',async()=>{
  if(!await confirmYes('Test-restore a random app from the newest data history and one repository from the git history into a temp folder, and verify them? (read-only for the backups; about a minute)'))return say('Cancelled.');
  const r=await api('drill',{confirm:true});renderDrill(r);say(r.ok?'Restore drill passed.':'Restore drill FAILED - see below.',!r.ok);}));
 function renderRun(lr){
  if(!lr){runBox.replaceChildren(node('p','No run yet.','am-muted'));return;}
  const rows=Object.entries(lr.results||{}).map(([k,v])=>[k,v.ok?'ok':'FAILED',(v.s!=null?v.s+' s':''),v.error||'']);
  runBox.replaceChildren(node('p','Last run '+when(lr.at)+' ('+lr.trigger+')','am-muted'),table(['Step','Result','Time','Error'],rows));
 }
 function renderSize(s){
  const sz=s.size||{};const limit=(s.settings&&s.settings.notify_gb)||10;
  const parts=Object.entries(sz).filter(([k])=>k!=='total').sort((a,b)=>b[1]-a[1]);
  const bar=node('div');bar.style.cssText='height:10px;border-radius:5px;background:var(--border,#8884);overflow:hidden;max-width:40rem;margin:4px 0';
  const fill=node('div');const pct=Math.min(100,100*(sz.total||0)/(limit*1073741824));
  fill.style.cssText='height:100%;width:'+pct.toFixed(1)+'%;background:'+(pct>=100?'var(--text-danger,#b91c1c)':'var(--accent,#2563eb)');bar.append(fill);
  sizeBox.replaceChildren(node('p','Total '+gb(sz.total)+' of the '+limit+' GB notification limit - measured '+when(s.size_at),'am-muted'),bar,
   table(['Part','Size'],parts.map(([k,v])=>[k,gb(v)])));
 }
 function renderDrill(d){
  if(!d){drillBox.replaceChildren(node('p','No restore drill yet (it runs by itself every 30 days).','am-muted'));return;}
  const dd=d.data||{},ss=d.source||{};
  drillBox.replaceChildren(node('p',(d.ok?'Passed':'FAILED')+' - '+when(d.at),d.ok?'am-muted':'am-error'),
   table(['Part','Result','Detail'],[
    ['data history',dd.ok?'ok':'FAILED',dd.error||((dd.app||'')+': '+(dd.verified||0)+' / '+(dd.files||0)+' files verified'+(dd.sealed?' ('+dd.sealed+' sealed)':'')+((dd.mismatched||[]).length?' - mismatched '+dd.mismatched.join(', '):''))],
    ['git history',ss.ok?'ok':'FAILED',ss.error||((ss.repo||'')+': '+(ss.bundles||0)+' bundle(s), '+(ss.refs||0)+' refs'+((ss.missing||[]).length?' - missing '+ss.missing.join(', '):''))]]));
 }
 function renderJob(j){
  if(!j||j.status==='idle'){jobLine.textContent='';return;}
  if(j.status==='running')jobLine.textContent='Running… step '+((j.done||0)+1)+' / '+(j.total||'?')+(j.current?' · '+j.current:'');
  else if(j.status==='done'){const f=(j.result&&j.result.failed)||[];jobLine.textContent='Last run finished'+(f.length?' with '+f.length+' failed step(s): '+f.join(', '):' - every step ok');}
  else jobLine.textContent='Last run failed: '+(j.error||'?');
 }
 async function load(){
  try{st=await api('status');const s=st.settings||{};
   every.value=String(s.every_hours||0);notify.value=s.notify_gb;fullDays.value=s.full_zip_days;
   if(document.activeElement!==peers)peers.value=(s.peers||[]).join(', ');
   state.textContent='Backup drive '+(st.root||'none')+' ('+st.how+') on '+st.host+' · last run '+when(st.last_run&&st.last_run.at)+' · last full data zip '+when(st.full_zip_at)+(st.size_alerted?' · SIZE ALERT':'');
   renderRun(st.last_run);renderSize(st);renderDrill(st.drill);renderJob(st.job);}
  catch(e){state.textContent='Unable to read status: '+e.message;}
 }
 async function poll(){clearTimeout(timer);if(disposed)return;try{const j=await api('job');renderJob(j);if(j.status==='running'){timer=setTimeout(poll,3000);return;}await load();}catch(_){timer=setTimeout(poll,5000);}}
 const sCard=node('section',undefined,'am-card'),rCard=node('section',undefined,'am-card'),zCard=node('section',undefined,'am-card'),dCard=node('section',undefined,'am-card');
 const sActs=node('div',undefined,'am-actions');sActs.append(save);
 const rActs=node('div',undefined,'am-actions');rActs.append(runNow,runFull);
 const zActs=node('div',undefined,'am-actions');zActs.append(check);
 const dActs=node('div',undefined,'am-actions');dActs.append(drill);
 sCard.append(node('h2','Settings'),grid,sActs);
 rCard.append(node('h2','Backup run'),node('p','Every step is made by its owning app (Data, Platform and App Manager); a failed step is reported and the others still run.','am-muted'),rActs,jobLine,runBox);
 zCard.append(node('h2','Size'),zActs,sizeBox);
 dCard.append(node('h2','Restore drill'),node('p','Proves the backups restore: a random app of the data history and one repository of the git history, restored into a temp folder and verified.','am-muted'),dActs,drillBox);
 el.append(node('h1','Backup Manager'),node('p','The backup policy of this deployment hub: where backups go, what runs when, how big they are, and whether they restore.','am-muted'),state,sCard,rCard,zCard,dCard,feedback);
 load().then(()=>{if(st&&st.job&&st.job.status==='running')poll();});
 const t=setInterval(()=>{if(!el.isConnected){disposed=true;clearInterval(t);clearTimeout(timer);}},5000);
}
window.AppUIReady.then(()=>AppUI.createApp({id:'platform-backup-manager',title:'Backup Manager',content:{render:mount},statusbar:{}}));
})();
