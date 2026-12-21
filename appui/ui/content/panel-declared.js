'use strict';
/* Gallery-backed manifest declarations, with optional shell tab placement. */
window._AppUIPanelDeclared={create:function({listSidebars,embedSidebar}){
 // Page hooks resolve at CALL time: bundles and page hooks may register after mount, and a remounted page may
 // replace its hook functions. A required hook that is not registered yet is reported once at mount.
 function hookProxies(needsHost,key){
  const host={};
  for(const name of Object.keys(needsHost||{}))host[name]=function(...args){
   const hooks=window.AppUIHostHooks&&AppUIHostHooks.get(key),value=hooks&&hooks[name];
   if(typeof value==='function')return value.apply(hooks,args);if(value!=null)return value;
   return name==='promptVars'?{}:name==='hostActions'?[]:'';
  };
  const missing=window.AppUIHostHooks?AppUIHostHooks.resolve(needsHost,key).missing:[];
  return{host,missing};
 }
 async function mountDeclaredSidebars(opts={}){
  if(!opts.appId||window.__PYLON_ANONYMOUS__)return()=>{};const current=opts.isCurrent||(()=>true),base=opts.baseUrl||'',disposers=[];let entries=opts.entries;
  if(!Array.isArray(entries)){
   // ONE app's summary (a few KB), not the full catalogue; find() still works against a host that ignores the filter
   try{const r=await AppUIApi.requestResponse(base+'/v1/apps?app='+encodeURIComponent(opts.appId)+'&summary=1',undefined,{credentials:'same-origin',timeout:null,...opts.requestOptions});entries=(r.data?.apps||[]).find(a=>a.app_id===opts.appId)?.sidebars_shown||[];}catch(_){entries=[];}
  }
  if(!entries.length||!current())return()=>{};
  // per user / permission: an entry with `roles` (manifest sidebars_shown) mounts only for them (AppUIApi.roleAllows)
  if(entries.some(e=>Array.isArray(e?.roles)&&e.roles.length)&&window.AppUIApi?.session){const who=await AppUIApi.session();entries=entries.filter(e=>AppUIApi.roleAllows(e.roles,who));if(!entries.length||!current())return()=>{};}
  const specs=await listSidebars(base,opts.requestOptions),byType=Object.fromEntries(specs.map(s=>[s.type,s]));
  for(const entry of entries){
   if(!current())break;const spec=byType[entry.type];if(!spec){console.warn('sidebars_shown: no gallery provider for '+entry.type);continue;}
   let hooks={};if(spec.needs_host&&entry.host_hooks){const r=hookProxies(spec.needs_host,entry.host_hooks);hooks=r.host;if(r.missing.length)console.warn('sidebars_shown: missing host hooks '+r.missing.join(', '));}
   const config={...entry.config,...hooks};
   async function mount(host,alive=()=>true){
    const valid=()=>current()&&alive();if(!valid())return()=>{};host.setAttribute('data-declared-sidebar',(spec.icon?spec.icon+' ':'')+(config.title||spec.label||entry.type));
    if(spec.type==='ai-sidebar'&&window.AppUIChatPanel&&(entry.profile||config.onAction||config.context||config.system)){
     if(spec.bundle)await AppUIAssets.load(spec.bundle);if(!valid())return()=>{};
     const panel=entry.profile&&AppUIChatPanel.mountProfile?await AppUIChatPanel.mountProfile(host,String(entry.profile),config):AppUIChatPanel.mount(host,config);return()=>panel?.destroy?.();
    }
    return embedSidebar(spec,host,config,{isCurrent:valid});
   }
   if(opts.mountEntry){const dispose=opts.mountEntry(entry,spec,mount);if(typeof dispose==='function')disposers.push(dispose);continue;}
   // opts.hostFor(entry, spec, position): a page gives EACH declared sidebar its own element (e.g. one tab per sidebar)
   const position=entry.position||spec.position||'right',own=typeof opts.hostFor==='function'?opts.hostFor(entry,spec,position):null;
   const host=own||opts.hosts?.[position]||opts.defaultHost||document.getElementById('app-'+position)||document.getElementById('app-right');if(!host)continue;
   // only a SHELL side region the page did not size takes the provider's declared width
   const shellRegion=!own&&!opts.hosts?.[position]&&!opts.defaultHost;
   if(shellRegion&&['app-left','app-right'].includes(host.id)&&!host.style.width){host.style.width=(Number(entry.config?.width||entry.width||spec.width)||380)+'px';host.style.maxWidth='60vw';host.style.overflowX='hidden';}
   try{const dispose=await mount(host);if(typeof dispose==='function')disposers.push(dispose);}catch(error){if(current())host.textContent='Sidebar unavailable: '+error.message;}
  }
  return()=>{for(const dispose of disposers.splice(0))dispose();};
 }
 return{mountDeclaredSidebars};
}};
