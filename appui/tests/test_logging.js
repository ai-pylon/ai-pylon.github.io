const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'foundation', 'logging.js'), 'utf8');
function run(messages) {
  const posts = [], handlers = {};
  const window = {addEventListener: (n, f) => { handlers[n] = f; }};
  window.window = window;
  vm.runInNewContext(src, {window, location: {pathname: '/apps/x/y'}, Date, Object, Promise, String, Map, JSON,
    fetch: (u, o) => { posts.push(JSON.parse(o.body)); return Promise.resolve({ok: true}); }});
  messages.forEach(m => handlers.error({message: m, lineno: 1}));
  return posts.map(p => p.message);
}
test('window error bridge skips the benign ResizeObserver loop warning only', () => {
  assert.deepStrictEqual(run([
    'ResizeObserver loop completed with undelivered notifications.', 'ResizeObserver loop limit exceeded',
    'Uncaught TypeError: x']), ['Uncaught TypeError: x']);
});
