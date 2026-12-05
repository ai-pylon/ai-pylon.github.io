/* File sidebar domain adapter. AppUI owns the declarative explorer tab. */
window.SysDocFiles = {create({state,saveBefore,loadSource,notify,status,preview}) {
  const COMMON_ACCOUNT='common',TEMPLATES_SUBPATH='sysdoc_editor/templates';
  const currentUser=()=>window.AppUIAccount?.user?.()||'alice';
  const storageBase=()=>window.SYSDOC_BASE!=null?String(window.SYSDOC_BASE):(window.SysDocRuntime?.base||'');
  const lifetime=AppUI.services.lifecycle.createScope();
  const selection=AppUI.services.lifecycle.generation();
  const timers=new Set();let mountedExplorer,mountScope,configuredRoots,router;
  const _getMdRouter=()=>router||=(AppUI.services.router?.create('sysdoc_md')||null);
  function schedule(callback,delay){const timer=setTimeout(()=>{timers.delete(timer);callback();},delay);timers.add(timer);}
  lifetime.add(()=>{for(const timer of timers)clearTimeout(timer);timers.clear();});
  function roots(){
    if(configuredRoots)return configuredRoots;
    if(!window.AppUIFileBackend?.fileStorage)return [];
    const base=storageBase();
    return configuredRoots=[
      {name:'My storage ('+currentUser()+')',path:'',icon:'\u{1F4C1}',writable:true,backend:AppUIFileBackend.fileStorage({user:currentUser,base})},
      {name:'Templates',path:TEMPLATES_SUBPATH,icon:'\u{1F4DA}',writable:false,data:{writable:false,templatesRoot:true},backend:AppUIFileBackend.fileStorage({user:COMMON_ACCOUNT,base})},
    ];
  }
  function selected(file){
    if(!file?.path||lifetime.destroyed||!mountedExplorer||mountScope?.destroyed)return;
    const ownedScope=mountScope;const generation=selection.next();
    const current=()=>!lifetime.destroyed&&!ownedScope?.destroyed&&selection.isCurrent(generation);
    const fail=error=>{if(current())notify(error.message,'error');};
    if(/\.(docx?|pptx?)$/i.test(file.path)) {
      saveBefore(()=>{if(current())location.href=SysDocRuntime.url('live',file.path);}).catch(fail);return;
    }
    const backend=file.backendRef||file.backend||mountedExplorer?.backendFor(file.path);
    if(!backend?.read)return;
    Promise.resolve().then(()=>current()?backend.read(file):null).then(result=>{
      if(!current())return;
      const content=(result&&(result.content!=null?result.content:result))||'';
      return saveBefore(()=>{if(current())loadSource(file.path,String(content));});
    }).catch(fail);
  }
  const tab={id:'files',label:'Files',type:'file-explorer',config:{
    storageKey:'sysdoc-md-files',get roots(){return roots();},
    onSelect:selected,onNotice:message=>{if(!lifetime.destroyed&&!mountScope?.destroyed)status(message);},
  },onMount(explorer){
    mountedExplorer=explorer;const scope=AppUI.services.lifecycle.createScope();mountScope=scope;
    scope.listen(window,'appui:account-change',()=>explorer.refresh());
    try {
      const route=_getMdRouter();const params=new URLSearchParams(location.search);
      const path=route?.get('file')||params.get('path')||new URLSearchParams(location.hash.slice(1)).get('path');
      if(path&&path.includes('/')&&!/\.(docx?|pptx?)$/i.test(path)&&!state.path)_loadStoragePath(path);
    } catch(error) {}
    return()=>{scope.destroy();if(mountScope===scope){mountScope=null;mountedExplorer=null;selection.next();}};
  }};
  function destroy(){lifetime.destroy();mountScope?.destroy();mountScope=null;mountedExplorer=null;configuredRoots=null;selection.next();}
  async function _loadStoragePath(wantFile) {
    const generation=selection.current();
    if (!(window.AppUIFileBackend && AppUIFileBackend.fileStorage)) return;
    const base = storageBase();
    const slash = wantFile.indexOf('/');
    let owner = slash > 0 ? wantFile.slice(0, slash) : '';
    let rel = slash > 0 ? wantFile.slice(slash + 1) : wantFile;
    // Legacy / unqualified path (no explicit owner segment): infer common vs the
    // signed-in user from the known shared prefixes.
    const knownOwner = owner === 'common' || owner === currentUser();
    if (!knownOwner) {
      const isCommon = /^(sysdoc_editor|plantuml_python)\//.test(wantFile) || wantFile.indexOf('templates/') >= 0;
      owner = isCommon ? COMMON_ACCOUNT : currentUser();
      rel = wantFile;   // the whole thing is the relpath for that account
    }
    const acct = owner;
    const be = AppUIFileBackend.fileStorage({ user: () => acct, base });
    let tries = 0;
    const attempt = async () => {
      if(lifetime.destroyed||!selection.isCurrent(generation)||state.path)return;
      tries++;
      try {
        const r = await Promise.resolve(be.read({ path: rel, name: rel.split('/').pop() }));
        const c = (r && (r.content != null ? r.content : r)) || '';
        if (c && !state.path && !lifetime.destroyed && selection.isCurrent(generation)) {
          loadSource(rel, String(c));
          // Keep the URL route OWNER-QUALIFIED (loadSource persisted the stripped
          // remainder); re-set it to the full <owner>/<rel> so a reload resolves.
          try { const _r2 = _getMdRouter(); if (_r2) _r2.set('file', wantFile, { replace: true, silent: true }); } catch (e) {}
          // Trigger the initial preview (the content-area pane): loadSource's
          // editor.setValue fires a debounced preview, but force one now so the
          // preview isn't blank until the first edit.
          try { preview(); } catch (e) {}
          return;
        }
      } catch (e) { /* retry */ }
      if (tries <= 6 && !state.path && !lifetime.destroyed && selection.isCurrent(generation)) schedule(attempt, 400 * tries);
    };
    await attempt();
  }
  return {tab,router:_getMdRouter,loadPath:_loadStoragePath,destroy};
}};
