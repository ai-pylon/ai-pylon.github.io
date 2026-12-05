import {api, beginNavigation, resetSourceList} from './services.js';
import {listButton, promptValue} from './helpers.js';
export async function showFiles(ctx) {
  const path = await promptValue(ctx,'Folder path',window.SysDocRuntime?.fileRoot || 'project:/data/apps/documents/sysdoc_converter_dev/inputs');
  if (path) await listFiles(ctx,path);
}
export async function listFiles(ctx, path) {
  const scope = beginNavigation(ctx); if (!scope.current()) return;
  try {
    const result = await api(ctx,'file.ls',{path}, {signal:scope.signal});
    if (!scope.current()) return;
    resetSourceList(ctx);
    listButton(ctx,'Parent folder',() => listFiles(ctx,path.replace(/[\\/][^\\/]+[\\/]?$/,'')));
    for (const file of result.items || result.files || result.entries || []) {
      const name = typeof file === 'string' ? file : file.name;
      const directory = ['directory','dir'].includes(file.type);
      if (!directory && !/\.(md|marp|docx?|pptx?)$/i.test(name)) continue;
      const full = file.path || path.replace(/[\\/]$/,'') + '/' + name;
      if (directory) {listButton(ctx,name + '/',() => listFiles(ctx,full)); continue;}
      listButton(ctx,name,() => openFile(ctx,full));
    }
  } catch (error) {if (scope.current()) throw error;}
}
export async function openFile(ctx, path) {
  const scope = beginNavigation(ctx); if (!scope.current()) return;
  if (/\.(docx?|pptx?)$/i.test(path)) {location.href = SysDocRuntime.url('live',path); return;}
  try {
    const result = await api(ctx,'file.read',{path}, {signal:scope.signal});
    if (scope.current()) ctx.loadSource(path,result.content ?? result.text ?? '');
  } catch (error) {if (scope.current()) throw error;}
}
