/* Mount manifest-default sidebars after first paint through the existing gallery. */
window.AppUIShellDeclaredSidebars={mount(opts){
 let disposed=false,cleanup=null;const abort=new AbortController(),owned=[];const current=()=>!disposed&&opts.isCurrent();
 async function start(){
  if(opts.config.sidebar===false)return;
  const response=await AppUIApi.requestResponse('/v1/apps',undefined,{credentials:'same-origin',timeout:10000,signal:abort.signal});if(!current())return;
  const apps=response.data?.apps||[],match=location.pathname.match(/\/apps\/([^/]+\/[^/]+)(?:\/|$)/),id=match?decodeURIComponent(match[1]):opts.config.id;
  const app=apps.find(a=>a.app_id===id)||apps.find(a=>a.app_id.replace(/\//g,'-')===id),entries=app?.sidebars_shown||[];if(!entries.length)return;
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
