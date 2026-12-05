/* AppUIReportEdit - the EDITING UI of an html report (AppUIReportKit `editable` mode; off under ?readonly=1, in an export and without a spec).
 *
 * The kit calls AppUIReportEdit.attach(api) at init and AppUIReportEdit.menu(api, badge, id) when an id badge is clicked. Everything here talks to the
 * analytics/report ops of the report's spec (update / explain / history / diff / rollback / export): the report file is the only thing that changes.
 *   badge menu     Copy link / Copy id / History / diff / Change... / Explain (a block with a server-side result) / Insert into chat (embedded)
 *   Change...      type a request (or take the assistant's proposed patch) -> dry run: why, preview status + sample rows, unified diff -> Apply (writes, then reloads)
 *   Explain        the model's 2-4 sentences, shown first; Apply keeps them as a generated note element after the block
 *   History / diff the revisions (per id), a revision vs the current file: per-id field changes (tool / args / view / title / code), unified diff, per-block Roll back
 *   Export         dry run (size, snapshot: replies recorded, uncaptured custom blocks) -> write <name>.report.export.htm
 *   host hooks     api.context() = the page context the report assistant reads; api.onAction(type, payload) applies report.apply / explain / focus;
 *                  an embedded report posts its state (AppUIEmbed) and takes ws-view commands (focus / change / explain).
 * Nothing is written before the user clicks Apply; the assistant never writes (it proposes, the user applies).
 */
