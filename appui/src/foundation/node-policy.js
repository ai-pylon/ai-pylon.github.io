/* Shared node policy: one source for full and portable AppUI. */
(function(root,factory){const value=root.AppUINodePolicy||factory(root);root._AppUITreePolicy=value;root.AppUINodePolicy=value;if(typeof module==='object'&&module.exports)module.exports=value;})(typeof window!=='undefined'?window:globalThis,root=>{
  let sequence = 0;
  let activeLoads = 0;
  const loads = [];
  function pump() {
    while (activeLoads < 4 && loads.length) {
      const item = loads.shift(); item.signal?.removeEventListener('abort', item.abort);
      if (item.signal?.aborted) { item.resolve(null); continue; }
      activeLoads++;
      Promise.resolve().then(item.task).then(item.resolve, item.reject).finally(() => { activeLoads--; pump(); });
    }
  }
  function load(task, {signal, priority = 0} = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { resolve(null); return; }
      const item = {task, signal, priority, resolve, reject};
      item.abort = () => { const at = loads.indexOf(item); if (at >= 0) { loads.splice(at, 1); resolve(null); } };
      signal?.addEventListener('abort', item.abort, {once: true});
      loads.push(item); loads.sort((a,b) => b.priority - a.priority); pump();
    });
  }
  // The page scope route owners are prefixed with: the app id, else the page path.
  function scope() {
    const path = root.location?.pathname || globalThis.location?.pathname || '';
    return path.match(/\/apps\/([^/]+\/[^/]+)/)?.[1] || path || 'page';
  }
  function namespace(id) {
    return scope() + '.' + (id || 'tree' + (++sequence));
  }
  // URL key of a routed widget: its DOM id, else the nearest identified ancestor
  // (id / tab / panel). The page path already names the app, so the key carries no
  // app prefix. Unique per document: a second widget under the same ancestor gets -2.
  const claimed = new WeakMap();
  function cleanKey(value) {
    return String(value || '').replace(/[^A-Za-z0-9_.:-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'tree';
  }
  function domKey(el) {
    if (!el) return 'tree';
    if (claimed.has(el)) return claimed.get(el);
    let base = el.id;
    // A tab or panel names what the widget shows; a plain id may be a layout slot (app-left).
    for (let node = el.parentElement; !base && node && node !== root.document?.body; node = node.parentElement)
      base = node.getAttribute?.('data-tab-id') || node.getAttribute?.('data-panel-id') || node.id;
    base = cleanKey(base);
    const doc = el.ownerDocument || root.document;
    let key = base;
    for (let n = 2; doc?.querySelector?.('[data-route-key="' + key + '"]') && doc.querySelector('[data-route-key="' + key + '"]') !== el; n++) key = base + '-' + n;
    el.setAttribute?.('data-route-key', key);
    claimed.set(el, key);
    return key;
  }
  // Default short URL name for a route owner: the owner without its "<app>." prefix.
  function urlKey(owner, param) {
    const app = scope();
    let key = String(owner || '');
    if (key.startsWith(app + '.')) key = key.slice(app.length + 1);
    key = cleanKey(key);
    return param && param !== 'node' ? key + '.' + cleanKey(param) : key;
  }
  // Rewrite old verbose links (?appui.<owner>.<param>=…) to the short name once.
  function migrate(owners, param, shortName, location) {
    const here = location || root.location;
    if (!owners?.length || !here?.href || here !== root.location || !root.history?.replaceState) return;
    const url = new URL(here.href);
    let changed = false;
    for (const old of owners) for (const [from, to] of [['appui.' + old + '.' + param, shortName], ['appui.' + old + '.' + param + '.parents', shortName + '.parents']]) {
      if (!url.searchParams.has(from) || from === to) continue;
      if (!url.searchParams.has(to)) url.searchParams.set(to, url.searchParams.get(from));
      url.searchParams.delete(from); changed = true;
    }
    if (changed) root.history.replaceState(root.history.state, '', url);
  }
  function elementId(el) {
    const parts = [];
    for (let node = el; node && node !== root.document.body; node = node.parentElement) {
      const key = node.id || node.getAttribute('data-tab-id') || node.getAttribute('data-panel-id');
      if (key) { parts.unshift(key); break; }
      const siblings = node.parentElement ? [...node.parentElement.children].filter(n => n.tagName === node.tagName) : [node];
      parts.unshift(node.tagName.toLowerCase() + ':' + siblings.indexOf(node));
    }
    return parts.join('/') || 'tree';
  }
  function validTrail(trail) {
    return Array.isArray(trail) && trail.length <= 64 && trail.every(p => typeof p === 'string' && p.length <= 4096)
      && new Set(trail).size === trail.length && JSON.stringify(trail).length <= 8192;
  }
  function safePath(value) {
    return typeof value==='string'&&value.length<=4096&&!/[\x00-\x1f]/.test(value)
      && !/\:\/\/[^/\s]*:[^/\s]*@/.test(value)
      && !/[?&](?:access_token|refresh_token|password|api_key|authorization)=/i.test(value);
  }
  function route({id,param='node',enabled=true,short=false,alias,legacy,replace=false,reveal,trailFor,pathFor=n=>n.path,validate=safePath,routerFactory,location,onError}) {
    // Every route writes a short ?<key>= param (default: the owner without its app
    // prefix, i.e. the widget's DOM key); the verbose appui.<owner>.<param> form is still read.
    const owner=id||namespace(),Router=routerFactory||root.AppUIRouter||globalThis.AppUIRouter,shortName=alias||(short?param:urlKey(owner,param));
    Router?.alias?.(owner,param,shortName);Router?.alias?.(owner,param+'.parents',shortName+'.parents');
    if(enabled)migrate([owner,...(legacy||[])],param,shortName,location);
    let navigation=0,dead=false,abort=null,lastKey;
    const router=enabled&&Router?Router.create(owner,()=>{void restore({ifChanged:true});}):null;
    const path=n=>typeof n==='string'?n:pathFor(n);
    const valid=n=>validate(path(n))&&(!trailFor||(validTrail(trailFor(n))&&trailFor(n).every(validate)));
    function persist(node,{replace:replaceEntry=replace}={}) {
      navigation++;abort?.abort();
      if(!router||!valid(node))return false;
      const value=path(node),trail=trailFor?.(node)||[];lastKey=JSON.stringify([value,trail]);
      if(router.get(param)!==value)router.set(param,value,{replace:replaceEntry,silent:true});
      if(trailFor)router.set(param+'.parents',trail.length?JSON.stringify(trail):null,{replace:true,silent:true});
      return true;
    }
    function link(node) {
      if(!enabled||!valid(node))return null;
      const here=location||root.location||globalThis.location;if(!here?.href)return null;
      const url=new URL(here.href),name='appui.'+owner+'.'+param;
      url.searchParams.delete(name);url.searchParams.delete(name+'.parents');url.searchParams.delete(shortName);
      url.searchParams.set(shortName,path(node));
      const trail=trailFor?.(node)||[],parentName=shortName+'.parents';
      if(trail.length)url.searchParams.set(parentName,JSON.stringify(trail));else url.searchParams.delete(parentName);
      return url.href;
    }
    async function restore({ifChanged=false}={}) {
      const value=router?.get(param);
      if(dead||!router)return false;
      const invalid=()=>{navigation++;abort?.abort();onError?.(Error('Invalid node link'));return false;};
      const raw=router.get(param+'.parents')||'[]';if(raw.length>8192||(value!=null&&!validate(value)))return invalid();
      let trail;try{trail=JSON.parse(raw);}catch{return invalid();}if(!validTrail(trail)||!trail.every(validate))return invalid();
      const key=JSON.stringify([value,trail]);if(ifChanged&&key===lastKey)return true;
      const version=++navigation;abort?.abort();const request=new AbortController();abort=request;
      try{if(!reveal)return false;const handled=await reveal(value,trail,{signal:request.signal,isCurrent:()=>!dead&&navigation===version});if(dead||request.signal.aborted||navigation!==version)return false;if(handled!==false)lastKey=key;return handled!==false;}
      catch(error){if(!request.signal.aborted&&navigation===version){if(onError)onError(error);else root.console?.debug?.('Node route unavailable',error);}return false;}
    }
    function clear(){lastKey=JSON.stringify([null,[]]);navigation++;abort?.abort();if(router){router.set(param,null,{replace:true,silent:true});router.set(param+'.parents',null,{replace:true,silent:true});}}
    return {persist,restore,link,clear,current:()=>router?.get(param)??null,destroy(){dead=true;navigation++;abort?.abort();router?.destroy?.();}};
  }
  function merge(defaults, custom, mode) {
    custom = custom || [];
    if (mode === 'replace' || mode === 'exclusive' || custom.exclusive) return custom;
    return custom.length ? defaults.concat({separator: true}, custom) : defaults;
  }
  function menu(node,{link,open,pathFor=n=>n.data?.file?.path??n.data?.rootBase??n.path,
    copyText=value=>root.AppUICore?.copyText?root.AppUICore.copyText(String(value??'')):root.navigator?.clipboard?.writeText(String(value??'')),openUrl=url=>root.open(url,'_blank','noopener'),expandAll,collapseAll,refresh}={}) {
    const href=link?.(node),items=[];
    if(open)items.push({id:'open',label:'Open',action:()=>open(node)});
    items.push({id:'copy-name',label:'Copy name',action:()=>copyText(node.name??node.title??'')},
      {id:'copy-path',label:'Copy path',action:()=>copyText(pathFor(node))},
      {id:'copy-link',label:'Copy link to this node',disabled:!href,action:()=>copyText(href)},
      {id:'open-tab',label:'Open in new tab',disabled:!href,action:()=>openUrl(href)});
    if(expandAll||collapseAll||refresh)items.push({separator:true});
    if(expandAll)items.push({id:'expand-all',label:'Expand all',action:expandAll});
    if(collapseAll)items.push({id:'collapse-all',label:'Collapse all',action:collapseAll});
    if(refresh)items.push({id:'refresh',label:'Refresh',action:refresh});
    return items;
  }
  return {safePath,namespace,domKey,urlKey, elementId, validTrail, route, menu, merge, load, loadStats: () => ({active: activeLoads, queued: loads.length})};
});
