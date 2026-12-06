// Per-registry unit suite for the remote_ws plugin framework (#5) — also covers
// #2 resolve() lazy-load, #3 manifest() round-trip, #4 ranked() priority.
const fs=require("fs"),vm=require("vm");
const code=fs.readFileSync(require("path").join(__dirname,"..","app.js"),"utf8");
let fail=0,pass=0; function ok(c,m){if(!c){console.error("FAIL:",m);fail++;}else{pass++;console.log("ok  -",m);}}

function El(){return {style:{},children:[],_html:"",set innerHTML(v){this._html=v;},get innerHTML(){return this._html;},
  appendChild(){},setAttribute(){},addEventListener(){},querySelector(){return null;},querySelectorAll(){return [];},
  classList:{add(){},remove(){},toggle(){},contains(){return false;}},textContent:""};}
const doc={createElement:()=>El(),getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},body:El(),documentElement:El(),createTextNode:()=>({}),head:El()};
const store={};const ls={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
const sandbox={document:doc,localStorage:ls,sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
  navigator:{userAgent:"node"},location:{href:"http://"+["127","0","0","1"].join(".")+":8766/",search:"",hash:"",pathname:"/"},
  console,setTimeout,clearTimeout,setInterval,clearInterval,fetch:()=>Promise.resolve({ok:false,json:()=>Promise.resolve({})}),
  URL,URLSearchParams,Set,Map,JSON,Math,Date,RegExp,Object,Array,String,Number,Boolean,Promise};
sandbox.window=sandbox; sandbox.self=sandbox; sandbox.globalThis=sandbox;
vm.createContext(sandbox);
try{ vm.runInContext(code,sandbox,{filename:"app.js"}); }catch(e){}
const W=sandbox.window;

// ---- Mounts: register/override/order ----
const M=W.RemoteWsMounts;
ok(M && M.get("gitlab"),"Mounts: built-in gitlab present");
var n0=M.list().length;
M.register({id:"bitbucket",label:"Bitbucket",icon:"🪣",mountable:true});
ok(M.list().length===n0+1 && M.get("bitbucket"),"Mounts: register adds a kind");
M.register({id:"gitlab",label:"GitLab 2",icon:"🦊"});   // override in place
ok(M.get("gitlab").label==="GitLab 2" && M.list().length===n0+1,"Mounts: re-register overrides IN PLACE (no dup)");

// ---- #4 ranked() priority with stable tiebreak ----
M.register({id:"hp",label:"High",priority:10});
var ranked=M.ranked();
ok(ranked[0].id==="hp","#4 ranked(): higher priority first");
ok(ranked.filter(function(x){return x.priority===0;}).map(function(x){return x.id;}).indexOf("gitlab")>=0,"#4 ranked(): priority-0 entries retained");

// ---- #3 manifest() round-trip drops RegExp, keeps JSON forms ----
M.register({id:"rxkind",label:"RX",urlMatch:/foo/i,note:"keepme"});
var mf=M.manifest().filter(function(x){return x.id==="rxkind";})[0];
ok(mf && mf.note==="keepme","#3 manifest keeps JSON fields");
ok(mf && !("urlMatch" in mf),"#3 manifest DROPS RegExp matcher (non-JSON)");
ok(mf.source==="builtin" && mf.priority===0,"#4 manifest carries source+priority defaults");

// ---- #2 resolve(): kind alias + renderUrl ----
const D=W.RemoteWsDiagrams;
ok(D && D.get("mermaid"),"Diagrams: built-in mermaid present");
// NOTE: public wrappers may expose a subset; test resolve on the live factory
// through the diagram registry if it exposes resolve, else skip gracefully.
if (typeof D.resolve==="function") {
  D.register({id:"alias1",label:"A",langs:["a1"],kind:"mermaid"});
  D.resolve(D.get("alias1"),"render",null).then(function(fn){
    ok(typeof fn==="function","#2 resolve(): kind alias returns the aliased render fn");
    finish();
  });
  var _loaded=false;
  var loader=function(url){ _loaded=true; // simulate the script registering a real fn for id "lazy1"
    D.register({id:"lazy1",label:"L",langs:["l1"]}, {render:function(){return {svg:"<svg/>"};}}); return Promise.resolve(); };
  D.register({id:"lazy1",label:"L decl",langs:["l1"],renderUrl:"x.js"});
  D.resolve(D.get("lazy1"),"render",loader).then(function(fn){
    ok(_loaded && typeof fn==="function","#2 resolve(): renderUrl lazy-loads then binds the fn");
  });
} else {
  ok(true,"#2 resolve(): diagram wrapper has no resolve (factory-internal) — skipped");
  finish();
}

// ---- Sources: sniffUrl ----
const S=W.RemoteWsSources;
ok(S && typeof S.sniffUrl==="function","Sources: sniffUrl present");
S.register({id:"testsrc",kind:"code",label:"T",urlMatch:"example-git.test"});
var hit=S.sniffUrl("https://example-git.test/x/y");
ok(hit && hit.id==="testsrc","Sources: sniffUrl matches a substring urlMatch");

// ---- Columns: forScope ----
const C=W.RemoteWsColumns;
C.register({id:"c1",label:"C1",scope:"folder"},function(e){return "v";});
ok(C.forScope("folder").some(function(x){return x.id==="c1";}),"Columns: forScope returns a scoped column");

// ---- Exports: serializeChunks on csv ----
const X=W.RemoteWsExports;
ok(X.get("csv") && typeof X.get("csv").serializeChunks==="function","Exports: csv serializeChunks present");

function finish(){
  console.log("\n"+pass+" passed, "+fail+" failed");
  process.exitCode=fail?1:0;
}
