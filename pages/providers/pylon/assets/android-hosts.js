(() => {
  'use strict';
  const base = location.pathname.split('/apps/')[0];
  const node = (tag, title) => {
    const n = document.createElement(tag);
    if (title) n.textContent = title;
    return n;
  };
  const button = (label, click) => {
    const b = node('button', label);
    b.type = 'button';
    b.onclick = click;
    return b;
  };
  async function provider(via, op, args = {}) {
    const response = await fetch(base + '/v1/apps/providers/pylon/' + (via ? 'call' : op), {
      method:'POST', headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(20000),
      body:JSON.stringify(via ? {host:via, app:'providers/pylon', op, args, confirm:true} : args)
    });
    if (!response.ok) throw Error('Pylon returned HTTP ' + response.status);
    const r = await response.json();
    if (r.offline || r.stale) throw Error('Bridge offline or stale');
    if (!r.ok) throw Error(r.error || 'Operation unavailable');
    return r;
  }
  function invoke(phone, app, op, args = {}) {
    return provider(phone.via, 'call', {host:phone.name, app, op, args, confirm:true});
  }
  function wake(phone) {
    return provider(phone.via, 'android_wake', {host:phone.name, confirm:true});
  }
  const label = p => p.name + (p.via ? ' via ' + p.via : '');
  const key = p => JSON.stringify([p.via, p.name]);
  const connectionLog = new Map();
  function redactError(msg) {
    return String(msg || 'Operation failed')
      .replace(/pylon-device-v1-[0-9a-f]{16,}/gi, '[redacted-token]')
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
      .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [redacted]');
  }
  function noteConnection(id, online) {
    const prev = connectionLog.get(id);
    const now = new Date().toLocaleTimeString();
    if (!prev) {
      connectionLog.set(id, { online, note: (online ? 'Online' : 'Offline') + ' since ' + now });
    } else if (prev.online !== online) {
      connectionLog.set(id, { online, note: (online ? 'Reconnected' : 'Disconnected') + ' at ' + now });
    }
    return connectionLog.get(id).note;
  }
  async function discover() {
    const local = await provider('', 'host_list');
    const phones = (hosts, via) => hosts.filter(h => h.transport === 'agent' &&
      Array.isArray(h.apps) && h.apps.some(a => a.startsWith('android/'))).map(h => ({...h, via}));
    const failures = [];
    const nested = await Promise.all(local.hosts.filter(h => ['https','ssh'].includes(h.transport)).map(async h => {
      try { return phones((await provider(h.name,'host_list')).hosts,h.name); }
      catch { failures.push(h.name); return []; }
    }));
    return {devices:[...phones(local.hosts,''), ...nested.flat()], failures};
  }

  // Resolve only same-site file paths. No browser URL is sent to the registrar.
  function localFile(ref, current) {
    if (!ref || !ref.trim() || /^(?:#|\?|\/\/|[a-z][\w+.-]*:)/i.test(ref.trim()) || ref.includes('\\')) return null;
    try {
      const origin = 'https://site.invalid';
      const url = new URL(ref, origin + '/' + current.split('/').map(encodeURIComponent).join('/'));
      if (url.origin !== origin) return null;
      const path = decodeURIComponent(url.pathname).slice(1).replace(/(^|\/)$/, '$1index.html');
      if (path.length > 2048 || path.split('/').some(s => !s || s.startsWith('.') || /[:%?#\\\x00-\x1f]/.test(s))) return null;
      return path;
    } catch { return null; }
  }

  async function prepare(phone, file, interactive, active) {
    const resources = new Map();
    let bytes = 0, missed = 0;
    function read(name) {
      if (!active()) throw Error('Closed');
      if (!resources.has(name)) {
        if (resources.size >= 25) throw Error('Page file limit reached');
        resources.set(name, invoke(phone,'android/device','website_read',{path:name}).then(r => {
          bytes += r.data.length;
          if (bytes > 4194304) throw Error('Page size limit reached');
          return r.data;
        }));
      }
      return resources.get(name);
    }
    const html = new TextDecoder().decode(Uint8Array.from(atob(await read(file)), c => c.charCodeAt(0)));
    const template = node('template');
    template.innerHTML = html;
    const content = template.content;
    content.querySelectorAll('meta,base,iframe,frame,object,embed,template,noscript,portal').forEach(n => n.remove());
    if (!interactive) content.querySelectorAll('script,form').forEach(n => n.remove());
    const links = new Set();
    for (const n of content.querySelectorAll('a,area')) {
      const target = localFile(n.getAttribute('href'),file);
      if (target && /\.html?$/i.test(target) && links.size < 100) links.add(target);
      n.removeAttribute('href');
      n.removeAttribute('xlink:href');
    }
    const jobs = [];
    const images = {png:'png',jpg:'jpeg',jpeg:'jpeg',gif:'gif',webp:'webp',avif:'avif',svg:'svg+xml'};
    for (const n of content.querySelectorAll('img,link,script[src]')) {
      const attr = n.localName === 'link' ? 'href' : 'src';
      const ref = n.getAttribute(attr);
      n.removeAttribute('srcset');
      if (n.localName === 'img' && /^data:image\//i.test(ref)) continue;
      if (n.localName === 'link' && !n.relList.contains('stylesheet')) { n.remove(); continue; }
      const path = localFile(ref,file);
      const ext = path?.split('.').pop().toLowerCase();
      const mime = n.localName === 'img' && Object.hasOwn(images,ext) ? 'image/' + images[ext] :
        n.localName === 'link' && ext === 'css' ? 'text/css' :
        n.localName === 'script' && ext === 'js' ? 'text/javascript' : '';
      n.removeAttribute(attr);
      if (!path || !mime || jobs.length >= 64) { n.remove(); missed++; continue; }
      jobs.push(async () => {
        try { n.setAttribute(attr,'data:' + mime + ';base64,' + await read(path)); }
        catch { n.remove(); missed++; }
      });
    }
    for (let i=0; i<jobs.length && active(); i+=3) await Promise.all(jobs.slice(i,i+3).map(job => job()));
    const csp = "default-src 'none'; style-src 'unsafe-inline' data:; img-src data:; base-uri 'none'; form-action 'none'; " +
      (interactive ? "script-src 'unsafe-inline' data:; worker-src 'none'" : "script-src 'none'");
    const srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + csp +
      '"><meta name="referrer" content="no-referrer">' + template.innerHTML;
    return {srcdoc,links,missed};
  }

  function open(phone) {
    const dialog = node('dialog');
    dialog.style.cssText = 'width:min(1100px,92vw);padding:16px;border:1px solid #8886;border-radius:10px;background:Canvas;color:CanvasText';
    const bar = node('div');
    bar.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap';
    const path = node('input');
    path.value = 'index.html';
    path.setAttribute('aria-label','Website file');
    const pages = node('select');
    pages.setAttribute('aria-label','Linked pages');
    pages.hidden = true;
    const note = node('p');
    note.setAttribute('role','status');
    const viewport = node('div');
    let current = '', ticket = 0;
    async function show(file, interactive = false) {
      const id = ++ticket;
      const active = () => dialog.open && ticket === id;
      viewport.replaceChildren();
      pages.hidden = true;
      run.disabled = true;
      note.textContent = 'Loading ' + label(phone) + ' / ' + file;
      try {
        if (!file || !/\.html?$/i.test(file)) throw Error('Choose an HTML file in the website folder.');
        const result = await prepare(phone,file,interactive,active);
        if (!active()) return;
        const frame = node('iframe');
        frame.title = 'Android website';
        frame.setAttribute('sandbox',interactive ? 'allow-scripts' : '');
        frame.referrerPolicy = 'no-referrer';
        frame.style.cssText = 'display:block;width:100%;height:68vh;border:0;background:white';
        frame.srcdoc = result.srcdoc;
        viewport.append(frame);
        path.value = current = file;
        pages.replaceChildren(new Option('Linked pages',''), ...[...result.links].map(p => new Option(p,p)));
        pages.hidden = !result.links.size;
        run.disabled = false;
        run.textContent = interactive ? 'Stop scripts' : 'Run scripts';
        run.onclick = () => {
          if (interactive || window.confirm('Run scripts from ' + file + ' on ' + label(phone) +
              '? Only continue for a site you trust. Scripts run in a separate sandbox and can change its contents or navigate the frame.'))
            show(file,!interactive);
        };
        note.textContent = (interactive ? 'Scripts enabled' : 'Scripts off') + ' / ' + label(phone) +
          ' / ' + current + (result.missed ? ' / ' + result.missed + ' resources unavailable' : '');
      } catch (e) { if (active()) note.textContent = e.message; }
    }
    const run = button('Run scripts',null);
    const load = button('Open file', () => show(localFile(path.value.trim() || '/', 'index.html')));
    pages.onchange = () => { if (pages.value) show(pages.value); };
    path.onkeydown = e => { if (e.key === 'Enter') load.click(); };
    bar.append(node('strong','Pylon Website'),path,load,pages,run,button('Close',() => dialog.close()));
    dialog.append(bar,note,viewport);
    document.body.append(dialog);
    dialog.onclose = () => { ticket++; dialog.remove(); };
    dialog.showModal();
    load.click();
  }

  function homeUrl(phone) {
    const q = new URLSearchParams({ android_host: phone.name });
    if (phone.via) q.set('android_via', phone.via);
    return base + '/apps/platform/home/?' + q.toString();
  }

  function openHome(phone) {
    const url = homeUrl(phone);
    const home = phone && phone.home;
    if (home && home.available === false || (!home && phone && phone.statusLoaded)) {
      const dialog = node('dialog');
      dialog.style.cssText = 'max-width:520px;padding:18px;border:1px solid #8886;border-radius:10px;background:Canvas;color:CanvasText';
      const title = node('h3', 'Private Home not enabled on ' + label(phone));
      title.style.marginTop = '0';
      const body = node('p',
        'This phone is running the standard Pylon Bridge APK without the private embedded Home payload. ' +
        'To enable Home on this phone, install the private PylonHomePrivate.apk build (with explicit owner approval) ' +
        'and start Pylon Server on the phone. Static website hosting remains available separately via Open Website.');
      const actions = node('div');
      actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:14px';
      actions.append(button('Open Website', () => { dialog.close(); open(phone); }), button('Close', () => dialog.close()));
      dialog.append(title, body, actions);
      document.body.append(dialog);
      dialog.onclose = () => dialog.remove();
      dialog.showModal();
      return;
    }
    if (home && home.available === true && home.ready === false) {
      const dialog = node('dialog');
      dialog.style.cssText = 'max-width:520px;padding:18px;border:1px solid #8886;border-radius:10px;background:Canvas;color:CanvasText';
      const title = node('h3', 'Pylon Server is stopped on ' + label(phone));
      title.style.marginTop = '0';
      const body = node('p',
        'Private Home is installed on this phone, but Pylon Server is currently stopped. ' +
        'Start Pylon Server on the phone first, then refresh or open Home.');
      const actions = node('div');
      actions.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:14px';
      actions.append(
        button('Open Home anyway', () => { dialog.close(); window.open(url, '_blank', 'noopener'); }),
        button('Close', () => dialog.close())
      );
      dialog.append(title, body, actions);
      document.body.append(dialog);
      dialog.onclose = () => dialog.remove();
      dialog.showModal();
      return;
    }
    window.open(url, '_blank', 'noopener');
  }

  async function openDiagnostics(phone) {
    const dialog = node('dialog');
    dialog.style.cssText = 'width:min(680px,92vw);padding:18px;border:1px solid #8886;border-radius:10px;background:Canvas;color:CanvasText';
    const title = node('h3', 'Android Diagnostics — ' + label(phone));
    title.style.marginTop = '0';
    const pre = node('pre', 'Loading redacted diagnostics...');
    pre.style.cssText = 'white-space:pre-wrap;font-size:12px;max-height:55vh;overflow:auto;padding:10px;border:1px solid #8884;border-radius:6px';
    const close = button('Close', () => dialog.close());
    const refreshBtn = button('Refresh', () => loadDiag());
    const bar = node('div');
    bar.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:12px';
    bar.append(refreshBtn, close);
    dialog.append(title, pre, bar);
    document.body.append(dialog);
    dialog.onclose = () => dialog.remove();
    dialog.showModal();
    async function loadDiag() {
      refreshBtn.disabled = true;
      pre.textContent = 'Loading redacted diagnostics...';
      try {
        const d = await invoke(phone, 'android/device', 'diagnostics');
        const upS = d.service_uptime_ms ? Math.round(d.service_uptime_ms / 1000) + 's' : 'stopped';
        const lastOk = d.last_success_ms ? new Date(d.last_success_ms).toLocaleString() : 'none yet';
        const lines = [
          'Build: ' + (d.build ?? '?') + (d.version ? ' (' + d.version + ')' : ''),
          'Service uptime: ' + upS,
          'Last successful call: ' + lastOk,
          'Listener failures: ' + (d.listener_failures ?? 0),
          'Home: ' + (d.home ? (d.home.ready ? 'ready' : d.home.reason || 'unavailable') : 'unavailable'),
          'HTTPS hosting: ' + (d.hosting ? (d.hosting.running ? 'running' : 'stopped') : 'unknown'),
          '',
          'Recent redacted logs (' + (Array.isArray(d.logs) ? d.logs.length : 0) + '):',
          ...(Array.isArray(d.logs) && d.logs.length ? d.logs.map(l => '  ' + redactError(l)) : ['  (no recent events)'])
        ];
        pre.textContent = lines.join('\n');
      } catch (e) {
        pre.textContent = 'Diagnostics unavailable: ' + redactError(e.message);
      } finally {
        refreshBtn.disabled = false;
      }
    }
    loadDiag();
  }

  async function enrollmentLinks(root) {
    root.replaceChildren(node('h2','Device enrollment'),node('p',
      'Sign in as owner on the HTTPS registrar to review or revoke devices. To add an Android phone, open Pylon Bridge on it and sign in with the registrar address.'));
    try {
      const {hosts} = await provider('', 'host_list');
      for (const host of hosts) {
        if (host.transport !== 'https') continue;
        let url;
        try { url = new URL(host.address); } catch { continue; }
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) continue;
        url.pathname = url.pathname.replace(/\/+$/,'') + '/apps/platform/daemon_manager/';
        if (url.origin === location.origin) continue;
        const link = node('a','Manage enrollment on ' + host.name + ' (' + url.host + ')');
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const line = node('p');
        line.append(link);
        root.append(line);
      }
    } catch { root.append(node('p','Registered hosts unavailable.')); }
    const manage = node('a','Manage hosts');
    manage.href = base + '/apps/providers/pylon/';
    root.append(manage);
  }

  function mount(root, daemon = false) {
    const section = node('section');
    section.style.cssText = 'margin:12px 0;padding:12px;border:1px solid #8886;border-radius:8px';
    const rows = node('div');
    const refresh = button('Refresh Android', async () => {
      refresh.disabled = true;
      rows.textContent = 'Checking registrars...';
      try {
        const {devices, failures} = await discover();
        rows.textContent = devices.length ? '' : 'No Android devices found.';
        if (failures.length) rows.append(node('p','Discovery unavailable on ' + failures.join(', ')));
        const states = new Map();
        if (daemon) await Promise.all([...new Set(devices.map(d => d.via))].map(async via => {
          try {
            const {hosts} = await provider(via,'host_status');
            for (const h of hosts) states.set(key({via,name:h.host}),h);
          } catch { /* Android status remains available without registrar metrics. */ }
        }));
        await Promise.all(devices.map(async phone => {
          const row = node('div');
          row.style.cssText = 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px';
          const status = node('span','Checking...');
          const packages = node('a','Packages');
          packages.href = base + '/apps/platform/app_manager/?android=1&device=' + encodeURIComponent(key(phone));
          row.append(node('strong',label(phone)),status);
          if (phone.apps.includes('android/packages')) row.append(packages);
          rows.append(row);
          const state = states.get(key(phone));
          const daemonInfo = daemon ? node('details') : null;
          const daemonBody = daemon ? node('p', '') : null;
          if (daemon) {
            daemonInfo.append(node('summary','Agent details'), daemonBody);
            rows.append(daemonInfo);
          }
          function updateDaemonInfo(d, errText) {
            if (!daemonBody) return;
            const connChange = noteConnection(key(phone), !errText);
            const parts = [
              state?.endpoint,
              connChange,
              state?.heartbeat_age_s != null ? 'Heartbeat ' + Math.round(state.heartbeat_age_s) + 's ago' : '',
              state?.reconnects != null ? 'Reconnects: ' + state.reconnects : '',
              state?.calls != null ? state.calls + ' calls' : '',
              d ? (d.autostart ? 'Autostart on' : 'Autostart off') : '',
              d ? (d.push_registered ? 'Wake ready (FCM)' : 'Wake unavailable (no FCM)') : '',
              d && d.device_idle ? 'Phone in Doze/idle' : '',
              d && d.battery_exempt != null ? (d.battery_exempt ? 'Battery exempt' : 'Battery optimized') : '',
              d && d.build ? 'Build ' + d.build : '',
              d && d.hosting ? (d.hosting.running ? 'Website HTTPS active (disabling hosting leaves Bridge connected)' : 'Website HTTPS stopped (Bridge connected)') : '',
              phone.apps.join(', '),
              errText ? 'Error: ' + redactError(errText) : ''
            ].filter(Boolean);
            daemonBody.textContent = parts.join(' / ');
          }
          if (!phone.apps.includes('android/device')) {
            status.textContent = 'Device status unavailable';
            updateDaemonInfo(null, 'android/device not advertised by this phone');
            return;
          }
          const homeBtn = button('Open Home', () => openHome(phone));
          row.append(homeBtn, button('Open Website', () => open(phone)));
          if (daemon) row.append(button('Diagnostics', () => openDiagnostics(phone)));
          const wakeBtn = button('Wake phone',async () => {
            wakeBtn.disabled = true;
            try { status.textContent = (await wake(phone)).accepted ? 'Wake requested' : 'Wake declined'; }
            catch (e) { status.textContent = redactError(e.message); }
            finally { wakeBtn.disabled = false; }
          });
          row.append(wakeBtn);
          try {
            const d = await invoke(phone,'android/device','status');
            phone.home = d.home || null;
            phone.statusLoaded = true;
            if (d.push_registered === false) {
              wakeBtn.disabled = true;
              wakeBtn.title = 'Firebase wake token not registered on this phone';
            }
            const homeText = d.home ? (d.home.ready ? 'Home ready' : d.home.available ? 'Home stopped' : 'Bridge only') : 'Bridge only';
            status.textContent = [d.model,'Online',d.battery_pct != null ? d.battery_pct + '%' : '',
              d.hosting ? (d.hosting.running ? 'HTTPS active' : 'HTTPS stopped') : '', homeText].filter(Boolean).join(' / ');
            updateDaemonInfo(d, null);
          } catch (e) {
            const clean = redactError(e.message);
            status.textContent = clean;
            updateDaemonInfo(null, clean);
          }
        }));
      } catch (e) { rows.textContent = e.message; }
      finally { refresh.disabled = false; }
    });
    section.append(node('strong','Android devices '),refresh,rows);
    root.append(section);
    refresh.click();
    return () => refresh.click();
  }
  window.PylonAndroid = {enrollmentLinks, discover, invoke, key, label, wake, open, openHome, openDiagnostics, homeUrl, mount};
})();
