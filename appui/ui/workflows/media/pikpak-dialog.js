/* One cloud inspection, selective disk queue and transfer monitor for media catalogs. */
(function(){
'use strict';
AppUIMediaWorkflow.openPikPak=function(options){
 const {el,btn,fmtBytes,sanitizeName,appUrl,tell}=AppUIMediaWorkflow.controls(options),api=options.api,magnet=options.magnet;
 const preserveFilenames=options.preserveFilenames===true;
 const itemObj=options.item||null,label=options.label||itemObj?.code||itemObj?.title||'',naming=options.naming||{folder:String.raw`H:\pikpak`,stem:''};
    const body = el('div');
    const stBox = el('div', 'Adding magnet to PikPak cloud…', 'mw-mono');
    stBox.style.marginBottom = '8px';
    const warnBox = el('div');
    warnBox.style.marginBottom = '8px';
    const fileListEl = el('div');
    fileListEl.style.maxHeight = '40vh';
    fileListEl.style.overflow = 'auto';
    fileListEl.style.display = 'flex';
    fileListEl.style.flexDirection = 'column';
    fileListEl.style.gap = '6px';
    const destRow = el('div', null, 'mw-row');
    destRow.style.marginTop = '10px';
    const destIn = el('input', null, 'mw-input');
    destIn.placeholder = 'Local destination folder (e.g. H:\\pikpak\\Actor)';
    destIn.value = naming.folder;
    destRow.append(el('span', 'Folder:', 'mw-mono'), destIn);

    const nameRow = el('div', null, 'mw-row');
    nameRow.style.marginTop = '6px';
    const nameLbl = el('span', 'Filename:', 'mw-mono');
    const nameIn = el('input', null, 'mw-input');
    nameIn.placeholder = 'Target filename without extension (leave empty to keep original)';
    nameIn.value = preserveFilenames ? '' : naming.stem;
    nameRow.hidden = preserveFilenames;
    if (preserveFilenames) nameRow.style.display = 'none';
    if (preserveFilenames) destRow.append(el('span', 'Original video and subtitle filenames are kept inside this folder.', 'mw-mono'));
    nameRow.append(nameLbl, nameIn);

    const dlStatusEl = el('div', '', 'mw-mono');
    dlStatusEl.style.marginTop = '8px';

    let taskId = '';
    let latestInspect = null;
    let pollTimer = null;
    let closed = false;
    const checks = new Map();

    const updateNameLabel = () => {
      const cnt = [...checks.values()].filter((cb) => cb.checked).length;
      if (cnt > 1) {
        nameLbl.textContent = 'Subfolder:';
        nameIn.placeholder = 'Subfolder name (files keep original names inside)';
      } else {
        nameLbl.textContent = 'Filename:';
        nameIn.placeholder = 'Target filename without extension (leave empty to keep original)';
      }
    };

    const stopPoll = () => { if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } };

    const renderInspect = (d) => {
      latestInspect = d;
      if(closed)return;
      if (!d || !d.ok) {
        stBox.textContent = 'PikPak error: ' + (d?.error || 'unknown error');
        return;
      }
      taskId = d.task_id || taskId;
      stBox.textContent = `Cloud Status: ${d.status || 'Pending'} · Progress: ${d.progress || '0%'} · Total Size: ${d.file_size || '—'}`;
      warnBox.replaceChildren();
      if (d.message) {
        const w = el('div', `⚠ Cloud notice: ${d.message}`, 'mw-mono');
        w.style.color = '#b45309';
        w.style.padding = '6px 8px';
        w.style.border = '1px solid #d97706';
        w.style.borderRadius = '6px';
        warnBox.append(w);
      }
      if (!(d.complete || d.ready)) {
        fileListEl.replaceChildren(el('div', d.failed ? 'Cloud download failed.' : 'Waiting for PikPak cloud to finish before listing files… (auto-refreshing every 3s)', 'mw-mono'));
        if (!d.failed && !closed) pollTimer = setTimeout(refreshTask, 3000);
        return;
      }
      const files = d.files || [];
      fileListEl.replaceChildren();
      checks.clear();
      if (!files.length) {
        fileListEl.append(el('div', 'No files listed in this cloud task.', 'mw-mono'));
        return;
      }
      const selBar = el('div', null, 'mw-row');
      selBar.style.marginBottom = '4px';
      const setAll = (pred) => { for (const [f, cb] of checks.entries()) cb.checked = pred(f); updateNameLabel(); };
      selBar.append(
        btn('Videos ≥50MB', () => setAll((f) => f.is_video && f.size_bytes >= 50 * 1024 * 1024)),
        btn('Videos + subtitles',()=>setAll(f=>(f.is_video&&f.size_bytes>=50*1024*1024)||/\.(srt|ass|ssa|sub|vtt)$/i.test(f.name||''))),
        btn('Select All', () => setAll(() => true)),
        btn('None', () => setAll(() => false)),
      );
      fileListEl.append(selBar);

      const hasBigVideo = files.some((f) => f.is_video && f.size_bytes >= 50 * 1024 * 1024);
      for (const f of files) {
        const row = el('label', null, 'mw-row');
        row.style.justifyContent = 'space-between';
        row.style.padding = '6px 8px';
        row.style.border = '1px solid var(--border, #d0d7de)';
        row.style.borderRadius = '6px';
        row.style.background = 'var(--bg-secondary, #f6f8fa)';
        row.style.cursor = 'pointer';
        const left = el('div', null, 'mw-row');
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = hasBigVideo ? ((f.is_video && f.size_bytes >= 50 * 1024 * 1024)||/\.(srt|ass|ssa|sub|vtt)$/i.test(f.name||'')) : true;
        cb.onchange = updateNameLabel;
        checks.set(f, cb);
        left.append(cb, el('span', f.name));
        const right = el('span', `${fmtBytes(f.size_bytes)}${f.is_video ? ' · video' : ''}`, 'mw-mono');
        row.append(left, right);
        fileListEl.append(row);
      }
      updateNameLabel();
    };

    const refreshTask = async () => {
      stopPoll();
      if (!taskId || closed) return;
      try {
        const d = await AppUIApi.operation('personal/pikpak', 'inspect_task', { task_id: taskId }, { timeout: 25000 });
        renderInspect(d);
      } catch (e) {
        stBox.textContent = 'Inspect failed: ' + e.message;
      }
    };

    const queueBox = el('div');
    queueBox.style.marginTop = '6px';
    queueBox.style.display = 'flex';
    queueBox.style.flexDirection = 'column';
    queueBox.style.gap = '6px';

    const trackedJobs = new Map(); // job_id -> { job_id, transfer_id, name, total_bytes, state, bytes_copied, detail, error }
    let jobPollTimer = null;
    let jobEs = null;
    const TERMINAL = new Set(['complete', 'done', 'error', 'failed', 'interrupted', 'cancelled']);
    const wrUrl = appUrl('platform/work_runner');

    const stopJobWatch = () => {
      if (jobPollTimer) { clearTimeout(jobPollTimer); jobPollTimer = null; }
      if (jobEs) { try { jobEs.close(); } catch (_) {} jobEs = null; }
    };

    const renderQueue = () => {
      queueBox.replaceChildren();
      if (!trackedJobs.size) return;
      for (const j of trackedJobs.values()) {
        const card = el('div');
        card.style.padding = '7px 9px';
        card.style.border = '1px solid var(--border, #d0d7de)';
        card.style.borderRadius = '6px';
        card.style.background = 'var(--bg-secondary, #f6f8fa)';
        const top = el('div', null, 'mw-row');
        top.style.justifyContent = 'space-between';
        const left = el('div', j.name);
        left.style.fontWeight = '600'; left.style.fontSize = '12.5px';
        const badge = el('span', j.state || 'queued', 'mw-pill' + (j.state === 'complete' || j.state === 'done' ? ' ok' : ''));
        top.append(left, badge);

        const pct = (j.total_bytes > 0 && j.bytes_copied > 0)
          ? Math.min(100, (j.bytes_copied / j.total_bytes) * 100)
          : (j.state === 'complete' || j.state === 'done' ? 100 : 0);
        const barWrap = el('div');
        barWrap.style.height = '6px'; barWrap.style.borderRadius = '3px';
        barWrap.style.background = 'var(--border, #d8dde6)'; barWrap.style.overflow = 'hidden'; barWrap.style.margin = '5px 0';
        const barFill = el('div');
        barFill.style.height = '100%';
        barFill.style.width = `${pct.toFixed(1)}%`;
        barFill.style.background = (j.state === 'error' || j.state === 'failed' || j.state === 'interrupted')
          ? '#dc2626'
          : (j.state === 'complete' || j.state === 'done' ? '#16a34a' : 'var(--accent, #2563eb)');
        barFill.style.transition = 'width 0.3s ease';
        barWrap.append(barFill);

        const metaRow = el('div', null, 'mw-row');
        metaRow.style.justifyContent = 'space-between';
        const fmtDur = (sec) => {
          const s = Math.max(0, Math.floor(sec));
          const m = Math.floor(s / 60), r = s % 60;
          const h = Math.floor(m / 60);
          return h > 0 ? `${h}:${String(m % 60).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
        };
        const elapsedSec = j.started_at ? ((j.finished_at || Date.now()) - j.started_at) / 1000 : 0;
        const speedTxt = j.speed_bps > 0 && !TERMINAL.has(j.state) ? `${fmtBytes(j.speed_bps)}/s` : '';
        const etaSec = (j.speed_bps > 0 && j.total_bytes > j.bytes_copied && !TERMINAL.has(j.state)) ? (j.total_bytes - j.bytes_copied) / j.speed_bps : 0;
        const bytesTxt = j.total_bytes > 0
          ? `${fmtBytes(j.bytes_copied || 0)} / ${fmtBytes(j.total_bytes)} (${pct.toFixed(1)}%)`
          : (j.bytes_copied > 0 ? fmtBytes(j.bytes_copied) : '');
        const detailTxt = [
          bytesTxt,
          speedTxt,
          elapsedSec > 0 ? `경과 ${fmtDur(elapsedSec)}` : '',
          etaSec > 1 ? `남은 ~${fmtDur(etaSec)}` : '',
          j.detail || '',
          j.error ? 'ERR: ' + j.error : '',
        ].filter(Boolean).join(' · ');
        const meta = el('span', detailTxt || 'Waiting for worker…', 'mw-mono');
        const jLink = el('a', `${j.job_id} ↗`, 'mw-mono');
        jLink.href = appUrl('platform/work_runner', { job_id: j.job_id }); jLink.target = '_blank'; jLink.rel = 'noopener';
        metaRow.append(meta, jLink);

        card.append(top, barWrap, metaRow);
        queueBox.append(card);
      }
    };

    const pollQueue = async () => {
      if (jobPollTimer) { clearTimeout(jobPollTimer); jobPollTimer = null; }
      if (closed || !trackedJobs.size) return;
      try {
        const tr = await AppUIApi.operation('personal/pikpak', 'transfers', {}, { timeout: 15000 });
        const byTid = new Map();
        const byJid = new Map();
        for (const t of (tr?.transfers || [])) {
          if (t.id) byTid.set(t.id, t);
          if (t.job_id) byJid.set(t.job_id, t);
        }
        let anyActive = false;
        for (const j of trackedJobs.values()) {
          const rec = byTid.get(j.transfer_id) || byJid.get(j.job_id);
          const nowMs = Date.now();
          if (rec) {
            j.state = rec.state || rec.job_status || j.state;
            if (rec.progress_exact && rec.exact_bytes_copied != null) {
              j.bytes_copied = Number(rec.exact_bytes_copied || 0);
              j.speed_bps = Number(rec.speed_bps || 0);
              if (rec.elapsed_s != null) j.started_at = nowMs - Number(rec.elapsed_s) * 1000;
            } else {
              const newBytes = Math.max(j.bytes_copied || 0, Number(rec.current_local_file_bytes || rec.bytes_copied || 0));
              if (j.last_ts && nowMs > j.last_ts && newBytes > (j.last_bytes || 0)) {
                const inst = ((newBytes - j.last_bytes) * 1000) / (nowMs - j.last_ts);
                j.speed_bps = j.speed_bps ? (j.speed_bps * 0.6 + inst * 0.4) : inst;
                j.last_bytes = newBytes;
                j.last_ts = nowMs;
              } else if (!j.last_ts) {
                j.last_bytes = newBytes;
                j.last_ts = nowMs;
              } else if (nowMs - j.last_ts > 6000 && newBytes === j.last_bytes) {
                j.speed_bps = 0;
              }
              j.bytes_copied = newBytes;
            }
            if (rec.current_file_size || rec.total_bytes) j.total_bytes = Number(rec.current_file_size || rec.total_bytes);
            if (rec.state === 'copying' && rec.current_file) j.detail = `Copying ${rec.current_file}`;
            else if (rec.state === 'complete') { j.detail = 'Completed'; j.finished_at = j.finished_at || nowMs; j.speed_bps = 0; }
            else if (rec.state === 'error' || rec.state === 'interrupted') { j.finished_at = j.finished_at || nowMs; j.speed_bps = 0; }
            if (rec.error) j.error = rec.error;
            if (j.state === 'complete' && j.total_bytes > 0) j.bytes_copied = j.total_bytes;
          }
          if (!TERMINAL.has(j.state)) anyActive = true;
        }
        renderQueue();
        if (anyActive && !closed) jobPollTimer = setTimeout(pollQueue, 2000);
        else if (!anyActive) stopJobWatch();
      } catch (_) {
        if (!closed) jobPollTimer = setTimeout(pollQueue, 3000);
      }
    };

    const startJobWatch = () => {
      if (!jobEs && typeof EventSource !== 'undefined') {
        try {
          jobEs = new EventSource('/subscribe?channel=jobs');
          jobEs.onmessage = (ev) => {
            try {
              const msg = JSON.parse(ev.data || '{}');
              const d = msg.data || msg;
              const jid = d.job_id;
              if (jid && trackedJobs.has(jid)) {
                const j = trackedJobs.get(jid);
                if (d.status) j.state = d.status;
                if (d.detail) j.detail = d.detail;
                renderQueue();
                void pollQueue();
              }
            } catch (_) {}
          };
        } catch (_) {}
      }
      void pollQueue();
    };

    const downloadSelected = async () => {
      const picked = [...checks.entries()].filter(([, cb]) => cb.checked).map(([f]) => f);
      if (!picked.length) { dlStatusEl.textContent = 'Select at least one file to download.'; return; }
      const rawDest = destIn.value.trim() || undefined;
      const baseStem = preserveFilenames ? '' : sanitizeName(nameIn.value.trim(), 140);
      const isMulti = picked.length > 1;
      const joinSub = (base, sub) => {
        const b = (base || 'H:\\pikpak').replace(/[\\/]+$/, '');
        const last = b.split(/[\\/]/).pop() || '';
        return last.toLowerCase() === sub.toLowerCase() ? b : `${b}\\${sub}`;
      };
      const dest = (isMulti && baseStem) ? joinSub(rawDest, baseStem) : rawDest;
      dlStatusEl.textContent = `Queuing ${picked.length} selected file(s) to ${dest || 'H:\\pikpak'}…`;
      let okCnt = 0;
      const failed = [];
      for (let i = 0; i < picked.length; i++) {
        const f = picked[i];
        const targetName = (!isMulti && baseStem) ? baseStem : undefined;
        try {
          const req = { file_id: f.id, destination: dest, confirm: true };
          if (targetName) req.filename = targetName;
          const r = await AppUIApi.operation('personal/pikpak', 'transfer', req, { timeout: 25000 });
          if (r && r.ok) {
            okCnt += 1;
            const jid = r.job_id || `t_${Date.now()}_${i}`;
            trackedJobs.set(jid, {
              job_id: jid,
              transfer_id: r.transfer?.id || '',
              name: targetName || f.name,
              total_bytes: Number(f.size_bytes || 0),
              bytes_copied: 0,
              last_bytes: 0,
              last_ts: 0,
              speed_bps: 0,
              started_at: Date.now(),
              finished_at: 0,
              state: r.transfer?.state || 'queued',
              detail: 'Queued in Work Runner…',
              error: '',
            });
            if (itemObj && itemObj.id) {
              try {
                await api('record_download', {
                  id: itemObj.id,
                  code: itemObj.code || '',slug:itemObj.slug||'',year:itemObj.year||'',
                  title: itemObj.title || '',
                  provider: 'pikpak',
                  task_id: taskId,
                  file_id: f.id,
                  transfer_id: r.transfer?.id || '',
                  job_id: r.job_id || '',
                  destination: dest || r.transfer?.destination || '',
                  filename: targetName || f.name,
                  size_bytes: f.size_bytes || 0,
                  magnet,
                  confirm: true,
                });
              } catch (error) {failed.push('History: '+error.message);}
            }
          } else {
            failed.push(`${f.name}: ${r?.error || 'error'}`);
          }
        } catch (e) {
          failed.push(`${f.name}: ${e.message}`);
        }
      }
      dlStatusEl.textContent = `Live Transfer Queue (${okCnt} queued${failed.length ? ', ' + failed.length + ' failed: ' + failed.join('; ') : ''}):`;
      renderQueue();
      if (okCnt > 0) startJobWatch();
      tell(`Queued ${okCnt} file(s) in PikPak.`, failed.length ? 'err' : 'ok');
    };

    body.append(stBox, warnBox, fileListEl, destRow, nameRow, dlStatusEl, queueBox);
    AppUIDialog.show({
      title: `PikPak Cloud & Selective Download${label ? ' — ' + label : ''}`,
      onClose(){closed=true;stopPoll();stopJobWatch();},
      width: '780px',
      body,
      buttons: [
        { text: 'Download Selected to Disk', primary: true, action() { void downloadSelected(); return false; } },
        { text: 'Refresh Status', action() { void refreshTask(); void pollQueue(); return false; } },
        { text: 'Work Runner ↗', action() { window.open(wrUrl, '_blank', 'noopener'); return false; } },
        { text: 'Open PikPak ↗', action() { window.open(appUrl('personal/pikpak'), '_blank', 'noopener'); return false; } },
        { text: 'Keep in Cloud / Close', action() { closed = true; stopPoll(); stopJobWatch(); return true; } },
      ],
    });

    void AppUIApi.operation('personal/pikpak', 'cloud_add', { magnet, confirm: true }, { timeout: 35000 })
      .then(renderInspect)
      .catch((e) => { stBox.textContent = 'PikPak cloud_add failed: ' + e.message; });

};
})();
