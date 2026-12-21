(function () {
  'use strict';

  const base = location.pathname.split('/apps/')[0];
  const params = new URLSearchParams(location.search || '');
  const HOST_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
  let current = {
    name: (params.get('android_host') || '').trim(),
    via: (params.get('android_via') || '').trim(),
    apps: ['android/device'],
    home: null,
    statusLoaded: false,
  };
  let discovered = [];
  let shell = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
  }
  function fmtGib(bytes) {
    return bytes != null ? (bytes / 1073741824).toFixed(1) + ' GiB' : '-';
  }
  function fmtUptime(ms) {
    if (ms == null) return '-';
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    return h + 'h ' + m + 'm';
  }
  function label(p) {
    return p.name + (p.via ? ' via ' + p.via : '');
  }

  async function fetchDeviceStatus(phone) {
    if (!HOST_RE.test(phone.name) || (phone.via && !HOST_RE.test(phone.via))) {
      throw new Error('Select a valid Android device.');
    }
    const url = base + '/v1/apps/providers/pylon/' + (phone.via ? 'call' : 'android_home');
    const body = phone.via
      ? { host: phone.via, app: 'providers/pylon', op: 'android_home',
          args: { host: phone.name, op: 'status', confirm: true }, confirm: true }
      : { host: phone.name, op: 'status', confirm: true };
    try {
      const res = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin', signal: AbortSignal.timeout(20000),
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const r = await res.json();
        if (r.ok && r.data && r.data.ok) return r.data;
        if (r.offline || r.stale) throw new Error(r.stale ? 'Phone session is stale.' : 'Phone is offline or disconnected.');
      }
    } catch (e) {
      if (e && /offline|stale/i.test(e.message)) throw e;
    }
    // Fallback for standard Bridge APK or stopped Pylon Server: direct authenticated android/device.status
    return await window.PylonAndroid.invoke(phone, 'android/device', 'status');
  }

  function renderCards(box, d) {
    const hosting = d.hosting || {};
    const home = d.home || null;
    const pyVer = d.python || (d.runtime && d.runtime.version) || 'embedded';
    const warns = Array.isArray(d.warnings) && d.warnings.length ? d.warnings.map(w => w.replaceAll('_', ' ')).join(' / ') : 'None';
    const homeLabel = home ? (home.ready ? 'Ready (v' + (home.api_version || 1) + ')' : home.available ? 'Stopped (' + (home.reason || 'stopped') + ')' : 'Standard Bridge') : 'Standard Bridge';
    const hostLabel = hosting.running ? 'HTTPS active' : 'HTTPS stopped';
    const hostSub = hosting.running
      ? ((hosting.owner || '') + (hosting.loopback_origin ? ' · Tunnel on' : ' · Tunnel off'))
      : 'Start Pylon Server on phone to enable HTTPS / Home';
    box.innerHTML =
      '<article class="ad-card"><span class="k">Device</span><span class="v">' + esc(d.model || current.name) + '</span><span class="s">Android ' + esc(d.android || '?') + (d.build ? ' · Build ' + esc(d.build) : '') + (d.version ? ' (' + esc(d.version) + ')' : '') + '</span></article>' +
      '<article class="ad-card"><span class="k">Battery</span><span class="v">' + esc(d.battery_pct != null && d.battery_pct >= 0 ? d.battery_pct + '%' : 'Unavailable') + '</span><span class="s">' + (d.charging ? 'Charging' : 'On battery') + ' · ' + (d.device_idle ? 'Doze / idle' : 'Active') + (d.battery_exempt != null ? (d.battery_exempt ? ' · Battery exempt' : ' · Battery optimized') : '') + '</span></article>' +
      '<article class="ad-card"><span class="k">Storage</span><span class="v">' + esc(fmtGib(d.free_bytes)) + ' free</span><span class="s">Total ' + esc(fmtGib(d.total_bytes)) + (d.free_pct != null ? ' · ' + esc(d.free_pct) + '% free' : '') + '</span></article>' +
      '<article class="ad-card"><span class="k">Uptime &amp; Runtime</span><span class="v">' + esc(fmtUptime(d.uptime_ms)) + '</span><span class="s">CPython ' + esc(pyVer) + ' · Notifications: ' + (d.notifications ? 'on' : 'off') + '</span></article>' +
      '<article class="ad-card"><span class="k">Private Home &amp; Listeners</span><span class="v">' + esc(homeLabel) + '</span><span class="s">' + esc(hostLabel) + ' — ' + esc(hostSub) + '</span></article>' +
      '<article class="ad-card"><span class="k">Background &amp; Alerts</span><span class="v">' + esc(warns) + '</span><span class="s">Autostart: ' + (d.autostart ? 'on' : 'off') + ' · Firebase wake: ' + (d.push_registered ? 'ready' : 'unavailable') + '</span></article>';
  }

  function mount(el) {
    el.innerHTML =
      '<div class="ad-wrap">' +
        '<section class="ad-hero">' +
          '<p class="ad-kicker" id="ad-kicker">Android device</p>' +
          '<h1 class="ad-title" id="ad-title">Device Status</h1>' +
          '<div class="ad-bar">' +
            '<select id="ad-select" aria-label="Android device"></select>' +
            '<button class="ad-btn primary" type="button" id="ad-refresh">↻ Refresh</button>' +
            '<button class="ad-btn" type="button" id="ad-home">Open Home</button>' +
            '<button class="ad-btn" type="button" id="ad-website">Open Website</button>' +
            '<button class="ad-btn" type="button" id="ad-diag">Diagnostics</button>' +
            '<button class="ad-btn" type="button" id="ad-wake">Wake phone</button>' +
            '<a class="ad-btn" href="' + esc(base + '/apps/platform/backend_manager/') + '">Backend Manager</a>' +
          '</div>' +
          '<p class="ad-status" id="ad-status" role="status">Loading device status…</p>' +
        '</section>' +
        '<div id="ad-error" class="ad-error" hidden></div>' +
        '<div id="ad-grid" class="ad-grid"></div>' +
      '</div>';

    const select = el.querySelector('#ad-select');
    const refreshBtn = el.querySelector('#ad-refresh');
    const homeBtn = el.querySelector('#ad-home');
    const siteBtn = el.querySelector('#ad-website');
    const diagBtn = el.querySelector('#ad-diag');
    const wakeBtn = el.querySelector('#ad-wake');
    const statusEl = el.querySelector('#ad-status');
    const errorEl = el.querySelector('#ad-error');
    const gridEl = el.querySelector('#ad-grid');
    const kickerEl = el.querySelector('#ad-kicker');
    const titleEl = el.querySelector('#ad-title');

    function syncUrl() {
      if (!current.name) return;
      const q = new URLSearchParams({ android_host: current.name });
      if (current.via) q.set('android_via', current.via);
      history.replaceState(null, '', location.pathname + '?' + q.toString());
    }

    async function loadDevices() {
      try {
        const res = await window.PylonAndroid.discover();
        discovered = res.devices.filter(d => d.apps.includes('android/device'));
        if (!current.name && discovered.length) {
          current = { ...discovered[0] };
          syncUrl();
        }
        select.replaceChildren();
        const items = discovered.slice();
        if (current.name && !items.some(d => d.name === current.name && d.via === current.via)) {
          items.unshift({ ...current });
        }
        for (const p of items) {
          const opt = new Option(label(p), window.PylonAndroid.key(p));
          select.add(opt);
        }
        if (current.name) select.value = window.PylonAndroid.key(current);
      } catch (_e) {
        if (current.name) {
          select.replaceChildren(new Option(label(current), window.PylonAndroid.key(current)));
        }
      }
    }

    async function refresh() {
      if (!current.name) {
        statusEl.textContent = 'No enrolled Android device found.';
        errorEl.hidden = false;
        errorEl.textContent = 'Connect an Android phone in Pylon Bridge or open from Backend Manager.';
        gridEl.innerHTML = '';
        return;
      }
      refreshBtn.disabled = true;
      errorEl.hidden = true;
      kickerEl.textContent = 'Android device · ' + label(current);
      titleEl.textContent = current.name;
      statusEl.textContent = 'Reading live status from ' + label(current) + '…';
      try {
        const d = await fetchDeviceStatus(current);
        current.home = d.home || null;
        current.statusLoaded = true;
        titleEl.textContent = (d.model || current.name) + (d.android ? ' · Android ' + d.android : '');
        renderCards(gridEl, d);
        wakeBtn.disabled = d.push_registered === false;
        statusEl.textContent = 'Updated ' + new Date().toLocaleTimeString() + ' from ' + label(current) + '.';
        if (shell && shell.setStatus) shell.setStatus(label(current) + ' · updated ' + new Date().toLocaleTimeString());
      } catch (e) {
        gridEl.innerHTML = '';
        errorEl.hidden = false;
        errorEl.textContent = 'Could not read device status from ' + label(current) + ': ' + (e && e.message || e) + ' (Desktop data is never substituted.)';
        statusEl.textContent = 'Disconnected or unavailable.';
        if (shell && shell.setStatus) shell.setStatus('Error: ' + (e && e.message || e));
      } finally {
        refreshBtn.disabled = false;
      }
    }

    select.onchange = () => {
      const picked = discovered.find(d => window.PylonAndroid.key(d) === select.value);
      if (picked) {
        current = { ...picked };
        syncUrl();
        refresh();
      }
    };
    refreshBtn.onclick = refresh;
    homeBtn.onclick = () => window.PylonAndroid.openHome(current);
    siteBtn.onclick = () => window.PylonAndroid.open(current);
    diagBtn.onclick = () => window.PylonAndroid.openDiagnostics(current);
    wakeBtn.onclick = async () => {
      wakeBtn.disabled = true;
      try {
        const r = await window.PylonAndroid.wake(current);
        statusEl.textContent = r.accepted ? 'Wake requested via Firebase. Refresh in a few seconds.' : 'Wake declined.';
      } catch (e) {
        statusEl.textContent = e.message;
      } finally {
        wakeBtn.disabled = false;
      }
    };

    loadDevices().then(refresh);
  }

  window.AppUIReady.then(function () {
    shell = AppUI.createApp({
      id: 'android-device',
      title: current.name ? ('Android Device — ' + current.name) : 'Android Device',
      menubar: { theme: true },
      content: { render: mount },
      statusbar: {},
    });
  });
})();
