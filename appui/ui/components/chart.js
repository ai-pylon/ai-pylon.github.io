/* AppUIChart: a chart surface for app pages, drawn with Plotly. Large line/point
 * results use an offline scattergl build and a worker for trace construction.
 *
 * The page hands over a small declarative chart (Vega-Lite style: a mark and an
 * encoding of data columns) plus the data as COLUMNS; the component turns that
 * into Plotly traces, follows the AppUI theme and keeps the plot sized to its
 * container. Plotly (basic build: line / scatter / bar / pie) is vendored at
 * /appui/lib/plotly/ and loaded on first use, so pages need no script tag and
 * no network access.
 *
 * Usage:
 *   const chart = AppUIChart.create({container: el});
 *   chart.render({
 *     chart: {title: 'Throughput', mark: 'line',            // line | point | bar | area | arc
 *             encoding: {x: {field: 't', type: 'temporal', title: 'Time'},
 *                        y: {field: 'mbps', type: 'quantitative', title: 'Mbit/s'},
 *                        color: {field: 'cell', title: 'Cell'}}},   // one series per value
 *     columns: {t: [...], mbps: [...], cell: [...]},
 *   });
 *   chart.clear();   chart.resize();   chart.destroy();
 *
 * `chart.layer: [{mark, encoding}, …]` draws several marks over the same columns.
 * For arc, encoding.theta is the value and encoding.color the label.
 * mark 'rect' = heatmap: x / y categories, encoding.color the cell value (scale.scheme: viridis,
 * blues, …). Needs a heatmap build: set AppUIChart.heatmapLib to its URL (loaded on first use);
 * without it the heatmap is shown as a table.
 * `chart.highlights: [{from, to, label?, color?}]` shades x ranges (time values as the data has them).
 * `chart.annotations: [{from, to?, at?, label?, kind?: window|change|alarm|info, color?}]` marks events on an x axis:
 * a band (from..to) or a vertical line (at / from only), labelled, coloured by kind (test windows, config changes, alarms).
 * `chart.range: {x: [a, b], y: [c, d]}` fixes the axis ranges (small multiples share them).
 * `chart.colorDomain: [values]` pins each colour group to PAL[index] (same colour + order in every small multiple);
 * `chart.stackTotals: true` (with chart.stack) writes each stacked bar's total above it; `chart.legend: false` hides the legend.
 * Annotation labels are auto-placed in rows so nearby labels do not overlap.
 * Report marks (summary rows in, the browser only draws; aggregate on the server):
 *   mark 'delta' - bars of a difference (encoding.y is already the delta); chart.better 'higher'|'lower' colours
 *                  improvements green and regressions red, otherwise positive / negative are two neutral colours.
 *   mark 'box'   - one box per x category from PRECOMPUTED stats: chart.box = {q1, median, q3, lo, hi, mean?, n?} column
 *                  names (encoding.color splits groups side by side). Needs the heatmap-capable build (see above).
 *   mark 'ecdf'  - cumulative distribution: encoding.x the value, encoding.y the share 0..1 (a step line per color).
 * create({container, onZoom}) — onZoom({from, to} | null) when the USER zooms / resets the x axis;
 * chart.setXRange({from, to} | null) sets it from outside (does not call onZoom): link several charts.
 * AppUIChart.plotly() resolves with the Plotly object for anything beyond this.
 * Keep the data small: aggregate on the server and send points, not rows.
 */
