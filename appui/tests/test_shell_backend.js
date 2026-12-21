/* node --test pylon-client/appui/tests/test_shell_backend.js - the View menu's Backend (where an app's API runs). */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function shell(pathname, extra = {}) {
  const sandbox = {console, location: {pathname}, AppUIShortcuts: {normalize: s => s}, ...extra};
  sandbox.window = sandbox; vm.createContext(sandbox);
  for (const f of ['app-commands.js', 'runtime/declared-sidebars.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../ui/shell', f), 'utf8'), sandbox);
  return sandbox;
}

const APPS = [{app_id: 'documents/pptx_diagrams'}, {app_id: 'remote/sim/manager'}, {app_id: 'remote/sim'}];
const plain = x => JSON.parse(JSON.stringify(x));          // objects made in the vm sandbox have its own prototypes

test('the View menu offers Backend on every page', () => {
  const s = shell('/apps/documents/pptx_diagrams/');
  const items = s.AppUIShellCommands.buildViewMenuItems({});
  assert.ok(items.some(i => i.id === 'view.backend'));
  const cmds = s.AppUIShellCommands.buildViewCommands({config: {}});
  assert.ok(cmds.some(c => c.id === 'view.backend' && typeof c.run === 'function'));
});

test('the page app comes from the longest id in the URL, else the config id', () => {
  const s = shell('/apps/remote/sim/manager/index.htm');
  assert.equal(s.AppUIShellDeclaredSidebars.appFor(APPS, {}).app_id, 'remote/sim/manager');
  const t = shell('/somewhere/');
  assert.equal(t.AppUIShellDeclaredSidebars.appFor(APPS, {id: 'documents-pptx_diagrams'}).app_id, 'documents/pptx_diagrams');
  assert.equal(t.AppUIShellDeclaredSidebars.appFor(APPS, {id: 'nope'}), null);
});

test('backend options: this host, every host, and the current fallback list', () => {
  const s = shell('/apps/x/y/');
  const choices = [{name: 'remote', label: 'REMOTE lab', transport: 'ssh'}, {name: 'appforge', label: 'appforge', transport: 'https'}];
  const here = s.AppUIShellCommands.backendOptions({hosts: []}, choices);
  assert.equal(here.current, '');
  assert.deepEqual(plain(here.options.map(o => o.value)), ['', 'remote', 'appforge']);
  assert.match(here.options[1].label, /remote - REMOTE lab \(ssh\)/);
  const one = s.AppUIShellCommands.backendOptions({hosts: ['remote']}, choices);
  assert.equal(one.current, 'remote');
  const two = s.AppUIShellCommands.backendOptions({hosts: ['remote', 'appforge']}, choices);
  assert.equal(two.current, 'remote,appforge');
  assert.ok(two.options.some(o => o.value === 'remote,appforge' && /first reachable/.test(o.label)));
  const gone = s.AppUIShellCommands.backendOptions({hosts: ['oldhost']}, choices);
  assert.ok(gone.options.some(o => o.value === 'oldhost' && /current/.test(o.label)));
});

test('choosing a host calls route_set with confirm and toasts the outcome', async () => {
  const calls = [], toasts = [];
  let formOpts = null;
  const s = shell('/apps/documents/pptx_diagrams/', {
    AppUIAssets: {load: async () => {}},
    AppUIToast: {success: m => toasts.push(['ok', m]), error: m => toasts.push(['err', m])},
    AppUIDialog: {form: o => { formOpts = o; return {}; }, show: () => {}},
    AppUIApi: {
      requestResponse: async () => ({data: {apps: APPS}}),
      operation: async (app, op, body) => {
        calls.push([app, op, body]);
        if (op === 'routes') return {ok: true, app: {app: 'documents/pptx_diagrams', routable: true, hosts: [], pattern: null},
                                     choices: [{name: 'remote', label: 'REMOTE', transport: 'ssh'}]};
        return {ok: true, hosts: body.hosts};
      },
    },
  });
  await s.AppUIShellCommands.openBackendChooser({config: {}});
  assert.deepEqual(plain(calls[0]), ['providers/pylon', 'routes', {page: '/apps/documents/pptx_diagrams/', page_id: ''}]);
  assert.equal(formOpts.fields[0].default, '');
  assert.equal(formOpts.onSubmit({backend: 'remote'}), true);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(plain(calls[2]), ['providers/pylon', 'route_set', {app: 'documents/pptx_diagrams', hosts: ['remote'], confirm: true,
                                                                       reason: 'Backend dialog'}]);
  assert.deepEqual(toasts, [['ok', 'documents/pptx_diagrams now runs on remote (from its next call)']]);
});

