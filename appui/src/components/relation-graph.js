/** Interactive relation graph: one FOCUS box in the centre that the user grows in four
 *  directions (top / bottom / left / right), each direction meaning whatever the host says
 *  (e.g. MOM: top = parents, bottom = children, left = referenced by, right = references).
 *  Pure SVG, no dependency beyond AppUIGraphNode (the accessible node activation).
 *
 *  The host owns the DATA: it answers onExpand(node, dir) with neighbour items; the component
 *  owns layout (a grid grown outward from the focus, collision-free), pan / zoom, expand
 *  handles, collapse, per-box attribute lists and the double-click "make this the focus".
 *
 *    const g = AppUIRelationGraph.create({container, onExpand, onFocus, onAttrs, onChange});
 *    g.setFocus({id, label, sub, counts: {top: 1, right: 3}});
 *    g.expand(id, 'right', [{id, label, edge: {label: 'cellRef', dashed: true}}]);
 *
 *  An item is {id, label, sub?, attrs?, counts?, edge?}. edge = {label?, dashed?, diamond?,
 *  reverse?, list?}: the edge runs from the expanded node to the item (arrow at the item) or,
 *  with reverse, from the item to the expanded node; diamond draws a containment diamond at
 *  its source end. Nodes are unique by id: an item that is already drawn only gains the edge.
 *
 *  Export: g.toSvg() -> {svg, width, height} (a standalone SVG of the content, computed styles inlined), g.toPng({scale}) -> Promise<Blob>,
 *  g.download('svg' | 'png', name); create({exportButtons: true, exportName}) adds SVG / PNG buttons to the zoom controls.
 */
