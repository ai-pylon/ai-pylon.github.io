
var APP="ai/stt";
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
async function api(op,body){var r=await fetch("/v1/apps/"+APP+"/"+op,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body||{})});return await r.json();}
function msg(t,k){document.getElementById('msg').innerHTML=t?('<div class="msg '+(k||'ok')+'">'+esc(t)+'</div>'):'';}

document.getElementById('goBtn').onclick=async function(){
  var path=document.getElementById('path').value.trim();
  if(!path){msg('Enter an audio file path.','err');return;}
  var btn=this;btn.disabled=true;btn.textContent='⏳ Transcribing…';msg('Running (this can take a while)…','warn');
  var r=await api('transcribe',{path:path,max_seconds:parseInt(document.getElementById('max').value,10)||0});
  btn.disabled=false;btn.textContent='Transcribe';
  if(r.ok){document.getElementById('out').value=r.transcript||'';msg('Done — '+r.segments+' segment(s), confidence '+r.confidence+'.','ok');}
  else{msg(r._error,'err');}
};
document.getElementById('copyBtn').onclick=function(){var o=document.getElementById('out');o.select();try{document.execCommand('copy');msg('Copied.','ok');}catch(e){}};
document.getElementById('clearBtn').onclick=function(){document.getElementById('out').value='';document.getElementById('path').value='';msg('');};
