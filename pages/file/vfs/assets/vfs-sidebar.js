/* Read-only file selection over the public VFS operations and shared AppUI tree. */
window.VFSSidebar={mount(host,{config={}}={}){
 let dead=false,tree=null,roots=[],epoch=0;const stop=new AbortController(),pages=new Map(),pending=new Map();
 const owner=location.pathname.match(/\/apps\/([^/]+\/[^/]+)/)?.[1]||'page',key='vfs-picker:'+owner+':'+(config.id||config.selectionScope||'files');
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);return n;};
 const panel=el('div'),title=el('h3',config.title||'Files'),form=el('form'),address=el('input'),go=el('button','Go'),refresh=el('button','Refresh'),status=el('p'),box=el('div');panel.className='vfs-picker';panel.style.cssText='height:100%;min-height:0;display:flex;flex-direction:column;padding:10px;box-sizing:border-box;overflow:hidden';form.style.cssText='display:flex;gap:4px;flex-wrap:wrap';address.placeholder='VFS folder URL';address.setAttribute('aria-label','VFS folder URL');address.style.cssText='flex:1;min-width:100px;width:100%;box-sizing:border-box';go.type='submit';refresh.type='button';status.setAttribute('role','status');status.style.cssText='font-size:12px;overflow-wrap:anywhere';box.style.cssText='flex:1;min-height:0;overflow:auto';box.className='vfs-picker-tree';form.append(address,go,refresh);panel.append(title,form,status,box);host.replaceChildren(panel);
 const extensions=new Set((Array.isArray(config.accept)?config.accept:[]).map(x=>String(x).toLowerCase().replace(/^\*?\.?/,'.')));
 function valid(url){if(typeof url!=='string'||!url.startsWith('vfs://')||url.length>4096)throw Error('Enter a VFS folder URL.');if(/^vfs:\/\/[a-z]+:\/\/[^/]*:[^/]*@/i.test(url))throw Error('Use a saved credential reference rather than a password in the URL.');return url;}
 async function api(op,args={}){const r=await AppUIApi.operation('file/vfs',op,args,{timeout:30000,signal:stop.signal});if(dead)return null;if(!r?.ok)throw Error(r?.error||r?._error||'VFS request failed');return r;}
 function say(text){if(!dead)status.textContent=text;}
 function node(entry,parent){
  const name=entry.name||entry.title;if(!name||name==='.'||name==='..')return null;
  const kind=entry.kind==='dir'?'dir':'file';if(kind==='file'&&extensions.size&&![...extensions].some(ext=>String(entry.name||'').toLowerCase().endsWith(ext)))return null;
  let url=entry.url;if(!url){if(/[\\/]/.test(name))return null;url=parent.replace(/\/+$/,'')+'/'+name;}
  return {name:entry.title||name,path:url,hasChildren:kind==='dir',data:{kind,url,entry}};
 }
 function children(url){const p=pages.get(url);if(!p)return[];return [...p.nodes,...(p.next!==null?[{name:'Load more…',path:url+'#more:'+p.next,hasChildren:false,data:{more:true,url,offset:p.next}}]:[])];}
 async function list(url,offset=0){
  const token=url+'\n'+offset;if(pending.has(token))return pending.get(token);const generation=epoch;
  const work=(async()=>{try{
   const r=await api('list',{url,limit:100,offset,fresh:true});if(!r||generation!==epoch)return[];
   const entries=r.entries||[],old=offset?(pages.get(url)?.nodes||[]):[],out=entries.map(e=>node(e,url)).filter(Boolean),unique=new Map([...old,...out].map(n=>[n.path,n]));
   let next=Number.isInteger(r.next_offset)?r.next_offset:(r.truncated||r.has_more)?offset+entries.length:null;
   if(next!==null&&(!entries.length||next<=offset))throw Error('The folder listing did not advance. Refresh the folder.');
   pages.set(url,{nodes:[...unique.values()],next});say(next!==null?'More entries are available. Choose Load more.':unique.size?'':'No matching files in this folder.');return children(url);
  }catch(e){if(!dead&&generation===epoch)say(e.message);return[{name:e.message,path:url+'#error',hasChildren:false,data:{info:true}}];}})();pending.set(token,work);try{return await work;}finally{if(pending.get(token)===work)pending.delete(token);}
 }
 function emit(n){
  const selection={kind:n.data.kind,id:n.path,url:n.path,name:n.name,entry:n.data.entry};AppUISelectionBus.scope(config.selectionScope||'files').set(selection);
  const fn=selection.kind==='file'?config.onFileSelect:config.onFolderSelect;if(typeof fn==='function'){try{Promise.resolve(fn(selection)).catch(e=>say(e.message));}catch(e){say(e.message);}}
 }
 async function browse(url,restoring=false){
  try{url=valid(url.trim());address.value=url;epoch++;pages.clear();pending.clear();const n={name:url,path:url,hasChildren:true,data:{kind:'dir',url}};roots=[n,...roots.filter(r=>r.data?.group)];tree.setRoots(roots);tree.expandTo(url,{includeSelf:true});if(!restoring){tree.persistSelection(n);tree.setActive(url);emit(n);}try{AppUIStorage.set(key,url);}catch(_){}say('');}catch(e){say(e.message);}
 }
 async function load(){
  const generation=++epoch;pages.clear();pending.clear();say('Loading file locations…');
  try{const r=await api('locations');if(!r||generation!==epoch)return;roots=r.groups.map(g=>({name:g.name,path:'vfs-group:'+g.id,hasChildren:true,children:g.entries.map(e=>node(e,'')).filter(Boolean),data:{group:true}}));
   const configured=(Array.isArray(config.roots)?config.roots:[]).map(e=>typeof e==='string'?{name:e,url:e,kind:'dir'}:{name:e.label||e.name||e.url,url:e.url,kind:'dir'}).map(e=>node(e,'')).filter(Boolean);roots.unshift(...configured);tree.setRoots(roots);say((r.warnings||[]).join(' · '));let initial=config.initialUrl;try{initial=initial||AppUIStorage.get(key,'');}catch(_){}if(initial)await browse(initial,true);
  }catch(e){say(e.message);}
 }
 function more(n){const target=n.data.url;return list(target,n.data.offset).then(items=>{if(!dead){tree.setChildren(target,items);tree.expandTo(target,{includeSelf:true});}return items;});}
 tree=AppUITree.create({container:box,id:'vfs-sidebar:'+(config.id||config.selectionScope||'files'),route:config.route===false?false:config.route||{},contextMenuItems:config.contextMenuItems,onLoadMore:more,searchable:true,searchPlaceholder:'Filter loaded files',storageKey:key+':tree',onExpand(n,done){if(dead)return done([]);if(n.data?.group)return done(n.children||[]);if(pages.has(n.path))return done(children(n.path));list(n.path).then(done);},onSelect(n){
  if(dead||n.data?.group||n.data?.info)return;
  if(n.data?.more)return more(n);
  if(n.data?.kind==='dir'){address.value=n.path;try{AppUIStorage.set(key,n.path);}catch(_){}tree.expandTo(n.path,{includeSelf:true});emit(n);}else if(n.data?.kind==='file')emit(n);
 }});
 form.onsubmit=e=>{e.preventDefault();void browse(address.value);};refresh.onclick=()=>{if(address.value.trim())void browse(address.value);else void load();};void load();
 return()=>{dead=true;epoch++;stop.abort();tree?.destroy();pending.clear();pages.clear();};
}};
AppUIPanelApp.registerSidebarType({id:'file/vfs',title:'Files',sidebarType:'vfs-files',mountSidebar:VFSSidebar.mount});