test('the dialog names the last route change and offers Undo back to it', async () => {
  const calls = [];
  let formOpts = null;
  const s = shell('/apps/analytics/report/', {
    AppUIAssets: {load: async () => {}}, AppUIToast: {success: () => {}, error: () => {}},
    AppUIDialog: {form: o => { formOpts = o; return {}; }, show: () => {}},
    AppUIApi: {
      operation: async (app, op, body) => {
        calls.push([app, op, body]);
        if (op === 'routes') return {ok: true, app: {app: 'analytics/report', routable: true, hosts: ['remote'], pattern: null},
                                     choices: [{name: 'remote', label: 'REMOTE', transport: 'ssh'}]};
        if (op === 'route_history') return {ok: true, changes: [{app: 'analytics/report', before: [], after: ['remote'], user: 'remote',
                                                                 at: 1797563424, reason: 'test'}]};
        return {ok: true, hosts: body.hosts};
      },
    },
  });
  await s.AppUIShellCommands.openBackendChooser({config: {}});
  assert.match(formOpts.note, /Last change: this host → remote by remote at .* \(test\)\./);
  const undo = formOpts.fields[0].options.find(o => /Undo the last change \(back to this host\)/.test(o.label));
  assert.ok(undo, 'an Undo choice');
  assert.equal(formOpts.onSubmit({backend: undo.value}), true);
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(plain(calls[2]), ['providers/pylon', 'route_set', {app: 'analytics/report', hosts: [], confirm: true,
                                                                       reason: 'Backend dialog: undo'}]);
});

test('a never-routed app explains why instead of offering hosts', async () => {
  let shown = null;
  const s = shell('/apps/platform/deploy/', {
    AppUIAssets: {load: async () => {}}, AppUIToast: {error: () => {}},
    AppUIDialog: {form: () => { throw new Error('no form'); }, show: o => { shown = o; }},
    AppUIApi: {requestResponse: async () => ({data: {apps: [{app_id: 'platform/deploy'}]}}),
               operation: async () => ({ok: true, app: {app: 'platform/deploy', routable: false, why: 'platform/deploy stays on this host'}, choices: []})},
  });
  await s.AppUIShellCommands.openBackendChooser({config: {}});
  assert.match(shown.body, /stays on this host/);
});


test('Theme moved into the View menu', () => {
  const s = shell('/apps/x/y/');
  let toggled = 0;
  s.AppUITheme = {toggle: () => { toggled++; }};
  assert.ok(s.AppUIShellCommands.buildViewMenuItems({}).some(i => i.id === 'view.toggle_theme'));
  s.AppUIShellCommands.buildViewCommands({config: {}}).find(c => c.id === 'view.toggle_theme').run();
  assert.equal(toggled, 1);
});

test('backend label: here, the host, or the first host +N', () => {
  const s = shell('/apps/x/y/');
  assert.equal(s.AppUIShellCommands.backendLabel([]), 'here');
  assert.equal(s.AppUIShellCommands.backendLabel(['remote']), 'remote');
  assert.equal(s.AppUIShellCommands.backendLabel(['remote', 'appforge']), 'remote +1');
});

