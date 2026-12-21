(() => {
  'use strict';
  const APP = 'platform/eventbus_manager';
  const n=(tag,t,cl)=>{const e=document.createElement(tag); if(t!=null)e.textContent=t; if(cl)e.className=cl; return e;};
  const button=(title,cl)=>{const b=n('button',title,'eb-button'+(cl?' '+cl:'')); b.type='button'; return b;};
  const fmt=v=>Number(v||0).toLocaleString('ko-KR');
  const when=t=>t?new Date(t*1000).toLocaleString():'—';
  const KIND={notify:'알림',channel:'채널',work_runner:'Work Runner'};
  const call=async(op,args={})=>{
    const r=await AppUIApi.operation(APP,op,args,{timeout:30000});
    if(!r?.ok&&!r?.errors)throw new Error(r?.error||'요청 실패');
    return r;
  };
  function describeMatch(m){
    const parts=['채널 '+m.channel];
    if(m.event&&m.event!=='*')parts.push('이벤트 '+m.event);
    if(m.min_severity)parts.push(m.min_severity+' 이상');
    if(m.needs_input===true)parts.push('입력 필요');
    if(m.needs_input===false)parts.push('입력 불필요');
    if(m.where)parts.push('조건 '+Object.entries(m.where).map(([k,v])=>k+'='+(Array.isArray(v)?v.join('|'):v)).join(', '));
    return parts.join(' · ');
  }
  function describeTarget(t){
    if(t.kind==='notify')return '알림 센터: '+(t.title||'{channel}: {event}')+(t.type?' ('+t.type+')':'')+(t.toast===false?' · 조용히':'');
    if(t.kind==='channel')return '채널 '+t.channel+(t.event?' / '+t.event:'');
    return 'Work Runner: '+t.app+'.'+t.op;
  }

  function mount(host){
    const main=n('section',null,'eb-main');
    main.append(n('p','플랫폼  /  이벤트 버스','eb-muted'),n('h1','Event Bus'),
      n('p','앱이 버스에 보낸 이벤트를 규칙(라우트)에 따라 알림 센터, 다른 채널(예: alerts → 브라우저 알림), 승인된 Work Runner 작업으로 보냅니다. 라우팅은 버스가 하고, 이 화면은 설정을 편집하고 확인합니다.','eb-muted'));
    const notice=n('p',null,'eb-muted');notice.setAttribute('role','status');
    // status
    const sp=n('section',null,'eb-panel'), grid=n('div',null,'eb-grid'), settingsErr=n('p',null,'eb-error');settingsErr.hidden=true;
    const refresh=button('새로고침');
    sp.append(n('h2','상태'),grid,settingsErr,n('div',null,'eb-controls'),notice);sp.querySelector('.eb-controls').append(refresh);
    // notification test: a real notification 5 s later (time to hide the tab / lock the phone)
    const np0=n('section',null,'eb-panel'), devInfo=n('ul',null,'eb-small'), testMsg=n('p',null,'eb-muted');testMsg.setAttribute('role','status');
    const testSev=n('select');testSev.setAttribute('aria-label','테스트 심각도');
    [['critical','심각 (critical)'],['error','오류 (error)'],['warning','경고 (warning)'],['info','정보 (info)']].forEach(([v,t])=>{const o=n('option',t);o.value=v;testSev.append(o);});
    const testBtn=button('🔔 테스트 알림 보내기 (5초 후)','eb-primary');
    const testCtl=n('div',null,'eb-controls');testCtl.append(testBtn,testSev);
    np0.append(n('h2','알림 테스트'),
      n('p','버튼을 누르고 5초 안에 다른 탭·앱으로 전환하거나 화면을 끄세요. 브라우저 팝업은 Pylon 탭이 보이지 않을 때만 뜹니다. 푸시를 켠 기기는 Pylon을 닫아도 받습니다.','eb-muted eb-small'),
      testCtl,devInfo,testMsg);
    async function loadDevice(){
      const level=(()=>{try{return localStorage.getItem('appui.notices.popup');}catch(e){return null;}})();
      const local=/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
      const perm=('Notification' in window)?Notification.permission:'지원 안 함';
      let push='지원 안 함';
      if(window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window){
        try{const reg=await navigator.serviceWorker.ready;push=(await reg.pushManager.getSubscription())?'켜짐':'꺼짐';}catch(e){push='확인 불가';}
      }
      const rows=[['알림 권한',perm==='granted'?'허용':perm==='denied'?'차단됨 (사이트 설정에서 허용)':perm==='default'?'아직 묻지 않음':perm],
        ['이 기기의 팝업 수준',level||(local?'끔 (기본값, 이 PC는 트레이 알림 사용)':'심각 (기본값)')],
        ['푸시 (Pylon을 닫아도)',push]];
      devInfo.replaceChildren(...rows.map(([k,v])=>n('li',k+': '+v)));
    }
    testBtn.onclick=()=>act(async()=>{
      testBtn.disabled=true;
      try{
        const r=await call('test_notification',{delay_s:5,severity:testSev.value,confirm:true});
        testMsg.textContent=r.scheduled_in_s+'초 후에 '+r.severity+' 알림을 보냅니다. 지금 다른 앱으로 전환하세요.';
        setTimeout(()=>{testMsg.textContent='보냈습니다. 팝업이 안 보였다면 위 기기 설정(권한·수준·푸시)을 확인하세요. 상태 표시줄의 🔔에서 바꿀 수 있습니다.';loadDevice();},6000);
      }finally{setTimeout(()=>{testBtn.disabled=false;},6000);}
    });
    // Work Runner job notifications: posted by work_runner itself, or by the editable work-runner-jobs route
    const jp=n('section',null,'eb-panel'), jobSel=n('select'), jobMsg=n('p',null,'eb-muted');
    jobSel.setAttribute('aria-label','작업 알림 방식');
    [['direct','Work Runner가 직접 보냄 (기본)'],['route','라우트로 보냄 (work-runner-jobs, 편집 가능)']].forEach(([v,t])=>{const o=n('option',t);o.value=v;jobSel.append(o);});
    const jobCtl=n('div',null,'eb-controls');jobCtl.append(jobSel);
    jp.append(n('h2','작업 알림'),
      n('p','Work Runner 작업마다 알림 센터에 하나의 알림이 생기고 진행에 따라 갱신됩니다. 라우트로 바꾸면 같은 알림을 버스 라우트가 만들며, 아래 라우트 목록에서 제목·수준·조건을 고칠 수 있습니다.','eb-muted eb-small'),
      jobCtl,jobMsg);
    async function loadJobs(){
      const r=await call('job_notifications',{});
      jobSel.value=r.mode;jobMsg.textContent=r.mode==='route'?'지금: 라우트가 보냄':'지금: Work Runner가 직접 보냄';
    }
    jobSel.onchange=()=>act(async()=>{
      const r=await call('job_notifications',{mode:jobSel.value,confirm:true});
      jobMsg.textContent=(r.mode==='route'?'라우트로 바꿨습니다.':'Work Runner 직접 방식으로 되돌렸습니다.')+(r.archived?' (이전 설정 보관)':'');
      await loadAll();
    });
    // routes
    const rp=n('section',null,'eb-panel'), list=n('div',null,'eb-routes'), addCtl=n('div',null,'eb-controls');
    const addBtn=button('새 라우트'), exSel=n('select');exSel.setAttribute('aria-label','예시 라우트');
    addCtl.append(addBtn,exSel);rp.append(n('h2','라우트'),addCtl,list);
    // editor + tester
    const two=n('div',null,'eb-two');
    const ep=n('section',null,'eb-panel'), editor=n('textarea');editor.setAttribute('aria-label','라우트 JSON');editor.spellcheck=false;
    const saveBtn=button('저장'), tryBtn=button('아래 테스트 이벤트로 시험'), editErr=n('div',null,'eb-error');
    const help=n('p','match: channel(글롭)·event·min_severity(debug…critical)·needs_input·where{필드: 값}. target.kind: notify{title,message,url,type,toast} · channel{channel,event} · work_runner{app,op,args, approved:true 필요}. 템플릿: {channel} {event} {severity} {data.필드}','eb-muted eb-small');
    const eCtl=n('div',null,'eb-controls');eCtl.append(saveBtn,tryBtn);
    ep.append(n('h2','라우트 편집'),help,editor,eCtl,editErr);
    const tp=n('section',null,'eb-panel'), tChan=n('input'), tEvent=n('input'), tData=n('textarea'), tBtn=button('어느 라우트가 받나?'), tOut=n('div');
    tChan.placeholder='채널 (예: jobs)';tChan.setAttribute('aria-label','채널');tEvent.placeholder='이벤트 (예: error)';tEvent.setAttribute('aria-label','이벤트');
    tData.value='{\n  "severity": "error",\n  "job_id": "wj_test"\n}';tData.style.minHeight='7rem';tData.setAttribute('aria-label','이벤트 데이터 JSON');
    const tCtl=n('div',null,'eb-controls');tCtl.append(tChan,tEvent);
    const tCtl2=n('div',null,'eb-controls');tCtl2.append(tBtn);
    tp.append(n('h2','테스트 (전달하지 않음)'),tCtl,tData,tCtl2,tOut);
    two.append(ep,tp);
    // activity
    const ap=n('section',null,'eb-panel'), recentBox=n('div'), outboxBox=n('div'), chanBox=n('div');
    ap.append(n('h2','최근 전달'),recentBox,n('h2','아웃박스 (재시도 대기 · 실패)'),outboxBox,n('h2','버스 채널'),chanBox);
    // notify noise rule (system/notify toast_rules): kept out of tray toasts and browser/phone popups, still stored
    const np=n('section',null,'eb-panel'), nSrc=n('textarea'), nIds=n('textarea'), nMsg=n('p',null,'eb-muted');
    nSrc.setAttribute('aria-label','조용한 출처');nIds.setAttribute('aria-label','조용한 ID 접두사');nSrc.style.minHeight=nIds.style.minHeight='5rem';
    const nSave=button('저장'), nReset=button('기본값으로');
    const nCtl=n('div',null,'eb-controls');nCtl.append(nSave,nReset);
    np.append(n('h2','알림 소음 규칙'),
      n('p','아래 출처와 ID 접두사의 알림은 알림 센터에 저장되지만 트레이 토스트, 브라우저 팝업, 휴대폰 푸시로는 띄우지 않습니다 (입력이 필요한 알림은 예외). 한 줄에 하나씩.','eb-muted eb-small'),
      n('label','출처 (source)'),nSrc,n('label','ID 접두사'),nIds,nCtl,nMsg);
    main.append(sp,np0,jp,rp,two,np,ap);host.append(main);
    const lines=t=>t.value.split('\n').map(x=>x.trim()).filter(Boolean);
    async function loadNoise(){
      const r=await AppUIApi.operation('system/notify','toast_rules',{},{timeout:30000});
      if(!r?.ok){nMsg.textContent='알림 앱에서 규칙을 읽지 못했습니다.';return;}
      nSrc.value=r.rules.quiet_sources.join('\n');nIds.value=r.rules.quiet_id_prefixes.join('\n');
      nMsg.textContent=r.saved?'저장된 설정 사용 중':'기본값 사용 중';
    }
    async function saveNoise(args){
      const r=await AppUIApi.operation('system/notify','toast_rules_set',{...args,confirm:true},{timeout:30000});
      if(!r?.ok)throw new Error(r?._error||r?.error||'저장 실패');
      await loadNoise();nMsg.textContent='저장했습니다 (이전 설정은 보관됨).';
    }
    nSave.onclick=()=>act(()=>saveNoise({rules:{quiet_sources:lines(nSrc),quiet_id_prefixes:lines(nIds)}}));
    nReset.onclick=()=>act(()=>saveNoise({reset:true}));

    let routes=[], examples=[];

    async function act(fn){try{await fn();}catch(e){notice.textContent=e.message;}}
    function table(head,rows){
      const t=n('table',null,'eb-table'), tr=n('tr');head.forEach(h=>tr.append(n('th',h)));t.append(tr);
      rows.forEach(r=>{const row=n('tr');r.forEach(c=>{const td=n('td');if(c instanceof Node)td.append(c);else td.textContent=c==null?'':String(c);row.append(td);});t.append(row);});
      return t;
    }
    async function loadStatus(){
      const s=await call('status');
      grid.replaceChildren();
      [['라우트',fmt(s.routes)],['사용 중',fmt(s.enabled)],['아웃박스 대기',fmt(s.outbox?.pending)],['실패',fmt(s.outbox?.failed)],['버스 채널',fmt(s.channels.length)]].forEach(([k,v])=>{
        const tile=n('div',null,'eb-tile');tile.append(n('span',k),n('strong',v));grid.append(tile);});
      settingsErr.hidden=!s.settings_error;settingsErr.textContent=s.settings_error?'설정 파일 오류: '+s.settings_error:'';
      chanBox.replaceChildren(s.channels.length?table(['채널','최근 번호','대기','유실','유휴(초)'],s.channels.map(c=>[c.name,c.cursor,c.pending,c.dropped,c.idle_s!=null?Math.round(c.idle_s):''])):n('p','아직 없음','eb-muted'));
    }
    function routeCard(r){
      const card=n('article',null,'eb-route');card.dataset.enabled=String(r.enabled!==false);
      const head=n('header'), chip=n('span',KIND[r.target.kind]||r.target.kind,'eb-chip');chip.dataset.kind=r.target.kind;
      const toggle=n('label',null,'eb-small'), box=n('input');box.type='checkbox';box.checked=r.enabled!==false;toggle.append(box,document.createTextNode(' 사용'));
      box.onchange=()=>act(async()=>{await call('set_enabled',{id:r.id,enabled:box.checked,confirm:true});notice.textContent=r.id+(box.checked?' 켬':' 끔');await loadAll();});
      const edit=button('편집'), del=button('삭제','eb-danger');
      edit.onclick=()=>{const {stats,...plain}=r;editor.value=JSON.stringify(plain,null,2);editor.focus();};
      del.onclick=()=>act(async()=>{if(!confirm(r.id+' 라우트를 삭제할까요? (이전 설정은 보관됩니다)'))return;await call('remove',{id:r.id,confirm:true});notice.textContent=r.id+' 삭제';await loadAll();});
      head.append(n('strong',r.id),chip,toggle,edit,del);
      card.append(head);
      if(r.description)card.append(n('span',r.description,'eb-muted'));
      card.append(n('span','받는 이벤트: '+describeMatch(r.match),'eb-small'),n('span','보내는 곳: '+describeTarget(r.target),'eb-small'));
      const st=r.stats||{};
      card.append(n('span','일치 '+fmt(st.matched)+' · 전달 '+fmt(st.delivered)+' · 실패 '+fmt(st.failed)+(st.last_error?' · 마지막 오류: '+st.last_error:'')+(st.last_at?' · '+when(st.last_at):''),'eb-muted eb-small'));
      return card;
    }
    async function loadRoutes(){
      const r=await call('routes');routes=r.routes;examples=r.examples||[];
      list.replaceChildren(...(routes.length?routes.map(routeCard):[n('p','라우트가 없습니다. “새 라우트”나 예시로 시작하세요.','eb-muted')]));
      exSel.replaceChildren(n('option','예시 불러오기…'));exSel.firstChild.value='';
      examples.forEach((e,i)=>{const o=n('option',e.id+' — '+e.description);o.value=String(i);exSel.append(o);});
    }
    async function loadActivity(){
      const [rec,ob]=await Promise.all([call('recent',{limit:50}),call('outbox',{limit:50})]);
      recentBox.replaceChildren(rec.deliveries.length?table(['시각','라우트','채널/이벤트','종류','결과','상세'],rec.deliveries.map(d=>[when(d.ts),d.route,d.channel?d.channel+' / '+d.event:'',KIND[d.kind]||d.kind,d.result,d.detail||''])):n('p','서버 시작 후 전달 없음','eb-muted'));
      if(!ob.rows.length){outboxBox.replaceChildren(n('p','비어 있음','eb-muted'));return;}
      outboxBox.replaceChildren(table(['#','라우트','상태','시도','다음','오류',''],ob.rows.map(r=>{
        const ctl=n('span');const retry=button('재시도'), drop=button('버리기','eb-danger');
        retry.onclick=()=>act(async()=>{await call('outbox.retry',{ids:[r.id],confirm:true});await loadAll();});
        drop.onclick=()=>act(async()=>{await call('outbox.drop',{ids:[r.id],confirm:true});await loadAll();});
        ctl.append(retry,drop);
        return [r.id,r.route,r.status,r.attempts,r.status==='pending'?when(r.next_at):'',r.last_error||'',ctl];
      })));
    }
    async function loadAll(){await Promise.all([loadStatus(),loadRoutes(),loadActivity(),loadNoise(),loadDevice(),loadJobs()]);}

    function parsed(){editErr.textContent='';try{return JSON.parse(editor.value);}catch(e){editErr.textContent='JSON 오류: '+e.message;return null;}}
    addBtn.onclick=()=>{editor.value=JSON.stringify({id:'new-route',enabled:true,description:'',match:{channel:'jobs',event:'error'},target:{kind:'notify',type:'error',title:'{channel}: {event}',message:'{data.job_id}'}},null,2);editor.focus();};
    exSel.onchange=()=>{const e=examples[Number(exSel.value)];if(e)editor.value=JSON.stringify(e,null,2);exSel.value='';};
    saveBtn.onclick=()=>act(async()=>{
      const route=parsed();if(!route)return;
      if(route.target?.kind==='work_runner'&&route.approved===true&&!confirm('Work Runner 작업을 자동으로 실행하는 라우트입니다. 승인할까요?'))return;
      const r=await call('save',{route,confirm:true});
      if(!r.ok){editErr.replaceChildren(...r.errors.map(x=>n('div',x)));return;}
      notice.textContent=route.id+' 저장'+(r.archived?' (이전 설정 보관: '+r.archived+')':'');await loadAll();
    });
    async function runTest(route){
      let data;try{data=JSON.parse(tData.value||'{}');}catch(e){tOut.replaceChildren(n('p','데이터 JSON 오류: '+e.message,'eb-error'));return;}
      const r=await call('test',{channel:tChan.value.trim(),event:tEvent.value.trim()||'message',data,...(route?{route}:{})});
      if(!r.ok){tOut.replaceChildren(...(r.errors||[r.error]).map(x=>n('p',x,'eb-error')));return;}
      tOut.replaceChildren(n('p','심각도: '+(r.severity||'없음')+' · 일치 '+r.matches.length+'개'+(route?' (저장 안 된 라우트로 시험)':''),'eb-muted'),
        ...r.matches.map(m=>{const pre=n('pre',m.route+' → '+(KIND[m.kind]||m.kind)+'\n'+JSON.stringify(m.delivery,null,2),'eb-pre');return pre;}));
    }
    tBtn.onclick=()=>act(()=>runTest(null));
    tryBtn.onclick=()=>act(async()=>{const route=parsed();if(route)await runTest(route);});
    refresh.onclick=()=>act(loadAll);
    act(loadAll);
  }
  window.AppUIReady.then(()=>AppUI.createApp({id:'platform-eventbus_manager',title:'Event Bus',content:{render:mount},statusbar:{}}))
    .catch(()=>{document.getElementById('app-content-body').textContent='Event Bus 화면을 불러오지 못했습니다.';});
})();
