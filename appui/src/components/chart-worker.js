/* AppUIChart worker: fetch/parse large replies and build traces away from the UI. */
'use strict';
self.window = self;
importScripts('chart.js');

function decode(reply) {
  if (!reply || typeof reply !== 'object') return reply;
  if (reply.results) Object.values(reply.results).forEach(decode);
  for (const [name, col] of Object.entries(reply.columns || {})) {
    if (!col || col.dtype !== 'f64le') continue;
    const raw = atob(col.data), buf = new ArrayBuffer(raw.length), bytes = new Uint8Array(buf);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const view = new DataView(buf), values = new Float64Array(col.length), mask = col.nulls ? atob(col.nulls) : '';
    for (let i = 0; i < values.length; i++) values[i] = mask && (mask.charCodeAt(i >> 3) & (1 << (i % 8))) ? NaN : view.getFloat64(i * 8, true);
    reply.columns[name] = values;
  }
  return reply;
}

self.onmessage = async function ({data: msg}) {
  try {
    let value;
    if (msg.kind === 'request') {
      const response = await fetch(msg.url, {method: 'POST', headers: {'Content-Type': 'application/json'},
        credentials: 'same-origin', body: JSON.stringify(msg.args || {})});
      value = decode(await response.json());
    } else value = AppUIChart.build(msg.chart, msg.columns, msg.ink);
    const buffers = new Set();
    function collect(v) {
      if (!v || typeof v !== 'object') return;
      if (ArrayBuffer.isView(v)) buffers.add(v.buffer);
      else if (Array.isArray(v)) { for (const item of v) if (item && typeof item === 'object') collect(item); }
      else Object.values(v).forEach(collect);
    }
    collect(value);
    self.postMessage({id: msg.id, value}, Array.from(buffers));
  } catch (e) { self.postMessage({id: msg.id, error: String(e.message || e)}); }
};