const AppUIReportEdit = (function () {
  'use strict';

  const NOT_EXPLAINABLE = ['verdict', 'note', 'section'];
  const API = '/v1/apps/analytics/report/';

  function el(tag, attrs, kids) {
    const e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(k => {
      const v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') e.textContent = v;
      else if (k === 'style') e.style.cssText = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    [].concat(kids || []).forEach(c => { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function call(base, op, args) {
    return fetch((base || '') + API + op, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(args || {})})
      .then(r => r.json()).then(r => (r && r.ok === undefined && r.result && typeof r.result === 'object') ? r.result : r);
  }
  function copyText(t) {
    try { const p = navigator.clipboard.writeText(t); if (p && p.catch) p.catch(() => { /* permission denied */ }); } catch (e) { /* clipboard may be blocked */ }
    window.__reportLastCopy = t;
  }
  function toast(text) {
    let t = document.getElementById('rk-toast');
    if (!t) {
      t = el('div', {id: 'rk-toast', style: 'position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:var(--bg-elevated,#333);color:var(--text-primary,#fff);' +
        'border:1px solid var(--border,#888);border-radius:6px;padding:4px 12px;font-size:12px;z-index:10000;box-shadow:0 2px 8px rgba(0,0,0,.3)'});
      document.body.appendChild(t);
    }
    t.textContent = text; t.style.display = 'block';
    clearTimeout(t.__t); t.__t = setTimeout(() => { t.style.display = 'none'; }, 2600);
  }
  const short = (v, n) => { let s = typeof v === 'string' ? v : JSON.stringify(v); s = s == null ? '' : s; return s.length > (n || 160) ? s.slice(0, n || 160) + '\u2026' : s; };

  // ---- the dialog ------------------------------------------------------------------------------------------------------
  function closeDialog() { const d = document.getElementById('rk-dialog'); if (d) d.remove(); }
  function openDialog(title, wide) {
    closeDialog();
    const msg = el('div', {id: 'rk-dialog-msg', style: 'font-size:12px;min-height:16px;margin:6px 0;color:var(--text-muted,#888)'});
    const body = el('div', {id: 'rk-dialog-body'});
    const apply = el('button', {id: 'rk-apply', type: 'button', class: 'rk-btn', 'data-rk-edit': '1', text: 'Apply', disabled: 'disabled', style: 'font-weight:600;border-color:var(--accent,#4a56e2)'});
    const cancel = el('button', {id: 'rk-cancel', type: 'button', class: 'rk-btn', text: 'Close', onclick: closeDialog});
    const box = el('div', {role: 'dialog', 'aria-label': title, style: 'background:var(--bg-elevated,#fff);color:var(--text-primary,#222);border:1px solid var(--border,#ccc);border-radius:8px;' +
      'box-shadow:0 8px 30px rgba(0,0,0,.35);padding:12px 16px;width:min(' + (wide ? 980 : 760) + 'px,94vw);max-height:86vh;overflow:auto;font-size:13px'}, [
      el('div', {style: 'font-weight:650;font-size:15px;margin-bottom:6px', text: title}), body, msg,
      el('div', {id: 'rk-dialog-buttons', style: 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px'}, [cancel, apply])]);
    const wrap = el('div', {id: 'rk-dialog', style: 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center'}, [box]);
    wrap.addEventListener('mousedown', ev => { if (ev.target === wrap) closeDialog(); });
    wrap.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeDialog(); });
    document.body.appendChild(wrap);
    return {body, apply, buttons: wrap.querySelector('#rk-dialog-buttons'),
      say(t, bad) { msg.textContent = t || ''; msg.style.color = bad ? 'var(--color-error,#c62828)' : 'var(--text-muted,#888)'; },
      arm(label, fn) { apply.textContent = label || 'Apply'; apply.removeAttribute('disabled'); apply.onclick = () => { apply.setAttribute('disabled', 'disabled'); fn(); }; },
      disarm() { apply.setAttribute('disabled', 'disabled'); }};
  }
  function diffBox(diff, open) {
    const pre = el('pre', {id: 'rk-diff', style: 'max-height:240px;overflow:auto;font:11px var(--font-mono,monospace);background:var(--bg-secondary,#f5f5f5);padding:6px;border-radius:4px;white-space:pre'});
    String(diff || '').split('\n').forEach(ln => {
      const c = ln.charAt(0) === '+' && ln.indexOf('+++') !== 0 ? 'var(--color-success,#2e7d32)' : ln.charAt(0) === '-' && ln.indexOf('---') !== 0 ? 'var(--color-error,#c62828)' : '';
      const s = el('div', {text: ln || ' '}); if (c) s.style.color = c; pre.appendChild(s);
    });
    return el('details', {open: open === false ? null : 'open'}, [el('summary', {text: 'Changes to the report (diff)', style: 'cursor:pointer;font-size:12px'}), pre]);
  }
  function sampleBox(pv) {
    const s = pv && pv.sample;
    if (!s || !s.rows || !s.rows.length) return null;
    const cols = s.columns || (s.rows[0] && typeof s.rows[0] === 'object' && !Array.isArray(s.rows[0]) ? Object.keys(s.rows[0]) : null);
    const rows = s.rows.map(r => Array.isArray(r) ? r : (cols || []).map(c => r[c]));
    const t = el('table', {id: 'rk-sample', style: 'border-collapse:collapse;font-size:11px;margin:4px 0'});
    if (cols) t.appendChild(el('thead', {}, [el('tr', {}, cols.map(c => el('th', {style: 'text-align:left;padding:1px 8px;border-bottom:1px solid var(--border,#ddd)', text: String(c)})))]));
    t.appendChild(el('tbody', {}, rows.map(r => el('tr', {}, r.map(v => el('td', {style: 'padding:1px 8px', text: short(v, 40)}))))));
    return el('div', {}, [el('div', {style: 'font-size:11px;color:var(--text-muted,#888)', text: 'first rows of the result:'}), t]);
  }
  function applied(api, r, what) {
    closeDialog();
    const rec = {spec: api.spec, id: r.id || null, touched: r.touched || [], added: r.added || [], note_id: r.note_id || null, rev: r.rev || r.new_rev || null, what};
    window.__reportLastApplied = rec;
    try { sessionStorage.setItem('rk-applied', JSON.stringify(rec)); } catch (e) { /* private mode */ }
    toast(what + (rec.rev ? ' (rev ' + rec.rev + ')' : '') + ' - reloading');
    setTimeout(() => location.reload(), 350);
  }
  function previewStatus(r, id) {
    const pv = r.preview || {};
    if (!pv.status) return '';
    const what = (r.touched || [id]).join(', ');
    if (pv.status === 'custom') return 'the changed block ' + what + ': ' + (pv.note || 'custom - it runs in the browser');
    return 'the changed block ' + what + ': ' + pv.status + (pv.nrows != null ? ', ' + pv.nrows + ' rows' : '') + (pv.ms != null ? ', ' + pv.ms + ' ms' : '') + (pv.error ? ' \u2014 ' + pv.error : '');
  }

  // ---- Change ----------------------------------------------------------------------------------------------------------
  function openChange(api, id, o) {
    o = o || {};
    if (!api.editable) return;
    const dlg = openDialog(id ? 'Change ' + id : 'Add a block' + (o.after ? ' under ' + o.after : ''));
    function preview(change) {
      dlg.disarm(); dlg.say('Preparing the change\u2026');
      return call(api.base, 'update', {spec: api.spec, id: id || undefined, change, after: o.after || undefined}).then(r => {
        if (!r || !r.ok) { dlg.say((r && (r._error || r.error)) || 'the change could not be prepared', true); return; }
        const old = dlg.body.querySelector('#rk-result'); if (old) old.remove();
        const pv = r.preview || {};
        const res = el('div', {id: 'rk-result'}, [
          el('div', {id: 'rk-why', style: 'margin:4px 0', text: (r.why || '') + (r.via === 'llm' ? '  (interpreted by the assistant)' : '')}),
          el('div', {id: 'rk-pvstat', style: 'font-size:12px;color:' + (pv.status === 'error' ? 'var(--color-error,#c62828)' : 'var(--text-muted,#888)'), text: previewStatus(r, id)}),
          sampleBox(pv), diffBox(r.diff)]);
        dlg.body.appendChild(res);
        const last = {id: (r.added && r.added.length) ? null : (r.id || id), change: Object.assign({why: r.why || ''}, r.change || {})};
        dlg.say('Nothing is written until you click Apply.');
        if (pv.status === 'error') { dlg.say('The changed block does not run - Apply is disabled.', true); return; }
        const doApply = () => {
          dlg.say('Writing\u2026');
          call(api.base, 'update', {spec: api.spec, id: last.id || undefined, change: last.change, after: o.after || undefined, confirm: true}).then(w => {
            if (!w || !w.ok) { dlg.say((w && (w._error || w.error)) || 'the write failed', true); dlg.arm('Apply', doApply); return; }
            applied(api, w, 'change applied to ' + ((w.touched && w.touched.length ? w.touched : w.added) || [id]).join(', '));
          }).catch(e => { dlg.say('failed: ' + e.message, true); dlg.arm('Apply', doApply); });
        };
        dlg.arm('Apply', doApply);
      }).catch(e => dlg.say('failed: ' + e.message, true));
    }
    if (o.change) { dlg.body.appendChild(el('div', {style: 'font-size:12px;color:var(--text-muted,#888)', text: 'Proposed by the assistant:'})); preview(o.change); return; }
    const ta = el('textarea', {id: 'rk-change-text', rows: '3', placeholder: 'e.g. make it per cell and add the OFF baseline',
      style: 'width:100%;box-sizing:border-box;font:inherit;padding:6px;border:1px solid var(--border,#ccc);border-radius:4px;background:var(--bg-primary,#fff);color:inherit'});
    const go = el('button', {id: 'rk-change-preview', type: 'button', class: 'rk-btn', 'data-rk-edit': '1', text: 'Preview', style: 'margin-top:6px',
      onclick() { const v = ta.value.trim(); if (v) preview(v); else dlg.say('Describe the change first.', true); }});
    ta.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) go.click(); });
    dlg.body.append(el('div', {style: 'margin-bottom:4px', text: 'Describe the change' + (id ? ' to ' + id : '') + ' in plain language (Ctrl+Enter to preview):'}), ta, go);
    setTimeout(() => ta.focus(), 0);
  }

  // ---- Explain ---------------------------------------------------------------------------------------------------------
  function openExplain(api, id) {
    if (!api.editable) return;
    const dlg = openDialog('Explain ' + id);
    dlg.say('Asking the model to read ' + id + '\u2026');
    call(api.base, 'explain', {spec: api.spec, id}).then(r => {
      if (!r || !r.ok) { dlg.say((r && (r._error || r.error)) || 'could not explain the block', true); return; }
      dlg.body.append(el('div', {id: 'rk-explain-text', style: 'white-space:pre-wrap;border-left:3px dashed var(--border,#aaa);padding:4px 10px;margin:4px 0', text: r.text}),
        el('div', {style: 'font-size:12px;color:var(--text-muted,#888)', text: (r.replaces ? 'Replaces the generated note ' : 'Becomes the generated note ') + r.note_id + ' right after ' + id + '.'}), diffBox(r.diff));
      dlg.say('Nothing is written until you click Apply.');
      dlg.arm('Apply', () => {
        dlg.say('Writing\u2026');
        call(api.base, 'explain', {spec: api.spec, id, confirm: true, text: r.text}).then(w => {
          if (!w || !w.ok) { dlg.say((w && (w._error || w.error)) || 'the write failed', true); return; }
          applied(api, w, 'explanation written as ' + w.note_id);
        }).catch(e => dlg.say('failed: ' + e.message, true));
      });
    }).catch(e => dlg.say('failed: ' + e.message, true));
  }

  // ---- History / diff / rollback ---------------------------------------------------------------------------------------
  function openHistory(api, id) {
    const dlg = openDialog('History' + (id ? ' of ' + id : '') + ' / diff', true);
    dlg.apply.style.display = 'none';
    dlg.say('Loading the revisions\u2026');
    call(api.base, 'history', {spec: api.spec}).then(h => {
      if (!h || !h.ok) { dlg.say((h && (h._error || h.error)) || 'could not read the history', true); return; }
      const revs = (h.revisions || []).slice().reverse();
      if (!revs.length || (id && !(h.changed_rev || {})[id])) { dlg.say(''); dlg.body.appendChild(el('div', {id: 'rk-hist-empty', text: 'No recorded changes' + (id ? ' to ' + id : '') + ' yet - every update / rollback / explain made here is recorded.'})); return; }
      const mine = id ? (r => (r.ids || []).indexOf(id) >= 0) : (() => false);
      const sel = el('select', {id: 'rk-hist-rev', style: 'max-width:100%;font:inherit'}, revs.map(r => el('option', {value: String(r.rev),
        text: (mine(r) ? '\u2605 ' : '') + 'rev ' + r.rev + ' \u00B7 ' + (r.at || '').replace('T', ' ').replace('Z', '') + ' \u00B7 ' + r.op + ' \u00B7 ' + (r.ids || []).join(',') + (r.why ? ' \u00B7 ' + short(r.why, 60) : '')})));
      const lastRev = revs[0].rev, cr = (h.changed_rev || {})[id];
      sel.value = String(id && cr != null ? Math.max(0, cr - 1) : Math.max(0, lastRev - 1));      // default: just before the block's last change
      const out = el('div', {id: 'rk-hist-out'});
      dlg.body.append(el('div', {style: 'margin-bottom:6px'}, ['Compare ', sel, ' (\u2605 = touched ' + (id || 'it') + ') as it was after that revision, with the current file']), out);
      function show() {
        out.textContent = '';
        const rev = +sel.value;
        dlg.say('Comparing\u2026');
        call(api.base, 'diff', {spec: api.spec, a: rev, b: 'current'}).then(d => {
          if (!d || !d.ok) { dlg.say((d && (d._error || d.error)) || 'diff failed', true); return; }
          dlg.say('');
          const rows = (d.blocks || []).filter(b => b.status !== 'unchanged' && (!id || b.id === id));
          const t = el('table', {id: 'rk-hist-table', style: 'border-collapse:collapse;font-size:12px;width:100%'});
          t.appendChild(el('thead', {}, [el('tr', {}, ['id', 'status', 'what changed', ''].map(c => el('th', {style: 'text-align:left;padding:2px 8px;border-bottom:1px solid var(--border,#ddd)', text: c})))]));
          t.appendChild(el('tbody', {}, rows.map(b => el('tr', {'data-hist-id': b.id}, [
            el('td', {style: 'padding:2px 8px;font-weight:600', text: b.id}), el('td', {style: 'padding:2px 8px', text: b.status}),
            el('td', {style: 'padding:2px 8px;font:11px var(--font-mono,monospace)'}, (b.fields || []).map(f => el('div', {text: f.field + ': ' + short(f.a, 70) + '  \u2192  ' + short(f.b, 70)}))),
            el('td', {style: 'padding:2px 8px'}, [el('button', {type: 'button', class: 'rk-btn', 'data-rk-edit': '1', 'data-hist-rollback': b.id, text: 'Roll back ' + b.id, onclick() { rollbackDialog(api, rev, b.id); }})])]))));
          out.append(rows.length ? t : el('div', {id: 'rk-hist-same', text: 'No block differs from the current report.'}));
          (d.sections || []).forEach(s => out.appendChild(el('div', {style: 'font-size:12px', text: 'section ' + s.id + ' ' + s.status + (s.title_a !== undefined ? ': ' + s.title_a + ' \u2192 ' + s.title_b : '')})));
          if (d.script_changed) out.appendChild(el('div', {style: 'font-size:12px', text: 'the script outside the blocks changed'}));
          out.appendChild(diffBox(d.text_diff, false));
          out.appendChild(el('div', {style: 'margin-top:6px'}, [el('button', {type: 'button', class: 'rk-btn', 'data-rk-edit': '1', id: 'rk-hist-rollback-all', text: 'Restore the whole report to rev ' + rev, onclick() { rollbackDialog(api, rev, null); }})]));
        }).catch(e => dlg.say('failed: ' + e.message, true));
      }
      sel.addEventListener('change', show);
      show();
    }).catch(e => dlg.say('failed: ' + e.message, true));
  }
  function rollbackDialog(api, rev, id) {
    const dlg = openDialog('Roll back ' + (id || 'the whole report') + ' to rev ' + rev);
    dlg.say('Preparing\u2026');
    call(api.base, 'rollback', {spec: api.spec, rev, id: id || undefined}).then(r => {
      if (!r || !r.ok) { dlg.say((r && (r._error || r.error)) || 'cannot roll back', true); return; }
      dlg.body.append(el('div', {id: 'rk-pvstat', style: 'font-size:12px', text: previewStatus(r, id)}), sampleBox(r.preview), diffBox(r.diff));
      dlg.say('Nothing is written until you click Apply.');
      if (r.preview && r.preview.status === 'error') { dlg.say('The restored block does not run - Apply is disabled.', true); return; }
      const go = () => call(api.base, 'rollback', {spec: api.spec, rev, id: id || undefined, confirm: true}).then(w => {
        if (!w || !w.ok) { dlg.say((w && (w._error || w.error)) || 'the write failed', true); dlg.arm('Apply', go); return; }
        applied(api, w, 'rolled back ' + (id || 'the report') + ' to rev ' + rev);
      }).catch(e => { dlg.say('failed: ' + e.message, true); dlg.arm('Apply', go); });
      dlg.arm('Apply', go);
    }).catch(e => dlg.say('failed: ' + e.message, true));
  }

  // ---- Export ----------------------------------------------------------------------------------------------------------
  function openExport(api) {
    const dlg = openDialog('Export an offline copy');
    dlg.say('Recording the tool replies and building the page\u2026 (custom blocks need a headless browser on the host)');
    call(api.base, 'export', {spec: api.spec}).then(r => {
      if (!r || !r.ok) { dlg.say((r && (r._error || r.error)) || 'export failed', true); return; }
      const s = r.snapshot || {};
      const lines = [(r.bytes / 1e6).toFixed(2) + ' MB \u2192 ' + String(r.export || '').split('/').pop(),
        s.replies + ' tool replies recorded (' + s.declarative + ' declarative blocks run on the server; custom blocks: ' + (s.headless ? 'recorded in a headless browser' : s.replayed ? s.replayed + ' replayed from the page\u2019s call log' : 'no headless browser on the host') + ')'];
      if ((s.uncaptured || []).length) lines.push('NOT captured (will show an error offline): ' + s.uncaptured.join(', '));
      if ((s.failed || []).length) lines.push('failed: ' + s.failed.map(f => f.id + ' (' + f.error + ')').join('; '));
      if ((r.external_refs || []).length) lines.push('still references the host: ' + r.external_refs.length);
      dlg.body.append(el('div', {id: 'rk-export-info'}, lines.map(t => el('div', {text: t}))));
      dlg.say('Nothing is written until you click Write.');
      dlg.arm('Write', () => {
        dlg.say('Writing\u2026');
        call(api.base, 'export', {spec: api.spec, confirm: true}).then(w => {
          if (!w || !w.ok) { dlg.say((w && (w._error || w.error)) || 'the write failed', true); return; }
          dlg.say('Written: ' + w.export); toast('exported ' + String(w.export).split('/').pop());
          window.__reportLastExport = w;
        });
      });
    }).catch(e => dlg.say('failed: ' + e.message, true));
  }

  // ---- the badge menu --------------------------------------------------------------------------------------------------
  function closeMenu() {
    const m = document.getElementById('rk-badge-menu');
    if (m) m.remove();
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('keydown', onEsc, true);
  }
  function onOutside(ev) { const m = document.getElementById('rk-badge-menu'); if (m && !m.contains(ev.target)) closeMenu(); }
  function onEsc(ev) { if (ev.key === 'Escape') closeMenu(); }
  function kindOf(api, id) {
    const st = api.status()[id];
    if (st && st.kind) return st.kind;
    const n = document.querySelector('[data-id="' + id + '"]');
    return n ? (n.getAttribute('data-kind') || (/^H[1-6]$/.test(n.tagName) ? 'section' : n.hasAttribute('data-tool') ? 'tool' : '')) : '';
  }
  function deepLink(api, id) { return location.origin + location.pathname + location.search + (id ? '#' + id : ''); }
  function menu(api, badge, id) {
    closeMenu();
    state(api).selected = id;
    postState(api);
    const m = el('div', {id: 'rk-badge-menu', role: 'menu', style: 'position:fixed;z-index:10001;background:var(--bg-elevated,#fff);color:var(--text-primary,#222);border:1px solid var(--border,#ccc);' +
      'border-radius:6px;box-shadow:0 4px 14px rgba(0,0,0,.25);padding:4px;font-size:12px;min-width:170px'});
    const item = (label, name, fn, edit) => m.appendChild(el('button', {type: 'button', class: 'rk-btn', 'data-act': name, 'data-rk-edit': edit ? '1' : null, role: 'menuitem', text: label,
      style: 'display:block;width:100%;text-align:left;border:0;margin:0', onclick(ev) { ev.stopPropagation(); closeMenu(); fn(); }}));
    m.appendChild(el('div', {style: 'padding:2px 8px;color:var(--text-muted,#888);font-size:11px', text: 'Copied ' + id}));
    item('Copy link', 'copy-link', () => { copyText(deepLink(api, id)); toast('link copied'); });
    item('Copy id again', 'copy-id', () => copyText(id));
    item('History / diff', 'history', () => openHistory(api, id));
    item('Change\u2026', 'change', () => openChange(api, id, {}), true);
    if (NOT_EXPLAINABLE.indexOf(kindOf(api, id)) < 0) item('Explain', 'explain', () => openExplain(api, id), true);
    if (window.AppUIEmbed && api.embedded) item('Insert ' + id + ' into chat', 'chat', () => { state(api).seq += 1; postState(api, {chat_insert: id, chat_insert_seq: state(api).seq}); toast(id + ' sent to chat'); });
    document.body.appendChild(m);
    const r = badge.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 190)) + 'px';
    m.style.top = Math.min(r.bottom + 4, window.innerHeight - m.offsetHeight - 4) + 'px';
    document.addEventListener('mousedown', onOutside, true);
    document.addEventListener('keydown', onEsc, true);
    clearTimeout(m.__t); m.__t = setTimeout(closeMenu, 8000);
  }

  // ---- host hooks: page context, assistant actions, embedded state -----------------------------------------------------
  function state(api) { return api.__edit || (api.__edit = {selected: '', seq: 0}); }
  function ids(api) {
    const s = api.status(), out = [];
    document.querySelectorAll('[data-id]').forEach(n => {
      const id = n.getAttribute('data-id');
      const sec = /^H[1-6]$/.test(n.tagName) || n.getAttribute('data-kind') === 'section';
      const rec = s[id] || {};
      out.push({id, kind: sec ? 'section' : (rec.kind || n.getAttribute('data-kind') || (n.hasAttribute('data-tool') ? 'tool' : 'block')), status: sec ? null : (rec.status || null),
        title: sec ? n.textContent.replace(id, '').trim().slice(0, 100) : (rec.title || n.getAttribute('data-title') || '')});
    });
    return out;
  }
  function context(api) {
    const sel = state(api).selected || (location.hash || '').replace(/^#/, '');
    const L = ['Analysis report page (html report). spec: ' + api.spec + '   (pass exactly this as `spec` to every report.* tool)', 'title: ' + api.title + (api.editable ? '' : '   [READ-ONLY view: do not propose changes]')];
    const list = ids(api);
    const cur = list.filter(x => x.id === sel)[0];
    L.push(cur ? "SELECTED block (what 'this' / 'it' means): " + cur.id + ' ' + cur.kind + (cur.status ? ' [' + cur.status + ']' : '') + ' - ' + (cur.title || '') : 'Selected block: none');
    L.push('Sources (report-meta; use <source>.<table> in analytics/report.query SQL): ' + (Object.keys(api.sources || {}).map(k => k + ' = ' + api.sources[k]).join('; ') || '(none)'));
    L.push('Ids (id kind [status] - title):');
    list.slice(0, 140).forEach(x => L.push('  ' + x.id + ' ' + x.kind + (x.status ? ' [' + x.status + ']' : '') + ' - ' + (x.title || '')));
    const bad = list.filter(x => x.status === 'error').length;
    L.push('Stats: ' + list.length + ' ids, ' + bad + ' broken.');
    return L.join('\n');
  }
  function onAction(api, type, payload) {
    payload = payload || {};
    if (type === 'report.apply') { if (api.editable && (payload.id || (payload.change && payload.change.add))) openChange(api, payload.id || null, {change: payload.change, after: payload.after}); }
    else if (type === 'report.explain') { if (api.editable && payload.id) openExplain(api, payload.id); }
    else if (type === 'report.focus') { if (payload.id) { api.focus(String(payload.id)); state(api).selected = String(payload.id); postState(api); } }
    else if (type === 'report.history') openHistory(api, payload.id || null);
    else if (type === 'report.export') openExport(api);
  }
  function postState(api, extra) {
    if (!api.embedded || !window.AppUIEmbed || !AppUIEmbed.post) return;
    const s = {app: 'analytics/report', view: 'report', format: 'html', src: api.spec, spec: api.spec, title: api.title, ids: ids(api), sources: Object.keys(api.sources || {}),
      selected: state(api).selected || null, readonly: !api.editable, accepts: ['focus', 'change', 'explain']};
    if (extra) Object.keys(extra).forEach(k => { s[k] = extra[k]; });
    try { AppUIEmbed.post(s); } catch (e) { /* host gone */ }
  }

  function attach(api, o) {
    o = o || {};
    api.editable = true;
    api.base = o.base || '';
    api.embedded = !!o.embedded;
    api.openChange = (id, x) => openChange(api, id, x);
    api.openExplain = id => openExplain(api, id);
    api.openHistory = id => openHistory(api, id);
    api.exportReport = () => openExport(api);
    api.context = () => context(api);
    api.onAction = (type, payload) => onAction(api, type, payload);
    api.selected = () => state(api).selected || (location.hash || '').replace(/^#/, '');
    api.ids = () => ids(api);
    try {                                                                         // the toast + highlight after an Apply reloaded the page
      const j = sessionStorage.getItem('rk-applied');
      if (j) {
        const rec = JSON.parse(j);
        sessionStorage.removeItem('rk-applied');
        if (rec && rec.spec === api.spec) {
          window.__reportLastApplied = rec;
          api.ready.then(() => { toast(rec.what || 'change applied'); const t = (rec.added && rec.added[0]) || rec.note_id || (rec.touched || [])[0]; if (t) setTimeout(() => api.focus(t), 80); });
        }
      }
    } catch (e) { /* private mode */ }
    if (api.embedded && window.AppUIEmbed) {
      api.ready.then(() => postState(api));
      if (AppUIEmbed.onCommand) AppUIEmbed.onCommand(c => {
        if (!c) return;
        if (c.focus || c.id && !c.change && !c.explain) onAction(api, 'report.focus', {id: c.focus || c.id});
        else if (c.change != null && (c.id || (c.change && c.change.add))) onAction(api, 'report.apply', {id: c.id, change: c.change, after: c.after});
        else if (c.explain) onAction(api, 'report.explain', {id: c.explain === true ? c.id : c.explain});
      });
    }
    window.addEventListener('message', ev => {                                    // the start page / a host posts an action to the frame
      const d = ev.data;
      if (d && d.type === 'report.action' && d.action) onAction(api, d.action, d.payload);
    });
    return api;
  }

  return {attach, menu, openChange, openExplain, openHistory, openExport, closeDialog, context, version: 1};
})();
window.AppUIReportEdit = AppUIReportEdit;
