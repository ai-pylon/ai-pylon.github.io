/* Shared private timeline and frame controls; source videos remain read only. */
window.VideoTools={mount(host,{app,args={}}){
 const stop=new AbortController();let dead=false,version=null,busy=false,duration=null,lastTime=null,timeValid=false,previewEpoch=0,pendingPreview=null,previewTimer=null;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
 const invoke=async(owner,op,body)=>{const r=await AppUIApi.operation(owner,op,body,{signal:stop.signal,timeout:35000});if(!r?.ok)throw Error(r?.error||'Video request failed');return r;};
 const op=name=>app==='file/video'?name:'video_'+name;
 const clock=s=>{const n=Math.max(0,Number(s)||0);return Math.floor(n/3600)+':'+String(Math.floor(n/60)%60).padStart(2,'0')+':'+(n%60).toFixed(2).padStart(5,'0');};
 const panel=el('section'),summary=el('p','Reading video details…'),status=el('p'),timeline=el('div'),slider=el('input'),position=el('output'),previewBox=el('div'),previewImage=el('img'),previewCaption=el('p','Move the slider or choose Preview frame.'),actions=el('div'),results=el('div'),thumbnail=el('button','Create thumbnail'),screenshot=el('button','Capture screenshot'),preview=el('button','Preview frame'),time=el('input'),size=el('select');
 panel.className='video-tools';panel.style.cssText='max-width:760px;overflow-wrap:anywhere';actions.style.cssText='display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin:12px 0';status.setAttribute('role','status');
 slider.type='range';slider.min='0';slider.max='0';slider.step='0.01';slider.value='0';slider.disabled=true;slider.setAttribute('aria-label','Frame timeline');slider.style.cssText='display:block;width:100%;box-sizing:border-box;margin:12px 0';position.setAttribute('aria-live','polite');timeline.append(slider,position);
 time.type='text';time.value='00:00:00';time.placeholder='HH:MM:SS';time.setAttribute('aria-label','Frame time');time.style.width='110px';const timeLabel=el('label','Time ');timeLabel.append(time);
 const sizeLabel=el('label','Width ');size.setAttribute('aria-label','Frame width');for(const width of [320,640,1280,1920]){const o=el('option',width+' px');o.value=width;size.append(o);}size.value='1280';sizeLabel.append(size);
 previewBox.className='video-preview';previewImage.hidden=true;previewImage.style.cssText='display:block;max-width:100%;max-height:240px;object-fit:contain';previewBox.append(previewImage,previewCaption);results.className='video-results';
 for(const b of [thumbnail,screenshot,preview])b.type='button';actions.append(timeLabel,sizeLabel,preview,thumbnail,screenshot);panel.append(summary,el('p','Choose a time for the thumbnail or screenshot. Original video stays unchanged; images are saved privately.'),timeline,previewBox,actions,status,results);host.replaceChildren(panel);
 function updateButtons(){for(const b of [thumbnail,screenshot,preview])b.disabled=!version||busy||!timeValid;updateIntervalButtons();}
 function seconds(){
  const parts=time.value.trim().split(':');if(!parts.length||parts.length>3||parts.some(v=>!/^\d+(?:\.\d+)?$/.test(v)))throw Error('Enter seconds or HH:MM:SS.');
  if(parts.length>1&&parts.slice(1).some(v=>Number(v)>=60))throw Error('Minutes and seconds must be below 60.');
  const value=Math.round(parts.reduce((sum,v)=>sum*60+Number(v),0)*1e6)/1e6;if(!Number.isFinite(value)||value>604800)throw Error('Choose a time between zero and seven days.');
  if(lastTime!==null&&value>lastTime)throw Error('Choose a time before the video ends.');return value;
 }
 function noteTime(report=false){
  previewEpoch++;pendingPreview=null;clearTimeout(previewTimer);previewTimer=null;
  try{
   const value=seconds();timeValid=true;time.removeAttribute('aria-invalid');if(lastTime!==null)slider.value=String(value);slider.setAttribute('aria-valuetext',clock(value)+(duration!==null?' of '+clock(duration):''));position.textContent='Selected '+clock(value)+(duration!==null?' / '+clock(duration):' · duration unavailable');
   previewImage.style.opacity='.45';previewCaption.textContent='Selected '+clock(value)+'. Release the slider or choose Preview frame.';if(report)status.textContent='';
  }catch(e){timeValid=false;time.setAttribute('aria-invalid','true');if(report)status.textContent=e.message;}
  updateButtons();return timeValid;
 }
 function requestPreview(immediate=false){
  if(dead||!version||!timeValid)return;pendingPreview={seconds:seconds(),epoch:previewEpoch};clearTimeout(previewTimer);
  previewTimer=setTimeout(()=>{previewTimer=null;drainPreview();},immediate?0:350);
 }
 function drainPreview(){if(dead||busy||!pendingPreview||previewTimer!==null)return;const ticket=pendingPreview;pendingPreview=null;if(ticket.epoch===previewEpoch)void generate('thumbnail',ticket);}
 slider.oninput=()=>{time.value=clock(Number(slider.value));noteTime();};slider.onchange=()=>requestPreview();
 time.oninput=()=>noteTime();time.onchange=()=>{if(noteTime(true))requestPreview();};preview.onclick=()=>requestPreview(true);
 async function show(frame,target=results,prepend=true){
  const r=await invoke('file/video','frame',{frame_id:frame.frame_id});if(dead)return;
  const figure=el('figure'),img=el('img'),caption=el('figcaption'),download=el('a','Download JPEG');figure.dataset.frameId=frame.frame_id;img.src=r.data_url;img.alt='Video frame at '+clock(frame.seconds);img.style.cssText='max-width:100%;max-height:420px;object-fit:contain';download.href=r.data_url;download.download='frame-'+Number(frame.seconds).toFixed(2)+'.jpg';caption.append(document.createTextNode(clock(frame.seconds)+' · '+frame.width+' × '+frame.height+' '),download);figure.style.margin='12px 0';figure.append(img,caption);
  target.querySelector('[data-frame-id="'+frame.frame_id+'"]')?.remove();if(prepend)target.prepend(figure);else target.append(figure);
 }
 async function generate(mode,ticket=null){
  if(busy||!version||dead)return;
  if(!ticket){if(!noteTime(true))return;clearTimeout(previewTimer);previewTimer=null;pendingPreview=null;}
  const chosen=ticket?ticket.seconds:seconds();busy=true;updateButtons();status.textContent=ticket?'Preparing preview…':'Queued for video processing…';
  try{
   const body={...args,seconds:chosen,width:ticket?320:Number(size.value),expected_version:version,confirm:true};
   const frame=await AppUIApi.runJob(app,op(mode),body,{timeout:120,signal:stop.signal,label:ticket?'Preview video frame':mode==='thumbnail'?'Create video thumbnail':'Capture video screenshot',onProgress:(_,j)=>{if(!dead&&(!ticket||ticket.epoch===previewEpoch))status.textContent=ticket?'Preparing preview…':j.status==='pending'?'Queued for video processing…':'Extracting video frame…';}});
   if(!frame?.ok)throw Error(frame?.error||'Frame extraction failed');if(dead)return;
   if(ticket){
    if(ticket.epoch!==previewEpoch)return;const r=await invoke('file/video','frame',{frame_id:frame.frame_id});if(dead||ticket.epoch!==previewEpoch)return;
    previewImage.src=r.data_url;previewImage.alt='Preview at '+clock(frame.seconds);previewImage.hidden=false;previewImage.style.opacity='1';previewBox.dataset.seconds=String(chosen);previewCaption.textContent='Preview at '+clock(frame.seconds);status.textContent='Preview ready.';
   }else{await show(frame);if(!dead)status.textContent=frame.cached?'Loaded saved frame.':'Frame saved.';}
  }catch(e){if(!dead&&(!ticket||ticket.epoch===previewEpoch))status.textContent=e.message;}finally{busy=false;if(!dead){updateButtons();drainPreview();}}
 }
 const batchTools=el('details'),batchSummary=el('summary','Interval screenshots'),batchForm=el('div'),interval=el('input'),batchStart=el('input'),batchEnd=el('input'),review=el('button','Review interval'),createBatch=el('button','Create interval screenshots'),stopBatch=el('button','Stop after current frame'),savedBatch=el('button','Show saved screenshots'),batchInfo=el('p','Start is included; screenshots stop before the end. Up to 100 per batch.'),batchTimes=el('details'),batchTimesText=el('p'),batchGallery=el('section');
 let batchPlan=null,batchArgs=null,batchRevision=0,batchRun=null,stopRequested=false,batchViewEpoch=0;
 batchTools.className='video-intervals';batchForm.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin:12px 0';batchGallery.hidden=true;batchGallery.className='video-interval-results';
 interval.type='number';interval.min='0.01';interval.step='0.01';interval.value='10';interval.style.width='100px';interval.setAttribute('aria-label','Interval in minutes');batchStart.value='0:00:00';batchStart.style.width='110px';batchStart.setAttribute('aria-label','Interval start time');batchEnd.placeholder='End of video';batchEnd.style.width='110px';batchEnd.setAttribute('aria-label','Interval end time');
 for(const [label,input] of [['Every (minutes) ',interval],['Start ',batchStart],['End ',batchEnd]]){const l=el('label',label);l.append(input);batchForm.append(l);}
 const presets=[];for(const minutes of [10,20]){const b=el('button',minutes+' min');b.type='button';b.onclick=()=>{interval.value=String(minutes);invalidateBatch();};presets.push(b);batchForm.append(b);}
 const useSelected=el('button','Start at selected time');useSelected.type='button';useSelected.onclick=()=>{batchStart.value=clock(seconds());invalidateBatch();};batchForm.append(useSelected);
 for(const b of [review,createBatch,stopBatch,savedBatch])b.type='button';stopBatch.hidden=savedBatch.hidden=true;batchForm.append(review,createBatch,stopBatch,savedBatch);batchTimes.append(el('summary','Capture times'),batchTimesText);batchTimes.style.cssText='max-height:180px;overflow:auto';batchTimes.hidden=true;batchTools.append(batchSummary,batchForm,batchInfo,batchTimes);panel.insertBefore(batchTools,status);results.append(batchGallery);
 function updateIntervalButtons(){
  review.disabled=!version||busy;createBatch.disabled=!version||busy||!batchPlan;useSelected.disabled=!version||busy||!timeValid;stopBatch.hidden=!batchRun;stopBatch.disabled=!batchRun||stopRequested;savedBatch.hidden=!batchPlan?.previous_run;savedBatch.disabled=busy;
  for(const n of [interval,batchStart,batchEnd,...presets,size])n.disabled=!!batchRun;
 }
 function invalidateBatch(){batchRevision++;batchPlan=null;batchArgs=null;batchTimes.hidden=true;batchInfo.textContent='Settings changed. Review the interval before creating screenshots.';updateIntervalButtons();}
 for(const n of [interval,batchStart,batchEnd])n.oninput=invalidateBatch;size.addEventListener('change',invalidateBatch);
 function batchTime(value){
  const parts=value.trim().split(':');if(!parts.length||parts.length>3||parts.some(v=>!/^\d+(?:\.\d+)?$/.test(v))||parts.slice(1).some(v=>Number(v)>=60))throw Error('Enter a batch time in seconds or HH:MM:SS.');
  const n=Math.round(parts.reduce((sum,v)=>sum*60+Number(v),0)*1e6)/1e6;if(!Number.isFinite(n)||n>604800)throw Error('Batch times must be between zero and seven days.');return n;
 }
 function batchParameters(){
  const minutes=Number(interval.value);if(!Number.isFinite(minutes)||minutes<=0)throw Error('Choose a positive interval in minutes.');
  const p={...args,interval_seconds:Math.round(minutes*60*1e6)/1e6,start_seconds:batchTime(batchStart.value),width:Number(size.value),expected_version:version};if(batchEnd.value.trim())p.end_seconds=batchTime(batchEnd.value);return p;
 }
 function pausePreviews(){pendingPreview=null;clearTimeout(previewTimer);previewTimer=null;}
 review.onclick=async()=>{
  if(busy||!version)return;pausePreviews();busy=true;updateButtons();status.textContent='Planning interval screenshots…';const revision=batchRevision;
  try{
   const params=batchParameters(),r=await invoke(app,op('interval_plan'),params);if(dead)return;
   if(revision!==batchRevision){status.textContent='Settings changed. Review the interval again.';return;}
   batchPlan=r;batchArgs=params;batchInfo.textContent=r.total+' screenshots, every '+(r.interval_seconds/60)+' minutes, from '+clock(r.start_seconds)+' to before '+clock(r.end_seconds)+'. Saved frames will be reused.';batchTimesText.textContent=r.times.map(clock).join(' · ');batchTimes.hidden=false;status.textContent='Review the capture times, then create screenshots.';
  }catch(e){if(!dead)status.textContent=e.message;}finally{busy=false;if(!dead){updateButtons();drainPreview();}}
 };
 async function renderBatch(r){
  const epoch=++batchViewEpoch;batchGallery.hidden=false;batchGallery.replaceChildren(el('h3','Interval screenshots'),el('p',r.completed+' of '+r.total+' saved · '+r.status.replaceAll('_',' ')));const items=el('div'),more=el('button','Show more screenshots');more.type='button';batchGallery.append(items,more);let shown=0;
  const next=async()=>{more.disabled=true;try{const end=Math.min(shown+12,r.frames.length);for(;shown<end;shown++){if(dead||epoch!==batchViewEpoch)return;await show(r.frames[shown],items,false);}more.hidden=shown>=r.frames.length;}finally{if(!dead&&epoch===batchViewEpoch)more.disabled=false;}};
  more.onclick=()=>{void next().catch(e=>{if(!dead)status.textContent=e.message;});};await next();
 }
 createBatch.onclick=async()=>{
  if(busy||!batchPlan||!version)return;pausePreviews();const plan=batchPlan,body={...batchArgs,plan_id:plan.batch_id,run_id:crypto.randomUUID().replaceAll('-',''),confirm:true};batchRun=body.run_id;stopRequested=false;busy=true;updateButtons();status.textContent='Queued: '+plan.total+' interval screenshots…';
  try{
   const r=await AppUIApi.runJob(app,op('interval_capture'),body,{timeout:1020,idempotencyKey:'video-interval-'+body.run_id,signal:stop.signal,label:'Create '+plan.total+' interval screenshots',onProgress:(p)=>{if(!dead&&!stopRequested)status.textContent=p?.detail||'Creating '+plan.total+' interval screenshots…';}});if(dead)return;
   batchRun=null;if(Array.isArray(r.frames)){await renderBatch(r);if(batchPlan===plan)batchPlan.previous_run={run_id:r.run_id,status:r.status,completed:r.completed,total:r.total};}
   if(!r.ok)throw Error((r.completed!=null?r.completed+' of '+r.total+' saved. ':'')+(r.error||'Interval screenshots failed'));
   status.textContent=r.status==='cancelled_at_boundary'?'Stopped: '+r.completed+' of '+r.total+' screenshots saved.':'Saved '+r.completed+' interval screenshots.';
  }catch(e){if(!dead)status.textContent=e.message;}finally{batchRun=null;busy=false;if(!dead){updateButtons();drainPreview();}}
 };
 stopBatch.onclick=async()=>{
  const run=batchRun;if(!run)return;stopRequested=true;updateIntervalButtons();status.textContent='Stopping after the current screenshot…';
  try{await invoke('file/video','interval_cancel',{run_id:run,confirm:true});}catch(e){if(!dead&&batchRun===run){stopRequested=false;status.textContent=e.message;updateIntervalButtons();}}
 };
 savedBatch.onclick=async()=>{
  if(busy||!batchPlan?.previous_run)return;busy=true;updateButtons();try{const r=await invoke('file/video','interval_result',{run_id:batchPlan.previous_run.run_id});if(!dead){await renderBatch(r);status.textContent=r.completed+' of '+r.total+' saved screenshots loaded.';}}catch(e){if(!dead)status.textContent=e.message;}finally{busy=false;if(!dead){updateButtons();drainPreview();}}
 };

 thumbnail.onclick=()=>{void generate('thumbnail');};screenshot.onclick=()=>{void generate('screenshot');};updateButtons();
 (async()=>{try{
  const r=await invoke(app,op('probe'),args);if(dead)return;version=r.source_version;duration=Number.isFinite(r.duration_seconds)&&r.duration_seconds>0?r.duration_seconds:null;
  if(duration!==null){const frameLength=Number.isFinite(r.fps)&&r.fps>0?1/r.fps:.05;lastTime=Math.max(0,Math.floor(Math.min(604800,duration-frameLength)*100)/100);slider.max=String(lastTime);slider.disabled=lastTime===0;}
  summary.textContent=r.name+' · '+r.width+' × '+r.height+(duration!==null?' · about '+clock(duration):'');time.value=clock(Math.min(lastTime??0,10,(duration||0)*.1));noteTime();for(const frame of (r.frames||[]).slice(0,3)){if(dead)return;await show(frame);}
 }catch(e){if(!dead)summary.textContent=e.message;}})();
 return ()=>{dead=true;pendingPreview=null;clearTimeout(previewTimer);stop.abort();};
}};
