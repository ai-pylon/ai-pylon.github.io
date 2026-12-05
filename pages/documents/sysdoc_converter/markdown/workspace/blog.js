import {api, beginNavigation, resetSourceList} from './services.js';
import {listButton, promptValue} from './helpers.js';
export async function listPosts(ctx) {
  const scope = beginNavigation(ctx); if (!scope.current()) return;
  try {
    const result = await api(ctx,'blog.local.list',{}, {signal:scope.signal});
    if (!scope.current()) return;
    resetSourceList(ctx);
    listButton(ctx,'New blog draft',async () => {
      const name = await promptValue(ctx,'Draft filename',new Date().toISOString().slice(0,10) + '-untitled.md');
      if (name && scope.current()) ctx.loadSource('','---\nlayout: post\ntitle: Untitled\ndate: ' + new Date().toISOString().slice(0,10) + '\n---\n\n',{kind:'blog',name});
    });
    for (const post of result.posts || []) listButton(ctx,post.title || post.name,() => openPost(ctx,post.name));
  } catch (error) {if (scope.current()) throw error;}
}
export async function openPost(ctx, name) {
  const scope = beginNavigation(ctx); if (!scope.current()) return;
  try {
    const post = await api(ctx,'blog.local.get',{name}, {signal:scope.signal});
    if (!scope.current()) return;
    const frontmatter = Object.entries(post.frontmatter || {}).map(([key,value]) => key + ': ' + JSON.stringify(value)).join('\n');
    ctx.loadSource('','---\n' + frontmatter + '\n---\n\n' + (post.body || ''),{kind:'blog',name:post.name || name});
  } catch (error) {if (scope.current()) throw error;}
}
