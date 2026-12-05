export function action(ctx,fn) {
    return async () => {
      if(ctx.scope?.destroyed)return;
      try { await fn(); } catch (error) { ctx.notify(error.message, 'error'); }
    };
  }

export async function saveBefore(ctx,fn) {
    const generation=ctx.state.generation;if(ctx.scope?.destroyed)return;
    if (ctx.state.dirty) await ctx.save(ctx.state.path || undefined);
    if(ctx.scope?.destroyed||generation!==ctx.state.generation)return;
    if (ctx.state.dirty) throw new Error('Save the current changes before opening another document.');
    return fn();
  }

export function navigateEditor(ctx,path, carrySource = true) {
    return ctx.saveBefore(() => {
      const target = new URL(path, location.origin);
      if (carrySource && ctx.state.source.kind === 'file' && ctx.state.path) target.searchParams.set('path', ctx.state.path);
      location.href = target.href;
    });
  }
