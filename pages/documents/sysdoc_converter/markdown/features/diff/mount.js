import {renderToolbar} from './toolbar.js';
import {renderBody} from './body.js';
const mounts = new WeakMap();
export function mount(container, original = '', modified = '') {
  mounts.get(container)?.destroy();
  if (!container.isConnected) return () => {};
  const scope = AppUI.services.lifecycle.createScope();
  const root = document.createElement('div');
  root.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
  const ctx = {scope, root, leftText: original, rightText: modified, viewMode: 'side', diffResult: null};
  ctx.current = () => !scope.destroyed && root.isConnected;
  mounts.set(container, scope);
  const toolbar = document.createElement('div'), body = document.createElement('div');
  body.style.cssText = 'flex:1;min-height:0;overflow:auto';
  root.append(toolbar, body); container.appendChild(root);
  renderToolbar(ctx, toolbar); renderBody(ctx, body);
  scope.listen(window, 'pagehide', event => {if (!event.persisted) scope.destroy();});
  if (typeof MutationObserver === 'function') {
    const observer = new MutationObserver(() => {if (!ctx.current()) scope.destroy();});
    observer.observe(document.body, {subtree: true, childList: true});
    scope.add(() => observer.disconnect());
  }
  scope.add(() => {ctx.resultScope?.destroy(); root.remove(); if (mounts.get(container) === scope) mounts.delete(container);});
  return () => scope.destroy();
}
