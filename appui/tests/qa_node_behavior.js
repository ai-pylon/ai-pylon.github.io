/* Browser contracts over the shared behavior and real VFS/VIS/VRS adapters. */
window.runNodeBehaviorChecks=async function(check,until,next){
 const saved=location.href,hosts=[],cleanups=[];
 const host=id=>{const el=document.createElement('div');el.id=id;document.body.append(el);hosts.push(el);return el;};
 const load=src=>new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=reject;document.head.append(s);});
 const reset=()=>{history.replaceState(history.state,'',saved);AppUIContextMenu.close();};
 try{
  const frame=document.createElement('iframe');frame.src='/appui/tests/qa_node_portable.html';document.body.append(frame);hosts.push(frame);
  await until(()=>frame.contentWindow?.__nodePortableResults);for(const result of frame.contentWindow.__nodePortableResults)check(result.name,result.pass);frame.remove();
  // A cold route traverses pager rows using the owning adapter's pagination.
  const box=host('qa-node-pages'),id=AppUINodePolicy.namespace('qa-node-pages'),r=AppUIRouter.create(id);
  cleanups.push(()=>r.destroy());r.set('node','vfs://local/root/later.txt',{replace:true,silent:true});let pages=0;
  const tree=AppUITree.create({container:box,id:'qa-node-pages',onExpand:(n,done)=>done([{path:'page:1',name:'More',hasChildren:false,data:{morePager:true}}]),onLoadMore:async()=>{pages++;return [{path:'vfs://local/root/later.txt',name:'Later',hasChildren:false}];}});
  cleanups.push(()=>tree.destroy());tree.setRoots([{path:'vfs://local/root',name:'Root',hasChildren:true}]);
  await until(()=>box.querySelector('[data-path="vfs://local/root/later.txt"].active'));
  check('cold tree routes fetch the later page through the adapter',pages===1);tree.destroy();r.destroy();reset();

  await AppUIAssets.load('layerBrowser');
  const layersHost=host('qa-layers'),layersFetch=window.fetch,originalBus=window.AppUIEventBus;
  const roots=Object.fromEntries(['vfs','vis','vrs'].map(layer=>[layer,[{uri:layer+'://fixture/root',name:layer+' root',layer,kind:layer==='vrs'?'collection':'dir',has_children:true,group:'this app'}]]));
  window.AppUIEventBus=class{on(){}close(){}};
  window.fetch=async(url,opts)=>{if(!String(url).startsWith('/v1/apps/platform/layers/'))return layersFetch(url,opts);const op=String(url).split('/').pop(),args=JSON.parse(opts.body);let result={ok:true};if(op==='roots')result.layers=roots;if(op==='health')result.health={};if(op==='children'){const layer=args.uri.split(':')[0];result.nodes=[{uri:args.uri+'/leaf',name:'Fixture leaf',layer,kind:'file',has_children:false}];}return new Response(JSON.stringify(result),{headers:{'Content-Type':'application/json'}});};
  cleanups.push(()=>{window.fetch=layersFetch;window.AppUIEventBus=originalBus;});
  const layerOpts={id:'qa-shared',app_id:'qa/layers'};let lb=AppUILayerBrowser.create(layersHost,layerOpts);cleanups.push(()=>lb.destroy());
  await until(()=>layersHost.querySelector('[data-tree="vfs"] .tree-row'));
  layersHost.querySelector('[data-tab="vrs"]').click();await until(()=>layersHost.querySelector('[data-tree="vrs"] .tree-row'));
  layersHost.querySelector('[data-tree="vrs"] .twisty').click();await until(()=>layersHost.querySelector('[data-path="vrs://fixture/root/leaf"]'));
  layersHost.querySelector('[data-path="vrs://fixture/root/leaf"]').click();
  const layerRoute=AppUINodePolicy.namespace('layers:qa-shared');
  check('combined Layers sidebar scopes its active tab and node routes',new URL(location.href).searchParams.get(AppUINodePolicy.urlKey(layerRoute,'layer'))==='vrs'&&new URL(location.href).searchParams.get(AppUINodePolicy.urlKey(layerRoute+':vrs','node'))==='vrs://fixture/root/leaf');
  lb.destroy();AppUIStorage.remove('layers-sb:qa/layers:tab');lb=AppUILayerBrowser.create(layersHost,layerOpts);
  await until(()=>layersHost.querySelector('[data-tree="vrs"] [data-path="vrs://fixture/root/leaf"].active'));
  check('combined Layers sidebar restores the URL tab and cold child selection',!layersHost.querySelector('[data-tree="vrs"]').hidden&&layersHost.querySelector('.ly-sel').textContent.includes('Fixture leaf'));
  layersHost.querySelector('[data-path="vrs://fixture/root/leaf"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));await until(()=>document.querySelector('.ui-context-menu'));
  check('all Layers trees inherit defaults and add layer actions',document.querySelector('.ui-context-menu').textContent.includes('Copy link to this node')&&document.querySelector('.ui-context-menu').textContent.includes('Link here'));
  lb.destroy();window.fetch=layersFetch;window.AppUIEventBus=originalBus;reset();

  await AppUIAssets.load('feedback');
  await load('/apps/file/vfs/assets/vfs-sidebar.js');
  const vfsHost=host('qa-vfs-sidebar'),originalOp=AppUIApi.operation;let listed=[];
  AppUIApi.operation=async(app,op,args)=>{if(app!=='file/vfs')return originalOp(app,op,args);if(op==='locations')return {ok:true,groups:[{id:'local',name:'Local',entries:[{name:'Root',url:'vfs://local/root',kind:'dir'}]}]};listed.push(args.offset||0);return {ok:true,entries:args.offset?[{name:'later.txt',kind:'file'}]:[{name:'early.txt',kind:'file'}],next_offset:args.offset?null:100};};
  cleanups.push(()=>{AppUIApi.operation=originalOp;});
  const vfsId=AppUINodePolicy.namespace('vfs-sidebar:qa'),vfsRoute=AppUIRouter.create(vfsId);cleanups.push(()=>vfsRoute.destroy());
  vfsRoute.set('node','vfs://local/root/later.txt',{replace:true,silent:true});vfsRoute.set('node.parents',JSON.stringify(['vfs-group:local','vfs://local/root']),{replace:true,silent:true});
  let selected;
  const unmountVfs=VFSSidebar.mount(vfsHost,{config:{id:'qa',onFileSelect:s=>selected=s}});cleanups.push(unmountVfs);
  await until(()=>selected?.url==='vfs://local/root/later.txt');
  check('VFS sidebar restores later-page files and emits the existing selection event',listed.includes(100));
  vfsHost.querySelector('[data-path="vfs://local/root/later.txt"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));
  await until(()=>document.querySelector('.ui-context-menu'));
  check('VFS sidebar inherits standard right-click actions',document.querySelector('.ui-context-menu').textContent.includes('Copy link to this node'));
  unmountVfs();AppUIApi.operation=originalOp;vfsRoute.destroy();reset();

  await AppUIAssets.load('visExplorer');const visHost=host('qa-vis-explorer');let saves=0;
  const root='vis://fixture://',leaf=root+'leaf';
  const api=async(op,args)=>op==='providers'?{ok:true,providers:[{name:'fixture',root}]}:{ok:true,uri:args.uri,title:args.uri===root?'Root':'Leaf',kind:args.uri===root?'group':'file',children:args.uri===root?[{uri:leaf,title:'Leaf',kind:'file'}]:[]};
  const vx=AppUIVisExplorer.create({container:visHost,route:'qa-vis',api,contextMenuItems:()=>[{id:'app-save',label:'Save fixture',action:()=>saves++}]});cleanups.push(()=>vx.destroy());
  await until(()=>visHost.querySelector('.vx-card'));
  visHost.querySelector('.vx-card').dispatchEvent(new KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true,cancelable:true}));
  await until(()=>document.querySelector('.ui-context-menu'));
  const commands=[...document.querySelectorAll('.ui-context-menu button')];
  check('VIS cards share keyboard menus and extend the default commands',commands.some(b=>b.textContent.includes('Copy path'))&&commands.some(b=>b.textContent==='Save fixture'));
  commands.find(b=>b.textContent==='Save fixture').click();check('VIS app-specific commands execute through the shared menu',saves===1);
  visHost.querySelector('.vx-card').click();await until(()=>vx.current()?.uri===leaf);
  check('VIS cards route their node selection',new URL(location.href).searchParams.get(AppUINodePolicy.urlKey('qa-vis','node'))===leaf);vx.destroy();reset();

  await load('/apps/ai/vrs/assets/vrs_sidebar.js');const vrsHost=host('qa-vrs-sidebar');
  const originalFetch=window.fetch,originalChat=window.AppUIRetrievalChat,originalRun=window.VrsRun;let requests=[];
  const cols=[{uri:'vrs://fixture://one',title:'One',provider:'fixture'},{uri:'vrs://fixture://two',title:'Two',provider:'fixture'}];
  window.fetch=async(url,options)=>{if(!String(url).startsWith('/v1/apps/ai/vrs/'))return originalFetch(url,options);const op=String(url).split('/').pop();requests.push(op);return new Response(JSON.stringify(op==='providers'?{ok:true,providers:[{name:'fixture'}]}:{ok:true,collections:cols}),{headers:{'Content-Type':'application/json'}});};
  window.AppUIRetrievalChat={providerInfo:()=>'',create:()=>({destroy(){},setMessages(){}})};window.VrsRun={options:()=>({})};
  cleanups.push(()=>{window.fetch=originalFetch;window.AppUIRetrievalChat=originalChat;window.VrsRun=originalRun;});
  const vrsId=AppUINodePolicy.namespace('vrs-sidebar:qa'),vrsRoute=AppUIRouter.create(vrsId);cleanups.push(()=>vrsRoute.destroy());vrsRoute.set('node',cols[1].uri,{replace:true,silent:true});
  const unmountVrs=VrsSidebar.mountSidebar(vrsHost,{config:{id:'qa'}});cleanups.push(unmountVrs);
  await until(()=>vrsHost.querySelector('.v-chip')?.textContent.includes('Two'));vrsHost.querySelector('details.v-cols').open=true;
  await until(()=>vrsHost.querySelectorAll('.v-list label').length===2);
  const row=vrsHost.querySelector('.v-list label');row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));await until(()=>document.querySelector('.ui-context-menu'));
  check('VRS collection rows inherit shared menus and their own selection action',document.querySelector('.ui-context-menu').textContent.includes('Add to selection')&&document.querySelector('.ui-context-menu').textContent.includes('Open in new tab'));
  check('VRS cold routes select a collection without issuing retrieval questions',!requests.some(x=>/ask|search|answer|run/.test(x)));
  AppUIContextMenu.close();row.querySelector('.v-name').click();
  check('VRS collection clicks write their scoped URL route',vrsRoute.get('node')===cols[0].uri);
  unmountVrs();vrsRoute.destroy();window.fetch=originalFetch;window.AppUIRetrievalChat=originalChat;window.VrsRun=originalRun;
 }finally{for(const cleanup of cleanups.reverse())cleanup();for(const el of hosts)el.remove();reset();}
};
