(() => {
  'use strict';
  const APP_ID = 'platform/gpt_worker';
  const RUN_LOG_APP = 'platform/run_log';
  const STATE_META = {
    research_pending: { label: 'Queued', icon: '⏳', step: 0, desc: 'Waiting for a research worker to pick up.' },
    research_claimed: { label: 'Researching', icon: '🔎', step: 1, desc: 'Currently being researched & verified.' },
    ready:            { label: 'Ready to Archive', icon: '📦', step: 2, desc: 'Research verified; waiting for the single archive writer.' },
    archive_claimed:  { label: 'Archiving', icon: '🔒', step: 2, desc: 'Archive writer holds the exclusive lane lease.' },
    archive_hold:     { label: 'Archive Hold', icon: '⚠️', step: 2, desc: 'Paused after an uncertain write or expired lease. Reconcile before next archive.' },
    done:             { label: 'Done', icon: '✓', step: 3, desc: 'Verified and completed.' },
    failed:           { label: 'Failed', icon: '✕', step: 1, desc: 'Stopped after retries or validation failure.' },
    verification_pending: { label: '검증 대기', icon: '⏳', step: 0, desc: '검색 결과가 연결되어 원본 검증을 기다립니다.' },
    verification_running: { label: '원본 점검 중', icon: '🔎', step: 1, desc: '원본 파일, CUE 및 가능한 경우 재생 길이를 읽기 전용으로 확인합니다.' },
    verification_review: { label: '판본·표지 검토', icon: '🔎', step: 1, desc: '검증 단계입니다. 정확한 판본과 표지가 확인되기 전에는 보관하지 않습니다.' },
  };
  const STATES = Object.keys(STATE_META);

  let app, kpisEl, alertEl, chipsEl, toastEl, gridEl, jobListsEl, detailEl, recentRunsEl, logEl;
  let searchInput, stateSelect, eqNsInput, eqKeyInput, autoChk;
  let activeNs = localStorage.getItem('pylon.gpt_worker.ns') || '';
  let allJobs = [];
  let runLogRuns = [];
  let allRecentRuns = [];
  let allWorkerLogEvents = [];
  let runLogEventsByJob = new Map();
  let runLogRunByJob = new Map();
  let logViewMode = 'job'; // 'job' | 'all'
  let selectedJobId = null;
  const jobQueueLanes = {};
  let autoTimer = null;
  let browserQueueBody, browserQueueUpdated, browserQueueBusy = false;
  let lastBrowserQueueRows = null;
  let liveLanesEl, browserLane, workerLane, laneBusy = false, lastLaneKey = '';
  const requestStates = {
    pending: '대기', not_attempted: '대기', permit_active: '요청 준비', receipt_missing: '확인 필요',
    submitted: '전송됨', opened: '열림', result: '결과 있음', no_result: '결과 없음',
    verification_wait: '사람 확인 대기', blocked: '차단', skipped: '건너뜀'
  };

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const btn = (label, fn, primary = false) => {
    const b = el('button', label, primary ? 'btn primary' : 'btn');
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const apiApp = async (appId, op, args = {}) => {
    const d = await AppUIApi.operation(appId, op, args, { timeout: 60000 });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  const api = (op, args = {}) => apiApp(APP_ID, op, args);

  function tell(msg, tone = '') {
    if (toastEl) {
      toastEl.textContent = msg;
      toastEl.className = 'gw-toast' + (tone ? ' ' + tone : '');
    }
    app?.setStatus?.(msg);
  }

  function relTime(ts) {
    if (!ts) return '—';
    const sec = Math.max(0, Math.round(Date.now() / 1000 - ts));
    if (sec < 60) return `${sec}s ago`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
    return `${Math.floor(sec / 86400)}d ago`;
  }
  const fullTime = (ts) => (ts ? new Date(ts * 1000).toLocaleString() : '—');
  function eventTime(ev) {
    const u = ev?.data?.occurred_unix;
    if (typeof u === 'number' && u > 0) return fullTime(u);
    return ev?.at ? new Date(ev.at).toLocaleString() : '—';
  }

  function pill(state) {
    const m = STATE_META[state] || { label: state, icon: '•' };
    const p = el('span', `${m.icon} ${m.label}`, `gw-pill ${state}`);
    p.title = m.desc || state;
    return p;
  }

  function renderRefNode(val) {
    if (!val) return el('span', '—', 'gw-item-sub');
    if (/^https?:\/\//i.test(val)) {
      const a = el('a', val, 'gw-link');
      a.href = val; a.target = '_blank'; a.rel = 'noopener';
      return a;
    }
    return el('span', val);
  }

  function runLogHref(runId) {
    const base = (typeof window.PYLON_STATIC_BASE === 'string') ? window.PYLON_STATIC_BASE : '';
    const srv = new URLSearchParams(location.search).get('server');
    const q = new URLSearchParams();
    if (srv) q.set('server', srv);
    if (runId) q.set('run', runId);
    return `${base}/pages/platform/run_log/?${q.toString()}`;
  }

  async function loadRunLogs() {
    runLogEventsByJob = new Map();
    runLogRunByJob = new Map();
    allWorkerLogEvents = [];
    try {
      const [lrWorker, lrAll] = await Promise.all([
        apiApp(RUN_LOG_APP, 'list_runs', { app: APP_ID, limit: 20 }),
        apiApp(RUN_LOG_APP, 'list_runs', { limit: 15 }),
      ]);
      runLogRuns = lrWorker.runs || [];
      allRecentRuns = lrAll.runs || [];
      for (const r of runLogRuns.slice(0, 8)) {
        const offset = Math.max(0, Number(r.total_events || 0) - 200);
        const det = await apiApp(RUN_LOG_APP, 'get_run', { run_id: r.run_id, offset, limit: 200 });
        for (const ev of det.events || []) {
          allWorkerLogEvents.push(ev);
          const keys = new Set([ev.item_id, ev?.data?.item_key].filter(Boolean));
          for (const k of keys) {
            if (!runLogEventsByJob.has(k)) runLogEventsByJob.set(k, []);
            runLogEventsByJob.get(k).push(ev);
            runLogRunByJob.set(k, r.run_id);
          }
        }
      }
      allWorkerLogEvents.sort((a, b) => (b.seq || 0) - (a.seq || 0));
    } catch (_) {
      // Run Log may be unavailable or empty; degrade gracefully.
    }
  }

  function renderRecentRuns() {
    if (!recentRunsEl) return;
    recentRunsEl.replaceChildren();
    if (!allRecentRuns.length) {
      recentRunsEl.append(el('div', 'No Run Logs recorded yet.', 'gw-item-sub'));
      return;
    }
    for (const r of allRecentRuns) {
      const card = el('div', null, 'gw-tl-item');
      const top = el('div', null, 'gw-tl-top');
      const left = el('div', null, 'gw-actions');
      left.append(
        el('span', r.app || 'generic', 'gw-pill ready'),
        el('span', r.run_id, 'gw-tl-kind'),
      );
      const right = el('div', null, 'gw-actions');
      right.append(
        el('span', `${r.total_events || 0} events · ${r.updated_at ? new Date(r.updated_at).toLocaleString() : ''}`, 'gw-tl-time'),
      );
      const openLink = el('a', 'Open ↗', 'gw-link');
      openLink.href = runLogHref(r.run_id);
      openLink.target = '_blank';
      openLink.rel = 'noopener';
      right.append(openLink);
      top.append(left, right);
      card.append(top);
      recentRunsEl.append(card);
    }
  }

  async function openLinkedJob(link) {
    const id=link.job_id;
    const findCard=()=>document.getElementById('gw-job-'+id);
    try {
      let j=allJobs.find(x=>x.id===id);
      if (!j) {
        const response=await api('get_job',{job_id:id,all_owners:true});
        j=response.job;
        if(!j) throw new Error('작업을 찾을 수 없습니다.');
      }
      const detailJob=j;
      selectedJobId=j.id;
      renderTable();
      renderDetail(detailJob);
      (findCard() || detailEl).scrollIntoView({behavior:'smooth',block:'center'});
      if (!findCard()) {
        detailEl.tabIndex=-1;
        detailEl.focus({preventScroll:true});
      }
    } catch (e) {
      tell('연결된 Job을 열지 못했습니다: '+e.message,'err');
    }
  }
  const handoffStatesKst = {
    ready:'보관 대기', archive_claimed:'보관 중', archive_hold:'보관 보류',
    done:'보관 완료', failed:'처리 실패', research_pending:'검증 대기', research_claimed:'검증 중'
  };

  async function openBrowserResult(batch,row,opener) {
    const dlg = el('dialog',null,'gw-result-dialog');
    dlg.setAttribute('aria-labelledby','gw-result-title');
    const heading = el('h3',row.label);
    heading.id = 'gw-result-title';
    const bar = el('div',null,'gw-browser-card-top');
    bar.append(heading,btn('닫기',() => dlg.close()));
    const body = el('div','결과 불러오는 중…','gw-result-body');
    dlg.append(bar,body);
    dlg.addEventListener('close',() => { dlg.remove(); if (opener?.isConnected) opener.focus(); },{once:true});
    document.body.append(dlg);
    dlg.showModal();
    try {
      if (!row.has_capture) {
        body.textContent = '이 URL에 저장된 결과 캡처가 없습니다.';
        return;
      }
      const result = await api('browser_result_get',{evidence_ref:batch,job_id:row.item,all_owners:true});
      if (!dlg.open) return;
      body.replaceChildren();
      if (!result.has_capture) { body.textContent = '이 URL에 저장된 결과 캡처가 없습니다.'; return; }
      const when = new Date(result.captured_ms).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
      body.append(el('p',`캡처 ${when} KST · 공개 결과 링크만 표시합니다. 전체 페이지 원본은 아닙니다.`,'gw-item-sub'));
      const list = el('ol');
      for (const v of result.results || []) {
        const item = el('li'), link = el('a',v.title,'gw-link');
        try { if (new URL(v.url).protocol === 'https:') link.href = v.url; } catch (_) {}
        link.target='_blank'; link.rel='noopener noreferrer';
        item.append(link); list.append(item);
      }
      if (!(result.results || []).length) body.append(el('p','캡처할 공개 결과 링크가 없었습니다.'));
      else body.append(list);
      const raw = el('details',null,'gw-details-box');
      raw.append(el('summary','정리된 HTML 소스'),el('pre',result.html || '', 'gw-result-source'));
      body.append(raw);
    } catch (err) {
      if (dlg.open) body.textContent = '결과를 불러오지 못했습니다: ' + err.message;
    }
  }

  function liveLaneRows(browser, worker, now = Date.now()) {
    const fresh = sample => sample && !sample.error && now - sample.at <= 20000;
    const state = (title, active, wait, hold, opts = {}) => {
      const label = active ? opts.active || '진행 중' : hold ? opts.hold || '확인 필요' : wait ? '대기 중' : '작업 없음';
      const tone = active ? 'active' : hold ? 'hold' : wait ? 'wait' : 'idle';
      return [title, label, tone, opts.detail || [active && ('진행 ' + active),
        wait && ('대기 ' + wait), hold && ((opts.hold || '확인 필요') + ' ' + hold)].filter(Boolean).join(' · ') ||
        '진행 중인 항목 없음'];
    };
    const names = ['브라우저 요청', '원본·판본 검토', 'Pylon 보관'];
    const lanes = names.map(n => [n, '상태 확인 중', 'unknown', '현재 상태를 확인하지 못했습니다.']);
    if (fresh(browser)) {
      let sent = 0, permit = 0, wait = 0, hold = 0;
      for (const row of browser.rows) {
        const age = now - Number(row.submitted_ms || row.updated_ms || 0);
        const permitAge = now - Number(row.permit_ms || row.updated_ms || 0);
        if (row.state === 'submitted' && age >= 0 && age <= 120000) sent++;
        else if (row.state === 'permit_active' && permitAge >= 0 && permitAge <= 10000) permit++;
        else if (['verification_wait','blocked','receipt_missing','opened','submitted'].includes(row.state)) hold++;
        else if (['pending','not_attempted','permit_active'].includes(row.state)) wait++;
      }
      lanes[0] = state(names[0], sent + permit, wait, hold, {
        active: sent ? '진행 중' : '요청 준비',
        detail: [sent && ('결과 수신 중 ' + sent), permit && ('요청 준비 ' + permit),
          wait && ('대기 ' + wait), hold && ('확인 필요 ' + hold)].filter(Boolean).join(' · ')
      });
    }
    if (fresh(worker)) {
      const count = name => Math.max(0, Number(worker.counts[name]) || 0);
      const active = count('verification_running') + count('research_claimed');
      const wait = count('verification_pending') + count('research_pending');
      const review = count('verification_review');
      const split = worker.verificationBreakdown;
      const reviewLines = split && [
        split.edition_review && ('판본·표지 대기 ' + split.edition_review),
        split.evidence_conflict && ('원본 불일치 ' + split.evidence_conflict),
        split.writer_support && ('멀티 CD 보관기 대기 ' + split.writer_support),
        split.preserved_variant && ('원본 보존 ' + split.preserved_variant)
      ].filter(Boolean);
      const waiting = split ? Math.max(0, review - (split.preserved_variant || 0)) : review;
      lanes[1] = state(names[1], active, wait + waiting, 0, {detail: [
        active && ('조사·점검 ' + active), wait && ('시작 대기 ' + wait), ...(reviewLines || [review && ('판본·표지 대기 ' + review)]),
      ].filter(Boolean).join(' · ')});
      lanes[2] = state(names[2], count('archive_claimed'), count('ready'), count('archive_hold'), {hold:'보류'});
    }
    return lanes;
  }

  function laneActivityLines(browser, worker, now = Date.now()) {
    const fmt = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
    const clock = ms => fmt.format(ms) + ' KST';
    const sampleFresh = v => v && !v.error && now - v.at <= 20000;
    const recent = (what, ms, name) => ms > 0 ? what + ' ' + clock(ms) + (name ? ' · ' + name : '') : '';
    const rows = browser?.rows || [];
    const nameByItem = new Map(rows.map(r => [r.item, r.label]));
    const byTimestamp = (a, b) => b.ms - a.ms;
    const newest = (list) => [...list].sort(byTimestamp)[0];
    const browserDone = newest(rows.filter(r => ['result','no_result'].includes(r.state) && r.observed_ms)
      .map(r => ({ms:r.observed_ms,name:r.label})));
    const liveSearch = newest(rows.filter(r => ['submitted','permit_active'].includes(r.state))
      .map(r => ({ms:r.state==='submitted' ? r.submitted_ms : r.permit_ms,name:r.label,state:r.state}))
      .filter(r => r.ms>0 && now-r.ms>=0 && now-r.ms<=(r.state==='submitted'?120000:10000)));
    const jobName = j => nameByItem.get(String(j.item_key || '').split('/').pop()) || (j.id ? 'Job #' + j.id.slice(0, 8) : '');
    const latestJob = (jobs, allowed) => newest((jobs || []).filter(j => allowed(j.state,j))
      .map(j => ({ms:Number(j.updated) * 1000,name:jobName(j)})));
    const verify = latestJob(worker?.verification, (st,j) => st==='done' && String(j.result_ref || '').startsWith('archive-job/'));
    const archive = latestJob(worker?.archives, st => st==='done');
    const activeArchive = latestJob(worker?.activeArchive, st => st==='archive_claimed');
    const activeVerify = latestJob(worker?.activeVerify, st => st==='verification_running');
    return [
      !sampleFresh(browser) ? [] : [
        liveSearch && recent(liveSearch.state==='submitted'?'현재 검색':'현재 요청 준비',liveSearch.ms,liveSearch.name),
        browserDone && recent('최근 검색 종료',browserDone.ms,browserDone.name),
        '표시 중인 회차 합계 · Google 요청 사이에는 대기할 수 있음',
      ].filter(Boolean),
      !sampleFresh(worker) ? [] : [
        activeVerify && recent('현재 원본 점검',activeVerify.ms,activeVerify.name),
        verify && recent('최근 판본 검토 통과',verify.ms,verify.name),
        '원본 점검과 표지·판본 대조는 별도 단계',
      ].filter(Boolean),
      !sampleFresh(worker) ? [] : [
        activeArchive && recent('현재 보관 시작',activeArchive.ms,activeArchive.name),
        archive && recent('최근 보관 완료',archive.ms,archive.name),
        '검색과 별도로 실행 · 대기는 다음 보관 차례',
      ].filter(Boolean)
    ];
  }

  function renderLiveLanes() {
    if (!liveLanesEl) return;
    const lanes = liveLaneRows(browserLane, workerLane);
    const activity = laneActivityLines(browserLane, workerLane);
    const key = JSON.stringify([lanes,activity]);
    if (key === lastLaneKey) return;
    lastLaneKey = key;
    const grid = el('div', null, 'gw-lane-list');
    for (const [i, [name, state, tone, detail]] of lanes.entries()) {
      const card = el('div', null, 'gw-lane-card ' + tone);
      const link = el('a', name, 'gw-lane-name gw-link');
      link.href = '#gw-queue-' + ['browser','verification','archive'][i];
      card.append(link, el('strong', state, 'gw-lane-badge'),
        el('div', detail, 'gw-lane-detail'));
      if (activity[i].length) {
        const body = el('div', null, 'gw-lane-activity');
        for (const [n,line] of activity[i].entries()) body.append(el('div',line,n===activity[i].length-1?'gw-lane-note':'gw-lane-recent'));
        card.append(body);
      }
      grid.append(card);
    }
    liveLanesEl.replaceChildren(el('h3', '현재 큐 상태'),
      el('p','각 단계는 독립적으로 진행됩니다. 대기 중에도 최근 처리 기록이 표시됩니다.','gw-lane-intro'),grid);
  }

  async function refreshLiveJobCounts() {
    if (laneBusy || document.hidden) return;
    laneBusy = true;
    try {
      const list = (namespace,state) => api('list_jobs',{namespace,state,limit:8,all_owners:true})
        .then(x=>x.jobs || []).catch(()=>[]);
      const status = await api('status', {all_owners:true});
      const counts = status.counts || {};
      const active = (namespace,state) => counts[state] ? list(namespace,state) : Promise.resolve([]);
      workerLane = {...workerLane, at: Date.now(), error: false, counts, verificationBreakdown: status.verification_breakdown};
      renderLiveLanes();
      const [archives,verification,activeArchive,activeVerify] = await Promise.all([
        list('music-archive-research','done'), list('music-release-verification','done'),
        active('music-archive-research','archive_claimed'), active('music-release-verification','verification_running')
      ]);
      workerLane = {...workerLane, archives, verification, activeArchive, activeVerify};
    } catch (_) {
      workerLane = {error:true};
    } finally {
      laneBusy = false;
      renderLiveLanes();
    }
  }

  async function refreshBrowserQueue() {
    if (!browserQueueBody || browserQueueBusy || document.hidden) return;
    browserQueueBusy = true;
    try {
      const data = await api('browser_queue', { all_owners: true });
      const groups = data.batches || [];
      browserLane = {at: Date.now(), rows: groups.flatMap(group => group.rows || [])};
      renderLiveLanes();
      browserQueueUpdated.textContent = '5초마다 갱신 · ' + new Date(data.as_of_ms).toLocaleTimeString('ko-KR', {timeZone:'Asia/Seoul'}) + ' KST';
      const snapshot = JSON.stringify(groups);
      if (snapshot === lastBrowserQueueRows) return;
      lastBrowserQueueRows = snapshot;
      const previous = new Map(Array.from(browserQueueBody.children, old => [old.dataset.round, old]));
      const fmt = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
      const displayTime = t => typeof t === 'number' && t > 0 ? fmt.format(t) : null;
      const isDone = row => ['result','no_result','skipped'].includes(row.state);

      const fragment = document.createDocumentFragment();
      if (!groups.length) fragment.append(el('p', '등록된 브라우저 요청이 없습니다.', 'gw-item-sub'));
      for (const [i, b] of groups.entries()) {
        const block = el('details', null, 'gw-browser-batch');
        block.open = previous.has(b.evidence_ref) ? previous.get(b.evidence_ref).open : i === 0;
        block.dataset.round = b.evidence_ref;
        const time = b.evidence_ref.slice(8,28).replace(/T(\d\d)-(\d\d)-(\d\d)Z$/, 'T$1:$2:$3Z');
        const dt = new Date(time);
        const title = Number.isNaN(dt.getTime()) ? b.evidence_ref.slice(8) : dt.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) + ' KST';
        block.append(el('summary', `${title} · URL ${b.total}개 · 대기/진행 ${b.pending} · 확인 필요 ${b.attention} · 종료 ${b.finished}`));
        const summary = el('div', `실제 Google 요청 ${b.google_sent}건 · 서로 다른 쿼리 종료 ${b.google_finished}/${b.goal} · 등록 목표 ${b.google_planned}/${b.goal}`, 'gw-browser-metrics');
        const run = el('a', 'Run Log ↗', 'gw-link');
        run.href = runLogHref(b.evidence_ref.slice(8)); run.target = '_blank'; run.rel = 'noopener noreferrer';
        if (typeof b.linked_jobs==='number') summary.append(document.createTextNode(
          ` · 이 회차 보관 접수 ${b.linked_jobs}건 · 검색 결과 있으나 보관 미접수 ${b.unsubmitted_results || 0}개 · 검증 Job ${b.verification_jobs || 0}개`));
        summary.append(document.createTextNode(' · '), run);
        block.append(summary);
        const grid = el('div', null, 'gw-browser-columns');
        const numbered = b.rows.map((row,j) => ({row,ordinal:j+1}));
        const waiting = numbered.filter(v => !isDone(v.row));
        const finished = numbered.filter(v => isDone(v.row)).sort((x,y) =>
          (y.row.observed_ms || y.row.permit_ms || 0) - (x.row.observed_ms || x.row.permit_ms || 0) || y.ordinal-x.ordinal);
        const drawColumn = (heading,rows,kind) => {
          const col = el('section', null, 'gw-browser-column');
          col.setAttribute('aria-label', heading);
          col.append(el('h4', `${heading} (${rows.length})`, 'gw-browser-column-title'));
          const list = el('div', null, 'gw-browser-list ' + kind);
          if (!rows.length) list.append(el('p', '아직 URL이 없습니다.', 'gw-item-sub'));
          for (const {row,ordinal} of rows) {
            const wrap = el('div', null, 'gw-browser-card');
            const top = el('div', null, 'gw-browser-card-top');
            top.append(el('span', `${ordinal}. ${row.label}`, 'gw-browser-label'), el('span', requestStates[row.state] || row.state, 'gw-pill ' +
              (isDone(row) ? 'done' : row.state === 'blocked' || row.state === 'verification_wait' ? 'archive_hold' : 'ready')));
            const link = el('a', row.url, 'gw-link gw-browser-url');
            try {
              const parsed = new URL(row.url);
              if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) link.href = row.url;
            } catch (_) { /* display as text */ }
            link.target = '_blank'; link.rel = 'noopener noreferrer';
            const dates = [row.source === 'google' ? 'Google' : 'Pylon 검토', '등록 ' + (displayTime(row.created_ms) || '—')];
            if (row.submitted_ms) dates.push('전송 확인 ' + displayTime(row.submitted_ms));
            else if (row.permit_ms) dates.push('요청 허가 ' + displayTime(row.permit_ms));
            if (row.observed_ms) dates.push((isDone(row) ? '완료 확인 ' : '상태 확인 ') + displayTime(row.observed_ms));
            else if (isDone(row)) dates.push('완료 시각 기록 없음');
            wrap.append(top,link,el('div',dates.join(' · '),'gw-browser-dates'));
            if (isDone(row)) {
              const view = btn(row.has_capture ? '결과 보기' : '캡처 없음',() => void openBrowserResult(b.evidence_ref,row,view));
              view.classList.add('gw-capture-button');
              wrap.append(view);
            }
            const transition=el('div',null,'gw-browser-handoff');
            if (row.jobs?.length) {
              transition.append(el('span','작업 큐로 전달 →','gw-item-sub'));
              for (const j of row.jobs) {
                const tag=btn(`${handoffStatesKst[j.state] || j.state} · #${j.job_id.slice(0,8)}${j.same_batch ? '' : ' (다른 회차)'}`,()=>void openLinkedJob(j));
                tag.title=(j.reason ? j.reason+' · ' : '')+'연결된 Job 열기';
                transition.append(tag);
              }
            } else if (row.verification_job) {
              const j=row.verification_job;
              transition.append(el('span','검증 큐로 전달 →','gw-item-sub'));
              const b=btn(`${STATE_META[j.state]?.label || j.state} · #${j.job_id.slice(0,8)}`,()=>void openLinkedJob(j));
              b.title='검증 Job 상세 열기';
              transition.append(b);
              if (j.state==='verification_review') transition.append(el('span','보관 전 확인 필요','gw-item-sub'));
            } else if (row.handoff_status==='not_submitted') {
              transition.append(el('span','보관 미접수 · 검증 완료 후 접수','gw-item-sub'));
            } else if (row.handoff_status==='reference_only') {
              transition.append(el('span','참고 URL · 음반별 Job과 별개','gw-item-sub'));
            } else if (row.handoff_status==='no_result') {
              transition.append(el('span','검색 결과 없음 · Job 미생성','gw-item-sub'));
            }
            if (transition.childNodes.length) wrap.append(transition);
            list.append(wrap);
          }
          col.append(list);
          const prior = previous.get(b.evidence_ref)?.querySelector('.gw-browser-list.'+kind);
          col.savedScroll = prior?.scrollTop || 0;
          return col;
        };
        grid.append(drawColumn('대기·진행·확인 필요',waiting,'waiting'),drawColumn('완료 URL',finished,'finished'));
        block.append(grid); fragment.append(block);
      }
      browserQueueBody.replaceChildren(fragment);
      for (const col of browserQueueBody.querySelectorAll('.gw-browser-column')) col.querySelector('.gw-browser-list').scrollTop = col.savedScroll;

    } catch (e) {
      browserLane = {error:true};
      renderLiveLanes();
      browserQueueUpdated.textContent = '브라우저 요청 목록을 불러오지 못했습니다: ' + e.message;
    } finally {
      browserQueueBusy = false;
    }
  }

  function renderKpis(counts, cap) {
    kpisEl.replaceChildren();
    const c = (k) => Number(counts?.[k] || 0);
    const total = Object.values(counts || {}).reduce((a, b) => a + Number(b || 0), 0);
    const inProg = c('research_claimed') + c('verification_running') + c('archive_claimed');
    const ready = c('ready');
    const done = c('done');
    const attention = c('archive_hold') + c('failed');
    const totalLogEvents = runLogRuns.reduce((a, r) => a + Number(r.total_events || 0), 0);

    const cards = [
      { label: 'Total Jobs', val: total, hint: `Archive limit: ${cap ?? 1} / namespace`, cls: '' },
      { label: 'Completed', val: done, hint: total ? `${Math.round((done / total) * 100)}% finished` : 'No jobs yet', cls: done ? 'ok' : '' },
      { label: 'In Progress', val: inProg, hint: [c('research_claimed') + ' researching', c('verification_running') + ' checking originals', c('archive_claimed') + ' archiving'].join(' · '), cls: inProg ? 'warn' : '' },
      { label: 'Ready to Archive', val: ready, hint: 'Verified & waiting for archive lane', cls: '' },
      { label: 'Run Log Events', val: totalLogEvents, hint: `${runLogRuns.length} synced worker run(s)`, cls: totalLogEvents ? 'ok' : '' },
      { label: 'Needs Attention', val: attention, hint: `${c('archive_hold')} archive hold · ${c('failed')} failed`, cls: attention ? 'err' : '' },
    ];
    for (const k of cards) {
      const box = el('div', null, 'gw-kpi ' + k.cls);
      box.append(el('div', k.label, 'gw-kpi-label'), el('div', String(k.val), 'gw-kpi-val'), el('div', k.hint, 'gw-kpi-hint'));
      kpisEl.append(box);
    }

    alertEl.replaceChildren();
    alertEl.style.display = c('archive_hold') > 0 ? 'flex' : 'none';
    if (c('archive_hold') > 0) {
      alertEl.append(
        el('div', `⚠️ ${c('archive_hold')} job(s) are in Archive Hold. Verify the destination state and click a held job to reconcile before archiving resumes.`),
        btn('Show Held Jobs', () => { stateSelect.value = 'archive_hold'; void refresh(); }),
      );
    }
  }

  function renderNamespaces(namespaces) {
    chipsEl.replaceChildren();
    const total = (namespaces || []).reduce((a, x) => a + (x.count || 0), 0);
    const addChip = (label, ns) => {
      const b = el('button', label, 'gw-chip' + (activeNs === ns ? ' active' : ''));
      b.type = 'button';
      b.onclick = () => {
        activeNs = ns;
        localStorage.setItem('pylon.gpt_worker.ns', ns);
        if (eqNsInput && ns) eqNsInput.value = ns;
        void refresh();
      };
      chipsEl.append(b);
    };
    addChip(`All namespaces (${total})`, '');
    for (const item of namespaces || []) {
      addChip(`${item.namespace} (${item.count})`, item.namespace);
    }
  }

  function filteredJobs() {
    const q = (searchInput?.value || '').trim().toLowerCase();
    if (!q) return allJobs;
    return allJobs.filter((j) =>
      [j.item_key, j.namespace, j.state, j.evidence_ref, j.result_ref, j.reason, j.id, j.display_title, j.archive_location?.path]
        .some((v) => String(v || '').toLowerCase().includes(q)));
  }

  function renderDetail(job) {
    detailEl.replaceChildren();
    if (!job) {
      gridEl.classList.remove('has-detail');
      detailEl.style.display = 'none';
      return;
    }
    gridEl.classList.add('has-detail');
    detailEl.style.display = 'flex';

    const head = el('div', null, 'gw-detail-head');
    const titleWrap = el('div');
    titleWrap.append(el('h3', job.display_title || job.item_key, 'gw-detail-title'), el('div', `${job.namespace} · updated ${relTime(job.updated)}`, 'gw-item-sub'));
    const closeBtn = btn('✕', () => { selectedJobId = null; renderTable(); renderDetail(null); });
    head.append(titleWrap, closeBtn);

    const m = STATE_META[job.state] || { step: 0, desc: '' };
    const steps = el('div', null, 'gw-steps');
    ['1. Queued', '2. Research', '3. Archive', '4. Done'].forEach((label, idx) => {
      let cls = 'gw-step';
      if (job.state === 'done' || idx < m.step) cls += ' done';
      else if (idx === m.step) cls += (job.state === 'archive_hold' || job.state === 'failed') ? ' hold' : ' active';
      steps.append(el('div', label, cls));
    });

    const desc = el('div', m.desc, 'gw-item-sub');

    const kv = el('div', null, 'gw-kv');
    const row = (k, nodeOrText) => {
      kv.append(el('div', k, 'gw-kv-k'));
      const v = el('div', null, 'gw-kv-v');
      if (typeof nodeOrText === 'string') v.textContent = nodeOrText;
      else v.append(nodeOrText);
      kv.append(v);
    };
    row('Status', pill(job.state));
    if (job.lane === 'archive') row('보관 위치', archiveLocation(job));
    if (job.verification_exception) row('예외 인계', verificationException(job));
    if (job.archive_job_id) row('연결된 보관 작업', linkedArchiveButton(job));
    row('Namespace', job.namespace);
    row('Job ID', job.id);
    row('Attempts / Fence', `${job.attempts} attempt(s) · fence #${job.fence}`);
    row('Evidence Ref', renderRefNode(job.evidence_ref));
    row('Result Ref', renderRefNode(job.result_ref));
    row('Reason', job.reason || '—');
    row('Created', fullTime(job.created));
    row('Updated', fullTime(job.updated));
    if (job.owner_short) row('Worker Owner', job.owner_short);

    detailEl.append(head, steps, desc, kv);

    if (job.state === 'archive_hold') {
      const box = el('div', null, 'gw-actions');
      box.append(
        btn('✓ Mark Verified Committed', () => reconcile(job.id, 'verified_committed'), true),
        btn('↺ Mark Verified No Effect', () => reconcile(job.id, 'verified_no_effect')),
      );
      detailEl.append(box);
    }

    // Linked Run Log timeline
    const jobEvents = runLogEventsByJob.get(job.id) || runLogEventsByJob.get(job.item_key) || [];
    const shownEvents = logViewMode === 'all' ? allWorkerLogEvents : [...jobEvents].reverse();
    const linkedRunId = runLogRunByJob.get(job.id) || runLogRuns[0]?.run_id || '';
    const secHead = el('div', null, 'gw-section-head');
    secHead.append(el('h4', `Run Log History`, 'gw-section-title'));
    const secActs = el('div', null, 'gw-actions');
    const bJob = el('button', `This Job (${jobEvents.length})`, 'gw-chip' + (logViewMode === 'job' ? ' active' : ''));
    bJob.type = 'button';
    bJob.onclick = () => { logViewMode = 'job'; renderDetail(job); };
    const bAll = el('button', `All Worker (${allWorkerLogEvents.length})`, 'gw-chip' + (logViewMode === 'all' ? ' active' : ''));
    bAll.type = 'button';
    bAll.onclick = () => { logViewMode = 'all'; renderDetail(job); };
    secActs.append(bJob, bAll, btn('↻ Sync & Refresh', () => syncLog()));
    if (linkedRunId) {
      const openLink = el('a', 'Open in Run Log ↗', 'gw-link');
      openLink.href = runLogHref(linkedRunId);
      openLink.target = '_blank';
      openLink.rel = 'noopener';
      secActs.append(openLink);
    }
    secHead.append(secActs);
    detailEl.append(secHead);

    const tl = el('div', null, 'gw-timeline');
    if (!shownEvents.length) {
      tl.append(el('div', 'No synced Run Log events yet. Click "Sync & Refresh" to drain queued audit events.', 'gw-item-sub'));
    } else {
      for (const ev of shownEvents) {
        const card = el('div', null, 'gw-tl-item');
        const top = el('div', null, 'gw-tl-top');
        const left = el('div', null, 'gw-actions');
        left.append(el('span', `#${ev.seq} ${ev.kind}`, 'gw-tl-kind'), pill(ev.status || 'info'));
        top.append(left, el('span', eventTime(ev), 'gw-tl-time'));
        card.append(top);
        if (ev.message) card.append(el('div', ev.message, 'gw-tl-msg'));
        tl.append(card);
      }
    }
    detailEl.append(tl);
  }

  const isTerminalJob = j => ['done','failed','pilot_done','pilot_failed'].includes(j.state);
  const jobKst = t => t ? new Date(t*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}) : '—';
  const jobFilterKey = () => JSON.stringify([activeNs,stateSelect.value]);
  let quickJobBusy = false;

  function verificationException(job) {
    const x = job.verification_exception;
    const box = el('div', null, 'gw-verification-exception');
    if (x.kind === 'preserved_variant') {
      box.append(el('strong', '같은 판본 보관됨 · 원본은 보존'));
      if (typeof x.kept_folder_url === 'string' && /^https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]{18,100}$/.test(x.kept_folder_url)) {
        const a = el('a', '기존 Music2 폴더 열기 ↗', 'gw-link');
        a.href = x.kept_folder_url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        box.append(a);
      }
      return box;
    }
    if (x.kind !== 'multidisc') return box;
    box.append(el('strong', x.handoff_to === 'pylon_multidisc_support'
      ? 'Pylon 보관기 지원 대기' : 'Dot 확인 필요'));
    box.append(el('span', `멀티 CD ${x.disc_count}장 · CUE ${x.verified_cues}/${x.disc_count} · 재생 길이 ${x.exact_durations}/${x.disc_count}`));
    if (x.dot_receipt) {
      box.append(el('span', x.dot_receipt.decision === 'layout_confirmed'
        ? 'Dot이 디스크 구성을 확인함 · 폴더 이동 없음' : x.dot_receipt.decision === 'edition_confirmed'
          ? '판본·표지 확인 완료 · 폴더 이동 없음' : '추가 확인 필요 · 폴더 이동 없음'));
      if (x.dot_receipt.evidence_ref) box.append(renderRefNode(x.dot_receipt.evidence_ref));
    }
    return box;
  }

  function archiveLocation(job) {
    const info = job.archive_location;
    const section = el('div', null, 'gw-archive-location');
    if (!info?.path) {
      section.append(el('span', '확인된 보관 경로 정보 없음', 'gw-item-sub'));
      return section;
    }
    section.append(el('span', info.verified ? '보관 경로' : '예정 경로', 'gw-archive-location-label'),
      el('span', info.path, 'gw-archive-path'));
    const target = info.verified ? info.folder_url : info.parent_url;
    if (typeof target === 'string' && /^https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]{18,100}$/.test(target)) {
      const link = el('a', info.verified ? 'Drive 앨범 폴더 열기 ↗' : 'Drive 대상 시리즈 폴더 열기 ↗', 'gw-link');
      link.href = target;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      section.append(link);
    }
    return section;
  }

  function linkedArchiveButton(job) {
    return btn('보관 큐 작업 보기 →', () => openLinkedJob({ job_id: job.archive_job_id }));
  }

  async function loadJobLists() {
    const args = {all_owners:true,limit:100,
      ...(activeNs ? {namespace:activeNs} : {}),
      ...(stateSelect.value ? {state:stateSelect.value} : {})};
    const lanes = ['verification','archive'];
    const groups = ['active','terminal'];
    const responses = await Promise.all(lanes.flatMap(lane => groups.map(group =>
      api('list_jobs', {...args, lane, group}).then(result =>
        (result.jobs || []).filter(j => j.lane === lane && isTerminalJob(j) === (group === 'terminal'))))));
    return responses.flat();
  }

  function renderTable() {
    const total = filteredJobs();
    const make = (name,items,kind) => {
      const prior = jobListsEl.querySelector('.gw-browser-list.'+kind)?.scrollTop || 0;
      const box = el('section',null,'gw-browser-column');
      box.setAttribute('aria-label',name);
      box.append(el('h4',`${name} (${items.length})`,'gw-browser-column-title'));
      const list = el('div',null,'gw-browser-list '+kind);
      if (!items.length) list.append(el('p','표시할 Job이 없습니다.','gw-item-sub'));
      for (const j of items) {
        const card = el('article',null,'gw-browser-card gw-job-card'+(j.id===selectedJobId?' selected':''));
        card.id='gw-job-'+j.id;
        const top = el('div',null,'gw-browser-card-top');
        const select = btn(j.display_title || j.item_key,()=>{selectedJobId=j.id;renderTable();renderDetail(j);});
        select.classList.add('gw-job-select');
        select.setAttribute('aria-pressed', String(j.id===selectedJobId));
        const statusLabel = j.state === 'done' ?
          (j.lane === 'archive' ? '보관 완료' : '검토 완료') : handoffStatesKst[j.state];
        const status = pill(j.state);
        if (statusLabel) status.textContent = statusLabel;
        top.append(select,status);
        const meta = [j.namespace,`#${j.id.slice(0,8)}`,`시도 ${j.attempts}회`];
        if(j.reason) meta.push(j.reason);
        const timestamps = [`등록 ${jobKst(j.created)}`,`${isTerminalJob(j)?'종료':'갱신'} ${jobKst(j.updated)} KST`];
        card.append(top,el('div',meta.join(' · '),'gw-browser-dates'),el('div',timestamps.join(' · '),'gw-browser-dates'));
        if (j.lane === 'archive') card.append(archiveLocation(j));
        if (j.verification_exception) card.append(verificationException(j));
        if (j.archive_job_id) card.append(linkedArchiveButton(j));
        else if (j.result_ref || j.evidence_ref) card.append(renderRefNode(j.result_ref || j.evidence_ref));
        list.append(card);
      }
      box.append(list);
      return {box,list,prior};
    };
    for (const [lane, host] of Object.entries(jobQueueLanes)) {
      const jobs = total.filter(j => j.lane === lane);
      const active = make('대기·진행·보류', jobs.filter(j => !isTerminalJob(j)), lane+'-active');
      const terminal = make('완료·실패', jobs.filter(isTerminalJob), lane+'-terminal');
      host.replaceChildren(active.box, terminal.box);
      active.list.scrollTop = active.prior;
      terminal.list.scrollTop = terminal.prior;
    }
  }

  async function refreshJobColumns() {
    if (document.hidden || quickJobBusy || !jobListsEl) return;
    quickJobBusy=true;
    const key=jobFilterKey();
    try {
      const jobs=await loadJobLists();
      if (key!==jobFilterKey() || JSON.stringify(jobs)===JSON.stringify(allJobs)) return;
      const before=allJobs.find(j=>j.id===selectedJobId);
      allJobs=jobs;
      const selected=allJobs.find(j=>j.id===selectedJobId);
      if(!selected) selectedJobId=null;
      renderTable();
      if (JSON.stringify(before)!==JSON.stringify(selected)) renderDetail(selected || null);
    } catch (_) { /* Existing list stays visible; use Refresh for detailed error. */ }
    finally { quickJobBusy=false; }
  }

  async function refresh() {
    tell('Refreshing GPT Worker queue & Run Log…');
    try {
      const [st, ls] = await Promise.all([
        api('status', { all_owners: true }),
        loadJobLists(),
        loadRunLogs(),
      ]);
      renderKpis(st.counts || {}, st.archive_capacity_per_namespace);
      renderNamespaces(st.namespaces || []);
      allJobs = ls || [];

      if (selectedJobId && !allJobs.some((x) => x.id === selectedJobId)) {
        selectedJobId = null;
      }
      renderTable();
      renderDetail(allJobs.find((x) => x.id === selectedJobId) || null);
      renderRecentRuns();
      tell(`Showing ${allJobs.length} job(s)${activeNs ? ` in "${activeNs}"` : ' across all namespaces'} · synced with Run Log · ${new Date().toLocaleTimeString()}`, 'ok');
    } catch (e) {
      tell('Failed to load queue: ' + e.message, 'err');
      logEl.textContent = e.message;
    }
  }

  async function enqueueItem() {
    const ns = (eqNsInput.value || activeNs || '').trim();
    const key = (eqKeyInput.value || '').trim();
    if (!ns || !key) { tell('Please enter both namespace and item key.', 'err'); return; }
    try {
      const r = await api('enqueue', { namespace: ns, item_key: key, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      eqKeyInput.value = '';
      tell(r.created ? `Enqueued "${key}" into "${ns}".` : `"${key}" already exists in "${ns}".`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Enqueue failed: ' + e.message, 'err');
    }
  }

  async function reconcile(jobId, review) {
    const ref = window.prompt(`Enter a verification reference for "${review}" on job ${jobId.slice(0, 8)}:`, 'manual-ui-verified');
    if (!ref) return;
    try {
      const r = await api('reconcile_archive', { job_id: jobId, review, review_ref: ref, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Reconciled job ${jobId.slice(0, 8)} as ${review}.`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Reconcile failed: ' + e.message, 'err');
    }
  }

  async function syncLog() {
    tell('Syncing worker outbox to Run Log…');
    try {
      const r = await api('sync_log', { all_owners: true, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      await refresh();
      tell(`Synced ${r.pushed || 0} new event(s) to Run Log (${r.duplicates || 0} already synced, cursor #${r.after}).`, 'ok');
    } catch (e) {
      logEl.textContent = e.message;
      tell('Sync failed: ' + e.message, 'err');
    }
  }

  async function verifyRunner() {
    const pid = 'probe-ui-' + Date.now();
    try {
      const r = await api('verify_runner', { probe_id: pid, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`Work Runner probe submitted (${r.job?.id || pid}).`, 'ok');
    } catch (e) {
      logEl.textContent = e.message;
      tell('Work Runner probe failed: ' + e.message, 'err');
    }
  }

  function toggleAuto() {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    if (autoChk.checked) autoTimer = setInterval(() => void refresh(), 15000);
  }

  function mount(host) {
    const root = el('div', null, 'gw-main');

    const hero = el('div', null, 'gw-hero');
    const hLeft = el('div');
    hLeft.append(
      el('h2', 'GPT Worker Queue', 'gw-hero-title'),
      el('p', '브라우저 요청, 원본·판본 검토, Pylon 보관을 각각 추적합니다. 보관은 한 번에 한 작업만 실행됩니다.', 'gw-hero-sub'),
    );
    const pipe = el('div', null, 'gw-pipeline');
    ['브라우저 요청', '→', '원본·판본 검토', '→', 'Pylon 보관']
      .forEach((t) => pipe.append(el('span', t, t === '→' ? '' : 'gw-stage-chip')));
    hLeft.append(pipe);

    const hRight = el('div', null, 'gw-hero-actions');
    const autoLbl = el('label', null, 'gw-chip');
    autoChk = el('input'); autoChk.type = 'checkbox'; autoChk.onchange = toggleAuto;
    autoLbl.append(autoChk, document.createTextNode(' Auto-refresh (15s)'));
    const openRl = el('a', 'Run Log ↗', 'gw-chip');
    openRl.href = runLogHref('');
    openRl.target = '_blank';
    openRl.rel = 'noopener';
    openRl.style.textDecoration = 'none';
    hRight.append(
      btn('↻ Refresh', () => { void refresh(); void refreshBrowserQueue(); void refreshLiveJobCounts(); }, true),
      btn('Sync to Run Log', syncLog),
      btn('Test Work Runner', verifyRunner),
      openRl,
      autoLbl,
    );
    hero.append(hLeft, hRight);

    kpisEl = el('div', null, 'gw-kpis');
    alertEl = el('div', null, 'gw-alert');
    alertEl.style.display = 'none';

    const toolbar = el('div', null, 'gw-toolbar');
    chipsEl = el('div', null, 'gw-chips');
    const filters = el('div', null, 'gw-filters');
    searchInput = el('input', null, 'gw-input');
    searchInput.placeholder = 'Search item, namespace, ref…';
    searchInput.oninput = renderTable;
    stateSelect = el('select', null, 'gw-select');
    const allOpt = el('option', 'All statuses'); allOpt.value = '';
    stateSelect.append(allOpt);
    for (const s of STATES) {
      const o = el('option', `${STATE_META[s].icon} ${STATE_META[s].label}`);
      o.value = s;
      stateSelect.append(o);
    }
    stateSelect.onchange = refresh;
    filters.append(searchInput, stateSelect);
    toolbar.append(chipsEl, filters);

    toastEl = el('div', 'Loading queue…', 'gw-toast');

    gridEl = el('div', null, 'gw-grid');
    jobListsEl = el('div', null, 'gw-job-lane-stack');
    for (const [lane,title] of [['verification','실시간 원본·판본 검토 큐'],['archive','실시간 Pylon 보관 큐']]) {
      const box = el('section', null, 'gw-browser-panel');
      box.id = 'gw-queue-' + lane;
      const heading = el('h3', title);
      heading.id = box.id + '-title';
      box.setAttribute('aria-labelledby', heading.id);
      jobQueueLanes[lane] = el('div', null, 'gw-browser-columns gw-job-columns');
      box.append(heading, jobQueueLanes[lane]);
      jobListsEl.append(box);
    }
    detailEl = el('aside', null, 'gw-detail');
    detailEl.style.display = 'none';
    gridEl.append(jobListsEl,detailEl);

    const runsBox = el('details', null, 'gw-details-box');
    runsBox.open = true;
    runsBox.append(el('summary', 'Recent Run Logs (All Apps — GPT Worker, Music, etc.)'));
    recentRunsEl = el('div', null, 'gw-details-body');
    runsBox.append(recentRunsEl);

    const toolsBox = el('details', null, 'gw-details-box');
    toolsBox.append(el('summary', 'Manual Actions & Raw Output (Enqueue / Debug Log)'));
    const toolsBody = el('div', null, 'gw-details-body');
    const eqBar = el('div', null, 'gw-filters');
    eqNsInput = el('input', null, 'gw-input'); eqNsInput.placeholder = 'namespace (e.g. music-audit)'; eqNsInput.value = activeNs || 'music-audit';
    eqKeyInput = el('input', null, 'gw-input'); eqKeyInput.placeholder = 'item_key (e.g. verify-album-1)'; eqKeyInput.style.minWidth = '240px';
    eqBar.append(eqNsInput, eqKeyInput, btn('+ Enqueue Item', enqueueItem));
    logEl = el('pre', 'Action results will appear here.', 'gw-log');
    toolsBody.append(eqBar, logEl);
    toolsBox.append(toolsBody);

    const browserBox = el('section', null, 'gw-browser-panel');
    browserBox.id = 'gw-queue-browser';
    browserBox.append(el('h3', '실시간 브라우저 요청 큐'));
    browserQueueUpdated = el('p', '브라우저 요청 목록 로딩 중…', 'gw-item-sub');
    browserQueueBody = el('div', null, 'gw-browser-body');
    browserBox.append(browserQueueUpdated, browserQueueBody);
    const jobBox = el('div', null, 'gw-job-panel');
    jobBox.append(el('p','검토·보관 큐 공통 필터 · 5초마다 갱신 · 각 열 최근 100건','gw-item-sub'),
      alertEl,toolbar,toastEl,gridEl);
    liveLanesEl = el('section', null, 'gw-live-lanes');
    liveLanesEl.setAttribute('role', 'status');
    liveLanesEl.setAttribute('aria-live', 'polite');
    root.append(hero,liveLanesEl,browserBox,jobBox,kpisEl,runsBox,toolsBox);
    host.append(root);
    const refreshLive = () => {
      renderLiveLanes();
      void refreshBrowserQueue();
      void refreshLiveJobCounts();
      void refreshJobColumns();
    };
    refreshLive();
    setInterval(refreshLive, 5000);
    document.addEventListener('visibilitychange', refreshLive);
    void refresh();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'platform-gpt_worker',
      title: 'GPT Worker',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }, { id: 'sync', label: 'Sync to Run Log' }] },
      onAction: (_m, id) => {
        if (id === 'refresh') void refresh();
        if (id === 'sync') void syncLog();
      },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
