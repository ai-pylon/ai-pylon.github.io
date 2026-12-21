(() => {
  'use strict';
  const APP = 'google/drive_dupes';
  const n=(tag,t,cl)=>{const e=document.createElement(tag); if(t!=null)e.textContent=t; if(cl)e.className=cl; return e;};
  const button=(title,cl)=>{const b=n('button',title,'dd-button'+(cl?' '+cl:'')); b.type='button'; return b;};
  const fmt=v=>Number(v||0).toLocaleString('ko-KR');
  const bytes=v=>v==null?'—':v<1024?fmt(v)+' B':v<1048576?(v/1024).toFixed(1)+' KiB':v<1073741824?(v/1048576).toFixed(1)+' MiB':(v/1073741824).toFixed(2)+' GiB';
  const when=t=>t?new Date(t*1000).toLocaleString():'아직 없음';
  const errors={owner_grant_required:'이 앱은 Pylon 소유자만 사용할 수 있습니다.',drive_provider_unavailable:'Google Drive 앱에 연결할 수 없습니다.',
    drive_read_failed:'Drive 목록을 읽지 못했습니다. Google Auth 연결을 확인하세요.',nothing_to_trash:'삭제 가능한 사본이 없습니다. 모두 체크한 그룹에서는 남길 사본 하나를 체크 해제하세요.'};
  const reasons={not_in_duplicate_group:'중복 그룹에 없음',would_trash_every_copy:'모든 사본을 지울 수 없음',changed_on_drive_rescan:'Drive에서 바뀜 — 다시 스캔하세요',
    kept_copy_not_confirmed_rescan:'남길 사본을 확인하지 못함 — 다시 스캔하세요',drive_trash_failed:'휴지통 이동 실패',drive_restore_failed:'복원 실패',not_trashed_by_this_app:'이 앱이 지운 파일 아님'};
  const call=async(op,args={},timeout=120000)=>{
    const r=await AppUIApi.operation(APP,op,args,{timeout});
    if(!r?.ok&&r?.code!=='confirmation_required')throw new Error(errors[r?.code]||r?.error||('요청 실패'+(r?.code?' ('+r.code+')':'')));
    return r;
  };
  const link=(id,name)=>{const a=n('a',name);a.href='https://drive.google.com/open?id='+encodeURIComponent(id);a.target='_blank';a.rel='noopener noreferrer';return a;};
  const confirmAction=(message,options)=>{
    const body=n('pre',message,'dd-confirm');
    return window.AppUIDialog?.confirmAsync?AppUIDialog.confirmAsync(body,options):Promise.resolve(window.confirm(message));
  };
  const leftPane=n('div',null,'dd-sidebar'),rightPane=n('div',null,'dd-sidebar');

  function mount(host){
    let workspace=null;
    const main=n('section',null,'dd-main');
    main.append(n('p','Google Drive  /  내가 소유한 파일','dd-eyebrow'),n('h1','Drive Duplicates'),
      n('p','내용이 똑같은 파일(체크섬 + 크기)을 찾습니다. 파일을 내려받지 않고 메타데이터만 읽습니다. 선택한 사본은 Drive 휴지통으로만 옮기며, 이 화면에서 되돌릴 수 있습니다.'));
    // status + scan
    const top=n('section',null,'dd-panel'), grid=n('div',null,'dd-grid'), stamp=n('p',null,'dd-muted'), notice=n('p',null,'dd-muted');
    notice.setAttribute('role','status');
    const ctl=n('div',null,'dd-controls'), scanBtn=button('전체 스캔'), refresh=button('새로고침');
    const updateBtn=button('Incremental update');
    ctl.append(updateBtn,scanBtn,refresh);top.append(n('h2','상태'),grid,stamp,ctl,notice);main.append(top);
    // whole-folder duplicates (read-only: open the folders on Drive to compare)
    const fp=n('section',null,'dd-panel'), fform=n('form',null,'dd-controls');
    const fq=n('input');fq.placeholder='폴더 이름 키워드 (예: Beethoven Davis)';fq.setAttribute('aria-label','폴더 이름 필터');
    const fmin=n('select');fmin.setAttribute('aria-label','폴더 최소 크기');
    [[1,'모든 크기'],[104857600,'100 MiB 이상'],[1073741824,'1 GiB 이상'],[10737418240,'10 GiB 이상']].forEach(([v,t])=>{const o=n('option',t);o.value=v;fmin.append(o);});
    const fpath=n('input');fpath.placeholder='경로 키워드 (예: Music Classical)';fpath.setAttribute('aria-label','폴더 경로 필터');
    const fapply=button('보기');fapply.type='submit';fform.append(fq,fpath,fmin,fapply);
    const fsum=n('p',null,'dd-muted'), flist=n('div',null,'dd-groups'), fmore=button('더 보기');fmore.hidden=true;
    // selection: tick folders one by one, or every loaded folder under the path filter, then trash them together
    const fsel=n('div',null,'dd-controls'), fall=button('모두 불러오기'), fpick=button('필터 경로의 폴더 선택'), fclear=button('선택 해제');
    fpick.title='현재 입력한 필터를 적용한 뒤 불러온 그룹에서 경로가 맞는 폴더를 선택합니다. 그룹의 모든 폴더가 맞으면 모두 체크합니다.';
    const frecommend=n('input');frecommend.type='checkbox';
    const frecommendLabel=n('label',null,'dd-checkbox-label');
    frecommendLabel.title='불러온 완전한 그룹에서 남김 추천 폴더는 남기고 나머지를 체크합니다. 삭제하지는 않습니다.';
    frecommendLabel.append(frecommend,n('span','남김 추천 이외 체크'));
    fsel.append(fall,fpick,fclear,frecommendLabel);
    const fbar=n('div',null,'dd-controls dd-bar'), fselInfo=n('span','선택 없음'), ftrash=button('선택한 폴더를 휴지통으로','dd-danger'), ftrashOther=button('선택 이외를 휴지통으로','dd-danger');ftrash.disabled=ftrashOther.disabled=true;
    ftrashOther.title='선택한 폴더를 남기고, 그 그룹에서 선택하지 않은 사본만 휴지통으로 옮깁니다. 선택 없는 그룹은 그대로 둡니다.';
    const fprog=n('p',null,'dd-progress');fprog.setAttribute('role','status');
    fbar.append(fselInfo,ftrash,ftrashOther);
    fp.append(n('h2','중복 폴더'),
      n('p','안의 파일과 하위 폴더 구조가 모두 같은 폴더들입니다(이름은 무시). 부모 폴더까지 같으면 가장 위의 폴더만 보여 줍니다. 아래 파일 그룹의 사본 대부분이 이런 폴더 안에 있습니다.','dd-muted'),
      fform,fsel,fsum,flist,fmore,fbar,fprog);
    main.append(fp);
    // folders whose files all exist in a larger folder (not identical, so not in the list above)
    const sp=n('section',null,'dd-panel'), sform=n('form',null,'dd-controls'), sq=n('input'), spath=n('input'), smin=n('select'), sapply=button('보기');
    sq.placeholder='폴더 이름 키워드';sq.maxLength=200;sq.setAttribute('aria-label','포함된 폴더 이름 필터');
    spath.placeholder='경로 키워드 (예: Music raw)';spath.maxLength=200;spath.setAttribute('aria-label','포함된 폴더 경로 필터');
    smin.setAttribute('aria-label','포함된 폴더 최소 크기');
    [[1,'모든 크기'],[104857600,'100 MiB 이상'],[1073741824,'1 GiB 이상'],[10737418240,'10 GiB 이상']].forEach(([v,t])=>{const o=n('option',t);o.value=v;smin.append(o);});
    sapply.type='submit';sform.append(sq,spath,smin,sapply);
    const ssum=n('p',null,'dd-muted'), slist=n('div',null,'dd-groups'), smore=button('더 보기'), sprog=n('p',null,'dd-progress');smore.hidden=true;sprog.setAttribute('role','status');
    const ssel=n('div',null,'dd-controls'), sall=button('포함 폴더 전부 불러오기'), spickAll=button('불러온 폴더 모두 체크'), sclear=button('체크 해제');
    spickAll.title='현재 불러온 목록의 폴더를 모두 체크합니다. 체크한 폴더만 휴지통으로 옮겨지며, 안에 든 파일은 모두 오른쪽에 적힌 “남길 폴더”에도 있습니다.';
    ssel.append(sall,spickAll,sclear);
    const sbar=n('div',null,'dd-controls dd-bar'), sselInfo=n('span','체크 없음'), strash=button('체크한 폴더를 휴지통으로','dd-danger'), sstop=button('중지');
    strash.disabled=true;sstop.hidden=true;sbar.append(sselInfo,strash,sstop);
    sp.append(n('h2','지워도 되는 폴더 (다른 폴더에 전부 들어 있음)'),
      n('p','각 카드의 폴더 안 파일(체크섬 + 크기)이 전부 “남길 폴더” 안에도 있습니다. 이름과 구조가 달라 위의 중복 폴더에는 나오지 않습니다. 체크한 폴더만 휴지통으로 옮기며, 옮기기 전에 두 폴더를 Drive에서 다시 읽어 확인하고 되돌릴 수 있습니다. 필터는 오른쪽 “다른 폴더에 포함된 폴더”에서 지정하며, 필터에 맞는 폴더는 자동으로 체크됩니다.','dd-muted'),
      ssel,ssum,slist,smore,sbar,sprog);
    main.append(sp);
    let soffset=null, sfilter={}, srequest=0, sgroups=[], sworking=false, sstopping=false;
    const spicked=new Map();   // folder id -> {g, cb, keepSel}
    const sCap=3000;
    function updateSubsetSel(){
      let total=0;spicked.forEach(v=>total+=v.g.bytes||0);
      sselInfo.textContent=spicked.size?fmt(spicked.size)+'개 폴더 체크 · '+bytes(total):'체크 없음';
      strash.disabled=!spicked.size||sworking;sclear.disabled=!spicked.size||sworking;
      spickAll.disabled=!sgroups.length||sworking;sall.disabled=soffset==null||sworking;workspace?.selectionChanged();
    }
    async function loadSubsets(first,limit=25){
      const request=++srequest;
      if(first){
        sfilter={match:matchMode.value,min_bytes:Number(smin.value)||1,...(sq.value.trim()?{q:sq.value.trim()}:{}),...(pathFilter(spath.value)?{path:pathFilter(spath.value)}:{})};
        slist.replaceChildren();soffset=null;sgroups=[];

      }
      smore.disabled=sapply.disabled=true;
      try{
        const r=await call('subset_groups',{...sfilter,limit,offset:first?0:soffset});
        if(request!==srequest)return false;
        ssum.textContent=fmt(r.total_groups)+'개 폴더 · '+bytes(r.total_bytes);
        if(first&&!r.groups.length)slist.append(n('p','다른 폴더에 전부 들어 있는 폴더가 없습니다.','dd-muted'));
        const auto=autoCheck.checked&&Boolean(sfilter.q||sfilter.path);
        r.groups.forEach(g=>{sgroups.push(g);slist.append(subsetCard(g,auto));});
        soffset=r.next_offset;smore.hidden=soffset==null;updateSubsetSel();
        return true;
      }catch(e){if(request===srequest)sprog.textContent=e.message;return false;}
      finally{if(request===srequest){smore.disabled=sapply.disabled=false;updateSubsetSel();}}
    }
    async function loadAllSubsets(){
      sall.disabled=true;
      while(soffset!=null&&sgroups.length<sCap){sprog.textContent='⏳ 불러오는 중… '+fmt(sgroups.length);if(!await loadSubsets(false,100))return;}
      sprog.textContent=soffset!=null?'한 번에 '+fmt(sCap)+'개까지 불러옵니다. 필터로 범위를 좁혀 보세요.':'';
    }
    const dispPath=c=>'내 드라이브/'+(c.path?c.path+'/':'')+(c.name||'');
    function subsetCard(g,auto){
      const card=n('article',null,'dd-group'), head=n('header'), t=g.folder;g._box=card;
      const cb=n('input');cb.type='checkbox';cb.setAttribute('aria-label',(t.name||'')+' 체크');cb.dataset.subset=t.id;
      head.append(cb,link(t.id,t.name||'(이름 없음)'),n('span',fmt(g.files)+'개 파일 · '+bytes(g.bytes),'dd-muted'));
      const mine=n('div',null,'dd-copy'), where=n('div',null,'dd-copy'), keepSel=n('select');keepSel.setAttribute('aria-label','남길 폴더');
      mine.append(n('span','지울 폴더'),n('span',dispPath(t),'dd-path'));
      g.containers.forEach(c=>{const o=n('option',dispPath(c));o.value=c.id;keepSel.append(o);});
      keepSel.disabled=g.containers.length<2;
      if(g.keep&&g.containers.some(c=>c.id===g.keep))keepSel.value=g.keep;
      const previous=spicked.get(t.id)?.keepSel.value;if(previous&&g.containers.some(c=>c.id===previous))keepSel.value=previous;
      const selection={g,cb,keepSel};g._selection=selection;keepSel.onchange=()=>workspace?.selectionChanged();
      workspace?.groupActions('subsets',g,head);
      where.append(n('span','남길 폴더'),keepSel);
      const sync=()=>{if(sworking){cb.checked=spicked.has(t.id);return;}cb.checked?spicked.set(t.id,{g,cb,keepSel}):spicked.delete(t.id);updateSubsetSel();};
      cb.checked=spicked.has(t.id)||auto;cb.onchange=sync;
      card.append(head,mine,where);
      if(cb.checked)sync();
      return card;
    }
    async function trashSubsets(){
      const items=[...spicked.values()];
      if(!items.length||sworking)return;
      const ids=new Set(items.map(v=>v.g.key)), plan=[], skipped=[];
      items.forEach(v=>{
        // the kept folder must not itself be on the trash list
        const keep=ids.has(v.keepSel.value)?v.g.containers.find(c=>!ids.has(c.id))?.id:v.keepSel.value;
        keep?plan.push({v,keep}):skipped.push(v);
      });
      if(!plan.length){sprog.textContent='남길 폴더가 모두 체크 대상이라 옮길 수 없습니다. 남길 폴더의 체크를 해제하세요.';return;}
      const total=plan.reduce((s,p)=>s+(p.v.g.bytes||0),0), sample=plan.slice(0,8).map(p=>'· '+dispPath(p.v.g.folder)).join('\n');
      if(!await confirmAction(fmt(plan.length)+'개 폴더('+bytes(total)+')를 안의 파일과 함께 Drive 휴지통으로 옮깁니다:\n'+sample+(plan.length>8?'\n… 외 '+fmt(plan.length-8)+'개':'')+
        (skipped.length?'\n\n남길 폴더가 없어 건너뜀: '+fmt(skipped.length)+'개':'')+'\n\n각 폴더마다 남길 폴더와 파일을 Drive에서 다시 읽어 확인한 뒤 옮기고, 달라졌으면 그 폴더는 건너뜁니다. 계속할까요?'))return;
      sworking=true;sstopping=false;sstop.disabled=false;sstop.hidden=false;updateSubsetSel();
      let done=0,freed=0;const failed=[];
      try{
        for(let i=0;i<plan.length;i++){
          if(sstopping)break;
          const {v,keep}=plan[i], t=v.g.folder;
          sprog.textContent='⏳ '+fmt(i+1)+' / '+fmt(plan.length)+' 확인 후 이동 중… '+t.name;
          try{
            const r=await call('trash_subset_folder',{folder_id:t.id,keep_id:keep,confirm:true},600000);
            if(!r.ok)throw new Error(r.code||'실패');
            done++;freed+=r.bytes_freed||0;spicked.delete(t.id);workspace?.discardUndo();
          }catch(e){failed.push(t.name+': '+e.message);}
        }
      }finally{sworking=false;sstop.hidden=true;}
      sprog.textContent=fmt(done)+'개 폴더를 휴지통으로 옮겼습니다('+bytes(freed)+').'+(failed.length?' 건너뜀/실패 '+fmt(failed.length)+'개 — '+failed.slice(0,3).join(' / '):'')+(sstopping?' (중지됨)':'');
      void Promise.all([status(),loadFolders(true),loadGroups(true),loadHistory(),loadSubsets(true)]);
    }
    sform.onsubmit=e=>{e.preventDefault();void loadSubsets(true);};
    smore.onclick=()=>void loadSubsets(false);
    sall.onclick=()=>void loadAllSubsets();
    spickAll.onclick=()=>{slist.querySelectorAll('input[data-subset]').forEach(cb=>{if(!cb.checked){cb.checked=true;cb.dispatchEvent(new Event('change'));}});};
    sclear.onclick=()=>{spicked.forEach(v=>{v.cb.checked=false;});spicked.clear();updateSubsetSel();};
    strash.onclick=()=>void trashSubsets();
    sstop.onclick=()=>{sstopping=true;sstop.disabled=true;};
    // groups
    const gp=n('section',null,'dd-panel'), form=n('form',null,'dd-controls');
    const q=n('input');q.placeholder='파일 이름 키워드 (예: CD1 flac)';q.setAttribute('aria-label','파일 이름 필터');
    const filePath=n('input');filePath.placeholder='파일 경로 키워드';filePath.setAttribute('aria-label','파일 경로 필터');
    const min=n('select');min.setAttribute('aria-label','최소 크기');
    [[1,'모든 크기'],[1048576,'1 MiB 이상'],[10485760,'10 MiB 이상'],[104857600,'100 MiB 이상']].forEach(([v,t])=>{const o=n('option',t);o.value=v;min.append(o);});
    const apply=button('보기');apply.type='submit';form.append(q,filePath,min,apply);
    const list=n('div',null,'dd-groups'), more=button('더 보기');more.hidden=true;
    const bar=n('div',null,'dd-controls dd-bar'), selInfo=n('span','선택 없음'), trashBtn=button('선택한 사본을 휴지통으로','dd-danger');trashBtn.disabled=true;
    bar.append(selInfo,trashBtn);
      gp.append(n('h2','중복 그룹'),n('p','각 그룹에서 남길 사본 하나를 추천합니다(“사본”·“(1)” 이름이 아닌 것, 가장 오래된 것, 짧은 경로 순). 체크할 파일은 직접 선택하세요. 필터를 바꿔도 선택은 유지됩니다.','dd-muted'),form,list,more,bar);
    main.append(gp);
    // history
    const hp=n('section',null,'dd-panel'), hist=n('div',null,'dd-history');hp.append(n('h2','최근 작업'),hist);main.append(hp);
    host.append(main);
    const selectionTools=n('div',null,'dd-controls'), saveSelection=button('선택 목록 저장'), restoreSelection=button('선택 목록 복원');
    const selectionFile=n('input');selectionFile.type='file';selectionFile.accept='application/json,.json';selectionFile.hidden=true;
    selectionTools.append(saveSelection,restoreSelection,selectionFile);
    top.append(selectionTools,n('p','폴더와 파일은 별도 선택입니다. 체크는 휴지통 이동 대상이며, 모두 체크된 그룹은 마지막 사본을 남길 때까지 제외됩니다.','dd-muted'));
    const preferences=n('details'), preferenceBody=n('div',null,'dd-preferences');
    preferences.append(n('summary','남길 경로 우선순위로 폴더 체크'));
    const keepPaths=n('textarea');keepPaths.rows=3;keepPaths.setAttribute('aria-label','우선 남길 경로');
    keepPaths.placeholder='예: Music/Classical\nMusic/Boxset_Artists';
    const applyKeepPaths=button('우선 경로를 남기고 나머지 체크');
    preferenceBody.append(n('p','한 줄에 경로 하나씩, 위에서부터 우선합니다. 경로 안에 후보가 하나일 때만 그 폴더를 남기고 같은 그룹의 나머지를 체크합니다. 후보가 여러 개면 직접 비교하도록 그대로 둡니다.','dd-muted'),keepPaths,applyKeepPaths);
    preferences.append(preferenceBody);fsel.after(preferences);
    const stagingPaths=n('textarea');
    stagingPaths.rows=2;
    stagingPaths.value='Music/raw\nMusic/Music_ToSort';
    stagingPaths.setAttribute('aria-label','Staging folder paths');
    const libraryPaths=n('textarea');
    libraryPaths.rows=3;
    libraryPaths.value='Music/Classical\nMusic/Boxset_Artists\nMusic/Boxset_bulk';
    libraryPaths.setAttribute('aria-label','Organized library paths');
    const suggestions=n('details',null,'dd-staging-suggestions');
    const suggestionRefresh=button('Refresh suggestions');
    const suggestionStatus=n('p',null,'dd-muted');
    suggestionStatus.setAttribute('role','status');
    const suggestionRows=n('div');
    const suggestionActions=n('div',null,'dd-controls');
    const checkSuggestions=button('Select all suggestions');
    const trashSuggestions=button('Move selected suggestions to Trash','dd-danger');
    const suggestionResult=n('div',null,'dd-muted');
    suggestionResult.setAttribute('role','status');
    suggestionActions.append(suggestionRefresh,checkSuggestions,trashSuggestions);
    suggestions.append(n('summary','Music cleanup suggestions'),suggestionActions,suggestionStatus,suggestionRows,suggestionResult);
    trashSuggestions.disabled=checkSuggestions.disabled=true;
    fp.insertBefore(suggestions,fform);
    const previewCleanup=button('Preview staging cleanup');
    const cleanupStatus=n('p',null,'dd-muted');
    cleanupStatus.setAttribute('role','status');
    const cleanupTools=n('details');
    cleanupTools.append(n('summary','Music staging cleanup'));
    const cleanupBody=n('div',null,'dd-preferences');
    const stagingLabel=n('label','Staging folder paths');stagingLabel.append(stagingPaths);
    const libraryLabel=n('label','Organized library paths');libraryLabel.append(libraryPaths);
    cleanupBody.append(n('p','Use one path per line. Review loaded exact folder matches with one library keeper.','dd-muted'),stagingLabel,libraryLabel,previewCleanup,cleanupStatus);
    cleanupTools.append(cleanupBody);
    const matchMode=n('select');matchMode.setAttribute('aria-label','키워드 일치 방식');
    [['all','모두 포함 (AND)'],['any','하나라도 포함 (OR)']].forEach(([value,title])=>{const option=n('option',title);option.value=value;matchMode.append(option);});
    [fq,fpath,q,filePath].forEach(input=>input.maxLength=200);
    const autoCheck=n('input');autoCheck.type='checkbox';autoCheck.checked=true;
    const autoCheckLabel=n('label',null,'dd-checkbox-label');
    autoCheckLabel.title='필터에 맞는 사본(폴더/파일)을 자동으로 체크합니다. 그룹의 모든 사본이 필터에 맞으면 어느 것을 남길지 알 수 없으므로 체크하지 않습니다. 삭제하지는 않습니다.';
    autoCheckLabel.append(autoCheck,n('span','필터에 맞는 사본 자동 체크'));
    rightPane.replaceChildren(n('h2','필터'),n('p','공백·쉼표로 여러 키워드를 구분하고, 큰따옴표로 구문을 묶습니다. 각 입력란별로 일치 방식을 적용합니다. 조건에 맞는 사본이 있는 그룹을 표시하며 다른 사본도 비교를 위해 함께 보여 줍니다.','dd-muted'),matchMode,autoCheckLabel,n('h3','중복 폴더'),fform,n('h3','다른 폴더에 포함된 폴더'),sform,n('h3','중복 파일'),form,preferences);
    const checkboxTools=n('section',null,'dd-controls');
    const checkboxKeywords=n('input');checkboxKeywords.maxLength=200;checkboxKeywords.placeholder='name or path keywords';checkboxKeywords.setAttribute('aria-label','Checkbox keywords');
    const checkboxScope=n('select');checkboxScope.setAttribute('aria-label','Checkbox keyword scope');
    [['all','All loaded items'],['folders','Duplicate folders'],['subsets','Contained folders'],['files','Duplicate files']].forEach(([value,title])=>{const option=n('option',title);option.value=value;checkboxScope.append(option);});
    const checkMatches=button('Check matches'),uncheckMatches=button('Uncheck matches'),checkboxStatus=n('p',null,'dd-muted');checkboxStatus.setAttribute('role','status');
    checkboxTools.append(checkboxKeywords,checkboxScope,checkMatches,uncheckMatches,checkboxStatus);
    checkboxTools.prepend(n('h3','Checkbox keywords'),n('p','Change loaded checkboxes by name or path using the AND/OR mode above. Other selections stay as they are. This does not move files to trash.','dd-muted'));
    rightPane.insertBefore(checkboxTools,rightPane.querySelector('h3'));
    const nav=n('div',null,'dd-folder-nav'),leftSelection=n('p',null,'dd-muted'),showPickedFolders=button('선택한 폴더 그룹 보기'),showPickedFiles=button('선택한 파일 그룹 보기'),clearFiles=button('파일 선택 해제');
    leftPane.replaceChildren(n('h2','중복 폴더'),leftSelection,showPickedFolders,showPickedFiles,n('p','현재 필터의 불러온 그룹','dd-muted'),nav);
    bar.append(clearFiles);

    const picked=new Map();   // file id -> {bytes, box}
    let offset=null, filter={}, scanning=false,grequest=0;
    let fileGroups=[],fileWorking=false;
    const visibleFiles=new Set(),visibleFolders=new Set();
    const keywords=value=>[...value.normalize('NFC').toLowerCase().matchAll(/"([^"]+)"?|([^\s,"]+)/g)].map(m=>m[1]||m[2]);
    const matches=(value,terms)=>!terms.length||(matchMode.value==='all'?terms.every(t=>value.toLowerCase().includes(t)):terms.some(t=>value.toLowerCase().includes(t)));
    // a copy is "matched" by the applied filter when its name and its path both fit; a group whose every copy fits is left alone
    const copyMatcher=(f,fullPathOf)=>{
      const nameTerms=keywords(f.q||''),pathTerms=keywords(pathFilter(f.path||''));
      if(!nameTerms.length&&!pathTerms.length)return null;
      return c=>matches(c.name.normalize('NFC'),nameTerms)&&matches(fullPathOf(c).normalize('NFC'),pathTerms);
    };
    const autoMatches=(g,f,fullPathOf)=>{
      if(!autoCheck.checked||g.copies.length<g.copies_total)return new Set();
      const m=copyMatcher(f,fullPathOf);if(!m)return new Set();
      const hit=g.copies.filter(m);return hit.length===g.copies.length?new Set():new Set(hit.map(c=>c.id));
    };
    function setKeywordChecks(on){
      const terms=keywords(checkboxKeywords.value.split(String.fromCharCode(92)).join('/'));
      if(!terms.length){checkboxStatus.textContent='Enter keywords first.';return;}
      if(fworking||sworking||fileWorking||floading||fselecting||apply.disabled||sapply.disabled){checkboxStatus.textContent='Wait for the current operation to finish.';return;}
      const scope=checkboxScope.value;
      let matched=0,changed=0;
      const set=(c,cb)=>{
        if(!cb?.isConnected||!matches(fullPath(c).normalize('NFC'),terms))return;
        matched++;
        if(cb.checked===on)return;
        cb.checked=on;cb.dispatchEvent(new Event('change'));changed++;
      };
      if(scope==='all'||scope==='folders')fgroups.forEach(g=>g.copies.forEach(c=>set(c,c._cb)));
      if(scope==='all'||scope==='files'){
        const boxes=new Map([...list.querySelectorAll('input[data-file]')].map(cb=>[cb.dataset.file,cb]));
        fileGroups.forEach(g=>g.copies.forEach(c=>set(c,boxes.get(c.id))));
      }
      if(scope==='all'||scope==='subsets'){
        const boxes=new Map([...slist.querySelectorAll('input[data-subset]')].map(cb=>[cb.dataset.subset,cb]));
        sgroups.forEach(g=>set(g.folder,boxes.get(g.folder.id)));
      }
      checkboxStatus.textContent=fmt(changed)+' '+(on?'checked':'unchecked')+' / '+fmt(matched)+' matched loaded items.';
    }
    checkMatches.onclick=()=>setKeywordChecks(true);
    uncheckMatches.onclick=()=>setKeywordChecks(false);
    const fileFilters=()=>({min_bytes:Number(min.value),match:matchMode.value,...(q.value.trim()?{q:q.value.trim()}:{}),...(filePath.value.trim()?{path:filePath.value.trim()}:{})});
    function updateLeftSelection(){leftSelection.textContent='폴더 '+fmt(fpicked.size)+'개 · 파일 '+fmt(picked.size)+'개 선택. 필터와 별도로 유지됩니다.';}
    let folderTree=null;
    function renderFolderNav(){
      const roots=new Map();
      fgroups.forEach(g=>g.copies.forEach(c=>{
        let children=roots,segments=[];
        (c.path||'').split('/').filter(Boolean).forEach(segment=>{
          segments.push(segment);const key='path:'+segments.join('/');
          if(!children.has(key))children.set(key,{name:segment,path:key,children:new Map()});
          children=children.get(key).children;
        });
        children.set('copy:'+c.id,{name:c.name,path:'copy:'+c.id,copy:c,group:g});
      }));
      const nodes=map=>[...map.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(item=>({
        name:item.name,path:item.path,hasChildren:Boolean(item.children?.size),icon:String.fromCodePoint(0x1f4c1),
        data:item.children?{children:nodes(item.children)}:{copy:item.copy,group:item.group},
      }));
      if(!folderTree)folderTree=AppUITree.create({
        container:nav,id:'drive-dupes-folder-tree',storageKey:'drive-dupes-folders-expanded',route:false,contextMenu:false,
        checkable:node=>Boolean(node.data?.copy),
        onExpand:(node,done)=>done(node.data?.children||[]),
        onSelect:node=>{
          const c=node.data?.copy;if(!c)return;
          main.querySelectorAll('.dd-row-focus').forEach(row=>row.classList.remove('dd-row-focus'));
          const row=c._cb.closest('.dd-copy');row.classList.add('dd-row-focus');row.scrollIntoView({behavior:'smooth',block:'center'});
        },
        onCheck:(node,checked)=>{const c=node.data?.copy;if(c)pickFolder(node.data.group,c,c._cb,checked);},
        decorateRow:(node,row)=>{
          if(!node.data?.copy)return;
          let badge=row.querySelector('.dd-tree-badge');
          if(!badge){badge=n('small',null,'dd-tree-badge');row.append(badge);}
          badge.textContent=fmt(node.data.group.copies_total)+'개 사본'+(fpicked.has(node.data.copy.id)?' · 선택':'');
        },
      });
      folderTree.setRoots(nodes(roots));folderTree.setCheckedPaths([...fpicked.keys()].map(id=>'copy:'+id));
    }

    function render(s){
      grid.replaceChildren();
      [['소유 파일',fmt(s.files)],['체크섬 있음',fmt(s.hashed)],['중복 그룹',fmt(s.groups)],['남는 사본',fmt(s.extra_copies)],['낭비 용량',bytes(s.wasted_bytes)]].forEach(([k,v])=>{
        const t=n('div',null,'dd-tile');t.append(n('span',k),n('strong',v));grid.append(t);});
      stamp.textContent='마지막 스캔 완료: '+when(s.published_at)+(s.scan_running?' · 스캔 진행 중 '+fmt(s.scan_items)+'개 / '+fmt(s.scan_pages)+'페이지':'');
      workspace?.renderStatus(s);
      stamp.textContent+=' | '+(s.incremental_ready?'Incremental ready':'First update builds a full baseline')+(s.sync_updated_at?' | Updated: '+when(s.sync_updated_at):'');
    }
    function updateSel(){
      let total=0;picked.forEach(v=>total+=v.bytes||0);
      selInfo.textContent=picked.size?fmt(picked.size)+'개 선택 · '+bytes(total):'선택 없음';trashBtn.disabled=!picked.size;
      const hidden=[...picked.keys()].filter(id=>!visibleFiles.has(id)).length;
      if(hidden)selInfo.textContent+=' · 현재 필터 밖 '+fmt(hidden)+'개';
      updateLeftSelection();showPickedFiles.disabled=!picked.size;workspace?.selectionChanged();
    }
    function groupEl(g){
      const box=n('article',null,'dd-group'), head=n('header');
      box.dataset.fileGroup=g.key;g._box=box;
      const all=n('input');all.type='checkbox';
      const allLabel=n('label',null,'dd-checkbox-label');
      allLabel.append(all,n('span',g.copies.length===g.copies_total?'그룹 전체 선택':'표시된 파일 전체 선택'));
      allLabel.title='남김 추천 사본을 포함해 이 그룹에 표시된 파일을 모두 체크하거나 해제합니다.';
      const members=[];
      const auto=autoMatches(g,filter,fullPath);
      const syncAll=()=>{
        const count=members.filter(item=>item.cb.checked).length;
        all.checked=members.length>0&&count===members.length;
        all.indeterminate=count>0&&count<members.length;
      };
      g._syncAll=syncAll;
      all.onchange=()=>{
        if(fileWorking){syncAll();return;}
        const checked=all.checked;
        members.forEach(({c,cb})=>{
          cb.checked=checked;
          checked?picked.set(c.id,{bytes:g.bytes,box:cb,g,c}):picked.delete(c.id);
        });
        syncAll();updateSel();
      };
      head.append(n('span',fmt(g.copies_total)+'개 사본 · 각 '+bytes(g.bytes)),n('span','낭비 '+bytes(g.wasted_bytes),'dd-muted'),allLabel);
      workspace?.groupActions('files',g,head);
      box.append(head);
      g.copies.forEach(c=>{
        const row=n('div',null,'dd-copy'), cb=n('input');cb.type='checkbox';cb.setAttribute('aria-label',c.name+' 선택');cb.dataset.file=c.id;c._cb=cb;members.push({c,cb});
        const name=n('span');name.append(link(c.id,c.name));if(c.id===g.keep)name.append(n('span','남김 추천','dd-keep'));
        visibleFiles.add(c.id);cb.checked=picked.has(c.id)||auto.has(c.id);
        const sync=()=>{if(fileWorking){cb.checked=picked.has(c.id);return;}cb.checked?picked.set(c.id,{bytes:g.bytes,box:cb,g,c}):picked.delete(c.id);syncAll();updateSel();};
        cb.onchange=sync;sync();
        const keep=button('Keep this copy','dd-small');keep.disabled=g.copies.length<g.copies_total;keep.onclick=()=>workspace?.keep('files',g,c.id);
        const compare=button('Compare','dd-small');compare.onclick=()=>workspace?.compare('files',g,c.id);
        const actions=n('span',null,'dd-actions');actions.append(keep,compare);
        row.append(cb,name,n('span',(c.modified||'').slice(0,10),'dd-muted'),n('span','내 드라이브/'+(c.path||''),'dd-path'),actions);
        box.append(row);
      });
      if(g.copies.length<g.copies_total)box.append(n('p','… 외 '+fmt(g.copies_total-g.copies.length)+'개 (Drive에서 확인)','dd-muted'));
      return box;
    }
    async function loadGroups(first){
      const request=++grequest,args={...filter,limit:50,offset:first?0:offset};
      if(first){list.replaceChildren();fileGroups=[];visibleFiles.clear();updateSel();}
      more.disabled=apply.disabled=true;
      try{
        const r=await call('groups',args);
        if(request!==grequest)return;
        r.groups.forEach(g=>{fileGroups.push(g);list.append(groupEl(g));});
        if(first&&!r.groups.length)list.append(n('p','현재 필터에 맞는 중복 파일 그룹이 없습니다. 기존 선택은 유지됩니다.','dd-muted'));
        offset=r.next_offset;more.hidden=offset==null;updateSel();
      }catch(e){if(request===grequest)list.replaceChildren(n('p',e.message));}
      finally{if(request===grequest){more.disabled=apply.disabled=false;updateSel();}}
    }
    let foffset=null, ffilter={}, fgroups=[], frequest=0, fpending=null, fselecting=false, fworking=false, floading=false;
    const fpicked=new Map();   // folder id -> {g, c, cb}
    const fullPath=c=>(c.path?c.path+'/':'')+c.name;
    const pathFilter=value=>value.trim().replace(/\\/g,'/').replace(/\/{2,}/g,'/').replace(/^\/+|\/+$/g,'').replace(/^(?:내 드라이브|My Drive)\//i,'');
    const folderFilters=()=>({min_bytes:Number(fmin.value),match:matchMode.value,...(fq.value.trim()?{q:fq.value.trim()}:{}),...(pathFilter(fpath.value)?{path:pathFilter(fpath.value)}:{})});
    function updateFolderPreview(g){
      if(!g._box)return;
      const selected=g.copies.reduce((count,c)=>count+Number(fpicked.has(c.id)),0);
      const remaining=g.copies_total-selected;
      g._box.classList.toggle('dd-remaining-dupes',selected>0&&remaining>=2);
      g._box.classList.toggle('dd-no-keeper',remaining===0);
      g._box.dataset.remaining=remaining;
      g._remaining.hidden=!selected;
      g._remaining.textContent=remaining===0?'전체 체크 · 남길 사본이 없어 삭제에서 제외':'선택 삭제 후 '+fmt(remaining)+'개 폴더 남음';
      const count=g.copies.filter(c=>fpicked.has(c.id)).length;
      g._all.checked=g.copies.length>0&&count===g.copies.length;
      g._all.indeterminate=count>0&&count<g.copies.length;
      if(g._nav)g._nav.textContent=fmt(count)+'개 선택';
    }
    function setGroupOtherChecks(g,keep,on){
      if(g.copies.length<g.copies_total||!g.copies.some(c=>c.id===keep))return false;
      g.copies.forEach(c=>{
        if(c.id===keep&&!on)return;
        const checked=on&&c.id!==keep;
        c._cb.checked=checked;
        checked?fpicked.set(c.id,{g,c,cb:c._cb}):fpicked.delete(c.id);
      });
      updateFolderPreview(g);return true;
    }
    function updateFolderSel(group){
      if(group)updateFolderPreview(group);
      let total=0;fpicked.forEach(v=>total+=v.g.bytes||0);
      fselInfo.textContent=fpicked.size?fmt(fpicked.size)+'개 폴더 선택 · '+bytes(total):'선택 없음';ftrash.disabled=ftrashOther.disabled=fworking||!fpicked.size;
      const hidden=[...fpicked.keys()].filter(id=>!visibleFolders.has(id)).length;
      if(hidden)fselInfo.textContent+=' · 현재 필터 밖 '+fmt(hidden)+'개';
      updateLeftSelection();showPickedFolders.disabled=fworking||!fpicked.size;
      folderTree?.setCheckedPaths([...fpicked.keys()].map(id=>'copy:'+id));folderTree?.refreshDecorations();
      const blockedCount=fgroups.filter(g=>g.copies.length===g.copies_total&&g.copies.every(c=>fpicked.has(c.id))).length;
      if(blockedCount)fselInfo.textContent+=' · 전체 체크 '+fmt(blockedCount)+'개 그룹은 삭제 제외';
      const eligible=fgroups.filter(g=>g.copies.length===g.copies_total&&g.copies.some(c=>c.id===g.keep));
      const all=eligible.length>0&&eligible.every(g=>g.copies.every(c=>fpicked.has(c.id)===(c.id!==g.keep)));
      frecommend.checked=all;
      frecommend.indeterminate=!all&&eligible.some(g=>g.copies.some(c=>fpicked.has(c.id)));
      frecommend.disabled=fworking||floading||!eligible.length;workspace?.selectionChanged();
    }
    function updateFolderControls(){
      fmore.disabled=fapply.disabled=fall.disabled=floading||fworking;
      fpick.disabled=floading||fselecting||fworking;fclear.disabled=fworking;applyKeepPaths.disabled=fworking||floading;
      restoreSelection.disabled=fworking;updateFolderSel();
    }
    // Selection may include every copy; deletion is validated separately.
    function pickFolder(g,c,cb,on,refresh=true){
      if(fworking){cb.checked=fpicked.has(c.id);return false;}
      cb.checked=on;on?fpicked.set(c.id,{g,c,cb}):fpicked.delete(c.id);refresh?updateFolderSel(g):updateFolderPreview(g);return true;
    }
    function folderEl(g){
      const box=n('article',null,'dd-group'), head=n('header');
      g._box=box;g._remaining=n('span',null,'dd-remaining-note');g._remaining.hidden=true;
      g._all=n('input');g._all.type='checkbox';
      const allLabel=n('label',null,'dd-checkbox-label');
      allLabel.append(g._all,n('span',g.copies.length===g.copies_total?'그룹 전체 선택':'표시된 폴더 전체 선택'));
      g._all.onchange=()=>{
        if(fworking||floading){updateFolderPreview(g);return;}
        const on=g._all.checked;
        g.copies.forEach(c=>pickFolder(g,c,c._cb,on,false));
        updateFolderSel();
      };
      head.append(n('span',fmt(g.copies_total)+'개 폴더 · 각 '+bytes(g.bytes)+' · 파일 '+fmt(g.files)+'개'),n('span','낭비 '+bytes(g.wasted_bytes),'dd-muted'),g._remaining,allLabel);
      box.append(head);
      workspace?.groupActions('folders',g,head);
      g.copies.forEach(c=>{
        const row=n('div',null,'dd-copy'), name=n('span');
        const cb=n('input');cb.type='checkbox';cb.dataset.folder=c.id;cb.setAttribute('aria-label',fullPath(c)+' 선택');
        cb.checked=fpicked.has(c.id);cb.onchange=()=>pickFolder(g,c,cb,cb.checked);c._cb=cb;
        visibleFolders.add(c.id);if(cb.checked)fpicked.set(c.id,{g,c,cb});
        name.append(link(c.id,'📁 '+c.name));if(c.id===g.keep)name.append(n('span','남김 추천','dd-keep'));
        const acts=n('span',null,'dd-actions'), del=button('휴지통으로','dd-danger dd-small'), only=button('이것만 남기고 나머지 휴지통','dd-small');
        del.onclick=()=>void trashFolders(g,[c.id],null,box);
        only.onclick=()=>void trashFolders(g,g.copies.filter(x=>x.id!==c.id).map(x=>x.id),c.id,box);
        if(g.copies.length<g.copies_total)only.hidden=true;   // not every folder of the group is listed here
        const checkOthers=button('이것만 남기고 나머지 체크','dd-small');
        checkOthers.hidden=g.copies.length<g.copies_total;
        checkOthers.onclick=()=>{
          if(fworking||floading)return;
          if(setGroupOtherChecks(g,c.id,true)){
            updateFolderSel();fprog.textContent=c.name+' 폴더는 남기고 같은 그룹의 나머지를 체크했습니다. 삭제하지 않았습니다.';
          }
        };
        const compare=button('Compare','dd-small');compare.onclick=()=>workspace?.compare('folders',g,c.id);
        acts.append(compare,del,only,checkOthers);
        row.append(cb,name,n('span',(c.modified||'').slice(0,10),'dd-muted'),n('span','내 드라이브/'+(c.path?c.path+'/':'')+c.name,'dd-path'),acts);
        box.append(row);
      });
      if(g.copies.length<g.copies_total)box.append(n('p','… 외 '+fmt(g.copies_total-g.copies.length)+'개','dd-muted'));
      updateFolderPreview(g);
      return box;
    }
    function loadFolders(first,limit=50){
      const request=++frequest, args={...ffilter,limit,offset:first?0:foffset};
      floading=true;updateFolderControls();
      if(first){flist.replaceChildren();fgroups=[];visibleFolders.clear();folderTree?.setRoots([]);foffset=null;updateFolderSel();}
      const pending=(async()=>{try{
        const r=await call('folder_groups',args);
        if(request!==frequest)return false;
        fsum.textContent='폴더 그룹 '+fmt(r.total_groups)+'개 · 낭비 '+bytes(r.total_wasted_bytes);
        let autoPicked=0;
        r.groups.forEach(g=>{fgroups.push(g);flist.append(folderEl(g));
          const hit=autoMatches(g,ffilter,fullPath);
          g.copies.forEach(c=>{if(hit.has(c.id)&&!fpicked.has(c.id)&&pickFolder(g,c,c._cb,true,false))autoPicked++;});});
        if(autoPicked){updateFolderSel();fprog.textContent=fmt(autoPicked)+'개 폴더를 필터에 맞아 체크했습니다.';}
        if(first&&!r.groups.length)flist.append(n('p','현재 필터에 맞는 중복 폴더 그룹이 없습니다. 기존 선택은 유지됩니다.','dd-muted'));
        foffset=r.next_offset;fmore.hidden=foffset==null;
        fsum.textContent+=' · '+fmt(fgroups.length)+'개 불러옴';
        renderFolderNav();
        return true;
      }catch(e){if(request===frequest){fsum.textContent='폴더를 불러오지 못했습니다.';fprog.textContent=e.message;}return false;}
      finally{if(request===frequest){floading=false;updateFolderControls();}}})();
      fpending=pending;return pending;
    }
    const FOLDER_LOAD_CAP=3000;
    async function loadAllFolders(){
      if(fworking)return;
      fall.disabled=true;
      try{
        while(foffset!=null&&fgroups.length<FOLDER_LOAD_CAP){fprog.textContent='⏳ 불러오는 중… '+fmt(fgroups.length);if(!await loadFolders(false,100))return;}
        fprog.textContent=foffset!=null?'한 번에 '+fmt(FOLDER_LOAD_CAP)+'개 그룹까지 불러옵니다. 필터로 범위를 좁혀 보세요.':'';
      }finally{updateFolderControls();}
    }
    async function pickByPath(){
      clearTimeout(folderTimer);
      const requested=folderFilters(), terms=keywords(requested.path||'');
      if(!terms.length){fprog.textContent='먼저 “경로에 포함”을 입력하세요.';return;}
      if(fselecting||fworking)return;
      fselecting=true;fpick.disabled=true;
      try{
      if(JSON.stringify(requested)!==JSON.stringify(ffilter)){
        ffilter=requested;fprog.textContent='⏳ 현재 필터를 적용하는 중…';
        if(!await loadFolders(true))return;
      }else if(fpending&&!await fpending)return;
      if(JSON.stringify(requested)!==JSON.stringify(folderFilters())){fprog.textContent='필터 입력이 바뀌었습니다. 선택 버튼을 다시 눌러 주세요.';return;}
      let picked=0,incomplete=0;
      fgroups.forEach(g=>{
        const hit=g.copies.filter(c=>matches(fullPath(c).normalize('NFC'),terms));
        if(!hit.length)return;
        if(g.copies.length<g.copies_total){incomplete++;return;}
        hit.forEach(c=>{if(!fpicked.has(c.id)&&pickFolder(g,c,c._cb,true,false))picked++;});
      });
      updateFolderSel();
      fprog.textContent=fmt(picked)+'개 폴더를 새로 선택했습니다.'+(incomplete?' 사본 목록이 일부만 표시되어 건너뜀: '+fmt(incomplete)+'개 그룹':'')+(foffset!=null?' (불러온 그룹만 — “모두 불러오기”로 나머지도)':'');
      }finally{fselecting=false;updateFolderControls();}
    }
    async function trashSelectedFolders(except=false){
      if(fworking)return;
      const selected=new Set(fpicked.keys());
      let incomplete=0;
      let items=except?fgroups.flatMap(g=>{
        if(!g.copies.some(c=>selected.has(c.id)))return [];
        if(g.copies.length<g.copies_total){incomplete++;return [];}
        return g.copies.filter(c=>!selected.has(c.id)).map(c=>({g,c}));
      }):[...fpicked.values()];
      if(!items.length){fprog.textContent=incomplete?'사본 목록이 일부만 표시된 그룹은 처리하지 않습니다.':'선택한 폴더가 있는 그룹에서 처리할 사본이 없습니다.';return;}
      const keeperOf=g=>except?(g.copies.find(c=>selected.has(c.id))||{}).id:((!selected.has(g.keep)&&g.keep)||(g.copies.find(c=>!selected.has(c.id))||{}).id);
      const blocked=new Set(items.filter(it=>!keeperOf(it.g)).map(it=>it.g));
      items=items.filter(it=>!blocked.has(it.g));
      if(!items.length){fprog.textContent='모든 사본이 체크된 '+fmt(blocked.size)+'개 그룹은 제외됩니다. 남길 폴더를 하나 이상 체크 해제하세요.';return;}
      const total=items.reduce((s,v)=>s+(v.g.bytes||0),0);
      const sample=items.slice(0,10).map(v=>'  📁 '+fullPath(v.c)).join('\n')+(items.length>10?'\n  … 외 '+fmt(items.length-10)+'개':'');
      const keepers=[...new Set(items.map(it=>it.g))].map(g=>g.copies.find(c=>c.id===keeperOf(g)));
      const keptSample=keepers.slice(0,10).map(c=>'  📁 '+fullPath(c)).join('\n')+(keepers.length>10?'\n  … 외 '+fmt(keepers.length-10)+'개':'');
      if(!await confirmAction((except?'선택한 폴더는 남기고, 선택하지 않은 사본 ':'선택한 폴더 ')+fmt(items.length)+'개('+bytes(total)+')를 안의 파일과 함께 Drive 휴지통으로 옮깁니다:\n'+sample+
        '\n\n남길 폴더(그룹마다 최소 하나):\n'+keptSample+(except?'\n선택한 모든 폴더와 선택 없는 그룹은 그대로 둡니다.':'')+(incomplete?'\n목록이 일부만 표시된 '+fmt(incomplete)+'개 그룹은 건너뜁니다.':'')+
        (blocked.size?'\n모든 사본이 체크된 '+fmt(blocked.size)+'개 그룹은 제외하며 그대로 둡니다.':'')+
        '\n\n마지막 스캔 결과 기준이며, 영구 삭제가 아니고 “최근 작업”에서 복원할 수 있습니다. 계속할까요?'))return;
      fworking=true;
      [ftrash,ftrashOther,fall,fpick,fclear,fapply,fmore].forEach(b=>b.disabled=true);
      let done=0,freed=0;const failed=[];
      const queue=items.slice();
      const worker=async()=>{
        for(let it=queue.shift();it;it=queue.shift()){
          const keep=keeperOf(it.g);
          const r=keep?await AppUIApi.operation(APP,'trash_folder',{folder_id:it.c.id,keep_id:keep,check:'quick',confirm:true},{timeout:120000}).catch(e=>({error:e.message})):{code:'keep_not_in_group'};
          if(r?.ok){workspace?.discardUndo();freed+=r.bytes_freed||0;fpicked.delete(it.c.id);}else failed.push(fullPath(it.c)+': '+(folderReasons[r?.code]||r?.code||r?.error||'실패'));
          done++;fprog.textContent='⏳ 휴지통으로 옮기는 중… '+fmt(done)+'/'+fmt(items.length);
        }
      };
      try{await Promise.all([worker(),worker(),worker()]);}
      finally{
        const msg=fmt(items.length-failed.length)+'개 폴더를 휴지통으로 옮겼습니다 ('+bytes(freed)+').'+(blocked.size?' 모든 사본이 체크된 '+fmt(blocked.size)+'개 그룹 제외.':'')+(failed.length?' 실패 '+fmt(failed.length)+'개: '+failed.slice(0,5).join(', ')+(failed.length>5?' …':''):'');
        fprog.textContent=(failed.length?'⚠️ ':'✅ ')+msg;notice.textContent=msg;
        fworking=false;[ftrash,ftrashOther,fall,fpick,fclear,fapply,fmore].forEach(b=>b.disabled=false);
        await Promise.all([status(),loadFolders(true),loadGroups(true),loadHistory()]);
        fprog.textContent=(failed.length?'⚠️ ':'✅ ')+msg;
      }
    }
    const folderReasons={folder_not_in_catalogue:'이미 처리되었거나 목록에서 제거된 폴더 — 새로고침하세요',not_in_duplicate_group:'더 이상 중복 폴더 그룹에 없음',keep_not_in_group:'남길 폴더가 그룹에 없음',
      changed_on_drive_rescan:'Drive에서 내용이 바뀜 — 다시 스캔하세요',drive_read_failed:'Drive 목록을 읽지 못함',drive_trash_failed:'휴지통 이동 실패'};
    // Trash folders of one group: each is re-read live on Drive against the kept folder (keep: null = suggested).
    async function trashFolders(g,ids,keep,box){
      if(fworking)return;
      // The dialog uses the group already on screen (no round trip); the server re-checks everything on confirm.
      const full=p=>'내 드라이브/'+(p.path?p.path+'/':'')+p.name;
      const targets=g.copies.filter(c=>ids.includes(c.id));
      const k=g.copies.find(c=>c.id===keep)||g.copies.find(c=>!ids.includes(c.id));
      if(!targets.length||!k)return;
      if(!await confirmAction('다음 폴더 '+targets.length+'개를 안의 파일(각 '+fmt(g.files)+'개, '+bytes(g.bytes)+')과 함께 Drive 휴지통으로 옮깁니다:\n'+
        targets.map(t=>'  📁 '+full(t)).join('\n')+'\n\n남길 폴더: '+full(k)+
        '\n\n마지막 스캔 결과 기준입니다(스캔 후 Drive에서 바꿨다면 먼저 다시 스캔하세요). 영구 삭제가 아니며 “최근 작업”에서 복원할 수 있습니다. 계속할까요?'))return;
      fworking=true;updateFolderControls();
      const btns=[...box.querySelectorAll('button')];btns.forEach(b=>b.disabled=true);
      const line=n('p',null,'dd-progress');line.setAttribute('role','status');box.append(line);
      let freed=0;const failed=[];
      try{
        for(const [i,t] of targets.entries()){
          line.textContent='⏳ '+(targets.length>1?(i+1)+'/'+targets.length+' · ':'')+'휴지통으로 옮기는 중… '+t.name;
          const r=await AppUIApi.operation(APP,'trash_folder',{folder_id:t.id,keep_id:k.id,check:'quick',confirm:true},{timeout:120000});
          if(r?.ok){workspace?.discardUndo();freed+=r.bytes_freed||0;fpicked.delete(t.id);}else failed.push(t.name+': '+(folderReasons[r?.code]||r?.code||r?.error||'실패'));
        }
        const msg=(targets.length-failed.length)+'개 폴더를 휴지통으로 옮겼습니다 ('+bytes(freed)+').'+(failed.length?' 실패: '+failed.join(', '):'');
        line.textContent=(failed.length?'⚠️ ':'✅ ')+msg;notice.textContent=msg;
        if(failed.length<targets.length)await Promise.all([status(),loadFolders(true),loadGroups(true),loadHistory()]);
      }catch(e){line.textContent='⚠️ '+e.message;}
      finally{fworking=false;updateFolderControls();btns.forEach(b=>b.disabled=false);}
    }
    async function loadHistory(){
      try{
        const r=await call('history',{limit:30});hist.replaceChildren();
        if(!r.actions.length){hist.append(n('p','아직 없음','dd-muted'));return;}
        r.actions.forEach(a=>{
          const row=n('div');row.append(n('span',when(a.at),'dd-muted'),n('strong',a.action==='trash'?'휴지통':'복원'),n('span',a.name||a.file_id),
            n('span',bytes(a.bytes),'dd-muted'));
          if(!a.ok)row.append(n('span','실패','dd-danger'));
          if(a.ok&&a.action==='trash'){const b=button('복원');b.onclick=()=>void restore([a.file_id],b);row.append(b);}
          hist.append(row);
        });
      }catch(e){hist.replaceChildren(n('p',e.message));}
    }
    async function status(){try{const s=await call('status');render(s);if(s.sync_error)notice.textContent='Last update failed: '+s.sync_error;if(s.scan_running||s.sync_running||s.scan_busy)void watchScan();}catch(e){notice.textContent=e.message;}}
    async function watchScan(){
      if(scanning)return;scanning=true;scanBtn.disabled=updateBtn.disabled=true;
      try{
        for(;;){
          const s=await call('status');render(s);
          if(!s.scan_running&&!s.sync_running&&!s.scan_busy){if(s.sync_error)throw new Error(s.sync_error);notice.textContent='스캔 완료: 중복 그룹 '+fmt(s.groups)+'개.';await workspace.catalogChanged();break;}
          notice.textContent=(s.sync_running?(s.incremental_ready?'Incremental update: '+fmt(s.sync_items)+' changes processed. ':'Initial full baseline required: '):'')+'Work Runner에서 스캔 중… '+fmt(s.scan_items)+'개 읽음 (이 화면을 닫아도 계속됩니다)';
          await new Promise(r=>setTimeout(r,5000));
        }
      }catch(e){notice.textContent=e.message;}
      finally{scanning=false;scanBtn.disabled=updateBtn.disabled=false;}
    }
    async function runScan(){
      if(scanning)return;scanBtn.disabled=updateBtn.disabled=true;
      try{
        const r=await call('scan_start',{confirm:true});
        notice.textContent=r.scan_busy?'이미 스캔 중입니다.':'스캔 작업을 시작했습니다 ('+(r.job_id||'')+').';
        void watchScan();
      }catch(e){notice.textContent=e.message;scanBtn.disabled=updateBtn.disabled=false;}
    }
    async function trash(){
      if(fileWorking)return;fileWorking=true;
      const ids=[...picked.keys()];
      trashBtn.disabled=true;
      try{
        notice.textContent='선택한 파일 '+fmt(ids.length)+'개의 삭제 미리보기를 확인하는 중…';
        const dry=await call('trash',{file_ids:ids.slice(0,100)});
        const extra=ids.length>100?'\n(한 번에 100개까지: 처음 100개만 처리합니다)':'';
        const refused=dry.refused?.length?'\n제외: '+dry.refused.length+'개':'';
        if(!await confirmAction(fmt(dry.would_trash)+'개 파일('+bytes(dry.bytes)+')을 Drive 휴지통으로 옮깁니다.'+refused+extra+'\n각 파일과 남길 사본을 Drive에서 다시 확인한 뒤 옮깁니다. 계속할까요?')){notice.textContent='휴지통 이동을 취소했습니다. 선택은 유지됩니다.';return;}
        notice.textContent='휴지통으로 옮기는 중…';
        const r=await call('trash',{file_ids:ids.slice(0,100),confirm:true},300000);
        (r.trashed||[]).forEach(file=>picked.delete(file.id));if(r.trashed?.length)workspace?.discardUndo();
        const why=(r.refused||[]).map(x=>reasons[x.code]||x.code);
        notice.textContent=fmt(r.trashed.length)+'개를 휴지통으로 옮겼습니다 ('+bytes(r.bytes_freed)+').'+(why.length?' 제외 '+why.length+'개: '+[...new Set(why)].join(', '):'');
        await Promise.all([status(),loadGroups(true),loadHistory()]);
      }catch(e){notice.textContent=e.message;}
      finally{fileWorking=false;updateSel();}
    }
    async function restore(ids,btn){
      if(btn)btn.disabled=true;
      try{
        const r=await call('restore',{file_ids:ids,confirm:true});if(r.restored?.length)workspace?.discardUndo();
        notice.textContent=r.restored.length?fmt(r.restored.length)+'개를 복원했습니다.':'복원하지 못했습니다: '+(r.refused||[]).map(x=>reasons[x.code]||x.code).join(', ');
        await Promise.all([status(),loadGroups(true),loadHistory()]);
      }catch(e){notice.textContent=e.message;if(btn)btn.disabled=false;}
    }
    applyKeepPaths.onclick=()=>{
      if(fworking||floading)return;
      const paths=keepPaths.value.split(/\r?\n/).map(pathFilter).filter(Boolean);
      if(!paths.length){fprog.textContent='우선 남길 경로를 입력하세요.';return;}
      let applied=0,ambiguous=0,incomplete=0;
      fgroups.forEach(g=>{
        if(g.copies.length<g.copies_total){incomplete++;return;}
        for(const preferred of paths){
          const prefix=preferred.toLowerCase();
          const matches=g.copies.filter(c=>{const path=fullPath(c).toLowerCase();return path===prefix||path.startsWith(prefix+'/');});
          if(!matches.length)continue;
          if(matches.length!==1){ambiguous++;return;}
          if(setGroupOtherChecks(g,matches[0].id,true))applied++;
          return;
        }
      });
      updateFolderSel();
      fprog.textContent=fmt(applied)+'개 그룹에 남길 경로 기준을 적용했습니다. 후보가 여러 개인 '+fmt(ambiguous)+'개 그룹, 사본 목록이 일부인 '+fmt(incomplete)+'개 그룹은 그대로 둡니다.';
    };
    function stagingRules(){
      const normalize=value=>pathFilter(value).normalize('NFC').toLowerCase();
      const prefixes=input=>input.value.split(/\r?\n/).map(normalize).filter(Boolean);
      const under=(path,prefix)=>path===prefix||path.startsWith(prefix+'/');
      const staging=prefixes(stagingPaths), library=prefixes(libraryPaths);
      if(!staging.length||!library.length)throw new Error('Enter staging and organized library paths.');
      if(staging.some(a=>library.some(b=>under(a,b)||under(b,a))))throw new Error('Choose separate staging and library paths.');
      return {staging,library,normalize,under};
    }

    function stagingPlan(candidates=fgroups,{staging,library,normalize,under}=stagingRules()){
      const matchesPath=(copy,paths)=>paths.some(prefix=>under(normalize(fullPath(copy)),prefix));
      const groups=[];
      let review=0;
      for(const group of candidates){
        const targets=group.copies.filter(copy=>matchesPath(copy,staging));
        if(!targets.length)continue;
        const keepers=group.copies.filter(copy=>matchesPath(copy,library));
        const selectedOutsideStaging=group.copies.some(copy=>fpicked.has(copy.id)&&!targets.includes(copy));
        if(group.copies.length!==group.copies_total||keepers.length!==1||selectedOutsideStaging){
          review++;
          continue;
        }
        groups.push({group,keeper:keepers[0],targets});
      }
      return {groups,review};
    }

    let bulkSuggestionsSelected=false;
    let suggestionsLoaded=false;
    let suggestionItems=[];
    let suggestionApplying=false;
    function updateSuggestionActions(){
      const selected=suggestionItems.filter(item=>item.box.checked).length;
      checkSuggestions.disabled=suggestionApplying||!suggestionsLoaded||!suggestionItems.length;
      checkSuggestions.textContent=selected&&(bulkSuggestionsSelected||selected===suggestionItems.length)?'Clear suggestion selection':'Select all suggestions';
      trashSuggestions.disabled=suggestionApplying||!suggestionsLoaded||!selected;
      trashSuggestions.textContent='Move '+(selected?fmt(selected)+' selected':'selected')+' suggestions to Trash';
    }
    let suggestionRequest=0;
    async function loadStagingSuggestions(){
      const request=++suggestionRequest;
      suggestionsLoaded=false;
      suggestionItems=[];
      bulkSuggestionsSelected=false;
      updateSuggestionActions();
      suggestionRefresh.disabled=true;
      suggestionRows.replaceChildren();
      suggestionStatus.textContent='Checking exact folder matches in the catalog...';
      try{
        const paths=stagingRules();
        const scopedPath=paths.staging.map(path=>'"'+path+'"').join(' ');
        const query=paths.staging.length<=30&&scopedPath.length<=200&&paths.staging.every(path=>!path.includes('"'))
          ? {path:scopedPath,match:'any'} : {};
        const catalog=[];
        let offset=0;
        do{
          const page=await call('folder_groups',{...query,limit:100,offset});
          if(request!==suggestionRequest)return;
          catalog.push(...page.groups);
          offset=page.next_offset;
        }while(offset!=null);
        const {groups,review}=stagingPlan(catalog,paths);
        const count=groups.reduce((sum,item)=>sum+item.targets.length,0);
        const size=groups.reduce((sum,item)=>sum+item.targets.length*item.group.bytes,0);
        suggestionStatus.textContent=fmt(count)+' proposed removals across '+fmt(groups.length)+' groups ('+bytes(size)+'). '+fmt(review)+' groups left for review.';
        for(const {group,keeper,targets} of groups){
          const row=n('article',null,'dd-suggestion-row');
          const remove=n('div');
          remove.append(n('strong','Proposed for Trash'));
          for(const copy of targets){
            const label=n('label',null,'dd-checkbox-label');
            const box=n('input');box.type='checkbox';
            box.setAttribute('aria-label','Select '+fullPath(copy));
            box.onchange=()=>{bulkSuggestionsSelected=false;updateSuggestionActions();};
            label.append(box,link(copy.id,fullPath(copy)));
            remove.append(label);
            suggestionItems.push({copy,keeper,box});
          }
          const kept=n('div');
          kept.append(n('strong','Library copy to keep'),link(keeper.id,fullPath(keeper)));
          const others=group.copies.filter(copy=>copy!==keeper&&!targets.includes(copy));
          if(others.length){
            kept.append(n('strong','Other copies to keep'));
            for(const copy of others)kept.append(link(copy.id,fullPath(copy)));
          }
          row.append(remove,kept);
          suggestionRows.append(row);
        }
        suggestionsLoaded=true;
        updateSuggestionActions();
      }catch(error){
        if(request===suggestionRequest)suggestionStatus.textContent=error.message;
      }finally{
        if(request===suggestionRequest)suggestionRefresh.disabled=false;
      }
    }
    suggestionRefresh.onclick=()=>{if(!suggestionApplying)void loadStagingSuggestions();};
    function suggestionOverlaps(items){
      const {normalize,under}=stagingRules();
      const targets=items.map(item=>normalize(fullPath(item.copy)));
      const keepers=items.map(item=>normalize(fullPath(item.keeper)));
      const overlaps=(a,b)=>under(a,b)||under(b,a);
      return targets.some((path,index)=>targets.some((other,i)=>i!==index&&overlaps(path,other))||keepers.some(keeper=>overlaps(path,keeper)));
    }
    checkSuggestions.onclick=()=>{
      if(bulkSuggestionsSelected||suggestionItems.every(item=>item.box.checked)){
        for(const item of suggestionItems)item.box.checked=false;
        bulkSuggestionsSelected=false;
        suggestionResult.textContent='';
      }else{
        const {normalize,under}=stagingRules();
        const overlaps=(a,b)=>under(a,b)||under(b,a);
        const keepers=suggestionItems.map(item=>normalize(fullPath(item.keeper)));
        const targets=[];
        const ordered=[...suggestionItems].sort((a,b)=>fullPath(a.copy).split('/').length-fullPath(b.copy).split('/').length);
        for(const item of ordered){
          const path=normalize(fullPath(item.copy));
          item.box.checked=!keepers.some(keeper=>overlaps(path,keeper))&&!targets.some(target=>overlaps(path,target));
          if(item.box.checked)targets.push(path);
        }
        bulkSuggestionsSelected=targets.length>0;
        const skipped=suggestionItems.length-targets.length;
        suggestionResult.textContent=skipped?fmt(skipped)+' overlapping suggestions left unchecked.':'';
      }
      updateSuggestionActions();
    };
    trashSuggestions.onclick=async()=>{
      if(fworking||floading||fselecting||sworking||fileWorking||suggestionApplying)return;
      const selected=suggestionItems.filter(item=>item.box.checked);
      if(!selected.length)return;
      if(suggestionOverlaps(selected)){
        suggestionResult.textContent='Some selected folders overlap each other or a keeper. Select one folder from each overlapping path and try again.';
        return;
      }
      const generation=suggestionRequest;
      suggestionApplying=true;
      updateSuggestionActions();
      suggestionRefresh.disabled=true;
      for(const item of suggestionItems)item.box.disabled=true;
      try{
        const sample=selected.slice(0,10).map(({copy,keeper})=>'Move '+fullPath(copy)+'\nKeep '+fullPath(keeper)).join('\n\n');
        const extra=selected.length>10?'\n\nShowing the first 10 of '+fmt(selected.length)+' selected folders.':'';
        const confirmed=await confirmAction('Move '+fmt(selected.length)+' selected folders to Google Drive Trash? Each folder is checked against its listed keeper.\n\n'+sample+extra,{title:'Review folders to move to Trash',confirmText:'Move to Trash',danger:true,width:'760px'});
        if(!confirmed)return;
        if(generation!==suggestionRequest||fworking||floading||fselecting||sworking||fileWorking){
          suggestionResult.textContent='The suggestions changed or another operation started. Review the suggestions again.';
          return;
        }
        fworking=true;
        updateFolderControls();
        let moved=0;
        const failures=[];
        try{
          for(const [index,{copy,keeper}] of selected.entries()){
            suggestionResult.textContent='Checking folder '+fmt(index+1)+' of '+fmt(selected.length)+' before moving it to Trash.';
            try{
              const result=await AppUIApi.operation(APP,'trash_folder',{folder_id:copy.id,keep_id:keeper.id,check:'full',confirm:true},{timeout:120000});
              if(!result?.ok)throw new Error(folderReasons[result?.code]||result?.error||result?.code||'Move failed');
              moved++;
              fpicked.delete(copy.id);
              workspace?.discardUndo();
            }catch(error){failures.push(fullPath(copy)+': '+error.message);}
          }
        }finally{
          fworking=false;
          updateFolderControls();
        }
        suggestionResult.replaceChildren(n('span',fmt(moved)+' moved to Drive Trash. '+fmt(failures.length)+' failed.'));
        if(failures.length){
          const details=n('details');details.append(n('summary','Failed folders'));
          for(const failure of failures)details.append(n('p',failure,'dd-path'));
          suggestionResult.append(details);
        }
        await Promise.all([loadStagingSuggestions(),loadFolders(true),loadHistory(),status()]);
      }finally{
        suggestionApplying=false;
        suggestionRefresh.disabled=false;
        for(const item of suggestionItems)item.box.disabled=false;
        updateSuggestionActions();
      }
    };
    suggestions.addEventListener('toggle',()=>{
      if(suggestions.open&&!suggestionsLoaded&&!suggestionRefresh.disabled)void loadStagingSuggestions();
    });
    for(const field of [stagingPaths,libraryPaths])field.addEventListener('input',()=>{
      suggestionRequest++;
      suggestionsLoaded=false;
      suggestionRefresh.disabled=false;
      suggestionRows.replaceChildren();
      suggestionItems=[];
      bulkSuggestionsSelected=false;
      updateSuggestionActions();
      suggestionStatus.textContent='Refresh suggestions to use the edited paths.';
    });

    previewCleanup.onclick=async()=>{
      if(fworking||sworking||fileWorking||floading||fselecting)return;
      previewCleanup.disabled=true;
      try{
        const plan=stagingPlan();
        const count=plan.groups.reduce((total,item)=>total+item.targets.length,0);
        const summary=fmt(count)+' staging folders in '+fmt(plan.groups.length)+' exact duplicate groups. '+fmt(plan.review)+' groups left for review.';
        cleanupStatus.textContent=summary;
        if(!count)return;
        const sample=plan.groups.slice(0,10).map(({keeper,targets})=>
          'Keep '+fullPath(keeper)+'\n'+targets.slice(0,10).map(copy=>'  Check '+fullPath(copy)).join('\n')+(targets.length>10?'\n  More staging copies in this group.':'')
        ).join('\n\n');
        const existing=[...fpicked.keys()];
        const extra=plan.groups.length>10?'\n\nShowing the first 10 groups.':'';
        if(!await confirmAction(summary+'\n\nApply these checkboxes? Existing selections are kept.\n\n'+sample+extra,{title:'Music staging cleanup',confirmText:'Apply checkboxes',width:'760px'}))return;
        const current=stagingPlan();
        const signature=p=>JSON.stringify(p.groups.map(({keeper,targets})=>[keeper.id,...targets.map(copy=>copy.id)]));
        if(fworking||sworking||fileWorking||floading||fselecting||signature(current)!==signature(plan)||fpicked.size!==existing.length||existing.some(id=>!fpicked.has(id))){
          cleanupStatus.textContent='The results or selection changed. Preview again.';
          return;
        }
        workspace.selectionAction(()=>{
          for(const {group,targets} of current.groups){
            for(const copy of targets)pickFolder(group,copy,copy._cb,true,false);
          }
          updateFolderSel();
        });
        cleanupStatus.textContent=summary+' Checkboxes applied. Review your selection before moving folders to Trash.';
      }catch(error){cleanupStatus.textContent=error.message;}
      finally{previewCleanup.disabled=false;}
    };
    saveSelection.onclick=()=>{
      const snapshot={app:APP,version:1,folder_ids:[...fpicked.keys()],file_ids:[...picked.keys()],folder_filter:ffilter,file_filter:filter,keep_paths:keepPaths.value};
      const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}));
      const a=n('a');a.href=url;a.download='drive-dupes-selection.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      notice.textContent='선택 목록을 저장했습니다. 복원은 현재 불러온 항목에 적용됩니다.';
    };
    restoreSelection.onclick=()=>{if(!fworking)selectionFile.click();};
    selectionFile.onchange=async()=>{
      try{
        const file=selectionFile.files[0];if(!file)return;
        if(fworking||floading)throw new Error('목록 로딩과 작업이 끝난 뒤 복원해 주세요.');
        if(file.size>2*1024*1024)throw new Error('선택 파일은 2 MiB 이하여야 합니다.');
        const snapshot=JSON.parse(await file.text());
        const rows=Array.isArray(snapshot.panels)?snapshot.panels.flatMap(p=>p.selected||[]):null;
        const folderIds=rows?rows.filter(r=>r.type==='folder').map(r=>r.id):snapshot.folder_ids;
        const fileIds=rows?rows.filter(r=>r.type==='file').map(r=>r.id):snapshot.file_ids;
        if(!Array.isArray(folderIds)||!Array.isArray(fileIds)||[...folderIds,...fileIds].some(id=>typeof id!=='string'||!id.match(/^[A-Za-z0-9_-]{1,160}$/)))throw new Error('올바른 선택 목록이 아닙니다.');
        if(fworking||floading)throw new Error('작업이 끝난 뒤 복원해 주세요.');
        const folders=new Set(folderIds), files=new Set(fileIds);
        const previousFolders=new Map(fpicked), previousFiles=new Map(picked);
        fpicked.forEach(v=>v.cb.checked=false);picked.forEach(v=>v.box.checked=false);fpicked.clear();picked.clear();
        folders.forEach(id=>{const v=previousFolders.get(id);if(v){v.cb.checked=true;fpicked.set(id,v);}});
        files.forEach(id=>{const v=previousFiles.get(id);if(v){v.box.checked=true;picked.set(id,v);}});
        fgroups.forEach(g=>{g.copies.forEach(c=>pickFolder(g,c,c._cb,folders.has(c.id),false));});
        list.querySelectorAll('input[data-file]').forEach(cb=>{cb.checked=files.has(cb.dataset.file);cb.dispatchEvent(new Event('change'));});
        const restored=[...folders].filter(id=>fpicked.has(id)).length+[...files].filter(id=>picked.has(id)).length;
        updateFolderSel();
        const missing=folders.size+files.size-restored;
        notice.textContent=fmt(restored)+'개 선택을 복원했습니다.'+(missing?' 현재 불러오지 않은 '+fmt(missing)+'개는 목록을 더 불러온 뒤 다시 복원해 주세요.':'');
        if(typeof snapshot.keep_paths==='string')keepPaths.value=snapshot.keep_paths;
      }catch(e){notice.textContent=e.message;}finally{selectionFile.value='';}
    };
    showPickedFolders.onclick=()=>{
      if(fworking)return;
      workspace?.show('folders',false);workspace?.markLoaded('folders');
      clearTimeout(folderTimer);++frequest;floading=false;fpending=Promise.resolve(true);
      fgroups=[...new Map([...fpicked.values()].map(v=>[v.g.key,v.g])).values()];
      flist.replaceChildren();visibleFolders.clear();fgroups.forEach(g=>flist.append(folderEl(g)));
      foffset=null;fmore.hidden=true;fsum.textContent='선택 보관함 · '+fmt(fgroups.length)+'개 그룹 (필터와 무관)';
      renderFolderNav();updateFolderControls();fp.scrollIntoView({behavior:'smooth',block:'start'});
    };
    showPickedFiles.onclick=()=>{
      workspace?.show('files',false);workspace?.markLoaded('files');
      clearTimeout(fileTimer);++grequest;more.disabled=apply.disabled=false;
      fileGroups=[...new Map([...picked.values()].map(v=>[v.g.key,v.g])).values()];
      list.replaceChildren();visibleFiles.clear();fileGroups.forEach(g=>list.append(groupEl(g)));
      offset=null;more.hidden=true;updateSel();gp.scrollIntoView({behavior:'smooth',block:'start'});
    };
    clearFiles.onclick=()=>{
      picked.forEach(v=>v.box.checked=false);picked.clear();
      list.querySelectorAll('header input[type="checkbox"]').forEach(cb=>{cb.checked=false;cb.indeterminate=false;});updateSel();
    };
    let folderTimer,fileTimer;
    const applyFolderFilter=()=>{ffilter=folderFilters();fprog.textContent='필터를 적용하는 중… 선택은 유지됩니다.';void loadFolders(true);};
    const applyFileFilter=()=>{filter=fileFilters();void loadGroups(true);};
    [fq,fpath].forEach(input=>input.oninput=()=>{clearTimeout(folderTimer);folderTimer=setTimeout(applyFolderFilter,300);});
    [q,filePath].forEach(input=>input.oninput=()=>{clearTimeout(fileTimer);fileTimer=setTimeout(applyFileFilter,300);});
    fmin.onchange=applyFolderFilter;min.onchange=applyFileFilter;
