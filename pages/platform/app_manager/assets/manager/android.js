import { $ } from './state.js';

export function mountAndroid(owner) {
  const toggle = $('#am-android');
  const panel = $('#am-android-panel');
  const field = id => $('#' + id, panel);
  const status = field('ap-status'), packages = field('ap-packages'), ops = field('ap-ops');
  const result = field('ap-result'), params = field('ap-params'), run = field('ap-run');
  const refresh = field('ap-refresh'), details = field('ap-details');
  const file = field('ap-file'), send = field('ap-send'), pending = field('ap-pending');
  const relay = window.PylonAndroid;
  const device = document.createElement('select');
  device.setAttribute('aria-label','Android device');
  const openHome = document.createElement('button');
  openHome.disabled = true;
  openHome.textContent = 'Open Home';
  openHome.className = 'am-btn';
  openHome.type = 'button';
  const open = document.createElement('button');
  open.disabled = true;
  open.textContent = 'Open Website';
  open.className = 'am-btn';
  open.type = 'button';
  const wake = field('ap-wake');
  wake.before(device,openHome,open);
  const supportedOps = document.createElement('p');
  supportedOps.style.cssText = 'margin:6px 0;font-size:12px;opacity:.85';
  status.after(supportedOps);
  let phone, wanted = new URLSearchParams(location.search).get('device');
  const invoke = (op,args) => relay.invoke(phone,'android/packages',op,args);
  owner.listen(openHome,'click',() => relay.openHome(phone));
  owner.listen(open,'click',() => relay.open(phone));
  owner.listen(device,'change',() => {
    wanted = device.value;
    file.value = '';
    field('ap-wake-status').textContent = '';
    load();
  });
  function showPending(item) {
    pending.textContent = item ? 'Awaiting phone approval for ' + item.id + ' v' + item.version +
      '. Open Pylon Bridge, review the package, then refresh here. SHA-256 ' + item.sha256 : '';
  }
  let items = [], busy = false;

  function lock(value) {
    busy = value;
    device.disabled = refresh.disabled = value;
    wake.disabled = open.disabled = openHome.disabled = value || !phone || !phone.apps.includes('android/device');
    send.disabled = file.disabled = value || !phone;
    packages.disabled = value || !items.length;
    ops.disabled = run.disabled = value || !ops.value;
    params.disabled = value || !ops.value;
  }
  function reset() {
    result.hidden = true;
    result.textContent = '';
    params.value = '{}';
  }
  function choose() {
    reset();
    const item = items[packages.selectedIndex];
    ops.replaceChildren(...(item?.operations || []).map(name => new Option(name, name)));
    details.textContent = item ? 'SHA-256  ' + item.sha256 : '';
    lock(false);
  }
  async function load() {
    if (busy) return;
    lock(true);
    status.textContent = 'Checking installed packages...';
    showPending(null);
    items = [];
    packages.replaceChildren();
    try {
      phone = null;
      const {devices, failures} = await relay.discover();
      const available = devices.filter(d => d.apps.includes('android/packages'));
      device.replaceChildren(...available.map(d => new Option(relay.label(d), relay.key(d))));
      if (wanted) device.value = wanted;
      phone = available.find(d => relay.key(d) === device.value);
      if (!phone) throw Error('Choose a registered Android device.' +
        (failures.length ? ' Unavailable registrars: ' + failures.join(', ') : ''));
      wanted = device.value;
      supportedOps.textContent = '';
      const [data, who, dev] = await Promise.all([
        invoke('list', {}),
        relay.invoke(phone, 'providers/pylon', 'whoami', {}).catch(() => null),
        phone.apps.includes('android/device') ? relay.invoke(phone, 'android/device', 'status', {}).catch(() => null) : null
      ]);
      if (owner.destroyed) return;
      if (dev && dev.ok) {
        phone.home = dev.home || null;
        phone.statusLoaded = true;
      }
      if (who && who.operations && typeof who.operations === 'object') {
        const summary = Object.entries(who.operations).map(([a, list]) => a + ' (' + (Array.isArray(list) ? list.join(', ') : '') + ')').join(' · ');
        supportedOps.textContent = 'Supported operations: ' + summary;
      }
      showPending(data.pending);
      items = data.packages;
      packages.replaceChildren(...items.map(item => new Option(item.id + '  v' + item.version, item.id)));
      status.textContent = 'Online  /  ' + items.length + (items.length === 1 ? ' package' : ' packages') +
        (data.invalid ? '  /  ' + data.invalid + ' invalid' : '');
    } catch (e) { status.textContent = e.message; }
    finally { choose(); }
  }
  owner.listen(toggle, 'click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) load();
  });
  owner.listen(send, 'click', async () => {
    if (busy) return;
    lock(true);
    try {
      const request = file.files[0];
      if (!request || request.size > 68000) throw Error('Select a signed package up to 68,000 bytes.');
      const {bundle, signature} = JSON.parse(await request.text());
      if (typeof bundle !== 'string' || typeof signature !== 'string') throw Error('Invalid signed package.');
      pending.textContent = 'Sending to Android for signature verification...';
      const reply = await invoke('stage', {bundle, signature});
      showPending(reply.pending);
      file.value = '';
    } catch (e) { pending.textContent = e.message; }
    finally { lock(false); }
  });

  owner.listen(wake, 'click', async () => {
    const note = field('ap-wake-status');
    wake.disabled = true;
    note.textContent = 'Requesting a connection...';
    try {
      const response = await relay.wake(phone);
      if (!response?.accepted || response.offline || response.stale)
        throw Error(response?.error || 'Wake request failed.');
      note.textContent = 'Firebase accepted the request. Refresh packages in a few seconds.';
    } catch (e) { note.textContent = e.message; }
    finally { wake.disabled = false; }
  });
  owner.listen(refresh, 'click', load);
  owner.listen(packages, 'change', choose);
  owner.listen(ops, 'change', reset);
  owner.listen(run, 'click', async () => {
    if (busy || !ops.value) return;
    lock(true);
    result.hidden = false;
    result.textContent = 'Running on Android...';
    try {
      const input = JSON.parse(params.value.trim() || '{}');
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Enter a JSON object.');
      const data = await invoke('call', {package: packages.value, operation: ops.value, params: input});
      result.textContent = JSON.stringify(data, null, 2);
    } catch (e) { result.textContent = e.message; }
    finally { lock(false); }
  });
  if (new URLSearchParams(location.search).has('android')) toggle.click();
}
