(function(){
'use strict';
// Pylon Bridge: "Share this PC" - switch, target (AppForge internal / ai-pylon.duckdns.org public / your own), add/remove.
const BASE='/v1/apps/platform/pylon_bridge/';
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const btn=(text,fn)=>{const e=node('button',text);e.type='button';e.addEventListener('click',fn);return e;};
const URL_OK=/^wss:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~-]+)*\/agent$/,EP_OK=/^managed-win-[a-z0-9][a-z0-9-]{0,47}$/;
async function api(op,args={}){
 const r=await fetch(BASE+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args),cache:'no-store'});
 if(!r.ok)throw Error('Request failed: HTTP '+r.status);
 return await r.json();
}
// host | https://host/root | wss://host/root/agent  ->  wss://host/root/agent ('' when not usable: plain http/ws is refused)
function wssUrl(raw){
 let v=String(raw||'').trim();if(!v)return '';
 if(/^(http|ws):\/\//i.test(v))return '';
 v=v.replace(/^(https|wss):\/\//i,'').replace(/\/+$/,'');
 if(!/\/agent$/.test(v))v+='/agent';
 return 'wss://'+v;
}
async function confirmAction(message){
 if(window.AppUIDialog&&typeof window.AppUIDialog.confirmAsync==='function'){try{return await window.AppUIDialog.confirmAsync(node('p',message));}catch(_){/* fall back to the native confirm */}}
 return window.confirm(message);
}
function mount(el){
 el.classList.add('pb');
 let v=null,busy=false,disposed=false,timer=null;
 const state=node('p','Loading…','pb-muted'),feedback=node('p','','pb-feedback'),tableBox=node('div'),fp=node('p','','pb-code'),copyNote=node('span','','pb-muted');
 state.setAttribute('role','status');feedback.setAttribute('role','alert');
 const name=node('input'),addr=node('input'),ep=node('input');
 name.placeholder='Name (optional)';name.setAttribute('aria-label','Target name');
 addr.placeholder='ai-pylon.duckdns.org · https://host/root · wss://host/root/agent';addr.spellcheck=false;addr.setAttribute('aria-label','Target address');
 ep.placeholder='managed-win-<name> (optional)';ep.spellcheck=false;ep.setAttribute('aria-label','Endpoint id on that frontend');
 const say=(text,error=false)=>{feedback.textContent=text;feedback.classList.toggle('pb-error',error);};
 const targets=()=>(v&&Array.isArray(v.targets))?v.targets:[];
 const checks=new Map();
 const fmtTime=s=>typeof s==='number'?new Date(s*1000).toLocaleTimeString():'';
 function checkText(c){
  if(c==='pending')return 'Testing…';
  if(!c)return 'Not tested';
  let text=c.reachable?'✓ reachable · '+c.rtt_ms+' ms · HTTP '+c.http_status:'✗ '+(c.error||'unreachable');
  if(c.current){text+=c.connected?' · bridge connected since '+fmtTime(c.since):(c.enabled?' · bridge not connected'+(c.last_error?' ('+String(c.last_error).slice(0,60)+')':''):' · sharing is off');}
  return text;
 }
 async function test(url){
  const urls=url?[url]:targets().map(t=>t.framework_url);
  for(const u of urls)checks.set(u,'pending');render();
  try{
   const r=await api('check',url?{framework_url:url}:{});
   if(!r||r.ok!==true)throw Error((r&&r.error)||'Test failed');
   for(const c of r.results)checks.set(c.framework_url,c);
   const bad=r.results.filter(c=>!c.reachable).length;
   say(bad?bad+' of '+r.results.length+' targets failed the test.':'All '+r.results.length+' tested target'+(r.results.length>1?'s are':' is')+' reachable from this PC.',bad>0);
  }catch(e){for(const u of urls)checks.delete(u);say(e.message||'Test failed.',true);}
  finally{render();}
 }
 const current=()=>v?targets().find(t=>t.framework_url===v.framework_url):null;
 async function apply(args,message){
  if(busy)return false;
  busy=true;say('');render();
  try{
   if(message&&!await confirmAction(message)){say('Cancelled. No changes made.');return false;}
   const r=await api('set',Object.assign({},args,{confirm:true}));
   if(!r||r.ok!==true)throw Error((r&&r.error)||'Change refused');
   v=r;say('Saved. The daemon follows within a few seconds; the tray menu updates with it.');setTimeout(load,3000);return true;
  }catch(e){say(e.message||'Change failed.',true);return false;}
  finally{busy=false;render();}
 }
 function render(){
  if(!v)return;
  const cur=current(),name_=cur?cur.name:'none';
  state.textContent=(v.enabled?(v.connected?'On · connected':'On · connecting'+(v.last_error?' ('+String(v.last_error).slice(0,80)+')':'')):'Off')
   +' · target: '+name_+(v.endpoint_id?' · endpoint '+v.endpoint_id:'')+(v.calls!=null?' · '+v.calls+' calls':'')
   +(v.token?'':' · no device token yet: run py -3 daemons/windows/bridge.py init <wss url>');
  state.classList.remove('pb-muted');state.classList.add('pb-state');
  fp.textContent=v.fingerprint?'Device token fingerprint (enroll this on each frontend): '+v.fingerprint:'No device token yet.';
  const toggle=btn(v.enabled?'Turn sharing off':'Turn sharing on',()=>apply({enabled:!v.enabled},v.enabled?'Stop sharing this PC with '+name_+'?':'Share this PC with '+name_+'? It offers only the apps you allow.'));
  toggle.disabled=busy;
  const wrap=node('div',undefined,'pb-table'),table=node('table'),thead=node('thead'),head=node('tr');
  for(const t of ['Target','Address','Endpoint','Last test','Actions'])head.append(node('th',t));
  thead.append(head);table.append(thead);const body=node('tbody');
  for(const t of targets()){
   const isCur=t.framework_url===v.framework_url,row=node('tr',undefined,isCur?'pb-current':'');
   for(const text of [(isCur?'● ':'')+t.name,t.framework_url,t.endpoint_id||'(unchanged)',checkText(checks.get(t.framework_url))])row.append(node('td',text));
   const acts=node('td');
   const use=btn(isCur?'Current':'Use this target',async()=>{if(await apply(Object.assign({enabled:true,framework_url:t.framework_url},t.endpoint_id?{endpoint_id:t.endpoint_id}:{}),'Share this PC with '+t.name+' ('+t.framework_url+')? Sharing with the current target stops.'))setTimeout(()=>test(t.framework_url),4000);});
   use.disabled=busy||(isCur&&v.enabled);
   const probe=btn('Test',()=>test(t.framework_url));probe.disabled=busy||checks.get(t.framework_url)==='pending';
   const rm=btn('Remove',()=>apply({targets:targets().filter(x=>x.framework_url!==t.framework_url)},'Remove target '+t.name+'?'));
   rm.disabled=busy||isCur;rm.title=isCur?'The current target cannot be removed; switch to another first.':'';
   acts.append(use,probe,rm);row.append(acts);body.append(row);
  }
  table.append(body);wrap.append(table);
  const testAll=btn('Test all targets',()=>test());testAll.disabled=busy||[...checks.values()].includes('pending');
  tableBox.replaceChildren(toggle,testAll,wrap);
 }
 const add=btn('Add target',async()=>{
  const url=wssUrl(addr.value),endpoint=ep.value.trim();
  if(!URL_OK.test(url)){say('Enter a valid address: a host, an https:// frontend URL or a wss://…/agent URL.',true);addr.focus();return;}
  if(endpoint&&!EP_OK.test(endpoint)){say('Endpoint id must look like managed-win-<name>, or stay empty.',true);ep.focus();return;}
  const entry={name:name.value.trim()||url.replace(/^wss:\/\//,'').replace(/\/agent$/,''),framework_url:url};if(endpoint)entry.endpoint_id=endpoint;
  if(await apply({targets:targets().filter(x=>x.framework_url!==url).concat([entry])})){name.value='';addr.value='';ep.value='';}
 });
 const copy=btn('Copy fingerprint',async()=>{try{await navigator.clipboard.writeText(v&&v.fingerprint||'');copyNote.textContent='Copied.';}catch(_){copyNote.textContent='Select the fingerprint and copy it manually.';}});
 async function load(){
  if(busy||disposed)return;
  try{const r=await api('status');if(r&&r.ok){v=r;render();}else throw Error((r&&r.error)||'status unavailable');}
  catch(e){state.textContent='Bridge status unavailable: '+e.message;}
 }
 const form=node('div',undefined,'pb-actions');form.append(name,addr,ep,add);
 const targetsCard=node('section',undefined,'pb-card'),tokenCard=node('section',undefined,'pb-card'),addCard=node('section',undefined,'pb-card');
 targetsCard.append(node('h2','Share this PC'),state,tableBox);
 addCard.append(node('h2','Add a target'),node('p','AppForge runs on the internal network; ai-pylon.duckdns.org is reachable from a public network. Add any other frontend here. Each frontend must accept this PC\u2019s device token (below); give a different endpoint id only if that frontend names this PC differently.','pb-muted'),form);
 const actions=node('div',undefined,'pb-actions');actions.append(copy,copyNote);
 tokenCard.append(node('h2','Device token'),node('p','One token serves every target; only its fingerprint leaves this PC. Rotate it with platform/deploy rotate_bridge so every frontend is updated in step.','pb-muted'),fp,actions);
 el.append(node('h1','Pylon Bridge'),node('p','Offer this PC\u2019s allowed apps to a remote frontend over an outbound connection. Sharing is off until you turn it on, and the tray \u201cShare target\u201d menu follows what you choose here.','pb-muted'),targetsCard,addCard,tokenCard,feedback);
 load();timer=setInterval(()=>{if(!el.isConnected){disposed=true;clearInterval(timer);}else if(!document.hidden)load();},5000);
}
window.AppUIReady.then(()=>AppUI.createApp({id:'platform-pylon-bridge',title:'Pylon Bridge',content:{render:mount},statusbar:{}}));
})();
