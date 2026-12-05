/**
 * AppUITreeSelect -- a filterable, folded TREE of choices with tick boxes (the FPT site's Programs field).
 *
 * const t = AppUITreeSelect.create({
 *   choices: [{value, label?, parent?, title?, count?}],  // `parent` = the value of its parent row (sub-items fold under it)
 *                                                         // {.., group: true}: a GROUP row, no value of its own - it chooses
 *                                                         //   / clears every value below it (o.onGroup(values, on))
 *   selected: () => [values],                             // the current selection (read on every paint)
 *   onPick(value),                                        // a click on a row's NAME
 *   onTick?(value),                                       // with it every row also gets a box of its own: the box ticks
 *                                                         //   (several), the name picks only this one
 *   single?: true,                                        // radio look (one value) instead of checkboxes
 *   state?: {filter, expand: {}, lim},                    // kept by the caller across repaints (filter text, unfolded rows,
 *                                                         //   rows built); a fresh object when omitted
 *   key?: 'program',                                      // data-k / data-list ids ('opt:<key>:<value>') for focus restore
 *   filter?: 'words',                                     // the filter box's first text
 * });
 * host.append(t.el); t.paint();                           // repaint after the selection changed elsewhere
 *
 * The filter box shows the matches with their parent path (Enter on ONE match picks it, ArrowDown goes into the list); without
 * words it shows the tree, the chosen rows' parents unfolded, building TREE_ROWS rows at a time (more as it scrolls - 800+
 * programs stay cheap). Arrows / Home / End move between rows. Used by AppUIRequestDialog's tree fields and the FPT page panel.
 */
