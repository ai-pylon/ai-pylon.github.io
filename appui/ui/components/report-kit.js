/* AppUIReportKit - the runtime of an HTML report (<name>.report.htm; format: framework/report/HTML_REPORT.md).
 *
 * A report is a page that calls app TOOLS (read-only ops over HTTP) and draws the replies with AppUI. The kit gives such a page:
 *   const r = AppUIReportKit.init({title, root, sources?, spec?, base?, readonly?, theme?});
 *   await r.tool("<app>.<op>", args)                POST /v1/apps/<app>/<op>; ONLY read_only + http ops (checked against the host's
 *                                                       analytics/report.tools list, cached); a confirm op THROWS before any request.
 *                                                       Every call is recorded (tool, args, ms, bytes, rows, error) for coverage / snapshots.
 *   r.block("C4", {title, kind}, async (el, tool, blk) => {...})   a custom block; one failing block never stops the others
 *   r.chart("C3", spec) r.table("T2", rows, opts) r.metric("M1", {value, baseline, better, unit}) r.verdict("V1", {question, answer,
 *   confidence, evidence: [ids]}) r.note("N1", text) r.tree("X1", data) r.view("C5", "charts", reply)   blocks drawn from data
 *   r.draw.code(el, {text, path, href, from|lines, to?, highlight?})   a line-numbered SOURCE EXCERPT as evidence (code / document text read by a
 *   tool, e.g. file/vfs.read of vfs://app://repos/<repo>/<sha>/<file>); declarative: data-view="code" data-opts='{"from": "...", "highlight": [...]}'
 *   r.draw.chart(el, spec) ... the same drawing into any element (inside a custom block)
 * DECLARATIVE blocks need no JS:   <section data-id="C2" data-tool="<app id>.render" data-args='{...}' data-view="charts"></section>
 *   (also data-select="rows", data-opts='{...}', data-title, data-kind); the kit runs every [data-tool] element that no r.block claimed.
 * Every block is <section data-id data-kind data-title> with an id badge, a "live" fetch time, a refresh button and an error card on failure.
 * Page: dark / light theme, a TOC of the ids, deep links (#C3), ?readonly=1, r.status() / r.snapshot() / r.focus(id) / r.refresh(id).
 * ReportViews (register / ensure) is the registry of NAMED views apps declare (report_views, e.g. data_ledger's).
 */
