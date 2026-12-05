'use strict';
/* Gallery-backed manifest declarations, with optional shell tab placement. */
window._AppUIPanelDeclared={create:function({listSidebars,embedSidebar}){
 async function mountDeclaredSidebars(opts={}){
  if(!opts.appId)return()=>{};const current=opts.isCurrent||(()=>true),base=opts.baseUrl||'',disposers=[];let entries=opts.entries;
  if(!Array.isArray(entries)){
   try{const r=await AppUIApi.requestResponse(base+'/v1/apps',undefined,{credentials:'same-origin',timeout:null,...opts.requestOptions});entries=(r.data?.apps||[]).find(a=>a.app_id===opts.appId)?.sidebars_shown||[];}catch(_){entries=[];}
  }
  if(!entries.length||!current())return()=>{};const specs=await listSidebars(base,opts.requestOptions),byType=Object.fromEntries(specs.map(s=>[s.type,s]));
  for(const entry of entries){
   if(!current())break;const spec=byType[entry.type];if(!spec){console.warn('sidebars_shown: no gallery provider for '+entry.type);continue;}
   let hooks={};if(spec.needs_host&&window.AppUIHostHooks&&entry.host_hooks){const r=AppUIHostHooks.resolve(spec.needs_host,entry.host_hooks);hooks=r.host;if(r.missing.length)console.warn('sidebars_shown: missing host hooks '+r.missing.join(', '));}
   const config={...entry.config,...hooks};
   async function mount(host,alive=()=>true){
    const valid=()=>current()&&alive();if(!valid())return()=>{};host.setAttribute('data-declared-sidebar',config.title||spec.label||entry.type);
    if(spec.type==='ai-sidebar'&&window.AppUIChatPanel&&(entry.profile||config.onAction||config.context||config.system)){
     if(spec.bundle)await AppUIAssets.load(spec.bundle);if(!valid())return()=>{};
     const panel=entry.profile&&AppUIChatPanel.mountProfile?await AppUIChatPanel.mountProfile(host,String(entry.profile),config):AppUIChatPanel.mount(host,config);return()=>panel?.destroy?.();
    }
    return embedSidebar(spec,host,config,{isCurrent:valid});
   }
   if(opts.mountEntry){const dispose=opts.mountEntry(entry,spec,mount);if(typeof dispose==='function')disposers.push(dispose);continue;}
   const position=entry.position||spec.position||'right',host=opts.hosts?.[position]||opts.defaultHost||document.getElementById('app-'+position)||document.getElementById('app-right');if(!host)continue;
   if(['app-left','app-right'].includes(host.id)&&!host.style.width){host.style.width=(Number(entry.config?.width||entry.width||spec.width)||380)+'px';host.style.maxWidth='60vw';host.style.overflowX='hidden';}
   try{const dispose=await mount(host);if(typeof dispose==='function')disposers.push(dispose);}catch(error){if(current())host.textContent='Sidebar unavailable: '+error.message;}
  }
  return()=>{for(const dispose of disposers.splice(0))dispose();};
 }
 return{mountDeclaredSidebars};
}};
