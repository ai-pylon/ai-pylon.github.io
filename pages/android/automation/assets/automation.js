(function () {
  'use strict';

  const base = location.pathname.split('/apps/')[0];
  let shell = null;
  let adbDevices = [];
  let bridgeDevices = [];
  let cases = [];
  let runs = [];
  let activeCase = null;
  let recording = false;
  let liveOn = false;
  let liveTimer = null;
  let liveBusy = false;
  let liveImg = null;
  let dragStart = null;

  async function api(op, args = {}) {
    const r = await fetch(base + '/v1/apps/android/automation/' + op, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin', body: JSON.stringify(args),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (!data.ok) throw new Error(data.error || 'Operation failed');
    return data;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }

  function mount(el) {
    el.innerHTML =
      '<div class="aa-layout">' +
        '<aside class="aa-side">' +
          '<div><h3>Automation Cases</h3><div class="aa-list" id="aa-cases"></div><button class="aa-btn" type="button" id="aa-new" style="margin-top:8px;width:100%">+ New case</button></div>' +
          '<div><h3>Recent Runs</h3><div class="aa-list" id="aa-runs"></div></div>' +
        '</aside>' +
        '<div class="aa-main">' +
          '<div class="aa-bar">' +
            '<label>USB ADB <select id="aa-adb"></select></label>' +
            '<button class="aa-btn" type="button" id="aa-refresh-dev">↻ Devices</button>' +
            '<button class="aa-btn primary" type="button" id="aa-shot">📷 Capture</button>' +
            '<button class="aa-btn" type="button" id="aa-live">▶ Live</button>' +
            '<select id="aa-live-ms" title="Live refresh interval"><option value="500">0.5s</option><option value="1000" selected>1s</option><option value="2000">2s</option></select>' +
            '<button class="aa-btn" type="button" id="aa-rec">● Record</button>' +
            '<button class="aa-btn primary" type="button" id="aa-run">▶ Run case</button>' +
            '<span style="flex:1"></span>' +
            '<label>Wireless Bridge <select id="aa-bridge"></select></label>' +
            '<button class="aa-btn" type="button" id="aa-wake">Wake</button>' +
            '<button class="aa-btn" type="button" id="aa-notify">Notify</button>' +
          '</div>' +
          '<p class="aa-status" id="aa-status" role="status">Ready.</p>' +
          '<div class="aa-split">' +
            '<section class="aa-card">' +
              '<h4>Live Phone Screen (click to tap · drag to swipe)</h4>' +
              '<div class="aa-screen-box" id="aa-screen"><span style="color:#94a3b8;font-size:12.5px;padding:16px;text-align:center">Select a USB device and click Capture screen</span></div>' +
              '<div class="aa-keys" id="aa-keys"></div>' +
              '<div style="display:flex;gap:6px"><input id="aa-pkg" placeholder="org.pylon.bridge" style="flex:1"><button class="aa-btn" type="button" id="aa-launch">Launch</button></div>' +
              '<div style="display:flex;gap:6px"><input id="aa-text" placeholder="Type safe ASCII text" style="flex:1"><button class="aa-btn" type="button" id="aa-sendtext">Type</button></div>' +
            '</section>' +
            '<section class="aa-card aa-editor">' +
              '<h4>Case Definition</h4>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
                '<input id="aa-cid" placeholder="case_id" style="width:180px">' +
                '<input id="aa-ctitle" placeholder="Case title" style="flex:1">' +
              '</div>' +
              '<input id="aa-cdesc" placeholder="Description">' +
              '<textarea id="aa-steps" spellcheck="false"></textarea>' +
              '<div style="display:flex;gap:8px;justify-content:flex-end">' +
                '<button class="aa-btn" type="button" id="aa-delete">Delete</button>' +
                '<button class="aa-btn primary" type="button" id="aa-save">Save case</button>' +
              '</div>' +
            '</section>' +
          '</div>' +
          '<section class="aa-card">' +
            '<h4 id="aa-film-title">Run Filmstrip</h4>' +
            '<div class="aa-film" id="aa-film"><span style="color:var(--text-muted);font-size:12.5px">Run a case or select a recent run on the left to inspect its step-by-step screenshots.</span></div>' +
          '</section>' +
        '</div>' +
      '</div>';

    const casesEl = el.querySelector('#aa-cases');
    const runsEl = el.querySelector('#aa-runs');
    const adbSel = el.querySelector('#aa-adb');
    const bridgeSel = el.querySelector('#aa-bridge');
    const statusEl = el.querySelector('#aa-status');
    const screenBox = el.querySelector('#aa-screen');
    const keysBox = el.querySelector('#aa-keys');
    const cidEl = el.querySelector('#aa-cid');
    const ctitleEl = el.querySelector('#aa-ctitle');
    const cdescEl = el.querySelector('#aa-cdesc');
    const stepsEl = el.querySelector('#aa-steps');
    const recBtn = el.querySelector('#aa-rec');
    const liveBtn = el.querySelector('#aa-live');
    const liveMsSel = el.querySelector('#aa-live-ms');
    const filmEl = el.querySelector('#aa-film');
    const filmTitle = el.querySelector('#aa-film-title');

    function setStatus(msg) {
      statusEl.textContent = msg;
      if (shell && shell.setStatus) shell.setStatus(msg);
    }

    function selectedAdb() {
      return adbDevices.find(d => d.serial === adbSel.value) || null;
    }
    function selectedBridge() {
      return bridgeDevices.find(d => window.PylonAndroid.key(d) === bridgeSel.value) || null;
    }

    function appendStep(step) {
      try {
        const list = JSON.parse(stepsEl.value || '[]');
        if (!Array.isArray(list)) return;
        list.push(step);
        stepsEl.value = JSON.stringify(list, null, 2);
      } catch (_e) {}
    }

    function selectCase(c) {
      activeCase = c;
      cidEl.value = c.id || '';
      ctitleEl.value = c.title || '';
      cdescEl.value = c.description || '';
      stepsEl.value = JSON.stringify(c.steps || [], null, 2);
      renderCases();
    }

    function renderCases() {
      casesEl.replaceChildren();
      for (const c of cases) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'aa-item' + (activeCase && activeCase.id === c.id ? ' active' : '');
        b.innerHTML = '<strong>' + esc(c.title || c.id) + '</strong><span class="sub">' + esc(c.id) + ' · ' + (c.steps ? c.steps.length : 0) + ' steps</span>';
        b.onclick = () => selectCase(c);
        casesEl.append(b);
      }
    }

    function renderRuns() {
      runsEl.replaceChildren();
      if (!runs.length) {
        runsEl.innerHTML = '<span style="font-size:12px;color:var(--text-muted)">No runs yet.</span>';
        return;
      }
      for (const r of runs) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'aa-item';
        b.innerHTML = '<span>' + esc(r.title || r.case_id) + '</span> <span class="aa-badge ' + esc(r.status) + '">' + esc(r.status) + '</span>' +
          '<span class="sub">' + esc(r.serial) + ' · ' + r.steps_executed + ' steps</span>';
        b.onclick = () => loadRunDetail(r.run_id);
        runsEl.append(b);
      }
    }

    async function loadRunDetail(runId) {
      setStatus('Loading run ' + runId + '…');
      try {
        const r = await api('run_detail', { run_id: runId });
        const run = r.run, shots = r.shots || {};
        filmTitle.textContent = 'Run Filmstrip — ' + (run.title || run.case_id) + ' (' + run.status + ')';
        filmEl.replaceChildren();
        for (const st of run.trace || []) {
          const card = document.createElement('div');
          card.className = 'aa-frame';
          const imgHtml = st.shot && shots[st.shot] ? '<img src="' + shots[st.shot] + '" alt="Step ' + (st.index + 1) + '">' : '';
          card.innerHTML =
            '<div><strong>#' + (st.index + 1) + ' ' + esc(st.action) + '</strong> <span class="aa-badge ' + esc(st.verdict) + '">' + esc(st.verdict) + '</span></div>' +
            imgHtml +
            '<div style="color:var(--text-secondary)">' + esc(st.message || st.error || (st.ms + ' ms')) + '</div>';
          filmEl.append(card);
        }
        setStatus('Loaded run ' + runId);
      } catch (e) { setStatus('Run detail failed: ' + e.message); }
    }

    function ensureScreenImg(dev) {
      if (liveImg && screenBox.contains(liveImg)) return liveImg;
      const img = document.createElement('img');
      img.alt = 'Live Android screen';
      img.draggable = false;
      const toCoords = (ev) => {
        const rect = img.getBoundingClientRect();
        const cur = selectedAdb() || dev;
        const w = (cur && cur.width) || img.naturalWidth || 1080;
        const h = (cur && cur.height) || img.naturalHeight || 2400;
        return {
          x: Math.max(0, Math.min(w, Math.round((ev.clientX - rect.left) / rect.width * w))),
          y: Math.max(0, Math.min(h, Math.round((ev.clientY - rect.top) / rect.height * h))),
        };
      };
      img.onpointerdown = (ev) => {
        ev.preventDefault();
        dragStart = toCoords(ev);
      };
      img.onpointerup = async (ev) => {
        if (!dragStart) return;
        const start = dragStart;
        dragStart = null;
        const end = toCoords(ev);
        const cur = selectedAdb();
        if (!cur) return;
        const dist = Math.hypot(end.x - start.x, end.y - start.y);
        try {
          if (dist >= 35) {
            if (recording) appendStep({ action: 'swipe', x1: start.x, y1: start.y, x2: end.x, y2: end.y, duration_ms: 300, wait_ms: 800 });
            setStatus('Swiping (' + start.x + ',' + start.y + ') → (' + end.x + ',' + end.y + ')…');
            await api('adb_action', { serial: cur.serial, action: 'swipe', x1: start.x, y1: start.y, x2: end.x, y2: end.y, duration_ms: 300, confirm: true });
          } else {
            if (recording) appendStep({ action: 'tap', x: end.x, y: end.y, wait_ms: 800 });
            setStatus('Tapping (' + end.x + ', ' + end.y + ') on ' + cur.serial + '…');
            await api('adb_action', { serial: cur.serial, action: 'tap', x: end.x, y: end.y, confirm: true });
          }
          if (!liveOn) setTimeout(() => captureScreen(true), 500);
        } catch (e) { setStatus('Input failed: ' + e.message); }
      };
      screenBox.replaceChildren(img);
      liveImg = img;
      return img;
    }

    async function captureScreen(quiet = false) {
      const dev = selectedAdb();
      if (!dev) { if (!quiet) setStatus('Select a connected USB ADB device first.'); return false; }
      if (liveBusy) return false;
      liveBusy = true;
      if (!quiet) setStatus('Capturing screen from ' + dev.serial + '…');
      try {
        const r = await api('adb_screenshot', { serial: dev.serial });
        const img = ensureScreenImg(dev);
        img.src = r.data_url;
        if (!quiet) setStatus('Captured ' + Math.round(r.bytes / 1024) + ' KiB from ' + dev.serial);
        return true;
      } catch (e) {
        if (!quiet) setStatus(e.message);
        return false;
      } finally {
        liveBusy = false;
      }
    }

    function scheduleLive() {
      if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
      if (!liveOn || !el.isConnected) return;
      const interval = Math.max(300, parseInt(liveMsSel.value, 10) || 1000);
      liveTimer = setTimeout(async () => {
        if (!liveOn || !el.isConnected) return;
        if (!document.hidden) await captureScreen(true);
        scheduleLive();
      }, interval);
    }

    function setLive(on) {
      liveOn = Boolean(on);
      liveBtn.classList.toggle('primary', liveOn);
      liveBtn.textContent = liveOn ? '⏸ Live' : '▶ Live';
      if (liveOn) {
        setStatus('Live screen streaming (' + (parseInt(liveMsSel.value, 10) / 1000) + 's interval).');
        captureScreen(true).then(scheduleLive);
      } else {
        if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
        setStatus('Live screen paused.');
      }
    }

    for (const [k, lbl] of [['back', '◀ Back'], ['home', '● Home'], ['recents', '▢ Recents'], ['wakeup', '☀ Wake'], ['media_play_pause', '⏯ Play/Pause']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'aa-btn';
      b.textContent = lbl;
      b.onclick = async () => {
        const dev = selectedAdb();
        if (!dev) { setStatus('Select a USB ADB device first.'); return; }
        if (recording) appendStep({ action: 'key', key: k, wait_ms: 500 });
        try {
          await api('adb_action', { serial: dev.serial, action: 'key', key: k, confirm: true });
          setStatus('Sent key ' + k + ' to ' + dev.serial);
          setTimeout(captureScreen, 600);
        } catch (e) { setStatus(e.message); }
      };
      keysBox.append(b);
    }

    el.querySelector('#aa-shot').onclick = () => captureScreen(false);
    liveBtn.onclick = () => setLive(!liveOn);
    liveMsSel.onchange = () => { if (liveOn) scheduleLive(); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && liveOn) captureScreen(true); });
    recBtn.onclick = () => {
      recording = !recording;
      recBtn.classList.toggle('rec', recording);
      recBtn.textContent = recording ? '■ Recording…' : '● Record';
      setStatus(recording ? 'Recording enabled: taps, keys, and launches append to the current case.' : 'Recording stopped.');
    };
    el.querySelector('#aa-launch').onclick = async () => {
      const dev = selectedAdb();
      const pkg = el.querySelector('#aa-pkg').value.trim() || 'org.pylon.bridge';
      if (!dev) { setStatus('Select a USB ADB device first.'); return; }
      if (recording) appendStep({ action: 'launch', package: pkg, wait_ms: 1500 });
      try {
        await api('adb_action', { serial: dev.serial, action: 'launch', package: pkg, confirm: true });
        setStatus('Launched ' + pkg);
        setTimeout(captureScreen, 1200);
      } catch (e) { setStatus(e.message); }
    };
    el.querySelector('#aa-sendtext').onclick = async () => {
      const dev = selectedAdb();
      const text = el.querySelector('#aa-text').value;
      if (!dev || !text) return;
      if (recording) appendStep({ action: 'text', text, wait_ms: 500 });
      try {
        await api('adb_action', { serial: dev.serial, action: 'text', text, confirm: true });
        el.querySelector('#aa-text').value = '';
        setStatus('Sent text');
        setTimeout(captureScreen, 600);
      } catch (e) { setStatus(e.message); }
    };
    el.querySelector('#aa-new').onclick = () => selectCase({ id: 'new_case', title: 'New Android Case', description: '', steps: [{ action: 'launch', package: 'org.pylon.bridge', wait_ms: 1500 }] });
    el.querySelector('#aa-save').onclick = async () => {
      try {
        const steps = JSON.parse(stepsEl.value);
        const r = await api('set', { id: cidEl.value.trim(), title: ctitleEl.value.trim(), description: cdescEl.value.trim(), steps, confirm: true });
        cases = r.cases || [];
        selectCase(r.case);
        setStatus('Saved case ' + r.case.id);
      } catch (e) { setStatus('Save failed: ' + e.message); }
    };
    el.querySelector('#aa-delete').onclick = async () => {
      const id = cidEl.value.trim();
      if (!id || !window.confirm('Delete case ' + id + '?')) return;
      try {
        const r = await api('delete', { id, confirm: true });
        cases = r.cases || [];
        if (cases.length) selectCase(cases[0]);
        else renderCases();
        setStatus('Deleted case ' + id);
      } catch (e) { setStatus('Delete failed: ' + e.message); }
    };
    el.querySelector('#aa-run').onclick = async () => {
      const dev = selectedAdb();
      const id = cidEl.value.trim();
      if (!dev) { setStatus('Select a USB ADB device first.'); return; }
      if (!id) { setStatus('Save or select a case first.'); return; }
      setStatus('Running case ' + id + ' on ' + dev.serial + '…');
      try {
        const r = await api('run', { id, serial: dev.serial, confirm: true });
        await loadRuns();
        await loadRunDetail(r.run.run_id);
        setStatus('Run ' + r.run.run_id + ' finished: ' + r.run.status);
      } catch (e) { setStatus('Run failed: ' + e.message); }
    };
    el.querySelector('#aa-wake').onclick = async () => {
      const p = selectedBridge();
      if (!p) { setStatus('No wireless Bridge phone selected.'); return; }
      try {
        const r = await window.PylonAndroid.wake(p);
        setStatus(r.accepted ? 'Wake requested via Firebase.' : 'Wake declined.');
      } catch (e) { setStatus(e.message); }
    };
    el.querySelector('#aa-notify').onclick = async () => {
      const p = selectedBridge();
      if (!p) { setStatus('No wireless Bridge phone selected.'); return; }
      const msg = window.prompt('Notification message for ' + window.PylonAndroid.label(p) + ':', 'Hello from AI Pylon');
      if (!msg) return;
      try {
        await window.PylonAndroid.invoke(p, 'android/device', 'notify', { message: msg, confirm: true });
        setStatus('Notification sent to ' + window.PylonAndroid.label(p));
      } catch (e) { setStatus(e.message); }
    };

    async function loadDevices() {
      try {
        const r = await api('adb_devices', {});
        adbDevices = (r.devices || []).filter(d => d.state === 'device');
        adbSel.replaceChildren(...(adbDevices.length
          ? adbDevices.map(d => new Option((d.model || d.serial) + ' (' + d.serial + ')', d.serial))
          : [new Option('No USB ADB device', '')]));
      } catch (_e) {}
      try {
        const res = await window.PylonAndroid.discover();
        bridgeDevices = res.devices.filter(d => d.apps.includes('android/device'));
        bridgeSel.replaceChildren(...(bridgeDevices.length
          ? bridgeDevices.map(d => new Option(window.PylonAndroid.label(d), window.PylonAndroid.key(d)))
          : [new Option('No Bridge phone', '')]));
      } catch (_e) {}
    }
    async function loadRuns() {
      try { runs = (await api('runs', {})).runs || []; renderRuns(); } catch (_e) {}
    }
    async function init() {
      await loadDevices();
      try {
        cases = (await api('list', {})).cases || [];
        if (cases.length) selectCase(cases[0]);
      } catch (e) { setStatus(e.message); }
      await loadRuns();
      if (selectedAdb()) setLive(true);
    }
    el.querySelector('#aa-refresh-dev').onclick = loadDevices;
    init();
  }

  window.AppUIReady.then(function () {
    shell = AppUI.createApp({
      id: 'android-automation',
      title: 'Android Automation',
      menubar: { theme: true },
      content: { render: mount },
      statusbar: {},
    });
  });
})();
