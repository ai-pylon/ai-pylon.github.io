import {confirmValue} from './helpers.js';
import {promptValue} from './helpers.js';
import {dialog, button, closeDialog, input, findNode} from './helpers.js';
import {saveCopy} from './save.js';
import {listDocuments, openDocument, openNode} from './documents.js';
import {api} from './services.js';
import {translate} from './translate.js';
import {listPosts} from './blog.js';
export function showTools(ctx) {
      const body=dialog(ctx, 'Writing and document tools');
      button(ctx, 'Edit selection with AI',()=>{closeDialog(ctx, body);DocEditorWriting.editSelection();},body);
      button(ctx, 'Review selection',()=>{closeDialog(ctx, body);DocEditorWriting.addReviewComment();},body);
      button(ctx, 'Apply review queue',()=>{closeDialog(ctx, body);DocEditorWriting.pushReviewQueue();},body);
      button(ctx, 'Writing intent',()=>{closeDialog(ctx, body);DocEditorWriting.manageIntent();},body);
      button(ctx, 'Writing history',()=>{const target=dialog(ctx, 'Writing edit history');const pre=document.createElement('pre');pre.textContent=JSON.stringify(DocEditorWriting.getEditHistory(),null,2);target.append(pre);},body);
      button(ctx, 'Save Markdown copy',async()=>{
        await saveCopy(ctx);
      },body);
      const db=input(ctx, body,'Database path',ctx.dbPath);
      button(ctx, 'Use database',()=>ctx.saveBefore(async()=>{ctx.dbPath=db.value.trim();ctx.docId=0;ctx.tree=null;ctx.loadSource('','');const url=new URL(location.href);url.searchParams.set('db',ctx.dbPath);history.replaceState(null,'',url);await listDocuments(ctx);}),body);
      button(ctx, 'Parse Markdown into database',async()=>{
        const title=await promptValue(ctx, 'Document title');if(!title)return;
        const result=await api(ctx, 'doc_structure.parse',{text:ctx.editor.getValue(),title});
        await ctx.saveBefore(()=>openDocument(ctx, result.doc_id));closeDialog(ctx, body);
      },body);
      button(ctx, 'Import document into database',async()=>{
        const filepath=await promptValue(ctx, 'File path to import');if(!filepath)return;
        const r=await api(ctx, 'doc_structure.import_file',{filepath,workspace_path:ctx.dbPath || undefined});await listDocuments(ctx);ctx.status('Imported '+r.nodes_imported+' nodes');closeDialog(ctx, body);
      },body);
      button(ctx, 'Move node',()=>ctx.saveBefore(async()=>{
        if(ctx.state.source.kind!=='node')throw new Error('Open a database node first.');
        if(ctx.state.source.id===ctx.docId)throw new Error('Move a child node rather than the document root.');
        const parent=await promptValue(ctx, 'New parent node ID');if(!parent)return;
        if(!/^\d+$/.test(parent) || Number(parent)===ctx.state.source.id)throw new Error('Enter a different numeric parent ID.');
        const target=Number(parent);let candidate=findNode(ctx, ctx.tree,ctx.state.source.id);
        if(findNode(ctx, candidate,target))throw new Error('A node cannot move inside its own children.');
        await api(ctx, 'doc_structure.move_node',{node_id:ctx.state.source.id,target_parent_id:target});await openDocument(ctx, ctx.docId);
      }),body);
      button(ctx, 'Delete node',async()=>{
        if(ctx.state.source.kind!=='node')throw new Error('Open a database node first.');
        if(!await confirmValue(ctx,'Delete this node and its children?'))return;
        const root=ctx.state.source.id===ctx.docId;
        await api(ctx, 'doc_structure.delete_node',{node_id:ctx.state.source.id});ctx.loadSource('','');
        if(root){ctx.docId=0;ctx.tree=null;await listDocuments(ctx);}else await openDocument(ctx, ctx.docId);
      },body);
      button(ctx, 'Rename node',async()=>{
        if(ctx.state.source.kind!=='node') throw new Error('Open a database node first.');
        const key=await promptValue(ctx, 'Node title',ctx.state.source.key);if(key===null)return;
        await api(ctx, 'doc_structure.update_node',{node_id:ctx.state.source.id,key});ctx.state.source.key=key;ctx.status('Node renamed');
      },body);
      button(ctx, 'Insert child node',()=>ctx.saveBefore(async()=>{
        if(!ctx.docId) throw new Error('Open a database document first.');
        const key=await promptValue(ctx, 'New heading');if(!key)return;
        const r=await api(ctx, 'doc_structure.insert_node',{doc_id:ctx.docId,parent_id:ctx.state.source.id,type:'heading',key});
        await openDocument(ctx, ctx.docId);await openNode(ctx, r.node_id);
      }),body);
      button(ctx, 'Plugins',async()=>{await ctx.host.save();closeDialog(ctx, body);DocEditorExtensions.showPluginMenu(ctx.context,null);},body);
      button(ctx, 'Document variation',async()=>{await ctx.host.save();closeDialog(ctx, body);DocEditorExtensions.showVariationDialog(ctx.context);},body);
      button(ctx, 'Generate presentation',async()=>{
        if(!ctx.docId)throw new Error('Open a database document first.');await ctx.host.save();
        const r=await api(ctx, 'doc_structure.doc_to_presentation',{doc_id:ctx.docId,style:'concise'});
        const deck=await api(ctx, 'doc_structure.render_marp',{presentation_id:r.presentation_id});
        ctx.loadSource('',deck.marp);ctx.state.dirty=true;closeDialog(ctx, body);
      },body);
      button(ctx, 'Translate document',()=>translate(ctx, body),body);
      button(ctx, 'Export database document',async()=>{
        if(!ctx.docId)throw new Error('Open a database document first.');await ctx.host.save();
        const result=await api(ctx, 'doc_structure.export_pylondb',{doc_id:ctx.docId});ctx.status('Exported '+(result.path || result.filename));
      },body);
      if(ctx.state.source.kind==='blog') {
        const image=document.createElement('input');image.type='file';image.accept='image/*';image.setAttribute('aria-label','Stage blog image');body.append(image);
        image.onchange=ctx.action(async()=>{
          const file=image.files[0],source=ctx.state.source,generation=ctx.state.generation;if(!file)return;
          const base64=await AppUIFileUtils.readBase64(file);
          const name=Date.now()+'-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
          await api(ctx, 'blog.local.stage_image',{name,data_base64:base64});
          if(generation===ctx.state.generation && source===ctx.state.source)ctx.editor.replaceSelection('\n!['+file.name.replace(/[\[\]]/g,'')+'](/images/'+name+')\n');
          ctx.status('Image staged locally: '+name);
        });
        button(ctx, 'Delete local draft',async()=>{
          if(!await confirmValue(ctx,'Delete this local draft?'))return;
          await api(ctx, 'blog.local.delete',{name:ctx.state.source.name});ctx.loadSource('','');await listPosts(ctx);closeDialog(ctx, body);
        },body);
        for(const [label,tool] of [['Sync posts','blog.sync'],['Publish draft','blog.publish'],['Push draft to GitHub','blog.push'],['Upload staged images','blog.local.upload_images']]) {
          button(ctx, label,async()=>{await ctx.host.save();await api(ctx, tool,{name:ctx.state.source.name});ctx.status(label+' complete');},body);
        }
      }
    }
