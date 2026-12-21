/* Shared UI mechanics; applications provide APIs, naming and provider options. */
(function(){
'use strict';
function controls(options={}){
 const doc=options.document||document;
 if(!doc.getElementById('media-workflow-css')){const style=doc.createElement('style');style.id='media-workflow-css';style.textContent='.mw-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.mw-input,.mw-select{min-width:0;max-width:100%;padding:7px;color:inherit;background:var(--bg-primary);border:1px solid var(--border);border-radius:4px}.mw-input{flex:1}.mw-mono{font-size:12px;overflow-wrap:anywhere}.mw-pill{padding:2px 6px;border:1px solid var(--border);border-radius:6px}.mw-panel{display:grid;gap:10px}.mw-panel label{display:flex;align-items:center;gap:8px}.mw-panel input[type=text]{min-width:0;flex:1}.mw-panel pre{white-space:pre-wrap;overflow-wrap:anywhere}.mw-recipe-field{display:grid!important;grid-template-columns:140px minmax(0,1fr)}@media(max-width:550px){.mw-recipe-field{grid-template-columns:1fr}}';doc.head.append(style);}
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const tell=options.tell||(()=>{}),btn=(text,fn,primary=false)=>{const b=el('button',text,'btn'+(primary?' primary':''));b.type='button';b.onclick=async e=>{b.disabled=true;try{return await fn(e);}catch(error){tell(error.message,'err');}finally{b.disabled=false;}};return b;};
 const fmtBytes=value=>{let n=Number(value||0),i=0;while(n>=1024&&i<4){n/=1024;i++;}return n.toFixed(i?2:0)+' '+['B','KB','MB','GB','TB'][i];};
 const sanitizeName=(s,len=140)=>String(s||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().replace(/^[. ]+|[. ]+$/g,'').slice(0,len).replace(/[. ]+$/g,'');
 const appUrl=options.appUrl||((app,extra={})=>{const p=new URLSearchParams(extra),server=new URLSearchParams(location.search).get('server');if(server)p.set('server',server);return '/apps/'+app+'/'+(p.size?'?'+p:'');});
 return {el,btn,fmtBytes,sanitizeName,appUrl,tell};
}
window.AppUIMediaWorkflow={controls};
})();