const AppUIRelationGraph = (function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const DIRS = ['top', 'bottom', 'left', 'right'];
  const STEP = { right: [1, 0], left: [-1, 0], bottom: [0, 1], top: [0, -1] };
  const GAP_X = 120, GAP_Y = 64, MAX_ATTRS = 14, MIN_K = 0.15, MAX_K = 2.5;
  const DEFAULT_DIRS = {
    top: { label: 'top' }, bottom: { label: 'bottom' }, left: { label: 'left' }, right: { label: 'right' }
  };
  let seq = 0, styled = false, measureCtx = null;

  function injectStyles() {
    if (styled || !document.head) return;
    styled = true;
    const st = document.createElement('style');
    st.id = 'appui-relation-graph-css';
    st.textContent = [
      '.rg-root{position:relative;width:100%;height:100%;min-height:200px;overflow:hidden;',
      ' background:var(--rg-bg,var(--bg-primary,transparent));color:var(--text-primary,#e6edf3);}',
      '.rg-svg{width:100%;height:100%;display:block;cursor:grab;touch-action:none;user-select:none;}',
      '.rg-svg.rg-panning{cursor:grabbing;}',
      '.rg-box{fill:var(--bg-elevated,#22272e);stroke:var(--border,#5a6572);stroke-width:1.2;}',
      '.rg-node{cursor:pointer;outline:none;}',
      '.rg-node:hover .rg-box,.rg-node:focus-visible .rg-box{stroke:var(--accent,#2f81f7);}',
      '.rg-focus .rg-box{stroke:var(--accent,#2f81f7);stroke-width:2.4;fill:var(--rg-focus-bg,rgba(47,129,247,.14));}',
      '.rg-sel .rg-box{stroke:var(--accent,#2f81f7);stroke-dasharray:5 3;}',
      '.rg-hl .rg-box{stroke:#e0a030;stroke-width:2.4;}',
      '.rg-title{font:600 13px system-ui,sans-serif;fill:var(--text-primary,#e6edf3);pointer-events:none;}',
      '.rg-sub{font:10.5px system-ui,sans-serif;fill:var(--muted,#9da7b3);pointer-events:none;}',
      '.rg-attr{font:11px ui-monospace,Consolas,monospace;fill:var(--text-secondary,#c4ccd4);pointer-events:none;}',
      '.rg-attr-ref{fill:var(--accent,#2f81f7);}',
      '.rg-attr-key{font-weight:700;}',
      '.rg-attr-sep{stroke:var(--border,#5a6572);stroke-width:1;opacity:.6;}',
      '.rg-abtn{cursor:pointer;}',
      '.rg-abtn rect{fill:transparent;stroke:var(--border,#5a6572);stroke-width:1;}',
      '.rg-abtn text{font:11px system-ui,sans-serif;fill:var(--muted,#9da7b3);pointer-events:none;}',
      '.rg-abtn.on rect{fill:var(--accent,#2f81f7);stroke:var(--accent,#2f81f7);}',
      '.rg-abtn.on text{fill:#fff;}',
      '.rg-edge{fill:none;stroke:var(--rg-edge,#8b98a8);stroke-width:1.5;}',
      '.rg-edge.dashed{stroke-dasharray:6 4;stroke:var(--rg-ref,#58a6ff);}',
      '.rg-edge.hl{stroke:#e0a030;stroke-width:2.4;}',
      '.rg-arrow{fill:var(--rg-ref,#58a6ff);}',
      '.rg-diamond{fill:var(--bg-elevated,#22272e);stroke:var(--rg-edge,#8b98a8);stroke-width:1.3;}',
      '.rg-elabel-bg{fill:var(--rg-bg,var(--bg-primary,#1b1f24));opacity:.92;}',
      '.rg-elabel{font:11px ui-monospace,Consolas,monospace;fill:var(--text-secondary,#c4ccd4);text-anchor:middle;pointer-events:none;}',
      '.rg-handle{cursor:pointer;opacity:.62;outline:none;}',
      '.rg-handle:hover,.rg-handle:focus-visible,.rg-handle.open{opacity:1;}',
      '.rg-handle rect{fill:var(--bg-elevated,#22272e);stroke:var(--accent,#2f81f7);stroke-width:1.2;}',
      '.rg-handle.open rect{fill:var(--accent,#2f81f7);}',
      '.rg-handle.open text{fill:#fff;}',
      '.rg-handle.busy{opacity:1;}',
      '.rg-handle text{font:600 10.5px system-ui,sans-serif;fill:var(--accent,#2f81f7);text-anchor:middle;pointer-events:none;}',
      '.rg-ctl{position:absolute;right:10px;top:10px;display:flex;gap:4px;}',
      '.rg-ctl button{font:13px system-ui,sans-serif;min-width:28px;height:26px;border-radius:6px;cursor:pointer;',
      ' border:1px solid var(--border,#5a6572);background:var(--bg-elevated,#22272e);color:var(--text-primary,#e6edf3);}',
      '.rg-ctl button:hover{border-color:var(--accent,#2f81f7);}',
      '.rg-hint{position:absolute;left:10px;bottom:8px;font:11px system-ui,sans-serif;color:var(--muted,#9da7b3);pointer-events:none;}',
      '.rg-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;',
      ' font:13px system-ui,sans-serif;color:var(--muted,#9da7b3);pointer-events:none;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function textWidth(text, font) {
    if (!measureCtx) {
      const c = document.createElement('canvas');
      measureCtx = c.getContext && c.getContext('2d');
    }
    if (measureCtx) {
      measureCtx.font = font;
      return measureCtx.measureText(text).width;
    }
    return String(text).length * 7;
  }

  function create(options = {}) {
    injectStyles();
    const uid = 'rg' + (++seq);
    const dirsCfg = Object.assign({}, DEFAULT_DIRS, options.directions || {});
    const nodes = new Map();      // id -> node
    const edges = new Map();      // key -> edge
    const expansions = new Map(); // "id|dir" -> {id, dir, ids:[], edgeKeys:[]}
    const occupied = new Map();   // "gx,gy" -> id
    let focusId = null, selected = null, highlighted = new Set();
    let view = { k: 1, tx: 0, ty: 0 };
    let needsFit = false, destroyed = false, binding = null;
    const cleanups = [];

    const container = options.container;
    const root = document.createElement('div');
    root.className = 'rg-root';
    if (options.height) root.style.height = typeof options.height === 'number' ? options.height + 'px' : options.height;
    const svgEl = el('svg', { class: 'rg-svg', role: 'group', 'aria-label': options.label || 'Relation graph' });
    const defs = el('defs', null, svgEl);
    function marker(id, cls, d) {
      const m = el('marker', { id: uid + id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 9, markerHeight: 9, orient: 'auto-start-reverse' }, defs);
      el('path', { d, class: cls }, m);
    }
    marker('-arrow', 'rg-arrow', 'M0,0 L10,5 L0,10 z');
    const viewport = el('g', { class: 'rg-viewport' }, svgEl);
    const gEdges = el('g', { class: 'rg-edges' }, viewport);
    const gNodes = el('g', { class: 'rg-nodes' }, viewport);
    const gHandles = el('g', { class: 'rg-handles' }, viewport);
    root.appendChild(svgEl);
    const ctl = document.createElement('div');
    ctl.className = 'rg-ctl';
    [['+', 'Zoom in', () => zoomBy(1.25)], ['\u2212', 'Zoom out', () => zoomBy(0.8)], ['\u2922', 'Fit to view', () => fit()]].forEach(([t, title, fn]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = t; b.title = title; b.setAttribute('aria-label', title);
      b.addEventListener('click', fn);
      ctl.appendChild(b);
    });
    root.appendChild(ctl);
    const hint = document.createElement('div');
    hint.className = 'rg-hint';
    hint.textContent = options.hint || 'Drag to pan \u00b7 wheel to zoom \u00b7 double-click a box to centre it';
    root.appendChild(hint);
    const empty = document.createElement('div');
    empty.className = 'rg-empty';
    empty.textContent = options.emptyText || 'Nothing to show.';
    root.appendChild(empty);
    container.appendChild(root);

    // ------------------------------------------------------------ model --
    function newNode(item) {
      const n = {
        id: String(item.id), label: String(item.label != null ? item.label : item.id), sub: item.sub || '',
        attrs: Array.isArray(item.attrs) ? item.attrs : null, showAttrs: false,
        counts: Object.assign({}, item.counts || {}), owners: new Set(), gx: 0, gy: 0, x: 0, y: 0, w: 0, h: 0,
        busy: {}, data: item.data
      };
      nodes.set(n.id, n);
      return n;
    }

    function freeCell(gx, gy) { return !occupied.has(gx + ',' + gy); }

    function place(n, gx, gy) {
      n.gx = gx; n.gy = gy;
      occupied.set(gx + ',' + gy, n.id);
    }

    /** k free cells in line next to the anchor in `dir`, centred on the anchor's row/column. */
    function findCells(anchor, dir, k) {
      const st = STEP[dir], horizontal = dir === 'left' || dir === 'right';
      const bx = anchor.gx + st[0], by = anchor.gy + st[1];
      for (let i = 0; i < 400; i++) {
        const s = i === 0 ? 0 : (i % 2 ? (i + 1) / 2 : -i / 2);
        const start = (horizontal ? by : bx) - Math.floor((k - 1) / 2) + s;
        const cells = [];
        let ok = true;
        for (let j = 0; j < k && ok; j++) {
          const c = horizontal ? [bx, start + j] : [start + j, by];
          if (!freeCell(c[0], c[1])) ok = false;
          cells.push(c);
        }
        if (ok) return cells;
      }
      return [];
    }

    function edgeKey(a, b, label) { return a + '\u2192' + b + '\u2192' + (label || ''); }

    function removeNode(id) {
      const n = nodes.get(id);
      if (!n || id === focusId) return;
      DIRS.forEach(d => { if (expansions.has(id + '|' + d)) dropExpansion(id, d); });
      occupied.delete(n.gx + ',' + n.gy);
      nodes.delete(id);
      for (const [k, e] of Array.from(edges)) if (e.from === id || e.to === id) edges.delete(k);
      if (selected === id) selected = null;
    }

    function dropExpansion(id, dir) {
      const key = id + '|' + dir, ex = expansions.get(key);
      if (!ex) return;
      expansions.delete(key);
      ex.edgeKeys.forEach(k => {
        const e = edges.get(k);
        if (e) { e.owners.delete(key); if (!e.owners.size) edges.delete(k); }
      });
      ex.ids.forEach(cid => {
        const c = nodes.get(cid);
        if (!c) return;
        c.owners.delete(key);
        if (!c.owners.size && cid !== focusId) removeNode(cid);
      });
    }

    function setFocus(item) {
      nodes.clear(); edges.clear(); expansions.clear(); occupied.clear();
      highlighted = new Set(); selected = null;
      const n = newNode(item);
      place(n, 0, 0);
      focusId = n.id;
      needsFit = true;
      render();
      fit();
      return n.id;
    }

    /** Add the items next to `id` in `dir`; returns the ids that are drawn for this expansion. */
    function expand(id, dir, items) {
      const n = nodes.get(id);
      if (!n || !STEP[dir]) return [];
      items = (items || []).filter(it => it && it.id != null);
      if (expansions.has(id + '|' + dir)) dropExpansion(id, dir);
      if (!items.length) {
        n.counts[dir] = 0;
        render();
        return [];
      }
      const fresh = items.filter(it => !nodes.has(String(it.id)));
      const cells = findCells(n, dir, fresh.length);
      const key = id + '|' + dir, ex = { id, dir, ids: [], edgeKeys: [] };
      let ci = 0;
      items.forEach(it => {
        const cid = String(it.id);
        let c = nodes.get(cid);
        if (!c) {
          c = newNode(it);
          const cell = cells[ci++] || [n.gx + STEP[dir][0] * 2, n.gy + 40 + ci];
          place(c, cell[0], cell[1]);
        } else {
          if (it.counts) Object.assign(c.counts, it.counts);
          if (it.attrs && !c.attrs) c.attrs = it.attrs;
        }
        c.owners.add(key);
        ex.ids.push(cid);
        const ed = it.edge || {};
        const from = ed.reverse ? cid : id, to = ed.reverse ? id : cid;
        const ek = edgeKey(from, to, ed.label);
        let e = edges.get(ek);
        if (!e) {
          e = { key: ek, from, to, exp: { id, dir }, label: ed.label || '', dashed: !!ed.dashed, diamond: !!ed.diamond, list: !!ed.list, owners: new Set() };
          edges.set(ek, e);
        }
        e.owners.add(key);
        ex.edgeKeys.push(ek);
      });
      n.counts[dir] = items.length;
      expansions.set(key, ex);
      render();
      reveal([id].concat(ex.ids));
      notify();
      return ex.ids.slice();
    }

    function collapse(id, dir) {
      if (!expansions.has(id + '|' + dir)) return false;
      dropExpansion(id, dir);
      render();
      notify();
      return true;
    }

    async function toggle(id, dir) {
      const n = nodes.get(id);
      if (!n) return;
      if (expansions.has(id + '|' + dir)) { collapse(id, dir); return; }
      if (n.busy[dir]) return;
      n.busy[dir] = true;
      render();
      try {
        const r = options.onExpand ? await options.onExpand(n, dir) : null;
        if (destroyed) return;
        if (Array.isArray(r) && nodes.get(id) === n) expand(id, dir, r);
      } catch (e) {
        if (options.onError) options.onError(e, n, dir);
      } finally {
        n.busy[dir] = false;
        if (!destroyed) render();
      }
    }

    function updateNode(id, patch) {
      const n = nodes.get(id);
      if (!n) return;
      ['label', 'sub', 'attrs', 'data'].forEach(k => { if (patch[k] !== undefined) n[k] = patch[k]; });
      if (patch.counts) Object.assign(n.counts, patch.counts);
      render();
    }

    async function setShowAttrs(id, on) {
      const n = nodes.get(id);
      if (!n) return;
      n.showAttrs = on == null ? !n.showAttrs : !!on;
      if (n.showAttrs && !n.attrs && options.onAttrs) {
        n.attrs = [];
        try {
          const a = await options.onAttrs(n);
          if (Array.isArray(a)) n.attrs = a;
        } catch (_e) { n.attrs = null; n.showAttrs = false; }
      }
      if (destroyed) return;
      render();
      notify();
    }

    function notify() {
      if (options.onChange) {
        try { options.onChange(getState()); } catch (_e) { /* host callback */ }
      }
    }

    function getState() {
      return {
        focus: focusId,
        expanded: Array.from(expansions.values()).map(x => ({ id: x.id, dir: x.dir })),
        attrs: Array.from(nodes.values()).filter(n => n.showAttrs).map(n => n.id)
      };
    }

    // ----------------------------------------------------------- layout --
    function measure(n) {
      const titleW = textWidth(n.label, '600 13px system-ui,sans-serif') + 20 + 26;
      const subW = n.sub ? textWidth(n.sub, '10.5px system-ui,sans-serif') + 24 : 0;
      let attrW = 0;
      const lines = n.showAttrs && n.attrs ? n.attrs.slice(0, MAX_ATTRS) : [];
      lines.forEach(a => { attrW = Math.max(attrW, textWidth(attrLine(a), '11px ui-monospace,Consolas,monospace') + 24); });
      n.w = Math.round(Math.min(340, Math.max(124, titleW, subW, attrW)));
      let h = 34 + (n.sub ? 14 : 0);
      if (n.showAttrs) {
        h += 8;
        h += (n.attrs ? Math.min(n.attrs.length, MAX_ATTRS) + (n.attrs.length > MAX_ATTRS ? 1 : 0) : 1) * 15 || 15;
        if (n.attrs && !n.attrs.length) h += 0;
        h += 4;
      }
      n.h = h;
    }

    function attrLine(a) {
      if (typeof a === 'string') return a;
      return (a.key ? '\u2022 ' : '  ') + a.name + (a.type ? ' : ' + a.type : '');
    }

    function layout() {
      const cols = new Map(), rows = new Map();
      nodes.forEach(n => {
        measure(n);
        cols.set(n.gx, Math.max(cols.get(n.gx) || 0, n.w));
        rows.set(n.gy, Math.max(rows.get(n.gy) || 0, n.h));
      });
      const xs = new Map(), ys = new Map();
      let lab = 0;
      edges.forEach(e => { if (e.label) lab = Math.max(lab, textWidth(e.label + (e.list ? ' [*]' : ''), '11px ui-monospace,Consolas,monospace')); });
      const gapX = Math.max(GAP_X, Math.min(260, lab + 96));
      let acc = 0;
      Array.from(cols.keys()).sort((a, b) => a - b).forEach(k => { xs.set(k, acc); acc += cols.get(k) + gapX; });
      acc = 0;
      Array.from(rows.keys()).sort((a, b) => a - b).forEach(k => { ys.set(k, acc); acc += rows.get(k) + GAP_Y; });
      nodes.forEach(n => {
        n.x = Math.round(xs.get(n.gx) + (cols.get(n.gx) - n.w) / 2);
        n.y = Math.round(ys.get(n.gy) + (rows.get(n.gy) - n.h) / 2);
      });
    }

    function bbox(ids) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      (ids || Array.from(nodes.keys())).forEach(id => {
        const n = nodes.get(id);
        if (!n) return;
        x0 = Math.min(x0, n.x - 34); y0 = Math.min(y0, n.y - 26);
        x1 = Math.max(x1, n.x + n.w + 34); y1 = Math.max(y1, n.y + n.h + 26);
      });
      return x0 === Infinity ? null : { x0, y0, x1, y1 };
    }

    // ----------------------------------------------------------- render --
    const OPP = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
    function sidePoint(n, side, off) {
      if (side === 'right') return [n.x + n.w, n.y + n.h / 2 + off];
      if (side === 'left') return [n.x, n.y + n.h / 2 + off];
      if (side === 'top') return [n.x + n.w / 2 + off, n.y];
      return [n.x + n.w / 2 + off, n.y + n.h];
    }
    function anchorsFor(e, a, b, off) {
      const X = e.exp && nodes.get(e.exp.id);
      if (!X || !STEP[e.exp.dir]) return anchors(a, b, off);
      const d = e.exp.dir, horiz = d === 'left' || d === 'right';
      return e.from === X.id
        ? { p1: sidePoint(a, d, off), p2: sidePoint(b, OPP[d], off), horiz }
        : { p1: sidePoint(a, OPP[d], off), p2: sidePoint(b, d, off), horiz };
    }
    function anchors(a, b, off) {
      if (a.x + a.w <= b.x - 8) return { p1: [a.x + a.w, a.y + a.h / 2 + off], p2: [b.x, b.y + b.h / 2 + off], horiz: true };
      if (b.x + b.w <= a.x - 8) return { p1: [a.x, a.y + a.h / 2 + off], p2: [b.x + b.w, b.y + b.h / 2 + off], horiz: true };
      if (a.y + a.h <= b.y) return { p1: [a.x + a.w / 2 + off, a.y + a.h], p2: [b.x + b.w / 2 + off, b.y], horiz: false };
      return { p1: [a.x + a.w / 2 + off, a.y], p2: [b.x + b.w / 2 + off, b.y + b.h], horiz: false };
    }

    function render() {
      if (destroyed) return;
      layout();
      if (binding) { try { binding.destroy(); } catch (_e) { /* ignore */ } binding = null; }
      gEdges.textContent = ''; gNodes.textContent = ''; gHandles.textContent = '';
      empty.style.display = nodes.size ? 'none' : 'flex';

      // parallel edges between one pair are spread apart
      const groups = new Map();
      edges.forEach(e => {
        const g = [e.from, e.to].sort().join('|');
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(e);
      });
      groups.forEach(list => {
        list.forEach((e, i) => {
          const a = nodes.get(e.from), b = nodes.get(e.to);
          if (!a || !b) return;
          const off = (i - (list.length - 1) / 2) * 18;
          const an = anchorsFor(e, a, b, off), p1 = an.p1, p2 = an.p2;
          const dx = (p2[0] - p1[0]) / 2, dy = (p2[1] - p1[1]) / 2;
          const c1 = an.horiz ? [p1[0] + dx, p1[1]] : [p1[0], p1[1] + dy];
          const c2 = an.horiz ? [p2[0] - dx, p2[1]] : [p2[0], p2[1] - dy];
          const cls = 'rg-edge' + (e.dashed ? ' dashed' : '') + (highlighted.has(e.from) && highlighted.has(e.to) ? ' hl' : '');
          const path = el('path', {
            class: cls, d: 'M' + p1 + ' C' + c1 + ' ' + c2 + ' ' + p2,
            'data-rg-edge': e.from + '>' + e.to + (e.label ? ':' + e.label : '')
          }, gEdges);
          if (!e.diamond) path.setAttribute('marker-end', 'url(#' + uid + '-arrow)');
          else {
            const s = 6;
            const sgn = an.horiz ? (p2[0] >= p1[0] ? 1 : -1) : (p2[1] >= p1[1] ? 1 : -1);
            const d = an.horiz
              ? 'M' + p1[0] + ',' + p1[1] + ' l' + sgn * s + ',-' + s * 0.7 + ' l' + sgn * s + ',' + s * 0.7 + ' l' + (-sgn * s) + ',' + s * 0.7 + ' z'
              : 'M' + p1[0] + ',' + p1[1] + ' l-' + s * 0.7 + ',' + sgn * s + ' l' + s * 0.7 + ',' + sgn * s + ' l' + s * 0.7 + ',' + (-sgn * s) + ' z';
            el('path', { class: 'rg-diamond', d }, gEdges);
          }
          if (e.label) {
            const mx = (p1[0] + 3 * c1[0] + 3 * c2[0] + p2[0]) / 8, my = (p1[1] + 3 * c1[1] + 3 * c2[1] + p2[1]) / 8;
            const label = e.label + (e.list ? ' [*]' : '');
            const tw = textWidth(label, '11px ui-monospace,Consolas,monospace') + 10;
            el('rect', { class: 'rg-elabel-bg', x: mx - tw / 2, y: my - 8, width: tw, height: 16, rx: 4 }, gEdges);
            const t = el('text', { class: 'rg-elabel', x: mx, y: my + 4 }, gEdges);
            t.textContent = label;
          }
        });
      });

      const nodeEls = [];
      nodes.forEach(n => {
        const g = el('g', {
          class: 'rg-node' + (n.id === focusId ? ' rg-focus' : '') + (n.id === selected ? ' rg-sel' : '') + (highlighted.has(n.id) ? ' rg-hl' : ''),
          'data-rg-node': n.id, transform: 'translate(' + n.x + ',' + n.y + ')'
        }, gNodes);
        el('rect', { class: 'rg-box', width: n.w, height: n.h, rx: 8 }, g);
        const t = el('text', { class: 'rg-title', x: 12, y: 21 }, g);
        t.textContent = n.label;
        if (n.sub) { const s = el('text', { class: 'rg-sub', x: 12, y: 35 }, g); s.textContent = n.sub; }
        // attributes toggle
        const ab = el('g', { class: 'rg-abtn' + (n.showAttrs ? ' on' : ''), 'data-rg-attrs': n.id, role: 'button', tabindex: 0,
          'aria-pressed': n.showAttrs ? 'true' : 'false', 'aria-label': 'Show attributes of ' + n.label, transform: 'translate(' + (n.w - 26) + ',6)' }, g);
        el('title', null, ab).textContent = 'Show attributes';
        el('rect', { width: 20, height: 16, rx: 4 }, ab);
        el('text', { x: 10, y: 12, 'text-anchor': 'middle' }, ab).textContent = '\u2261';
        const stop = ev => ev.stopPropagation();
        ab.addEventListener('click', ev => { ev.stopPropagation(); setShowAttrs(n.id); });
        ab.addEventListener('dblclick', stop);
        ab.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); setShowAttrs(n.id); } });
        if (n.showAttrs) {
          const top = n.sub ? 44 : 30;
          el('line', { class: 'rg-attr-sep', x1: 8, x2: n.w - 8, y1: top, y2: top }, g);
          if (!n.attrs) el('text', { class: 'rg-attr', x: 12, y: top + 14 }, g).textContent = 'loading\u2026';
          else if (!n.attrs.length) el('text', { class: 'rg-attr', x: 12, y: top + 14 }, g).textContent = '(no attributes)';
          n.attrs.slice(0, MAX_ATTRS).forEach((a, i) => {
            const at = el('text', {
              class: 'rg-attr' + (a && a.ref ? ' rg-attr-ref' : '') + (a && a.key ? ' rg-attr-key' : ''), x: 12, y: top + 14 + i * 15
            }, g);
            at.textContent = attrLine(a);
          });
          if (n.attrs && n.attrs.length > MAX_ATTRS) {
            el('text', { class: 'rg-sub', x: 12, y: top + 14 + MAX_ATTRS * 15 }, g).textContent = '+' + (n.attrs.length - MAX_ATTRS) + ' more';
          }
        }
        nodeEls.push(g);

        // expand handles (separate from the node group: their clicks never reach the node)
        DIRS.forEach(dir => {
          const open = expansions.has(n.id + '|' + dir), cnt = n.counts[dir], busy = n.busy[dir];
          if (!open && cnt === 0) return;
          const label = open ? '\u2212' : (busy ? '\u2026' : (cnt != null ? '+' + cnt : '+'));
          const pw = Math.max(24, label.length * 7 + 12), ph = 16;
          let cx, cy;
          if (dir === 'right') { cx = n.x + n.w + 16 + pw / 2 - 12; cy = n.y + n.h / 2; }
          else if (dir === 'left') { cx = n.x - 16 - pw / 2 + 12; cy = n.y + n.h / 2; }
          else if (dir === 'top') { cx = n.x + n.w / 2; cy = n.y - 14; }
          else { cx = n.x + n.w / 2; cy = n.y + n.h + 14; }
          const h = el('g', {
            class: 'rg-handle' + (open ? ' open' : '') + (busy ? ' busy' : ''), 'data-rg-handle': n.id + ':' + dir,
            role: 'button', tabindex: 0, 'aria-expanded': open ? 'true' : 'false',
            'aria-label': (open ? 'Collapse ' : 'Expand ') + ((dirsCfg[dir] || {}).label || dir) + ' of ' + n.label + (cnt != null && !open ? ' (' + cnt + ')' : ''),
            transform: 'translate(' + (cx - pw / 2) + ',' + (cy - ph / 2) + ')'
          }, gHandles);
          el('title', null, h).textContent = (open ? 'Collapse ' : 'Expand ') + ((dirsCfg[dir] || {}).label || dir) + (cnt != null && !open ? ' (' + cnt + ')' : '');
          el('rect', { width: pw, height: ph, rx: 8 }, h);
          el('text', { x: pw / 2, y: 11.5 }, h).textContent = label;
          h.addEventListener('click', ev => { ev.stopPropagation(); toggle(n.id, dir); });
          h.addEventListener('dblclick', stop);
          h.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); toggle(n.id, dir); } });
          h.addEventListener('pointerdown', stop);
        });
      });
      const GN = window.AppUIGraphNode;
      if (GN && nodeEls.length) {
        binding = GN.bind({
          elements: nodeEls,
          getData: e => nodes.get(e.getAttribute('data-rg-node')),
          label: undefined,
          onActivate: (_ev, n) => { if (!n) return; selected = n.id; syncSelection(); if (options.onSelect) options.onSelect(n); },
          onDoubleClick: (_ev, n) => { if (n && options.onFocus) options.onFocus(n); }
        });
        nodeEls.forEach(e => {
          const n = nodes.get(e.getAttribute('data-rg-node'));
          e.setAttribute('aria-label', n.label + ' - double-click to centre on it');
          e.addEventListener('pointerdown', ev => ev.stopPropagation());
        });
      }
    }

    function syncSelection() {
      gNodes.querySelectorAll('.rg-node').forEach(g => g.classList.toggle('rg-sel', g.getAttribute('data-rg-node') === selected));
    }

    // -------------------------------------------------------- pan / zoom --
    function applyView() {
      viewport.setAttribute('transform', 'translate(' + view.tx + ',' + view.ty + ') scale(' + view.k + ')');
    }

    function size() {
      const r = svgEl.getBoundingClientRect();
      return { w: r.width || root.clientWidth || 800, h: r.height || root.clientHeight || 500, measured: !!r.width };
    }

    function fit(ids) {
      const b = bbox(ids);
      if (!b) { view = { k: 1, tx: 0, ty: 0 }; applyView(); return; }
      const s = size();
      const k = Math.max(MIN_K, Math.min(1.4, s.w / (b.x1 - b.x0), s.h / (b.y1 - b.y0)));
      view = { k, tx: (s.w - (b.x1 - b.x0) * k) / 2 - b.x0 * k, ty: (s.h - (b.y1 - b.y0) * k) / 2 - b.y0 * k };
      applyView();
      needsFit = !s.measured;
    }

    /** Bring `ids` into view: pan when they fit at the current zoom, zoom out only when they do not. */
    function reveal(ids) {
      const b = bbox(ids);
      if (!b) return;
      const s = size();
      const k = Math.min(view.k, s.w / (b.x1 - b.x0), s.h / (b.y1 - b.y0));
      const vx0 = -view.tx / k, vy0 = -view.ty / k, vx1 = vx0 + s.w / k, vy1 = vy0 + s.h / k;
      if (k === view.k && b.x0 >= vx0 && b.x1 <= vx1 && b.y0 >= vy0 && b.y1 <= vy1) return;
      view = { k: Math.max(MIN_K, k), tx: 0, ty: 0 };
      view.tx = (s.w - (b.x1 - b.x0) * view.k) / 2 - b.x0 * view.k;
      view.ty = (s.h - (b.y1 - b.y0) * view.k) / 2 - b.y0 * view.k;
      applyView();
    }

    function zoomAt(f, cx, cy) {
      const k = Math.min(MAX_K, Math.max(MIN_K, view.k * f));
      view.tx = cx - (cx - view.tx) * (k / view.k);
      view.ty = cy - (cy - view.ty) * (k / view.k);
      view.k = k;
      applyView();
    }
    function zoomBy(f) { const s = size(); zoomAt(f, s.w / 2, s.h / 2); }

    svgEl.addEventListener('wheel', ev => {
      ev.preventDefault();
      const r = svgEl.getBoundingClientRect();
      zoomAt(ev.deltaY < 0 ? 1.12 : 1 / 1.12, ev.clientX - r.left, ev.clientY - r.top);
    }, { passive: false });
    let pan = null;
    svgEl.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      pan = { x: ev.clientX - view.tx, y: ev.clientY - view.ty };
      svgEl.classList.add('rg-panning');
      try { svgEl.setPointerCapture(ev.pointerId); } catch (_e) { /* synthetic events */ }
    });
    svgEl.addEventListener('pointermove', ev => {
      if (!pan) return;
      view.tx = ev.clientX - pan.x; view.ty = ev.clientY - pan.y; applyView();
    });
    const endPan = () => { pan = null; svgEl.classList.remove('rg-panning'); };
    svgEl.addEventListener('pointerup', endPan);
    svgEl.addEventListener('pointercancel', endPan);

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => { if (needsFit && size().measured) { fit(); } });
      ro.observe(root);
      cleanups.push(() => ro.disconnect());
    }
    if (options.signal && options.signal.addEventListener) options.signal.addEventListener('abort', () => api.destroy(), { once: true });

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (binding) { try { binding.destroy(); } catch (_e) { /* ignore */ } }
      cleanups.forEach(f => f());
      root.remove();
    }

    // ---- export (TODO #25): the drawn graph as a standalone SVG (computed styles inlined, viewBox = the content) or a PNG
    const STYLE_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline'];
    function toSvg(opts2) {
      const o = opts2 || {};
      const bb = viewport.getBBox ? viewport.getBBox() : { x: 0, y: 0, width: 800, height: 600 };
      const pad = o.pad != null ? o.pad : 16;
      const clone = svgEl.cloneNode(true);
      const src = svgEl.querySelectorAll('*'), dst = clone.querySelectorAll('*');
      for (let i = 0; i < src.length && i < dst.length; i++) {
        const cs = getComputedStyle(src[i]);
        dst[i].setAttribute('style', STYLE_PROPS.map(p => p + ':' + cs.getPropertyValue(p)).join(';'));
        dst[i].removeAttribute('class');
      }
      const hi = Array.prototype.indexOf.call(src, gHandles), vi = Array.prototype.indexOf.call(src, viewport);
      if (vi >= 0 && dst[vi]) dst[vi].removeAttribute('transform');
      if (hi >= 0 && dst[hi]) dst[hi].remove();                                 // the expand handles are UI, not content
      const w = Math.ceil(bb.width + 2 * pad), h = Math.ceil(bb.height + 2 * pad);
      clone.setAttribute('xmlns', NS);
      clone.setAttribute('viewBox', (bb.x - pad) + ' ' + (bb.y - pad) + ' ' + w + ' ' + h);
      clone.setAttribute('width', w); clone.setAttribute('height', h);
      clone.removeAttribute('class');
      const bg = getComputedStyle(root).backgroundColor;
      const rect = document.createElementNS(NS, 'rect');
      rect.setAttribute('x', bb.x - pad); rect.setAttribute('y', bb.y - pad); rect.setAttribute('width', w); rect.setAttribute('height', h);
      rect.setAttribute('style', 'fill:' + (o.background || (bg && bg !== 'rgba(0, 0, 0, 0)' ? bg : '#ffffff')));
      clone.insertBefore(rect, clone.firstChild.nextSibling);
      return {svg: '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone), width: w, height: h};
    }
    function toPng(opts2) {
      const o = opts2 || {}, s = toSvg(o), scale = o.scale || 2;
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = Math.round(s.width * scale); c.height = Math.round(s.height * scale);
          const g = c.getContext('2d'); g.scale(scale, scale); g.drawImage(img, 0, 0);
          c.toBlob(b => b ? resolve(b) : reject(new Error('PNG export failed')), 'image/png');
        };
        img.onerror = () => reject(new Error('PNG export failed (the SVG could not be drawn)'));
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.svg);
      });
    }
    async function download(fmt, name) {
      const base = name || options.exportName || 'relation-graph';
      const blob = fmt === 'png' ? await toPng() : new Blob([toSvg().svg], { type: 'image/svg+xml' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = base + '.' + (fmt === 'png' ? 'png' : 'svg');
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    if (options.exportButtons) {
      [['SVG', 'Download as SVG', () => download('svg')], ['PNG', 'Download as PNG', () => download('png')]].forEach(([t, title, fn]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = t; b.title = title; b.setAttribute('aria-label', title);
        b.addEventListener('click', () => { Promise.resolve(fn()).catch(e => options.onError && options.onError(e)); });
        ctl.appendChild(b);
      });
    }

    const api = {
      setFocus, expand, collapse, toggle, updateNode, fit, zoomBy, destroy, toSvg, toPng, download,
      showAttrs: setShowAttrs,
      getState,
      select(id) { selected = nodes.has(id) ? id : null; syncSelection(); },
      highlight(ids) { highlighted = new Set(ids || []); render(); },
      has(id) { return nodes.has(String(id)); },
      isExpanded(id, dir) { return expansions.has(id + '|' + dir); },
      node(id) { return nodes.get(String(id)) || null; },
      nodeIds() { return Array.from(nodes.keys()); },
      focusId() { return focusId; },
      element: root
    };
    return api;
  }

  return { create };
})();
window.AppUIRelationGraph = AppUIRelationGraph;
