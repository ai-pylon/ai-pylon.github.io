// MCP management uses the shared AppUI shell, API, dialog and clipboard services.
(() => {
  'use strict';
  const names=['chatgpt','claude','kiro','custom'];
  const labels={chatgpt:'ChatGPT',claude:'Claude',kiro:'Kiro',custom:'Custom'};
  const MINIMAL_TOOLS=[
    'tools/tool_guides.find','tools/tool_guides.guide','tools/tool_guides.routes',
    'tools/tool_catalog.groups','tools/tool_catalog.describe','tools/tool_catalog.browse',
    'tools/tool_catalog.search','tools/tool_catalog.detail','tools/tool_catalog.recommend',
    'platform/work_runner.submit','platform/work_runner.wait','platform/work_runner.status',
    'platform/work_runner.get','platform/work_runner.cancel',
    'file/vfs.alias_list','file/vfs.list','file/vfs.read','file/vfs.write','file/vfs.grep','providers/pylon.shell_exec',
  ];
  const fields={};
  let draft=null,loaded=false,busy=false,app,root,status,output,save,download,generate,verification;
  let catalogTools=[],readOnlyTools=new Set(),activeEndpoint='chatgpt',pickerTabs={},pickerSearch,pickerList,pickerSummary;
  const node=(tag,value,cls)=>{const el=document.createElement(tag);if(value!=null)el.textContent=value;if(cls)el.className=cls;return el;};
  const btn=(label,fn,primary=false)=>{const b=node('button',label,primary?'btn primary':'btn');b.type='button';b.onclick=fn;return b;};
  const api=async(op,args={})=>{const d=await AppUIApi.operation('platform/mcp_server',op,args,{timeout:20000});if(!d||d.ok!==true)throw Error(d?.error||d?._error||'Request failed');return d;};
  function tell(msg){status.textContent=msg;app?.setStatus?.(msg);}
  function controls(){generate.disabled=!loaded||busy;save.disabled=!loaded||busy||!draft;download.disabled=!draft||busy;}
  function invalidate(msg){draft=null;output.textContent='';controls();if(msg)tell(msg);}

  function getSelectedSet(name){
    return new Set((fields[name]?.value||'').split(/\s+/).filter(Boolean));
  }
  function setSelectedSet(name,set){
    if(!fields[name])return;
    fields[name].value=[...set].sort().join('\n');
    updatePickerBadges();
    validate(true);
  }
  const apiOrigin=()=>(window.PYLON_API_ORIGIN||location.origin).replace(/\/+$/,'');
  const isLocalOrigin=()=>/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::|$)/i.test(apiOrigin());
  const staticEndpointUrl=n=>`${apiOrigin()}/apps/platform/mcp_server/mcp/local/${n}`;
  const oauthEndpointUrl=n=>`${apiOrigin()}/apps/platform/mcp_server/mcp/${n}`;
  const primaryEndpointUrl=n=>isLocalOrigin()?staticEndpointUrl(n):oauthEndpointUrl(n);
  const secondaryEndpointUrl=n=>isLocalOrigin()?oauthEndpointUrl(n):staticEndpointUrl(n);
  let activeUrlInput=null;
  function updatePickerBadges(){
    for(const n of names){
      const tab=pickerTabs[n];
      if(!tab)continue;
      const cnt=getSelectedSet(n).size;
      tab.textContent=`${labels[n]} (${cnt})`;
      tab.classList.toggle('active',n===activeEndpoint);
    }
    if(activeUrlInput)activeUrlInput.value=primaryEndpointUrl(activeEndpoint);
  }

  function renderToolPicker(){
    if(!pickerList)return;
    updatePickerBadges();
    const q=(pickerSearch?.value||'').trim().toLowerCase();
    const sel=getSelectedSet(activeEndpoint);
    const filtered=catalogTools.filter(t=>{
      if(!q)return true;
      return t.name.toLowerCase().includes(q)||(t.description||'').toLowerCase().includes(q);
    });
    const groups=new Map();
    for(const t of filtered){
      const dot=t.name.lastIndexOf('.');
      const appId=dot>0?t.name.slice(0,dot):'other';
      const op=dot>0?t.name.slice(dot+1):t.name;
      if(!groups.has(appId))groups.set(appId,[]);
      groups.get(appId).push({id:t.name,op,desc:t.description||''});
    }
    pickerList.replaceChildren();
    if(pickerSummary){
      pickerSummary.textContent=`${sel.size} selected for ${labels[activeEndpoint]} · showing ${filtered.length} of ${catalogTools.length} tools`;
    }
    if(!filtered.length){
      pickerList.append(node('p',catalogTools.length?'No tools match your filter.':'No tools available yet.','mcp-note'));
      return;
    }
    const sortedApps=[...groups.keys()].sort();
    for(const appId of sortedApps){
      const items=groups.get(appId).sort((a,b)=>a.op.localeCompare(b.op));
      const box=node('div',null,'mcp-app-group');
      const head=node('label',null,'mcp-app-head');
      const appCb=document.createElement('input');
      appCb.type='checkbox';
      const checkedCount=items.filter(x=>sel.has(x.id)).length;
      appCb.checked=checkedCount===items.length;
      appCb.indeterminate=checkedCount>0&&checkedCount<items.length;
      appCb.onchange=()=>{
        const next=getSelectedSet(activeEndpoint);
        for(const x of items){if(appCb.checked)next.add(x.id);else next.delete(x.id);}
        setSelectedSet(activeEndpoint,next);
        renderToolPicker();
      };
      head.append(appCb,node('span',appId,'mcp-app-name'),node('span',`${checkedCount}/${items.length}`,'mcp-app-count'));
      box.append(head);
      const list=node('div',null,'mcp-tool-rows');
      for(const item of items){
        const row=node('label',null,'mcp-tool-row');
        const cb=document.createElement('input');
        cb.type='checkbox';cb.checked=sel.has(item.id);
        cb.onchange=()=>{
          const next=getSelectedSet(activeEndpoint);
          if(cb.checked)next.add(item.id);else next.delete(item.id);
          setSelectedSet(activeEndpoint,next);
          renderToolPicker();
        };
        const text=node('span',null,'mcp-tool-meta');
        const opLabel=readOnlyTools.has(item.id)?item.op:`${item.op} [write]`;
        text.append(node('code',opLabel,'mcp-tool-op'));
        if(item.desc)text.append(node('span',item.desc,'mcp-tool-desc'));
        row.append(cb,text);
        list.append(row);
      }
      box.append(list);
      pickerList.append(box);
    }
  }

  function selectVisible(on){
    const q=(pickerSearch?.value||'').trim().toLowerCase();
    const next=getSelectedSet(activeEndpoint);
    for(const t of catalogTools){
      if(q&&!t.name.toLowerCase().includes(q)&&!(t.description||'').toLowerCase().includes(q))continue;
      if(on)next.add(t.name);else next.delete(t.name);
    }
    setSelectedSet(activeEndpoint,next);
    renderToolPicker();
  }

  function renderVerification(data){
    verification.replaceChildren();const a=data.acceptance||{};
    const table=node('table',null,'appui-detail-table');const head=node('thead');const hr=node('tr');for(const h of ['Endpoint','Deployment','OAuth clients','Verified calls'])hr.append(node('th',h));head.append(hr);table.append(head);
    const body=node('tbody');
    for(const n of names){const row=a.profiles?.[n],url=data.endpoint_urls?.[n];const tr=node('tr');tr.append(node('td',labels[n]),node('td',row?row.status.replaceAll('_',' '):'Not deployed'),node('td',row?String(row.active_authorized_clients):'—'),node('td',row?String(row.verified_sequences):'—'));body.append(tr);
      if(url){const ur=node('tr');const cell=node('td');cell.colSpan=4;const wrap=node('div',null,'mcp-url');const field=node('input');field.value=url;field.readOnly=true;field.setAttribute('aria-label',labels[n]+' MCP URL');field.onclick=()=>field.select();const copy=btn('Copy URL',()=>AppUICopyButton.copy(copy,url,{fallbackOnError:true}));wrap.append(field,copy);cell.append(wrap);ur.append(cell);body.append(ur);}}
    table.append(body);verification.append(table,node('p',a.all_enabled_profiles_passed?'All deployed endpoints passed.':'External OAuth acceptance pending or unavailable.','mcp-note'));
  }
  async function refreshVerification(){try{renderVerification(await api('profile_get'));}catch(e){tell(e.message);}}
  async function load(){
    if(busy)return;busy=true;controls();
    try{
      const [data,toolsRes]=await Promise.all([api('profile_get'),api('tools').catch(()=>({tools:[]}))]);
      for(const n of names)fields[n].value=(data.profiles[n]?.tools||[]).join('\n');
      catalogTools=(toolsRes?.tools||[]).filter(t=>{
        const id=t?.name||'';
        return id&&id!=='platform/mcp_server.rpc';
      });
      readOnlyTools=new Set(catalogTools.filter(t=>t?.annotations?.readOnlyHint===true).map(t=>t.name));
      if(pickerSummary)pickerSummary.className='mcp-note';
      loaded=true;renderVerification(data);invalidate('Saved profiles loaded.');renderToolPicker();
    }catch(e){
      const msg=e?.message||'Request failed';
      const hint=/owner|token|auth|401|403/i.test(msg)
        ? `Sign in to ${apiOrigin()} from the top bar, then click "Load saved profiles".`
        : `Check that ${apiOrigin()} is reachable, then click "Load saved profiles".`;
      if(verification){verification.replaceChildren(node('p',`Could not load MCP profiles from ${apiOrigin()}: ${msg}. ${hint}`,'mcp-error'));}
      if(pickerSummary){pickerSummary.textContent=`Failed to load profiles (${msg}). ${hint}`;pickerSummary.className='mcp-error';}
      if(pickerList){pickerList.replaceChildren();}
      tell(msg);
    }finally{busy=false;controls();}
  }
  function validate(silent=false){
    if(!loaded||busy)return;
    try{
      const config={};
      for(const n of names){
        const tools=[...new Set(fields[n].value.split(/\s+/).filter(Boolean))].sort();
        if(tools.length>2000||tools.some(t=>t.length>200||!/^[A-Za-z0-9_/-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(t)||t==='platform/mcp_server.rpc'))throw Error('Invalid or unavailable tool ID in '+n);
        const needsWrite=tools.some(t=>t.startsWith('platform/work_runner.')||(readOnlyTools.size>0&&!readOnlyTools.has(t)));
        config[n]=needsWrite?{tools,allow_writes:true}:{tools};
      }
      draft=JSON.stringify(config,null,2);
      output.textContent=draft;
      controls();
      tell(silent?'Selection updated. Click Save profiles to apply.':'Valid draft. Not applied to server.');
    }catch(e){invalidate(e.message);}
  }
  async function persist(){if(!draft||busy||!loaded)return;const snapshot=draft;if(!await AppUIDialog.confirmAsync('Save these exact read-only tool allowlists?'))return;if(snapshot!==draft)return;busy=true;controls();try{await api('profile_save',{profiles:JSON.parse(snapshot),confirm:true});invalidate('Profiles saved. OAuth and routing unchanged.');await refreshVerification();}catch(e){tell(e.message);}finally{busy=false;controls();}}
  function exportDraft(){if(!draft)return;const u=URL.createObjectURL(new Blob([draft],{type:'application/json'}));const a=node('a');a.href=u;a.download='endpoints-draft.json';a.click();URL.revokeObjectURL(u);}

  function mount(host){
    root=node('div',null,'mcp-main');
    root.append(node('h1','MCP Server'),node('p','Lets outside AI clients (ChatGPT, Claude, Kiro, others) use Pylon tools over MCP. Each endpoint has its own OAuth approval and its own list of exposed tools. The public endpoints run where Pylon is deployed with an HTTPS address (the Google VM).','mcp-note'),
      node('h2','Live connection verification'),node('p','Connect each URL in its corresponding client using OAuth. Gateway owner login is separate from OAuth approval.','mcp-note'));
    const pwBar=node('div',null,'mcp-url');
    pwBar.append(node('strong','OAuth approval password:'));
    const pwInput=document.createElement('input');
    pwInput.type='password';pwInput.readOnly=true;pwInput.placeholder='Click Reveal or Copy to fetch';
    pwInput.setAttribute('aria-label','OAuth owner approval password');
    let cachedOwnerPw='';
    const fetchOwnerPw=async()=>{
      const r=await api('owner_password_get');
      cachedOwnerPw=r.password||'';
      pwInput.value=cachedOwnerPw;
      return cachedOwnerPw;
    };
    const revealBtn=btn('Reveal',async()=>{
      if(pwInput.type==='text'){pwInput.type='password';revealBtn.textContent='Reveal';return;}
      try{
        const pw=await fetchOwnerPw();
        if(!pw){tell('No OAuth approval password configured yet. Click Rotate password to generate one.');return;}
        pwInput.type='text';revealBtn.textContent='Hide';tell('OAuth approval password loaded.');
      }catch(e){tell('Failed to fetch OAuth password: '+e.message);}
    });
    const copyPwBtn=btn('Copy',async()=>{
      try{
        const pw=cachedOwnerPw||await fetchOwnerPw();
        if(!pw){tell('No OAuth approval password configured yet. Click Rotate password to generate one.');return;}
        await AppUICore.copyText(pw);tell('Copied OAuth approval password.');
      }catch(e){tell('Failed to copy OAuth password: '+e.message);}
    });
    const rotatePwBtn=btn('Rotate password',async()=>{
      if(!await AppUIDialog.confirmAsync('Generate a new OAuth owner approval password? Existing authorized clients stay connected, and future OAuth approvals will require the new password.'))return;
      try{
        const r=await api('owner_password_rotate',{confirm:true});
        cachedOwnerPw=r.password||'';pwInput.value=cachedOwnerPw;pwInput.type='text';revealBtn.textContent='Hide';
        try{await AppUICore.copyText(cachedOwnerPw);tell('Rotated and copied new OAuth approval password.');}
        catch{tell('Rotated OAuth approval password.');}
      }catch(e){tell('Failed to rotate OAuth password: '+e.message);}
    });
    pwBar.append(pwInput,revealBtn,copyPwBtn,rotatePwBtn);
    verification=node('div','Loading…');verification.id='verification';verification.setAttribute('role','status');
    root.append(pwBar,btn('Refresh connection status',refreshVerification),verification);

    root.append(node('h2','Exposed tool selector'),node('p','Select which read-only tools each MCP endpoint exposes. Changes sync immediately with the allowlist below and take effect on Save without restarting the server.','mcp-note'));
    const picker=node('section',null,'mcp-picker');
    const tabBar=node('div',null,'mcp-tabs');
    for(const n of names){
      const tb=btn(`${labels[n]} (0)`,()=>{activeEndpoint=n;renderToolPicker();});
      tb.className='btn mcp-tab'+(n===activeEndpoint?' active':'');
      pickerTabs[n]=tb;tabBar.append(tb);
    }
    const toolbar=node('div',null,'mcp-bar');
    pickerSearch=document.createElement('input');
    pickerSearch.type='search';pickerSearch.placeholder='Filter tools by app, name, or description…';
    pickerSearch.className='mcp-search';
    pickerSearch.addEventListener('input',renderToolPicker);
    toolbar.append(
      pickerSearch,
      btn('Select visible',()=>selectVisible(true)),
      btn('Clear visible',()=>selectVisible(false)),
      btn('Minimal preset',()=>{setSelectedSet(activeEndpoint,new Set(MINIMAL_TOOLS));renderToolPicker();}),
      btn('Clear endpoint',()=>{setSelectedSet(activeEndpoint,new Set());renderToolPicker();}),
      btn('Test profile',async()=>{
        testOutput.textContent=`Running live MCP verification for ${labels[activeEndpoint]}…`;
        try{
          const r=await api('profile_verify',{profile:activeEndpoint});
          const lines=[`Profile: ${r.profile} (${r.passed?'PASSED':'FAILED'}) · ${r.tool_count} tools · ${r.read_only?'read-only':'writes enabled'}`,`Static URL: ${location.origin}${r.static_url}`,''].concat((r.checks||[]).map(c=>`${c.ok?'✓':'✗'} ${c.step} (${c.ms}ms): ${c.detail}`));
          testOutput.textContent=lines.join('\n');
        }catch(e){testOutput.textContent='Verification failed: '+e.message;}
      },true)
    );
    const urlBar=node('div',null,'mcp-url');
    urlBar.append(node('strong',isLocalOrigin()?'Static MCP URL:':'OAuth MCP URL:'));
    activeUrlInput=document.createElement('input');
    activeUrlInput.type='text';activeUrlInput.readOnly=true;activeUrlInput.value=primaryEndpointUrl(activeEndpoint);
    activeUrlInput.setAttribute('aria-label','Active MCP endpoint URL');
    urlBar.append(activeUrlInput,btn('Copy URL',async()=>{try{await AppUICore.copyText(activeUrlInput.value);tell('Copied '+activeUrlInput.value);}catch{activeUrlInput.select();tell('Press Ctrl+C to copy.');}}));
    pickerSummary=node('p','Loading tools…','mcp-note');
    const testOutput=node('pre','','appui-detail-pre');
    pickerList=node('div',null,'mcp-tool-picker');
    picker.append(tabBar,urlBar,toolbar,pickerSummary,testOutput,pickerList);
    root.append(picker);

    root.append(node('h2','Endpoint configuration'),node('p','Exact tool allowlists per LLM backend. Use the Static URL (Bearer token) for local/CLI clients or the OAuth URL for public OAuth clients.','mcp-note'));
    const grid=node('div',null,'mcp-grid');grid.id='profiles';
    for(const n of names){
      const panel=node('section',null,'mcp-panel');
      const label=node('label',labels[n]);label.htmlFor=n;
      const urlRow=node('div',null,'mcp-url');
      const uIn=document.createElement('input');uIn.type='text';uIn.readOnly=true;uIn.value=primaryEndpointUrl(n);
      uIn.setAttribute('aria-label',labels[n]+' MCP URL');
      urlRow.append(uIn,btn('Copy',async()=>{try{await AppUICore.copyText(uIn.value);tell('Copied '+uIn.value);}catch{uIn.select();tell('Press Ctrl+C to copy.');}}));
      const altLabel=isLocalOrigin()?'OAuth URL':'Static Bearer URL (CLI)';
      const oauthHint=node('div',`${altLabel}: ${secondaryEndpointUrl(n)}`,'mcp-note');oauthHint.style.fontSize='11px';oauthHint.style.marginBottom='6px';
      const field=node('textarea');field.id=n;field.placeholder='One exact tool ID per line';field.rows=5;
      field.addEventListener('input',()=>{invalidate('Draft changed.');if(n===activeEndpoint)renderToolPicker();else updatePickerBadges();});
      fields[n]=field;panel.append(label,urlRow,oauthHint,field);grid.append(panel);
    }
    root.append(grid);
    const bar=node('div',null,'mcp-bar');
    generate=btn('Validate draft',()=>validate(false));save=btn('Save profiles',persist,true);download=btn('Download JSON',exportDraft);
    bar.append(btn('Load saved profiles',load),generate,save,download);
    status=node('p','', 'mcp-note');status.id='status';status.setAttribute('role','status');
    output=node('pre','', 'appui-detail-pre');output.id='output';
    root.append(bar,status,output);host.append(root);controls();void load();
  }

  const style=node('style');style.textContent=`.mcp-main{padding:16px 20px;max-width:1100px;margin:auto}.mcp-main h2{font-size:var(--font-lg,16px);margin:20px 0 8px}.mcp-note{color:var(--text-muted);line-height:1.5}.mcp-error{color:var(--danger,#dc2626);font-weight:500;line-height:1.5}.mcp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px}.mcp-panel,.mcp-picker{border:1px solid var(--border);border-radius:var(--radius-md,8px);padding:12px;min-width:0;background:var(--bg-primary)}.mcp-panel label{display:block;font-weight:600;margin-bottom:4px}.mcp-panel textarea,.mcp-url input,.mcp-search{box-sizing:border-box;width:100%;min-width:0;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px);padding:8px;font:inherit}.mcp-search{flex:1 1 260px;width:auto}.mcp-panel textarea{font-family:var(--font-mono,monospace);resize:vertical}.mcp-url,.mcp-bar,.mcp-tabs{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}.mcp-url input{flex:1 1 250px}.mcp-tab.active{background:var(--accent,#2563eb);color:#fff;border-color:var(--accent,#2563eb)}.mcp-tool-picker{max-height:380px;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:4px}.mcp-app-group{border:1px solid var(--border);border-radius:var(--radius-sm,6px);padding:8px 10px}.mcp-app-head{display:flex;align-items:center;gap:8px;font-weight:600;cursor:pointer;margin-bottom:6px}.mcp-app-count{margin-left:auto;font-size:11px;color:var(--text-muted)}.mcp-tool-rows{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:4px 12px;padding-left:20px}.mcp-tool-row{display:flex;align-items:flex-start;gap:6px;cursor:pointer;padding:2px 0;font-size:12.5px}.mcp-tool-meta{display:flex;flex-direction:column;min-width:0}.mcp-tool-op{font-family:var(--font-mono,monospace);font-size:12px}.mcp-tool-desc{font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mcp-main th{text-align:left;color:var(--text-muted);padding:8px 6px}.mcp-main button:disabled{opacity:.5;cursor:default}.mcp-main pre:empty{display:none}`;document.head.append(style);
  window.AppUIReady.then(()=>{app=AppUI.createApp({id:'platform-mcp-server',title:'MCP Server',menu:{View:[{id:'refresh',label:'Refresh connection status'},{id:'reload',label:'Load saved profiles'}]},onAction:(_menu,id)=>{if(id==='refresh')void refreshVerification();if(id==='reload')void load();},content:{render:mount},statusbar:{}});}).catch(e=>{document.getElementById('app-content-body').textContent='AppUI failed to load: '+e.message;});
})();
