/* Mount manifest-default sidebars after first paint through the existing gallery. */
window.AppUIShellDeclaredSidebars={
 // ONE in-flight / recent GET /v1/apps per page (the full catalogue): every shell part that needs the listing shares it.
 // No caller's abort signal - one part's teardown must not fail the others; callers check their own liveness after.
 _cache:typeof AppUIAsyncCache!=='undefined'?AppUIAsyncCache.create({ttlMs:5000,maxEntries:1}):null,
 apps(){
  const load=()=>AppUIApi.requestResponse('/v1/apps',undefined,{credentials:'same-origin',timeout:10000}).then(r=>r.data?.apps||[]);
  return this._cache?this._cache.get('/v1/apps',load):load();
 },
 // the page's app among /v1/apps entries: the longest id in the URL (a pack app in a group folder has three segments:
 // /apps/remote/sim/manager/), else the page config id (also its dashed form). Shared with the View menu's Backend.
 appFor(apps,config){
  const segs=(location.pathname.match(/\/apps\/(.+)$/)?.[1]||'').split('/').filter(Boolean).map(decodeURIComponent);
  const byUrl=[3,2].map(n=>segs.length>=n?segs.slice(0,n).join('/'):'').filter(Boolean).map(id=>apps.find(a=>a.app_id===id)).find(Boolean);
  const id=(config||{}).id;return byUrl||apps.find(a=>a.app_id===id)||apps.find(a=>a.app_id.replace(/\//g,'-')===id)||null;
 },
 mount(opts){
 let disposed=false,cleanup=null;const abort=new AbortController(),owned=[];const current=()=>!disposed&&opts.isCurrent();
 async function start(){
  if(opts.config.sidebar===false||window.__PYLON_ANONYMOUS__)return;   // signed out: /v1/apps needs a sign-in
  const apps=await window.AppUIShellDeclaredSidebars.apps();if(!current())return;
  const app=window.AppUIShellDeclaredSidebars.appFor(apps,opts.config),entries=app?.sidebars_shown||[];if(!entries.length)return;
  await AppUIAssets.load('feedback');if(!current())return;
  cleanup=await AppUIPanelApp.mountDeclaredSidebars({appId:app.app_id,entries,isCurrent:current,requestOptions:{signal:abort.signal,timeout:10000},mountEntry(entry,spec,mountInto){
   if(!current())return()=>{};const position=entry.position||spec.position||'right';if(!['left','right'].includes(position))return()=>{};
   const container=opts.elements[position];if(!container)return()=>{};
   let controller=opts.getController(position);
   if(!controller){
    const previous=opts.config[position+'Sidebar'],kept=Array.from(container.childNodes);kept.forEach(n=>n.remove());const tabs=[];
    if(previous&&kept.length)tabs.push({id:'page-sidebar',label:previous.title||previous.tabs?.[0]?.label||'Page',render(host){host.style.cssText='height:100%;min-height:0';host.append(...kept);}});
    opts.ensureRegion(position,entry.config?.width||entry.width||spec.width);
    controller=AppUISidebarTabs.create({container,storageKey:'declared-'+app.app_id+'-'+position,tabs,initialActiveId:tabs.length?'page-sidebar':'',onTabChange:()=>{}});owned.push(()=>controller.destroy());
   }
   const tabId=entry.id||'declared-'+position+'-'+entry.type;if(controller.getTabs().some(t=>t.id===tabId))return()=>{};
   controller.addTab({id:tabId,label:entry.config?.title||spec.label||entry.type,closable:entry.closable===true,render(host){
    let dead=false,dispose=null;host.textContent='Loading '+(spec.label||entry.type)+'…';
    Promise.resolve(mountInto(host,()=>current()&&!dead)).then(fn=>{if(dead||!current())fn?.();else dispose=fn;}).catch(error=>{if(!dead&&current())host.textContent='Sidebar unavailable: '+error.message;});
    return()=>{dead=true;dispose?.();};
   }});
   opts.setController(position,controller);if(entry.active===true)controller.switchTo(tabId);
   return()=>controller.removeTab(tabId);
  }});
  if(!current()){cleanup?.();cleanup=null;}
 }
 start().catch(error=>{if(current())console.warn('Manifest sidebars unavailable:',error.message);});
 return()=>{disposed=true;abort.abort();cleanup?.();for(const dispose of owned.reverse())dispose();};
}};