const AppUIReportKit = (function () {
  'use strict';

  const CSS = [
    '.rk-root{font-family:var(--font-family,system-ui,sans-serif);color:var(--text-primary,#1a1a1a);background:var(--bg-primary,#fff);font-size:14px;line-height:1.5;padding:12px 18px;box-sizing:border-box;min-height:100vh}',
    '.rk-root *{box-sizing:border-box}.rk-root a{color:var(--accent,#4a56e2)}',
    '.rk-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:8px}.rk-head h1{font-size:22px;margin:0;flex:1 1 300px}',
    '.rk-meta{font-size:12px;color:var(--text-muted,#888)}',
    '.rk-timings{font-size:12px;color:var(--text-muted,#888);margin:2px 0 6px}.rk-timings summary{cursor:pointer}.rk-timings-list{margin:4px 0 0 18px;padding:0}',
    '.rk-btn{border:1px solid var(--border,#ddd);background:var(--bg-elevated,#fff);color:inherit;border-radius:6px;padding:3px 10px;font-size:12px;cursor:pointer}.rk-btn:hover{background:var(--bg-hover,#eee)}',
    '.rk-pill{font-size:11px;border-radius:9px;padding:0 8px;border:1px solid var(--border,#ddd);color:var(--text-muted,#888)}',
    '.rk-wrap{display:grid;grid-template-columns:230px minmax(0,1fr);gap:18px;align-items:start}',
    '.rk-wrap.rk-notoc{grid-template-columns:minmax(0,1fr)}.rk-wrap.rk-notoc>.rk-toc{display:none}',
    '@media(max-width:900px){.rk-wrap{grid-template-columns:1fr}.rk-toc{position:static!important;max-height:none!important}}',
    '.rk-toc{position:sticky;top:8px;max-height:calc(100vh - 24px);overflow:auto;font-size:12px;border-right:1px solid var(--border-light,#eee);padding-right:8px}',
    '.rk-toc a{display:flex;gap:6px;align-items:baseline;color:inherit;text-decoration:none;padding:2px 4px;border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.rk-toc a:hover{background:var(--bg-hover,#eee)}.rk-toc a.rk-bad{color:var(--color-error,#c62828)}.rk-toc a.rk-sec{font-weight:600;margin-top:4px}',
    '.rk-toc a.rk-l2{padding-left:12px}.rk-toc a.rk-l3{padding-left:20px}.rk-toc a i{font:600 10px var(--font-mono,monospace);color:var(--text-muted,#888);font-style:normal}',
    '.rk-badge{display:inline-block;font:600 10px/1.6 var(--font-mono,monospace);padding:0 6px;border-radius:9px;background:var(--accent-muted,rgba(74,86,226,.1));color:var(--accent,#4a56e2);border:1px solid transparent;cursor:pointer;vertical-align:middle;user-select:none;margin-left:6px}',
    '.rk-badge:hover{border-color:var(--accent,#4a56e2)}',
    '.rk-block{border:1px solid var(--border,#ddd);border-radius:8px;background:var(--bg-elevated,#fff);margin:12px 0;overflow:hidden}',
    '.rk-metric-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;margin:12px 0;align-items:stretch}',
    '.rk-metric-grid>.rk-block,.rk-metric-grid>[data-id]{margin:0;min-width:0}',
    // a small card keeps a compact header: the id badge + a round refresh (the fetch time is its tooltip); an error stays visible
    '.rk-metric-grid .rk-bh,.rk-metric-grid>.rk-block>.rk-bh{padding:3px 6px}',
    '.rk-metric-grid [data-id]:not([data-status=error])>.rk-bh .rk-live{display:none}',
    '.rk-metric-grid .rk-bh [data-refresh]{font-size:0;padding:2px 7px;line-height:1}',
    '.rk-metric-grid .rk-bh [data-refresh]::before{content:"\\21BB";font-size:13px}',
    // the card's own label already names the metric: no second (cut-off) title in its header, no box inside the block's box
    '.rk-metric-grid .rk-bh .rk-bt{display:none}.rk-metric-grid .rk-bh [data-refresh]{margin-left:auto}',
    '.rk-metric-grid .rk-kpi{display:block;border:0;padding:2px 4px;min-width:0;background:transparent}',
    '.rk-block>.rk-bh{display:flex;align-items:center;gap:8px;padding:5px 10px;border-bottom:1px solid var(--border-light,#eee);background:var(--bg-secondary,#f5f5f5)}',
    '.rk-block>.rk-bh .rk-badge{margin:0}.rk-bt{font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.rk-live{font-size:11px;color:var(--text-muted,#888)}.rk-live b{font:600 10px var(--font-mono,monospace);color:var(--color-success,#2e7d32);border:1px solid currentColor;border-radius:9px;padding:0 6px;margin-right:4px}',
    '.rk-body{padding:8px 10px}.rk-plot{width:100%}.rk-tbl{overflow:auto;width:100%}.rk-cap{font-size:11px;color:var(--text-muted,#888);margin-top:4px}',
'.rk-tbl.rk-wrap-cells .appui-dt-row{min-width:0}.rk-tbl.rk-wrap-cells .appui-dt-cell{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;min-width:110px;flex:1 1 0}',
    '.rk-err{border-color:var(--color-error,#c62828)}.rk-err>.rk-bh{background:rgba(198,40,40,.12)}.rk-errmsg{color:var(--color-error,#c62828);font-weight:600;white-space:pre-wrap}',
    '.rk-empty{color:var(--text-muted,#888);font-style:italic;padding:6px}.rk-wait{color:var(--text-muted,#888);padding:6px}',
    '.rk-fetch{padding:8px 10px;border:1px dashed var(--border,#999);border-radius:6px;color:var(--text-muted,#666)}.rk-fetch-f{font-size:.85em;opacity:.8;margin-top:2px}.rk-fetch-p{width:100%;margin-top:6px}',
    '.rk-stale{display:flex;gap:10px;align-items:center;padding:8px 12px;margin:6px 0;border:1px solid #f9a825;background:rgba(249,168,37,.14);border-radius:6px}.rk-stale-t{flex:1}',
    '.rk-kpi{display:inline-block;border:1px solid var(--border,#ddd);border-radius:8px;background:var(--bg-elevated,#fff);padding:8px 14px;min-width:150px}',
    '.rk-kpi .rk-kv{font-size:26px;font-weight:650}.rk-kpi .rk-ku{font-size:13px;color:var(--text-muted,#888);margin-left:4px}.rk-kpi .rk-kl{font-size:12px;color:var(--text-secondary,#555)}',
    '.rk-kd{font-size:12px;font-weight:600}.rk-kd.good{color:var(--color-success,#2e7d32)}.rk-kd.bad{color:var(--color-error,#c62828)}.rk-kd.flat{color:var(--text-muted,#888)}.rk-kd small{font-weight:400;color:var(--text-muted,#888)}',
    '.rk-verdict{border-left:5px solid var(--accent,#4a56e2);padding:4px 10px}.rk-verdict.high{border-left-color:var(--color-success,#2e7d32)}.rk-verdict.medium{border-left-color:var(--color-warning,#e65100)}.rk-verdict.low{border-left-color:var(--color-error,#c62828)}',
    '.rk-q{font-size:12px;color:var(--text-secondary,#555)}.rk-a{font-size:17px;font-weight:650;margin:2px 0 4px}',
    '.rk-conf{display:inline-block;font-size:11px;font-weight:600;padding:0 8px;border-radius:9px;border:1px solid currentColor}.rk-conf.high{color:var(--color-success,#2e7d32)}.rk-conf.medium{color:var(--color-warning,#e65100)}.rk-conf.low{color:var(--color-error,#c62828)}',
    '.rk-ev{font-size:12px;margin-top:4px}.rk-ev a{margin-right:6px;text-decoration:none}.rk-ev a.rk-missing{color:var(--color-error,#c62828);text-decoration:line-through}',
    '.rk-note{border-left:4px solid var(--color-info,#1565c0);background:var(--bg-secondary,#f5f5f5);border-radius:4px;padding:6px 12px}.rk-note.warning{border-color:var(--color-warning,#e65100)}.rk-note.error{border-color:var(--color-error,#c62828)}',
    '.rk-sql{font:12px var(--font-mono,monospace);background:var(--bg-secondary,#f5f5f5);padding:6px;border-radius:4px;overflow:auto;white-space:pre-wrap}',
    '.rk-code{border:1px solid var(--border,#ddd);border-radius:6px;overflow:hidden;margin:4px 0 8px}.rk-code-h{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;font-size:12px;padding:3px 10px;background:var(--bg-secondary,#f5f5f5);border-bottom:1px solid var(--border,#ddd)}',
    '.rk-code-h .rk-code-p{font:600 12px var(--font-mono,monospace);word-break:break-all}.rk-code-h .rk-code-r{color:var(--text-muted,#888)}.rk-code-cap{font-size:12px;color:var(--text-secondary,#555);padding:3px 10px}',
    '.rk-code pre{margin:0;padding:4px 0;font:12px/1.45 var(--font-mono,monospace);overflow:auto;max-height:560px}.rk-code-l{display:flex;white-space:pre}.rk-code-n{flex:0 0 auto;min-width:4.2em;padding:0 10px 0 6px;text-align:right;color:var(--text-muted,#888);user-select:none;border-right:1px solid var(--border-light,#eee);margin-right:8px}',
    '.rk-code-l.hl{background:var(--accent-muted,rgba(74,86,226,.14))}.rk-code-l.hl .rk-code-n{color:var(--accent,#4a56e2);font-weight:650}.rk-code-gap{color:var(--text-muted,#888);padding:0 10px;font-style:italic}',
    '.rk-code.wrap .rk-code-l{white-space:pre-wrap;word-break:break-word}',
    '.rk-tree{margin-left:12px}.rk-tree>summary{cursor:pointer}.rk-tree-leaf{margin-left:24px;font:12px var(--font-mono,monospace)}',
    '.rk-flash{animation:rkflash 1.6s ease-out}@keyframes rkflash{0%{box-shadow:0 0 0 3px var(--accent,#4a56e2)}100%{box-shadow:0 0 0 0 transparent}}',
    '.rk-readonly [data-rk-edit]{display:none!important}',
    '.rk-facets{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:8px}',
    '.rk-legend{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;font-size:12px;margin:2px 0 6px}.rk-legend-t{color:var(--text-muted,#888)}',
    '.rk-legend-i{display:inline-flex;align-items:center;gap:5px}.rk-legend-sw{display:inline-block;width:12px;height:12px;border-radius:2px}',
    '.rk-bind-wait{color:var(--text-muted,#888)}.rk-bind-err{color:var(--color-error,#c62828);font-weight:600}',
    '.rk-tl{list-style:none;margin:0;padding:0}.rk-tl li{display:flex;gap:10px;align-items:baseline;padding:2px 0;border-bottom:1px solid var(--border-light,#eee)}',
    '.rk-tt{font:12px var(--font-mono,monospace);color:var(--text-muted,#888)}.rk-tk{font:600 10px var(--font-mono,monospace);border:1px solid currentColor;border-radius:9px;padding:0 6px}',
    '.rk-tk.window{color:var(--color-success,#2e7d32)}.rk-tk.change{color:var(--color-warning,#e65100)}.rk-tk.alarm{color:var(--color-error,#c62828)}.rk-tk.info{color:var(--color-info,#1565c0)}',
    'cite.rk-cite{font-style:normal;font-size:.72em;vertical-align:super;line-height:0;white-space:nowrap}',
    '.rk-cite-a{text-decoration:none;font-weight:650;border-radius:4px;padding:0 1px}.rk-cite-a:hover,.rk-cite-a:focus{background:var(--accent-muted,rgba(74,86,226,.14))}',
    '.rk-cites{display:inline-flex;gap:3px;margin-left:6px;font-size:11px;align-items:baseline;vertical-align:middle}.rk-cites:before{content:"cites";color:var(--text-muted,#888);margin-right:2px}',
    '.rk-cite-miss{color:var(--color-error,#c62828)!important}',
    '.rk-cite-hl{animation:rkflash 2.2s ease-out;background:var(--accent-muted,rgba(74,86,226,.2));border-radius:4px}',
    '.rk-cite-card{position:fixed;z-index:10000;max-width:380px;min-width:220px;background:var(--bg-elevated,#fff);color:var(--text-primary,#1a1a1a);border:1px solid var(--border,#ddd);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.22);padding:8px 12px;font-size:12px;line-height:1.45}',
    '.rk-cite-card .cc-status{font-size:11px;margin-top:2px;color:var(--text-muted,#888)}.rk-cite-card .cc-ok{color:var(--color-success,#2e7d32)}.rk-cite-card .cc-not_found,.rk-cite-card .cc-error{color:var(--color-error,#c62828)}.rk-cite-card .cc-unavailable{color:var(--color-warning,#e65100)}',
    '.rk-cite-card .cc-doc{font-weight:650;font-size:13px}.rk-cite-card .cc-loc{color:var(--text-secondary,#555);margin-top:2px}.rk-cite-card .cc-id{font:600 10px var(--font-mono,monospace);color:var(--text-muted,#888)}',
    '.rk-cite-card blockquote{margin:6px 0 4px;padding:2px 8px;border-left:3px solid var(--accent,#4a56e2);color:var(--text-secondary,#555);font-style:italic}.rk-cite-card .cc-path{color:var(--text-muted,#888);word-break:break-all;font-size:11px}',
    '@media print{.rk-toc,.rk-btn{display:none}.rk-wrap{display:block}}'
  ].join('\n');

  const HEAD_RX = /^H([1-6])$/;
  const TOOL_RX = /^([a-z0-9_]+(?:\/[a-z0-9_]+)+)\.([A-Za-z_][\w\-.]*)$/;
  let last = null;                                          // the most recent kit (the ReportView.runLive shim calls through it)

  function el(tag, attrs, kids) {
    const e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(k => {
      const v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    [].concat(kids || []).forEach(c => { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  const when = t => new Date(t).toTimeString().slice(0, 8);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---- data shapes ---------------------------------------------------------------------------------------------------
  // a tool reply / data -> {cols: [name], rows: [{}]}: a list of objects, {columns, rows:[[..]]}, an object of equal-length arrays
  function toRows(d) {
    if (Array.isArray(d)) {
      if (d.length && d.every(x => x && typeof x === 'object' && !Array.isArray(x))) {
        const cols = [];
        d.slice(0, 200).forEach(r => Object.keys(r).forEach(k => { if (cols.indexOf(k) < 0) cols.push(k); }));
        return {cols, rows: d};
      }
      if (!d.length) return {cols: [], rows: []};
      return {cols: ['value'], rows: d.map(v => ({value: v}))};
    }
    if (d && typeof d === 'object') {
      if (Array.isArray(d.rows) && Array.isArray(d.columns)) {
        const names = d.columns.map(c => typeof c === 'string' ? c : (c.id || c.name || c.field));
        return {cols: names, rows: d.rows.map(r => { if (!Array.isArray(r)) return r; const o = {}; names.forEach((n, i) => { o[n] = r[i]; }); return o; })};
      }
      const ks = Object.keys(d), arrs = ks.filter(k => Array.isArray(d[k]));
      if (ks.length && arrs.length === ks.length && arrs.every(k => d[k].length === d[arrs[0]].length)) {
        return {cols: ks, rows: d[ks[0]].map((_v, i) => { const o = {}; ks.forEach(k => { o[k] = d[k][i]; }); return o; })};
      }
      for (const k of ks) { if (Array.isArray(d[k]) && d[k].length && typeof d[k][0] === 'object') return toRows(d[k]); }
    }
    return {cols: ['value'], rows: [{value: d}]};
  }
  function inferType(vals) {
    const v = vals.filter(x => x != null);
    if (!v.length) return 'nominal';
    if (v.every(x => typeof x === 'number')) return 'quantitative';
    if (v.every(x => typeof x === 'string' && /^\d{4}-\d\d-\d\d/.test(x))) return 'temporal';
    return 'nominal';
  }
  // the safe path syntax of live blocks: keys and [n] only ("rows", "result.tables[0].name")
  function selectPath(reply, path) {
    path = String(path || '').trim();
    if (!path) return reply;
    const m = /^([A-Za-z_]\w*)/.exec(path);
    if (!m) throw new Error('bad select path ' + path);
    const steps = [m[1]], rx = /^(?:\.([A-Za-z_]\w*)|\[(-?\d+)\]|\["([^"]+)"\]|\['([^']+)'\])/;
    let pos = m[0].length;
    while (pos < path.length) {
      const s = rx.exec(path.slice(pos));
      if (!s) throw new Error('bad select path at ' + path.slice(pos));
      steps.push(s[1] != null ? s[1] : s[2] != null ? parseInt(s[2], 10) : (s[3] || s[4]));
      pos += s[0].length;
    }
    let cur = reply;
    steps.forEach(k => {
      if (typeof k === 'number') {
        if (!Array.isArray(cur)) throw new Error('[' + k + '] needs a list');
        if (k >= cur.length || -k > cur.length) throw new Error('index ' + k + ' out of range');
        cur = cur[k < 0 ? cur.length + k : k];
      } else {
        if (cur == null || typeof cur !== 'object' || Array.isArray(cur) || !(k in cur)) throw new Error("the reply has no '" + k + "'");
        cur = cur[k];
      }
    });
    return cur;
  }
  function rowCount(v) {
    if (Array.isArray(v)) return v.length;
    if (v && typeof v === 'object' && Array.isArray(v.rows)) return v.rows.length;
    if (v && typeof v === 'object') {
      const n = Object.keys(v).filter(k => Array.isArray(v[k])).map(k => v[k].length);
      return n.length ? Math.max.apply(null, n) : null;
    }
    return null;
  }

  // ---- expressions: {{M1.value:.1f}} / data-bind="M1.rows[0].base" (a JS port of framework/report/expr.py, same grammar) -----------
  const EXPR = (function () {
    const FMT = /^(,)?(?:\.(\d+))?([fdegs%])?$/;
    const HEAD = /^([A-Za-z][A-Za-z0-9]*?\d+)/;
    const STEP = /^(?:\.([A-Za-z_]\w*)|\[(-?\d+)\]|\["([^"]+)"\]|\['([^']+)'\])/;
    const isNum = x => typeof x === 'number' && isFinite(x);
    const nums = xs => xs.filter(isNum);
    const need = (xs, n) => { const r = nums(xs); if (!r.length) throw new Error(n + ' of no numbers'); return r; };
    const AGG = {
      median: xs => { const r = need(xs, 'median').sort((a, b) => a - b), k = r.length >> 1; return r.length % 2 ? r[k] : (r[k - 1] + r[k]) / 2; },
      mean: xs => { const r = need(xs, 'mean'); return r.reduce((a, b) => a + b, 0) / r.length; },
      min: xs => Math.min.apply(null, need(xs, 'min')),
      max: xs => Math.max.apply(null, need(xs, 'max')),
      sum: xs => need(xs, 'sum').reduce((a, b) => a + b, 0),
      count: xs => xs.filter(x => x != null).length,
      first: xs => { if (!xs.length) throw new Error('first of an empty list'); return xs[0]; },
      last: xs => { if (!xs.length) throw new Error('last of an empty list'); return xs[xs.length - 1]; },
      length: xs => xs.length
    };
    const group = s => { const m = /^(-?)(\d+)(.*)$/.exec(s); return m ? m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + m[3] : s; };
    function fixed(v, prec) {                                              // python's format(v, '.Nf'): exact ties round to even
      let s = v.toFixed(prec);
      const sc = v * Math.pow(10, prec);
      if (prec <= 15 && Math.abs(sc) < 1e15 && Math.abs(sc - Math.trunc(sc)) === 0.5) {
        const lo = Math.floor(sc), ev = lo % 2 === 0 ? lo : lo + 1;
        s = (ev / Math.pow(10, prec)).toFixed(prec);
      }
      return s;
    }
    function roundEven(v) { const r = Math.round(v); return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; }
    function display(v) {
      if (v == null) return '-';
      if (typeof v === 'boolean') return v ? 'yes' : 'no';
      if (typeof v === 'number') {
        if (!isFinite(v)) return '-';
        if (Number.isInteger(v)) return Math.abs(v) >= 10000 ? group(String(v)) : String(v);
        const a = Math.abs(v);
        if (a >= 1000) return group(fixed(v, 0));
        if (a >= 1) return fixed(v, 2).replace(/0+$/, '').replace(/\.$/, '');
        return String(+v.toPrecision(3));
      }
      if (typeof v === 'object') throw new Error('the expression yields a ' + (Array.isArray(v) ? 'list' : 'dict') + ', not a value (add an aggregate or index)');
      return String(v);
    }
    function format(v, spec) {
      if (v == null) return '-';
      if (spec) {
        const m = FMT.exec(spec);
        if (!m) throw new Error('bad format ' + spec);
        const comma = !!m[1], prec = m[2], typ = m[3];
        if (typ === 's' || typeof v !== 'number') return String(v);
        let s;
        if (typ === '%') { s = fixed(v * 100, +(prec || 0)); return (comma ? group(s) : s) + '%'; }
        if (typ === 'd') { s = String(roundEven(v)); return comma ? group(s) : s; }
        if (typ === 'e') s = v.toExponential(prec != null ? +prec : 6).replace(/e([+-])(\d)$/, 'e$10$2');
        else if (typ === 'g') s = String(+v.toPrecision(prec != null ? Math.max(1, +prec) : 6));
        else s = prec != null ? fixed(v, +prec) : String(v);
        return comma ? group(s) : s;
      }
      return display(v);
    }
    function splitFormat(inner) {
      const k = inner.lastIndexOf(':');
      if (k > 0) { const f = inner.slice(k + 1).trim(); if (f && FMT.test(f) && f.indexOf(']') < 0) return [inner.slice(0, k).trim(), f]; }
      return [inner.trim(), ''];
    }
    function parse(ref) {
      const h = HEAD.exec(ref);
      if (!h) throw new Error('expression must start with a block id (e.g. M1): ' + ref);
      const steps = [];
      let rest = ref.slice(h[0].length);
      while (rest.length) {
        const s = STEP.exec(rest);
        if (!s) throw new Error('bad path at ' + rest);
        steps.push(s[1] != null ? ['key', s[1]] : s[2] != null ? ['idx', parseInt(s[2], 10)] : ['key', s[3] || s[4]]);
        rest = rest.slice(s[0].length);
      }
      return {id: h[1], steps};
    }
    function resolve(ref, results) {
      const p = parse(ref);
      if (!results || !(p.id in results) || results[p.id] == null) throw new Error('unknown block ' + p.id);
      let cur = results[p.id];
      p.steps.forEach(([kind, key]) => {
        if (kind === 'idx') {
          if (!Array.isArray(cur)) throw new Error('[' + key + '] needs a list');
          const i = key < 0 ? cur.length + key : key;
          if (i < 0 || i >= cur.length) throw new Error('index ' + key + ' out of range (' + cur.length + ' items)');
          cur = cur[i];
        } else if (Array.isArray(cur)) {
          if (!AGG[key]) throw new Error("'" + key + "' is not an aggregate (" + Object.keys(AGG).sort().join(', ') + ')');
          cur = AGG[key](cur);
        } else if (cur && typeof cur === 'object') {
          if (key in cur) cur = cur[key];
          else if (cur.columns && typeof cur.columns === 'object' && key in cur.columns) cur = cur.columns[key];
          else throw new Error(p.id + " has no '" + key + "'");
        } else throw new Error('cannot read .' + key + ' of a value');
      });
      return cur;
    }
    function evaluate(inner, results) { const sp = splitFormat(inner); return format(resolve(sp[0], results), sp[1]); }
    const RX = /\{\{\s*([\s\S]+?)\s*\}\}/g;
    function substitute(text, results, errors) {
      if (typeof text !== 'string' || text.indexOf('{{') < 0) return text;
      return text.replace(RX, (_m, inner) => {
        try { return evaluate(inner, results); } catch (e) { if (errors) errors.push([inner, e.message]); return '\u27E6?' + inner + '\u27E7'; }
      });
    }
    function refsIn(text) {
      const out = [];
      String(text || '').replace(RX, (_m, inner) => { const h = HEAD.exec(splitFormat(inner)[0]); if (h && out.indexOf(h[1]) < 0) out.push(h[1]); return ''; });
      return out;
    }
    return {format, display, resolve, evaluate, substitute, refsIn, splitFormat, aggregates: Object.keys(AGG)};
  })();

  // ---- chart planning: the md report's chart model in the browser (encoding, facet, delta, box / ecdf summary SQL, ranges) ------
  const MARKS = ['line', 'point', 'bar', 'area', 'arc', 'rect', 'heatmap', 'delta', 'box', 'ecdf'];
  const ISO = /^\d{4}-\d\d-\d\d([ T]\d\d:\d\d)?/;
  const qid = n => '"' + String(n).replace(/"/g, '""') + '"';
  const wrapSql = sql => '(\n' + String(sql).trim().replace(/;+\s*$/, '').trim() + '\n) _q';
  const isN = v => typeof v === 'number' && isFinite(v);
  function fieldOf(e) { if (Array.isArray(e)) e = e[0]; if (e && typeof e === 'object') return e.field; return typeof e === 'string' ? e : null; }
  function titleOf(e, d) { if (Array.isArray(e)) e = e[0]; return (e && typeof e === 'object' && e.title) || d; }
  function rawEncoding(o) {
    const raw = o.encoding && typeof o.encoding === 'object' ? Object.assign({}, o.encoding) : {x: o.x, y: o.y, color: o.color};
    if (o.facet && !raw.facet) raw.facet = o.facet;
    Object.keys(raw).forEach(k => { if (!raw[k]) delete raw[k]; });
    return raw;
  }
  // which summary a chart needs (the browser only draws summary rows): 'box' | 'ecdf' | null  (same rule as the md engine)
  function aggPlan(o) {
    const mark = String(o.mark || (o.options || {}).mark || 'line').toLowerCase(), opts = o.options || {}, raw = rawEncoding(o);
    if (mark === 'box') return opts.stats ? null : 'box';
    if (mark === 'ecdf') return raw.y ? null : 'ecdf';
    return null;
  }
  // ---- source excerpts (the `code` view) -------------------------------------------------------------------------------
  // codeExcerpt(text, {lines: [a, b] | from: 'regex', to: 'regex', context: n, highlight: ['regex' | line n], max: n})
  //   -> {start, end, total, lines: [{n, text, hl}]}. `from` = the first matching line; `to` = the first match AFTER it (default: the line
  //   that closes the block `from` opened - the first line whose indentation is back at or below `from`'s and starts with } ) ] or end);
  //   `context` adds lines around; `max` caps the excerpt (default 400 lines). `offset` = the text is a RANGED read starting at
  //   line offset+1 (file/vfs.read line_from): every line number (lines, highlight, the result) stays the file's own; `fileTotal` its
  //   line count when known. Pure - no DOM.
  function codeExcerpt(text, o) {
    o = o || {};
    const off = Math.max(0, +o.offset || 0);
    const all = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    if (all.length && all[all.length - 1] === '') all.pop();
    const total = all.length, max = Math.max(1, +o.max || 400), ctx = Math.max(0, +o.context || 0);
    const rx = s => new RegExp(s);
    let a = 1, b = total;
    if (Array.isArray(o.lines) && o.lines.length) { a = (+o.lines[0] || 1) - off; b = (+(o.lines[1] != null ? o.lines[1] : o.lines[0]) || a + off) - off; }
    else if (o.from) {
      const f = rx(o.from), i = all.findIndex(l => f.test(l));
      if (i < 0) return {start: 0, end: 0, total, lines: []};
      a = i + 1;
      let j = -1;
      if (o.to) { const t = rx(o.to); j = all.findIndex((l, k) => k > i && t.test(l)); }
      else {
        const ind = (all[i].match(/^\s*/) || [''])[0].length;
        j = all.findIndex((l, k) => k > i && l.trim() && (l.match(/^\s*/) || [''])[0].length <= ind && /^[\s]*[}\])]/.test(l));
      }
      b = j < 0 ? Math.min(total, a + max - 1) : j + 1;
    }
    a = Math.max(1, a - ctx); b = Math.min(total, b + ctx, a + max - 1);
    a = Math.max(1, a);
    const hls = (o.highlight || []).map(h => typeof h === 'number' ? h : rx(String(h)));
    const lines = [];
    for (let n = a; n <= b; n++) {
      const t = all[n - 1];
      lines.push({n: n + off, text: t, hl: hls.some(h => typeof h === 'number' ? h === n + off : h.test(t))});
    }
    return {start: lines.length ? a + off : 0, end: lines.length ? b + off : 0, total: +o.fileTotal || total + off, lines};
  }

  // wrap a block's SQL into the summary query of a box / ecdf chart -> {sql, xname}
  function aggSql(plan, sql, o) {
    const opts = o.options || {}, raw = rawEncoding(o);
    const fx = fieldOf(raw.x), fy = fieldOf(raw.y), fg = fieldOf(raw.color), ff = fieldOf(raw.facet);
    if (!fx) throw new Error('a ' + plan + ' chart needs encoding.x');
    if (plan === 'box' && !fy) throw new Error('a box chart needs encoding.y (raw values)');
    const extra = [];
    if (fg) extra.push(['g_', fg]);
    if (ff) extra.push(['f_', ff]);
    const src = wrapSql(sql);
    if (plan === 'box') {
      const ks = ['x_'].concat(extra.map(e => e[0])), names = {x_: fx};
      extra.forEach(e => { names[e[0]] = e[1]; });
      const sel = [qid(fx) + ' AS x_'].concat(extra.map(e => qid(e[1]) + ' AS ' + e[0])).concat(['CAST(' + qid(fy) + ' AS DOUBLE) AS v_']).join(', ');
      const on = ks.map(k => 's.' + k + ' IS NOT DISTINCT FROM d.' + k).join(' AND ');
      const sk = ks.map(k => 's.' + k).join(', ');
      return {sql: 'WITH d AS (SELECT ' + sel + ' FROM ' + src + ' WHERE ' + qid(fy) + ' IS NOT NULL),\n' +
        's AS (SELECT ' + ks.join(', ') + ', count(*) AS n, quantile_cont(v_, 0.25) AS q1, quantile_cont(v_, 0.5) AS median, ' +
        'quantile_cont(v_, 0.75) AS q3, avg(v_) AS mean FROM d GROUP BY ' + ks.join(', ') + ')\n' +
        'SELECT ' + ks.map(k => 's.' + k + ' AS ' + qid(names[k])).join(', ') + ', s.n, s.q1, s.median, s.q3, s.mean,\n' +
        '  min(CASE WHEN d.v_ >= s.q1 - 1.5 * (s.q3 - s.q1) THEN d.v_ END) AS lo,\n' +
        '  max(CASE WHEN d.v_ <= s.q3 + 1.5 * (s.q3 - s.q1) THEN d.v_ END) AS hi\n' +
        'FROM s JOIN d ON (' + on + ') GROUP BY ' + sk + ', s.n, s.q1, s.median, s.q3, s.mean ORDER BY ' + sk, xname: fx};
    }
    const npts = Math.max(11, Math.min(1001, parseInt(opts.points || o.points || 201, 10) || 201));
    const lit = x => { const s = String(Math.round(x * 1e6) / 1e6); return /[.e]/.test(s) ? s : s + '.0'; };
    const ps = '[' + Array.from({length: npts}, (_v, i) => lit(i / (npts - 1))).join(', ') + ']';
    const ks = extra.map(e => e[0]);
    const xname = extra.some(e => e[1] === fx) ? fx + '_value' : fx;
    return {sql: 'WITH d AS (SELECT ' + ['CAST(' + qid(fx) + ' AS DOUBLE) AS v_'].concat(extra.map(e => qid(e[1]) + ' AS ' + e[0])).join(', ') + ' FROM ' + src + ' WHERE ' + qid(fx) + ' IS NOT NULL)\n' +
      'SELECT ' + extra.map(e => e[0] + ' AS ' + qid(e[1]) + ', ').join('') + 'unnest(quantile_cont(v_, ' + ps + ')) AS ' + qid(xname) + ', unnest(' + ps + ') AS cdf FROM d' +
      (ks.length ? ' GROUP BY ' + ks.join(', ') : '') + ' ORDER BY ' + ks.map(a => a + ', ').join('') + 'cdf', xname};
  }
  function sharedRange(colmap, enc, mark) {
    const out = {};
    function span(field, zero) {
      const vals = (colmap[field] || []).filter(v => v != null);
      if (!vals.length) return null;
      if (vals.every(isN)) { let lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals); if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } return [lo, hi]; }
      if (vals.slice(0, 200).every(v => typeof v === 'string' && ISO.test(v))) return [vals.reduce((a, b) => a < b ? a : b), vals.reduce((a, b) => a > b ? a : b)];
      return null;
    }
    const x = enc.x, ys = enc.y;
    if (x && !Array.isArray(x) && x.type !== 'nominal') { const r = span(x.field, false); if (r) out.x = r; }
    let lo = null, hi = null;
    (Array.isArray(ys) ? ys : ys ? [ys] : []).forEach(y => {
      const r = span(y.field, ['bar', 'area', 'delta'].indexOf(mark) >= 0);
      if (r) { lo = lo == null ? r[0] : Math.min(lo, r[0]); hi = hi == null ? r[1] : Math.max(hi, r[1]); }
    });
    if (lo != null && typeof lo !== 'string') { const d = (hi - lo) * 0.05; out.y = [lo - d, hi + d]; }
    return out;
  }
  // ON-vs-OFF: two series (a color field with two values, or y: [a, b]) -> one series of the difference per x
  function deltaOf(enc, colmap, facet, o) {
    const opts = o.options || {};
    const x = enc.x, y = enc.y, color = enc.color, fx = x.field, ff = facet ? facet.field : null, rel = !!(opts.relative || o.relative);
    const n = (colmap[fx] || []).length, rows = new Map(), order = [];
    let plus, minus;
    const slot = i => { const k = JSON.stringify([ff ? colmap[ff][i] : null, colmap[fx][i]]); if (!rows.has(k)) { rows.set(k, {}); order.push([k, ff ? colmap[ff][i] : null, colmap[fx][i]]); } return rows.get(k); };
    if (Array.isArray(y)) {
      if (y.length !== 2) throw new Error('a delta chart needs exactly two y fields (or a color field with two values)');
      plus = y[0].title || y[0].field; minus = y[1].title || y[1].field;
      for (let i = 0; i < n; i++) { const r = slot(i); r[plus] = colmap[y[0].field][i]; r[minus] = colmap[y[1].field][i]; }
    } else {
      if (!color || Array.isArray(color)) throw new Error('a delta chart needs encoding.color with two series (or y: [a, b])');
      const names = [];
      colmap[color.field].forEach(v => { if (names.indexOf(String(v)) < 0) names.push(String(v)); });
      const cmp = opts.compare || o.compare;
      if (cmp) {
        if (!(Array.isArray(cmp) && cmp.length === 2)) throw new Error('options.compare must be [plus, minus] - two series names');
        plus = String(cmp[0]); minus = String(cmp[1]);
        [plus, minus].forEach(nm => { if (names.indexOf(nm) < 0) throw new Error('compare: series ' + nm + ' is not in ' + color.field + ' (found: ' + names.join(', ') + ')'); });
      } else if (names.length === 2) { plus = names[0]; minus = names[1]; } else throw new Error('a delta chart needs exactly two series in ' + color.field + ' (found ' + names.length + ': ' + names.slice(0, 6).join(', ') + ') - name them with options.compare: [plus, minus]');
      for (let i = 0; i < n; i++) { const s = String(colmap[color.field][i]); if (s !== plus && s !== minus) continue; slot(i)[s] = colmap[y.field][i]; }
    }
    const xs = [], ds = [], fs = [];
    order.forEach(([k, fv, xv]) => {
      const r = rows.get(k), a = r[plus], b = r[minus];
      if (!isN(a) || !isN(b)) return;
      let d = a - b;
      if (rel) { if (b === 0) return; d = d / Math.abs(b) * 100; }
      xs.push(xv); ds.push(Math.round(d * 1e10) / 1e10); fs.push(fv);
    });
    const dname = rel ? 'delta_pct' : 'delta', title = plus + ' \u2212 ' + minus + (rel ? ' (%)' : '');
    const cols = {}; cols[fx] = xs; cols[dname] = ds; if (ff) cols[ff] = fs;
    return {cols, y: {field: dname, type: 'quantitative', title}};
  }
  function normAnnotations(a, events) {
    if (a == null) return null;
    if (a && !Array.isArray(a) && a.block) a = String(a.block);
    if (typeof a === 'string') return (events || []).map(e => Object.assign({}, e));
    if (!Array.isArray(a)) throw new Error('annotations must be a list of {from, to, label, kind} or a timeline block id');
    return a.filter(it => it && typeof it === 'object' && ['from', 'at', 'start'].some(k => k in it)).map(it => {
      const e = {from: it.from != null ? it.from : it.at != null ? it.at : it.start, label: String(it.label || it.text || ''),
        kind: String(it.kind || (('to' in it || 'end' in it) ? 'window' : 'change')).toLowerCase()};
      const to = it.to != null ? it.to : it.end;
      if (to != null) e.to = to;
      if (it.color) e.color = String(it.color);
      return e;
    });
  }
  // rows + the md-style chart options -> {facet, panels: [{title, spec: {chart, columns}, facetValue}], height}
  function plotPlan(t, o, events, aggMeta) {
    o = o || {};
    const opts = o.options || {};
    let mark = String(o.mark || opts.mark || 'line').toLowerCase();
    if (MARKS.indexOf(mark) < 0) throw new Error('unknown mark ' + mark + ' (' + MARKS.join(', ') + ')');
    if (mark === 'heatmap') mark = 'rect';
    if ((opts.bins || opts.ybins || opts.agg) && mark === 'rect') throw new Error('heatmap bins / agg are not supported by the kit - aggregate in the query');
    const colmap = {};
    t.cols.forEach(n => { colmap[n] = t.rows.map(r => r[n]); });
    const raw = rawEncoding(o), plan = aggMeta ? aggMeta.plan : null;
    let enc = {}, facet = null, extra = {}, cm = colmap;
    const need = (cond, msg) => { if (!cond) throw new Error(msg); };
    if (plan) {
      const e0 = {x: fieldOf(raw.x), y: fieldOf(raw.y), color: fieldOf(raw.color), facet: fieldOf(raw.facet)};
      facet = e0.facet ? {field: e0.facet, type: 'nominal', title: e0.facet} : null;
      if (plan === 'box') {
        enc.x = {field: e0.x, type: 'nominal', title: titleOf(raw.x, e0.x)};
        enc.y = {field: 'median', type: 'quantitative', title: titleOf(raw.y, e0.y)};
        extra.box = {q1: 'q1', median: 'median', q3: 'q3', lo: 'lo', hi: 'hi', mean: 'mean', n: 'n'};
      } else {
        enc.x = {field: aggMeta.xname, type: 'quantitative', title: titleOf(raw.x, e0.x)};
        enc.y = {field: 'cdf', type: 'quantitative', title: 'cumulative share'};
      }
      if (e0.color) enc.color = {field: e0.color, type: 'nominal', title: titleOf(raw.color, e0.color)};
      Object.keys(enc).forEach(r => need(enc[r].field in cm, "field '" + enc[r].field + "' is missing from the summary result"));
    } else {
      Object.keys(raw).forEach(role => {
        need(['x', 'y', 'color', 'facet', 'theta', 'size'].indexOf(role) >= 0, 'unknown encoding channel ' + role + ' (x, y, color, facet, theta, size)');
        const items = (Array.isArray(raw[role]) ? raw[role] : [raw[role]]).map(it => typeof it === 'string' ? {field: it} : Object.assign({}, it));
        items.forEach(it => {
          need(it && it.field, 'encoding.' + role + ' needs a field name');
          need(it.field in colmap, 'encoding.' + role + ": field '" + it.field + "' is not in the result (columns: " + (t.cols.join(', ') || 'none') + ')');
          it.type = it.type || inferType(colmap[it.field]); it.title = it.title || it.field;
        });
        enc[role] = items.length > 1 ? items : items[0];
      });
      const req = {arc: ['theta', 'color'], rect: ['x', 'y', 'color'], box: ['x']}[mark] || ['x', 'y'];
      req.forEach(r => need(enc[r], 'a ' + mark + ' chart needs encoding.' + r));
      facet = enc.facet || null;
      if (Array.isArray(facet)) facet = facet[0];
      delete enc.facet;
      if (mark === 'box') {
        const st = opts.stats;
        need(st && typeof st === 'object', 'a box chart needs raw `y` values (summarised in SQL) or options.stats: {q1, median, q3, lo, hi} columns');
        ['q1', 'median', 'q3'].forEach(k => need(st[k] in colmap, 'options.stats.' + k + ': ' + st[k] + ' is not a column of the result'));
        extra.box = {};
        ['q1', 'median', 'q3', 'lo', 'hi', 'mean', 'n'].forEach(k => { if (st[k] in colmap) extra.box[k] = st[k]; });
        if (!extra.box.lo) extra.box.lo = extra.box.q1;
        if (!extra.box.hi) extra.box.hi = extra.box.q3;
        enc.y = {field: st.median, type: 'quantitative', title: titleOf(raw.y, 'value')};
      } else if (mark === 'delta') {
        const d = deltaOf(enc, colmap, facet, o);
        cm = d.cols; enc = {x: enc.x, y: d.y};
        const b = String(opts.better || o.better || '').toLowerCase();
        extra.better = {higher: 'higher', lower: 'lower', up: 'higher', down: 'lower'}[b];
      }
    }
    const ys = enc.y, ch = {title: o.title || '', mark};
    if (Array.isArray(ys)) {
      const base = {}; Object.keys(enc).forEach(k => { if (k !== 'y') base[k] = enc[k]; });
      ch.layer = ys.map(y => ({mark, encoding: Object.assign({}, base, {y})}));
      ch.encoding = Object.assign({}, base, {y: ys[0]});
    } else ch.encoding = enc;
    Object.keys(extra).forEach(k => { if (extra[k]) ch[k] = extra[k]; });
    if ((opts.stack || o.stack) && mark === 'bar') ch.stack = true;     // options.stack: the color groups of a bar chart stacked into one bar
    const xlab = opts.x_labels || o.x_labels;                           // options.x_labels: {all, angle, size, wrap, bottom} - see AppUIChart xLabels
    if (xlab) ch.xLabels = xlab === true ? {all: true} : xlab;
    const tip = opts.tooltip || o.tooltip;                             // options.tooltip: [field | {field, title, unit}] - extra hover lines
    if (tip) ch.tooltip = tip;
    const bandCols = opts.band || o.band;                    // options.band: [lowColumn, highColumn] - shaded between them per series
    if (bandCols) {
      const [bl, bh] = Array.isArray(bandCols) ? bandCols : [bandCols.lo, bandCols.hi];
      need(bl in cm && bh in cm, 'options.band: ' + bl + ' / ' + bh + ' must be columns of the result (columns: ' + t.cols.join(', ') + ')');
      need(!Array.isArray(ys) && ['line', 'area'].indexOf(mark) >= 0, 'options.band needs a line / area chart with one y');
      ch.band = {lo: bl, hi: bh};
      if (enc.color) ch.band.order = Array.from(new Set(cm[enc.color.field].map(String))).sort();   // one colour per series in every panel
    }
    const ann = normAnnotations(o.annotations != null ? o.annotations : opts.annotations, events);
    if (ann && ann.length) ch.annotations = ann;
    if (facet && opts.shared !== false && opts.shared !== 'false' && ['rect', 'box', 'arc'].indexOf(mark) < 0) {
      const rg = sharedRange(cm, enc, mark);
      if (ch.stack && rg.y && enc.x && enc.y && !Array.isArray(enc.y) && (cm[enc.x.field] || []).length) {
        // stacked bars: the bar's height is the SUM of its colour groups per x (and panel) - a range from the single values clips it
        const tot = new Map(), fx = cm[enc.x.field], fy = cm[enc.y.field], ff = facet ? cm[facet.field] : null;
        fx.forEach((x, i) => { const k = (ff ? ff[i] : '') + '\u0001' + x, v = Number(fy[i]); if (Number.isFinite(v) && v > 0) tot.set(k, (tot.get(k) || 0) + v); });
        const mx = Math.max(0, ...tot.values());
        if (mx > 0) rg.y = [0, mx * 1.05];
      }
      if (rg.x || rg.y) ch.range = rg;
    }
    if (Array.isArray(opts.y_range) && opts.y_range.length === 2) ch.range = Object.assign({}, ch.range || {}, {y: opts.y_range});   // fixed y axis [lo, hi]
    const fields = new Set();
    Object.keys(enc).forEach(k => (Array.isArray(enc[k]) ? enc[k] : [enc[k]]).forEach(it => fields.add(it.field)));
    Object.keys(extra.box || {}).forEach(k => fields.add(extra.box[k]));
    if (ch.band) { fields.add(ch.band.lo); fields.add(ch.band.hi); }
    (Array.isArray(ch.tooltip) ? ch.tooltip : ch.tooltip ? [ch.tooltip] : []).forEach(t => { const f = typeof t === 'string' ? t : t && t.field; if (f) fields.add(f); });
    if (facet) fields.add(facet.field);
    const columns = {};
    Array.from(fields).sort().forEach(f => { if (f in cm) columns[f] = cm[f]; });
    const height = parseInt(opts.height || o.height || 340, 10) || 340;
    // one colour per colour group across ALL panels (and an explicit options.color_order wins), stack totals, one shared legend
    const colF = enc.color && !Array.isArray(enc.color) ? enc.color.field : null;
    let legend = null;
    if (colF && (facet || Array.isArray(opts.color_order)) && ['rect', 'heatmap', 'arc', 'delta'].indexOf(mark) < 0) {
      const seen = Array.from(new Set((columns[colF] || []).map(String)));
      const given = Array.isArray(opts.color_order) ? opts.color_order.map(String) : [];
      const rest = seen.filter(v => given.indexOf(v) < 0).sort((a, b) => a.localeCompare(b, undefined, {numeric: true}));
      ch.colorDomain = given.concat(rest);
      const shared = facet && (opts.legend == null ? true : opts.legend === 'shared' || opts.legend === true);
      if (shared && ch.colorDomain.length > 1) {
        ch.legend = false;
        legend = {title: enc.color.title || colF, items: ch.colorDomain.filter(v => seen.indexOf(v) >= 0)};
      }
    }
    if (ch.stack && opts.stack_totals !== false && opts.stack_totals !== 'false') ch.stackTotals = true;
    if (!facet) return {facet: null, height, panels: [{title: ch.title, spec: {chart: ch, columns}, height}]};
    const groups = {}, order = [];
    (columns[facet.field] || []).forEach((v, i) => { const k = String(v); if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(i); });
    const MAX = 24;
    return {facet: facet.field, height, total: order.length, max: MAX, legend, panels: order.slice(0, MAX).map(k => {
      const sub = {}; Object.keys(columns).forEach(f => { sub[f] = groups[k].map(i => columns[f][i]); });
      return {title: facet.field + ' ' + k, facetValue: k, spec: {chart: Object.assign({}, ch, {title: facet.field + ' ' + k}), columns: sub}, height: Math.min(height, 280)};
    })};
  }

  // ---- ReportViews: the named renderers apps declare (manifest report_views) ----------------------------------------------
  const VIEWS = {}, LOADING = {};
  function loadScript(url) {
    return new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = url; s.onload = ok; s.onerror = () => no(new Error('could not load ' + url));
      document.head.appendChild(s);
    });
  }
  const ReportViewsImpl = {
    register(name, def) {
      if (!name || !def || typeof def.render !== 'function') throw new Error('ReportViews.register(name, {render(el, data, block, ctx)})');
      VIEWS[name] = def; return def;
    },
    get: name => VIEWS[name] || null,
    names: () => Object.keys(VIEWS),
    ensure(name) {
      if (VIEWS[name]) return Promise.resolve(VIEWS[name]);
      if (LOADING[name]) return LOADING[name];
      const base = (window.ReportView && window.ReportView.base) || '';
      LOADING[name] = fetch(base + '/v1/apps/analytics/report/views', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name})})
        .then(r => r.json()).then(r => {
          const v = (r.views || [])[0];
          if (!v) return null;
          return (v.deps || []).concat([v.script]).reduce((p, u) => p.then(() => loadScript(base + u)), Promise.resolve()).then(() => VIEWS[name] || null);
        }).catch(() => null).then(v => { delete LOADING[name]; return v; });
      return LOADING[name];
    }
  };
  if (!window.ReportViews) window.ReportViews = ReportViewsImpl;
  // what the app views (charts, data_ledger) call: ReportView.runLive(block, args) -> {reply, data, at}
  if (!window.ReportView) {
    window.ReportView = {
      base: '', views: window.ReportViews, toRows, selectPath,
      runLive(block, args) {
        const c = block && block.live && block.live.call;
        if (!c || !last) return Promise.reject(new Error('this block has no tool call'));
        return last.tool(c.app + '.' + c.op, args || c.args || {}, {block: block.id}).then(reply => ({reply, data: reply, at: new Date().toISOString()}));
      }
    };
  }

  // ---- init ----------------------------------------------------------------------------------------------------------
  function init(opts) {
    opts = opts || {};
    const root = typeof opts.root === 'string' ? document.querySelector(opts.root) : (opts.root || document.body);
    const base = opts.base != null ? String(opts.base) : '';
    const qs = new URLSearchParams(location.search);
    const vw = window.__REPORT_VIEW__ || {};
    const readonly = !!(opts.readonly || vw.readonly || /^(1|true|yes)$/i.test(qs.get('readonly') || ''));
    const metaEl = document.getElementById('report-meta');
    let meta = {};
    try { meta = metaEl ? JSON.parse(metaEl.textContent || '{}') : {}; } catch (e) { meta = {}; }
    const metaTag = document.querySelector('meta[name="report-spec"]');
    const spec = opts.spec || window.__REPORT_SPEC__ || (metaTag && metaTag.content) || qs.get('spec') || '';
    const title = opts.title || meta.title || document.title || 'Report';
    const sources = opts.sources || meta.sources || {};
    const snapshot = opts.snapshot || window.__REPORT_SNAPSHOT__ || null;
    const editable = !readonly && !snapshot && opts.editable !== false && !!spec;      // the edit menus (AppUIReportEdit): off under ?readonly=1, in an export, without a spec
    const blocks = new Map();
    const calls = [];
    const pending = new Set();
    // the SAVED SNAPSHOT of the live results (analytics/report.snapshot*): draw from it on load, save every live reply, Refresh runs live.
    // `use` = read it (off: an export, no spec, ?live=1, report-meta "snapshot": false, opts.useSnapshot === false); `save` = write it (off: export / no spec / meta false).
    const snap = {use: !!spec && !snapshot && opts.useSnapshot !== false && meta.snapshot !== false && !/^(1|true|yes)$/i.test(qs.get('live') || ''),
      save: !!spec && !snapshot && opts.useSnapshot !== false && meta.snapshot !== false, replies: {}, at: {}, fresh: new Map(), timer: null, loaded: false, entries: [],
      saved: 0, saveErr: null, ready: null, banner: null, cost: {}};
    const HEAVY_MS = 5000;                     // a block whose last live run took longer is queued after the cheap ones (off screen)
    const st = {allow: null, started: false, settledOnce: false, covTimer: null, tocTimer: null, autorun: false, bindTimer: null};
    const results = {}, waiters = {}, settledIds = new Set();    // what each block produced (for {{M1.value}} / data-bind), see publish()
    let main = null, tocEl = null, metaLine = null;

    // ---- results + live bindings: <span data-bind="M1.value" data-fmt=".1f"> and data-tpl="text with {{M1.value:.1f}}" ----------------
    function publish(id, res) {
      results[id] = res;
      (waiters[id] || []).splice(0).forEach(f => f(res));
      scheduleBind();
      return res;
    }
    function whenResult(id) {
      if (results[id]) return Promise.resolve(results[id]);
      return new Promise(ok => { (waiters[id] = waiters[id] || []).push(ok); });
    }
    function scheduleBind() { if (st.bindTimer) return; st.bindTimer = setTimeout(() => { st.bindTimer = null; bindAll(); }, 40); }
    function bindAll() {
      if (!main) return;
      main.querySelectorAll('[data-bind],[data-tpl]').forEach(n => {
        const text = n.hasAttribute('data-bind') ? '{{' + n.getAttribute('data-bind') + (n.getAttribute('data-fmt') ? ':' + n.getAttribute('data-fmt') : '') + '}}' : n.getAttribute('data-tpl');
        const refs = EXPR.refsIn(text);
        if (!refs.every(id => settledIds.has(id) || (st.settledOnce && !pending.size && !blocks.has(id)))) { n.classList.add('rk-bind-wait'); return; }
        const errs = [];
        n.textContent = EXPR.substitute(text, results, errs);
        n.classList.remove('rk-bind-wait');
        n.classList.toggle('rk-bind-err', errs.length > 0);
        if (errs.length) n.setAttribute('title', errs.map(e => e[0] + ': ' + e[1]).join('\n')); else n.removeAttribute('title');
      });
    }
    // a tool reply (rows) -> the result {{BLOCK.path}} reads: value / rows / count / columns / title, a metric's other columns as scalars
    function resultOf(id, data, o) {
      o = o || {};
      const t = toRows(data), columns = {};
      t.cols.forEach(n => { columns[n] = t.rows.map(r => r[n]); });
      const res = {title: (blocks.get(id) || {}).title || '', rows: t.rows, count: t.rows.length, columns};
      if (o.view === 'metric' && t.rows.length) {
        const row = t.rows[0], f = o.field || (t.cols.indexOf('value') >= 0 ? 'value' : t.cols[0]);
        Object.keys(row).forEach(k => { if (!(k in res)) res[k] = row[k]; });
        res.value = row[f];
      }
      return res;
    }

    if (!document.getElementById('rk-css')) document.head.appendChild(el('style', {id: 'rk-css', text: CSS}));
    try { if (window.AppUIAssets && AppUIAssets.loadCss) AppUIAssets.loadCss(); if (window.AppUITheme && AppUITheme.restore && !opts.theme) AppUITheme.restore(); if (opts.theme && window.AppUITheme) AppUITheme.set(opts.theme); } catch (e) { /* theme is optional */ }
    root.classList.add('rk-root');
    if (readonly) root.classList.add('rk-readonly');

    // ---- the page frame: header + TOC + the author's content --------------------------------------------------------------
    main = el('div', {class: 'rk-main'});
    while (root.firstChild) main.appendChild(root.firstChild);
    tocEl = el('nav', {class: 'rk-toc', id: 'rk-toc', 'aria-label': 'Contents'});
    metaLine = el('div', {class: 'rk-meta', id: 'rk-meta'});
    const themeBtn = el('button', {type: 'button', class: 'rk-btn', id: 'rk-theme', title: 'dark / light', text: '\u25D0', onclick() {
      const t = (window.AppUITheme && AppUITheme.get && AppUITheme.get()) === 'dark' ? 'light' : 'dark';
      if (window.AppUITheme) AppUITheme.set(t); else document.documentElement.setAttribute('data-theme', t);
    }});
    const refreshAll = el('button', {type: 'button', class: 'rk-btn', id: 'rk-refresh-all', text: 'Refresh all', title: 'run every block again', onclick() { api.refresh(); }});
    // the chapter list (TOC) can be hidden so the report takes the whole width; remembered per browser (?toc=0 / 1 overrides)
    const wrap = el('div', {class: 'rk-wrap'}, [tocEl, main]);
    const TOC_KEY = 'appui.reportkit.toc';
    const tocBtn = el('button', {type: 'button', class: 'rk-btn', id: 'rk-toc-toggle', 'aria-controls': 'rk-toc'});
    function setToc(show, remember) {
      wrap.classList.toggle('rk-notoc', !show);
      tocEl.hidden = !show;
      tocBtn.textContent = show ? '\u2630 Hide chapters' : '\u2630 Show chapters';
      tocBtn.title = show ? 'hide the chapter list' : 'show the chapter list';
      tocBtn.setAttribute('aria-expanded', String(show));
      if (remember) { try { localStorage.setItem(TOC_KEY, show ? '1' : '0'); } catch (e) { /* private mode */ } }
    }
    tocBtn.addEventListener('click', () => setToc(wrap.classList.contains('rk-notoc'), true));
    let tocShow = true;
    try { const q = new URLSearchParams(location.search).get('toc'); const s = localStorage.getItem(TOC_KEY);
      tocShow = q != null ? q !== '0' : s !== '0'; } catch (e) { /* default shown */ }
    setToc(tocShow, false);
    const head = el('header', {class: 'rk-head'}, [el('h1', {id: 'rk-title', text: title}), readonly ? el('span', {class: 'rk-pill', text: 'read-only'}) : null, tocBtn, refreshAll, themeBtn]);
    root.appendChild(head);
    root.appendChild(metaLine);
    root.appendChild(wrap);
    if (!opts.embedded) document.title = title;

    // ---- tools ---------------------------------------------------------------------------------------------------------
    function post(path, body) {
      return fetch(base + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body || {})}).then(r => r.text().then(t => {
        let j;
        try { j = JSON.parse(t); } catch (e) { throw new Error('HTTP ' + r.status + (t ? ': ' + t.slice(0, 120) : '')); }
        return {json: j, bytes: t.length, status: r.status};
      }));
    }
    function allowed() {
      if (!st.allow) {
        st.allow = post('/v1/apps/analytics/report/tools', {}).then(x => {
          if (!x.json || x.json.ok === false || !Array.isArray(x.json.tools)) throw new Error('could not read the read-only tool list (analytics/report.tools)');
          return new Set(x.json.tools.map(t => t.tool));
        });
        st.allow.catch(() => { st.allow = null; });
      }
      return st.allow;
    }
    // ---- the call queue: at most `cap` tool calls in flight (a report fires dozens of queries; the host runs each on one warm source
    // session, so more than a few at once only queue up behind each other and the browser's 6-connection limit). Order: the blocks
    // on screen first, then document order. cap = report-meta "concurrency" | opts.concurrency | ?conc= (default 3).
    const queue = (function () {
      const cap0 = parseInt(opts.concurrency || meta.concurrency || qs.get('conc') || 3, 10);
      const q = {cap: Math.max(1, cap0 || 3), running: 0, peak: 0, waiting: [], order: new Map()};
      const idx = id => { if (!q.order.has(id)) q.order.set(id, q.order.size); return q.order.get(id); };
      const onScreen = id => {
        const n = id && main.querySelector('[data-id="' + String(id).replace(/"/g, '\\"') + '"]');
        if (!n) return false;
        const r = n.getBoundingClientRect(), h = window.innerHeight || document.documentElement.clientHeight || 0;
        return r.bottom > 0 && r.top < h;
      };
      // the block's body is empty until its data arrives: say whether its call is queued or running (removed again when the call ends)
      const mark = (id, text) => {
        const rec = id && blocks.get(id), slot = rec && rec.body && rec.body.firstElementChild;
        if (!slot || (slot.childElementCount && !slot.querySelector('.rk-wait'))) return;
        let w = slot.querySelector('.rk-wait');
        if (!w) { w = el('div', {class: 'rk-wait'}); slot.appendChild(w); }
        w.textContent = text;
      };
      q.clear = id => { const rec = id && blocks.get(id); const w = rec && rec.body && rec.body.querySelector('.rk-wait'); if (w) w.remove(); };
      function pump() {
        // order: on screen first; then the CHEAP blocks (last run < HEAVY_MS by the saved snapshot's timings, or unknown) before the heavy
        // ones, each in document order - a 20-60 s block below the fold no longer holds a slot the quick ones need (TODO #30)
        const cost = id => (snap.cost && snap.cost[id]) || 0;
        const rank = w => (onScreen(w.id) ? 0 : (cost(w.id) >= HEAVY_MS ? 2 : 1));
        while (q.running < q.cap && q.waiting.length) {
          let best = 0, rb = rank(q.waiting[0]);
          for (let i = 1; i < q.waiting.length; i++) {
            const a = q.waiting[best], b = q.waiting[i], r2 = rank(b);
            if (r2 < rb || (r2 === rb && b.n < a.n)) { best = i; rb = r2; }
          }
          const w = q.waiting.splice(best, 1)[0];
          q.running++; q.peak = Math.max(q.peak, q.running);
          mark(w.id, 'running\u2026');
          w.go(() => { q.running--; pump(); });
        }
      }
      q.acquire = id => new Promise(resolve => {
        const w = {id, n: idx(id), go: resolve};
        q.waiting.push(w);
        mark(id, 'queued\u2026');
        if (!q.tick) q.tick = setTimeout(() => { q.tick = null; pump(); }, 0);        // let every block that is ready enqueue first: the choice sees them all
      });
      return q;
    })();
    const keyOf = (tool, args) => tool + '\n' + JSON.stringify(args, Object.keys(args || {}).sort());
    // ---- the saved snapshot: load (before any block draws), put (after a live reply), flush (batched), stale banner -----------------------
    const SNAP_SKIP = /^analytics\/report\.(snapshot|snapshot_save|snapshot_clear|tools|coverage_report|views)$/;
    const snapBody = j => (j && j.ok === undefined && j.result && typeof j.result === 'object') ? j.result : j;
    async function loadSnap() {
      try {
        const x = await post('/v1/apps/analytics/report/snapshot', {spec, check: false});
        const j = snapBody(x.json);
        if (j && j.ok !== false && j.exists && j.replies && typeof j.replies === 'object') {
          snap.replies = j.replies; snap.entries = j.entries || []; snap.loaded = true; snap.bytes = j.bytes || 0;
          snap.entries.forEach(e => {
            snap.at[e.key] = e.at;
            if (e.block && e.ms) snap.cost[e.block] = Math.max(snap.cost[e.block] || 0, e.ms);   // the block's last live run time
          });
        }
      } catch (e) { /* an old host / no snapshot: everything runs live */ }
    }
    function snapStale() {                                                      // is what was drawn from the snapshot older than the sources? (background, after the blocks)
      if (!snap.use || !snap.loaded) return Promise.resolve(null);
      return post('/v1/apps/analytics/report/snapshot', {spec, replies: false, check: true}).then(x => {
        const j = snapBody(x.json);
        if (!j || j.ok === false || !j.exists) return null;
        if (!snap.banner) {
          snap.banner = el('div', {class: 'rk-stale', id: 'rk-snap-stale', role: 'status', style: 'display:none'});
          root.insertBefore(snap.banner, metaLine);
        }
        const b = snap.banner;
        b.textContent = '';
        if (j.current !== false || !(j.stale || []).length) { b.style.display = 'none'; b.removeAttribute('data-stale'); return j; }
        b.style.display = '';
        b.setAttribute('data-stale', j.stale.join(','));
        b.append(el('span', {class: 'rk-stale-t', text: '\u26A0 data changed since the snapshot (' + when(Date.parse(j.at) || Date.now()) + ') \u2013 refresh?'}),
          el('button', {type: 'button', class: 'rk-btn', id: 'rk-snap-stale-go', text: 'Refresh all', onclick() { b.style.display = 'none'; api.refresh(); }}));
        return j;
      }).catch(() => null);
    }
    function snapPut(key, name, a, reply, ms, bytes, block) {
      if (!snap.save || SNAP_SKIP.test(name) || (bytes || 0) > 20e6) return;
      snap.replies[key] = reply; snap.at[key] = new Date().toISOString();
      snap.fresh.set(key, {key, tool: name, args: a, reply, ms, bytes: bytes || 0, block: block || ''});
      clearTimeout(snap.timer);
      snap.timer = setTimeout(snapFlush, 1500);
    }
    // a CODE block's snapshot keeps only its excerpt (+-20 lines, the file's own numbering, the blob / commit it came from) instead of the
    // whole file it read (PROVIDERS_TODO #39); a later draw from the snapshot numbers it through line_from (codeExcerpt offset)
    function snapTrimCode(blockId, ex) {
      if (!snap.save || !blockId || !ex || !ex.lines || !ex.lines.length) return;
      snap.fresh.forEach(c => {
        const r = c.reply;
        if (c.block !== blockId || !/^file\/vfs\.read$/.test(c.tool) || !r || typeof r !== 'object' || r.line_from || r.excerpt) return;
        const all = String(r.content != null ? r.content : (r.text || '')).replace(/\r\n?/g, '\n').split('\n');
        if (all.length <= ex.end - ex.start + 41) return;                          // already small: keep it whole
        const a = Math.max(1, ex.start - 20), b = Math.min(all.length, ex.end + 20), part = all.slice(a - 1, b).join('\n');
        const t = Object.assign({}, r, {content: part, text: part, line_from: a, line_to: b, lines_total: all.length, excerpt: true});
        c.reply = t; c.bytes = part.length; snap.replies[c.key] = t;
      });
    }
    async function snapFlush() {
      clearTimeout(snap.timer); snap.timer = null;
      const all = Array.from(snap.fresh.values());
      snap.fresh.clear();
      while (all.length) {
        const batch = []; let n = 0;
        while (all.length && (!batch.length || n + all[0].bytes < 6e6)) { const c = all.shift(); n += c.bytes; batch.push({key: c.key, tool: c.tool, args: c.args, reply: c.reply, ms: c.ms, block: c.block}); }
        try {
          const j = snapBody((await post('/v1/apps/analytics/report/snapshot_save', {spec, calls: batch})).json);
          if (j && j.ok !== false) snap.saved += j.saved || 0; else snap.saveErr = (j && j._error) || 'save failed';
        } catch (e) { snap.saveErr = e.message; }
      }
      api.snapSaved = snap.saved;
    }
    async function loadCosts() {                                                // ?live=1: no replies, only the timings of the last run (queue order)
      try {
        const x = await post('/v1/apps/analytics/report/snapshot', {spec, replies: false, check: false});
        const j = snapBody(x.json);
        (j && j.ok !== false && j.entries || []).forEach(e => { if (e.block && e.ms) snap.cost[e.block] = Math.max(snap.cost[e.block] || 0, e.ms); });
      } catch (e) { /* no snapshot: document order */ }
    }
    snap.swr = !snap.use && snap.save && /^(1|true|yes)$/i.test(qs.get('live') || '') && !/^(0|false|no)$/i.test(qs.get('swr') || '');
    snap.ready = (snap.use || snap.swr) ? loadSnap() : (snap.save ? loadCosts() : Promise.resolve());
    // ... and the live call runs in the background (stale-while-revalidate, TODO #32): when its reply differs, the block is drawn again (live;
    // that second call is answered by the host's result cache the background call just filled)
    const swrSeen = new Set();
    function swrRevalidate(id, name, args, old) {
      const k = id + '\n' + keyOf(String(name), args);
      if (swrSeen.has(k)) return;
      swrSeen.add(k);
      tool(name, args, {block: id, live: true}).then(r => {
        if (JSON.stringify(r) === JSON.stringify(old)) return;
        const b = blocks.get(id);
        if (b && b.sec && b.sec.isConnected) run(b, true);
      }).catch(() => { /* the snapshot stays on screen */ });
    }
    function noteCall(id, from, at) {
      const rec = id && blocks.get(id);
      if (!rec || !rec.mode) return;
      rec.mode[from]++;
      if (from === 'snap' && at && (!rec.mode.at || at < rec.mode.at)) rec.mode.at = at;
    }
    async function tool(name, args, o) {
      o = o || {};
      args = Object.assign({}, args || {});
      const key = keyOf(String(name), args), a0 = Object.assign({}, args);           // the export key: BEFORE the report's own spec is added
      const m = TOOL_RX.exec(String(name || ''));
      const rec = {id: o.block || null, tool: String(name), args, at: Date.now()};
      if (calls.length < 2000) calls.push(rec);
      const t0 = performance.now();
      try {
        if (!m) throw new Error("tool '" + name + "' is not 'group/app.op'");
        if (snapshot && snapshot.replies) {                                       // an exported copy: the recorded replies, no host
          const hit = snapshot.replies[keyOf(String(name), args)];
          if (hit === undefined) throw new Error('no snapshot of ' + name + ' (this copy has no host)');
          rec.ms = 0; rec.rows = rowCount(hit);
          return hit;
        }
        if (snap.use && !o.live && !st.liveAll) {                                 // the saved snapshot of the live results: no call at all
          await snap.ready;
          const hit = snap.replies[key];
          if (hit !== undefined) { rec.ms = 0; rec.rows = rowCount(hit); rec.from = 'snapshot'; rec.snapAt = snap.at[key]; noteCall(o.block, 'snap', snap.at[key]); return hit; }
        }
        if (snap.swr && !o.live && !st.liveAll && o.block) {                      // ?live=1: a HEAVY block draws its saved reply at once ...
          await snap.ready;
          const hit = snap.replies[key];
          if (hit !== undefined && (snap.cost[o.block] || 0) >= HEAVY_MS) {
            rec.ms = 0; rec.rows = rowCount(hit); rec.from = 'snapshot'; rec.snapAt = snap.at[key]; noteCall(o.block, 'snap', snap.at[key]);
            swrRevalidate(o.block, name, a0, hit);
            return hit;
          }
        }
        if (String(name) !== 'analytics/report.tools') {
          const allow = await allowed();
          if (!allow.has(String(name))) throw new Error(name + ' is not a read-only http tool - a report only calls read_only operations (a confirm op is refused)');
        }
        if (String(name) === 'analytics/report.query' && !args.spec && spec) { args.spec = spec; rec.args = args; }
        const release = String(name) === 'analytics/report.tools' ? null : await queue.acquire(o.block);
        const tq = performance.now();                                             // left the queue: the call's own time starts here
        rec.wait = Math.round(tq - t0);
        let x;
        try { x = await post('/v1/apps/' + m[1] + '/' + m[2], args); } finally { if (release) { queue.clear(o.block); release(); } }
        rec.ms = Math.round(performance.now() - tq);
        let r = x.json;
        if (r && r.ok === undefined && r.result && typeof r.result === 'object') r = r.result;
        rec.bytes = x.bytes;
        if (r && r.pending) { rec.pending = true; const pe = new Error(r._error || 'a source is being fetched'); pe.pending = r; throw pe; }   // a vis source is still being copied: the block waits (see run)
        if (r && r.unavailable) { rec.unavailable = true; const ue = new Error(r._error || 'a source is unavailable'); ue.unavailable = r; throw ue; }   // a source failed to bind (OneDrive placeholder ...): snapshot or an 'unavailable - retrying' card (see run)
        if (!r || r.ok === false || r._error) throw new Error((r && (r._error || r.error)) || 'the call failed (HTTP ' + x.status + ')');
        rec.rows = rowCount(r);
        if (opts.record) rec.reply = r;
        noteCall(o.block, 'live');
        if (o.save !== false) snapPut(key, String(name), a0, r, rec.ms, x.bytes, o.block);   // save: false - a call the snapshot should not keep (a UE picked by hand)
        return r;
      } catch (e) {
        if (!e || !(e.pending || e.unavailable)) rec.error = e.message;
        throw e;
      } finally {
        rec.ms = rec.ms == null ? Math.round(performance.now() - t0) : rec.ms;
      }
    }

    // ---- blocks --------------------------------------------------------------------------------------------------------
    function find(id) { return main.querySelector('[data-id="' + String(id).replace(/"/g, '\\"') + '"]'); }
    function badge(id) {
      return el('span', {class: 'rk-badge', 'data-badge': id, title: 'click: copy ' + id + ' and link here', text: id, onclick(ev) {
        ev.preventDefault(); ev.stopPropagation();
        try { const p = navigator.clipboard.writeText(id); if (p && p.catch) p.catch(() => { /* permission denied: the link still works */ }); } catch (e) { /* clipboard may be blocked */ }
        try { history.replaceState(null, '', '#' + id); } catch (e) { /* embedded */ }
        if (editable && window.AppUIReportEdit) { try { AppUIReportEdit.menu(api, ev.currentTarget || ev.target, id); } catch (e2) { /* the menu is optional */ } }
      }});
    }
    function decorate(id, meta2, existing) {
      let sec = existing || find(id);
      if (!sec) { sec = el('section', {}); main.appendChild(sec); }
      sec.classList.add('rk-block');
      sec.setAttribute('data-id', id);
      if (meta2.kind) sec.setAttribute('data-kind', meta2.kind); else if (!sec.getAttribute('data-kind')) sec.setAttribute('data-kind', 'custom');
      const ttl = meta2.title || sec.getAttribute('data-title') || '';
      if (ttl) sec.setAttribute('data-title', ttl);
      sec.textContent = '';
      const live = el('span', {class: 'rk-live', 'data-live-at': '1'});
      const rb = el('button', {type: 'button', class: 'rk-btn', 'data-refresh': id, text: 'Refresh', title: 'run this block again'});
      const bh = el('header', {class: 'rk-bh'}, [badge(id), el('span', {class: 'rk-bt', text: ttl}), live, rb]);
      const body = el('div', {class: 'rk-body'});
      sec.append(bh, body);
      return {sec, body, live, rb, titleEl: bh.querySelector('.rk-bt')};
    }
    function mb(n) { return (Math.round((Number(n) || 0) / 1e5) / 10).toFixed(1); }
    // a block over a vis source that is still being copied (the host answers `pending`): a card with the progress, the block asks again
    function fetchCard(rec, p) {
      const rows = (p && p.sources) || [];
      const done = rows.reduce((a, s) => a + (Number(s.done) || 0), 0), total = rows.reduce((a, s) => a + (Number(s.total) || 0), 0);
      rec.body.textContent = '';
      rec.body.appendChild(el('div', {class: 'rk-fetch', 'data-fetch': '1'}, [
        el('div', {class: 'rk-fetch-t', text: '\u23F3 ' + (rows.length ? rows.map(s => 'fetching source ' + s.name + ' (' + mb(s.done) + ' MB / ' + (s.total ? mb(s.total) : '?') + ' MB)').join('; ') : (p && p._error) || 'fetching source')}),
        rows.length && rows[0].file ? el('div', {class: 'rk-fetch-f', text: rows.map(s => s.file).filter(Boolean).join(', ')}) : null,
        el('progress', {class: 'rk-fetch-p', max: total || 1, value: total ? done : 0})].filter(Boolean)));
    }
    // ---- a source that failed to bind (OneDrive cloud-only placeholder, file missing, locked): analytics/report answers `unavailable` with the reason.
    // A block with a saved snapshot keeps it on screen (marked); one without shows an 'unavailable - retrying' card and asks again (the host retries
    // the source with a backoff; the sources_state poll wakes the blocks the moment it is back).
    const unavail = {names: [], reasons: {}, banner: null, wakers: new Set()};
    const nap = ms => new Promise(res => { const t = setTimeout(done, ms); function done() { clearTimeout(t); unavail.wakers.delete(done); res(); } unavail.wakers.add(done); });
    function unavailReason(u) { const s = (u && u.sources && u.sources[0]) || {}; return s.error || (u && u._error) || 'a source is unavailable'; }
    function unavailCard(rec, u) {
      const rows = (u && u.sources) || [];
      rec.body.textContent = '';
      rec.body.appendChild(el('div', {class: 'rk-fetch rk-unavail', 'data-unavailable': '1'}, [
        el('div', {class: 'rk-fetch-t', text: '\u26A0 unavailable: ' + unavailReason(u) + ' - retrying'}),
        rows.length ? el('div', {class: 'rk-fetch-f', text: 'source ' + rows.map(s => s.name + (s.retry_in_s != null ? ' (next try in ' + Math.round(s.retry_in_s) + ' s)' : '')).join(', ')}) : null].filter(Boolean)));
    }
    // does a block read one of these sources? (its recorded calls: `source`, or `<name>.` in the sql; an unqualified sql is assumed to)
    function blockUses(rec, names) {
      const cs = calls.filter(c => c.id === rec.id && c.args && (c.args.sql || c.args.source));
      if (!cs.length) return rec.unavail ? true : false;
      return cs.some(c => {
        const a = c.args, sql = String(a.sql || '');
        if (a.source && names.indexOf(a.source) >= 0) return true;
        if (names.some(n => new RegExp('(^|[^\\w."])"?' + n.replace(/[^\w]/g, '') + '"?\\s*\\.\\s*"?[A-Za-z_]').test(sql))) return true;
        return !a.source && !/[\w"]\s*\.\s*"?[A-Za-z_]/.test(sql);
      });
    }
    function setNote(rec, text) {
      let n = rec.ui.live.querySelector('.rk-unavail-note');
      if (!text) { if (n) n.remove(); rec.sec.removeAttribute('data-unavailable-note'); return; }
      if (!n) { n = el('span', {class: 'rk-unavail-note'}); rec.ui.live.append(n); }
      n.textContent = ' \u00B7 source unavailable: ' + text;
      rec.sec.setAttribute('data-unavailable-note', '1');
    }
    function applyUnavail(j) {
      const bad = (j.sources || []).filter(s => s.state === 'unavailable');
      const was = unavail.names.length;
      unavail.names = bad.map(s => s.name);
      unavail.reasons = {}; bad.forEach(s => { unavail.reasons[s.name] = s.error; });
      if (!unavail.banner) {
        unavail.banner = el('div', {class: 'rk-stale rk-unavail-banner', id: 'rk-unavailable', role: 'status', style: 'display:none'});
        root.insertBefore(unavail.banner, metaLine);
      }
      const b = unavail.banner;
      b.textContent = '';
      if (!bad.length) { b.style.display = 'none'; b.removeAttribute('data-unavailable'); } else {
        b.style.display = '';
        b.setAttribute('data-unavailable', unavail.names.join(','));
        b.append(el('span', {class: 'rk-stale-t', text: '\u26A0 source ' + unavail.names.join(', ') + ' unavailable: ' + bad[0].error + ' - retrying'}));
      }
      blocks.forEach(rec => {                                                        // blocks drawn from the snapshot say why they may be old
        if (rec.from !== 'snapshot' && !rec.unavail) return;
        const hit = bad.length && blockUses(rec, unavail.names);
        setNote(rec, hit ? bad[0].error : '');
      });
      if (was && !bad.length) Array.from(unavail.wakers).forEach(f => f());          // the source is back: the waiting blocks ask again now
    }
    // ---- freshness: a source changed on the host (analytics/report.sources_state) -> a banner; the page keeps its copy until the user re-renders
    const watch = {seen: {}, timer: null, banner: null, last: null, busy: false};
    function watchBanner(j) {
      const bad = [], wait = [];
      (j.sources || []).forEach(s => {
        if (watch.seen[s.name] == null && s.version != null) watch.seen[s.name] = s.version;
        const moved = s.kind === 'vis' ? !!s.changed : (watch.seen[s.name] != null && s.version != null && s.version !== watch.seen[s.name]);
        if (moved) { bad.push(s); if (s.kind === 'vis' && !s.new_ready) wait.push(s); }
      });
      if (!watch.banner) {
        watch.banner = el('div', {class: 'rk-stale', id: 'rk-stale', role: 'status', style: 'display:none'});
        root.insertBefore(watch.banner, metaLine);
      }
      const b = watch.banner;
      b.textContent = '';
      if (!bad.length) { b.style.display = 'none'; return false; }
      b.style.display = '';
      b.setAttribute('data-stale', bad.map(s => s.name).join(','));
      const np = wait.map(s => s.new_progress ? s.name + ' ' + mb(s.new_progress.done) + ' / ' + mb(s.new_progress.total) + ' MB' : s.name).join('; ');
      b.append(el('span', {class: 'rk-stale-t', text: '\u26A0 source ' + bad.map(s => s.name).join(', ') + ' changed on the host \u2013 re-render?' + (wait.length ? ' (fetching the new copy: ' + np + ')' : '')}),
        el('button', {type: 'button', class: 'rk-btn', id: 'rk-stale-go', text: 'Re-render', disabled: wait.length ? 'disabled' : null, onclick: async () => {
          if (bad.some(s => s.kind === 'vis')) { try { await post('/v1/apps/analytics/report/fetch_source', {spec, accept: true, confirm: true}); } catch (e) { /* the refresh below shows the failure */ } }
          watch.seen = {};
          b.style.display = 'none';
          api.refresh();
        }}));
      return wait.length > 0;
    }
    async function pollSources() {
      if (!spec || snapshot || watch.busy) return false;
      watch.busy = true;
      let fast = false;
      try {
        const x = await post('/v1/apps/analytics/report/sources_state', {spec});
        const j = x.json;
        if (j && j.ok !== false && Array.isArray(j.sources)) { watch.last = j; applyUnavail(j); fast = watchBanner(j) || !!j.pending || unavail.names.length > 0; }
      } catch (e) { /* an old host / offline: no banner */ } finally { watch.busy = false; }
      return fast;
    }
    function startWatch() {
      const every = qs.get('watch') != null ? Number(qs.get('watch')) : (opts.watch != null ? Number(opts.watch) : 20000);
      if (!spec || snapshot || !(every > 0)) return;
      const tick = async () => { const fast = await pollSources(); watch.timer = setTimeout(tick, fast ? Math.min(every, 2500) : every); };
      watch.timer = setTimeout(tick, Math.min(every, 2500));
    }
    function pend(id, on) {
      if (on) pending.add(id); else pending.delete(id);
      scheduleToc();
      if (!pending.size && st.started) onSettled();
    }
    async function run(rec, live) {
      rec.dispose.splice(0).forEach(f => { try { f(); } catch (e) { /* gone */ } });
      rec.status = 'pending'; rec.error = null;
      rec.live = !!live; rec.mode = {snap: 0, live: 0, at: null};      // live: Refresh - skip the saved snapshot for this run
      rec.unavail = null; rec.fellBack = false;
      settledIds.delete(rec.id);
      rec.sec.classList.remove('rk-err');
      rec.sec.setAttribute('data-status', 'pending');
      rec.body.textContent = '';
      rec.body.appendChild(el('div', {class: 'rk-wait', text: 'running\u2026'}));
      pend(rec.id, true);
      const blk = {
        id: rec.id, dispose: f => rec.dispose.push(f), setTitle: t => { rec.title = t; rec.sec.setAttribute('data-title', t); rec.ui.titleEl.textContent = t; },
        empty(msg) { rec.status = 'empty'; rec.body.textContent = ''; rec.body.appendChild(el('div', {class: 'rk-empty', text: msg || 'no data'})); }
      };
      const t0 = performance.now();
      try {
        const bound = (name, args, o) => tool(name, args, Object.assign({block: rec.id, live: rec.live}, o || {}));
        const slot = el('div', {});
        for (let tries = 0; ; tries++) {
          rec.body.textContent = '';
          slot.textContent = '';
          rec.body.appendChild(slot);
          try { await rec.fn(slot, bound, blk); break; } catch (e) {
            if (e && e.unavailable) {
              rec.unavail = e.unavailable;
              if (rec.live && snap.use && snap.loaded && !rec.fellBack) {                // a live REFRESH hit an unavailable source: keep the saved snapshot on screen
                rec.fellBack = true; rec.live = false; rec.mode = {snap: 0, live: 0, at: null};
                continue;
              }
              if (qs.get('check') || tries >= 600 || !rec.sec.isConnected) throw e;
              rec.sec.setAttribute('data-status', 'unavailable');
              unavailCard(rec, e.unavailable);
              await nap(Number(qs.get('uretry') || opts.unavailableRetryMs) || (tries < 3 ? 3000 : tries < 10 ? 8000 : 20000));
              continue;
            }
            if (!(e && e.pending) || tries >= 1800 || !rec.sec.isConnected) throw e;       // a source is still being copied: show the card, ask again
            rec.sec.setAttribute('data-status', 'fetching');
            fetchCard(rec, e.pending);
            await new Promise(res => setTimeout(res, tries < 5 ? 700 : 2000));
          }
        }
        if (rec.status === 'pending') rec.status = 'ok';
      } catch (e) {
        rec.status = 'error';
        rec.error = (e && e.message) || String(e);
        rec.sec.classList.add('rk-err');
        rec.body.textContent = '';
        rec.body.appendChild(el('div', {class: 'rk-errmsg', 'data-error': '1', text: '\u2716 ' + rec.error}));
      }
      rec.at = Date.now();
      rec.ms = Math.round(performance.now() - t0);
      rec.sec.setAttribute('data-status', rec.status);
      const fromSnap = rec.status !== 'error' && rec.mode.snap > 0 && rec.mode.live === 0;
      rec.from = fromSnap ? 'snapshot' : 'live';
      rec.sec.setAttribute('data-from', rec.from);
      rec.ui.live.textContent = '';
      if (fromSnap) rec.ui.live.append(el('b', {text: 'snapshot'}), when(Date.parse(rec.mode.at) || rec.at));
      else rec.ui.live.append(el('b', {text: rec.status === 'error' ? 'error' : 'live'}), 'fetched ' + when(rec.at));
      if (fromSnap && rec.unavail) setNote(rec, unavailReason(rec.unavail));
      else if (fromSnap && unavail.names.length && blockUses(rec, unavail.names)) setNote(rec, unavail.reasons[unavail.names[0]]);
      const rbtn = rec.sec.querySelector(':scope > .rk-bh [data-refresh]');
      if (rbtn) rbtn.title = 'run this block again' + (fromSnap ? ' (live)' : '') + ' \u00B7 ' + (rec.status === 'error' ? 'failed' : fromSnap ? 'snapshot' : 'fetched') + ' ' + when(fromSnap ? (Date.parse(rec.mode.at) || rec.at) : rec.at);
      settledIds.add(rec.id);
      (waiters[rec.id] || []).splice(0).forEach(f => f(results[rec.id] || null));
      scheduleBind();
      pend(rec.id, false);
      return rec;
    }
    function block(id, meta2, fn) {
      id = String(id);
      if (typeof meta2 === 'function') { fn = meta2; meta2 = {}; }
      meta2 = meta2 || {};
      if (blocks.has(id)) throw new Error("duplicate block id '" + id + "'");
      const ui = decorate(id, meta2, meta2.el);
      const rec = {id, kind: meta2.kind || ui.sec.getAttribute('data-kind') || 'custom', title: meta2.title || ui.sec.getAttribute('data-title') || '', sec: ui.sec, body: ui.body, ui,
        fn, status: 'pending', error: null, at: null, ms: null, dispose: []};
      blocks.set(id, rec);
      ui.rb.addEventListener('click', () => { run(rec, true); });
      rec.done = run(rec);
      return rec;
    }

    // ---- drawing -------------------------------------------------------------------------------------------------------
    function chartSpec(spec2) {
      spec2 = spec2 || {};
      let chart = spec2.chart, columns = spec2.columns;
      if (!chart) {
        chart = {};
        ['title', 'mark', 'encoding', 'layers', 'annotations', 'better', 'facet', 'options'].forEach(k => { if (spec2[k] != null) chart[k] = spec2[k]; });
      }
      if (!columns && spec2.rows) { const t = toRows(spec2.rows); columns = {}; t.cols.forEach(n => { columns[n] = t.rows.map(r => r[n]); }); }
      if (!columns) throw new Error('a chart needs columns {field: [values]} or rows');
      if (!chart.mark && !chart.layers) chart.mark = 'line';
      return {chart, columns};
    }
    function drawChart(host, spec2, rec) {
      if (spec2 instanceof Element) { const j = spec2.getAttribute('data-chart'); host = spec2; spec2 = JSON.parse(j || '{}'); }
      if (!window.AppUIChart) throw new Error('AppUIChart is not loaded (load the chart bundle)');
      if (!AppUIChart.heatmapLib) AppUIChart.heatmapLib = '/appui/lib/plotly/plotly-cartesian-3.3.1.min.js';
      const s = chartSpec(spec2);
      const plot = el('div', {class: 'rk-plot', 'data-chart': rec ? rec.id : '', style: 'height:' + (spec2.height || 340) + 'px'});
      host.appendChild(plot);
      const c = AppUIChart.create({container: plot});
      if (rec) rec.dispose.push(() => { try { c.destroy(); } catch (e) { /* gone */ } });
      const p = c.render(s);
      if (p && p.then) return p.then(() => c);
      return c;
    }
    function drawTable(host, data, o, rec) {
      o = o || {};
      const t = toRows(data);
      const cols = (o.columns && o.columns.length ? o.columns.map(x => typeof x === 'string' ? {id: x, label: x} : {id: x.id || x.field, label: x.label || x.title || x.id || x.field, format: x.format}) : t.cols.map(n => ({id: n, label: n})));
      const rows = t.rows.map((r, i) => {
        const x = {__i: i};
        cols.forEach(c => {
          let v = r[c.id];
          if (c.format) { try { v = EXPR.format(v, c.format); } catch (e) { /* keep the raw value */ } }
          x[c.id] = v && typeof v === 'object' ? JSON.stringify(v) : v;
        });
        return x;
      });
      // opts.wrap: long text cells wrap onto several lines instead of being cut to one (a text-heavy table: messages, notes, SQL)
      const wrap = el('div', {class: 'rk-tbl' + (o.wrap ? ' rk-wrap-cells' : ''), 'data-table': rec ? rec.id : '', style: 'max-height:' + (o.height || 420) + 'px'});
      host.appendChild(wrap);
      host.appendChild(el('div', {class: 'rk-cap', text: rows.length + ' rows' + (data && data.truncated ? ' (truncated)' : '')}));
      if (!rows.length) { wrap.appendChild(el('div', {class: 'rk-empty', text: 'no rows'})); if (rec) rec.status = 'empty'; return null; }
      if (window.AppUIDataTable) {
        const tbl = AppUIDataTable.create({container: wrap, items: rows, getId: r => r.__i, maxRows: Math.max(rows.length, 1), stickyHeader: true,
          columns: cols.map(c => ({id: c.id, label: c.label, sortable: true, filterable: true}))});
        if (rec) rec.dispose.push(() => { try { tbl.destroy(); } catch (e) { /* gone */ } });
        return tbl;
      }
      const tb = el('table', {}, [el('thead', {}, [el('tr', {}, cols.map(c => el('th', {text: c.label})))]), el('tbody', {}, rows.slice(0, 500).map(r => el('tr', {}, cols.map(c => el('td', {text: r[c.id] == null ? '' : String(r[c.id])})))))]);
      wrap.appendChild(tb);
      return null;
    }
    function fmt(v, digits) {
      if (typeof v !== 'number') return v == null ? '\u2014' : String(v);
      return digits != null ? v.toFixed(digits) : v.toLocaleString(undefined, {maximumFractionDigits: 6});
    }
    function drawMetric(host, m, rec) {
      m = m && typeof m === 'object' ? m : {value: m};
      let v = m.value;
      const f = x => m.format ? EXPR.format(x, m.format) : fmt(x, m.digits);
      const kids = [el('div', {class: 'rk-kl', text: m.label || (rec && rec.title) || ''}), el('div', {}, [el('span', {class: 'rk-kv', text: f(v)}), m.unit ? el('span', {class: 'rk-ku', text: m.unit}) : null])];
      if (typeof v === 'number' && typeof m.baseline === 'number') {
        const d = v - m.baseline, pct = m.baseline ? d / Math.abs(m.baseline) * 100 : null;
        const good = m.better === 'higher' ? d > 0 : m.better === 'lower' ? d < 0 : null;
        const flat = d === 0;
        const dd = (d > 0 ? '+' : '') + (m.deltaFormat || m.format ? EXPR.format(d, m.deltaFormat || m.format) : fmt(d, m.digits));
        kids.push(el('div', {class: 'rk-kd ' + (flat || good == null ? 'flat' : good ? 'good' : 'bad'), 'data-good': good == null || flat ? '' : String(good), 'data-trend': flat ? 'flat' : d > 0 ? 'up' : 'down',
          text: (flat ? '\u25AC ' : d > 0 ? '\u25B2 ' : '\u25BC ') + (pct != null ? (d > 0 ? '+' : '') + pct.toFixed(1) + '%' : dd)},
          [el('small', {text: '  ' + (pct != null && (m.format || m.deltaFormat) ? '(' + dd + ') ' : '') + 'vs ' + (m.baselineLabel || 'baseline') + ' ' + f(m.baseline)})]));
      }
      host.appendChild(el('div', {class: 'rk-kpi', 'data-metric': rec ? rec.id : ''}, kids));
    }
    // text that may hold {{M1.value:.1f}}: drawn as a data-tpl element the kit fills once the blocks it names have settled
    function tplNode(tag, cls, text) {
      text = text == null ? '' : String(text);
      return el(tag, text.indexOf('{{') >= 0 ? {class: cls, 'data-tpl': text, text: '\u2026'} : {class: cls, text});
    }
    function drawVerdict(host, v, rec) {
      v = v || {};
      let c = v.confidence, level = '', why = '';
      if (c && typeof c === 'object') { level = String(c.level || ''); why = c.why || ''; } else if (typeof c === 'number') level = c >= 0.8 ? 'high' : c >= 0.5 ? 'medium' : 'low'; else level = String(c || '');
      const ev = el('div', {class: 'rk-ev'}, [el('span', {text: 'evidence: ', style: 'color:var(--text-muted)'})]);
      (v.evidence || []).forEach(id => ev.appendChild(el('a', {href: '#' + id, 'data-ev': id, text: id, onclick(e2) { e2.preventDefault(); api.focus(id); }})));
      host.appendChild(el('div', {class: 'rk-verdict ' + level, 'data-verdict': rec ? rec.id : ''}, [
        v.question ? tplNode('div', 'rk-q', v.question) : null, tplNode('div', 'rk-a', v.answer),
        level ? tplNode('span', 'rk-conf ' + level, level + ' confidence' + (why ? ' - ' + why : '')) : null, (v.evidence || []).length ? ev : null]));
      if (rec) rec.evidence = (v.evidence || []).slice();
    }
    function drawNote(host, n) {
      n = typeof n === 'string' ? {text: n} : (n || {});
      host.appendChild(tplNode('div', 'rk-note ' + (n.level || 'info'), n.text || ''));
    }
    function drawTimeline(host, events, rec) {
      const ul = el('ul', {class: 'rk-tl', 'data-timeline': rec ? rec.id : ''});
      events.forEach(e => {
        ul.appendChild(el('li', {'data-kind': e.kind || ''}, [
          el('span', {class: 'rk-tt', text: String(e.at) + (e.to ? ' \u2192 ' + e.to : '')}),
          el('span', {class: 'rk-tk ' + (e.kind || ''), text: e.kind || 'event'}),
          el('span', {text: e.label || ''}), e.detail ? el('span', {class: 'rk-cap', text: e.detail}) : null]));
      });
      host.appendChild(ul);
    }
    // a chart plan (plotPlan) -> one AppUIChart per panel (small multiples for a facet)
    function drawPlan(host, plan, rec) {
      if (!plan.facet) return drawChart(host, Object.assign({}, plan.panels[0].spec, {height: plan.height}), rec);
      if (plan.legend && plan.legend.items.length) {                            // ONE legend for all panels (the panels draw none)
        const pal = (window.AppUIChart && AppUIChart.palette) || ['#1f77b4'];
        const dom = (plan.panels[0] && plan.panels[0].spec.chart.colorDomain) || plan.legend.items;
        host.appendChild(el('div', {class: 'rk-legend', 'data-legend': rec ? rec.id : '', role: 'list', 'aria-label': 'legend: ' + plan.legend.title},
          [el('span', {class: 'rk-legend-t', text: plan.legend.title + ':'})].concat(plan.legend.items.map(v => el('span', {class: 'rk-legend-i', role: 'listitem'}, [
            el('span', {class: 'rk-legend-sw', style: 'background:' + pal[Math.max(0, dom.indexOf(v)) % pal.length]}), document.createTextNode(v)])))));
      }
      const grid = el('div', {class: 'rk-facets', 'data-facets': rec ? rec.id : ''});
      host.appendChild(grid);
      const LAZY_FROM = 4;                     // panels after the first 4 are drawn when scrolled near (TODO #38: C9-C23 draw 8-10 Plotly panels each)
      const ps = plan.panels.map((p, i) => {
        const draw = cell => drawChart(cell, Object.assign({}, p.spec, {height: p.height}), rec);
        if (i < LAZY_FROM) { const r = drawChart(grid, Object.assign({}, p.spec, {height: p.height}), rec); if (grid.lastChild) grid.lastChild.setAttribute('data-facet', p.facetValue); return r; }
        const cell = el('div', {class: 'rk-facet-lazy', 'data-facet': p.facetValue, style: 'min-height:' + (p.height || 280) + 'px'});
        grid.appendChild(cell);
        api.whenVisible(cell, draw).catch(() => { /* a panel that fails to draw stays empty */ });
        return null;
      });
      if (plan.total > plan.max) host.appendChild(el('div', {class: 'rk-cap', text: 'showing ' + plan.max + ' of ' + plan.total + ' ' + plan.facet + ' values'}));
      return Promise.all(ps);
    }
    function drawTree(host, data) {
      function node(k, v, depth) {
        if (v && typeof v === 'object') {
          const ks = Object.keys(v);
          const d = el('details', {class: 'rk-tree', open: depth < 1}, [el('summary', {text: (k == null ? '' : k + ': ') + (Array.isArray(v) ? '[' + v.length + ']' : '{' + ks.length + '}')})]);
          ks.slice(0, 500).forEach(kk => d.appendChild(node(kk, v[kk], depth + 1)));
          if (ks.length > 500) d.appendChild(el('div', {class: 'rk-cap', text: '\u2026 ' + (ks.length - 500) + ' more'}));
          return d;
        }
        return el('div', {class: 'rk-tree-leaf', text: (k == null ? '' : k + ': ') + (typeof v === 'string' ? v : JSON.stringify(v))});
      }
      host.appendChild(el('div', {'data-tree': '1'}, [node(null, data, 0)]));
    }
    function drawJson(host, data) {
      const s = JSON.stringify(data, null, 2);
      host.appendChild(el('pre', {class: 'rk-sql', 'data-json': '1', text: s == null ? String(data) : s.length > 200000 ? s.slice(0, 200000) + '\n... (' + s.length + ' chars)' : s}));
    }
    // a SOURCE EXCERPT as evidence: {text | content | reply, path?, href?, lines?: [a, b] | from?: 'regex', to?: 'regex', context?, highlight?: ['regex' | n],
    // caption?, max?, wrap?}. The excerpt is picked from the FULL text the block read (no line numbers are stored when from/to are given, so it follows the code).
    function drawCode(host, c) {
      c = c || {};
      const rp = c.reply || {};       // a ranged read (file/vfs.read line_from / line_to): number the lines as the file does
      const ex = codeExcerpt(c.text != null ? c.text : (c.content != null ? c.content : rp.content || ''),
        Object.assign({offset: rp.line_from ? rp.line_from - 1 : 0, fileTotal: rp.lines_total}, c));
      const head = el('div', {class: 'rk-code-h'}, [
        c.href ? el('a', {class: 'rk-code-p', href: c.href, target: '_blank', rel: 'noopener', text: c.path || c.href}) : el('span', {class: 'rk-code-p', text: c.path || ''}),
        el('span', {class: 'rk-code-r', text: ex.lines.length ? 'lines ' + ex.start + '-' + ex.end + ' of ' + ex.total : '(no match)'})]);
      const pre = el('pre', {});
      let last = null;
      ex.lines.forEach(ln => {
        if (last != null && ln.n !== last + 1) pre.appendChild(el('div', {class: 'rk-code-gap', text: '\u22ee'}));
        pre.appendChild(el('div', {class: 'rk-code-l' + (ln.hl ? ' hl' : ''), 'data-line': String(ln.n)}, [el('span', {class: 'rk-code-n', text: String(ln.n)}), document.createTextNode(ln.text || ' ')]));
        last = ln.n;
      });
      host.appendChild(el('div', {class: 'rk-code' + (c.wrap ? ' wrap' : ''), 'data-code': c.path || ''}, [head, c.caption ? tplNode('div', 'rk-code-cap', c.caption) : null, pre]));
      if (!ex.lines.length) throw new Error('code excerpt: ' + (c.from ? "no line matches from '" + c.from + "'" : 'empty text') + (c.path ? ' in ' + c.path : ''));
      return ex;
    }
    async function drawView(host, name, data, o, rec) {
      o = o || {};
      const v = await window.ReportViews.ensure(name);
      if (!v) throw new Error("view '" + name + "' is not available - no app declares it (report_views)");
      const call = o.call || {};
      const m = TOOL_RX.exec(call.tool || '') || [];
      const blockDef = {id: rec ? rec.id : '', title: rec ? rec.title : '', live: {call: {app: m[1], op: m[2], args: call.args || {}}, view: Object.assign({name}, o.view || {}), select: o.select || null, validated: true}};
      const h = v.render(host, data, blockDef, {reply: o.reply || data, snapshot: false, readonly});
      if (h && h.destroy && rec) rec.dispose.push(() => { try { h.destroy(); } catch (e) { /* gone */ } });
      return h;
    }
    // data + a built-in view kind / a registered view name -> drawn into host
    async function drawAs(host, view, data, o, rec) {
      o = o || {};
      if (view === 'chart') {
        const t = toRows(data);
        let ann = o.annotations != null ? o.annotations : (o.options || {}).annotations, events = null;
        const annId = ann && !Array.isArray(ann) && ann.block ? ann.block : typeof ann === 'string' ? ann : null;
        if (annId) { const tl = await whenResult(String(annId)); if (!tl || !tl.events) throw new Error("annotations: '" + annId + "' is not a timeline block of this report"); events = tl.events; }
        return drawPlan(host, plotPlan(t, o, events, o._agg || null), rec);
      }
      if (view === 'table') return drawTable(host, data, o, rec);
      if (view === 'metric') {
        let v = data, row = null;
        if (v && typeof v === 'object') { row = Array.isArray(v) ? v[0] : (Array.isArray(v.rows) && Array.isArray(v.columns) ? toRows(v).rows[0] : v); v = row && typeof row === 'object' ? (o.field ? row[o.field] : row.value !== undefined ? row.value : row[Object.keys(row)[0]]) : row; }
        const m = Object.assign({}, o, {value: v});
        const bl = o.baseline;                                   // a column of the row, a metric block id, or a number
        if (typeof bl === 'string') {
          if (row && typeof row === 'object' && bl in row) m.baseline = row[bl];
          else if (results[bl] && results[bl].value != null) m.baseline = results[bl].value;
          else if (/^[A-Za-z]+\d+$/.test(bl)) { const r2 = await whenResult(bl); m.baseline = r2 ? r2.value : null; }
          else throw new Error("baseline '" + bl + "' is neither a column of the result, a metric block id nor a number");
        }
        return drawMetric(host, m, rec);
      }
      if (view === 'tree') return drawTree(host, data);
      if (view === 'code') {
      const ex = drawCode(host, Object.assign({}, o, {text: typeof data === 'string' ? data : (data && (data.content != null ? data.content : data.text)) || '',
        offset: data && data.line_from ? data.line_from - 1 : (o.offset || 0), fileTotal: data && data.lines_total}));
      if (rec) snapTrimCode(rec.id, ex);
      return ex;
    }
      if (view === 'json' || !view) return drawJson(host, data);
      return drawView(host, view, data, o, rec);
    }
    const draw = {chart: (h, s) => drawChart(h, s, null), table: (h, d, o) => drawTable(h, d, o, null), metric: (h, m) => drawMetric(h, m, null), verdict: (h, v) => drawVerdict(h, v, null),
      note: (h, n) => drawNote(h, n), tree: (h, d) => drawTree(h, d), json: (h, d) => drawJson(h, d), code: (h, c) => drawCode(h, c), as: (h, view, data, o) => drawAs(h, view, data, o, null),
      timeline: (h, events) => drawTimeline(h, events, null),
      plot: (h, data, o, events, aggMeta) => drawPlan(h, plotPlan(toRows(data), o, events, aggMeta), null)};

    // ---- the public helpers (blocks drawn from data) ------------------------------------------------------------------
    const helper = (kind, fn) => (id, a, b) => block(id, {kind, title: (a && a.title) || (b && b.title) || ''}, (host, _t, blk) => fn(host, a, b, blocks.get(String(id)), blk));
    const api = {
      kit: 'AppUIReportKit', title, spec, sources, readonly, base, draw, tool, block,
      chart: helper('chart', (h, s, _o, rec) => drawChart(h, s, rec)),
      table: helper('table', (h, d, o, rec) => drawTable(h, d, o, rec)),
      metric: helper('metric', (h, m, _o, rec) => drawMetric(h, m, rec)),
      verdict: helper('verdict', (h, v, _o, rec) => drawVerdict(h, v, rec)),
      note: helper('note', (h, n) => drawNote(h, n)),
      tree: helper('tree', (h, d) => drawTree(h, d)),
      code: helper('code', (h, c) => drawCode(h, c)),
      view: (id, name, reply, o) => block(id, {kind: (o && o.kind) || 'view', title: (o && o.title) || ''}, (h, _t, _b) => drawView(h, name, reply, o, blocks.get(String(id)))),
      get calls() { return calls.slice(); },
      get results() { return results; },
      publish, whenResult, bind: bindAll, expr: EXPR,
      get blocks() { return Array.from(blocks.keys()); },
      queue() { return {cap: queue.cap, running: queue.running, peak: queue.peak, waiting: queue.waiting.length}; },
      status() { const o = {}; blocks.forEach((b, id) => { o[id] = {status: b.status, kind: b.kind, title: b.title, error: b.error, ms: b.ms, at: b.at}; }); return o; },
      settled() { return st.started && !pending.size; },
      // per-block VIEW STATE (the UE picked in an explorer, a chart option the reader changed): kept per report in localStorage and
      // shareable as ?view.<ID>=<json>; r.viewState("C15").get() -> object | null, .set(obj) (null clears). (TODO #16)
      viewState(id) {
        id = String(id);
        const lsKey = 'appui.reportkit.view:' + (spec || location.pathname);
        const all = () => { try { return JSON.parse(localStorage.getItem(lsKey) || '{}') || {}; } catch (e) { return {}; } };
        return {
          get() {
            const q = qs.get('view.' + id);
            if (q) { try { return JSON.parse(q); } catch (e) { /* not json: ignore */ } }
            const v = all()[id];
            return v === undefined ? null : v;
          },
          set(v) {
            try {
              const a = all();
              if (v == null) delete a[id]; else a[id] = v;
              localStorage.setItem(lsKey, JSON.stringify(a));
            } catch (e) { /* private mode: the state is not kept */ }
          },
          link(v) { const u = new URL(location.href); u.searchParams.set('view.' + id, JSON.stringify(v == null ? this.get() : v)); return u.toString(); },
        };
      },
      // run fn(el) once el is near the viewport (IntersectionObserver, 600 px ahead) - for heavy drawings (many Plotly panels) below the fold.
      // Not awaited by the block (it settles at once); ?nolazy=1 / opts.lazy === false / no IntersectionObserver: runs now. -> Promise of fn's result.
      whenVisible(node, fn, o2) {
        const eager = opts.lazy === false || /^(1|true|yes)$/i.test(qs.get('nolazy') || '') || typeof IntersectionObserver === 'undefined' || !node;
        if (eager) return Promise.resolve().then(() => fn(node));
        return new Promise((resolve, reject) => {
          const io = new IntersectionObserver(es => {
            if (!es.some(e => e.isIntersecting)) return;
            io.disconnect();
            Promise.resolve().then(() => fn(node)).then(resolve, reject);
          }, {rootMargin: ((o2 && o2.margin) || '600px') + ' 0px'});
          io.observe(node);
        });
      },
      watchNow() { return pollSources(); },
      ready: null,
      refresh(id) {                                                            // always LIVE (skips the saved snapshot) and saves the new replies
        if (id) { const b = blocks.get(String(id)); return b ? run(b, true) : Promise.reject(new Error('no block ' + id)); }
        st.liveAll = (st.liveAll || 0) + 1;
        if (snap.banner) snap.banner.style.display = 'none';
        return Promise.all(Array.from(blocks.values()).map(b => run(b, true))).finally(() => { st.liveAll--; });
      },
      snap() { return {use: snap.use, save: snap.save, loaded: snap.loaded, entries: snap.entries.length, saved: snap.saved, pendingSave: snap.fresh.size, error: snap.saveErr, bytes: snap.bytes || 0}; },
      snapFlush, snapStale,
      focus(id) {
        id = String(id || '').replace(/^#/, '');
        const n = id && find(id);
        if (!n) return false;
        n.scrollIntoView({block: 'start'});
        n.classList.remove('rk-flash'); void n.offsetWidth; n.classList.add('rk-flash');
        try { history.replaceState(null, '', '#' + id); } catch (e) { /* embedded */ }
        return true;
      },
      // citations (<cite data-src> / data-cites): [{id, n, src, loc, quote, label, url, doc, block, kind}] in document order
      get cites() { return citeList.map(c => ({id: c.id, n: c.n, src: c.src, loc: c.loc, quote: c.quote, label: c.label, url: c.url, doc: c.doc, block: c.block, kind: c.kind, error: c.error || null,
        scheme: c.scheme || null, status: c.status || null, title: c.title || '', resolved: c.resolved || null, open: c.openKnown ? c.open : null, href: hrefOf(c)})); },
      citeTargets: () => loadCiteTargets() || Promise.resolve(null),                     // resolves when the server's per-scheme targets are applied
      citeFocus(id) {
        const c = citeList.find(x => x.id === String(id));
        if (!c) return false;
        const n = main.querySelector('[data-cite-id="' + c.id + '"]');
        if (!n) return false;
        main.querySelectorAll('.rk-cite-hl').forEach(x => x.classList.remove('rk-cite-hl'));
        n.scrollIntoView({block: 'center'});
        n.classList.add('rk-cite-hl');
        setTimeout(() => n.classList.remove('rk-cite-hl'), 2400);
        return true;
      },
      snapshot() {
        const replies = {};
        calls.forEach(c => { if (c.reply !== undefined && !c.error) replies[keyOf(c.tool, c.args)] = c.reply; });
        return {spec, title, at: new Date().toISOString(), status: api.status(), replies, calls: calls.map(c => ({id: c.id, tool: c.tool, args: c.args, ms: c.ms, rows: c.rows, bytes: c.bytes, error: c.error}))};
      },
      toc: buildToc, tools: () => allowed().then(s => Array.from(s))
    };

    // ---- TOC / deep links / settle -------------------------------------------------------------------------------------
    function scheduleToc() { if (st.tocTimer) return; st.tocTimer = setTimeout(() => { st.tocTimer = null; buildToc(); }, 30); }
    function buildToc() {
      tocEl.textContent = '';
      main.querySelectorAll('[data-id]').forEach(n => {
        const id = n.getAttribute('data-id');
        const hm = HEAD_RX.exec(n.tagName);
        if (hm && !n.querySelector('[data-badge]')) n.appendChild(badge(id));
        const rec = blocks.get(id);
        const ttl = n.getAttribute('data-title') || (hm ? n.textContent.replace(id, '').trim() : '') || (rec && rec.title) || '';
        const a = el('a', {href: '#' + id, 'data-toc': id, class: (hm ? 'rk-sec rk-l' + Math.min(3, Math.max(1, +hm[1])) : '') + (rec && rec.status === 'error' ? ' rk-bad' : ''),
          onclick(e2) { e2.preventDefault(); api.focus(id); }}, [el('i', {text: id}), ttl]);
        tocEl.appendChild(a);
      });
    }
    // ---- 'slowest blocks': per block the time of its calls (this page's live calls, else the saved snapshot's timing of the last live run)
    function timings() {
      const t = {};
      calls.forEach(c => { if (c.id && c.ms != null && c.from !== 'snapshot' && !(c.ms === 0 && c.snapAt)) { const x = t[c.id] || (t[c.id] = {id: c.id, ms: 0, rows: 0, calls: 0, from: 'live'}); x.ms += c.ms; x.rows += c.rows || 0; x.calls++; } });
      Object.keys(snap.cost || {}).forEach(id => { if (!t[id]) t[id] = {id, ms: snap.cost[id], rows: null, calls: null, from: 'snapshot'}; });
      return Object.values(t).sort((a, b) => b.ms - a.ms);
    }
    api.timings = timings;
    function renderTimings() {
      const list = timings();
      let d = document.getElementById('rk-timings');
      if (!list.length) { if (d) d.remove(); return; }
      if (!d) {
        d = el('details', {class: 'rk-timings', id: 'rk-timings'});
        metaLine.insertAdjacentElement('afterend', d);
      }
      const open = d.open;
      d.textContent = '';
      const total = list.reduce((s, x) => s + x.ms, 0);
      d.appendChild(el('summary', {text: 'Slowest blocks (' + list.length + ' timed, ' + (total / 1000).toFixed(1) + ' s of tool time)'}));
      const ol = el('ol', {class: 'rk-timings-list'});
      list.slice(0, 10).forEach(x => {
        const a = el('a', {href: '#', text: x.id, onclick(ev) { ev.preventDefault(); const n = find(x.id); if (n && n.scrollIntoView) n.scrollIntoView({block: 'start'}); }});
        ol.appendChild(el('li', {}, [a, document.createTextNode(' ' + (x.ms / 1000).toFixed(1) + ' s' + (x.rows != null ? ' \u00B7 ' + x.rows + ' rows' : '') +
          (x.from === 'snapshot' ? ' (last live run)' : ''))]));
      });
      d.appendChild(ol);
      d.open = open;
    }
    function onSettled() {
      const n = blocks.size, bad = Array.from(blocks.values()).filter(b => b.status === 'error').length;
      st.settledOnce = true;
      bindAll();
      const sn = Array.from(blocks.values()).filter(b => b.from === 'snapshot'), snAt = sn.map(b => Date.parse(b.mode && b.mode.at) || 0).filter(Boolean);
      metaLine.textContent = n + ' blocks' + (bad ? ', ' + bad + ' failed' : '') + (sn.length ? ' \u00B7 ' + sn.length + ' from the snapshot ' + when(Math.min.apply(null, snAt)) : '') +
        ' \u00B7 data fetched ' + when(Date.now()) + (spec ? ' \u00B7 ' + spec : '');
      renderTimings();
      if (!st.snapChecked && snap.loaded) { st.snapChecked = true; snapStale(); }
      blocks.forEach(b => {                                                      // a verdict's evidence must name real ids
        if (b.evidence) b.body.querySelectorAll('[data-ev]').forEach(a => { if (!find(a.getAttribute('data-ev'))) a.classList.add('rk-missing'); });
      });
      buildToc();
      placeBlockCites();
      st.settledOnce = true;
      if (spec && !snapshot && !opts.embedded && !qs.get('nocov')) {                               // tell the host which tool calls were really made (coverage)
        clearTimeout(st.covTimer);
        st.covTimer = setTimeout(() => {
          post('/v1/apps/analytics/report/coverage_report', {spec, calls: calls.map(c => ({id: c.id, tool: c.tool, args: c.args, ms: c.ms, rows: c.rows, error: c.error}))}).catch(() => {});
        }, 300);
      }
    }
    function declared(n) {
      const id = n.getAttribute('data-id');
      let args = {}, vopts = {};
      let bad = null;
      try { args = JSON.parse(n.getAttribute('data-args') || '{}'); } catch (e) { bad = 'data-args is not valid JSON: ' + e.message; }
      try { vopts = JSON.parse(n.getAttribute('data-opts') || '{}'); } catch (e) { bad = bad || 'data-opts is not valid JSON: ' + e.message; }
      const view = n.getAttribute('data-view') || '', toolName = n.getAttribute('data-tool'), sel = n.getAttribute('data-select') || '';
      const kind = n.getAttribute('data-kind') || ({charts: 'chart', chart: 'chart', table: 'table', metric: 'metric', tree: 'tree'}[view] || 'tool');
      block(id, {kind, title: n.getAttribute('data-title') || '', el: n}, async (host, t, blk) => {
        if (bad) throw new Error(bad);
        const o2 = Object.assign({}, vopts);
        let agg = null, callArgs = args;                                          // a box / ecdf chart asks for its summary in SQL
        if (view === 'chart' && typeof args.sql === 'string' && (agg = aggPlan(o2))) {
          // a LOCAL copy: the declared args stay the block's own SQL, so a Refresh wraps it once again instead of wrapping the wrapper
          const w = aggSql(agg, args.sql, o2);
          callArgs = Object.assign({}, args, {sql: w.sql});
          o2._agg = {plan: agg, xname: w.xname};
        }
        const reply = await t(toolName, callArgs);
        const data = sel ? selectPath(reply, sel) : reply;
        const rec = blocks.get(id);
        publish(id, resultOf(id, data, {view, field: vopts.field}));
        await drawAs(host, view, data, Object.assign({reply, call: {tool: toolName, args: callArgs}, select: sel, title: n.getAttribute('data-title') || ''}, o2), rec);
        if (['', 'chart', 'table', 'metric', 'tree', 'json'].indexOf(view) >= 0 && rowCount(data) === 0 && rec.status === 'pending') blk.empty('the tool returned no rows');
      });
    }
    // declarative blocks that call no tool: a verdict, a note, a timeline (data-verdict / data-note / data-events hold JSON)
    function declaredStatic(n) {
      const id = n.getAttribute('data-id');
      const j = a => { try { return JSON.parse(n.getAttribute(a) || 'null'); } catch (e) { throw new Error(a + ' is not valid JSON: ' + e.message); } };
      const ttl = n.getAttribute('data-title') || '';
      if (n.hasAttribute('data-verdict')) block(id, {kind: 'verdict', title: ttl, el: n}, (host) => { const v = j('data-verdict'); drawVerdict(host, v, blocks.get(id)); });
      else if (n.hasAttribute('data-note')) block(id, {kind: 'note', title: ttl, el: n}, (host) => { drawNote(host, j('data-note')); });
      else if (n.hasAttribute('data-events')) {
        block(id, {kind: 'timeline', title: ttl, el: n}, (host) => {
          const ev = (j('data-events') || []).filter(e => e && e.at != null).map(e => Object.assign({}, e, {kind: e.kind || (e.to != null ? 'window' : 'change')}));
          ev.sort((a, b) => String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : 0);
          drawTimeline(host, ev, blocks.get(id));
          publish(id, {title: ttl, events: ev, rows: ev, count: ev.length, columns: {}});
        });
      }
    }
    // runs of two or more ADJACENT metric blocks become a grid of small cards instead of full-width rows (the page only - the
    // report file is unchanged, so editing a block by id still works); a heading / prose / other block ends a run
    function groupMetrics() {
      const isMetric = n => n && n.nodeType === 1 && n.matches('[data-id][data-kind="metric"],[data-id][data-view="metric"]');
      const seen = new Set();
      main.querySelectorAll('[data-id][data-kind="metric"],[data-id][data-view="metric"]').forEach(first => {
        if (seen.has(first) || first.parentElement?.classList.contains('rk-metric-grid')) return;
        const run = [first];
        let n = first.nextSibling;
        while (n && (isMetric(n) || (n.nodeType === 3 && !n.textContent.trim()) || n.nodeType === 8)) {
          if (isMetric(n)) run.push(n);
          n = n.nextSibling;
        }
        run.forEach(x => seen.add(x));
        if (run.length < 2) return;
        const grid = document.createElement('div');
        grid.className = 'rk-metric-grid';
        first.parentNode.insertBefore(grid, first);
        run.forEach(x => grid.appendChild(x));
      });
    }
    // ---- citations: <cite data-src data-loc data-quote> in prose and data-cites='[{src, loc, quote}]' on a block ---------------------------
    // Numbered CITE-1.. in document order (the server numbers the same elements the same way: framework/report/citations.py), drawn as
    // a small superscript [n] link with a hover card (document, location, quote) that opens the place (the workspace previewer).
    const citeList = [];
    const citeDocs = (() => {
      const o = {}, d = meta.documents || {};
      Object.keys(d).forEach(k => { const v = d[k]; o[k] = typeof v === 'string' ? {url: v, title: ''} : {url: (v && v.url) || '', title: (v && v.title) || ''}; });
      return o;
    })();
    const unq = x => { try { return decodeURIComponent(String(x || '')); } catch (e) { return String(x || ''); } };
    function citeTarget(src) {                                  // the same resolution as citations.resolve_src
      const o = {url: '', doc: '', path: '', name: '', error: null};
      const s = String(src || '').trim();
      if (!s) { o.error = 'empty data-src'; return o; }
      let url = s;
      if (/^doc:/i.test(s)) {
        const h = s.indexOf('#'), key = h < 0 ? s.slice(4) : s.slice(4, h), rest = h < 0 ? '' : s.slice(h + 1);
        const d = citeDocs[key];
        if (!d) { o.error = 'unknown document ' + key; return o; }
        url = (d.url.indexOf('!/') >= 0 || /!$/.test(d.url)) ? d.url.replace(/\/+$/, '').replace(/!$/, '') + '!/' + rest.replace(/^\/+/, '') : d.url + (rest ? '#' + rest : '');
        o.title = d.title;
      }
      o.url = url;
      const i = url.indexOf('!/');
      const docUrl = i >= 0 ? url.slice(0, i) : url.split('#')[0];
      o.doc = docUrl;
      o.path = i >= 0 ? unq(url.slice(i + 2).split('#')[0]).replace(/^\/+|\/+$/g, '') : '';
      o.name = o.title || unq(docUrl).replace(/\/+$/, '').split('/').pop().replace(/\.[A-Za-z0-9]{1,5}$/, '') || unq(docUrl);
      return o;
    }
    function citeHref(url) {                                    // OFFLINE fallback: a vfs url / ws:// uri opens in the workspace previewer; http(s) as it is
      if (/^https?:\/\//i.test(url)) return url;
      return base + '/apps/knowledge/workspace/?vfs=' + encodeURIComponent(url);
    }
    // the href of one cite: the server's rule per scheme (analytics/report.cite_targets, loaded once after the page is built) when it answered,
    // else the raw-uri fallback above (an exported / offline report)
    function hrefOf(c) {
      if (c.openKnown) return c.open ? (/^https?:\/\//i.test(c.open) ? c.open : base + c.open) : '#';
      return c.url ? citeHref(c.url) : '#';
    }
    const STATUS_LABEL = {ok: 'found', not_found: 'not found', unavailable: 'unavailable', unchecked: 'not checked', error: 'unusable'};
    let citesDone = null;
    function loadCiteTargets() {
      if (!citeList.length || !spec || snapshot || citesDone) return citesDone || Promise.resolve(null);
      citesDone = fetch(base + '/v1/apps/analytics/report/cite_targets', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({spec})})
        .then(r => r.json()).then(r => {
          const t = (r && r.targets) || {};
          citeList.forEach(c => {
            const x = t[c.id];
            if (!x) return;
            c.scheme = x.scheme || c.scheme; c.status = x.status; c.title = x.title || ''; c.resolved = x.resolved || null; c.detail = x.detail || ''; c.open = x.open_url || null; c.openKnown = true; c.external = !!x.external;
            main.querySelectorAll('a.rk-cite-a[data-cite-id="' + c.id + '"]').forEach(a => {
              a.setAttribute('href', hrefOf(c));
              a.setAttribute('data-cite-status', c.status || '');
              a.setAttribute('data-cite-scheme', c.scheme || '');
              a.classList.toggle('rk-cite-miss', c.status === 'not_found' || c.status === 'error');
            });
          });
          return t;
        }).catch(() => null);                                   // offline / old host: the fallback links stay
      return citesDone;
    }
    let citeCard = null, citeHide = null;
    function showCiteCard(a) {
      const c = citeList.find(x => x.id === a.getAttribute('data-cite-id'));
      if (!c) return;
      clearTimeout(citeHide);
      if (!citeCard) {
        citeCard = el('div', {class: 'rk-cite-card', role: 'tooltip', id: 'rk-cite-card'});
        citeCard.addEventListener('mouseenter', () => clearTimeout(citeHide));
        citeCard.addEventListener('mouseleave', () => { citeHide = setTimeout(() => { citeCard.style.display = 'none'; }, 180); });
        document.body.appendChild(citeCard);
      }
      citeCard.textContent = '';
      citeCard.setAttribute('data-cite-id', c.id);
      citeCard.append(...[
        el('div', {class: 'cc-doc', text: c.error ? 'unusable citation' : c.name || c.src}),
        c.loc ? el('div', {class: 'cc-loc', text: c.loc}) : null,
        c.error ? el('div', {class: 'rk-errmsg', text: c.error}) : null,
        c.status ? el('div', {class: 'cc-status cc-' + c.status, text: (c.scheme ? c.scheme + ' \u00B7 ' : '') + (STATUS_LABEL[c.status] || c.status) + (c.title && c.title !== c.name ? ' \u00B7 ' + c.title : '')}) : null,
        c.detail ? el('div', {class: 'cc-detail', 'data-cite-detail': c.id, text: c.detail}) : null,
        c.quote ? el('blockquote', {text: '\u201C' + c.quote + '\u201D'}) : null,
        c.path ? el('div', {class: 'cc-path', text: c.path}) : null,
        el('div', {}, [el('span', {class: 'cc-id', text: c.id}), c.url ? el('span', {text: ' \u00B7 '}) : null,
          c.url && hrefOf(c) !== '#' ? el('a', {href: hrefOf(c), target: '_blank', rel: 'noopener', text: 'Open \u2197', 'data-cite-open': c.id}) : null])].filter(Boolean));
      citeCard.style.display = 'block';
      const r = a.getBoundingClientRect(), w = citeCard.offsetWidth, h = citeCard.offsetHeight;
      const vw2 = window.innerWidth || document.documentElement.clientWidth, vh = window.innerHeight || document.documentElement.clientHeight;
      citeCard.style.left = Math.max(6, Math.min(vw2 - w - 6, r.left)) + 'px';
      citeCard.style.top = (r.bottom + 6 + h > vh ? Math.max(6, r.top - h - 6) : r.bottom + 6) + 'px';
    }
    function setupCites() {
      const nodes = main.querySelectorAll('cite[data-src],[data-cites]');
      if (!nodes.length) return;
      const entry = (node, kind, e) => {
        const t = citeTarget(e.src), n = citeList.length + 1;
        const c = {id: 'CITE-' + n, n, kind, src: String(e.src || ''), loc: String(e.loc || ''), quote: String(e.quote || ''), label: String(e.label || ''), url: t.url, doc: t.doc,
          path: t.path, name: t.name, error: t.error, block: (node.closest && node.closest('[data-id]') ? node.closest('[data-id]').getAttribute('data-id') : null)};
        citeList.push(c);
        return c;
      };
      nodes.forEach(node => {
        if (node.tagName === 'CITE' && node.hasAttribute('data-src')) {
          const c = entry(node, 'inline', {src: node.getAttribute('data-src'), loc: node.getAttribute('data-loc'), quote: node.getAttribute('data-quote'), label: node.textContent.trim()});
          node.classList.add('rk-cite');
          node.setAttribute('data-cite-id', c.id);
          node.setAttribute('data-label', c.label);
          node.textContent = '';
          node.appendChild(el('a', {class: 'rk-cite-a' + (c.error ? ' rk-cite-miss' : ''), href: hrefOf(c), target: '_blank', rel: 'noopener', 'data-cite-id': c.id,
            'aria-label': 'citation ' + c.n + (c.label ? ': ' + c.label : ''), text: '[' + c.n + ']'}));
        }
        if (node.hasAttribute('data-cites')) {
          let list = null;
          try { list = JSON.parse(node.getAttribute('data-cites') || 'null'); } catch (e) { list = null; }
          if (list && !Array.isArray(list)) list = [list];
          const ids = (list || []).filter(x => x && typeof x === 'object').map(x => entry(node, 'block', x).id);
          node.setAttribute('data-cite-ids', ids.join(' '));
        }
      });
      const over = ev => { const a = ev.target.closest && ev.target.closest('.rk-cite-a[data-cite-id]'); if (a) showCiteCard(a); };
      const out = ev => { if (ev.target.closest && ev.target.closest('.rk-cite-a[data-cite-id]')) { clearTimeout(citeHide); citeHide = setTimeout(() => { if (citeCard) citeCard.style.display = 'none'; }, 200); } };
      main.addEventListener('mouseover', over); main.addEventListener('focusin', over);
      main.addEventListener('mouseout', out); main.addEventListener('focusout', out);
      document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && citeCard) citeCard.style.display = 'none'; });
    }
    // block-level cites: a row of [n] chips in the block's header (or at the end of a heading / plain element); idempotent
    function placeBlockCites() {
      main.querySelectorAll('[data-cite-ids]').forEach(node => {
        node.querySelectorAll(':scope > .rk-cites, :scope > .rk-bh > .rk-cites').forEach(x => x.remove());
        const ids = (node.getAttribute('data-cite-ids') || '').split(' ').filter(Boolean);
        if (!ids.length) return;
        const row = el('span', {class: 'rk-cites'});
        ids.forEach(id => {
          const c = citeList.find(x => x.id === id);
          if (c) row.appendChild(el('a', {class: 'rk-cite-a' + (c.error ? ' rk-cite-miss' : ''), href: hrefOf(c), target: '_blank', rel: 'noopener', 'data-cite-id': c.id,
            'aria-label': 'citation ' + c.n, text: '[' + c.n + ']'}));
        });
        const bh = node.querySelector(':scope > .rk-bh');
        if (bh) bh.insertBefore(row, bh.querySelector('.rk-live') || null); else node.appendChild(row);
      });
    }
    function autorun() {
      st.autorun = true;
      groupMetrics();
      main.querySelectorAll('[data-verdict][data-id],[data-note][data-id],[data-events][data-id]').forEach(n => { if (!blocks.has(n.getAttribute('data-id'))) declaredStatic(n); });
      main.querySelectorAll('[data-tool][data-id]').forEach(n => { if (!blocks.has(n.getAttribute('data-id'))) declared(n); });
      main.querySelectorAll('[data-tool]:not([data-id])').forEach(n => { n.classList.add('rk-block', 'rk-err'); n.textContent = '\u2716 a block with data-tool needs a data-id'; });
    }
    st.started = false;
    api.ready = new Promise(resolve => {
      setTimeout(() => {                                                          // after the page script registered its custom blocks
        if (snap.use && window.AppUIChart && main.querySelector('[data-view="chart"],[data-view="charts"],[data-kind="chart"]')) {   // the chart library loads WHILE the snapshot is fetched
          try {
            AppUIChart.plotly().catch(() => {});
            if (/["']mark["']\s*:\s*["'](rect|heatmap|box|boxplot|violin)["']/.test(main.innerHTML) && !document.getElementById('rk-heat-preload')) {
              document.head.appendChild(el('link', {id: 'rk-heat-preload', rel: 'preload', as: 'script', href: '/appui/lib/plotly/plotly-cartesian-3.3.1.min.js'}));
            }
          } catch (e) { /* the first chart loads it */ }
        }
        setupCites();
        if (opts.auto !== false) autorun();
        placeBlockCites();
        loadCiteTargets();
        st.started = true;
        buildToc();
        startWatch();
        Promise.all(Array.from(blocks.values()).map(b => b.done)).then(() => { if (!pending.size) onSettled(); resolve(api); });
        if (!blocks.size) { onSettled(); resolve(api); }
        const h = opts.embedded ? '' : (location.hash || '').replace(/^#/, '');
        if (h) setTimeout(() => api.focus(h), 60);
      }, 0);
    });
    if (!opts.embedded) window.addEventListener('hashchange', () => { const h = (location.hash || '').replace(/^#/, ''); if (h) api.focus(h); });
    if (editable && window.AppUIReportEdit) AppUIReportEdit.attach(api, {base, embedded: !!opts.embedded || qs.get('embed') === '1'});
    last = api;
    window.__reportKit = api;
    return api;
  }

  return {init, toRows, selectPath, inferType, views: ReportViewsImpl, expr: EXPR, plotPlan, aggPlan, aggSql, codeExcerpt};
})();
window.AppUIReportKit = AppUIReportKit;
