SDE._parseFrontmatter = function(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const yaml = m[1];
  const result = Object.create(null);
  // Top-level keys
  yaml.split('\n').forEach(line => {
    const kv = line.match(/^(\w[\w_]*):\s*(.*)$/);
    if (kv && kv[1] !== 'properties') result[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
  });
  // Nested properties
  const propMatch = yaml.match(/properties:\s*\n((?:\s+\w+:.*\n?)*)/);
  if (propMatch) {
    result._props = Object.create(null);
    propMatch[1].split('\n').forEach(line => {
      const kv = line.match(/^\s+(\w+):\s*(.*)$/);
      if (kv) result._props[kv[1]] = kv[2].trim();
    });
  }
  return result;
};

SDE._updateFm = function(input) {
  if (!SDE._cm) return;
  const key = input.dataset.fm;
  const value = input.value;
  let text = SDE._cm.getValue();
  const pattern = new RegExp('^' + key + ':.*$', 'm');
  if (!value) {
    text = text.replace(new RegExp('^' + key + ':.*\\n?', 'm'), '');
  } else if (pattern.test(text)) {
    text = text.replace(pattern, `${key}: ${value}`);
  } else {
    // Insert before closing ---
    text = text.replace(/\n---/, `\n${key}: ${value}\n---`);
  }
  SDE._cm.setValue(text);
  SDE.STATE.dirty = true;
  SDE._schedulePreview();
};

SDE._updateProp = function(input) {
  if (!SDE._cm) return;
  const key = input.dataset.prop;
  const value = input.value;
  let text = SDE._cm.getValue();
  const propPattern = new RegExp('^(\\s+)' + key + ':.*$', 'm');
  if (propPattern.test(text)) {
    text = text.replace(propPattern, `$1${key}: ${value}`);
  } else {
    // Add under properties:
    text = text.replace(/(properties:\s*\n)/, `$1  ${key}: ${value}\n`);
  }
  SDE._cm.setValue(text);
  SDE.STATE.dirty = true;
  SDE._schedulePreview();
};

SDE._esc = value => AppUI.utils.text.esc(value ?? '');
