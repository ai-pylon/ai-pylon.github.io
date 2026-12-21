(function () {
  'use strict';

  const base = location.pathname.split('/apps/')[0];
  const params = new URLSearchParams(location.search || '');
  let current = {
    name: (params.get('android_host') || '').trim(),
    via: (params.get('android_via') || '').trim(),
    apps: ['android/files'],
  };
  let discovered = [];
  let shell = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }
  function label(p) { return p.name + (p.via ? ' via ' + p.via : ''); }
  function fmtBytes(n) {
    if (n == null) return '-';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KiB';
    return (n / 1048576).toFixed(2) + ' MiB';
  }

  async function downloadSharedFile(phone, file, statusEl) {
    const chunks = [];
    let offset = 0;
    while (true) {
      statusEl.textContent = 'Downloading ' + fmtBytes(offset) + ' / ' + fmtBytes(file.size) + '…';
      const r = await window.PylonAndroid.invoke(phone, 'android/files', 'read', { id: file.id, offset });
      const bin = Uint8Array.from(atob(r.data || ''), c => c.charCodeAt(0));
      chunks.push(bin);
      if (r.eof || !bin.length) break;
      offset = r.next;
    }
    const blob = new Blob(chunks, { type: 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'android-shared-' + String(file.id || 'file').slice(0, 8) + '.bin';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    statusEl.textContent = 'Downloaded ' + fmtBytes(blob.size) + ' from ' + label(phone) + '.';
  }

  function mount(el) {
    el.innerHTML =
      '<div class="af-wrap">' +
        '<section class="af-hero">' +
          '<h1 class="af-title">Android Shared Files</h1>' +
          '<p class="af-sub">Tap <b>Share one file with Pylon (up to 1 MiB)</b> in Pylon Bridge on your phone, then refresh here to download the read-only snapshot.</p>' +
          '<div class="af-bar">' +
            '<select id="af-select" aria-label="Android device"></select>' +
            '<button class="af-btn primary" type="button" id="af-refresh">↻ Refresh</button>' +
            '<a class="af-btn" id="af-home" href="#">Android Home</a>' +
            '<a class="af-btn" href="' + esc(base + '/apps/platform/backend_manager/') + '">Backend Manager</a>' +
          '</div>' +
          '<p class="af-status" id="af-status" role="status">Checking shared files…</p>' +
        '</section>' +
        '<div class="af-list" id="af-list"></div>' +
      '</div>';

    const select = el.querySelector('#af-select');
    const refreshBtn = el.querySelector('#af-refresh');
    const homeLink = el.querySelector('#af-home');
    const statusEl = el.querySelector('#af-status');
    const listEl = el.querySelector('#af-list');

    function syncLinks() {
      if (!current.name) return;
      const q = new URLSearchParams({ android_host: current.name });
      if (current.via) q.set('android_via', current.via);
      history.replaceState(null, '', location.pathname + '?' + q.toString());
      homeLink.href = base + '/apps/platform/home/?' + q.toString();
    }

    async function loadDevices() {
      try {
        const res = await window.PylonAndroid.discover();
        discovered = res.devices.filter(d => d.apps.includes('android/files'));
        if (!current.name && discovered.length) current = { ...discovered[0] };
        const items = discovered.slice();
        if (current.name && !items.some(d => d.name === current.name && d.via === current.via)) items.unshift({ ...current });
        select.replaceChildren(...items.map(p => new Option(label(p), window.PylonAndroid.key(p))));
        if (current.name) select.value = window.PylonAndroid.key(current);
      } catch (_e) {
        if (current.name) select.replaceChildren(new Option(label(current), window.PylonAndroid.key(current)));
      }
      syncLinks();
    }

    async function refresh() {
      if (!current.name) {
        statusEl.textContent = 'No Android device with android/files found.';
        listEl.innerHTML = '<div class="af-empty">Connect an Android phone in Pylon Bridge first.</div>';
        return;
      }
      refreshBtn.disabled = true;
      statusEl.textContent = 'Checking ' + label(current) + '…';
      try {
        const r = await window.PylonAndroid.invoke(current, 'android/files', 'list');
        const files = Array.isArray(r.files) ? r.files : [];
        listEl.replaceChildren();
        if (!files.length) {
          listEl.innerHTML = '<div class="af-empty">No file is currently shared on ' + esc(label(current)) + '. Tap <b>Share one file with Pylon</b> on the phone, then click Refresh.</div>';
        } else {
          for (const f of files) {
            const row = document.createElement('div');
            row.className = 'af-item';
            const info = document.createElement('div');
            info.innerHTML = '<strong>Shared file</strong><div class="af-meta">ID: ' + esc(f.id) + ' · Size: ' + esc(fmtBytes(f.size)) + '</div>';
            const dl = document.createElement('button');
            dl.type = 'button';
            dl.className = 'af-btn primary';
            dl.textContent = 'Download';
            dl.onclick = async () => {
              dl.disabled = true;
              try { await downloadSharedFile(current, f, statusEl); }
              catch (e) { statusEl.textContent = 'Download failed: ' + e.message; }
              finally { dl.disabled = false; }
            };
            row.append(info, dl);
            listEl.append(row);
          }
        }
        statusEl.textContent = files.length + ' shared file(s) on ' + label(current) + ' · updated ' + new Date().toLocaleTimeString();
        if (shell && shell.setStatus) shell.setStatus(label(current) + ' · ' + files.length + ' shared file(s)');
      } catch (e) {
        listEl.innerHTML = '<div class="af-empty">Unavailable: ' + esc(e.message) + '</div>';
        statusEl.textContent = 'Error: ' + e.message;
      } finally {
        refreshBtn.disabled = false;
      }
    }

    select.onchange = () => {
      const picked = discovered.find(d => window.PylonAndroid.key(d) === select.value);
      if (picked) { current = { ...picked }; syncLinks(); refresh(); }
    };
    refreshBtn.onclick = refresh;
    loadDevices().then(refresh);
  }

  window.AppUIReady.then(function () {
    shell = AppUI.createApp({
      id: 'android-files',
      title: current.name ? ('Android Shared Files — ' + current.name) : 'Android Shared Files',
      menubar: { theme: true },
      content: { render: mount },
      statusbar: {},
    });
  });
})();
