/* Reusable private video-frame controls for app-owned file resolvers. */
window.VideoTools={mount(host,{app,args={}}){
 const stop=new AbortController();let dead=false,version=null,busy=false;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
 const invoke=async(owner,op,body)=>{const r=await AppUIApi.operation(owner,op,body,{signal:stop.signal,timeout:35000});if(!r?.ok)throw Error(r?.error||'Video request failed');return r;};
 const op=name=>app==='file/video'?name:'video_'+name;
 const panel=el('section'),summary=el('p','Reading video details…'),status=el('p'),actions=el('div'),results=el('div'),thumbnail=el('button','Create thumbnail'),screenshot=el('button','Capture screenshot'),time=el('input'),size=el('select');
 panel.className='video-tools';panel.style.cssText='max-width:760px;overflow-wrap:anywhere';actions.style.cssText='display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin:12px 0';status.setAttribute('role','status');time.type='text';time.value='00:00:10';time.placeholder='HH:MM:SS';time.setAttribute('aria-label','Screenshot time');time.style.width='105px';
 const timeLabel=el('label','Time ');timeLabel.append(time);const sizeLabel=el('label','Width ');size.setAttribute('aria-label','Frame width');for(const width of [320,640,1280,1920]){const o=el('option',width+' px');o.value=width;size.append(o);}size.value='1280';sizeLabel.append(size);
 for(const b of [thumbnail,screenshot])b.type='button';thumbnail.disabled=screenshot.disabled=true;actions.append(thumbnail,timeLabel,sizeLabel,screenshot);panel.append(summary,el('p','Original video stays unchanged. Images are saved privately on this host.'),actions,status,results);host.replaceChildren(panel);
 const clock=s=>{const n=Math.max(0,Number(s)||0);return Math.floor(n/3600)+':'+String(Math.floor(n/60)%60).padStart(2,'0')+':'+(n%60).toFixed(2).padStart(5,'0');};
 function seconds(){const parts=time.value.trim().split(':');if(!parts.length||parts.length>3||parts.some(v=>!/^\d+(?:\.\d+)?$/.test(v)))throw Error('Enter seconds or HH:MM:SS.');if(parts.length>1&&parts.slice(1).some(v=>Number(v)>=60))throw Error('Minutes and seconds must be below 60.');return parts.reduce((sum,v)=>sum*60+Number(v),0);}
 async function show(frame){
  const r=await invoke('file/video','frame',{frame_id:frame.frame_id});if(dead)return;
  const figure=el('figure'),img=el('img'),caption=el('figcaption'),download=el('a','Download JPEG');figure.dataset.frameId=frame.frame_id;img.src=r.data_url;img.alt='Video frame at '+clock(frame.seconds);img.style.cssText='max-width:100%;max-height:420px;object-fit:contain';download.href=r.data_url;download.download='frame-'+Number(frame.seconds).toFixed(2)+'.jpg';caption.append(document.createTextNode(clock(frame.seconds)+' · '+frame.width+' × '+frame.height+' '),download);figure.style.margin='12px 0';figure.append(img,caption);
  const old=results.querySelector('[data-frame-id="'+frame.frame_id+'"]');if(old)old.remove();results.prepend(figure);
 }
 async function generate(mode){
  if(busy||!version)return;busy=true;thumbnail.disabled=screenshot.disabled=true;status.textContent='Queued for video processing…';
  try{
   const body={...args,width:Number(size.value),expected_version:version,confirm:true};if(mode==='screenshot')body.seconds=seconds();
   const frame=await AppUIApi.runJob(app,op(mode),body,{timeout:120,signal:stop.signal,label:mode==='thumbnail'?'Create video thumbnail':'Capture video screenshot',onProgress:(_,j)=>{if(!dead)status.textContent=j.status==='pending'?'Queued for video processing…':'Extracting video frame…';}});
   if(!frame?.ok)throw Error(frame?.error||'Frame extraction failed');if(dead)return;await show(frame);status.textContent=frame.cached?'Loaded saved frame.':'Frame saved.';
  }catch(e){if(!dead)status.textContent=e.message;}finally{busy=false;if(!dead)thumbnail.disabled=screenshot.disabled=!version;}
 }
 thumbnail.onclick=()=>{void generate('thumbnail');};screenshot.onclick=()=>{void generate('screenshot');};
 (async()=>{try{const r=await invoke(app,op('probe'),args);if(dead)return;version=r.source_version;summary.textContent=r.name+' · '+r.width+' × '+r.height+(r.duration_seconds?' · about '+clock(r.duration_seconds):'');time.value=clock(Math.min(10,(r.duration_seconds||1)*.1));thumbnail.disabled=screenshot.disabled=false;for(const frame of (r.frames||[]).slice(0,3))await show(frame);}catch(e){if(!dead)summary.textContent=e.message;}})();
 return ()=>{dead=true;stop.abort();};
}};
