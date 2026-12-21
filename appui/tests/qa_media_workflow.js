/* Shared media workflow UI parity with fixture-only catalogs and PikPak operations. */
window.runMediaWorkflowChecks=async function(check,until,next){
 await AppUIAssets.load('mediaWorkflow');
 check('media workflow exposes one shared public feature',AppUI.features.MediaWorkflow===AppUIMediaWorkflow);
 const nativeOp=AppUIApi.operation,nativeRun=AppUIApi.runJob,nativeEvents=window.EventSource,calls=[];let jobResult={ok:true,mapped_to_catalog:1,added:0},previewWait=null,cloudFiles=[{id:'FILE',name:'fixture.mkv',size_bytes:60*1024*1024,is_video:true}];
 AppUIApi.operation=async(app,op,args)=>{calls.push({app,op,args});if(app!=='personal/pikpak')return {ok:true};if(op==='cloud_add')return {ok:true,complete:true,task_id:'TASK',files:cloudFiles};if(op==='transfer')return {ok:true,job_id:'JOB',transfer:{id:'TRANSFER',state:'queued',destination:args.destination}};if(op==='transfers')return {ok:true,transfers:[{id:'TRANSFER',job_id:'JOB',state:'complete',bytes_copied:60*1024*1024}]};return {ok:true};};
 AppUIApi.runJob=async(app,op,args,options)=>{calls.push({app,op,args});if(op==='enrich_preview'&&previewWait)return previewWait(options);return jobResult;};window.EventSource=undefined;
 try{
  for(const kind of ['amovie','avideo']){
   const own=[];const item={id:'ITEM',title:'Fixture movie',slug:'fixture-2026',year:'2026',code:'FIX-123',description:'Keep description'};
   const options={appId:'personal/'+kind,label:kind,api:async(op,args)=>{own.push({op,args});if(op==='file_action_preview')return {ok:true,plan:{id:'PLAN',digest:'REVIEW',moves:[{source:'F:/Movie/old.srt',target:'H:/pikpak/Movie/old.srt'}],recycle:args.action==='recycle_primary'?{path:args.path}:null,new_primary:'H:/pikpak/Movie/new.mp4'}};if(op==='auto_pipeline_start')return {ok:true,job_id:'PIPELINE'};if(op==='roots_add')return {ok:true,root:{id:'ROOT',label:'Fixture'}};if(op==='enrich_recipe_get')return {ok:true,recipe:{fields:{title:['source','fallback'],description:['source']}}};return {ok:true};},tell(){},onDone(){},torrentSources:kind==='amovie'?[{id:'yts',label:'YTS'}]:[{id:'sukebei',label:'Sukebei'}]};
   const before=calls.length;AppUIMediaWorkflow.openPikPak({...options,magnet:'magnet:?xt=urn:btih:'+'a'.repeat(40),item,preserveFilenames:kind==='amovie',naming:{folder:'C:/fixture',stem:'Fixture'}});
   await until(()=>document.querySelector('.ui-dialog-overlay input[type=checkbox]'));
   const overlay=document.querySelector('.ui-dialog-overlay');
   const copy=[...overlay.querySelectorAll('button')].find(b=>b.textContent==='Download Selected to Disk');copy.click();
   await until(()=>own.some(c=>c.op==='record_download'));
   const transfer=calls.slice(before).find(c=>c.app==='personal/pikpak'&&c.op==='transfer');
   check(kind+' uses the common selective disk queue and catalog receipt',(kind==='amovie'?!('filename' in transfer.args):transfer?.args.filename==='Fixture')&&transfer.args.destination==='C:/fixture'&&own.find(c=>c.op==='record_download').args.id==='ITEM');
   check(kind+' preserves catalog-specific identity in the shared receipt',kind==='amovie'?own.find(c=>c.op==='record_download').args.slug==='fixture-2026':own.find(c=>c.op==='record_download').args.code==='FIX-123');
   if(kind==='amovie'){
    check('AMovie keeps the original filename in its receipt',own.find(c=>c.op==='record_download').args.filename==='fixture.mkv');
    check('AMovie explains filename preservation without a rename field',overlay.textContent.includes('Original video and subtitle filenames')&&[...overlay.querySelectorAll('input')].filter(i=>i.placeholder.startsWith('Target filename')).every(i=>getComputedStyle(i.parentElement).display==='none'));
   }
   AppUIDialog.close(overlay);
   if(kind==='amovie'){
    const start=calls.length,receipts=own.filter(c=>c.op==='record_download').length;
    cloudFiles=[{id:'VIDEO',name:'Release.1080p.mkv',size_bytes:60*1024*1024,is_video:true},{id:'SUB',name:'Release.1080p.ko.srt',size_bytes:2000}];
    AppUIMediaWorkflow.openPikPak({...options,item,magnet:'magnet:?xt=urn:btih:'+'b'.repeat(40),preserveFilenames:true,naming:{folder:'C:/fixture/Fixture',stem:'Fixture'}});
    await until(()=>document.querySelectorAll('.ui-dialog-overlay input[type=checkbox]').length===2);
    [...document.querySelectorAll('.ui-dialog-overlay button')].find(b=>b.textContent==='Download Selected to Disk').click();
    await until(()=>own.filter(c=>c.op==='record_download').length===receipts+2);
    check('AMovie video and subtitles keep their names inside one wrapper folder',calls.slice(start).filter(c=>c.op==='transfer').length===2&&calls.slice(start).filter(c=>c.op==='transfer').every(c=>c.args.destination==='C:/fixture/Fixture'&&!('filename' in c.args))&&own.filter(c=>c.op==='record_download').slice(-2).map(c=>c.args.filename).join('|')==='Release.1080p.mkv|Release.1080p.ko.srt');
    AppUIDialog.close();cloudFiles=[{id:'FILE',name:'fixture.mkv',size_bytes:60*1024*1024,is_video:true}];
   }
   let started;AppUIMediaWorkflow.openAutoPipeline({...options,onStarted:(id,payload)=>{started={id,payload};}});
   [...document.querySelectorAll('.ui-dialog-overlay button')].find(b=>b.textContent==='Start pipeline').click();await until(()=>started);
   check(kind+' common pipeline sends only its configured torrent sources',started.payload.torrent_sources[0]===options.torrentSources[0].id&&started.payload.confirm&&started.payload.ask_on_multiple);
   AppUIMediaWorkflow.openFolderImport(options);const folderModal=document.querySelector('.ui-dialog-overlay');folderModal.querySelector('[aria-label="Existing media folder"]').value='C:/fixture';
   [...folderModal.querySelectorAll('button')].find(b=>b.textContent==='Add and scan').click();await until(()=>!folderModal.isConnected);
   check(kind+' existing-folder loading uses its own catalog and shared background scan',calls.some(c=>c.app==='personal/'+kind&&c.op==='scan'&&c.args.root_id==='ROOT'&&c.args.confirm));
   jobResult={ok:true,providers:{source:{title:'Fixture',description:'New description'},fallback:{title:'Fallback title'}}};
   await AppUIMediaWorkflow.openEnrichment({...options,item:{...item,provider_snapshots:{fallback:{title:'Cached title',fetched_at:1700000000,via:'cdp'}}},category:kind==='amovie'?'movie':'official'});
   const recipeModal=document.querySelector('.ui-dialog-overlay');
   check(kind+' comparison table exposes current and all provider values side by side',recipeModal.querySelector('table[aria-label="Enrichment provider comparison"]')&&recipeModal.querySelector('[data-provider=fallback]').textContent.includes('Cached title')&&recipeModal.querySelector('[aria-label="Keep current for title"]').checked);
   check(kind+' provider headers identify cached CDP metadata',recipeModal.querySelector('[data-provider-status=fallback]').textContent==='Cached - CDP');
   let releaseFetch,fetchOptions;
   previewWait=options=>new Promise(resolve=>{fetchOptions=options;options.onProgress(null,{status:'pending'});releaseFetch=()=>resolve(jobResult);});
   [...recipeModal.querySelectorAll('button')].find(b=>b.textContent==='Fetch all previews').click();await until(()=>releaseFetch);
   check(kind+' provider headers show loading and preview asks for fresh data',recipeModal.querySelector('[data-provider-status=source]').dataset.state==='loading'&&calls.filter(c=>c.app===options.appId&&c.op==='enrich_preview').at(-1).args.refresh===true);
   check(kind+' fetch progress animates while the provider job is queued',recipeModal.querySelector('.appui-progress').classList.contains('is-indeterminate'));
   fetchOptions.onProgress({done:1,total:2,detail:'source fetched'},{status:'running'});
   check(kind+' fetch progress displays real completed provider counts',recipeModal.querySelector('[role=progressbar]').getAttribute('aria-valuenow')==='1'&&recipeModal.querySelector('.appui-progress-meta').textContent==='1 / 2 providers');
   previewWait=null;releaseFetch();await until(()=>recipeModal.textContent.includes('Previews ready.'));
   check(kind+' fetch progress completes when previews arrive',recipeModal.querySelector('.appui-progress').dataset.tone==='success'&&recipeModal.querySelector('[role=progressbar]').getAttribute('aria-valuenow')==='2');
   check(kind+' fetched values populate their provider columns',recipeModal.querySelector('[data-provider=source]').textContent.includes('Fixture')&&recipeModal.querySelector('[data-provider=fallback]').textContent.includes('Fallback title'));
   const priorityCell=recipeModal.querySelector('tr[data-field=title] [data-provider=fallback]');
   priorityCell.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:200,clientY:200}));await until(()=>recipeModal.querySelector('.ui-context-menu'));
   [...recipeModal.querySelectorAll('.ui-context-menu button')].find(b=>b.textContent.includes('Set priority 1')).click();
   check(kind+' right-click sets priority in the cell without copying its value',priorityCell.querySelector('.mw-matrix-rank').textContent==='1'&&recipeModal.querySelector('[aria-label="Keep current for title"]').checked);
   priorityCell.focus();priorityCell.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}));await until(()=>recipeModal.querySelector('.ui-context-menu'));
   check(kind+' cell priority menu supports keyboard access',recipeModal.querySelector('.ui-context-menu').textContent.includes('Set priority 2'));
   AppUIContextMenu.dismiss();
   recipeModal.querySelector('tr[data-field=title] [data-provider=source]').click();
   check(kind+' clicking a cell selects its value without changing fallback priorities',recipeModal.querySelector('[aria-label="Use source for title"]').checked&&recipeModal.querySelector('tr[data-field=title] [data-provider=source] .mw-matrix-rank').textContent==='2'&&recipeModal.querySelector('tr[data-field=title] [data-provider=fallback] .mw-matrix-rank').textContent==='1');
   recipeModal.querySelector('[aria-label="Use fallback for title"]').click();
   [...recipeModal.querySelectorAll('button')].find(b=>b.textContent==='Clear selection').click();
   check(kind+' clearing selections leaves recipe priority unchanged',recipeModal.querySelector('[aria-label="Keep current for title"]').checked&&recipeModal.querySelector('tr[data-field=title] [data-provider=fallback] .mw-matrix-rank').textContent==='1');
   recipeModal.querySelector('[aria-label="Use fallback for title"]').click();
   check(kind+' clicking a value selects its provider without replacing other fields',recipeModal.querySelector('[aria-label="Use fallback for title"]').checked&&recipeModal.querySelector('[aria-label="Keep current for description"]').checked);
   [...recipeModal.querySelectorAll('button')].find(b=>b.textContent==='Save recipe').click();await until(()=>recipeModal.textContent.includes('Default recipe saved.'));
   check(kind+' saved recipe retains the explicitly configured context-menu order',own.find(c=>c.op==='enrich_recipe_save').args.fields.title[0]==='fallback');
   jobResult={ok:true,applied_fields:['title']};recipeModal.querySelector('.ui-dialog-primary').click();await until(()=>calls.some(c=>c.app==='personal/'+kind&&c.op==='enrich_selective'));
   const apply=calls.find(c=>c.app==='personal/'+kind&&c.op==='enrich_selective');
   check(kind+' apply copies only the selected provider value and reuses reviewed previews',apply.args.overwrite===true&&apply.args.fields.title.join(',')==='fallback'&&!('description' in apply.args.fields)&&apply.args.prefetched.fallback?.title==='Fallback title');
   await until(()=>![...recipeModal.querySelectorAll('button')].find(b=>b.textContent==='Fetch all previews').disabled);
   jobResult={ok:true,providers:{fallback:{title:'Fallback title'}},errors:{source:'fixture failure'}};
   [...recipeModal.querySelectorAll('button')].find(b=>b.textContent==='Fetch all previews').click();await until(()=>recipeModal.querySelector('.appui-progress')?.dataset.tone==='warning');
   check(kind+' partial provider failures finish with a warning rather than a stuck bar',recipeModal.querySelector('.appui-progress-meta').textContent.includes('1 failed'));
   AppUIDialog.close(recipeModal);
   await AppUIMediaWorkflow.openEnrichment({...options,item:{...item,title:'',description:''},category:kind==='amovie'?'movie':'official'});
   const emptyModal=document.querySelector('.ui-dialog-overlay');
   check(kind+' missing values are not automatically selected for manual apply',emptyModal.querySelector('[aria-label="Keep current for title"]').checked&&emptyModal.querySelector('.ui-dialog-primary').disabled);
   AppUIDialog.close(emptyModal);
   jobResult={ok:true,applied_fields:['title'],fetched_providers:['sukebei']};
   const beforeAuto=calls.length,beforeOwn=own.length;
   await AppUIMediaWorkflow.autoEnrich({...options,item,category:kind==='amovie'?'movie':'fc2',extraTorrentSources:['sukebei']});
   const auto=calls.slice(beforeAuto).find(c=>c.op==='enrich_selective');
   check(kind+' single-item auto enrichment uses the shared backend recipe without fetching the same torrent provider again',auto?.app==='personal/'+kind&&auto.args.confirm&&!own.slice(beforeOwn).some(c=>c.op==='torrents_fetch'));
   const fileItem={...item,file_library_folder:'F:/Movie',matched_files:[{path:'F:/Movie/old.mkv',filename:'old.mkv',exists:true,is_mapped:true,temporary:false,resolution:'1280x720'},{path:'H:/pikpak/Movie/new.mp4',filename:'new.mp4',exists:true,is_mapped:false,temporary:true,resolution:'1920x1080'}]};
   const tools=document.createElement('div');document.body.append(tools);
   AppUIMediaWorkflow.renderFileTools(tools,{...options,item:fileItem,file:fileItem.matched_files[0]});
   AppUIMediaWorkflow.renderFileTools(tools,{...options,item:fileItem,file:fileItem.matched_files[1]});
   check(kind+' shared file tools expose comparison, primary recycling and temporary promotion',tools.textContent.includes('Comparison thumbnails')&&tools.textContent.includes('Recycle primary')&&tools.textContent.includes('Move to library'));
   [...tools.querySelectorAll('button')].find(b=>b.textContent==='Comparison thumbnails').click();
   const compare=document.querySelector('.ui-dialog-overlay');
   check(kind+' comparison puts both file identities and resolutions together',compare.textContent.includes('old.mkv')&&compare.textContent.includes('new.mp4')&&compare.textContent.includes('1280x720')&&compare.textContent.includes('1920x1080'));
   jobResult={ok:true,url:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='};
   const frameBefore=calls.length;[...compare.querySelectorAll('button')].filter(b=>b.textContent==='Generate thumbnails').forEach(b=>b.click());
   await until(()=>calls.slice(frameBefore).filter(c=>c.op==='file_thumbnails').length===2);
   check(kind+' frame requests are scoped to each selected associated file',calls.slice(frameBefore).filter(c=>c.op==='file_thumbnails').every(c=>c.app===options.appId&&c.args.id===item.id)&&calls.slice(frameBefore).some(c=>c.args.path===fileItem.matched_files[1].path));
   AppUIDialog.close(compare);
   let finished=false;const review=AppUIMediaWorkflow.reviewFileAction({...options,item:fileItem,onDone(){finished=true;}},fileItem.matched_files[0],'recycle_primary');
   const execute=[...review.querySelectorAll('button')].find(b=>b.textContent==='Confirm operation');
   check(kind+' media mutations require a concrete preview before confirmation',execute.disabled);
   [...review.querySelectorAll('button')].find(b=>b.textContent==='Preview exact changes').click();await until(()=>!execute.disabled);
   check(kind+' review shows recycle and sidefile staging paths',review.textContent.includes('Recycle Bin: F:/Movie/old.mkv')&&review.textContent.includes('H:/pikpak/Movie/old.srt'));
   jobResult={ok:true};execute.click();await until(()=>finished);
   check(kind+' execution is bound to the reviewed plan through Work Runner',calls.some(c=>c.app===options.appId&&c.op==='file_action_execute'&&c.args.plan_id==='PLAN'&&c.args.digest==='REVIEW'&&c.args.confirm));
   const promote=AppUIMediaWorkflow.reviewFileAction({...options,item:fileItem},fileItem.matched_files[1],'promote');
   const destination=promote.querySelector('[aria-label="Library destination folder"]');
   check(kind+' promotion starts with the remembered library destination',destination.value==='F:/Movie');
   [...promote.querySelectorAll('button')].find(b=>b.textContent==='Preview exact changes').click();
   const promoteConfirm=[...promote.querySelectorAll('button')].find(b=>b.textContent==='Confirm operation');await until(()=>!promoteConfirm.disabled);
   destination.value='F:/Other';destination.dispatchEvent(new Event('input'));
   check(kind+' editing a reviewed destination invalidates confirmation',promoteConfirm.disabled);
   AppUIDialog.close(promote);tools.remove();


  }
 }finally{AppUIDialog.close();AppUIApi.operation=nativeOp;AppUIApi.runJob=nativeRun;window.EventSource=nativeEvents;}
};
