/** Internal ChatSurface config dialog; core supplies instance dependencies. */
window._AppUIChatSurfaceConfig = (() => {
  function create({ state, Dialog, esc, call, setStatus, getChat, getBackendSel, _backendHolder, onApply }) {
    // ---- ⚙️ LLM (backend + model + tunables) --------------------------------
    async function openConfig() {
      if (!Dialog) return;
      const backendSel = getBackendSel();
      const backend = state.backend || '';
      if (!state.models[backend]) {
        let r = {};
        try { r = await call('models', {backend}, 15000); } catch (_e) { r = {}; }
        state.models[backend] = (r && r.models) || [];
      }
      const models = state.models[backend] || [];
      const body = document.createElement('div');
      body.style.cssText = 'display:flex;flex-direction:column;gap:10px;min-width:380px';

      // Backend picker (the <select> moved here from the bar). We reparent the
      // live backendSel element into the dialog so its options/selection stay
      // authoritative; on close it's detached again (kept alive for state sync).
      const beWrap = document.createElement('div');
      beWrap.innerHTML = '<div style="font-size:12px;font-weight:600;margin-bottom:4px">Backend</div>';
      backendSel.style.cssText = 'width:100%;box-sizing:border-box;background:var(--bg);color:var(--text-primary);'
        + 'border:1px solid var(--border);border-radius:var(--radius-sm);padding:6px 8px;font-size:12px';
      beWrap.append(backendSel);

      const modelOpts = ['<option value="">(backend default)</option>'].concat(models.map(m => {
        const id = (typeof m === 'string') ? m : (m.id || m.name || '');
        return '<option value="' + esc(id) + '"' + (id === state.model ? ' selected' : '') + '>' + esc(id) + '</option>';
      })).join('');
      const rest = document.createElement('div');
      rest.style.cssText = 'display:flex;flex-direction:column;gap:10px';
      rest.innerHTML =
        '<div><div id="cfg-model-label" style="font-size:12px;font-weight:600;margin-bottom:4px">Model — ' + esc(backend || '(backend)') + '</div>'
        + '<select id="cfg-model" style="width:100%;box-sizing:border-box;background:var(--bg);color:var(--text-primary);'
        + 'border:1px solid var(--border);border-radius:var(--radius-sm);padding:6px 8px;font-size:12px">' + modelOpts + '</select>'
        + (models.length ? '' : '<div style="font-size:11px;color:var(--text-muted);margin-top:3px">No model list available — the backend default is used.</div>') + '</div>'
        + '<div><div style="font-size:12px;font-weight:600;margin-bottom:4px">Temperature</div><div style="display:flex;align-items:center;gap:8px">'
        + '<input type="range" id="cfg-temp" min="0" max="2" step="0.1" value="' + (state.temperature == null ? 0.7 : state.temperature) + '" style="flex:1">'
        + '<span id="cfg-temp-val" style="font-size:12px;width:48px;text-align:right">' + (state.temperature == null ? 'default' : state.temperature) + '</span>'
        + '<label style="font-size:11px;display:flex;align-items:center;gap:4px"><input type="checkbox" id="cfg-temp-def"' + (state.temperature == null ? ' checked' : '') + '> default</label></div></div>';
      body.append(beWrap, rest);

      // ---- parallel + background tools (llm_server parallel_settings / parallel_settings_set) ------------------------------------
      // Off by default. The switches can be saved at three scopes - this app, this app's group (domain) or the whole host - and the
      // most specific saved value wins; "Inherit" removes the value saved at the chosen scope. Saved the moment a choice is made (owner
      // only; a server-side environment lock disables a switch) and applied from the NEXT message. Built with DOM calls (plain text).
      const parWrap = document.createElement('div');
      parWrap.style.cssText = 'border-top:1px solid var(--border);padding-top:8px;display:flex;flex-direction:column;gap:6px';
      const parHead = document.createElement('div');
      parHead.style.cssText = 'font-size:12px;font-weight:600';
      parHead.textContent = 'Parallel & background tools';
      const parNote = document.createElement('div');
      parNote.style.cssText = 'font-size:11px;color:var(--text-muted)';
      parNote.textContent = 'loading...';
      const SEL_CSS = 'background:var(--bg);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm);padding:3px 6px;font-size:12px';
      const scopeRow = document.createElement('label');
      scopeRow.style.cssText = 'display:flex;gap:8px;align-items:center;font-size:12px';
      const scopeLbl = document.createElement('span'); scopeLbl.textContent = 'Applies to';
      const scopeSel = document.createElement('select'); scopeSel.style.cssText = SEL_CSS + ';flex:1';
      scopeRow.append(scopeLbl, scopeSel);
      parWrap.append(parHead, scopeRow);
      const PAR_ROWS = [
        ['parallel', 'Parallel tools', 'Read several things at once and start long read-only work in the background; finished results are put into the chat.'],
        ['multi', 'Several reads in one reply', 'Independent read steps written together in one reply run together (only when parallel tools are on).'],
        ['autocontinue', 'Continue by itself', 'When background work finishes while you are idle, send the follow-up automatically (uses the model). Otherwise the composer is only pre-filled.']];
      const parSel = {};
      let parView = null;
      const profile = state.profileId || '';
      const hostApp = profile ? '' : (state.hostApp || '');       // a page without a profile: its app's scopes apply (llm_server #27)
      const yesNo = v => v ? 'on' : 'off';
      PAR_ROWS.forEach(([key, label, hint]) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;flex-direction:column;gap:2px';
        const line = document.createElement('div');
        line.style.cssText = 'display:flex;gap:8px;align-items:center;font-size:12px';
        const name = document.createElement('span'); name.style.cssText = 'flex:1'; name.textContent = label;
        const sel = document.createElement('select'); sel.style.cssText = SEL_CSS; sel.disabled = true;
        ['inherit', 'on', 'off'].forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; sel.append(o); });
        line.append(name, sel);
        const small = document.createElement('div'); small.style.cssText = 'font-size:11px;color:var(--text-muted)'; small.textContent = hint;
        const now = document.createElement('div'); now.style.cssText = 'font-size:11px';
        row.append(line, small, now); parWrap.append(row);
        parSel[key] = {sel, small, now, hint, label};
        sel.addEventListener('change', async () => {
          const scope = scopeSel.value, v = sel.value;
          const body2 = {scope, profile, host_app: hostApp, confirm: true}; body2[key] = v === 'inherit' ? null : (v === 'on');
          sel.disabled = true;
          let r = null;
          try { r = await call('parallel_settings_set', body2, 15000); } catch (e) { r = {ok: false, error: e && e.message || String(e)}; }
          if (r && r.ok) setStatus(label + ' (' + scope + '): ' + v + ' - from your next message');
          else setStatus(label + ': not changed - ' + ((r && (r.error || (r.refused && Object.values(r.refused)[0]))) || 'refused'));
          paintPar(r && r.parallel ? r : parView);
        });
      });
      parWrap.append(parNote);
      body.append(parWrap);
      function scopeLabel(sc) {
        if (!parView) return sc;
        return sc === 'app' ? 'This app (' + parView.app + ')' : sc === 'group' ? 'This app group (' + parView.group + '/...)' : 'The whole host';
      }
      scopeSel.addEventListener('change', () => paintPar(parView));
      function paintPar(r) {
        if (!r) return;
        const firstPaint = !parView;
        parView = r;
        if (firstPaint || !scopeSel.options.length) {
          scopeSel.replaceChildren();
          (r.app ? ['app', 'group', 'host'] : ['host']).forEach(sc => { const o = document.createElement('option'); o.value = sc; o.textContent = scopeLabel(sc); scopeSel.append(o); });
        }
        const scope = scopeSel.value || 'host';
        PAR_ROWS.forEach(([key]) => {
          const s = r[key] || {}, p = parSel[key];
          const saved = s[scope];                                     // true / false / null at the chosen scope
          p.sel.value = saved === true ? 'on' : (saved === false ? 'off' : 'inherit');
          p.sel.options[0].textContent = 'inherit (' + yesNo((s.inherit || {})[scope]) + ')';
          p.sel.disabled = !!s.locked;
          p.small.textContent = s.locked ? p.hint + ' (fixed by the server environment)' : p.hint;
          p.now.textContent = 'In this chat: ' + yesNo(s.value) + ' - from ' + (s.source || 'default');
          p.now.style.color = s.value ? 'var(--accent)' : 'var(--text-muted)';
        });
        parNote.textContent = 'Changes are saved immediately. Background writes are never run without you.';
      }
      (async () => {
        let r = null;
        try { r = await call('parallel_settings', {profile, host_app: hostApp}, 10000); } catch (_e) { r = null; }
        if (!r || r.ok === false) { parNote.textContent = 'not available on this server'; return; }
        paintPar(r);
      })();

      // ---- routing: fallback chain + per-backend health (llm.routing_status) --
      // Shows WHICH backend answers (default + the fallback order) and each
      // backend's live availability / any tripped circuit breaker, so a user
      // knows the resilience picture without leaving the dialog. Best-effort.
      const routingEl = document.createElement('div');
      routingEl.style.cssText = 'font-size:11px;color:var(--text-muted);border-top:1px solid var(--border);padding-top:8px';
      routingEl.innerHTML = '<div style="font-weight:600;margin-bottom:3px">Routing</div><div id="cfg-routing">loading…</div>';
      body.append(routingEl);
      (async () => {
        let rs = {};
        try { rs = await call('routing_status', {}, 10000); } catch (_e) { rs = {}; }
        const host = body.querySelector('#cfg-routing'); if (!host) return;
        if (!rs || !rs.ok) { host.textContent = 'unavailable'; return; }
        const dot = (b) => {
          const a = (rs.available || {})[b];
          const c = (rs.circuits || {})[b];
          const state2 = c && (c.state || c);
          if (state2 && /open|degraded/i.test(String(state2))) return '🟠';
          return a ? '🟢' : '⚪';
        };
        const chain = (rs.fallback_chain && rs.fallback_chain.length) ? rs.fallback_chain : (rs.default ? [rs.default] : []);
        const chainHtml = chain.map(b => dot(b) + ' ' + esc(b) + (b === rs.default ? ' <span style="opacity:.7">(default)</span>' : '')).join(' → ');
        let extra = '';
        try {
          const circuits = rs.circuits || {};
          const tripped = Object.keys(circuits).filter(k => { const s = circuits[k] && (circuits[k].state || circuits[k]); return s && /open|degraded|half/i.test(String(s)); });
          if (tripped.length) extra = '<div style="margin-top:3px;color:var(--color-warning,#e0a030)">⚠ degraded: ' + tripped.map(esc).join(', ') + '</div>';
        } catch (_e) {}
        host.innerHTML = (chainHtml || '(no chain)') + extra;
        // backend HEALTH (llm.backend_status): which backend is DOWN, since when, the next ping - so a user sees why
        // the answers come from the fallback
        let bs = {};
        try { bs = await call('backend_status', {}, 10000); } catch (_e) { bs = {}; }
        if (!bs || !bs.ok) return;
        const fmt = s => s == null ? '' : (s >= 3600 ? Math.round(s / 3600) + ' h' : s >= 60 ? Math.round(s / 60) + ' min' : Math.round(s) + ' s');
        const rows = Object.keys(bs.health || {}).map(k => {
          const h = bs.health[k] || {};
          if (h.state !== 'down') return '<div>🟢 ' + esc(k) + (h.last_ok_ago_s != null ? ' <span style="opacity:.7">ok ' + fmt(h.last_ok_ago_s) + ' ago</span>' : '') + '</div>';
          return '<div style="color:var(--color-warning,#e0a030)">🔴 ' + esc(k) + ' DOWN ' + fmt(h.down_for_s) +
            (h.next_ping_in_s != null ? ' · next ping in ' + fmt(h.next_ping_in_s) : '') +
            (h.last_error ? ' · <span title="' + esc(h.last_error) + '">' + esc(String(h.last_error).slice(0, 80)) + '</span>' : '') + '</div>';
        });
        const slots = Object.keys(bs.slots || {}).filter(b => (bs.slots[b] || {}).waiting)
          .map(b => esc(b) + ': ' + bs.slots[b].waiting + ' waiting for ' + bs.slots[b].limit + ' slot(s)');
        if (rows.length || slots.length) {
          host.insertAdjacentHTML('beforeend', '<div style="margin-top:6px;font-weight:600">Health</div>' + rows.join('') +
            (slots.length ? '<div>⏳ ' + slots.join(' · ') + '</div>' : ''));
        }
      })();

      // When the backend changes in the dialog, refresh the model list for it.
      const onBe = async () => {
        const be = backendSel.value;
        if (!state.models[be]) {
          let r = {};
          try { r = await call('models', {backend: be}, 15000); } catch (_e) { r = {}; }
          state.models[be] = (r && r.models) || [];
        }
        const ms = state.models[be] || [];
        const sel = body.querySelector('#cfg-model');
        if (sel) {
          sel.innerHTML = ['<option value="">(backend default)</option>']
            .concat(ms.map(m => { const id = (typeof m === 'string') ? m : (m.id || m.name || ''); return '<option value="' + esc(id) + '">' + esc(id) + '</option>'; })).join('');
        }
        const lbl = rest.querySelector('#cfg-model-label'); if (lbl) lbl.textContent = 'Model — ' + (be || '(backend)');
      };
      backendSel.addEventListener('change', onBe);

      const temp = body.querySelector('#cfg-temp'), tval = body.querySelector('#cfg-temp-val'), tdef = body.querySelector('#cfg-temp-def');
      temp.addEventListener('input', () => { tdef.checked = false; tval.textContent = temp.value; });
      tdef.addEventListener('change', () => { tval.textContent = tdef.checked ? 'default' : temp.value; });
      function detach() {
        // put backendSel back into an off-DOM holder so it survives dialog close
        backendSel.removeEventListener('change', onBe);
        _backendHolder.append(backendSel);
      }
      function apply() {
        state.backend = backendSel.value || state.backend;
        getChat()?.setBackend(state.backend);
        state.model = body.querySelector('#cfg-model').value || '';
        state.temperature = tdef.checked ? null : parseFloat(temp.value);
        if (state.model) getChat()?.setModel(state.model);
        setStatus('LLM: ' + (state.backend || 'default') + (state.model ? ' · ' + state.model : '') + (state.temperature == null ? '' : ' · temp ' + state.temperature));
        try { if (typeof onApply === 'function') onApply(); } catch (_e) {}
        detach();
      }
      Dialog.show({title: '⚙️ LLM', body, width: '440px', buttons: [
        {text: 'Cancel', action: detach}, {text: 'Apply', primary: true, action: apply}]});
    }
    return { openConfig };
  }
  return { create };
})();
