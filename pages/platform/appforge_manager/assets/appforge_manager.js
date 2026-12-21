(function(){
'use strict';
// AppForge Manager: the owner's AppForge apps - list, inspect, configure, build + deploy, restart, logs, create, delete.
const BASE='/v1/apps/platform/appforge_manager/';
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const btn=(text,fn)=>{const e=node('button',text);e.type='button';e.addEventListener('click',fn);return e;};
const CFG=[['port','Port','number'],['replicas','Replicas','number'],['cpu_limit','CPU limit (e.g. 500m)','text'],['memory_limit','Memory limit (e.g. 512Mi)','text'],['startup_timeout_seconds','Startup timeout (s)','number'],['max_body_size','Max body size (e.g. 32m)','text']];
async function api(op,args={}){
 const r=await fetch(BASE+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args),cache:'no-store'});
 if(!r.ok)throw Error('Request failed: HTTP '+r.status);
 const j=await r.json();
 if(!j||j.ok!==true)throw Error((j&&(j.error||j._error))||'Operation refused');
 return j;
}
// Risky actions: the app's slug is typed to confirm (like a repository delete); resolves true only on a match.
function confirmTyped(slug,text){
 if(!(window.AppUIDialog&&AppUIDialog.confirmAsync)){const v=window.prompt(text+'\n\nType the app slug ('+slug+') to continue:');return Promise.resolve(v!==null&&v.trim()===slug);}
 const body=node('div'),p=node('p',text);p.style.whiteSpace='pre-wrap';
 const input=node('input');input.type='text';input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label','Type the app slug to confirm');
 body.append(p,node('p','Type '+slug+' to continue:'),input);
 return AppUIDialog.confirmAsync(body).then(ok=>{if(!ok)return false;if(input.value.trim()===slug)return true;toast('error','The slug did not match - nothing was changed.');return false;});
}
function toast(kind,msg){if(window.AppUIToast&&AppUIToast[kind])AppUIToast[kind](msg);}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function mount(el){
 el.classList.add('am');
 let apps=[],sel=null,busy=false,disposed=false;
 const status=node('p','Loading AppForge apps…','am-muted'),feedback=node('p','','am-feedback'),listBox=node('div'),detail=node('div'),createCard=node('section',undefined,'am-card');
 status.setAttribute('role','status');feedback.setAttribute('role','alert');
 const say=(t,err=false)=>{feedback.textContent=t;feedback.classList.toggle('am-error',err);};
 async function act(label,fn){
  if(busy)return;busy=true;say(label+'…');
  try{const r=await fn();return r;}catch(e){say(e.message||label+' failed.',true);}finally{busy=false;}
 }
 // ---- app list ----
 async function loadApps(keep){
  try{const r=await api('apps');apps=r.apps||[];status.textContent=r.count+' app'+(r.count===1?'':'s')+' on '+r.api+' (an owner may have only a few)';
   renderApps();if(sel&&!keep){/* keep the open panel */}}
  catch(e){status.textContent='Unable to read AppForge: '+e.message;}
 }
 function renderApps(){
  const wrap=node('div',undefined,'am-table'),table=node('table'),head=node('tr');
  for(const h of ['App','Repository','Stack','URL',''])head.append(node('th',h));
  const thead=node('thead');thead.append(head);table.append(thead);const body=node('tbody');
  for(const a of apps){
   const row=node('tr',undefined,a.slug===sel?'am-sel':''),first=node('td',a.name&&a.name!==a.slug?a.name+' ('+a.slug+')':a.slug);
   if(a.self){const b=node('span','this Pylon','am-badge');b.title='This Pylon runs on this app (PYLON_PUBLIC_URL).';first.append(b);}
   const url=node('td'),link=node('a',a.public_url||'');link.href=a.public_url||'#';link.target='_blank';link.rel='noopener';url.append(link);
   row.append(first,node('td',(a.repo||'')+(a.default_branch?'@'+a.default_branch:'')),node('td',(a.stack_id||'')+(a.stack_version?' '+a.stack_version:'')),url);
   const act_=node('td');act_.append(btn(a.slug===sel?'Reload':'Manage',()=>openApp(a.slug)));row.append(act_);body.append(row);
  }
  table.append(body);wrap.append(table);listBox.replaceChildren(wrap);
 }
 // ---- one app ----
 async function openApp(slug){
  sel=slug;renderApps();detail.replaceChildren(node('p','Loading '+slug+'…','am-muted'));
  try{const r=await api('app',{slug});renderDetail(r);}catch(e){detail.replaceChildren(node('p',e.message,'am-error'));}
 }
 function renderDetail(r){
  const a=r.app,slug=a.slug,card=node('section',undefined,'am-card');
  card.append(node('h2',slug),node('p',(a.repo||'')+'@'+(a.default_branch||'main')+' · '+(a.stack_id||'')+' '+(a.stack_version||'')+' · '+(a.public_url||''),'am-muted'));
  if(a.self)card.append(node('p','This Pylon runs on this app. Restarting or redeploying it interrupts this very server; deleting it needs an extra confirmation.','am-error'));
  (r.warnings||[]).forEach(w=>card.append(node('p',w,'am-muted')));
  // pods
  const pods=node('p',(r.pods||[]).map(p=>p.name+' · '+p.phase+(p.ready?'':' (not ready)')+' · '+p.restarts+' restart(s)').join('  |  ')||'No pod running.');card.append(node('h3','Pods'),pods);
  // config
  const cfgBox=node('div',undefined,'am-grid'),inputs={};
  for(const [k,label,type] of CFG){const l=node('label',label),i=node('input');i.type=type;i.value=(r.config&&r.config[k]!=null)?r.config[k]:'';i.setAttribute('aria-label',label);inputs[k]=i;l.append(i);cfgBox.append(l);}
  const saveCfg=btn('Save config',()=>act('Saving config',async()=>{
   const body={slug,confirm:true};
   for(const [k,,type] of CFG){const v=inputs[k].value.trim();if(v!=='')body[k]=type==='number'?Number(v):v;}
   if(!await confirmYes('Change the resource config of '+slug+'? It applies at the next deployment or restart.'))return say('Cancelled. No changes made.');
   await api('set_config',body);say('Config saved. It applies at the next deployment / restart.');}));
  card.append(node('h3','Resources'),cfgBox,saveCfg);
  // env (keys only)
  const keys=node('div',undefined,'am-keys');(r.env_keys||[]).forEach(k=>keys.append(node('span',k,'am-key')));
  const ek=node('input'),ev=node('input'),force=node('input'),forceL=node('label');
  ek.placeholder='KEY';ek.setAttribute('aria-label','Env key');ev.placeholder='value (never shown again)';ev.type='password';ev.autocomplete='new-password';ev.setAttribute('aria-label','Env value');
  force.type='checkbox';forceL.append(force,document.createTextNode(' I know changing PYLON_VAULT_KEY makes stored credentials unreadable'));
  const addEnv=btn('Set / merge value',()=>act('Saving env',async()=>{
   const k=ek.value.trim();if(!k||ev.value==='')return say('Enter a key and a value.',true);
   if(!await confirmYes('Set '+k+' on '+slug+'? The value is never shown again; the pod uses it after the next deployment / restart.'))return say('Cancelled. No changes made.');
   const body={slug,confirm:true,set:{[k]:ev.value}};if(force.checked)body.force=true;
   const out=await api('set_env',body);ev.value='';ek.value='';say('Saved '+k+'. Env keys now: '+out.env_keys.join(', '));
   await openApp(slug);}));
  card.append(node('h3','Environment (keys only - values are never shown)'),keys,node('div',undefined,'am-actions'));
  card.lastChild.append(ek,ev,addEnv);card.append(forceL);
  card.append(node('p','Integrations: '+((r.integrations||[]).join(', ')||'none'),'am-muted'));
  // builds / deployments
  const bl=(r.builds||[]).map(b=>b.created_at+' · '+b.status+' · '+(b.git_sha||'')+' ('+(b.git_ref||'')+')').join('\n')||'No builds.';
  const dl=(r.deployments||[]).map(d=>d.created_at+' · '+d.status+' · build '+String(d.build_id||'').slice(0,8)).join('\n')||'No deployments.';
  card.append(node('h3','Builds'),node('pre',bl,'am-log'),node('h3','Deployments'),node('pre',dl,'am-log'));
  // actions
  const actions=node('div',undefined,'am-actions');
  actions.append(btn('Build and deploy',()=>act('Building',async()=>{
   if(!await confirmTyped(slug,'Build '+slug+' from '+a.repo+'@'+(a.default_branch||'main')+' and deploy it? The running pod is replaced.'))return say('Cancelled. Nothing was built.');
   const b=await api('build',{slug,confirm:true,confirm_slug:slug});const id=b.build.id;say('Build '+String(id).slice(0,8)+' started…');
   let state=b.build.status;
   for(let i=0;i<90&&!disposed;i++){await sleep(10000);const bs=(await api('builds',{slug,limit:10})).builds||[];const me=bs.find(x=>x.id===id);state=me?me.status:state;say('Build '+String(id).slice(0,8)+': '+state+'…');if(['success','succeeded','completed','failed','failure','error','cancelled'].includes(state))break;}
   if(!['success','succeeded','completed'].includes(state))throw Error('Build ended '+state+' - nothing was deployed.');
   const d=await api('deploy',{slug,confirm:true,confirm_slug:slug,build_id:id});say('Deployment '+d.deployment+' started for build '+String(id).slice(0,8)+'. The new pod takes a minute.');
   await openApp(slug);})));
  actions.append(btn('Restart',()=>act('Restarting',async()=>{
   if(!await confirmTyped(slug,'Restart '+slug+'? Its pod restarts and connections drop.'))return say('Cancelled. Nothing was restarted.');
   await api('restart',{slug,confirm:true,confirm_slug:slug});say('Restart requested for '+slug+'.');})));
  const del=btn('Delete app…',()=>act('Deleting',async()=>{
   const body={slug,confirm:true,confirm_slug:slug};
   if(a.self){if(!await confirmTyped(slug,slug+' is the app THIS Pylon runs on. Deleting it ends this server.'))return say('Cancelled.');body.allow_self=true;}
   if(!await confirmTyped(slug,'Delete '+slug+'? The Helm release, ingress route, database and images are destroyed. There is no undo.'))return say('Cancelled. Nothing was deleted.');
   await api('delete_app',body);sel=null;detail.replaceChildren();say('Deleted '+slug+'.');await loadApps();}));
  del.classList.add('am-danger');actions.append(del);card.append(node('h3','Actions'),actions);
  // logs
  const tail=node('select');for(const n of [50,200,500,1000]){const o=node('option','last '+n+' lines');o.value=String(n);if(n===200)o.selected=true;tail.append(o);}
  const grep=node('input');grep.placeholder='filter (optional)';grep.setAttribute('aria-label','Log filter');
  const log=node('pre','Press Refresh to read the log.','am-log');
  const readLog=btn('Refresh log',()=>act('Reading log',async()=>{const o=await api('logs',{slug,tail:Number(tail.value),grep:grep.value.trim()});log.textContent=o.log||'(empty)';log.scrollTop=log.scrollHeight;say('');}));
  const lg=node('div',undefined,'am-actions');lg.append(tail,grep,readLog);card.append(node('h3','Log'),lg,log);
  detail.replaceChildren(card);
 }
 async function confirmYes(text){
  if(window.AppUIDialog&&AppUIDialog.confirmAsync){const p=node('p',text);p.style.whiteSpace='pre-wrap';try{return await AppUIDialog.confirmAsync(p);}catch(_){}}
  return window.confirm(text);
 }
 // ---- create ----
 const cn=node('input'),cs=node('input'),cr=node('input'),cb=node('input');
 cn.placeholder='Name';cs.placeholder='slug (URL part)';cr.placeholder='owner/repo on GitLab';cb.placeholder='branch (main)';
 cn.setAttribute('aria-label','App name');cs.setAttribute('aria-label','App slug');cr.setAttribute('aria-label','GitLab repository');cb.setAttribute('aria-label','Branch');
 const create=btn('Create app',()=>act('Creating',async()=>{
  const slug=cs.value.trim(),repo=cr.value.trim();
  if(!/^[a-z0-9][a-z0-9-]{0,38}$/.test(slug))return say('Slug: lowercase letters, digits and dashes.',true);
  if(!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)+$/.test(repo))return say('Repository: owner/name, e.g. remote/pylon-server.',true);
  if(!await confirmYes('Create the AppForge app '+slug+' from '+repo+'? It stays empty until its first build and deployment.'))return say('Cancelled.');
  const body={confirm:true,slug,repo,name:cn.value.trim()||slug};if(cb.value.trim())body.default_branch=cb.value.trim();
  const out=await api('create_app',body);say('Created '+out.app.slug+' at '+out.app.public_url);cn.value=cs.value=cr.value=cb.value='';await loadApps();await openApp(out.app.slug);}));
 const row=node('div',undefined,'am-actions');row.append(cn,cs,cr,cb,create);
 createCard.append(node('h2','Create an app'),node('p','AppForge allows only a few apps per owner; when the limit is reached the error says so and an app must be deleted first. The app is built from the GitLab repository you name (stack ai-web).','am-muted'),row);
 const refresh=btn('Refresh',()=>{loadApps();if(sel)openApp(sel);});
 const top=node('div',undefined,'am-actions');top.append(refresh);
 el.append(node('h1','AppForge Manager'),node('p','The owner\u2019s apps on AppForge. Env values are never shown; build, deploy, restart and delete ask you to type the app slug. Pylon itself is deployed from the Deploy page.','am-muted'),top,status,listBox,detail,createCard,feedback);
 loadApps();
 const timer=setInterval(()=>{if(!el.isConnected){disposed=true;clearInterval(timer);}},5000);
}
window.AppUIReady.then(()=>AppUI.createApp({id:'platform-appforge-manager',title:'AppForge Manager',content:{render:mount},statusbar:{}}));
})();
