
var APP="ai/tts";
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
async function api(op,body){var r=await fetch("/v1/apps/"+APP+"/"+op,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body||{})});return await r.json();}
function msg(t,k){document.getElementById('msg').innerHTML=t?('<div class="msg '+(k||'ok')+'">'+esc(t)+'</div>'):'';}

async function loadVoices(){
  var r=await api('voices',{});
  if(!r.ok)return;
  document.getElementById('voiceCount').textContent=r.count+' voices';
  var sel=document.getElementById('voice');
  (r.voices||[]).forEach(function(v){var o=document.createElement('option');o.value=v.name;o.textContent=v.name+' ['+v.culture+']';sel.appendChild(o);});
}
document.getElementById('speakBtn').onclick=async function(){
  var text=document.getElementById('text').value.trim();
  if(!text){msg('Enter some text.','err');return;}
  var btn=this;btn.disabled=true;btn.textContent='⏳ Speaking…';msg('');
  var r=await api('speak',{text:text,voice:document.getElementById('voice').value,
    rate:parseFloat(document.getElementById('rate').value)||1.0,output:document.getElementById('output').value.trim()});
  btn.disabled=false;btn.textContent='Speak';
  if(r.ok)msg('Spoke '+r.chars+' chars (voice: '+esc(r.voice)+(r.output&&r.output!=='(speakers)'?', wrote '+esc(r.output):'')+').','ok');
  else msg(r._error,'err');
};
loadVoices();
