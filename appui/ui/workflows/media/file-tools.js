/* Shared local-file review, safe replacement actions and comparison frames. */
(function(){
'use strict';
const feature=AppUIMediaWorkflow;
const checked=r=>{if(!r?.ok)throw Error(r?.error||r?._error||'File operation failed');return r;};
async function frames(options,file,status){
 const r=checked(await AppUIApi.runJob(options.appId,'file_thumbnails',{id:options.item.id,path:file.path},{timeout:180,isolate:true,onProgress:p=>{status.textContent=p?.detail||'Extracting frames...';}}));
 return r.url;
}
feature.openFileComparison=function(options){
 const {el,btn}=feature.controls(options),body=el('div'),grid=el('div');
 body.append(el('p','Frames are sampled at 10%, 35%, 60% and 85% of each video. Compare the scenes and timestamps; different cuts may differ.'));
 grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(360px,100%),1fr));gap:14px;';body.append(grid);
 const files=(options.item.matched_files||[]).filter(f=>f.exists!==false);
 for(const file of files){
  const card=el('section'),status=el('div','No thumbnails generated yet.','mw-mono'),image=el('img');
  image.alt='Comparison frames for '+file.filename;image.style.cssText='width:100%;display:none;border-radius:6px;';
  const show=url=>{image.src=url;image.style.display='block';status.textContent='Four sampled frames';};
  card.append(el('strong',file.filename||file.path),el('div',[file.resolution,file.codec].filter(Boolean).join(' / '),'mw-mono'),status,image,
   btn('Generate thumbnails',async()=>{status.textContent='Queued in Work Runner...';try{show(await frames(options,file,status));}catch(e){status.textContent=e.message;}}));
  if(file.thumbnail_url)show(file.thumbnail_url);grid.append(card);
 }
 return AppUIDialog.show({title:'Compare local video files',width:'1200px',body,buttons:[{text:'Close'}]});
};
feature.reviewFileAction=function(options,file,action){
 const {el,btn}=feature.controls(options),body=el('div'),status=el('div','','mw-mono'),preview=el('div'),item=options.item;
 const folderOf=p=>String(p||'').replace(/[\\/][^\\/]*$/,'').toLowerCase();
 const candidates=(item.matched_files||[]).filter(f=>f.exists!==false&&f.path!==file.path&&!f.is_mapped&&(f.temporary||folderOf(f.path)===folderOf(file.path)));
 const destination=el('input',null,'mw-input');destination.value=item.file_library_folder||'';if(options.wholeFolder)destination.placeholder='Empty: same folder path under the library root';destination.setAttribute('aria-label','Library destination folder');
 const replacement=el('select',null,'mw-select');replacement.setAttribute('aria-label','Temporary replacement file');
 for(const f of candidates){const o=el('option',f.filename||f.path);o.value=f.path;replacement.append(o);}
 if(action==='recycle_copy'){body.append(el('div','Send this extra copy to Recycle Bin. The primary file stays as it is.'+(file.temporary?' Subtitles and other files left in its PikPak download folder go too, and the emptied folder is removed.':'')));}
 else if(action==='promote'){body.append(el('div',options.wholeFolder?'Move this PikPak folder into the library as a whole: every file keeps its name and subfolder, the copy becomes primary, and the emptied PikPak folder is removed. Existing library files are kept.':'Move this temporary copy into the library and make it primary. Existing files are kept.'),destination);}
 else{body.append(el('div',options.wholeFolder?'Send the primary video to Recycle Bin. Move the rest of its library folder beside the selected temporary copy, then remove the emptied folder.':'Send the primary video to Recycle Bin. Stage its sidefiles beside the selected temporary copy.'),replacement);}
 let plan=null,busy=false;
 const execute=el('button','Confirm operation','btn primary');execute.disabled=true;
 const invalidate=()=>{plan=null;execute.disabled=true;preview.replaceChildren();};destination.oninput=replacement.onchange=invalidate;
 body.append(btn('Preview exact changes',async()=>{
  invalidate();status.textContent='Checking files and destinations...';
  try{
   const r=checked(await options.api('file_action_preview',{id:item.id,path:file.path,action,destination:destination.value.trim(),replacement_path:replacement.value}));plan=r.plan;
   const list=el('ul');
   for(const step of plan.moves)list.append(el('li',`Move: ${step.source} → ${step.target}`));
   if(plan.recycle)list.append(el('li','Recycle Bin: '+plan.recycle.path));for(const junk of plan.discard||[])list.append(el('li',(action==='recycle_copy'?'Recycle Bin: ':'Recycle Bin (release junk): ')+junk.path));
   list.style.overflowWrap='anywhere';preview.append(list,el('div','Primary after operation: '+plan.new_primary));
   status.textContent='Nothing has moved. Review these paths, then confirm.';execute.disabled=false;
  }catch(e){status.textContent=e.message;}
 }),preview,status,execute);
 const overlay=AppUIDialog.show({title:action==='promote'?'Move PikPak copy to library':action==='recycle_copy'?'Recycle this copy':'Recycle primary and keep sidefiles',width:'900px',body,buttons:[{text:'Close',action(){return !busy;}}]});
 execute.onclick=async()=>{
  if(!plan||busy)return;busy=true;execute.disabled=true;destination.disabled=replacement.disabled=true;
  try{
   status.textContent='Queued in Work Runner...';
   checked(await AppUIApi.runJob(options.appId,'file_action_execute',{plan_id:plan.id,digest:plan.digest,confirm:true},{timeout:172800,isolate:true,onProgress:(p,job)=>{status.textContent=p?.detail||(job?.status==='pending'?'Queued in Work Runner: waiting for a free job slot...':'Verifying file copies...');}}));
   AppUIDialog.close(overlay);await options.onDone?.();
  }catch(e){plan=null;status.textContent=e.message+' The journal retains completed steps; review before retrying.';}
  finally{busy=false;destination.disabled=replacement.disabled=false;}
 };
 return overlay;
};
feature.renderFileTools=function(host,options){
 const {el,btn}=feature.controls(options),file=options.file,bar=el('div',null,'mw-row');bar.style.flexWrap='wrap';
 if(file.exists===false||file.missing)return;
 bar.append(btn('Comparison thumbnails',()=>feature.openFileComparison(options)));
 if(file.is_mapped&&!file.temporary)bar.append(btn('Recycle primary...',()=>feature.reviewFileAction(options,file,'recycle_primary')));
 if(file.temporary)bar.append(btn('Move to library...',()=>feature.reviewFileAction(options,file,'promote')));
 if(!file.is_mapped&&file.kind!=='part')bar.append(btn('Recycle this copy...',()=>feature.reviewFileAction(options,file,'recycle_copy')));
 host.append(bar);
};
})();
