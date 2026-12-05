const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(storage) {
  const store = Object.assign({}, storage);
  const win = {};
  const ctx = {window: win, navigator: {languages: ['ko-KR', 'en']}, localStorage: {
    getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }}};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'foundation', 'i18n.js'), 'utf8') + '\nthis.AppUII18n = AppUII18n;', ctx);
  return {I: ctx.AppUII18n, store};
}
const messages = {en: {a: 'Hello {name}', only_en: 'EN only'}, ko: {a: '안녕 {name}'}};

test('detects the browser language, falls back to en and then to the key', () => {
  const {I} = load();
  const i18n = I.create({messages});
  assert.strictEqual(i18n.locale(), 'ko');
  assert.strictEqual(i18n.t('a', {name: 'Kim'}), '안녕 Kim');
  assert.strictEqual(i18n.t('only_en'), 'EN only');
  assert.strictEqual(i18n.t('missing'), 'missing');
  assert.strictEqual(i18n.t('a'), '안녕 {name}');
});

test('the choice is remembered and listeners hear it', () => {
  const {I, store} = load({loc: 'en'});
  const i18n = I.create({messages, storageKey: 'loc'});
  assert.strictEqual(i18n.locale(), 'en');
  const seen = [];
  const off = i18n.onChange(l => seen.push(l));
  assert.strictEqual(i18n.setLocale('ko'), true);
  assert.strictEqual(i18n.setLocale('xx'), false);
  off(); i18n.setLocale('en');
  assert.deepStrictEqual(seen, ['ko']);
  assert.strictEqual(store.loc, 'en');
});
