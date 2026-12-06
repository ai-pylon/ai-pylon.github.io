
var APP = "knowledge/pylondb";
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
async function api(op, body){
  var r = await fetch("/v1/apps/"+APP+"/"+op, {method:"POST",
    headers:{"Content-Type":"application/json"}, body:JSON.stringify(body||{})});
  return await r.json();
}
function path(){ return document.getElementById('path').value.trim(); }
function setSummary(t){ document.getElementById('summary').textContent = t; }

async function doOpen(){
  var p = path(); if(!p){ return; }
  var tree = document.getElementById('tree');
  tree.innerHTML = '<div class="meta">Opening…</div>';
  var r = await api('open', {path:p});
  if(!r.ok){ tree.innerHTML = '<div class="err">'+esc(r._error)+'</div>'; setSummary(''); return; }
  var st = r.stats||{};
  setSummary('schema '+esc(r.schema_version)+' · '+(st.specs!=null?'':'')+esc(r.root_count)+' roots · '+esc(r.types.length)+' types');
  var rr = await api('roots', {path:p});
  tree.innerHTML = '';
  if(!rr.ok){ tree.innerHTML = '<div class="err">'+esc(rr._error)+'</div>'; return; }
  var box = document.createElement('div');
  rr.nodes.forEach(function(n){ box.appendChild(nodeRow(n)); });
  tree.appendChild(box);
}

function nodeRow(n){
  var wrap = document.createElement('div');
  var row = document.createElement('div');
  row.className = 'nd'; row.dataset.id = n.id;
  var tog = n.has_children ? '▸' : '·';
  row.innerHTML = '<span class="tog">'+tog+'</span>'+
    '<span class="ty">'+esc(n.type)+'</span>'+
    '<span class="ky">'+esc(n.key||('#'+n.id))+'</span>'+
    (n.content?'<span class="ct">'+esc((n.content||'').slice(0,60))+'</span>':'');
  var kids = document.createElement('div'); kids.className='kids'; kids.style.display='none';
  var loaded = false;
  row.onclick = async function(ev){
    ev.stopPropagation();
    document.querySelectorAll('.nd.sel').forEach(function(e){e.classList.remove('sel');});
    row.classList.add('sel');
    showDetail(n.id);
    if(n.has_children){
      if(!loaded){
        var cr = await api('children', {path:path(), node_id:n.id});
        if(cr.ok){ cr.nodes.forEach(function(c){ kids.appendChild(nodeRow(c)); }); }
        loaded = true;
      }
      var open = kids.style.display==='none';
      kids.style.display = open?'block':'none';
      row.querySelector('.tog').textContent = open?'▾':'▸';
    }
  };
  wrap.appendChild(row); wrap.appendChild(kids);
  return wrap;
}

async function showDetail(id){
  var d = document.getElementById('detail');
  d.innerHTML = '<div class="meta">Loading…</div>';
  var r = await api('node', {path:path(), node_id:id});
  if(!r.ok){ d.innerHTML = '<div class="err">'+esc(r._error)+'</div>'; return; }
  var n = r.node;
  var h = '<h2>'+esc(n.key||('#'+n.id))+' <span class="pill">'+esc(n.type)+'</span>';
  if(n.status) h += '<span class="pill">'+esc(n.status)+'</span>';
  h += '</h2>';
  if(n.ancestors && n.ancestors.length){
    h += '<div class="meta">'+n.ancestors.map(function(a){return esc(a.key||('#'+a.id));}).join(' › ')+' › <b>'+esc(n.key||n.id)+'</b></div>';
  }
  h += '<div class="meta">id '+n.id+' · '+n.child_count+' children</div>';
  if(n.content!=null){ h += '<h3>content</h3><pre>'+esc(n.content)+'</pre>'; }
  if(n.metadata && Object.keys(n.metadata).length){
    h += '<h3>metadata</h3><pre>'+esc(JSON.stringify(n.metadata,null,2))+'</pre>';
  }
  if(n.edges && n.edges.length){
    h += '<h3>edges ('+n.edges.length+')</h3><table>';
    n.edges.forEach(function(e){
      var other = e.source_id===n.id ? ('→ #'+e.target_id) : ('← #'+e.source_id);
      h += '<tr><td>'+esc(e.type)+'</td><td><a class="ref" data-id="'+
        (e.source_id===n.id?e.target_id:e.source_id)+'">'+esc(other)+'</a></td></tr>';
    });
    h += '</table>';
  }
  d.innerHTML = h;
  d.querySelectorAll('a.ref').forEach(function(a){
    a.onclick = function(){ showDetail(parseInt(a.dataset.id,10)); };
  });
}

async function doSearch(){
  var q = document.getElementById('q').value.trim(); if(!q){ return; }
  var tree = document.getElementById('tree');
  tree.innerHTML = '<div class="meta">Searching…</div>';
  var r = await api('search', {path:path(), query:q, limit:100});
  if(!r.ok){ tree.innerHTML = '<div class="err">'+esc(r._error)+'</div>'; return; }
  tree.innerHTML = '<div class="meta">'+r.count+' hit(s) for "'+esc(q)+'"</div>';
  var box = document.createElement('div');
  r.nodes.forEach(function(n){ n.has_children=false; box.appendChild(nodeRow(n)); });
  tree.appendChild(box);
}

document.getElementById('openBtn').onclick = doOpen;
document.getElementById('searchBtn').onclick = doSearch;
document.getElementById('path').addEventListener('keydown', function(e){ if(e.key==='Enter') doOpen(); });
document.getElementById('q').addEventListener('keydown', function(e){ if(e.key==='Enter') doSearch(); });
