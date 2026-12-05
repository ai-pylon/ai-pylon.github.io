import {cancelled} from './services.js';
export const esc = value => AppUI.utils.text.esc(value ?? '');
export function button(ctx, label, fn, target) {
      const b = document.createElement('button'); b.textContent = label;
      const body = target.closest?.('#md-tool-dialog');
      const scope = ctx.dialogScopes.get(body) || ctx.listScope || ctx.workspaceScope;
      scope.listen(b, 'click', ctx.action(async () => {
        if (scope.destroyed || ctx.workspaceScope.destroyed) return;
        try { return await fn(); } catch (error) { if (scope.destroyed || error.name === 'AbortError') return; throw error; }
      })); target.append(b); return b;
    }

export function closeDialog(ctx, body) {
      const overlay = body.closest('.ui-dialog-overlay');
      if (overlay) AppUI.components.Dialog.close(overlay);
    }

export function dialog(ctx, title) {
      if (ctx.workspaceScope.destroyed) throw cancelled();
      if (ctx.toolDialog) AppUI.components.Dialog.close(ctx.toolDialog);
      const body = document.createElement('div'); body.id = 'md-tool-dialog'; body.className = 'md-tool-body';
      const scope = AppUI.services.lifecycle.createScope();
      const controller = new AbortController(); scope.signal = controller.signal;
      scope.add(() => controller.abort());
      ctx.dialogScopes.set(body, scope);
      const overlay = AppUI.components.Dialog.show({title, body, width:'min(1100px, 92vw)', buttons: [],
        onClose() {scope.destroy(); if (ctx.toolDialog === overlay) {ctx.toolDialog = null; ctx.toolBody = null;}},
      });
      ctx.toolDialog = overlay; ctx.toolBody = body;
      return body;
    }

export function input(ctx, target, label, value = '') {
      const l = document.createElement('label'); l.textContent = label;
      const field = document.createElement('input'); field.value = value; field.setAttribute('aria-label', label);
      l.append(field); target.append(l); return field;
    }

export function findNode(ctx, node, id) {
      if (Array.isArray(node)) { for (const n of node) { const found = findNode(ctx, n,id); if(found) return found; } return null; }
      if (!node) return null;
      return node.id === id ? node : findNode(ctx, node.children || [],id);
    }

export function listButton(ctx, title, fn, level = 0) {
      const scope = ctx.listScope || ctx.workspaceScope;
      const b = button(ctx, title, () => ctx.saveBefore(() => {if (!scope.destroyed) return fn();}), ctx.sourceList); b.className = 'md-outline-item'; b.style.paddingLeft = (8+level*12)+'px';
    }

export function promptValue(ctx, title, value = '', owner) {
  const scope = owner || ctx.dialogScopes.get(ctx.toolBody) || ctx.workspaceScope;
  if (scope.destroyed) return Promise.resolve(null);
  return new Promise(resolve => {
    let complete = false, overlay;
    const finish = result => {if (complete) return; complete = true; resolve(result);};
    overlay = AppUI.components.Dialog.form({title, submitLabel:'OK', submitOnEnter:true,
      fields:[{name:'value',label:title,default:value ?? ''}],
      onSubmit:values => finish(scope.destroyed ? null : values.value),
      onClose:() => {finish(null); overlay = null;}
    });
    scope.add(() => {if (overlay) AppUI.components.Dialog.close(overlay); finish(null);});
  });
}

export function confirmValue(ctx, message) {
  const scope = ctx.dialogScopes.get(ctx.toolBody) || ctx.workspaceScope;
  if (scope.destroyed) return Promise.resolve(false);
  return new Promise(resolve => {
    let complete = false, overlay;
    const finish = value => {if (complete) return; complete = true; resolve(value);};
    const body = document.createElement('p'); body.textContent = message;
    overlay = AppUI.components.Dialog.show({title:'Confirm',body,
      buttons:[{text:'OK',action:() => finish(!scope.destroyed)},{text:'Cancel'}],
      onClose:() => {finish(false); overlay = null;}
    });
    scope.add(() => {if (overlay) AppUI.components.Dialog.close(overlay); finish(false);});
  });
}
