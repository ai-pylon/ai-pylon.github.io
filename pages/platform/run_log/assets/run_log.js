(() => {
  'use strict';
  const APP_ID = 'platform/run_log';
  let app, statusEl, appFilterInput, eventSearchInput, runsEl, cardsEl, failEl, timelineEl, destInput;
  let activeRunId = new URLSearchParams(location.search).get('run') || null;
  let activeEvents = [];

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
    const d = await AppUIApi.operation(APP_ID, op, args, { timeout: 60000 });
    if (!d || d.ok !== true) throw new Error(d?.error || d?._error || 'Request failed');
    return d;
  };
  function tell(msg, tone = '') {
    if (statusEl) {
      statusEl.textContent = msg;
      statusEl.className = 'rl-toast' + (tone ? ' ' + tone : '');
    }
    app?.setStatus?.(msg);
  }
  function relIso(iso) {
    if (!iso) return '—';
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return iso;
    const sec = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (sec < 60) return `${sec}s ago`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
    return `${Math.floor(sec / 86400)}d ago`;
  }

  function renderRuns(runs) {
    runsEl.replaceChildren();
    if (!runs.length) {
      runsEl.append(el('div', 'No runs recorded yet.', 'rl-empty'));
      return;
    }
    for (const r of runs) {
      const card = el('div', null, 'rl-run' + (r.run_id === activeRunId ? ' active' : ''));
      card.onclick = () => selectRun(r.run_id);
      const meta = el('div', null, 'rl-run-meta');
      meta.append(
        el('span', r.app || 'generic', 'rl-pill app'),
        el('span', `${r.total_events || 0} events`),
        el('span', relIso(r.updated_at)),
      );
      card.append(el('div', r.run_id, 'rl-run-id'), meta);
      runsEl.append(card);
    }
  }

  function renderEvents() {
    timelineEl.replaceChildren();
    const q = (eventSearchInput?.value || '').trim().toLowerCase();
    const list = q
      ? activeEvents.filter((ev) =>
          [ev.kind, ev.status, ev.item_id, ev.message, JSON.stringify(ev.data || '')]
            .some((v) => String(v || '').toLowerCase().includes(q)))
      : activeEvents;

    if (!list.length) {
      timelineEl.append(el('div', 'No matching events in this run.', 'rl-empty'));
      return;
    }
    for (const ev of [...list].reverse()) {
      const card = el('div', null, 'rl-event');
      const isErr = ev.status === 'failed' || ev.status === 'error';
      const isOk = ev.verified || ev.status === 'verified' || ev.status === 'done' || ev.status === 'ready';
      const pillCls = isErr ? 'rl-pill err' : (isOk ? 'rl-pill ok' : 'rl-pill');
      const icon = isErr ? '✕' : (isOk ? '✓' : '•');

      const head = el('div', null, 'rl-event-head');
      const left = el('div', null, 'rl-event-left');
      left.append(
        el('span', `#${ev.seq}`, 'rl-mono'),
        el('span', `${icon} ${ev.status || 'info'}`, pillCls),
        el('span', ev.kind || 'event', 'rl-pill'),
      );
      if (ev.item_id) left.append(el('span', ev.item_id, 'rl-mono'));
      const time = el('span', relIso(ev.at), 'rl-mono');
      time.title = ev.at || '';
      head.append(left, time);
      card.append(head);

      if (ev.message) card.append(el('div', ev.message, 'rl-event-msg'));
      if (ev.data && Object.keys(ev.data).length) {
        const det = el('details');
        det.append(el('summary', 'Payload details', 'rl-mono'));
        det.append(el('pre', JSON.stringify(ev.data, null, 2), 'rl-event-data'));
        card.append(det);
      }
      timelineEl.append(card);
    }
  }

  function renderDetail(d) {
    cardsEl.replaceChildren();
    const lv = d.last_verified;
    const fails = d.failures || [];
    const cards = [
      { label: 'Total Events', val: String(d.total_events || 0), hint: d.app || 'generic', cls: '' },
      { label: 'Last Verified', val: lv ? `#${lv.seq}` : 'None', hint: lv ? (lv.item_id || lv.message || relIso(lv.at)) : 'No verified checkpoint yet', cls: lv ? 'ok' : '' },
      { label: 'Failures', val: String(fails.length), hint: fails.length ? 'See failure summary below' : 'No failures recorded', cls: fails.length ? 'err' : '' },
    ];
    for (const c of cards) {
      const box = el('div', null, 'rl-card ' + c.cls);
      box.append(el('div', c.label, 'rl-card-label'), el('div', c.val, 'rl-card-val'), el('div', c.hint, 'rl-card-hint'));
      cardsEl.append(box);
    }

    failEl.replaceChildren();
    failEl.style.display = fails.length ? 'flex' : 'none';
    if (fails.length) {
      failEl.append(el('strong', `⚠️ ${fails.length} Failure(s)`));
      for (const f of fails.slice(0, 10)) {
        failEl.append(el('div', `#${f.seq} [${f.item_id || f.kind}] ${f.message || f.status}`));
      }
    }

    activeEvents = d.events || [];
    renderEvents();
  }

  async function selectRun(runId) {
    activeRunId = runId;
    destInput.value = `vfs://gdrive://run-logs/${runId}.jsonl`;
    tell(`Loading run "${runId}"…`);
    try {
      const d = await api('get_run', { run_id: runId, limit: 200 });
      renderDetail(d);
      tell(`Loaded "${runId}" (${d.total_events || 0} events · newest first).`, 'ok');
      void refreshRuns(false);
    } catch (e) {
      tell('Failed to load run: ' + e.message, 'err');
    }
  }

  async function refreshRuns(autoSelect = true) {
    const appFilter = (appFilterInput.value || '').trim();
    const args = { limit: 50 };
    if (appFilter) args.app = appFilter;
    try {
      const d = await api('list_runs', args);
      const runs = d.runs || [];
      renderRuns(runs);
      if (autoSelect && activeRunId) {
        await selectRun(activeRunId);
      } else if (autoSelect && runs.length) {
        await selectRun(runs[0].run_id);
      } else if (autoSelect) {
        tell(`Loaded ${runs.length} run(s).`, 'ok');
      }
    } catch (e) {
      tell('Failed to list runs: ' + e.message, 'err');
    }
  }

  async function exportJsonl(destOverride) {
    if (!activeRunId) { tell('Select a run first.', 'err'); return false; }
    const dest = (destOverride ?? destInput.value ?? '').trim();
    if (!dest) { tell('Enter a VFS/Drive destination path.', 'err'); return false; }
    try {
      const r = await api('export_jsonl', { run_id: activeRunId, dest_vfs: dest, confirm: true });
      const cnt = r.event_count ?? r.lines ?? 0;
      const bytes = r.bytes ? ` (${r.bytes.toLocaleString()} bytes)` : '';
      tell(`Exported ${cnt} event(s)${bytes} to ${dest}.`, 'ok');
      return true;
    } catch (e) {
      tell('Export failed: ' + e.message, 'err');
      return false;
    }
  }

  async function previewJsonl() {
    if (!activeRunId) { tell('Select a run first.', 'err'); return; }
    tell(`Preparing JSONL preview for "${activeRunId}"…`);
    try {
      const d = await api('get_run', { run_id: activeRunId, limit: 500, offset: 0 });
      const events = d.events || [];
      const rawJsonl = events.map((ev) => JSON.stringify(ev)).join('\n') + (events.length ? '\n' : '');
      const prettyJson = JSON.stringify(events, null, 2);
      const byteSize = new TextEncoder().encode(rawJsonl).length;
      const dest = (destInput.value || '').trim();
      let prettyMode = false;

      const container = el('div');
      const errBox = el('div', '', 'rl-toast err');
      errBox.style.display = 'none';
      errBox.style.marginBottom = '8px';

      const meta = el('div', null, 'rl-bar');
      meta.style.marginBottom = '10px';
      meta.style.justifyContent = 'space-between';
      const info = el('div', `${events.length} event(s) · ${byteSize.toLocaleString()} bytes${d.total_events > events.length ? ` (showing first ${events.length} of ${d.total_events})` : ''}`, 'rl-mono');
      const pre = el('pre', rawJsonl || '(empty)', 'rl-event-data');
      pre.style.maxHeight = '52vh';
      pre.style.margin = '0';
      const modeBtn = btn('Pretty JSON', () => {
        prettyMode = !prettyMode;
        modeBtn.textContent = prettyMode ? 'Raw JSONL' : 'Pretty JSON';
        pre.textContent = prettyMode ? prettyJson : rawJsonl;
      });
      meta.append(info, modeBtn);

      container.append(errBox);
      if (dest) {
        const destRow = el('div', `Export target: ${dest}`, 'rl-mono');
        destRow.style.marginBottom = '8px';
        container.append(destRow);
      }
      container.append(meta, pre);

      const showErr = (msg) => { errBox.textContent = msg; errBox.style.display = 'block'; };

      AppUIDialog.show({
        title: `JSONL Preview — ${activeRunId}`,
        width: '880px',
        body: container,
        buttons: [
          {
            text: 'Copy JSONL',
            action() {
              navigator.clipboard?.writeText(rawJsonl).then(
                () => tell(`Copied ${events.length} JSONL line(s) to clipboard.`, 'ok'),
                (err) => showErr('Copy failed: ' + err.message),
              );
              return false;
            },
          },
          {
            text: 'Download .jsonl',
            action() {
              const blob = new Blob([rawJsonl], { type: 'application/x-ndjson;charset=utf-8' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `${activeRunId}.jsonl`;
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              return false;
            },
          },
          {
            text: 'Export to VFS/Drive',
            primary: true,
            action() {
              errBox.style.display = 'none';
              exportJsonl(dest).then((ok) => {
                if (ok) AppUIDialog.close?.();
                else showErr(statusEl?.textContent || 'Export failed');
              });
              return false;
            },
          },
          { text: 'Close' },
        ],
      });
      tell(`Previewing ${events.length} JSONL line(s) for "${activeRunId}".`, 'ok');
    } catch (e) {
      tell('Preview failed: ' + e.message, 'err');
    }
  }

  function mount(host) {
    const root = el('div', null, 'rl-main');

    const hero = el('div', null, 'rl-hero');
    const hLeft = el('div');
    hLeft.append(
      el('h2', 'Run Log', 'rl-hero-title'),
      el('p', 'Server-side append-only audit timeline for batch workflows, with failure tracking and Google Drive JSONL export.', 'rl-hero-sub'),
    );
    hero.append(hLeft, btn('↻ Refresh Runs', () => refreshRuns(true), true));

    const layout = el('div', null, 'rl-layout');

    const left = el('div', null, 'rl-col');
    const lbar = el('div', null, 'rl-bar');
    appFilterInput = el('input', null, 'rl-input');
    appFilterInput.placeholder = 'Filter by app (e.g. gpt_worker)…';
    appFilterInput.style.flex = '1';
    appFilterInput.onkeydown = (e) => { if (e.key === 'Enter') void refreshRuns(true); };
    lbar.append(appFilterInput);
    runsEl = el('div', null, 'rl-runs');
    left.append(lbar, runsEl);

    const right = el('div', null, 'rl-col');
    statusEl = el('div', 'Loading runs…', 'rl-toast');
    cardsEl = el('div', null, 'rl-cards');
    failEl = el('div', null, 'rl-failures');
    failEl.style.display = 'none';

    const expBar = el('div', null, 'rl-bar');
    eventSearchInput = el('input', null, 'rl-input');
    eventSearchInput.placeholder = 'Filter events…';
    eventSearchInput.oninput = renderEvents;
    destInput = el('input', null, 'rl-input');
    destInput.placeholder = 'vfs://gdrive://run-logs/<run_id>.jsonl';
    destInput.style.flex = '1';
    expBar.append(eventSearchInput, destInput, btn('Preview JSONL', previewJsonl), btn('Export JSONL', () => exportJsonl()));

    timelineEl = el('div', null, 'rl-timeline');
    right.append(statusEl, cardsEl, failEl, expBar, timelineEl);

    layout.append(left, right);
    root.append(hero, layout);
    host.append(root);
    void refreshRuns(true);
  }

  window.AppUIReady.then(() => {
    app = AppUI.createApp({
      id: 'platform-run_log',
      title: 'Run Log',
      menu: { View: [{ id: 'refresh', label: 'Refresh' }] },
      onAction: (_m, id) => {
        if (id === 'refresh') void refreshRuns(true);
      },
      content: { render: mount },
      statusbar: {},
    });
  }).catch((e) => {
    document.getElementById('app-content-body').textContent = 'AppUI failed to load: ' + e.message;
  });
})();
