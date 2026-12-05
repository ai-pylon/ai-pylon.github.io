// appui-global-guard: ready-loaded -- bootstrap loads this after AppUIReady.
SDE.SidebarUI = (() => {
  const views = new Map(), root = AppUI.services.lifecycle.createViewScope();
  function begin(key,host) {
    views.get(key)?.destroy();
    const scope=AppUI.services.lifecycle.createViewScope({host,parent:root,isCurrent:()=>views.get(key)===scope && (!scope.marker || scope.marker.isConnected)});
    scope.host=host;views.set(key,scope);scope.add(()=>{if(views.get(key)===scope)views.delete(key);});return scope;
  }
  function watch(scope) {scope.marker=scope.host.firstElementChild;}
  function menu(scope, items) {
    return items.map(item => ({...item,
      ...(item.action ? {action: (...args) => {if (scope.current()) return item.action(...args);}} : {}),
      ...(item.submenu ? {submenu: menu(scope, item.submenu)} : {})}));
  }
  return {begin, watch, menu, get: key => views.get(key)};
})();
