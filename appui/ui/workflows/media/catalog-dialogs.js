/* Configurable catalog workflow dialogs: pipeline, recipe, choices and existing-folder import. */
(function(){
'use strict';
const feature=AppUIMediaWorkflow;
function check(r){if(!r?.ok)throw Error(r?.error||r?._error||'Operation failed');return r;}
function field(el,label,input){const n=el('label',label);n.append(input);return n;}
function checkbox(el,label,value){const input=el('input');input.type='checkbox';input.checked=value;return {input,row:field(el,label,input)};}
feature.watchJob=function(options,jobId){
 const {el,btn,appUrl,tell}=feature.controls(options),body=el('div',null,'mw-panel'),status=el('p','Waiting for job...'),result=el('pre');let closed=false,poller;
 const link=el('a','Open Work Runner');link.href=appUrl('platform/work_runner',{job_id:jobId});link.target='_blank';link.rel='noopener';body.append(status,result,link,btn('Stop',async()=>{check(await AppUIApi.operation('platform/work_runner','cancel',{job_id:jobId,confirm:true}));status.textContent='Stop requested';}));
 AppUIDialog.show({title:options.label||'Media workflow',body,width:'800px',buttons:[{text:'Close'}],onClose(){closed=true;poller?.stop();}});
 poller=AppUIPollRefresh.create(async request=>{try{const r=check(await AppUIApi.operation('platform/work_runner','get',{job_id:jobId},{timeout:15000,signal:request.signal}));if(closed)return;const j=r.job||{};status.textContent=(j.status||'unknown')+' - '+(j.progress?.detail||j.error||'');if(j.op_result)result.textContent=JSON.stringify(j.op_result,null,2);if(['done','error','cancelled'].includes(j.status)){poller.stop();void options.onDone?.();}}catch(e){if(!closed)tell(e.message,'err');}},2000,{refreshOnVisible:true});poller.start();poller.refresh();return {destroy(){closed=true;poller.stop();}};
};
feature.openAutoPipeline=function(options){
 const {el,btn,tell}=feature.controls(options),body=el('div',null,'mw-panel');body.append(el('p','Enrich metadata, find matching torrents, then queue PikPak transfers in the background.'));
 body.append(btn('Current pipeline status',async()=>{const r=await options.api('auto_pipeline_status',{});if(r.job)feature.watchJob(options,r.job.id);else tell('No pipeline has run yet');}));
 const scope=el('select',null,'mw-select');for(const [value,label] of [['no_file','Items without local files'],['wanted','Wanted items'],['all','All catalog items'],...(options.extraScopes||[])]){const o=el('option',label);o.value=value;scope.append(o);}
 const enrich=checkbox(el,'Enrich using the saved recipe',true),skip=checkbox(el,'Skip providers already saved by this recipe',true),torrents=checkbox(el,'Find torrents',true),fresh=checkbox(el,'Refresh cached torrents',false),download=checkbox(el,'Queue matching torrents in PikPak',true),ask=checkbox(el,'Review multiple matches before downloading',true),dry=checkbox(el,'Dry run: inspect cached metadata only; make no changes',false),exclude=checkbox(el,'Exclude Chinese-subtitled releases',!!options.excludeZh);
 const query=el('input',null,'mw-input');query.type='text';query.value=options.defaultFilter??'h265';query.placeholder='h265 1080p -sample';query.setAttribute('aria-label','Torrent filter');
 const sources=(options.torrentSources||[]).map(source=>({id:source.id,...checkbox(el,source.label,source.checked!==false)}));
 const dest=el('input',null,'mw-input');dest.type='text';dest.value=String.raw`H:\pikpak`;dest.setAttribute('aria-label','Download destination');
 const limit=el('input',null,'mw-input');limit.type='number';limit.min='0';limit.value='0';
 const strategy=el('select',null,'mw-select');for(const [value,text] of [['seeders','Most seeders'],['largest','Largest release'],['smallest','Smallest release']]){const o=el('option',text);o.value=value;strategy.append(o);}strategy.value=options.defaultStrategy||'seeders';
 const maxSize=el('input',null,'mw-input');maxSize.type='number';maxSize.min='0';maxSize.step='0.5';maxSize.value=String(options.defaultMaxSizeGb??0);maxSize.setAttribute('aria-label','Maximum release size in GB');
 const prefer=el('input',null,'mw-input');prefer.type='text';prefer.value=options.defaultPrefer||'';prefer.placeholder='[yts]';prefer.setAttribute('aria-label','Prefer releases matching');
 const upgradeScope=options.extraScopes?.some(([v])=>v==='replace'),recheck=checkbox(el,'Upgrade scope: also re-check files that found no better release in the last 30 days',false),autoSwap=checkbox(el,'Upgrade scope: swap each finished download in automatically (checked first: resolution and running time; the old file goes to the Recycle Bin)',true);
 const minQuality=el('select',null,'mw-select');for(const [value,text] of [['0','Any resolution'],['720','720p or better'],['1080','1080p or better'],['2160','4K']]){const o=el('option',text);o.value=value;minQuality.append(o);}minQuality.value=String(options.defaultMinQuality||0);
 const fallback=el('textarea',null,'mw-input');fallback.placeholder='Optional existing folders, one path per line';
 body.append(field(el,'Scope',scope),enrich.row,skip.row,torrents.row,...sources.map(s=>s.row),fresh.row,download.row,ask.row,field(el,'Torrent filter',query),exclude.row,field(el,'Prefer',strategy),field(el,'Try releases matching this first (e.g. [yts]; empty = no preference)',prefer),field(el,'Maximum release size in GB (0 = no limit)',maxSize),field(el,'Minimum resolution',minQuality),...(upgradeScope?[el('p','Upgrade scope: a library file is replaced when it is larger than the maximum size or below the minimum resolution. The new release must be smaller than a too-big file and better than a low-resolution one.','mw-note'),recheck.row,autoSwap.row]:[]),field(el,'Destination',dest),field(el,'Maximum items (0 = all)',limit),field(el,'Existing-folder fallback',fallback),dry.row);
 let sending=false,overlay;
 overlay=AppUIDialog.show({title:(options.label||'Media')+' Auto Pipeline',body,width:'680px',buttons:[{text:'Start pipeline',primary:true,action(){if(sending)return false;sending=true;const payload={scope:scope.value,do_enrich:enrich.input.checked,skip_enriched_by_recipe:skip.input.checked,do_torrents:torrents.input.checked,torrent_sources:sources.filter(s=>s.input.checked).map(s=>s.id),refresh_torrents:fresh.input.checked,do_download:download.input.checked,ask_on_multiple:ask.input.checked,filter_query:query.value.trim(),exclude_zh:exclude.input.checked,pick_strategy:strategy.value,max_size_gb:Math.max(0,Number(maxSize.value)||0),min_quality:Number(minQuality.value)||0,prefer:prefer.value.trim(),recheck:recheck.input.checked,auto_swap:autoSwap.input.checked,base_dir:dest.value.trim()||String.raw`H:\pikpak`,fallback_folders:fallback.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),limit:Math.max(0,Number(limit.value)||0),dry_run:dry.input.checked,confirm:true};
  options.api('auto_pipeline_start',payload).then(r=>{AppUIDialog.close(overlay);tell('Pipeline queued','ok');if(options.onStarted)options.onStarted(r.job_id,payload);else feature.watchJob(options,r.job_id);}).catch(e=>tell(e.message,'err')).finally(()=>{sending=false;});return false;}},{text:'Cancel'}]});return overlay;
};
feature.openFolderImport=function(options){
 const {el,tell}=feature.controls(options),body=el('div',null,'mw-panel'),path=el('input',null,'mw-input'),label=el('input',null,'mw-input'),status=el('p','Files are indexed and matched to this catalog. Original files stay in place.');path.type=label.type='text';path.setAttribute('aria-label','Existing media folder');path.placeholder=String.raw`H:\pikpak`;label.placeholder='Optional label';body.append(field(el,'Existing folder',path),field(el,'Label',label),status);let busy=false,closed=false,overlay;
 overlay=AppUIDialog.show({title:'Load existing folder',body,width:'620px',onClose(){closed=true;},buttons:[{text:'Add and scan',primary:true,action(){if(busy)return false;if(!path.value.trim()){status.textContent='Enter a folder path';return false;}busy=true;status.textContent='Adding folder...';
  options.api('roots_add',{path:path.value.trim(),label:label.value.trim(),confirm:true}).then(r=>{if(!closed)status.textContent='Scanning in Work Runner...';return AppUIApi.runJob(options.appId,'scan',{root_id:r.root.id,confirm:true},{timeout:3600});}).then(check).then(r=>{tell('Folder scanned: '+(r.mapped_to_catalog||0)+' matched, '+(r.added||0)+' added','ok');if(!closed)AppUIDialog.close(overlay);return options.onDone?.();}).catch(e=>{if(!closed)status.textContent=e.message;tell(e.message,'err');}).finally(()=>{busy=false;});return false;}},{text:'Cancel'}]});return overlay;
};
// Provider waves and fallback values are resolved by the common backend recipe engine.
feature.autoEnrich=async function(options){
 const {tell}=feature.controls(options);
 const result=check(await AppUIApi.runJob(options.appId,'enrich_selective',{id:options.item.id,category:options.category,confirm:true},{timeout:1800}));
 const sources=(options.extraTorrentSources||[]).filter(p=>!(result.fetched_providers||[]).includes(p));
 if(sources.length)check(await options.api('torrents_fetch',{id:options.item.id,sources,confirm:true}));
 const errors=Object.entries(result.errors||{}).map(([k,v])=>k+': '+v).join('; ');
 tell('Auto-Enriched '+(options.item.code||options.item.slug||options.item.title)+': '+((result.applied_fields||[]).join(', ')||'up to date')+(errors?' ('+errors+')':''),errors?'':'ok');
 await options.onDone?.();return result;
};
feature.openUpgradeSwaps=function(options){
 const {el,btn,tell}=feature.controls(options),body=el('div',null,'mw-panel'),status=el('p','Loading upgrade swaps...'),list=el('div',null,'mw-panel');let closed=false;
 const labels={waiting:'Waiting for download',review:'Held for review',swapped:'Swapped',failed:'Download failed',cancelled:'Cancelled'};
 const gb=b=>((Number(b)||0)/1024**3).toFixed(2)+' GB';
 const refresh=async()=>{
  try{
   const r=await options.api('upgrade_swaps_list');if(closed)return;const swaps=r.swaps||[];const n=s=>swaps.filter(x=>x.state===s).length;
   status.textContent=`${n('waiting')} waiting, ${n('review')} held for review, ${n('swapped')} swapped, ${n('failed')} failed`;list.replaceChildren();
   for(const s of swaps){
    const card=el('section',null,'mw-panel');card.append(el('strong',`${s.code?s.code+' ':''}${s.title||s.item_id} · ${labels[s.state]||s.state}`));
    card.append(el('div',`Old: ${s.old_path} (${gb(s.old_size)}${s.old_quality?', '+s.old_quality+'p':''})`,'mw-mono'),el('div',`Release: ${s.torrent||'?'}${s.expected_size?' ('+gb(s.expected_size)+')':''}`,'mw-mono'));
    if(s.new_path)card.append(el('div','New: '+s.new_path,'mw-mono'));if(s.detail)card.append(el('div',s.detail));
    const bar=el('div',null,'mw-row');
    if(s.state==='review')bar.append(btn('Swap anyway',async()=>{try{const x=await options.api('upgrade_swap_start',{force_ids:[s.item_id],confirm:true});if(!x.ok)throw new Error(x.error);tell('Swap started in Work Runner','ok');}catch(e){tell(e.message,'err');}}));
    if(s.state==='review'||s.state==='waiting')bar.append(btn('Dismiss',async()=>{try{await options.api('upgrade_swap_dismiss',{id:s.item_id,confirm:true});await refresh();}catch(e){tell(e.message,'err');}}));
    if(options.openItem)bar.append(btn('Open',()=>options.openItem(s.item_id)));
    card.append(bar);list.append(card);
   }
  }catch(e){status.textContent=e.message;}
 };
 body.append(el('p','Replacements queued by the Auto Pipeline upgrade scope. A watcher job swaps each one in when its download finishes and the new file passes the check; anything unexpected is held here.','mw-note'),status,
  btn('Start watcher now',async()=>{try{const x=await options.api('upgrade_swap_start',{confirm:true});if(!x.ok)throw new Error(x.error);tell('Swap watcher running in Work Runner','ok');}catch(e){tell(e.message,'err');}}),btn('Refresh',()=>void refresh()),list);
 const overlay=AppUIDialog.show({title:(options.label||'Media')+' upgrade swaps',body,width:'860px',buttons:[{text:'Close'}],onClose(){closed=true;}});void refresh();return overlay;
};
feature.openPendingChoices=function(options){
 const {el,btn,tell}=feature.controls(options),body=el('div',null,'mw-panel'),status=el('p','Loading choices...'),list=el('div',null,'mw-panel');let closed=false;body.append(status,list);
 const refresh=async()=>{try{const r=await options.api('pending_choices_list');if(closed)return;status.textContent=r.count+' item(s) need a torrent choice';list.replaceChildren();for(const item of r.items||[]){const card=el('section',null,'mw-panel');card.append(el('strong',item.title||item.code));for(const c of item.candidates||[])card.append(btn((c.title||c.name||c.quality||c.infohash||'Torrent')+' - '+(c.size||c.size_text||''),async()=>{await options.api('pending_choice_resolve',{item_id:item.item_id,action:'download',magnet:c.magnet,base_dir:item.base_dir,confirm:true});await refresh();void options.onDone?.();}));card.append(btn('Skip',async()=>{await options.api('pending_choice_resolve',{item_id:item.item_id,action:'skip',confirm:true});await refresh();}));list.append(card);}}catch(e){if(!closed)status.textContent=e.message;tell(e.message,'err');}};
 const overlay=AppUIDialog.show({title:'Choose matching torrents',body,width:'800px',buttons:[{text:'Close'}],onClose(){closed=true;}});void refresh();return overlay;
};
})();