function fakeDom() {
  const made = [];
  const el = () => {
    const e = {hidden: false, textContent: '', title: '', dataset: {}, className: '', type: '', listeners: {},
               addEventListener(n, f) { this.listeners[n] = f; }, remove() { this.removed = true; }};
    made.push(e);
    return e;
  };
  return {made, document: {createElement: el}, container: {prepended: [], prepend(e) { this.prepended.push(e); }}};
}

test('the menubar indicator shows where the app runs and opens the dialog on click', async () => {
  const dom = fakeDom();
  let formOpts = null;
  const s = shell('/apps/remote/sim/manager/', {
    document: dom.document, AppUIAssets: {load: async () => {}}, AppUIToast: {success: () => {}, error: () => {}},
    AppUIDialog: {form: o => { formOpts = o; return {}; }, show: () => {}},
    AppUIApi: {
      requestResponse: async () => ({data: {apps: APPS}}),
      operation: async (app, op, body) => op === 'routes'
        ? {ok: true, app: {app: 'remote/sim/manager', routable: true, hosts: ['remote'], pattern: 'remote/sim/manager'}, choices: [{name: 'remote'}]}
        : {ok: true, hosts: body.hosts},
    },
  });
  const ind = s.AppUIShellCommands.mountBackendIndicator(dom.container, {});
  assert.equal(dom.container.prepended[0], ind.element);
  assert.equal(ind.element.hidden, true);                       // until the routing answered
  await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  assert.equal(ind.element.hidden, false);
  assert.equal(ind.element.textContent, '\u21C4 remote');
  assert.equal(ind.element.dataset.backend, 'remote');
  ind.element.listeners.click();
  for (let i = 0; i < 5 && !formOpts; i++) await new Promise(r => setTimeout(r, 0));
  assert.equal(formOpts.fields[0].default, 'remote');
  formOpts.onSubmit({backend: ''});
  for (let i = 0; i < 5 && ind.element.textContent !== '\u21C4 here'; i++) await new Promise(r => setTimeout(r, 0));
  assert.equal(ind.element.textContent, '\u21C4 here');           // updated after the change
  ind.destroy();
  assert.equal(ind.element.removed, true);
});

test('no indicator for a caller who may not see the routing', async () => {
  const dom = fakeDom();
  const s = shell('/apps/ai/vrs/', {
    document: dom.document,
    AppUIApi: {requestResponse: async () => ({data: {apps: [{app_id: 'ai/vrs'}]}}),
               operation: async () => ({ok: false, error: 'providers/pylon.routes is for the admin'})},
  });
  const ind = s.AppUIShellCommands.mountBackendIndicator(dom.container, {});
  await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  assert.equal(ind.element.hidden, true);
});

test('an anonymous visitor makes no routes call (ISS-234)', async () => {
  const dom = fakeDom();
  const calls = [];
  const s = shell('/apps/documents/sysdoc_converter/viewer/', {
    document: dom.document, __PYLON_ANONYMOUS__: true,
    AppUIApi: {operation: async (...a) => { calls.push(a); return {ok: false}; }},
  });
  const ind = s.AppUIShellCommands.mountBackendIndicator(dom.container, {});
  await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  assert.equal(calls.length, 0);
  assert.equal(ind.element.hidden, true);
});

test('the indicator costs one routes call and no /v1/apps listing (BACKEND_SWITCH #22)', async () => {
  const dom = fakeDom();
  const calls = [];
  const s = shell('/apps/remote/sim/manager/', {
    document: dom.document,
    AppUIApi: {requestResponse: async u => { calls.push(['GET', u]); return {data: {apps: APPS}}; },
               operation: async (app, op, body) => { calls.push([op, body]);
                 return {ok: true, app: {app: 'remote/sim/manager', routable: true, hosts: []}, choices: []}; }},
  });
  const ind = s.AppUIShellCommands.mountBackendIndicator(dom.container, {id: 'manager'});
  await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(plain(calls), [['routes', {page: '/apps/remote/sim/manager/', page_id: 'manager'}]]);
  assert.equal(ind.element.textContent, '\u21C4 here');
});