let subsetTimer;const applySubsetFilter=()=>void loadSubsets(true);
[sq,spath].forEach(input=>input.oninput=()=>{clearTimeout(subsetTimer);subsetTimer=setTimeout(applySubsetFilter,300);});
smin.onchange=applySubsetFilter;
autoCheck.onchange=()=>{if(autoCheck.checked){clearTimeout(folderTimer);clearTimeout(fileTimer);clearTimeout(subsetTimer);applyFolderFilter();applyFileFilter();applySubsetFilter();}};
    matchMode.onchange=()=>{clearTimeout(folderTimer);clearTimeout(fileTimer);clearTimeout(subsetTimer);applyFolderFilter();applyFileFilter();applySubsetFilter();};
    updateBtn.onclick=async()=>{if(scanning)return;scanBtn.disabled=updateBtn.disabled=true;try{const result=await call('sync_start',{confirm:true});notice.textContent=result.baseline_required?'Building the initial full baseline; future updates use changes only.':'Incremental update queued.';void watchScan();}catch(e){notice.textContent=e.message;scanBtn.disabled=updateBtn.disabled=false;}};
    scanBtn.onclick=()=>void runScan();
    refresh.onclick=()=>void workspace.refresh();
    fform.onsubmit=e=>{e.preventDefault();clearTimeout(folderTimer);applyFolderFilter();};
    fmore.onclick=()=>void loadFolders(false);
    fall.onclick=()=>void loadAllFolders();
    fpick.onclick=()=>void pickByPath();
    fclear.onclick=()=>{fpicked.forEach(v=>{v.cb.checked=false;});fpicked.clear();fgroups.forEach(updateFolderPreview);updateFolderSel();fprog.textContent='';};
    frecommend.onchange=()=>{
      if(fworking||floading){updateFolderSel();return;}
      const on=frecommend.checked;let skipped=0;
      fgroups.forEach(g=>{if(!setGroupOtherChecks(g,g.keep,on))skipped++;});
      updateFolderSel();
      fprog.textContent=(on?'남김 추천 폴더를 제외한 사본을 체크했습니다.':'남김 추천 이외 사본의 체크를 해제했습니다.')+(skipped?' 일부 사본만 표시된 '+fmt(skipped)+'개 그룹은 그대로 둡니다.':'');
    };
    ftrash.onclick=()=>void trashSelectedFolders();
    ftrashOther.onclick=()=>void trashSelectedFolders(true);
    form.onsubmit=e=>{e.preventDefault();clearTimeout(fileTimer);applyFileFilter();};
    more.onclick=()=>void loadGroups(false);
    trashBtn.onclick=()=>void trash();
    workspace=DriveDupesWorkspace.create({main,top,summaryNodes:[grid,stamp,selectionTools],left:leftPane,right:rightPane,panels:{folders:fp,subsets:sp,files:gp,history:hp},
      filters:{folders:fform,subsets:sform,files:form},preferences,cleanupTools,keywordTools:checkboxTools,mode:matchMode,autoLabel:autoCheckLabel,scope:checkboxScope,folderNav:nav,
      state:()=>({folders:fpicked,files:picked,subsets:spicked,folderGroups:fgroups,fileGroups,subsetGroups:sgroups,working:fworking||sworking||fileWorking}),
      load:kind=>({folders:()=>loadFolders(true),subsets:()=>loadSubsets(true),files:()=>loadGroups(true),history:loadHistory})[kind](),
      status,retry:()=>updateBtn.click(),api:call,bytes,fmt,when,tell:text=>{notice.textContent=text;},
      keywords:()=>keywords(checkboxKeywords.value.split(String.fromCharCode(92)).join('/')),matches,
      matcher:kind=>copyMatcher(kind==='folders'?folderFilters():fileFilters(),fullPath),
      keepFolder:(g,id)=>{if(fworking||floading)return;if(setGroupOtherChecks(g,id,true))updateFolderSel();},
      updateFolder:updateFolderPreview,updateSelections:()=>{updateSel();updateFolderSel();updateSubsetSel();},
      showSelected:kind=>{if(kind==='folders')showPickedFolders.click();else if(kind==='files')showPickedFiles.click();else{sgroups=[...spicked.values()].map(v=>v.g);slist.replaceChildren();sgroups.forEach(g=>slist.append(subsetCard(g,false)));}},
    });
    refresh.click();
  }
  window.AppUIReady.then(()=>AppUI.createApp({id:'google-drive_dupes',title:'Drive Duplicates',
    leftSidebar:{width:260,tabs:[{id:'folders',label:'중복 폴더',active:true,render:host=>host.append(leftPane)}]},
    rightSidebar:{width:300,tabs:[{id:'filters',label:'필터·설정',active:true,render:host=>host.append(rightPane)}]},
    content:{render:mount},statusbar:{}}))
    .catch(()=>{document.getElementById('app-content-body').textContent='Drive Duplicates 화면을 불러오지 못했습니다.';});
})();
