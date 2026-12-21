const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function policyContext() {
  const context = vm.createContext({window:{},location:{pathname:'/apps/test/tree/',href:'http://local/apps/test/tree/'},
    setTimeout,clearTimeout,URL,AbortController,AppUIRouter:{create:()=>({get:()=>null,set(){},destroy(){}})}});
  const source=fs.readFileSync(__dirname + '/../src/foundation/node-policy.js','utf8');
  vm.runInContext(source,context);
  return context;
}
test('tree load budget bounds a hundred requests and cancels queued work', async () => {
  const ctx=policyContext(), policy=ctx.window._AppUITreePolicy;
  let running=0,peak=0,started=0;const finishes=[];
  const load=()=>{started++;running++;peak=Math.max(peak,running);return new Promise(resolve=>finishes.push(()=>{running--;resolve(1);}));};
  const jobs=Array.from({length:100},()=>policy.load(load));
  const ctl=new AbortController(), cancelled=policy.load(load,{signal:ctl.signal});ctl.abort();
  while(started<100||finishes.length){await new Promise(resolve=>setImmediate(resolve));while(finishes.length)finishes.shift()();}
  await Promise.all(jobs);assert.equal(await cancelled,null);assert.equal(started,100);assert.equal(peak,4);
});
test('route trails reject malformed, cyclic, obsolete-size inputs', () => {
  const policy=policyContext().window._AppUITreePolicy;
  assert.equal(policy.validTrail(['one','two']),true);
  for(const trail of [[null],['same','same'],Array.from({length:65},(_,i)=>String(i)),['x'.repeat(8193)]])assert.equal(policy.validTrail(trail),false);
});
test('FileExplorer cold navigation follows later-page rows', async () => {
  const ctx=policyContext();
  vm.runInContext(fs.readFileSync(__dirname + '/../ui/features/file-explorer/routing.js','utf8')+'\nwindow.make=AppUIFileExplorerRouting.create;',ctx);
  const listed=[],active=[],be={};
  const routing=ctx.window.make({opts:{route:false},storageKey:'paging',roots:[{path:'',backend:be,routePrefix:'owner'}],defaultBackend:be,
    cachedFileLs:async(path)=>{listed.push(path);return {entries:path==='more'? [{name:'later.md',path:'later.md',type:'file'}] : [{name:'early.md',path:'early.md',type:'file'},{name:'More',path:'more',data:{morePager:true}}]};},
    getTree:()=>({setChildren(){},setActive:p=>active.push(p)}),_realDir:p=>p,_rootKeyFor:()=> '__root0',
    _buildChildNode:e=>({path:e.path}),sortEntries:e=>e,onSelect(){}});
  assert.equal(await routing.goToPath('owner/later.md'),true);assert.ok(listed.includes('more'));assert.equal(active.at(-1),'__root0/later.md');routing.destroyRoute();
});

test('startCollapsed retains descendant expansion for bounded lazy restoration', () => {
  const context = vm.createContext({window: {}});
  vm.runInContext(fs.readFileSync(__dirname + '/../ui/features/file-explorer/expansion-state.js', 'utf8'), context);
  let state = {__root0: true, '__root0/child': true};
  const prepared = context.window._AppUIFileExplorerExpansionState.prepare({roots: [{}], startCollapsed: true,
    rootKeyFor: () => '__root0', read: () => state, write: value => {state = value;}});
  assert.equal(state.__root0, false);
  assert.equal(state['__root0/child'], true);
  prepared.restore();
  assert.equal(state.__root0, true);
});

test('FileExplorer restores the qualified owning backend through shared tree routing', async () => {
  const values = new Map(), selected = [], listed = [];
  const context = vm.createContext({window: {}, location: {pathname: '/apps/example/browser/', href: 'http://local/apps/example/browser/'},
    URL, AbortController, setTimeout, clearTimeout,
    AppUIRouter: {alias() {}, create: id => ({get: key => values.get(id + '.' + key),
      set: (key, value) => values.set(id + '.' + key, value), destroy() {}})}});
  const policy = fs.readFileSync(__dirname + '/../src/foundation/node-policy.js', 'utf8');
  vm.runInContext(policy, context);
  vm.runInContext(fs.readFileSync(__dirname + '/../ui/features/file-explorer/routing.js', 'utf8') + '\nwindow.createRouting = AppUIFileExplorerRouting.create;', context);
  const left = {id: 'left'}, right = {id: 'right'}, active = [];
  const roots = [{path: '', backend: left, routePrefix: 'left'}, {path: '', backend: right, routePrefix: 'right'}];
  const routing = context.window.createRouting({opts: {}, storageKey: 'browser-tree', roots,
    defaultBackend: left, cachedFileLs: async (path, backend) => {
      listed.push(backend.id); return {entries: [{name: 'readme.md', path: 'readme.md', type: 'file'}]};
    }, getTree: () => ({setChildren() {}, setActive: path => active.push(path)}),
    _realDir: path => path, _rootKeyFor: (r, i) => '__root' + i,
    _buildChildNode: entry => ({path: entry.path}), sortEntries: entries => entries,
    onSelect: node => selected.push(node)});
  const node = {path: '__root1/readme.md', data: {backendRef: right}};
  routing._persistRoute(routing._routePathForNode(node));
  assert.equal(values.get('example/browser.browser-tree.node'), 'right/readme.md');
  const link = new URL(routing.nodeLink(node));
  assert.equal(link.searchParams.get('browser-tree'), 'right/readme.md');
  assert.equal(link.searchParams.has('appui.example/browser.browser-tree.node'), false);
  routing._restoreRoute();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(listed, ['right']);
  assert.equal(selected[0].backend, right);
  assert.deepEqual(active, ['__root1/readme.md']);
  routing.destroyRoute();
});
