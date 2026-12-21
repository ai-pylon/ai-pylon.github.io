/* node --test appui/tests/test_markdown_xss.js - APPFORGE_MULTIUSER #22: a stored-XSS payload in a chat message (model
 * or tool output, a shared conversation) renders inert, with marked loaded and with the regex fallback. */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(withMarked) {
  const sandbox = {console, setTimeout, clearTimeout}; sandbox.window = sandbox; sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  if (withMarked) vm.runInContext(fs.readFileSync(path.join(__dirname, '../../dependencies/marked/marked.min.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/runtime/markdown.js'), 'utf8'), ctx);
  return ctx.window._AppUICoreMarkdown;
}
const PAYLOADS = [
  '<img src=x onerror="alert(1)">',
  '<script>alert(1)</script>',
  '[click](javascript:alert(1))',
  '<svg onload=alert(1)>',
  '<iframe src="https://evil.example"></iframe>',
  '![x](javascript:alert(1))',
];
for (const withMarked of [true, false]) {
  test('chat markdown is inert ' + (withMarked ? '(marked)' : '(fallback)'), () => {
    const md = load(withMarked);
    const render = md.renderMarkdown || md.render;
    assert.equal(typeof render, 'function');
    for (const p of PAYLOADS) {
      const html = render('hello ' + p);
      assert.ok(!/<(script|iframe|svg)\b/i.test(html), p + ' -> ' + html);
      assert.ok(!/<img[^>]+onerror/i.test(html), p + ' -> ' + html);
      assert.ok(!/(href|src)\s*=\s*["']?\s*javascript:/i.test(html), p + ' -> ' + html);
    }
  });
}
