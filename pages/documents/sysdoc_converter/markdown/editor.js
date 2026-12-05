import {createShell} from './editor/layout.js';
import {createMenu} from './editor/menu.js';
import {updateWordCount,updateOutline,filterOutline,highlightOutline} from './editor/outline.js';
import {loadSource,open,save} from './editor/documents.js';
import {exportDocument} from './editor/export.js';
import {action,saveBefore,navigateEditor} from './editor/actions.js';

let mounted=null;
export function mount(options={}) {
mounted?.destroy();
const controller=new AbortController(),scope=AppUI.services.lifecycle.createScope();
scope.signal=controller.signal;scope.add(()=>controller.abort());
const ctx={options,scope,destroy:()=>scope.destroy()};mounted=ctx;
Object.assign(ctx,{updateWordCount:(...args)=>updateWordCount(ctx,...args),updateOutline:(...args)=>updateOutline(ctx,...args),filterOutline:(...args)=>filterOutline(ctx,...args),highlightOutline:(...args)=>highlightOutline(ctx,...args),loadSource:(...args)=>loadSource(ctx,...args),open:(...args)=>open(ctx,...args),save:(...args)=>save(ctx,...args),exportDocument:(...args)=>exportDocument(ctx,...args),action:(...args)=>action(ctx,...args),saveBefore:(...args)=>saveBefore(ctx,...args),navigateEditor:(...args)=>navigateEditor(ctx,...args)});
ctx.pageId=ctx.options.id || 'sysdoc_editor';
ctx.pageTitle=ctx.options.title || 'SysDoc Editor';
ctx.state={path: '', template: '', output: 'pptx', dirty: false, generation: 0, revision: 0, source: {kind:'file'}, snapshot: ''};
ctx.el=id => document.getElementById(id);
ctx.status=message => {if(ctx.scope.destroyed)return;if (ctx.shell) ctx.shell.setStatus(message);else AppUI.setStatus(message);};
ctx.notify=(message, type = 'info') => {
    ctx.status(message);
    if(!ctx.scope.destroyed){const toast=AppUI.components.Toast;(toast[type]||toast.info)?.(message);}
  };
ctx.services=SysDocEditorServices.create({getEditor:()=>ctx.editor});
ctx.binding=ctx.services.binding;ctx.normalizePath=ctx.services.normalizePath;
ctx.call=(name,params,request={})=>ctx.services.call(name,params,{...request,signal:request.signal||ctx.scope.signal});
ctx.outline=SysDocOutline.create({getEditor:()=>ctx.editor,onHeadingActive:index=>ctx.syncPreviewToHeading(index)});
ctx.previewPane=SysDocPreview.create({state:ctx.state,getEditor:()=>ctx.editor,binding:ctx.binding,call:ctx.call,action:ctx.action,highlightOutline:ctx.highlightOutline});
ctx.preview=ctx.previewPane.render;
ctx.previewSource=ctx.previewPane.source;
ctx.syncPreviewToHeading=ctx.previewPane.syncHeading;
ctx.files=SysDocFiles.create({state:ctx.state,saveBefore:ctx.saveBefore,loadSource:ctx.loadSource,notify:ctx.notify,status:ctx.status,preview:ctx.preview});
ctx._getMdRouter=ctx.files.router;
ctx._loadStoragePath=ctx.files.loadPath;
// On-the-fly file handling (drop a .md to edit, download to save/export). Adds
// ctx.openDroppedFile / openFilePicker / downloadMarkdown / downloadExport /
// mountMdDrop. Installed before the menu so its action handlers can use them.
try { window.SysDocMarkdownOnTheFly && window.SysDocMarkdownOnTheFly.install(ctx); } catch (e) { (window.AppUILogger?.console('documents/sysdoc_converter') || console).error('md on-the-fly install failed', e); }
ctx.menu=createMenu(ctx);
ctx.shell=createShell(ctx);
try { ctx.mountMdDrop && ctx.mountMdDrop(); } catch (e) { (window.AppUILogger?.console('documents/sysdoc_converter') || console).error('md drop mount failed', e); }
ctx.scope.listen(window,'beforeunload', event => {if(ctx.state.dirty){event.preventDefault();event.returnValue='';}});
ctx.scope.listen(window,'pagehide',event=>{if(!event.persisted)ctx.scope.destroy();});
ctx.scope.add(()=>{ctx.state.generation++;ctx.outline.destroy();ctx.files.destroy();ctx.previewPane.destroy();ctx.workspace?.destroy();clearTimeout(ctx.previewTimer);});
ctx.action(async () => {
    const params = new URLSearchParams(location.search);
    const _r = ctx._getMdRouter();
    // Canonical param: the AppUIRouter's appui.sysdoc_md.file; ?path= is a legacy
    // inbound fallback (hash too).
    let path = (_r && _r.get('file'))
      || params.get('path')
      || new URLSearchParams(location.hash.slice(1)).get('path');
    let origin;
    if (!path && params.get('src')) {
      const imported = await SysDocRuntime.importSource(params.get('src'), params.get('name'), params.get('user'));
      if(ctx.scope.destroyed)return;
      path = imported.path;
      origin = imported.origin;
    }
    // A storage-scoped path (contains '/') must be read via the file-storage
    // backend (common or the user's own), NOT the local file API. Do it HERE at
    // init so it loads regardless of which sidebar tab is active (the Files-tab
    // resume only runs when that tab is rendered — Outline/Preview is default, so
    // a deep-linked file never loaded). Mirrors the viewer's tab-independent
    // resume.
    const isStoragePath = path && path.indexOf('/') >= 0;
    if (path && isStoragePath && !/\.(docx?|pptx?)$/i.test(path)) {
      await ctx._loadStoragePath(path);
    } else if (path && !isStoragePath) { await ctx.open(path);if(!ctx.scope.destroyed)ctx.state.origin = origin || null; }
    else if (!path) await ctx.workspace.restore();
  })();
return ctx;
}
window.SysDocEditor={mount};
