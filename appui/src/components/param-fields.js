/** AppUIParamFields - compact inputs for a thing's declared PARAMETERS (a chart's, a report's, ...).
 *
 * A parameter is {name, title?, type: 'choice'|'number', values?, default?, unit?, min?, max?, description?, required?}.
 * `choice` -> a <select> (values; default preselected), `number` -> an <input type=number> (min/max, step any, unit label,
 * empty = "not given"). Values are persisted per `storageKey` in localStorage; `onChange(values)` is debounced and gets only
 * the NON-EMPTY values {name: string}, ready to merge into a request.
 *
 * Usage:
 *   const f = AppUIParamFields.create({container, params: spec.parameters, storageKey: 'charts.params:PM2008/x',
 *                                       onChange: values => rerender(values)});
 *   f.getValues(); f.setValues({scs: '30'}); f.setNote('SCS 30 kHz detected'); f.destroy();
 *   AppUIParamFields.stored('charts.params:PM2008/x')   // the persisted values without building the inputs
 */
window.AppUIParamFields = (function () {
  'use strict';
  function stored(key) {
    if (!key) return {};
    try {
      const v = JSON.parse(localStorage.getItem(key) || '{}');
      const out = {};
      if (v && typeof v === 'object') Object.keys(v).forEach(k => { if (v[k] !== '' && v[k] != null) out[k] = String(v[k]); });
      return out;
    } catch (e) { return {}; }
  }
  function create(opts) {
    opts = opts || {};
    const params = (opts.params || []).filter(p => p && p.name && (p.type === 'choice' || p.type === 'number'));
    const box = document.createElement('div');
    box.className = 'appui-param-fields';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', opts.label || 'Parameters');
    box.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;font-size:11px';
    const controls = {};
    const saved = stored(opts.storageKey);
    let timer = 0;
    const noteEl = document.createElement('span');
    noteEl.className = 'appui-param-note';
    noteEl.setAttribute('role', 'status');
    noteEl.style.cssText = 'flex:1 1 200px;min-width:0;opacity:.85';

    function read() {
      const out = {};
      params.forEach(p => { const v = controls[p.name].value.trim(); if (v !== '') out[p.name] = v; });
      return out;
    }
    function persist() {
      if (!opts.storageKey) return;
      try {
        const v = read();
        // a choice at its default is not a user decision: keep the store lean
        params.forEach(p => { if (p.type === 'choice' && p.default != null && v[p.name] === String(p.default)) delete v[p.name]; });
        if (Object.keys(v).length) localStorage.setItem(opts.storageKey, JSON.stringify(v)); else localStorage.removeItem(opts.storageKey);
      } catch (e) { /* storage is optional */ }
    }
    function changed() {
      persist();
      clearTimeout(timer);
      timer = setTimeout(() => { if (opts.onChange) opts.onChange(read()); }, opts.debounceMs == null ? 400 : opts.debounceMs);
    }
    function paint(p, value) {
      const c = controls[p.name];
      if (value != null && value !== '') c.value = String(value);
      else c.value = p.type === 'choice' && p.default != null ? String(p.default) : '';
    }

    params.forEach(p => {
      const label = document.createElement('label');
      label.style.cssText = 'display:inline-flex;gap:4px;align-items:center;white-space:nowrap';
      const text = document.createElement('span');
      text.textContent = p.title || p.name;
      label.appendChild(text);
      let input;
      if (p.type === 'choice') {
        input = document.createElement('select');
        (p.values || []).forEach(v => {
          const o = document.createElement('option'); o.value = String(v); o.textContent = String(v); input.appendChild(o);
        });
      } else {
        input = document.createElement('input');
        input.type = 'number'; input.step = 'any'; input.style.width = '72px';
        if (p.min != null) input.min = String(p.min);
        if (p.max != null) input.max = String(p.max);
        input.placeholder = p.required ? 'required' : '';
      }
      input.setAttribute('data-param', p.name);
      input.setAttribute('aria-label', (p.title || p.name) + (p.unit ? ' (' + p.unit + ')' : ''));
      if (p.description) input.title = p.description;
      input.addEventListener('change', changed);
      input.addEventListener('input', changed);
      controls[p.name] = input;
      paint(p, saved[p.name]);
      label.appendChild(input);
      if (p.unit) {
        const u = document.createElement('span'); u.textContent = p.unit; u.style.opacity = '.7'; label.appendChild(u);
      }
      box.appendChild(label);
    });
    box.appendChild(noteEl);
    if (opts.container) opts.container.appendChild(box);
    return {
      element: box,
      params,
      getValues: read,
      setValues(v) { v = v || {}; params.forEach(p => paint(p, v[p.name])); persist(); },
      setNote(t) { noteEl.textContent = t || ''; noteEl.title = t || ''; },
      destroy() { clearTimeout(timer); box.remove(); }
    };
  }
  return {create, stored};
})();
