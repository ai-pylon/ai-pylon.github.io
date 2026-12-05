// appui-global-guard: ready-loaded -- bootstrap loads this after AppUIReady.
SDE.RightSidebarUI=(()=>{
 const views=new WeakMap();
 function begin(host,parent){const previous=views.get(host);parent=parent || previous?.parent;previous?.destroy();const scope=AppUI.services.lifecycle.createViewScope({host,parent,isCurrent:()=>views.get(host)===scope});scope.parent=parent;views.set(host,scope);scope.add(()=>{if(views.get(host)===scope)views.delete(host);});return scope;}
 return {begin};
})();
