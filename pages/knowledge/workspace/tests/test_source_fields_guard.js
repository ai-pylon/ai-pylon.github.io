// Add-source dialog: renderFields() must not throw "Cannot set properties of null (setting 'innerHTML')" when the dialog
// body has no #src-fields container (dialog closed / replaced while a late change event fires; log fingerprint fae8c695892c).
//
//   node pages/knowledge/workspace/tests/test_source_fields_guard.js
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const text = fs.readFileSync(path.join(__dirname, '..', 'src', '53_source_fields.js'), 'utf8');
const factory = new Function(text + '\n;return _createSourceFields;')();
const kinds = [{ v: 'http', label: 'HTTP', originLabel: 'URL', desc: 'd' }];
const body = { querySelector: (sel) => (sel === '#src-kind' ? { value: 'http' } : null) };
const deps = { body, fieldsEl: null, SOURCE_KINDS: kinds, connected: false, _credAlwaysConfirm: () => false,
  state: {}, opts: {}, presetOrigin: '', esc: (s) => String(s), jget: () => Promise.resolve({}), status: () => {} };
const f = factory(deps);
assert.doesNotThrow(() => f.renderFields(), 'renderFields must tolerate a missing #src-fields');

// with the container present it still renders the fields
const el = { innerHTML: '', querySelector: () => null };
const f2 = factory(Object.assign({}, deps, { fieldsEl: el }));
f2.renderFields();
assert.ok(/src-origin/.test(el.innerHTML), 'fields rendered into the container');
console.log('ok test_source_fields_guard');
