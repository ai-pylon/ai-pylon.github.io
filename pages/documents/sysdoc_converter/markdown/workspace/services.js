export function cancelled() { return Object.assign(new Error('Request cancelled'), {name:'AbortError'}); }
export async function scoped(ctx, name, params, path, options = {}) {
  const signal = options.signal || ctx.controller.signal;
  if (ctx.workspaceScope.destroyed || signal.aborted) throw cancelled();
  const result = await ctx.call(path ? 'doc_structure.workspace_call' : name,
    path ? {operation:name, params, db_path:path} : params, {...options, signal});
  if (ctx.workspaceScope.destroyed || signal.aborted) throw cancelled();
  return result;
}
export function api(ctx, name, params = {}, options) {
  return scoped(ctx, name, params, name.startsWith('doc_structure.') ? ctx.dbPath : '', options);
}
export function beginNavigation(ctx) {
  ctx.navigationScope?.destroy();
  const scope = AppUI.services.lifecycle.createScope();
  const controller = new AbortController();
  scope.signal = controller.signal;
  scope.current = () => !scope.destroyed && !ctx.workspaceScope.destroyed && ctx.navigationScope === scope;
  ctx.navigationScope = scope;
  scope.add(() => {controller.abort(); if (ctx.navigationScope === scope) ctx.navigationScope = null;});
  ctx.workspaceScope.add(() => scope.destroy());
  return scope;
}
export function resetSourceList(ctx) {
  ctx.listScope?.destroy();
  const scope = AppUI.services.lifecycle.createScope();
  ctx.listScope = scope;
  ctx.workspaceScope.add(() => scope.destroy());
  ctx.sourceList.replaceChildren();
}
