SDE.renderRightSidebar=function(host){
 const scope=SDE.RightSidebarUI.begin(host);
 // Templates tab removed: on-the-fly only (no managed filesystem to save a
 // new-from-template document into). Bring in a document by dropping it.
 const tabs=AppUI.components.SidebarTabs.create({container:host,storageKey:'sysdoc-editor-right-tabs',tabs:[
  {id:'props',label:'Properties',render:panel=>SDE.renderProperties(panel,scope)},
  {id:'chat',label:'AI',render:panel=>SDE.renderAIChat(panel,scope)},
 ]});scope.add(()=>tabs.destroy());return ()=>scope.destroy();
};
