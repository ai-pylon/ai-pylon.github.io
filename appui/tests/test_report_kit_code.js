// AppUIReportKit.codeExcerpt - the pure line picker behind the report `code` view (r.draw.code / data-view="code").
//   node --test framework/appui/tests/test_report_kit_code.js
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.window = global.window || {};
// eslint-disable-next-line no-eval
eval(fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'report-kit.js'), 'utf8'));
const K = window.AppUIReportKit;

const SRC = [
  '#include "x.h"',
  'void mapStrictPriorityValue(moval::NameValueSet& t,',
  '                            const std::string& n) {',
  '  switch (input) {',
  '    case 1:',
  '      mapped = 46;',
  '      break;',
  '  }',
  '}',
  'void other() {}',
].join('\r\n') + '\r\n';

test('from: the block it opens, to the closing brace at its indentation', () => {
  const e = K.codeExcerpt(SRC, {from: 'void mapStrictPriorityValue', highlight: ['mapped = 46']});
  assert.deepStrictEqual([e.start, e.end, e.total], [2, 9, 10]);
  assert.deepStrictEqual(e.lines.filter(l => l.hl).map(l => l.n), [6]);
});

test('from + to + context', () => {
  const e = K.codeExcerpt(SRC, {from: 'case 1', to: 'break', context: 1});
  assert.deepStrictEqual([e.start, e.end], [4, 8]);
});

test('explicit lines and a numeric highlight', () => {
  const e = K.codeExcerpt(SRC, {lines: [10, 10], highlight: [10]});
  assert.deepStrictEqual([e.start, e.end, e.lines[0].hl], [10, 10, true]);
});

test('no match -> no lines (the view then shows an error card)', () => {
  const e = K.codeExcerpt(SRC, {from: 'nope'});
  assert.deepStrictEqual([e.start, e.lines.length], [0, 0]);
});

test('max caps the excerpt', () => {
  const e = K.codeExcerpt(SRC, {from: '#include', max: 3});
  assert.deepStrictEqual([e.start, e.end], [1, 3]);
});

test('a RANGED read (offset): the file keeps its own line numbers', () => {
  // the text is lines 101..104 of the file (file/vfs.read line_from=101)
  const part = ['a();', 'b();', 'mapped = 46;', 'c();'].join('\n');
  const e = K.codeExcerpt(part, {offset: 100, fileTotal: 900, highlight: [103]});
  assert.deepStrictEqual([e.start, e.end, e.total], [101, 104, 900]);
  assert.deepStrictEqual(e.lines.filter(l => l.hl).map(l => l.text), ['mapped = 46;']);
  const f = K.codeExcerpt(part, {offset: 100, from: 'mapped', to: 'c\\(', highlight: ['mapped']});
  assert.deepStrictEqual([f.start, f.end], [103, 104]);
  const g = K.codeExcerpt(part, {offset: 100, lines: [102, 103]});
  assert.deepStrictEqual(g.lines.map(l => l.n), [102, 103]);
});
