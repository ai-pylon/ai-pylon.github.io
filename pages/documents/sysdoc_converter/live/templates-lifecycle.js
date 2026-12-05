/* Resource ownership shared by the Live template UI fragments. */
SDE.TemplateUI = (() => {
  const dialogs = new Map(), regions = new WeakMap();
  let lifetime;
  function root() {
    if (!lifetime) {
      lifetime = AppUI.services.lifecycle.createViewScope();
    }
    return lifetime;
  }
  function dialog(key, options) {
    if (root().destroyed) return null;
    dialogs.get(key)?.scope.destroy();
    let record;const owner=AppUI.services.lifecycle.createViewScope({parent:root(),isCurrent:()=>dialogs.get(key)===record});record={scope:owner,overlay:null};
    dialogs.set(key,record);
    record.overlay = AppUI.components.Dialog.show({...options,signal:owner.signal,onClose:() => {owner.destroy(); options.onClose?.();}});
    owner.add(() => {
      if (dialogs.get(key) === record) dialogs.delete(key);
      const overlay = record.overlay; record.overlay = null;
      if (overlay) AppUI.components.Dialog.close(overlay);
    });
    return record;
  }
  function region(host) {
    regions.get(host)?.destroy();let parent=root();
    for(const record of dialogs.values())if(record.overlay?.contains(host)){parent=record.scope;break;}
    const owner=AppUI.services.lifecycle.createViewScope({host,parent,isCurrent:()=>regions.get(host)===owner});regions.set(host,owner);
    owner.add(()=>{if(regions.get(host)===owner)regions.delete(host);});return owner;
  }
  function notify(message,type='info') {AppUI.components.Toast?.[type === 'warning' ? 'warn' : type]?.(message);}
  return {root,dialog,region,get:key => dialogs.get(key),notify};
})();
