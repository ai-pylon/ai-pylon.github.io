const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=p=>fs.readFileSync(__dirname+'/../'+p,'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
class Events {
 constructor(){this.events=new Map();}
 addEventListener(name,fn){if(!this.events.has(name))this.events.set(name,new Set());this.events.get(name).add(fn);}
 removeEventListener(name,fn){this.events.get(name)?.delete(fn);}
 emit(name,extra={}){for(const fn of [...this.events.get(name)||[]])fn({type:name,preventDefault(){},stopPropagation(){},...extra});}
 querySelectorAll(){return [];}
 count(){return [...this.events.values()].reduce((n,s)=>n+s.size,0);}
}
function setup(portable=false){
 const win=new Events(),doc=new Events(),stack=['http://local/apps/test/browser/?keep=yes#tab=files'];let index=0;
 const update=url=>{win.location=new URL(url);};update(stack[0]);
 const history={state:{host:true},pushState(state,unused,url){stack.splice(++index);stack.push(String(url));update(url);},replaceState(state,unused,url){stack[index]=String(url);update(url);}};
 Object.assign(win,{window:win,document:doc,URL,URLSearchParams,AbortController,console,history});
 const ctx=vm.createContext(win);
 if(!portable){vm.runInContext(source('src/foundation/lifecycle.js'),ctx);vm.runInContext(source('src/foundation/router-bindings.js'),ctx);}
 vm.runInContext(source(portable?'ui/portable-shim/70_router.js':'src/foundation/router.js'),ctx);
 vm.runInContext(source('src/foundation/node-policy.js'),ctx);vm.runInContext(source('src/runtime/node-behavior.js'),ctx);
 return {win,doc,stack,make:opts=>win.AppUINodeBehavior.create(opts),back(){update(stack[--index]);win.emit('popstate');},forward(){update(stack[++index]);win.emit('popstate');}};
}
for(const portable of [false,true])test(`${portable?'portable':'full'}: VFS/VIS/VRS routes survive cold load and history independently`,async()=>{
 const h=setup(portable),seen={vfs:[],vis:[],vrs:[]},instances={};
 for(const kind of Object.keys(seen))instances[kind]=h.make({id:'host.'+kind,pathFor:n=>n.uri,restore:uri=>{seen[kind].push(uri);return true;}});
 const vfs='vfs://local/H:/pikpak',vis='vis://catalog://app',vrs='vrs://files://project';
 instances.vfs.persist({uri:vfs});instances.vis.persist({uri:vis});instances.vrs.persist({uri:vrs});
 assert.equal(h.win.location.search.includes('keep=yes'),true);assert.equal(h.win.location.hash,'#tab=files');
 assert.equal(new URL(instances.vfs.link({uri:vfs})).searchParams.get('appui.host.vrs.node'),vrs);
 await instances.vfs.restore();await instances.vis.restore();await instances.vrs.restore();
 h.back();await tick();assert.equal(seen.vrs.at(-1),null);assert.equal(seen.vfs.length,1);assert.equal(seen.vis.length,1);
 h.forward();await tick();assert.equal(seen.vrs.at(-1),vrs);
 instances.vfs.destroy();const cold=h.make({id:'host.vfs',pathFor:n=>n.uri,restore:uri=>{seen.vfs.push(uri);return true;}});await cold.restore();assert.equal(seen.vfs.at(-1),vfs);
 for(const i of Object.values(instances))i.destroy();cold.destroy();assert.equal(h.win.count(),0);
});
test('aliases read legacy links, preserve neighboring params and push only changed selections',async()=>{
 const h=setup(),b=h.make({id:'pikpak',route:{alias:'pk-node'},restore:()=>true});
 b.persist({path:'share/root'});const count=h.stack.length;b.persist({path:'share/root'});assert.equal(h.stack.length,count);
 assert.equal(h.win.location.search.includes('pk-node='),true);assert.equal(h.win.location.search.includes('appui.pikpak.node='),false);
 assert.equal(new URL(b.link({path:'share/child'})).searchParams.get('pk-node'),'share/child');b.destroy();
});
test('unsafe paths and ancestor metadata cannot enter generated links or restore callbacks',async()=>{
 const h=setup(),seen=[],errors=[];let trail=[];
 const b=h.make({id:'safe',route:{trailFor:()=>trail},restore:x=>seen.push(x),onError:e=>errors.push(e)});
 for(const path of ['https://user:password@host/f','vfs://webdav://user:password@host/f','file?access_token=secret','a\u0000b']){assert.equal(b.persist({path}),false);assert.equal(b.link({path}),null);}
 trail=['https://host/?password=secret'];assert.equal(b.link({path:'safe'}),null);
 const r=h.win.AppUIRouter.create('safe');r.set('node','https://host/?password=secret',{silent:true});assert.equal(await b.restore(),false);assert.equal(seen.length,0);assert.equal(errors.length,1);r.destroy();b.destroy();
});
test('app commands extend defaults and replace only matching ids; opt-outs stay explicit',async()=>{
 const h=setup(),copied=[],opened=[],b=h.make({id:'commands',open:n=>opened.push(n.path),copyText:v=>copied.push(v),actions:()=>[{id:'save',label:'Save to cloud',action(){}},{id:'copy-name',label:'Copy custom name',action:()=>copied.push('custom')} ]});
 const items=await b.items({name:'Photo',path:'folder/photo'});assert.equal(items.filter(i=>i.id==='copy-name').length,1);assert.ok(items.some(i=>i.id==='copy-link'));assert.ok(items.some(i=>i.id==='save'));
 await items.find(i=>i.id==='copy-name').action();await items.find(i=>i.id==='copy-path').action();await items.find(i=>i.id==='open').action();assert.deepEqual(copied,['custom','folder/photo']);assert.deepEqual(opened,['folder/photo']);
 const exclusive=h.make({route:false,menuMode:'replace',actions:[{id:'custom',label:'Custom'}]});assert.equal((await exclusive.items({path:'x'})).length,1);assert.equal(exclusive.link({path:'x'}),null);
 assert.equal(b.persist({path:'more',data:{morePager:true}}),false);b.destroy();exclusive.destroy();
});
test('new navigation cancels stale restore without cancelling an unchanged completed route',async()=>{
 const h=setup();let resolve,signal,calls=0;
 const b=h.make({id:'cancel',restore:(path,trail,ctx)=>{calls++;signal=ctx.signal;return new Promise(r=>resolve=r);}});
 b.persist({path:'old'});const pending=b.restore();b.persist({path:'new'});assert.equal(signal.aborted,true);resolve(true);assert.equal(await pending,false);
 h.win.emit('popstate');await tick();assert.equal(calls,1);b.destroy();
});
test('pending menus cancel on Escape, replacement and destruction and release listeners',async()=>{
 const h=setup(),shows=[],wait=[];
 const b=h.make({route:false,showMenu:(event,items,opts)=>shows.push({items,opts}),actions:n=>new Promise(resolve=>wait.push(()=>resolve([{id:n.path,label:n.path}])))});
 const first=b.showContext({path:'old'},{});h.doc.emit('keydown',{key:'Escape'});wait.shift()();assert.equal(await first,false);
 const second=b.showContext({path:'second'},{}),third=b.showContext({path:'third'},{});wait.shift()();assert.equal(await second,false);wait.shift()();assert.equal(await third,true);assert.equal(shows.length,1);
 b.destroy();assert.equal(shows[0].opts.signal.aborted,true);assert.equal(h.doc.count(),0);assert.equal(h.win.count(),0);
});
test('shared row binding supports keyboard, modifier links and teardown for lists and galleries',async()=>{
 const h=setup(),row=new Events(),shown=[],tabs=[],opened=[];row.getBoundingClientRect=()=>({left:10,top:20});
 const b=h.make({id:'rows',showMenu:(e,items)=>shown.push(items),open:n=>opened.push(n.path),openUrl:url=>tabs.push(url)});
 b.bind(row,{path:'a',name:'A'},{selectOnClick:true});row.emit('keydown',{key:'F10',shiftKey:true});await tick();row.emit('keydown',{key:'ContextMenu'});await tick();assert.equal(shown.length,2);
 row.emit('click',{target:row,ctrlKey:true});assert.equal(tabs.length,1);assert.equal(opened.length,0);row.emit('keydown',{target:row,key:'Enter'});await tick();assert.deepEqual(opened,['a']);
 b.releaseBindings();assert.equal(row.count(),0);row.emit('click',{target:row});assert.equal(opened.length,1);b.destroy();
});

test('selecting a node cancels an earlier menu still resolving app actions',async()=>{
 const h=setup();let release,shown=0;
 const b=h.make({id:'menu-selection',showMenu:()=>shown++,actions:()=>new Promise(resolve=>release=resolve)});
 const pending=b.showContext({path:'old'},{});b.persist({path:'new'});release([]);assert.equal(await pending,false);assert.equal(shown,0);b.destroy();
});