const AppUITreeSelect = (() => {
  const SHOW = 60;                   // matches shown at once while filtering (type to narrow)
  const TREE_ROWS = 150;             // tree rows built at once (more as the list scrolls)
  let styled = false;
  function style() {
    if (styled) return; styled = true;
    const css = [
      '.ats{min-width:0}.ats *{box-sizing:border-box}',
      '.ats .ats-q{width:100%;margin-bottom:4px;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg-primary,var(--bg));color:var(--text-primary);font-size:12px;outline:none}',
      '.ats .ats-q:focus{border-color:var(--accent)}',
      '.ats .rq-opts{max-height:190px;overflow:auto;display:flex;flex-direction:column}.ats .rq-opts > *{flex:none}',
      '.ats .rq-node{display:flex;align-items:center;gap:2px;min-width:0}',
      '.ats .rq-caret{width:18px;flex:none;border:0;background:transparent;color:var(--text-muted);cursor:pointer;font-size:12px;padding:0}',
      '.ats .rq-caret:hover{color:var(--accent)}',
      '.ats button.rq-opt{flex:1;display:flex;gap:8px;align-items:center;text-align:left;padding:4px 6px;border:0;border-radius:4px;background:transparent;color:var(--text-primary);cursor:pointer;font-size:12px;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ats button.rq-opt:hover{background:var(--bg-hover,rgba(127,127,127,.1))}',
      '.ats button.rq-opt:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
      '.ats button.rq-opt::before{content:"\\2610";font-size:13px;color:var(--text-muted)}',
      '.ats button.rq-opt[aria-pressed=true]::before{content:"\\2611";color:var(--accent)}',
      '.ats button.rq-opt.rq-one::before{content:"\\25CB"}.ats button.rq-opt.rq-one[aria-pressed=true]::before{content:"\\25C9"}',
      '.ats button.rq-opt.rq-bare::before{content:none}.ats button.rq-opt.rq-bare[aria-pressed=true]{font-weight:600}',
      '.ats button.rq-opt[aria-pressed=mixed]::before,.ats .rq-tick[aria-pressed=mixed]::before{content:"\\25A3";color:var(--accent)}',
      '.ats button.rq-opt.rq-group-node{font-weight:600}',
      '.ats .rq-tick{flex:none;width:20px;border:0;background:transparent;cursor:pointer;padding:0;color:var(--text-muted);font-size:13px}',
      '.ats .rq-tick::before{content:"\\2610"}.ats .rq-tick[aria-pressed=true]::before{content:"\\2611";color:var(--accent)}.ats .rq-tick:hover{color:var(--accent)}',
      '.ats .rq-path{color:var(--text-muted);font-size:10px;margin-right:4px}',
      '.ats .rq-n{opacity:.6;margin-left:5px;font-size:10px}',
      '.ats .rq-more{color:var(--text-muted);font-size:11px;padding:2px 6px}',
    ];
    const t = document.createElement('style'); t.id = 'appui-tree-select-style'; t.textContent = css.join('\n'); document.head.appendChild(t);
  }
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function create(o) {
    style();
    const all = o.choices || [], key = String(o.key || 'tree'), st = o.state || {};
    st.expand = st.expand || {};
    const selected = () => (typeof o.selected === 'function' ? o.selected() : (o.selected || [])).map(String);
    const box = el('div', 'ats');
    const q = el('input', 'ats-q rq-input ui-request-filter'); q.placeholder = 'filter ' + all.length + ' choices\u2026';
    q.setAttribute('aria-label', 'Filter the choices'); q.value = st.filter != null ? st.filter : (o.filter || '');
    const list = el('div', 'rq-opts rq-tree'); list.setAttribute('data-list', key); list.setAttribute('role', 'tree');
    const more = el('div', 'rq-more');
    const byId = {}, kids = {};
    all.forEach(c => { byId[String(c.value)] = c; });
    all.forEach(c => { const p = c.parent != null && byId[String(c.parent)] ? String(c.parent) : ''; (kids[p] = kids[p] || []).push(c); });
    const open = st.expand;
    const labelOf = c => String(c.label != null ? c.label : c.value);
    // a GROUP node ({value, label, group: true, parent?}) is no value of its own: it stands for every value below it - its box
    // shows all / some / none of them chosen, and a click chooses (or clears) them all (o.onGroup(values, on))
    const leafMemo = {};
    const leaves = c => {
      const k = String(c.value);
      if (!leafMemo[k]) leafMemo[k] = [].concat(...(kids[k] || []).map(x => (x.group ? leaves(x) : [String(x.value)])));
      return leafMemo[k];
    };
    const groupPick = c => {
      const vals = leaves(c), chosen = selected();
      const allOn = vals.length && vals.every(v => chosen.indexOf(v) >= 0);
      if (o.onGroup) o.onGroup(vals, !allOn); else { open[c.value] = !open[c.value]; paint(); }
    };
    const row = (c, depth, path, chosen) => {
      const r = el('div', 'rq-node'); r.style.paddingLeft = (depth * 16) + 'px'; r.setAttribute('role', 'treeitem');
      const has = (kids[String(c.value)] || []).length;
      const caret = el('button', 'rq-caret', has ? (open[c.value] ? '\u25be' : '\u25b8') : ''); caret.type = 'button';
      if (has) { caret.setAttribute('aria-label', (open[c.value] ? 'Fold ' : 'Unfold ') + labelOf(c)); caret.addEventListener('click', () => { open[c.value] = !open[c.value]; paint(); }); }
      else caret.disabled = true;
      let on = chosen.indexOf(String(c.value)) >= 0, state = on ? 'true' : 'false', count = has ? String(has) : '';
      if (c.group) {                                     // all / some / none of its values chosen
        const vals = leaves(c), n = vals.filter(v => chosen.indexOf(v) >= 0).length;
        on = vals.length > 0 && n === vals.length;
        state = on ? 'true' : n ? 'mixed' : 'false';
        count = (n ? n + '/' : '') + vals.length;
      }
      const b = el('button', 'tt-ctl rq-opt' + (o.onTick ? ' rq-bare' : o.single ? ' rq-one' : '') + (c.group ? ' rq-group-node' : '')); b.type = 'button';
      b.setAttribute('data-k', 'opt:' + key + ':' + c.value);
      if (path) b.append(el('span', 'rq-path', path + ' \u203a'));
      b.append(document.createTextNode(labelOf(c)));
      if (count) b.append(el('span', 'rq-n', count));
      if (c.title) b.title = c.title;
      else if (c.group) b.title = 'all ' + leaves(c).length + ' of ' + labelOf(c) + ' (click: choose / clear them all)';
      b.setAttribute('aria-pressed', state);
      b.addEventListener('click', () => (c.group ? groupPick(c) : o.onPick && o.onPick(c.value)));
      if (o.onTick) {
        const t = el('button', 'rq-tick'); t.type = 'button'; t.setAttribute('data-k', 'tick:' + key + ':' + c.value);
        t.setAttribute('aria-pressed', state); t.setAttribute('aria-label', 'Tick ' + labelOf(c));
        t.addEventListener('click', () => (c.group ? groupPick(c) : o.onTick(c.value)));
        r.append(caret, t, b);
      } else r.append(caret, b);
      return r;
    };
    const words = () => q.value.trim().toLowerCase().split(/\s+/).filter(x => /[\p{L}\p{N}]/u.test(x));   // '-' / '\u2013' are no words
    const matches = w => all.filter(c => { const t = labelOf(c).toLowerCase(); return w.every(x => t.indexOf(x) >= 0); });
    let lim = st.lim || TREE_ROWS;
    function paint() {
      const w = words(), chosen = selected();
      const rows = [];
      if (w.length) {                                    // matches, each with its parent path
        const hit = matches(w);
        hit.slice(0, SHOW).forEach(c => rows.push(row(c, 0, c.parent != null && byId[String(c.parent)] ? labelOf(byId[String(c.parent)]) : '', chosen)));
        more.textContent = hit.length > SHOW ? (hit.length - SHOW) + ' more - type to narrow' : (hit.length ? '' : 'no choice matches');
      } else {                                           // the tree: roots, unfolded parents' children - a window of rows
        const flat = [];
        const walk = (p, depth) => (kids[p] || []).forEach(c => { flat.push([c, depth]); if (open[c.value]) walk(String(c.value), depth + 1); });
        walk('', 0);
        const at = flat.findIndex(x => chosen.indexOf(String(x[0].value)) >= 0);
        lim = Math.max(lim, at + 40);
        flat.slice(0, lim).forEach(x => rows.push(row(x[0], x[1], '', chosen)));
        more.textContent = flat.length > lim ? (flat.length - lim) + ' more below - scroll or type to narrow' : '';
      }
      list.replaceChildren(...rows);
      const sel = list.querySelector('[aria-pressed=true]');          // the chosen one in view (not the top of 800 rows)
      if (sel && !w.length && !list._scrolled) requestAnimationFrame(() => { try { list.scrollTop = Math.max(0, sel.parentNode.offsetTop - list.offsetTop - 60); } catch (_e) { /* detached */ } });
    }
    list.addEventListener('scroll', () => {
      list._scrolled = true;
      if (list.scrollTop + list.clientHeight < list.scrollHeight - 40 || !more.textContent || words().length) return;
      const top = list.scrollTop; lim += TREE_ROWS; st.lim = lim; paint(); list.scrollTop = top;
    });
    list.addEventListener('keydown', e => {             // arrows / Home / End between the rows' name buttons
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key) < 0 || !e.target.classList.contains('rq-opt')) return;
      const opts = Array.from(list.querySelectorAll('.rq-opt')), i = opts.indexOf(e.target);
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? opts.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
      e.preventDefault(); e.stopPropagation();
      if (j < 0) q.focus(); else if (opts[j]) opts[j].focus();
    });
    selected().forEach(v => { let c = byId[v], hops = 0; while (c && c.parent != null && hops++ < 8) { open[c.parent] = true; c = byId[String(c.parent)]; } });   // the chosen ones in view
    q.addEventListener('input', () => { st.filter = q.value; paint(); });
    q.addEventListener('keydown', e => {                 // Enter: ONE match is picked at once; ArrowDown: into the list
      if (e.key === 'ArrowDown') { const b = list.querySelector('.rq-opt'); if (b) { e.preventDefault(); b.focus(); } return; }
      if (e.key !== 'Enter') return;
      e.preventDefault(); st.filter = q.value;
      const hit = words().length ? matches(words()) : [];
      if (hit.length === 1 && hit[0].group) groupPick(hit[0]);
      else if (hit.length === 1 && o.onPick) o.onPick(hit[0].value); else paint();
    });
    box.append(q, list, more); paint();
    return {el: box, paint, input: q, list};
  }
  return {create};
})();
window.AppUITreeSelect = AppUITreeSelect;