test('an older host that ignores page: the shared listing finds the app, then routes {app}', async () => {
  const calls = [];
  const s = shell('/apps/remote/sim/manager/', {
    AppUIApi: {requestResponse: async u => { calls.push(['GET', u]); return {data: {apps: APPS}}; },
               operation: async (app, op, body) => { calls.push([op, body]);
                 return body.app ? {ok: true, app: {app: body.app, routable: true, hosts: ['remote']}, choices: []}
                                 : {ok: true, remote_apps: {}, choices: []}; }},
  });
  const res = await s.AppUIShellCommands.resolveBackend({});
  assert.equal(res.app.app_id, 'remote/sim/manager');
  assert.deepEqual(plain(res.info.hosts), ['remote']);
  assert.deepEqual(plain(calls.map(c => c[0])), ['routes', 'GET', 'routes']);
});

test('one /v1/apps request per page: concurrent and recent callers share it', async () => {
  let gets = 0;
  const s = shell('/apps/x/y/', {
    AppUIAsyncCache: require('vm').runInNewContext(
      fs.readFileSync(path.join(__dirname, '../src/runtime/async-cache.js'), 'utf8') + ';AppUIAsyncCache', {}),
    AppUIApi: {requestResponse: async () => { gets++; return {data: {apps: APPS}}; }},
  });
  const [a, b] = await Promise.all([s.AppUIShellDeclaredSidebars.apps(), s.AppUIShellDeclaredSidebars.apps()]);
  const c = await s.AppUIShellDeclaredSidebars.apps();
  assert.equal(gets, 1);
  assert.equal(a.length, 3); assert.equal(b, a); assert.equal(c, a);
});

test('platform/home backend switcher discovers nested Android hosts and switches URL', async () => {
  const dom = fakeDom();
  let formOpts = null;
  const loc = {pathname: '/apps/platform/home/', search: '', href: 'http://127.0.0.1:8910/apps/platform/home/'};
  const s = shell('/apps/platform/home/', {
    location: loc, URLSearchParams,
    document: dom.document, AppUIAssets: {load: async () => {}}, AppUIToast: {error: () => {}},
    AppUIDialog: {form: o => { formOpts = o; return {}; }, show: () => {}},
    AppUIApi: {
      operation: async (app, op, body) => {
        if (op === 'routes') return {ok: true, app: {app: 'platform/home', routable: false, hosts: []}, choices: []};
        if (op === 'host_list') return {ok: true, hosts: [{name: 'vm', transport: 'https'}]};
        if (op === 'call' && body.host === 'vm' && body.op === 'host_list')
          return {ok: true, hosts: [{name: 'android', transport: 'agent', apps: ['android/device']}]};
        return {ok: false};
      },
    },
  });
  const ind = s.AppUIShellCommands.mountBackendIndicator(dom.container, {id: 'home'});
  await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
  assert.equal(ind.element.textContent, '\u21C4 here');
  await s.AppUIShellCommands.openBackendChooser({config: {id: 'home'}});
  assert.ok(formOpts, 'Home switcher opens a form');
  assert.deepEqual(plain(formOpts.fields[0].options.map(o => o.value)), ['', 'android:vm:android']);
  formOpts.onSubmit({backend: 'android:vm:android'});
  assert.equal(loc.href, '/apps/platform/home/?android_host=android&android_via=vm');
});

test('Android Home indicator shows android target in top-right menubar', () => {
  const dom = fakeDom();
  const s = shell('/apps/platform/home/', {
    location: {pathname: '/apps/platform/home/', search: '?android_host=android&android_via=vm'},
    URLSearchParams,
    document: dom.document,
    AppUIApi: {operation: async () => { throw new Error('should not call routes on Android Home'); }},
  });
  const ind = s.AppUIShellCommands.mountBackendIndicator(dom.container, {id: 'home'});
  assert.equal(ind.element.hidden, false);
  assert.equal(ind.element.textContent, '\u21C4 android (android)');
  assert.equal(ind.element.dataset.backend, 'android:vm:android');
});
