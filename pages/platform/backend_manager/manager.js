(function () {
  'use strict';
  const base = location.pathname.split('/apps/platform/backend_manager')[0];
  async function request(via, op, args = {}, timeout) {
    return post('/v1/apps/providers/pylon/' + (via ? 'call' : op),
      via ? {host:via, app:'providers/pylon', op, args, confirm:true} : args, timeout);
  }
  async function post(path, args, timeout = 15000) {
    const response = await fetch(base + path, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(timeout)
    });
    if (!response.ok) throw Error('HTTP ' + response.status);
    const result = await response.json();
    if (result.offline || result.stale) throw Error('Offline or stale');
    if (!result.ok) throw Error(result.error || 'Request failed');
    return result;
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  async function inspect(host, via, seen) {
    const {name, transport} = host;
    const apps = Array.isArray(host.apps) ? host.apps : [];
    const android = apps.includes('android/device');
    const row = {name, via, transport, heartbeat:host.heartbeat || '-', id: JSON.stringify([via, name]), android,
      features: apps.join(', '), details: '', status: 'Unknown'};
    try {
      const local = transport === 'self';
      const r = local ? {} : await request(via, 'host_test', {name});
      if (r.reachable === false) throw Error('Unreachable');
      row.status = r.warning ? 'Warning' : 'Online';
      row.latency = local ? 'Local' : r.ms == null ? '-' : r.ms + ' ms';
      row.details = [r.build, r.warning, r.memory?.limit &&
        Math.round(r.memory.used / r.memory.limit * 100) + '% RAM used'].filter(Boolean).join(' / ');
      if (!row.features && Number.isInteger(r.apps)) row.features = r.apps + ' apps';
      seen.set(row.id, new Date().toLocaleString());
      if (android) {
        try {
          const d = await request(via, 'call', {host: name, app: 'android/device',
            op: 'status', args: {}, confirm: true});
          row.details = [d.model, d.build && ('Build ' + d.build),
            d.battery_pct != null && d.battery_pct + '%' + (d.charging ? ' charging' : ''),
            d.free_bytes != null && (d.free_bytes / 1073741824).toFixed(1) + ' GiB free',
            row.details].filter(Boolean).join(' / ');
          row.wake = d.push_registered;
          row.hosting = d.hosting;
          row.home = d.home || null;
          row.statusLoaded = true;
          if (d.hosting) {
            row.details += d.hosting.running ? ' / HTTPS active' : ' / HTTPS stopped';
            if (d.hosting.running && d.hosting.loopback_origin) row.details += ' / Tunnel on';
          }
          row.details += d.home ? (d.home.ready ? ' / Home ready' : d.home.available ? ' / Home stopped' : ' / Standard Bridge') : ' / Standard Bridge';
        } catch (e) {
          row.status = 'Warning';
          row.details = 'Device status unavailable: ' + e.message;
        }
      }
    } catch (e) {
      row.status = 'Unverified';
      row.details = e.message;
    }
    row.last = seen.get(row.id) || '-';
    return row;
  }

  function controls(root) {
    const panel = element('section', '');
    panel.className = 'bm-panel';
    const app = element('select', '');
    const target = element('select', '');
    const server = element('select', '');
    const current = element('span', '');
    const result = element('pre', '');
    result.setAttribute('role', 'status');
    function field(title, input) {
      const label = element('label', title + ' ');
      label.append(input);
      return label;
    }
    function action(title, run) {
      const btn = element('button', title);
      btn.onclick = async () => {
        if (panel.inert) return;
        panel.inert = true;
        result.textContent = 'Working...';
        try { await run(); }
        catch (e) { result.textContent = e.message; }
        finally { panel.inert = false; }
      };
      return btn;
    }
    function line(...nodes) {
      const row = element('div', '');
      row.append(...nodes);
      panel.append(row);
    }
    function label(hosts) { return hosts.join(' -> ') || 'This server'; }
    const APP_ID_RE = /^[a-z0-9_]+(?:\/[a-z0-9_]+){1,2}$/;
    const routeHint = element('p', '');
    routeHint.style.cssText = 'margin:6px 0 0;font-size:12px;opacity:.85';
    function updateRouteHint() {
      if (app.value === 'personal/library/music') {
        routeHint.textContent = 'Library API host (above) is separate from playback destination: Android phones can still play tracks (including Direct Google Drive) while the Music library API stays on desktop.';
      } else {
        routeHint.textContent = '';
      }
    }
    const apply = action('Review route', async () => {
      if (!APP_ID_RE.test(app.value)) throw Error('Invalid app ID (expected group/app or group/sub/app).');
      const args = {app:app.value, hosts:target.value ? [target.value] : [], scope:'host'};
      const preview = await request('', 'route_set', {...args, confirm:false});
      if (!preview.dry_run) throw Error('No preview available');
      const change = args.app + ' on this installation: ' + label(preview.before) + ' -> ' + label(preview.after);
      if (JSON.stringify(preview.before) === JSON.stringify(preview.after)) {
        result.textContent = 'Route unchanged. ' + change;
        return;
      }
      if (!window.confirm('Save this route for all users of this server?\n' + change)) {
        result.textContent = 'Cancelled';
        return;
      }
      await request('', 'route_set', {...args, confirm:true, reason:'Backend Manager'});
      result.textContent = 'Route saved. Reopen the app to use the updated backend.';
      await readRoute();
    });
    let sequence = 0;
    async function readRoute() {
      const ticket = ++sequence;
      apply.disabled = target.disabled = true;
      current.textContent = 'Reading route...';
      target.replaceChildren(new Option('This server', ''));
      try {
        const r = await request('', 'routes', {app:app.value});
        if (sequence !== ticket) return;
        const info = r.app;
        if (!info?.routable) {
          current.textContent = info?.why || 'Routing unavailable';
          return;
        }
        for (const item of r.choices) target.add(new Option(item.name, item.name));
        current.textContent = 'Current: ' + label(info.hosts) +
          (info.pattern && info.pattern !== app.value ? ' via ' + info.pattern : '');
        target.value = info.hosts.length ? info.hosts[0] : '';
        target.disabled = apply.disabled = false;
      } catch (e) { if (sequence === ticket) current.textContent = e.message; }
    }
    app.onchange = () => { result.textContent = ''; updateRouteHint(); readRoute(); };
    line(field('App', app), current, field('Run on', target), apply);
    panel.append(routeHint);
    const logs = action('Recent errors', async () => {
      const r = await appRequest(server.value, 'platform/log', 'recent_errors', {limit:8});
      result.textContent = 'Errors on ' + (server.value || 'this server') + '\n' +
        (r.groups.slice(0,8).map(g => [g.last_seen, g.app_id || g.source, g.op,
          'x' + g.count, String(g.message || '').slice(0,280)].filter(Boolean).join('  ')).join('\n') || 'No recent errors');
    });
    function lifecycle(restart) {
      return action(restart ? 'Restart server' : 'Reload selected app', async () => {
        const host = server.value;
        const task = (restart ? 'Restart Pylon' : 'Reload ' + app.value) + ' on ' + (host || 'this server');
        if (!window.confirm(task + '? Active requests may be interrupted.')) {
          result.textContent = 'Cancelled';
          return;
        }
        const args = restart ? {when_idle:true, reason:'Backend Manager'} : {app_id:app.value};
        await request('', restart ? 'host_restart' : 'host_reload_app', {host, ...args, confirm:true}, 185000);
        result.textContent = task + ' - request accepted. Refresh to check availability.';
      });
    }
    const reload = lifecycle(false);
    line(field('Manage server', server), logs, reload, lifecycle(true));
    panel.append(result);
    root.append(panel);
    server.add(new Option('This server',''));
    server.onchange = () => result.textContent = '';
    app.disabled = apply.disabled = reload.disabled = target.disabled = true;
    appRequest('', 'platform/app_manager', 'list', {}).then(r => {
      for (const item of r.apps.sort((a,b) => a.app_id.localeCompare(b.app_id)))
        app.add(new Option(item.app_id, item.app_id));
      if (!app.length) throw Error('No apps available');
      if ([...app.options].some(o => o.value === 'personal/library/music')) app.value = 'personal/library/music';
      app.disabled = reload.disabled = false;
      updateRouteHint();
      readRoute();
    }).catch(e => current.textContent = e.message);
    return hosts => {
      const chosen = server.value;
      const names = hosts.filter(h => ['https','ssh'].includes(h.transport)).map(h => h.name);
      if (panel.inert) return;
      if (JSON.stringify(names) === JSON.stringify([...server.options].slice(1).map(o => o.value))) return;
      server.replaceChildren(new Option('This server',''), ...names.map(n => new Option(n,n)));
      if (names.includes(chosen)) server.value = chosen;
      else if (chosen) result.textContent = 'Server list changed. Check the selected server.';
    };
  }

  function appRequest(host, app, op, args) {
    return host ? request('', 'call', {host, app, op, args, confirm:true}) :
      post('/v1/apps/' + app + '/' + op, args);
  }

  function render(root) {
    root.style.cssText = 'padding:16px;overflow:auto;height:100%;box-sizing:border-box';
    const bar = element('div', '');
    bar.style.cssText = 'display:flex;align-items:center;gap:14px;flex-wrap:wrap';
    const refresh = element('button', 'Refresh');
    const summary = element('strong', 'Checking hosts...');
    bar.append(summary, refresh);
    for (const [label, path] of [['Manage hosts','providers/pylon'], ['App Manager','platform/app_manager'],
      ['Daemon Manager','platform/daemon_manager']]) {
      const link = element('a', label);
      link.href = base + '/apps/' + path + '/';
      bar.append(link);
    }
    const note = element('p', 'Checks every 60 seconds while visible. Last seen covers this session. Latency is measured from each registrar.');
    const message = element('p', '');
    message.setAttribute('role', 'status');
    const box = element('div', '');
    box.style.height = 'max(320px, 60vh)';
    root.append(bar, note);
    const setHosts = controls(root);
    root.append(message, box);
    const seen = new Map();
    function actions(row) {
      const group = element('span', '');
      group.style.cssText = 'display:inline-flex;gap:4px;flex-wrap:wrap';
      if (row.android && row.wake !== false) {
        const wake = element('button', 'Wake phone');
        wake.onclick = async () => {
          wake.disabled = true;
          try {
            const r = await request(row.via, 'android_wake', {host: row.name, confirm: true});
            message.textContent = r.accepted ? 'Wake request accepted. Refresh in a few seconds.' : 'Wake request declined.';
          } catch (e) { message.textContent = e.message; }
          finally { wake.disabled = false; }
        };
        group.append(wake);
      }
      if (row.android) {
        const openSite = element('button', 'Open Website');
        openSite.onclick = () => window.PylonAndroid.open(row);
        const openHome = element('button', 'Open Home');
        openHome.onclick = () => window.PylonAndroid.openHome(row);
        group.prepend(openHome, openSite);
        const check = element('button', 'Hosting');
        check.onclick = async () => {
          check.disabled = true;
          const h = row.hosting;
          const website = !h ? 'HTTPS status unavailable on this Bridge build.' : !h.running ?
            'Private HTTPS stopped.' : 'Owner API ' + h.owner + ' / Website ' + h.website +
              ' / Tunnel origin ' + (h.loopback_origin ? 'enabled' : 'disabled');
          message.textContent = row.name + ' - ' + website;
          try {
            const r = await appRequest(row.via, 'providers/pylon', 'call', {
              host:row.name, app:'android/device', op:'server', args:{action:'status',confirm:true}, confirm:true
            });
            message.textContent = row.name + ' - ' + website + ' Phone-only Python endpoint: ' +
              (r.running ? 'running' : 'stopped') + '. Manage private HTTPS and website hosting in Pylon Server on the phone.';
          } catch (e) { message.textContent = website + ' Phone-only endpoint unavailable: ' + e.message; }
          finally { check.disabled = false; }
        };
        group.append(check);
        const diag = element('button', 'Diagnostics');
        diag.onclick = () => window.PylonAndroid.openDiagnostics(row);
        group.append(diag);
      }
      return group;
    }
    const table = AppUIDataTable.create({
      container: box, stateKey: 'platform.backend_manager.android', getId: row => row.id,
      columns: [
        {id:'name', label:'Backend', sortable:true},
        {id:'status', label:'Status', render(row) {
          const label = element('strong', row.status);
          label.style.color = row.status === 'Online' ? 'var(--success, #16845c)' : 'var(--warning, #bf7910)';
          return label;
        }},
        {id:'actions', label:'Actions', width:'460px', render:actions},
        {id:'via', label:'Relay path', render: r => element('span', r.via ? 'via ' + r.via : 'Local')},
        {id:'transport', label:'Transport'}, {id:'latency', label:'Latency'},
        {id:'heartbeat', label:'Heartbeat'}, {id:'last', label:'Last seen', width:'160px'},
        ...['details','features'].map(id => ({id, label:id === 'details' ? 'Resources' : 'Capabilities',
          width:'210px', render(row) {
            const item = element('span', row[id]);
            item.title = row[id];
            return item;
          }})),
      ]
    });
    async function load() {
      if (refresh.disabled || document.hidden) return;
      refresh.disabled = true;
      summary.textContent = 'Checking hosts...';
      try {
        const direct = (await request('', 'host_list')).hosts;
        setHosts(direct);
        let failed = 0;
        const groups = await Promise.all(direct.map(async host => {
          const row = await inspect(host, '', seen);
          if (!['https','ssh'].includes(host.transport)) return [row];
          try {
            const [registry, activity] = await Promise.all([
              request(host.name, 'host_list'), request(host.name, 'host_status').catch(() => null)
            ]);
            const agents = registry.hosts.filter(h => h.transport === 'agent');
            for (const agent of agents) {
              const state = activity?.hosts?.find(item => item.host === agent.name);
              if (state?.heartbeat_age_s != null) agent.heartbeat = Math.round(state.heartbeat_age_s) + 's ago';
            }
            return [row, ...await Promise.all(agents.map(h => inspect(h, host.name, seen)))];
          } catch {
            failed++;
            row.details += ' Agent list unavailable';
            return [row];
          }
        }));
        const rows = groups.flat();
        table.setItems(rows);
        summary.textContent = rows.filter(r => r.status === 'Online').length + ' of ' + rows.length +
          ' online / ' + new Date().toLocaleTimeString() + (failed ? ' / Incomplete discovery' : '');
      } catch (e) {
        table.setItems([]);
        summary.textContent = 'Registry unavailable: ' + e.message;
      } finally { refresh.disabled = false; }
    }
    refresh.onclick = load;
    document.addEventListener('visibilitychange', load);
    setInterval(load, 60000);
    load();
  }
  window.AppUIReady.then(() => AppUIAssets.load('dataTable')).then(() =>
    AppUI.createApp({id:'platform-backend-manager', title:'Backend Manager', content:{render}}));
})();
