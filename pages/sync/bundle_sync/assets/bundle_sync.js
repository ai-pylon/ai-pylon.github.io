(() => {
  'use strict';
  const APP_ID = 'sync/bundle_sync';
  let app, toastEl, reposEl, artifactsEl, packsWrap, logEl, workflow, originPanel, originKeys;
  let expRepoSel, expOutInput, expFullChk, expCmdEl;
  let impPathInput, impMergeChk, impCmdEl;
  let zipOutInput, zipCmdEl;
  const packCheckboxes = new Map();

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
  const api = async (op, args = {}) => {
    const d = await AppUIApi.operation(APP_ID, op, args, { timeout: 180000 });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  function tell(msg, tone = '') {
    if (toastEl) {
      toastEl.textContent = msg;
      toastEl.className = 'bs-toast' + (tone ? ' ' + tone : '');
    }
    app?.setStatus?.(msg);
  }
  const fmtBytes = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b >= 1024 ? (b / 1024).toFixed(1) + ' KB' : b + ' B');

  function copyText(text, label) {
    navigator.clipboard?.writeText(text).then(
      () => tell(`복사 완료: ${label}`, 'ok'),
      (err) => tell('복사 실패: ' + err.message, 'err'),
    );
  }

  function makeCmdBox(initialText) {
    const box = el('div', null, 'bs-cmd');
    const code = el('span', initialText);
    const cp = btn('Copy CLI', () => copyText(code.textContent, code.textContent));
    box.append(code, cp);
    return { box, set: (t) => { code.textContent = t; } };
  }

  function updateCliPreviews() {
    if (expCmdEl) {
      const parts = ['cli bundle export'];
      if (expRepoSel.value !== 'all') parts.push('--repo', expRepoSel.value);
      if (expFullChk.checked) parts.push('--full');
      if (expOutInput.value.trim()) parts.push('--out', `"${expOutInput.value.trim()}"`);
      expCmdEl.set(parts.join(' '));
    }
    if (impCmdEl) {
      const p = impPathInput.value.trim() || '<번들파일_또는_폴더경로>';
      const parts = ['cli bundle import', `"${p}"`];
      if (!impMergeChk.checked) parts.push('--no-merge');
      impCmdEl.set(parts.join(' '));
    }
    if (zipCmdEl) {
      const parts = ['cli bundle bootstrap-zip'];
      for (const [name, chk] of packCheckboxes.entries()) {
        if (chk.checked) parts.push('--include-pack', name);
      }
      if (zipOutInput.value.trim()) parts.push('--out', `"${zipOutInput.value.trim()}"`);
      zipCmdEl.set(parts.join(' '));
    }
  }

  function renderRepos(repos) {
    reposEl.replaceChildren();
    for (const r of repos || []) {
      const card = el('div', null, 'bs-card');
      const head = el('div', null, 'bs-row');
      head.append(
        el('h3', r.name),
        el('span', `${r.branch} @ ${r.head}`, 'bs-pill info'),
        el('span', r.dirty ? `미커밋 ${r.dirty}건` : 'clean', 'bs-pill ' + (r.dirty ? 'warn' : 'ok')),
      );
      const wm = r.last_export_sha
        ? `마지막 번들 기준: ${r.last_export_sha} (새 커밋 +${r.commits_since_export ?? '?'}건)`
        : '아직 번들을 내보낸 적이 없습니다. (첫 내보내기는 전체 히스토리로 생성됩니다.)';
      card.append(head, el('div', wm, 'bs-mono'), btn('변경 확인 / 커밋', () => void workflow?.open(r.key)));
      reposEl.append(card);
    }
  }

  function renderPacks(packs) {
    packsWrap.replaceChildren();
    packCheckboxes.clear();
    if (!packs.length) {
      packsWrap.append(el('div', '감지된 선택 팩(pylon-apps-*)이 없습니다.', 'bs-mono'));
      updateCliPreviews();
      return;
    }
    for (const p of packs) {
      const lbl = el('label', null, 'bs-row');
      lbl.style.cursor = 'pointer';
      const chk = el('input');
      chk.type = 'checkbox';
      chk.checked = false;
      chk.onchange = updateCliPreviews;
      packCheckboxes.set(p.name, chk);
      const tag = p.visibility === 'host-only' ? '호스트 전용 팩' : '공유 팩';
      lbl.append(chk, el('span', p.name), el('span', tag, 'bs-pill ' + (p.visibility === 'host-only' ? 'warn' : 'info')));
      packsWrap.append(lbl);
    }
    updateCliPreviews();
  }

  function renderArtifacts(items) {
    artifactsEl.replaceChildren();
    if (!items.length) {
      artifactsEl.append(el('div', '아직 생성된 .bundle 또는 .zip 파일이 없습니다. 위 카드에서 생성하면 여기에 표시됩니다.', 'bs-mono'));
      return;
    }
    for (const a of items) {
      const row = el('div', null, 'bs-item');
      const left = el('div');
      const kind = a.name.endsWith('.bundle') ? 'BUNDLE' : (a.name.endsWith('.zip') ? 'ZIP' : 'MANIFEST');
      const titleRow = el('div', null, 'bs-row');
      titleRow.append(el('span', kind, 'bs-pill ' + (kind === 'BUNDLE' ? 'ok' : 'info')), el('span', a.name, 'bs-item-name'));
      left.append(titleRow, el('div', a.path, 'bs-mono'));

      const right = el('div', null, 'bs-row');
      right.append(el('span', `${fmtBytes(a.bytes)} · ${new Date(a.modified).toLocaleString()}`, 'bs-mono'));
      right.append(btn('경로 복사', () => copyText(a.path, a.name)));
      if (a.name.endsWith('.bundle')) {
        right.append(btn('가져오기에 넣기', () => {
          impPathInput.value = a.path;
          updateCliPreviews();
          tell(`"${a.name}" 경로를 Import 입력칸에 채웠습니다.`, 'ok');
        }));
      }
      row.append(left, right);
      artifactsEl.append(row);
    }
  }

  async function refresh() {
    tell('Bundle Sync 상태를 불러오는 중…');
    try {
      const d = await api('status');
      renderRepos(d.repos || []);
      if (originPanel && !originKeys) { originKeys = (d.repos || []).map(r => r.key); originPanel.setRepos(originKeys); }
      renderPacks(d.packs || []);
      renderArtifacts(d.artifacts || []);
      if (!expOutInput.value && d.outbox) expOutInput.placeholder = `기본 저장 위치: ${d.outbox}`;
      tell(`준비 완료 · 기본 출력 폴더: ${d.outbox}`, 'ok');
    } catch (e) {
      tell('상태 조회 실패: ' + e.message, 'err');
      logEl.textContent = e.message;
    }
  }

  async function doExportBundle() {
    tell('보안 경계 검사(boundary_guard) 및 Git 번들 생성 중…');
    try {
      const r = await api('export_bundle', {
        repo: expRepoSel.value,
        out_dir: expOutInput.value.trim() || undefined,
        full: expFullChk.checked,
        confirm: true,
      });
      logEl.textContent = JSON.stringify(r, null, 2);
      const n = (r.created || []).length;
      tell(
        n ? `번들 ${n}개 생성 완료! 아래 Outbox에서 경로를 복사해 Google Drive나 VM으로 전달하세요.` : '마지막 내보내기 이후 새로 커밋된 내용이 없습니다.',
        'ok',
      );
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('내보내기 실패: ' + e.message, 'err');
    }
  }

  async function doImportBundle() {
    const bp = (impPathInput.value || '').trim();
    if (!bp) { tell('가져올 .bundle 파일 또는 폴더 경로를 입력해 주세요.', 'err'); return; }
    tell(`Verifying and fetching bundle: ${bp}`);
    try {
      const r = await api('import_bundle', { bundle_path: bp, merge: impMergeChk.checked, confirm: true });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`번들 ${(r.imported || []).length}개 반영 완료!`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('가져오기 실패: ' + e.message, 'err');
    }
  }

  async function doBootstrapZip() {
    const packs = [...packCheckboxes.entries()].filter(([, c]) => c.checked).map(([name]) => name);
    tell('초기 반입용 깨끗한 Zip 생성 중 (data/, 시크릿, 캐시 자동 제외)…');
    try {
      const r = await api('export_bootstrap_zip', {
        out_path: zipOutInput.value.trim() || undefined,
        include_packs: packs,
        confirm: true,
      });
      logEl.textContent = JSON.stringify(r, null, 2);
      tell(`초기 Zip 생성 완료: ${r.path} (${r.files.toLocaleString()}개 파일, ${fmtBytes(r.bytes)})`, 'ok');
      await refresh();
    } catch (e) {
      logEl.textContent = e.message;
      tell('Zip 생성 실패: ' + e.message, 'err');
    }
  }

  function mount(host) {
    const root = el('div', null, 'bs-main');

    const hero = el('div', null, 'bs-hero');
    const hl = el('div');
    hl.append(
      el('h2', 'Bundle Sync — 안전한 오프라인·격리환경 코드 동기화', 'bs-title'),
      el('p', '사내 PC처럼 보안상 GitHub 직접 연결이나 data/ 반출이 어려운 환경과 개인 PC/VM 사이에서 코어 코드(pylon-server, pylon-client)만 안전하게 양방향 업데이트합니다.', 'bs-sub'),
    );
    const badges = el('div', null, 'bs-badges');
    badges.append(
      el('span', '🔒 data/ · 시크릿 절대 미포함', 'bs-pill ok'),
      el('span', '🛡️ boundary_guard 자동 검증', 'bs-pill ok'),
      el('span', '📦 변경된 커밋만 증분 전송', 'bs-pill info'),
    );
    hl.append(badges);
    hero.append(hl, btn('↻ 새로고침', refresh, true));

    // 3-step guide
    const guide = el('div', null, 'bs-guide');
    const steps = [
      ['STEP 1 · 최초 1회만', '초기 반입용 Zip 만들기', '새 PC에 처음 설치할 때만 사용합니다. data/·.gateway-secret을 뺀 깨끗한 Zip을 만들어 옮긴 뒤, 새 PC에서 압축을 풀고 setup.cmd를 실행하세요.'],
      ['STEP 2 · 코드 수정 후', '코어 번들(.bundle) 내보내기', '코어 저장소(pylon-server, pylon-client)에 커밋한 뒤 Export를 누르면 보안 검사를 통과한 변경 커밋만 작은 .bundle 파일로 뽑힙니다. 이 파일만 Drive/VM으로 전달하세요.'],
      ['STEP 3 ? Receiving machine', 'Fetch, compare and merge', 'Fetch the transferred bundle first. Use Review repository to compare incoming code, then merge. Resolve any conflicts and finish or abort from this page.'],
    ];
    for (const [num, title, desc] of steps) {
      const s = el('div', null, 'bs-step');
      s.append(el('div', num, 'bs-step-num'), el('div', title, 'bs-step-title'), el('div', desc, 'bs-step-desc'));
      guide.append(s);
    }

    toastEl = el('div', '상태 불러오는 중…', 'bs-toast');
    reposEl = el('div', null, 'bs-grid');

    const opsGrid = el('div', null, 'bs-grid');

    // Card 1: Bootstrap Zip (first-time)
    const zipCard = el('div', null, 'bs-card');
    zipCard.append(
      el('h3', '① 최초 1회: 초기 반입용 Bootstrap Zip'),
      el('p', '새 PC에 AI Pylon을 처음 옮길 때 사용합니다. data/, .gateway-secret, .venv/, _site/, 캐시는 자동으로 제외됩니다.', 'bs-hint'),
      el('div', '함께 넣을 선택 팩 (필요한 경우만 체크)', 'bs-field-lbl'),
    );
    packsWrap = el('div', null, 'bs-list');
    zipOutInput = el('input', null, 'bs-input');
    zipOutInput.placeholder = '저장 경로 (비워두면 Outbox에 자동 생성)';
    zipOutInput.oninput = updateCliPreviews;
    zipCmdEl = makeCmdBox('cli bundle bootstrap-zip');
    zipCard.append(packsWrap, zipOutInput, zipCmdEl.box, btn('초기 Zip 생성', doBootstrapZip));

    // Card 2: Export Bundle
    const expCard = el('div', null, 'bs-card');
    expCard.append(
      el('h3', '② 코드 수정 후: 코어 번들 내보내기'),
      el('p', 'pylon-server / pylon-client의 커밋된 변경만 .bundle로 추출합니다. 내보내기 전 boundary_guard가 사내 마커·시크릿 혼입을 자동 차단합니다.', 'bs-hint'),
      el('div', '대상 저장소', 'bs-field-lbl'),
    );
    expRepoSel = el('select', null, 'bs-select');
    for (const [v, l] of [['all', '코어 전체 (pylon-server + pylon-client)'], ['server', 'pylon-server만'], ['client', 'pylon-client만']]) {
      const o = el('option', l); o.value = v; expRepoSel.append(o);
    }
    expRepoSel.onchange = updateCliPreviews;
    expOutInput = el('input', null, 'bs-input');
    expOutInput.oninput = updateCliPreviews;
    const fullLbl = el('label', null, 'bs-row');
    fullLbl.style.cursor = 'pointer';
    expFullChk = el('input'); expFullChk.type = 'checkbox'; expFullChk.checked = true; expFullChk.onchange = updateCliPreviews;
    fullLbl.append(expFullChk, el('span', '전체 히스토리로 내보내기 (해제 시 마지막 내보내기 이후 증분만)'));
    expCmdEl = makeCmdBox('cli bundle export');
    expCard.append(expRepoSel, expOutInput, fullLbl, expCmdEl.box, btn('번들 내보내기', doExportBundle, true));

    // Card 3: Import Bundle
    const impCard = el('div', null, 'bs-card');
    impCard.append(
      el('h3', '③ 반대편 PC에서: 번들 가져오기'),
      el('p', 'Google Drive나 VM으로 전달받은 .bundle 파일(또는 .bundle들이 들어 있는 폴더) 경로를 입력하면 무결성 검증 후 안전하게 병합합니다.', 'bs-hint'),
      el('div', '번들 파일 또는 폴더 경로', 'bs-field-lbl'),
    );
    impPathInput = el('input', null, 'bs-input');
    impPathInput.setAttribute('aria-label', 'Bundle path');
    impPathInput.placeholder = '예: D:\\Downloads\\pylon-server-20261207.bundle 또는 폴더 경로';
    impPathInput.oninput = updateCliPreviews;
    const mLbl = el('label', null, 'bs-row');
    mLbl.style.cursor = 'pointer';
    impMergeChk = el('input'); impMergeChk.type = 'checkbox'; impMergeChk.checked = false; impMergeChk.disabled = true; impMergeChk.onchange = updateCliPreviews;
    mLbl.append(impMergeChk, el('span', 'Fetch only. Review and merge using the controls above.'));
    impCmdEl = makeCmdBox('cli bundle import "<경로>"');
    impCard.append(impPathInput, mLbl, impCmdEl.box, btn('검증 및 가져오기', doImportBundle, true));

    opsGrid.append(zipCard, expCard, impCard);

    const artCard = el('div', null, 'bs-card');
    artCard.append(
      el('h3', 'Outbox 생성 파일 목록'),
      el('p', '생성된 .bundle / .zip 파일이 여기에 모입니다. 경로를 복사해 전달하거나 바로 Import에 채워 넣을 수 있습니다.', 'bs-hint'),
    );
    artifactsEl = el('div', null, 'bs-list');
    artCard.append(artifactsEl);

    const rawBox = el('details', null, 'bs-details');
    rawBox.append(el('summary', '상세 실행 결과 (JSON 로그)'));
    logEl = el('pre', '작업을 실행하면 상세 결과가 여기에 표시됩니다.', 'bs-log');
    rawBox.append(logEl);

    root.append(hero, guide, toastEl, reposEl);
    workflow = BundleSyncWorkflow.mount(root, api, tell, refresh);
    originPanel = window.BundleSyncOrigin?.mount(root, api, tell, refresh, (key) => void workflow?.open(key));
    root.append(opsGrid, artCard, rawBox);
    host.append(root);
    updateCliPreviews();
    void refresh();
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'sync-bundle_sync',
      title: 'Bundle Sync',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }] },
      onAction: (_m, id) => { if (id === 'refresh') void refresh(); },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
