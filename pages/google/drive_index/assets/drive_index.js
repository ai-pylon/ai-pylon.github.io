(() => {
  'use strict';
  const APP = 'google/drive_index';
  const n=(tag,t,cl)=>{const e=document.createElement(tag); if(t!=null)e.textContent=t; if(cl)e.className=cl;return e;};
  const button=(title)=>{const b=n('button',title,'di-button'); b.type='button';return b;};
  const fmt=v=>Number(v||0).toLocaleString('ko-KR');
  const bytes=v=>v==null?'—':v<1024?fmt(v)+' B':v<1048576?(v/1024).toFixed(1)+' KiB':v<1073741824?(v/1048576).toFixed(1)+' MiB':(v/1073741824).toFixed(2)+' GiB';
  const date=t=>t?new Date(t*1000).toLocaleString():'아직 없음';
  const errors={owner_grant_required:'이 앱은 Pylon 소유자만 열 수 있습니다.', scope_outside_owned_my_drive:'Music2가 내 드라이브의 소유 폴더인지 확인하세요.', account_changed:'Drive 계정이 달라 작업을 중단했습니다.', invalid_fingerprint:'SHA-256 64자리와 정확한 바이트 수를 입력하세요.'};
  const call=async (op,args={})=>{
    const r=await AppUIApi.operation(APP,op,{shard:'music2',...args},{timeout:60000});
    if(!r?.ok)throw new Error(errors[r?.code]||r?.error||('요청 실패'+(r?.code?' ('+r.code+')':'')));
    return r;
  };
  function mount(host) {
    const section=n('section',null,'di-main');
    section.append(n('p','내 드라이브  /  시험 구역','di-eyebrow'),n('h1','Drive Index'),n('p','Music2의 파일 목록을 조회합니다. 원본, 파일 내용, Music 원장은 변경하지 않습니다.'));
    const panel=n('section',null,'di-panel'), controls=n('div',null,'di-controls');
    const reload=button('상태 새로고침'), sync=button('다음 묶음 색인'), phase=n('p','상태를 불러오는 중…','di-phase');
    controls.append(reload,sync); panel.append(n('h2','Music2'),phase,controls);
    const grid=n('div',null,'di-grid'), stamp=n('p',null,'di-muted'), notice=n('p',null,'di-muted');notice.setAttribute('role','status');
    panel.append(grid,stamp,notice);section.append(panel);
    const search=n('section',null,'di-panel'), form=n('form',null,'di-controls');
    const mode=n('select');mode.setAttribute('aria-label','검색 방식');
    [['search','파일명'],['duplicates','SHA-256 + 바이트']].forEach(([v,t])=>{const opt=n('option',t);opt.value=v;mode.append(opt);});
    const input=n('input');input.setAttribute('aria-label','파일 이름 또는 SHA-256');input.placeholder='예: album.json';input.required=true;
    const size=n('input');size.inputMode='numeric';size.placeholder='정확한 크기 (바이트)';size.setAttribute('aria-label','정확한 바이트 수');size.hidden=true;
    const submit=button('검색');submit.type='submit';form.append(mode,input,size,submit);
    const results=n('div',null,'di-results'), next=button('다음 결과');next.hidden=true;
    search.append(n('h2','파일 찾기'),form,results,next);section.append(search);
    host.append(section);
    let last=null, request=null, offset=null;
    function render(r) {
      last=r;
      const labels={not_started:'아직 시작하지 않음',snapshot:'폴더 목록 읽는 중',delta:r.last_verified_at>=r.snapshot_at&&r.last_verified_at?'변경 사항 확인 완료':'변경 사항 대조 중'};
      phase.textContent=labels[r.phase]||r.phase;
      grid.replaceChildren();
      [['검색 가능 파일',fmt(r.files)],['검색 가능 폴더',fmt(r.folders)],['색인된 파일 용량',bytes(r.logical_bytes)],['SHA-256 확인',fmt(r.hashed)]].forEach(([k,v])=>{
        const tile=n('div',null,'di-tile');tile.append(n('span',k),n('strong',v));grid.append(tile);
      });
      const staged=r.phase==='snapshot'?' · 수집 중 '+fmt(r.staged_entries)+'개 · 대기 폴더 '+fmt(r.pending_folders)+'개':'';
      stamp.textContent='마지막 변경 확인: '+date(r.last_verified_at)+staged;
    }
    async function action(run){
      reload.disabled=sync.disabled=true;
      try { await run(); } catch(e) { notice.textContent=e.message; }
      finally { reload.disabled=sync.disabled=false; }
    }
    reload.onclick=()=>void action(async()=>{render(await call('status'));notice.textContent='최신 상태를 불러왔습니다.';});
    sync.onclick=()=>void action(async()=>{
      notice.textContent='최대 4페이지의 메타데이터만 읽는 중…';
      const r=await call('sync',{max_pages:4,confirm:true});render(r);
      notice.textContent=r.sync_status==='caught_up'?'Drive 변경 사항까지 확인했습니다.':'이번 묶음을 저장했습니다. 다음 묶음은 이어서 처리할 수 있습니다.';
    });
    mode.onchange=()=>{
      const hashes=mode.value==='duplicates';
      size.hidden=!hashes;size.required=hashes;input.placeholder=hashes?'SHA-256 64자리':'예: album.json';
      input.maxLength=hashes?64:120;
    };
    async function find(first){
      if(!request)return;
      submit.disabled=next.disabled=true;
      const active=request;
      try{
        const r=await call(active.op,{...active.args,limit:30,offset:first?0:offset});
        if(request!==active)return;
        if(first)results.replaceChildren();
        for(const item of r.items){
          const line=n('div',null,'di-result');
          if(/^[A-Za-z0-9_-]{1,160}$/.test(item.id)){
            const a=n('a',item.name);
            a.href=(item.mime==='application/vnd.google-apps.folder'?'https://drive.google.com/drive/folders/':'https://drive.google.com/open?id=')+encodeURIComponent(item.id);
            a.target='_blank';a.rel='noopener noreferrer';line.append(a);
          }else line.append(n('span',item.name));
          line.append(n('span',bytes(item.bytes),'di-muted'));
          if(item.sha256) line.append(n('code',item.sha256,'di-hash'));
          results.append(line);
        }
        if(first&&!r.items.length)results.append(n('p',last?.phase==='snapshot'?'아직 공개된 색인에 결과가 없습니다. 초기 수집이 끝난 뒤 다시 확인하세요.':'일치하는 파일이 없습니다.'));
        offset=r.next_offset;next.hidden=offset==null;
      }catch(e){if(request!==active)return;results.replaceChildren(n('p',e.message));next.hidden=true;}
      finally{submit.disabled=next.disabled=false;}
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const value=input.value.trim(), b=size.value.trim();
      if(mode.value==='duplicates'&&(!/^[a-f0-9]{64}$/i.test(value)||!/^\d+$/.test(b)||!Number.isSafeInteger(Number(b)))){
        results.replaceChildren(n('p',errors.invalid_fingerprint));next.hidden=true;return;
      }
      request=mode.value==='search'?{op:'search',args:{q:value}}:{op:'duplicates',args:{sha256:value,bytes:Number(b)}};
      void find(true);
    };
    next.onclick=()=>void find(false);
    reload.click();
  }
  window.AppUIReady.then(()=>AppUI.createApp({id:'file-drive_index',title:'Drive Index',content:{render:mount},statusbar:{}}))
    .catch(()=>{document.getElementById('app-content-body').textContent='Drive Index 화면을 불러오지 못했습니다.';});
})();
