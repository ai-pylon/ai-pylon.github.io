/* Shared selection, routing and context actions for tree/list/gallery nodes. */
(function(root,factory){const api=root.AppUINodeBehavior||factory(root);root.AppUINodeBehavior=api;if(typeof module==='object'&&module.exports)module.exports=api;})(typeof window!=='undefined'?window:globalThis,root=>{
'use strict';
function bindContext(element,handler){
 const context=event=>handler(event),keyboard=event=>{if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){event.preventDefault?.();event.stopPropagation?.();const r=element.getBoundingClientRect?.()||{left:0,top:0};handler({target:element,clientX:r.left+20,clientY:r.top+20,preventDefault(){},stopPropagation(){}});}};
 element.addEventListener('contextmenu',context);element.addEventListener('keydown',keyboard);
 return()=>{element.removeEventListener('contextmenu',context);element.removeEventListener('keydown',keyboard);};
}
function create(options={}){
 const policy=options.policy||root.AppUINodePolicy||root._AppUITreePolicy;if(!policy)throw Error('AppUI node policy unavailable');
 let dead=false,menuVersion=0,menuAbort=null;const bindings=new Set();
 const pathFor=options.pathFor||((n)=>n.path??n.uri??n.url??n.id),navigable=options.navigable||((n)=>!n?.data?.info&&!n?.data?.err&&!n?.data?.signin&&!n?.data?.hint&&!n?.data?.addTransport&&!n?.data?.more&&!n?.data?.morePager&&!n?.data?.loadMore&&!['more','retry'].includes(n?.data?.kind));
 const settings=options.route===false?{enabled:false}:options.route||{};
 const route=policy.route({id:options.id||policy.namespace('nodes'),pathFor,...settings,onError:options.onError,routerFactory:options.routerFactory||settings.routerFactory,location:options.location||settings.location,reveal:(path,trail,ctx)=>{menuVersion++;menuAbort?.abort();return options.restore?.(path,trail,ctx);}});
 function persist(node,settings){if(dead||!node||!navigable(node))return false;menuVersion++;menuAbort?.abort();return route.persist(node,settings);}
 function link(node){return !dead&&node&&navigable(node)?route.link(node):null;}
 const execute=action=>async()=>{try{return await action();}catch(error){options.onError?.(error);}};
 function defaults(node){return policy.menu(node,{link,open:options.open?execute(()=>select(node)):null,pathFor:options.copyPathFor||pathFor,copyText:options.copyText,openUrl:options.openUrl,expandAll:options.expandAll,collapseAll:options.collapseAll,refresh:options.refresh?execute(()=>options.refresh(node)):null}).filter(item=>!options.hideDefaults?.includes(item.id));}
 async function items(node){
  const custom=(typeof options.actions==='function'?await options.actions(node):options.actions)||[];
  const wrap=item=>({...item,...(item.action?{action:execute(item.action)}:{}),...(item.submenu?{submenu:item.submenu.map(wrap)}:{})});
  const extras=custom.map(wrap);
  const base=defaults(node),ids=new Set(extras.filter(i=>i.id).map(i=>i.id));
  return policy.merge(base.filter(i=>!ids.has(i.id)),extras,options.menuMode);
 }
 async function select(node,{persist:write=true}={}){if(dead)return;if(write)persist(node);return options.open?.(node);}
 async function showContext(node,event){
  event.preventDefault?.();event.stopPropagation?.();const version=++menuVersion;menuAbort?.abort();const request=new AbortController();menuAbort=request;const signal=request.signal;
  const doc=options.document||root.document,win=options.window||root;const cancel=event=>{if(event.type!=='keydown'||event.key==='Escape')request.abort();};
  const listeners=[[doc,'keydown'],[doc,'pointerdown'],[doc,'contextmenu'],[win,'popstate']];for(const [target,name] of listeners)target?.addEventListener?.(name,cancel,true);
  const point={target:event.target,clientX:event.clientX??event.x??0,clientY:event.clientY??event.y??0,preventDefault(){},stopPropagation(){}};
  try{
   if(!options.showMenu&&!root.AppUIContextMenu)await root.AppUIAssets?.load('contextMenu');
   const menu=await items(node);if(dead||signal.aborted||version!==menuVersion)return false;
   const show=options.showMenu||((event,items,opts)=>root.AppUIContextMenu?.show(event,items,opts));
   show(point,menu,{signal,onCommand:options.onCommand});return true;
  }catch(error){if(!dead&&!signal.aborted)options.onError?.(error);return false;}
  finally{for(const [target,name] of listeners)target?.removeEventListener?.(name,cancel,true);}
 }
 function bind(element,nodeOrGetter,{selectOnClick=false,selectOnEnter=selectOnClick}={}){
  const get=typeof nodeOrGetter==='function'?nodeOrGetter:()=>nodeOrGetter;
  const release=bindContext(element,event=>{const node=get();if(node)void showContext(node,event);});
  const click=event=>{if(event.target!==element&&event.target?.closest?.('a[href],button,input,select,textarea,[data-act]'))return;const node=get();if(!node)return;if(event.ctrlKey||event.metaKey){const href=link(node);if(href){event.preventDefault();event.stopPropagation();event.stopImmediatePropagation?.();(options.openUrl||((url)=>root.open(url,'_blank','noopener')))(href);}return;}if(selectOnClick)void execute(()=>select(node))();};
  const middle=event=>{if(event.button!==1)return;const href=link(get());if(href){event.preventDefault();(options.openUrl||((url)=>root.open(url,'_blank','noopener')))(href);}};
  const enter=event=>{if(selectOnEnter&&event.key==='Enter'&&event.target===element){event.preventDefault();void execute(()=>select(get()))();}};
  element.addEventListener('keydown',enter);
  element.addEventListener('click',click,true);element.addEventListener('auxclick',middle);
  const dispose=()=>{release();element.removeEventListener('keydown',enter);element.removeEventListener('click',click,true);element.removeEventListener('auxclick',middle);bindings.delete(dispose);};bindings.add(dispose);return dispose;
 }
 function releaseBindings(){for(const dispose of [...bindings])dispose();}
 function destroy(){if(dead)return;dead=true;menuVersion++;menuAbort?.abort();for(const dispose of [...bindings])dispose();route.destroy();}
 return {route,persist,select,link,defaults,items,showContext,bind,releaseBindings,restore:()=>route.restore(),clear:()=>route.clear(),current:()=>route.current(),destroy};
}
return {create,bindContext};
});