const AppUIChart = (() => {
  const LIB = '/appui/lib/plotly/plotly-basic-3.3.1.min.js';
  const MAX_SERIES = 60;
  let worker = null, workerId = 0;
  const pending = new Map();
  function inWorker(message) {
    if (!worker) {
      worker = new Worker('/appui/ui/components/chart-worker.js');
      worker.onmessage = ({data}) => {
        const task = pending.get(data.id); if (!task) return;
        pending.delete(data.id);
        if (data.error) task.reject(new Error(data.error)); else task.resolve(data.value);
      };
      worker.onerror = () => {
        for (const task of pending.values()) task.reject(new Error('chart worker failed'));
        pending.clear(); worker.terminate(); worker = null;
      };
    }
    return new Promise((resolve, reject) => {
      const id = ++workerId; pending.set(id, {resolve, reject}); worker.postMessage({...message, id});
    });
  }
  function request(url, args) {
    if (typeof Worker !== 'undefined') return inWorker({kind: 'request', url, args});
    return fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(args || {})}).then(r => r.json());
  }
  let loading = null;
  function plotly() {
    if (window.Plotly) return Promise.resolve(window.Plotly);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = LIB; s.async = true;
        s.onload = () => window.Plotly ? resolve(window.Plotly) : reject(new Error('Plotly did not load'));
        s.onerror = () => { loading = null; reject(new Error('could not load ' + LIB)); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }
  function markOf(layer, fallback) {
    const m = layer.mark != null ? layer.mark : fallback;
    return typeof m === 'string' ? m : (m && m.type) || 'line';
  }
  // Heatmaps (mark 'rect') need a Plotly build with the heatmap trace; the vendored basic build
  // has none. AppUIChart.heatmapLib is the URL of a heatmap-capable build (plotly-cartesian):
  // a page that draws heatmaps sets it (it is loaded on first use and replaces window.Plotly with
  // the larger build). Without it - or when it cannot be loaded - a heatmap is shown as a table.
  const hasHeatmap = P => { try { return !!(P.PlotSchema && P.PlotSchema.get().traces.heatmap); } catch (e) { return false; } };
  let heatLoading = null;
  const hasGL = P => { try { return !!P.PlotSchema.get().traces.scattergl; } catch (_e) { return false; } };
  let glLoading = null;
  function glPlotly() {
    return plotly().then(P => {
      if (hasGL(P)) return P;
      if (!glLoading) glLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/dependencies/plotly-webgl/plotly.min.js'; s.async = true;
        s.onload = () => hasGL(window.Plotly) ? resolve(window.Plotly) : reject(new Error('scattergl build did not load'));
        s.onerror = () => { glLoading = null; reject(new Error('could not load scattergl')); };
        document.head.appendChild(s);
      });
      return glLoading;
    });
  }
  function heatmapPlotly() {
    return plotly().then(P => {
      if (hasHeatmap(P)) return P;
      const url = AppUIChart.heatmapLib;
      if (!url) throw new Error('this Plotly build has no heatmap');
      if (!heatLoading) {
        heatLoading = new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = url; s.async = true;
          s.onload = () => window.Plotly && hasHeatmap(window.Plotly) ? resolve(window.Plotly) : reject(new Error('heatmap build did not load'));
          s.onerror = () => { heatLoading = null; reject(new Error('could not load ' + url)); };
          document.head.appendChild(s);
        });
      }
      return heatLoading;
    });
  }
  const isHeat = chart => (chart.layer && chart.layer.length ? chart.layer : [chart])
    .some(l => ['rect', 'heatmap', 'box'].includes(markOf(l, chart.mark)));
  // heatmap as a table (no heatmap build available): rows = y, columns = x, cell = color value
  function heatTable(host, chart, cols) {
    if (markOf(chart, chart.mark) === 'box') return statTable(host, chart, cols);
    const enc = chart.encoding || {}, fx = enc.x && enc.x.field, fy = enc.y && enc.y.field, fc = enc.color && enc.color.field;
    const xs = [...new Set(cols[fx] || [])], ys = [...new Set(cols[fy] || [])], cell = new Map();
    (cols[fx] || []).forEach((x, i) => cell.set(ys.indexOf(cols[fy][i]) + '|' + xs.indexOf(x), (cols[fc] || [])[i]));
    const t = document.createElement('table');
    t.style.cssText = 'border-collapse:collapse;font-size:11px;margin:4px';
    const head = t.createTHead().insertRow();
    head.appendChild(Object.assign(document.createElement('th'), {textContent: (fy || '') + ' \\ ' + (fx || '')}));
    xs.slice(0, 200).forEach(x => head.appendChild(Object.assign(document.createElement('th'), {textContent: String(x)})));
    ys.slice(0, 500).forEach((y, r) => {
      const tr = t.insertRow();
      tr.appendChild(Object.assign(document.createElement('th'), {textContent: String(y)}));
      xs.slice(0, 200).forEach((_, c) => {
        const v = cell.get(r + '|' + c);
        tr.appendChild(Object.assign(document.createElement('td'), {textContent: v == null ? '' : String(v), style: 'padding:1px 5px;border:1px solid rgba(127,127,127,.3);text-align:right'}));
      });
    });
    const box = document.createElement('div');
    box.style.cssText = 'width:100%;height:100%;overflow:auto';
    if (chart.title) box.appendChild(Object.assign(document.createElement('div'), {textContent: chart.title, style: 'font-weight:600;padding:4px 8px'}));
    box.appendChild(t);
    host.replaceChildren(box);
  }
  // box plot without a box-capable build: the summary rows as a table
  function statTable(host, chart, cols) {
    const names = Object.keys(cols), n = names.length ? (cols[names[0]] || []).length : 0;
    const t = document.createElement('table');
    t.style.cssText = 'border-collapse:collapse;font-size:11px;margin:4px';
    const head = t.createTHead().insertRow();
    names.forEach(c => head.appendChild(Object.assign(document.createElement('th'), {textContent: c})));
    for (let i = 0; i < Math.min(n, 500); i++) {
      const tr = t.insertRow();
      names.forEach(c => tr.appendChild(Object.assign(document.createElement('td'), {textContent: cols[c][i] == null ? '' : String(cols[c][i]),
        style: 'padding:1px 5px;border:1px solid rgba(127,127,127,.3);text-align:right'})));
    }
    const box = document.createElement('div');
    box.style.cssText = 'width:100%;height:100%;overflow:auto';
    if (chart.title) box.appendChild(Object.assign(document.createElement('div'), {textContent: chart.title, style: 'font-weight:600;padding:4px 8px'}));
    box.appendChild(t);
    host.replaceChildren(box);
  }
  const GOOD = '#2e7d32', BAD = '#c62828';
  const ANN = {window: {fill: 'rgba(74,86,226,.13)', line: '#4a56e2'}, change: {line: '#e65100'},
    alarm: {fill: 'rgba(198,40,40,.14)', line: '#c62828'}, info: {line: '#777'}};
  const PAL = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'];
  // WebGL (scattergl) above this many points: markers are costly as SVG much earlier than lines (TODO #38)
  const glLimit = mark => (mark === 'point' || mark === 'circle') ? 5000 : 50000;
  const rgba = (hex, a) => 'rgba(' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',') + ',' + a + ')';
  function build(chart, cols, ink, width) {
    const layers = chart.layer && chart.layer.length ? chart.layer : [chart];
    const traces = [];
    const layout = {margin: {l: 64, r: 20, t: chart.title ? 40 : 16, b: 52}, title: {text: chart.title || ''},
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)', font: {color: ink, size: 11},
      showlegend: true, hovermode: 'closest'};
    const grid = 'rgba(127,127,127,.22)';
    layers.forEach(layer => {
      const mark = markOf(layer, chart.mark), enc = layer.encoding || chart.encoding || {};
      const fx = enc.x && enc.x.field, fy = enc.y && enc.y.field, fc = enc.color && enc.color.field;
      const value = (e, v) => e && e.type === 'temporal' && typeof v === 'number'
        ? Number.isFinite(v) ? new Date(v).toISOString().replace('T', ' ').replace('Z', '') : null : v;
      if (mark === 'arc') {
        const ft = enc.theta && enc.theta.field;
        traces.push({type: 'pie', labels: cols[fc] || cols[fx] || [], values: cols[ft] || cols[fy] || []});
        return;
      }
      if (mark === 'rect' || mark === 'heatmap') {
        // a heatmap: x and y are categories (in order of first appearance), color the cell value
        const hx = cols[fx] || [], hy = cols[fy] || [], hz = cols[fc] || [];
        const xi = new Map(), yi = new Map();
        for (let i = 0; i < hx.length; i++) {
          if (!xi.has(hx[i])) xi.set(hx[i], xi.size);
          if (!yi.has(hy[i])) yi.set(hy[i], yi.size);
        }
        const z = Array.from(yi.keys(), () => new Array(xi.size).fill(null));
        for (let i = 0; i < hx.length; i++) z[yi.get(hy[i])][xi.get(hx[i])] = hz[i] == null ? null : hz[i];
        const scheme = enc.color && enc.color.scale && enc.color.scale.scheme;
        const SCALES = {viridis: 'Viridis', blues: 'Blues', reds: 'Reds', greens: 'Greens', inferno: 'Inferno', plasma: 'Plasma',
          magma: 'Magma', turbo: 'Turbo', greys: 'Greys', oranges: 'YlOrRd', purples: 'Purples'};
        traces.push({type: 'heatmap', x: Array.from(xi.keys()), y: Array.from(yi.keys()), z,
          colorscale: SCALES[String(scheme || '').toLowerCase()] || 'Viridis',
          colorbar: {title: {text: (enc.color && (enc.color.title || fc)) || ''}}, hoverongaps: false});
        layout.xaxis = {title: {text: (enc.x && (enc.x.title || fx)) || ''}, type: 'category', gridcolor: grid};
        layout.yaxis = {title: {text: (enc.y && (enc.y.title || fy)) || ''}, type: 'category', gridcolor: grid, automargin: true};
        layout.showlegend = false;
        return;
      }
      if (mark === 'delta') {
        // bars of a difference; the sign (and, with chart.better, good / bad) colours each bar
        const dx = cols[fx] || [], dy = cols[fy] || [], better = chart.better || layer.better;
        const color = dy.map(v => v == null || Number(v) === 0 ? '#999' : !better ? (v > 0 ? '#1f77b4' : '#ff7f0e')
          : ((better === 'higher') === (v > 0) ? GOOD : BAD));
        traces.push({type: 'bar', x: dx.map(v => value(enc.x, v)), y: dy, marker: {color}, name: (enc.y && (enc.y.title || fy)) || 'delta',
          hovertemplate: '%{x}<br>%{y:+,.4~g}<extra></extra>'});
        layout.showlegend = false;
        layout.xaxis = {title: {text: (enc.x && (enc.x.title || fx)) || ''}, gridcolor: grid, zerolinecolor: grid};
        layout.yaxis = {title: {text: (enc.y && (enc.y.title || fy)) || ''}, gridcolor: grid, zeroline: true, zerolinecolor: ink, zerolinewidth: 1.5};
        return;
      }
      if (mark === 'box') {
        // one box per category from precomputed stats (summary rows only)
        const bx = Object.assign({q1: 'q1', median: 'median', q3: 'q3', lo: 'lo', hi: 'hi'}, chart.box || layer.box || {});
        const cx = cols[fx] || [], cg = fc && cols[fc];
        const byGroup = new Map();
        cx.forEach((_, i) => { const g = cg ? String(cg[i]) : ''; if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(i); });
        const pick = (name, idx) => idx.map(i => ((cols[name] || [])[i]));
        for (const [g, idx] of byGroup) {
          const t = {type: 'box', name: g || (enc.x && (enc.x.title || fx)) || '', x: idx.map(i => cx[i]),
            q1: pick(bx.q1, idx), median: pick(bx.median, idx), q3: pick(bx.q3, idx), lowerfence: pick(bx.lo, idx), upperfence: pick(bx.hi, idx)};
          if (bx.mean && cols[bx.mean]) { t.mean = pick(bx.mean, idx); t.boxmean = true; }
          if (bx.n && cols[bx.n]) t.text = pick(bx.n, idx).map(n => 'n=' + n);
          traces.push(t);
        }
        layout.boxmode = 'group';
        layout.xaxis = {title: {text: (enc.x && (enc.x.title || fx)) || ''}, type: 'category', gridcolor: grid};
        layout.yaxis = {title: {text: (enc.y && (enc.y.title || fy)) || ''}, gridcolor: grid, zerolinecolor: grid};
        layout.showlegend = byGroup.size > 1;
        return;
      }
      const xs = cols[fx] || [], ys = cols[fy] || [], n = Math.min(xs.length, ys.length);
      const groups = new Map();
      const bd = chart.band && (mark === 'line' || mark === 'area') && cols[chart.band.lo] && cols[chart.band.hi] ? chart.band : null;
      // opt-in chart.tooltip: [{field, title?, format?}] - extra columns shown in the hover label (one line each), e.g. a configured value
      const tips = (Array.isArray(chart.tooltip) ? chart.tooltip : chart.tooltip ? [chart.tooltip] : [])
        .map(t => typeof t === 'string' ? {field: t} : t).filter(t => t && t.field && cols[t.field]);
      for (let i = 0; i < n; i++) {
        const g = fc && cols[fc] ? String(cols[fc][i]) : '';
        let t = groups.get(g);
        if (!t) groups.set(g, t = {x: [], y: [], lo: [], hi: [], tip: []});
        t.x.push(value(enc.x, xs[i])); t.y.push(value(enc.y, ys[i]));
        if (bd) { t.lo.push(cols[bd.lo][i]); t.hi.push(cols[bd.hi][i]); }
        if (tips.length) t.tip.push(tips.map(tp => { const v = cols[tp.field][i]; return v == null || v === '' ? '' : (tp.title || tp.field) + ': ' + v + (tp.unit ? ' ' + tp.unit : ''); }).filter(Boolean).join('<br>'));
      }
      let k = 0;
      // opt-in chart.colorDomain: [group values] - a group's colour is PAL[its index in the domain], so small multiples that each hold a
      // different subset of the groups still colour the same group alike (and list them in the same order)
      const dom = Array.isArray(chart.colorDomain) ? chart.colorDomain.map(String) : null;
      const domIdx = g => dom ? dom.indexOf(g) : -1;
      const ordered = dom ? Array.from(groups.entries()).sort((a, b) => {
        const ia = domIdx(a[0]), ib = domIdx(b[0]);
        return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
      }) : Array.from(groups.entries());
      for (const [g, d] of ordered) {
        if (k++ >= MAX_SERIES) break;
        const t = {x: d.x, y: d.y, name: layer.seriesLabel ? [g, layer.seriesLabel].filter(Boolean).join(' ') : g || (enc.y && enc.y.title) || fy || ''};
        const fixed = domIdx(g) >= 0 ? PAL[domIdx(g) % PAL.length] : null;
        if (fixed) { t.marker = {color: fixed}; t.line = {color: fixed}; t.legendgroup = g; }
        if (d.tip && d.tip.some(Boolean)) {
          t.text = d.tip;
          t.hovertemplate = (t.name ? '<b>' + String(t.name).replace(/%/g, '%%') + '</b><br>' : '') + '%{x}: %{y:,.4~g}<br>%{text}<extra></extra>';
        }
        if (chart.normalize) {
          let scale = 0;
          for (const y of t.y) if (y != null && Number.isFinite(Number(y))) scale = Math.max(scale, Math.abs(Number(y)));
          if (scale) t.y = t.y.map(y => y == null ? null : Number(y) / scale);
        }
        if (layer.yaxis === 'y2' && !chart.normalize) t.yaxis = 'y2';
        if (bd) {                                  // the band first (hi, then lo filled up to hi), then the line in the same colour
          const oi = (bd.order || []).indexOf(g), color = fixed || PAL[(oi >= 0 ? oi : k - 1) % PAL.length];
          // one filled pair per run of points (a null row ends a segment): 'tonexty' would otherwise fill across the gap
          for (let i = 0; i < d.x.length;) {
            if (d.hi[i] == null || d.lo[i] == null) { i++; continue; }
            let j = i; while (j < d.x.length && d.hi[j] != null && d.lo[j] != null) j++;
            traces.push({type: 'scatter', mode: 'lines', x: d.x.slice(i, j), y: d.hi.slice(i, j), line: {width: 0, color}, legendgroup: g, showlegend: false, hoverinfo: 'skip'});
            traces.push({type: 'scatter', mode: 'lines', x: d.x.slice(i, j), y: d.lo.slice(i, j), line: {width: 0, color}, fill: 'tonexty', fillcolor: rgba(color, 0.2), legendgroup: g, showlegend: false, hoverinfo: 'skip'});
            i = j;
          }
          t.line = {color, width: 2}; t.legendgroup = g;
        }
        if (mark === 'bar') { t.type = 'bar'; if (t.text) t.textposition = 'none'; }     // tooltip text is for the hover only, not written in the bar
        else {
          t.type = n > glLimit(mark) && mark !== 'area' ? 'scattergl' : 'scatter';
          t.mode = mark === 'point' || mark === 'circle' ? 'markers' : 'lines';
          if (mark === 'ecdf') t.line = Object.assign({}, t.line, {shape: 'hv'});
          if (mark === 'area') t.fill = 'tozeroy';
        }
        traces.push(t);
      }
      if (groups.size > MAX_SERIES) layout.title.text = (layout.title.text + '  (first ' + MAX_SERIES + ' of ' + groups.size + ' series)').trim();
      layout.xaxis = {title: {text: (enc.x && (enc.x.title || fx)) || ''}, gridcolor: grid, zerolinecolor: grid};
      const axis = layer.yaxis === 'y2' && !chart.normalize ? 'yaxis2' : 'yaxis';
      layout[axis] = {title: {text: chart.normalize ? 'normalized' : (enc.y && (enc.y.title || fy)) || ''}, gridcolor: grid, zerolinecolor: grid};
      if (axis === 'yaxis2') { Object.assign(layout[axis], {overlaying: 'y', side: 'right'}); layout.margin.r = 64; }
      if (mark === 'ecdf') layout[axis].range = [0, 1.02];
      if (fc && enc.color.title) layout.legend = {title: {text: enc.color.title}};
      if (groups.size <= 1 && layers.length === 1) layout.showlegend = false;
    });
    if (chart.stack && layers.some(l => (l.mark || chart.mark) === 'bar')) {
      layout.barmode = 'stack';                                                // opt-in: color groups stacked into one bar
      if (chart.stackTotals) {                                                 // opt-in: the stack's total written on top of each bar
        const tot = new Map();
        traces.forEach(t => { if (t.type !== 'bar' || t.yaxis === 'y2') return; (t.x || []).forEach((x, i) => { const v = Number((t.y || [])[i]);
          if (Number.isFinite(v)) tot.set(x, (tot.get(x) || 0) + v); }); });
        const fmtT = v => String(Math.abs(v) >= 100 ? Math.round(v) : Math.abs(v) >= 10 ? Number(v.toFixed(1)) : Number(v.toPrecision(2)));
        const notes = layout.annotations || (layout.annotations = []);
        tot.forEach((v, x) => notes.push({x, y: v, xref: 'x', yref: 'y', text: fmtT(v), showarrow: false, yanchor: 'bottom', font: {size: 10}}));
      }
    }
    // opt-in x tick labels (chart.xLabels): {all: true} shows EVERY category (Plotly otherwise drops ticks in narrow panels),
    // angle (deg, default -30 when all), size (px), wrap (chars per line: long labels broken on spaces / ':' with <br>)
    if (chart.xLabels && layout.xaxis) {
      const xl = chart.xLabels, xa = layout.xaxis;
      if (xl.all) { xa.type = xa.type || 'category'; xa.tickmode = 'linear'; xa.dtick = 1; xa.automargin = true; }
      if (xl.angle != null || xl.all) xa.tickangle = xl.angle != null ? Number(xl.angle) : -30;
      if (xl.size) xa.tickfont = {size: Number(xl.size)};
      if (xl.wrap) {
        const w = Math.max(4, Number(xl.wrap) || 12);
        const wrap = s => { s = String(s); if (s.length <= w) return s; const out = []; let line = '';
          s.split(/(?<=[\s:\/])/).forEach(p => { if ((line + p).length > w && line) { out.push(line.trim()); line = p; } else line += p; });
          if (line.trim()) out.push(line.trim()); return out.join('<br>'); };
        traces.forEach(t => { if (Array.isArray(t.x) && t.x.some(v => typeof v === 'string')) { t.customdata = t.x.slice(); t.x = t.x.map(v => typeof v === 'string' ? wrap(v) : v); } });
      }
      layout.margin.b = Math.max(layout.margin.b, xl.bottom ? Number(xl.bottom) : 70);
    }
    const e0 = (layers[0].encoding || chart.encoding || {}).x || {};
    const tv = v => e0.type === 'temporal' && typeof v === 'number' ? new Date(v) : v;
    const hl = Array.isArray(chart.highlights) ? chart.highlights : [];
    const labels = [];                     // every x-anchored label (highlights + annotations): placed together below
    if (hl.length) {
      // shaded time ranges (e.g. the part of a timeline the global filters exclude)
      layout.shapes = hl.map(h => ({type: 'rect', xref: 'x', yref: 'paper', x0: tv(h.from), x1: tv(h.to), y0: 0, y1: 1,
        fillcolor: h.color || 'rgba(150,150,150,.28)', line: {width: 0}, layer: 'below'}));
      hl.filter(h => h.label).forEach(h => labels.push({x: tv(h.from), note: {xref: 'x', yref: 'paper', x: tv(h.from), y: 1, text: h.label,
        showarrow: false, xanchor: 'left', yanchor: 'top', font: {size: 10}}}));
    }
    const an = Array.isArray(chart.annotations) ? chart.annotations : [];
    if (an.length) {
      // events on the x axis: a band (from..to) or a line (at), labelled, coloured by kind
      const shapes = layout.shapes || (layout.shapes = []);
      an.forEach(a => {
        const k = ANN[a.kind] || ANN.window, from = tv(a.from != null ? a.from : a.at), to = a.to != null ? tv(a.to) : null;
        if (from == null) return;
        const col = a.color || k.line;
        if (to != null) shapes.push({type: 'rect', xref: 'x', yref: 'paper', x0: from, x1: to, y0: 0, y1: 1,
          fillcolor: a.color || k.fill || 'rgba(150,150,150,.2)', opacity: a.color ? 0.2 : 1, line: {width: 0}, layer: 'below'});
        else shapes.push({type: 'line', xref: 'x', yref: 'paper', x0: from, x1: from, y0: 0, y1: 1,
          line: {color: col, width: 1.5, dash: a.kind === 'change' ? 'dash' : a.kind === 'alarm' ? 'dot' : 'solid'}});
        if (a.label) labels.push({x: from, to, note: {xref: 'x', yref: 'paper', x: from, y: 1, text: a.label, showarrow: false,
          xanchor: 'left', yanchor: 'top', font: {size: 10, color: col}, bgcolor: 'rgba(255,255,255,.6)'}});
      });
    }
    if (labels.length) {
      // auto-placement: in x order, each label goes on the first row (from the top) where it does not overlap the previous label of that
      // row - its width estimated from the text (~6 px per char) against the plot width in px and the x span of the data - so labels of
      // near bands stack instead of running into each other
      const num = v => v instanceof Date ? v.getTime() : typeof v === 'number' ? v : (Date.parse(String(v).replace(' ', 'T')) || Number(v));
      const xsAll = [];
      traces.forEach(t => (t.x || []).forEach(v => { const n2 = num(v); if (Number.isFinite(n2)) xsAll.push(n2); }));
      labels.forEach(l => [l.x, l.to].forEach(v => { if (v != null) { const n2 = num(v); if (Number.isFinite(n2)) xsAll.push(n2); } }));
      let lo = xsAll.length ? Math.min(...xsAll) : 0, hi = xsAll.length ? Math.max(...xsAll) : 1;
      if (chart.range && Array.isArray(chart.range.x)) { const a = num(tv(chart.range.x[0])), b = num(tv(chart.range.x[1])); if (Number.isFinite(a) && Number.isFinite(b)) { lo = a; hi = b; } }
      const plotPx = Math.max(120, (width || 600) - layout.margin.l - layout.margin.r);
      const perPx = (hi - lo || 1) / plotPx;
      const rowEnd = [];
      labels.map((l, i) => ({l, i, x: num(l.x)})).sort((p, q) => (p.x || 0) - (q.x || 0)).forEach(p => {
        const wd = (String(p.l.note.text).length * 6 + 10) * perPx;
        let x0 = p.x;
        if (Number.isFinite(p.x) && p.x + wd > hi) {            // would run past the right edge: end the label at its band's end (or the edge)
          const end = p.l.to != null && Number.isFinite(num(p.l.to)) ? Math.min(num(p.l.to), hi) : hi;
          p.l.note.xanchor = 'right'; p.l.note.x = p.l.to != null && num(p.l.to) <= hi ? p.l.to : tv(hi);
          x0 = end - wd;
        }
        let r = 0;
        while (r < rowEnd.length && Number.isFinite(x0) && x0 < rowEnd[r]) r++;
        rowEnd[r] = (Number.isFinite(x0) ? x0 : 0) + wd;
        p.l.note.y = 1 - r * 0.08;
      });
      layout.annotations = (layout.annotations || []).concat(labels.map(l => l.note));
    }
    const rg = chart.range;
    if (rg && typeof rg === 'object') {
      const catX = layout.xaxis && layout.xaxis.type === 'category';
      if (Array.isArray(rg.x) && layout.xaxis && !catX) layout.xaxis.range = rg.x.map(tv);
      if (Array.isArray(rg.y) && layout.yaxis) layout.yaxis.range = rg.y;
    }
    if (chart.legend === false) layout.showlegend = false;                    // opt-in: no legend (a host draws one shared legend for small multiples)
    return {traces, layout};
  }

  function create(opts = {}) {
    const container = typeof opts.container === 'string' ? document.querySelector(opts.container) : opts.container;
    if (!container) throw new Error('AppUIChart: container required');
    const host = document.createElement('div');
    host.className = 'appui-chart';
    host.style.cssText = 'width:100%;height:100%;min-height:0;overflow:hidden;position:relative';
    container.replaceChildren(host);
    let destroyed = false, drawn = false, token = 0, frame = 0, w = -1, h = -1, asTable = false, listening = false, quiet = false;
    const size = () => ({width: Math.max(50, host.clientWidth), height: Math.max(50, host.clientHeight)});
    function resize() {
      if (destroyed || !drawn || !window.Plotly) return;
      const s = size(), drawnAs = host._fullLayout;      // what Plotly actually drew, when known
      const cw = drawnAs ? drawnAs.width : w, ch = drawnAs ? drawnAs.height : h;
      if (s.width === cw && s.height === ch) return;
      w = s.width; h = s.height;
      window.Plotly.relayout(host, s);
    }
    // next frame, and only on a real size change (never resize inside the observer callback)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      cancelAnimationFrame(frame); frame = requestAnimationFrame(resize);
    }) : null;
    if (ro) ro.observe(host);
    let lastInput = null, api = null;
    function render(input = {}) {
      const mine = ++token;
      lastInput = input;
      const def = input.chart || {};
      const heat = isHeat(def);
      const layers = def.layer && def.layer.length ? def.layer : [def];
      const large = layers.some(layer => {
        const enc = layer.encoding || def.encoding || {};
        const mk = markOf(layer, def.mark);
        return /^(line|point|circle)$/.test(mk) && ((input.columns || {})[enc.x && enc.x.field] || []).length > glLimit(mk);
      });
      return (large ? glPlotly() : heat ? heatmapPlotly().catch(() => null) : plotly()).then(async Plotly => {
        if (destroyed || mine !== token) return;
        if (!Plotly) {                         // a heatmap with no heatmap build: a table
          if (drawn && window.Plotly) window.Plotly.purge(host);
          drawn = false; asTable = true;
          return heatTable(host, def, input.columns || {});
        }
        if (asTable) { host.replaceChildren(); asTable = false; }
        const ink = getComputedStyle(host).color || '#444';
        const p = large && typeof Worker !== 'undefined'
          ? await inWorker({kind: 'build', chart: def, columns: input.columns || {}, ink})
          : build(def, input.columns || {}, ink, size().width);
        if (destroyed || mine !== token) return;
        const s = size(); w = s.width; h = s.height;
        Object.assign(p.layout, s, input.layout || {});
        drawn = true;
        // the container may have changed size while Plotly was drawing (a sibling
        // chart was added): compare again once the draw has finished
        // opts.config / input.config: extra Plotly config (e.g. modeBarButtonsToAdd) at the FIRST draw - a page that adds
        // toolbar buttons does not draw the chart a second time (features.config)
        const cfg = Object.assign({}, opts.config || {}, input.config || {}, {responsive: false, displaylogo: false});
        if (opts.tools) cfg.modeBarButtonsToAdd = (cfg.modeBarButtonsToAdd || []).concat(toolButtons());
        return Promise.resolve(Plotly.react(host, p.traces, p.layout, cfg))
          .then(() => {
            if (!listening && typeof host.on === 'function') { listening = true; host.on('plotly_relayout', relayout); }
            if (!destroyed && mine === token) resize();
          });
      });
    }
    // a zoom the USER made on the x axis (not one set with setXRange) -> opts.onZoom({from, to} | null)
    function relayout(ev) {
      if (quiet || !opts.onZoom || !ev) return;
      if (ev['xaxis.autorange'] || ev['xaxis.range'] === null) return opts.onZoom(null);
      const a = ev['xaxis.range[0]'], b = ev['xaxis.range[1]'];
      if (a != null && b != null) return opts.onZoom({from: a, to: b});
      if (Array.isArray(ev['xaxis.range'])) opts.onZoom({from: ev['xaxis.range'][0], to: ev['xaxis.range'][1]});
    }
    function setXRange(range) {
      if (destroyed || !drawn || !window.Plotly || asTable) return Promise.resolve();
      quiet = true;
      const done = () => { quiet = false; };
      const r = range ? window.Plotly.relayout(host, {'xaxis.range': [range.from, range.to]})
                      : window.Plotly.relayout(host, {'xaxis.autorange': true});
      return Promise.resolve(r).then(done, done);
    }
    // opts.tools (CHARTS-06): copy-to-clipboard (PNG) and open-in-a-dialog buttons in the chart toolbar, for
    // every page; opts.tools === 'copy': the copy button only (the dialog's own chart)
    function toolButtons() {
      const b = [{name: 'Copy the chart to the clipboard (PNG)', icon: {svg: ICON_COPY}, click: () => copyPng(api, opts.name)}];
      if (opts.tools !== 'copy' && window.AppUIDialog) b.push({name: 'Open the chart in a dialog', icon: {svg: ICON_FOCUS}, click: focus});
      return b;
    }
    function focus() {
      if (!lastInput) return;
      const box = document.createElement('div');
      box.style.cssText = 'width:min(1200px,90vw);height:min(640px,68vh)';
      let big = null;
      const title = (lastInput.chart && lastInput.chart.title) || opts.name || 'Chart';
      window.AppUIDialog.show({title, width: 'min(1260px, 96vw)', body: box,
        buttons: [{text: 'Copy to clipboard', action: () => { if (big) copyPng(big, opts.name); return false; }}, {text: 'Close', primary: true}],
        onClose: () => { if (big) big.destroy(); }});
      setTimeout(() => { big = create({container: box, tools: 'copy', name: opts.name}); big.render(Object.assign({}, lastInput, {layout: undefined})); });
    }
    api = {
      element: host, render, resize, setXRange,
      clear() { token++; if (drawn && window.Plotly) window.Plotly.purge(host); drawn = false; },
      // the drawn chart as a PNG data URL (rejects when nothing is drawn / a table is shown instead)
      png(scale = 2) {
        if (destroyed || !drawn || asTable || !window.Plotly || !window.Plotly.toImage) return Promise.reject(new Error('nothing drawn to export'));
        return Promise.resolve(window.Plotly.toImage(host, {format: 'png', width: Math.max(50, host.clientWidth), height: Math.max(50, host.clientHeight), scale}));
      },
      destroy() {
        destroyed = true; token++; cancelAnimationFrame(frame);
        if (ro) ro.disconnect();
        if (drawn && window.Plotly) window.Plotly.purge(host);
        host.remove();
      },
    };
    return api;
  }
  const ICON_COPY = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>';
  const ICON_FOCUS = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M21 11V3h-8l3.29 3.29-10 10L3 13v8h8l-3.29-3.29 10-10z"/></svg>';
  function note(t) { try { window.AppUI && window.AppUI.setStatus(t); } catch (e) { /* optional */ } }
  // the chart as PNG on the clipboard; a page that may not write images (http, an old browser) downloads it instead
  function copyPng(chart, name) {
    const file = String(name || 'chart').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'chart';
    return chart.png(2).then(url => {
      const dl = why => { const a = document.createElement('a'); a.href = url; a.download = file + '.png'; document.body.appendChild(a); a.click(); a.remove(); note('chart downloaded as ' + file + '.png (' + why + ')'); };
      if (!navigator.clipboard || !window.ClipboardItem || !window.isSecureContext) return dl('this page cannot write images to the clipboard');
      return fetch(url).then(r => r.blob()).then(b => navigator.clipboard.write([new ClipboardItem({'image/png': b})]))
        .then(() => note('chart copied to the clipboard'), e => dl('clipboard: ' + ((e && e.message) || e)));
    }, e => note('nothing to copy: ' + ((e && e.message) || e)));
  }
  return {create, plotly, build, request, heatmapLib: null, palette: PAL.slice(), features: {config: true, tools: true}};
})();
window.AppUIChart = AppUIChart;
