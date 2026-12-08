(() => {
  'use strict';
  const APP = 'platform/work_queue';
  const TONES = {
    running: ['실행 중', 'live'], browser: ['브라우저 결과 대기', 'wait'],
    dependency: ['선행 작업 대기', 'sky'], queued: ['실행 대기', 'muted'],
    done: ['완료', 'done'], review: ['검토 필요', 'review'], cancelled: ['취소됨', 'muted']
  };
  const TYPES = {
    'music.bbc.edition_review.v1':'BBC 판본 검토',
    'music.bbc.preflight':'BBC 원본 검사',
    'web.source.review.v1':'공개 출처 검토',
    'drive.index.refresh':'Drive 색인 갱신',
    'system.check':'서버 연결 확인',
    'system.parallel_check':'병렬 처리 점검'
  };
  const STEPS = {
    prepared:'원본 확인', edition_source:'판본 출처 확인', source_receipt_ready:'근거 접수 완료',
    refresh:'색인 갱신', inspect:'색인 결과 확인', browser:'브라우저 검토',
    admit:'작업 접수', independent:'독립 검사', independent_a:'독립 검사 A',
    independent_b:'독립 검사 B', join:'결과 결합', complete:'검증 완료'
  };
  const REASONS = {
    external_review_blocked:'외부 출처 확인 불가', dependency_not_passed:'선행 작업 미완료',
    ambiguous_or_interrupted_result:'실행 결과를 추가로 확인해야 함', job_evidence_missing:'실행 기록 없음',
    submission_uncertain:'접수 여부를 확인해야 함', submission_rejected:'실행 접수 거절'
  };
  const el=(tag,value,cl)=>{
    const n=document.createElement(tag);
    if(value!=null)n.textContent=String(value);
    if(cl)n.className=cl;
    return n;
  };
  const button=(label,cl='wq-button')=>{const b=el('button',label,cl); b.type='button'; return b;};
  const date=(n)=>typeof n==='number'&&Number.isFinite(n)?new Date(n*1000).toLocaleString('ko-KR'):'—';
  const number=(x)=>Number(x).toLocaleString('ko-KR');
  const stepName=(k)=>STEPS[k]||(k.startsWith('original_preflight_')?'원본 검사 '+k.split('_').at(-1):k);
  function stepState(n, steps){
    if(n.status==='waiting_input')return 'browser';
    if(n.status==='submitted' && n.worker_status==='running')return 'running';
    if(n.status==='submitted'||n.status==='submitting')return 'queued';
    if(n.status==='pending')return (n.after||[]).some(id=>steps[id]?.status!=='passed')?'dependency':'queued';
    if(n.status==='passed')return 'done';
    if(n.status==='cancelled')return 'cancelled';
    return 'review';
  }
  function runState(r){
    if(r.state==='passed')return 'done';
    if(r.state==='cancelled')return 'cancelled';
    if(r.state==='review'||r.state==='failed')return 'review';
    const all=Object.values(r.steps||{}).map(s=>stepState(s,r.steps));
    return ['running','browser','queued','dependency','review'].find(x=>all.includes(x))||'queued';
  }
  function pill(s){const a=TONES[s]||TONES.queued; return el('span',a[0],'wq-pill wq-'+a[1]);}
  function sourceLink(u) {
    try {
      const x=new URL(u);
      if(x.protocol!=='https:'||x.username||x.password||x.search||x.hash)return null;
      const a=el('a','원본 출처 열기 ↗','wq-source');a.href=x.href;a.target='_blank';a.rel='noopener noreferrer';
      return a;
    } catch {return null;}
  }
  function match(r,q){
    const full=[r.workflow_type,r.id,TYPES[r.workflow_type]||'',...Object.values(r.steps||{}).map(s=>s.wait_for?.source_url||'')].join(' ').toLowerCase();
    return full.includes(q.toLowerCase());
  }
  function mount(host){
    const app=el('section',null,'wq');
    const header=el('header',null,'wq-header'), heads=el('div');
    heads.append(el('p','AI PYLON  /  작업 흐름','wq-kicker'),el('h1','Work Queue'),el('p','실행 중인 작업과 각 단계가 무엇을 기다리는지 확인합니다.','wq-lead'));
    const reload=button('새로고침'), stamp=el('span','불러오는 중…','wq-subtle');
    const actions=el('div',null,'wq-controls');actions.append(reload,stamp);header.append(heads,actions);
    const grid=el('nav',null,'wq-kpis');grid.setAttribute('aria-label','작업 상태 필터');
    const search=el('input');search.type='search';search.placeholder='작업 유형, ID 또는 출처 검색';search.setAttribute('aria-label','작업 검색');
    const total=el('span',null,'wq-subtle'),bar=el('div',null,'wq-query');bar.append(search,total);
    const notice=el('p',null,'wq-notice');notice.setAttribute('role','status');
    const cols=el('div',null,'wq-layout'),list=el('section',null,'wq-list'),detail=el('section',null,'wq-detail');
    list.setAttribute('aria-label','작업 목록');detail.setAttribute('aria-label','작업 단계 기록');
    cols.append(list,detail);app.append(header,grid,bar,notice,cols);host.append(app);
    let rows=[],selected=null,filter='all',busy=false,hasRead=false,knownTotal=0;
    const filters=[['all','전체'],...Object.entries(TONES).map(([s,[label]])=>[s,label])];
    function paint(){
      const available=rows.filter(r=>match(r,search.value.trim()));
      grid.replaceChildren();
      for(const [s,name] of filters){
        const count=available.filter(r=>s==='all'||runState(r)===s).length;
        const b=button(name,'wq-kpi'+(s===filter?' is-selected':''));
        b.setAttribute('aria-pressed',String(s===filter));b.append(el('strong',number(count)));
        b.onclick=()=>{filter=s;paint();};
        grid.append(b);
      }
      const now=available.filter(r=>filter==='all'||runState(r)===filter);
      total.textContent=hasRead?('표시 '+number(now.length)+'건 · 저장 '+number(knownTotal)+'건'):'';
      if(!now.some(r=>r.id===selected))selected=now[0]?.id??null;
      list.replaceChildren();
      if(!now.length)list.append(el('p',hasRead?'이 조건에 맞는 작업이 없어요.':'작업을 불러오는 중…','wq-empty'));
      for(const r of now){
        const b=button('', 'wq-row'+(r.id===selected?' is-selected':''));
        b.setAttribute('aria-label',(TYPES[r.workflow_type]||r.workflow_type)+' 상세');
        b.setAttribute('aria-pressed',String(r.id===selected));
        const l=el('span',null,'wq-row-title');
        l.append(el('strong',TYPES[r.workflow_type]||r.workflow_type),el('small',date(r.created_at)+' · '+r.id.slice(0,8)));
        b.append(l,pill(runState(r)));
        b.onclick=()=>{selected=r.id;paint(); if(window.matchMedia('(max-width: 760px)').matches) detail.scrollIntoView({block:'nearest'});};
        list.append(b);
      }
      renderDetail(now.find(r=>r.id===selected));
    }
    function renderDetail(r){
      detail.replaceChildren();
      if(!r){detail.append(el('p','작업을 선택하면 단계별 기록이 여기에 표시돼요.','wq-empty'));return;}
      const dhead=el('div',null,'wq-detail-head');
      dhead.append(el('div',TYPES[r.workflow_type]||r.workflow_type,'wq-detail-title'),pill(runState(r)));
      detail.append(dhead,el('code',r.id,'wq-id'),el('p','접수 '+date(r.created_at)+(r.finished_at?' · 종료 '+date(r.finished_at):'')+' · 동시 실행 한도 '+r.max_parallel,'wq-subtle'));
      const log=el('ol',null,'wq-steps');
      // Stable topological order: independent steps stay next to each other.
      const entries=Object.entries(r.steps||{}), done=new Set(), ordered=[];
      while(ordered.length<entries.length){
        const next=entries.filter(([k,n])=>!done.has(k)&&(n.after||[]).every(s=>done.has(s)));
        if(!next.length){ordered.push(...entries.filter(([k])=>!done.has(k)));break;}
        for(const [k,n] of next){done.add(k);ordered.push([k,n]);}
      }
      for(const [k,n] of ordered){
        const li=el('li',null,'wq-step'), top=el('div',null,'wq-step-head');
        top.append(el('strong',stepName(k)),pill(stepState(n,r.steps)));li.append(top);
        li.append(el('p',n.after?.length?'선행: '+n.after.map(stepName).join(', '):'독립 실행','wq-subtle'));
        const wait=n.wait_for, receipt=n.external_receipt;
        if(n.waiting_at)li.append(el('p','외부 결과 요청 '+date(n.waiting_at),'wq-subtle'));
        if(n.received_at)li.append(el('p','결과 접수 '+date(n.received_at),'wq-subtle'));
        if(n.started_at||n.completed_at)li.append(el('p','시작 '+date(n.started_at)+(n.completed_at?' · 종료 '+date(n.completed_at):''),'wq-subtle'));
        if(n.reason)li.append(el('p',REASONS[n.reason]||n.reason,'wq-step-reason'));
        if(receipt?.evidence_ref)li.append(el('code',receipt.evidence_ref,'wq-id'));
        if(wait?.source_url){const a=sourceLink(wait.source_url);if(a)li.append(a);}
        log.append(li);
      }
      detail.append(log);
    }
    async function refresh(){
      if(busy)return;
      busy=true;reload.disabled=true;
      try{
        const x=await AppUIApi.operation(APP,'dashboard',{}, {timeout:15000});
        if(!x?.ok)throw new Error(x?.code==='owner_dashboard_required'?'Pylon 소유자로 로그인해야 작업 상태를 볼 수 있어요.':'Work Queue 상태를 불러오지 못했어요.');
        rows=x.workflows||[];knownTotal=x.total??rows.length;hasRead=true;
        stamp.textContent='갱신 '+new Date().toLocaleTimeString('ko-KR');notice.textContent='';paint();
      }catch(e){
        stamp.textContent=hasRead?'마지막 조회 결과':'연결 확인';
        notice.textContent=e?.status===401||e?.status===403?'Pylon에 로그인한 뒤 다시 열어 주세요.':(e?.message||'상태를 불러오지 못했어요.');
        if(!hasRead){list.replaceChildren(el('p','연결 후 새로고침을 눌러 주세요.','wq-empty'));}
      }finally{busy=false;reload.disabled=false;}
    }
    search.oninput=paint;
    reload.onclick=refresh;
    paint();void refresh();
    const timer=setInterval(()=>{if(app.isConnected&&!document.hidden)void refresh();},5000);
    window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
  }
  window.AppUIReady.then(()=>AppUI.createApp({id:'platform-work_queue',title:'Work Queue',content:{render:mount},statusbar:{}}))
    .catch(()=>{document.getElementById('app-content-body').textContent='Work Queue 화면을 불러오지 못했습니다.';});
})();
