window.AppUIReady.then(()=>{
 AppUI.createApp({id:'file-video',title:'Video tools',content:{render(host){
  let dispose=null;const panel=document.createElement('div');panel.style.padding='24px';const heading=document.createElement('h1');heading.textContent='Video tools';const hint=document.createElement('p');hint.textContent='Choose a video in Files, or enter a local path or VFS URL.';
  const form=document.createElement('form'),path=document.createElement('input'),open=document.createElement('button'),frames=document.createElement('div');path.setAttribute('aria-label','Video path or VFS URL');path.placeholder='Local video path or VFS URL';path.required=true;path.style.cssText='width:min(600px,100%);box-sizing:border-box;margin:8px 8px 8px 0';open.textContent='Open video';open.type='submit';form.append(path,open);
  function select(value){value=String(value||'').trim();if(!value)return;path.value=value;dispose?.();dispose=VideoTools.mount(frames,{app:'file/video',args:value.startsWith('vfs://')?{url:value}:{path:value}});}
  form.onsubmit=e=>{e.preventDefault();select(path.value);};const unregister=AppUIHostHooks.register('file-video.files',{onFileSelect:selection=>select(selection.url)});panel.append(heading,hint,form,frames);host.append(panel);
  return()=>{dispose?.();unregister();};
 }},statusbar:{}});
});
