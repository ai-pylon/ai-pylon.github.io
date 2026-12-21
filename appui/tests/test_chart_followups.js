/* node --test framework/appui/tests/test_chart_followups.js — no external DOM dependency. */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function load(files, extra = {}) {
  const sandbox = {console, setTimeout, clearTimeout, ...extra}; sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ctx);
  return ctx;
}
class Element {
  constructor(fragment = false) {
    this.fragment = fragment; this.children = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.events = {}; this.className = '';
    this.classList = {contains: c => this.className.split(' ').includes(c),
      add: c => {this.className += ' ' + c;}, remove: c => {this.className = this.className.split(' ').filter(x => x !== c).join(' ');}};
  }
  appendChild(c) { if (c.fragment) c.children.slice().forEach(x => this.appendChild(x)); else {c.parentElement = this; this.children.push(c);} return c; }
  append(...kids) {kids.forEach(c => this.appendChild(c));}
  replaceChildren(...kids) {this.children = []; kids.forEach(x => this.appendChild(x));}
  setAttribute(k, v) {this.attrs[k] = v;}
  getAttribute(k) {return this.attrs[k];}
  addEventListener(type, fn) {this.events[type] = fn;}
  removeEventListener(type) {delete this.events[type];}
  querySelectorAll(selector) {
    const found = [];
    const visit = el => {for (const c of el.children) {if (c.classList.contains(selector.slice(1))) found.push(c); visit(c);}};
    visit(this); return found;
  }
  querySelector(s) {return this.querySelectorAll(s)[0] || null;}
  click() {this.events.click({stopPropagation() {}, preventDefault() {}});}
}

test('inline children reappear after collapse and remain collapsed across roots and remount', () => {
  const storage = new Map();
  const ctx = load(['ui/components/tree/tree-virtual.js', 'ui/components/tree/tree-rendering.js', 'ui/components/tree/tree-mutations.js', 'ui/components/tree/tree-keyboard.js', 'ui/components/tree/tree.js'], {
    document: {createElement: () => new Element(), createDocumentFragment: () => new Element(true), getElementById: () => ({}), head: new Element()},
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    AppUIStorage: {getJSON: (k, d) => storage.has(k) ? JSON.parse(storage.get(k)) : d, setJSON: (k, v) => storage.set(k, JSON.stringify(v))}
  });
  const container = new Element();
  const roots = [{name: 'Root', path: '/root', children: [{name: 'Child', path: '/root/child', hasChildren: false}]}];
  const make = () => ctx.AppUITree.create({container, storageKey: 'tree-test'});
  const tree = make(); tree.setRoots(roots);
  assert.equal(container.querySelectorAll('.tree-row').length, 2);
  container.querySelector('.twisty').click();
  assert.equal(container.querySelectorAll('.tree-row').length, 1);
  container.querySelector('.twisty').click();
  assert.equal(container.querySelectorAll('.tree-row').length, 2);
  container.querySelector('.twisty').click();
  tree.setRoots(roots);
  assert.equal(container.querySelectorAll('.tree-row').length, 1);
  tree.destroy();
  const restored = make(); restored.setRoots(roots);
  assert.equal(container.querySelectorAll('.tree-row').length, 1);
  container.querySelector('.twisty').click();
  assert.equal(container.querySelectorAll('.tree-row').length, 2);
  restored.destroy();
});

test('declared sidebar resolves late registration and replacement on each call', async () => {
  let config;
  const ctx = load(['src/foundation/host-hooks.js', 'ui/content/panel-declared.js'], {
    AppUIApi: {requestResponse: async () => ({data: {apps: [{app_id: 'test/app', sidebars_shown: [
      {type: 'ai-sidebar', profile: 'test.profile', host_hooks: 'late'}]}]}})},
    AppUIChatPanel: {mountProfile: async (_host, _profile, opts) => {config = opts; return {};}}
  });
  const panel = ctx._AppUIPanelDeclared.create({listSidebars: async () => [{type: 'ai-sidebar', needs_host: {context: 'optional', promptVars: 'optional'}}]});
  await panel.mountDeclaredSidebars({appId: 'test/app', defaultHost: new Element()});
  assert.equal(config.context('question'), '');
  ctx.AppUIHostHooks.register('late', {context: q => 'source ' + q, promptVars: () => ({source: 'fixture'})});
  assert.equal(config.context('DL share'), 'source DL share');
  assert.equal(config.promptVars().source, 'fixture');
  ctx.AppUIHostHooks.register('late', {context: () => 'replaced'});
  assert.equal(config.context(), 'replaced');
});

test('large line traces select scattergl and multi-y axes preserve labels and normalization', () => {
  const ctx = load(['ui/components/chart.js']);
  const x = new Array(50001).fill(0), y = new Array(50001).fill(2);
  const result = ctx.AppUIChart.build({layer: [
    {mark: 'line', seriesLabel: 'DL', encoding: {x: {field: 'x'}, y: {field: 'y'}}},
    {mark: 'line', seriesLabel: 'UL', yaxis: 'y2', encoding: {x: {field: 'x'}, y: {field: 'y'}}}
  ]}, {x, y}, '#333');
  assert.equal(result.traces[0].type, 'scattergl');
  assert.equal(result.traces[1].yaxis, 'y2');
  assert.equal(result.traces[1].name, 'UL');
  assert.equal(result.layout.yaxis2.overlaying, 'y');
  const norm = ctx.AppUIChart.build({mark: 'line', normalize: true, encoding: {x: {field: 'x'}, y: {field: 'y'}}}, {x: [1, 2], y: [-2, 4]}, '#333');
  assert.equal(norm.traces[0].y[0], -.5);
  assert.equal(norm.traces[0].y[1], 1);
});

test('worker parses compact replies, transfers buffers and preserves null time values', async () => {
  const bytes = Buffer.alloc(16); bytes.writeDoubleLE(1767682134000, 0);
  let posted;
  const ctx = load(['ui/components/chart.js'], {Buffer, ArrayBuffer, Float64Array, Uint8Array, DataView, atob,
    importScripts() {}, fetch: async () => ({json: async () => ({columns: {t: {dtype: 'f64le', length: 2, data: bytes.toString('base64'), nulls: Buffer.from([2]).toString('base64')}}})}),
    postMessage: (msg, transfers) => {posted = {msg, transfers};}});
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../ui/components/chart-worker.js'), 'utf8'), ctx);
  await ctx.onmessage({data: {id: 1, kind: 'request', url: '/fixture', args: {}}});
  const values = posted.msg.value.columns.t;
  assert.equal(values[0], 1767682134000);
  assert.ok(Number.isNaN(values[1]));
  assert.equal(posted.transfers.length, 1);
  const plot = ctx.AppUIChart.build({mark: 'line', encoding: {x: {field: 't', type: 'temporal'}, y: {field: 'y'}}}, {t: values, y: [1, 2]}, '#333');
  assert.equal(plot.traces[0].x[0], '2026-01-06 06:48:54.000');
  assert.equal(plot.traces[0].x[1], null);
});
