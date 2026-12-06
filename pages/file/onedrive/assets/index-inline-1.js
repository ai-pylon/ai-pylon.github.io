
var APP="file/onedrive";
var current="";
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
async function api(op,body){var r=await fetch("/v1/apps/"+APP+"/"+op,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body||{})});return await r.json();}
function kb(n){if(!n)return'';if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(1)+' KB';if(n<1073741824)return (n/1048576).toFixed(1)+' MB';return (n/1073741824).toFixed(2)+' GB';}
function msg(id,t,k){document.getElementById(id).innerHTML=t?('<div class="msg '+(k||'ok')+'">'+esc(t)+'</div>'):'';}

async function loadRoots(){
  var box=document.getElementById('roots');box.innerHTML='<span class="muted">Detecting…</span>';
  var r=await api('roots',{});
  if(!r.ok){msg('rootMsg',r._error,'err');box.innerHTML='';return;}
  document.getElementById('sub').textContent=r.count+' root'+(r.count===1?'':'s');
  if(!r.roots.length){box.innerHTML='<span class="muted">No OneDrive folders found under your home directory.</span>';return;}
  box.innerHTML='';
  r.roots.forEach(function(p){
    var b=document.createElement('button');b.className='root';b.textContent=p;
    b.onclick=function(){document.querySelectorAll('.root').forEach(function(e){e.classList.remove('active');});b.classList.add('active');scan(p);};
    box.appendChild(b);
  });
}
async function scan(path){
  current=path;
  document.getElementById('scanCard').style.display='';
  document.getElementById('scanTitle').textContent=path;
  document.getElementById('scanSub').textContent='scanning…';
  msg('scanMsg','');
  var tb=document.querySelector('#files tbody');tb.innerHTML='';
  var r=await api('status',{path:path,limit:500});
  if(!r.ok){msg('scanMsg',r._error,'err');document.getElementById('scanSub').textContent='';return;}
  document.getElementById('scanSub').textContent=r.count+' file'+(r.count===1?'':'s');
  (r.files||[]).forEach(function(f){
    var tr=document.createElement('tr');
    tr.innerHTML='<td class="name">'+esc(f.name)+'</td>'+
      '<td><span class="pill '+esc(f.status)+'">'+esc(f.status)+'</span></td>'+
      '<td class="sz">'+kb(f.size)+'</td>'+
      '<td style="white-space:nowrap"></td>';
    var cell=tr.lastChild;var fp=path.replace(/[\\\/]+$/,'')+'\\'+f.name;
    if(f.status!=='always_available'){cell.appendChild(mkAct('📌 pin','pin',fp));}
    if(f.status!=='cloud_only'){cell.appendChild(mkAct('☁ free','set_online_only',fp));}
    tb.appendChild(tr);
  });
}
function mkAct(label,op,fp){
  var b=document.createElement('button');b.className='act';b.textContent=label;
  b.onclick=async function(){
    b.disabled=true;
    var r=await api(op,{path:fp,confirm:true});
    b.disabled=false;
    if(r.ok){msg('scanMsg','Done: '+op+' → '+esc(r.status||''),'ok');scan(current);}
    else msg('scanMsg',r._error||'failed','err');
  };
  return b;
}
document.getElementById('refreshRoots').onclick=loadRoots;
loadRoots();

// --- AI assistant dock (CHAT_SIDEBAR #8) — additive, lazy, non-invasive ------
(function(){
  var dock=document.getElementById('od-ai-dock');
  var host=document.getElementById('od-ai-host');
  var mounted=false;
  function odContext(){
    try{ return 'OneDrive view\\nCurrent path being scanned: '+(current||'(none selected)'); }
    catch(e){ return ''; }
  }
  async function ensureMounted(){
    if(mounted) return; mounted=true;
    try{
      if(window.AppUIAssets&&window.AppUIAssets.load){ await window.AppUIAssets.load('foundation','aiSidebar'); }
      if(window.AppUIChatPanel&&window.AppUIChatPanel.mountProfile){
        await window.AppUIChatPanel.mountProfile(host,'file/onedrive.assistant',{
          context:odContext, hideHeader:true, ensureBundle:false,
        });
      } else {
        host.innerHTML='<div style="padding:12px;color:var(--muted);font-size:12px">AI assistant unavailable (aiSidebar bundle did not load).</div>';
      }
    }catch(e){ mounted=false; host.innerHTML='<div style="padding:12px;color:var(--bad);font-size:12px">Could not load the assistant.</div>'; }
  }
  document.getElementById('od-ai-toggle').onclick=function(){
    if(dock.classList.contains('open')) dock.classList.remove('open');
    else { dock.classList.add('open'); ensureMounted(); }
  };
  document.getElementById('od-ai-close').onclick=function(){ dock.classList.remove('open'); };
})();
