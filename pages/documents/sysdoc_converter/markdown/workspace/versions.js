import {dialog, button, closeDialog} from './helpers.js';
export function historyKey(ctx) {
      const source=ctx.state.source;
      // Preserve saved browser history from before the editor consolidation.
      return 'sysdoc_editor_md:history:'+JSON.stringify(source.kind==='file'?['file',ctx.state.path]:source.kind==='node'?['node',source.dbPath,source.id]:['blog',source.name]);
    }

export function versions(ctx) {
  const items = AppUI.utils.storage.getJSON(historyKey(ctx), []);
  return Array.isArray(items) ? items : [];
}

export function record(ctx, text) {
      if(ctx.state.source.kind==='file' && !ctx.state.path)return;
      const items=versions(ctx);if(items.at(-1)?.text===text)return;
      items.push({time:new Date().toISOString(),text});
      try{AppUI.utils.storage.setJSON(historyKey(ctx),items.slice(-10));}catch(_){ctx.status('Saved; browser history storage is full.');}
    }

export function showVersions(ctx) {
      const body=dialog(ctx, 'Saved versions');const items=versions(ctx);
      if(!items.length)body.append('Versions are recorded when this document is opened or saved.');
      items.slice().reverse().forEach(item=>{
        const group=document.createElement('div');group.className='md-row';body.append(group);
        const label=document.createElement('span');label.textContent=new Date(item.time).toLocaleString();group.append(label);
        button(ctx, 'Compare version',()=>SysDocDiff.mount(dialog(ctx, 'Compare saved version'),item.text,ctx.editor.getValue()),group);
        button(ctx, 'Restore to editor',()=>{ctx.editor.setValue(item.text);closeDialog(ctx, body);ctx.status('Version restored; save to keep this change.');},group);
      });
    }
