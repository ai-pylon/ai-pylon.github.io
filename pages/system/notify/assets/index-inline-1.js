window.AppUIReady.then(function () {
  'use strict';
  let toolbar, root, revision = '', sequence = 0, closed = false, cursor = 0, primed = false, busLive = false, timer = null, bus = null;
  const abort = new AbortController();
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function safeLink(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try { const u = new URL(value, location.href); return /^(https?:)$/.test(u.protocol) && !u.username && !u.password ? u.href : ''; } catch (_) { return ''; }
  }
  function feedback(text) { if (root) root.querySelector('#feedback').textContent = text || ''; }
  async function call(op, args = {}) {
    const result = await AppUIApi.operation('system/notify', op, args, {signal: abort.signal, timeout: 35000});
    if (!result || !result.ok) throw new Error(result?.error || result?._error || 'Notification request failed');
    return result;
  }
  function extractCode(message) { const m = /code:?\s*([A-Z0-9]{6,})/.exec(message || '') || /enter\s+([A-Z0-9]{6,})/.exec(message || ''); return m ? m[1] : ''; }
  async function render(onlyChanged = false) {
    const request = ++sequence;
    try {
      const r = await call('list', onlyChanged && revision ? {limit:100, if_rev:revision} : {limit:100});
      if (closed || request !== sequence || r.unchanged) return;
      revision = r.rev || ''; root.querySelector('#count').textContent = (r.unread || 0) + ' unread · ' + (r.count || 0) + ' total · ' + (r.level || 'ok');
      const rawItems = r.notifications || [], box = root.querySelector('#list');
      const isPinnedAction = (n) => {
        const st = n.status || '';
        const done = ['resolved','denied','expired'].includes(st);
        return !done && (n.type === 'action' || n.type === 'mfa' || (Array.isArray(n.buttons) && n.buttons.length > 0));
      };
      const items = rawItems.slice().sort((a, b) => {
        const pa = isPinnedAction(a) ? 1 : 0, pb = isPinnedAction(b) ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return (b.ts || 0) - (a.ts || 0);
      });
      box.innerHTML = items.length ? '' : '<div class="empty">No notifications.</div>';
      items.forEach(n => {
        const status = n.status || '', done = ['resolved','denied','expired'].includes(status), code = extractCode(n.message);
        const pinned = isPinnedAction(n);
        const url = safeLink(n.url || (/(https?:\/\/[^\s]+)/.exec(n.message || '') || [])[1] || '');
        const btns = Array.isArray(n.buttons) ? n.buttons.slice(0, 10) : [];
        const hasMatchingBtn = url && btns.some(b => safeLink(b.url || '') === url);
        const level = ['ok','pending','ongoing','bad'].includes(n.level) ? n.level : 'ok';
        const card = document.createElement('article'); card.className = 'card lv-' + level + (n.unread ? ' unread' : '') + (done ? ' done' : '') + (pinned ? ' is-action' : '');
        card.innerHTML = '<div class="top"><span class="title">' + esc(n.title) + '</span>' + (pinned ? '<span class="pill">action</span>' : '') + '<span class="pill">' + esc(level) + '</span>' + (status ? '<span class="pill">' + esc(status) + '</span>' : '') + (n.unread ? '<span class="pill">new</span>' : '') + '</div><div class="msg">' + esc(n.message) + '</div>' + (code ? '<div><button class="btn code" type="button" title="Copy code">' + esc(code) + '</button></div>' : '') + '<div class="acts"><span class="btn-slot" style="display:inline-flex;gap:6px;flex-wrap:wrap"></span>' + (url && !hasMatchingBtn ? '<a class="btn" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">페이지 열기 ↗</a>' : '') + '<button class="btn" type="button" data-read>Mark read</button><button class="btn" type="button" data-dismiss>Dismiss</button><span class="ts">' + esc(n.source) + ' · ' + esc(n.ts ? new Date(n.ts*1000).toLocaleString() : '') + '</span></div>';
        const action = (element, op) => { element.onclick = async () => { element.disabled = true; try { await call(op, {ids:[n.id]}); await render(); feedback(op === 'read' ? 'Marked read.' : 'Notification dismissed.'); } catch (e) { feedback(e.message); element.disabled = false; } }; };
        action(card.querySelector('[data-read]'),'read'); action(card.querySelector('[data-dismiss]'),'dismiss');
        if (code) card.querySelector('.code').onclick = async () => { try { await AppUICore.copyText(code); feedback('Code copied.'); } catch (_) { feedback('Clipboard unavailable. Select and copy the code.'); } };
        const btnSlot = card.querySelector('.btn-slot');
        btns.forEach(button => {
          const link = safeLink(button.url || '');
          if (link) { const a = document.createElement('a'); a.className = 'btn'; a.textContent = (button.label || 'Open') + ' ↗'; a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer'; btnSlot.appendChild(a); return; }
          const op = String(button.op || '').replace(/^\/+|\/+$/g, '');
          if (!/^[\w-]+(?:\/[\w-]+){2,}$/.test(op)) return;
          const b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.textContent = button.label || 'Run action'; b.disabled = done;
          b.onclick = async () => {
            if (!await AppUIDialog.confirmAsync('Run ' + b.textContent + '? Operation: ' + op)) return;
            b.disabled = true;
            try {
              const r = await AppUIApi.requestResponse('/v1/apps/' + op, Object.assign({}, button.arg || {}, {confirm:true}), {method:'POST', signal:abort.signal, decode:x=>x.json()});
              if (!r.data?.ok) throw new Error(r.data?.error || r.data?._error || 'Action failed');
              feedback('Action completed.'); await render();
            } catch (e) { feedback(e.message); b.disabled = false; }
          }; btnSlot.appendChild(b);
        });
        box.appendChild(card);
      });
    } catch (e) { if (!closed) feedback(e.message); }
  }
  function arm(ms) { clearTimeout(timer); if (!closed && !busLive) timer = setTimeout(poll, ms); }
  async function poll() {
    if (closed || busLive) return;
    try {
      const r = await call('events', primed ? {cursor,wait:25} : {cursor});
      cursor = typeof r.cursor === 'number' ? r.cursor : cursor;
      if (primed && ((r.events || []).length || r.dropped)) await render();
      primed = true; arm(300);
    } catch (_) { arm(5000); }
  }
  AppUI.createApp({id:'system-notify',title:'Notifications',content:{render(host) {
    root = document.createElement('section'); root.className = 'notify-center';
    root.innerHTML = '<div class="notify-toolbar"><h1>Notifications</h1><span id="count"></span><a href="/apps/system/tray/">Tray settings</a></div><div id="notify-actions"></div><div id="feedback" role="status"></div><div id="list" aria-label="Notification list"></div>';
    host.replaceChildren(root);
    toolbar = AppUIToolbar.create({container:root.querySelector('#notify-actions'),label:'Notification actions',items:[{id:'refresh',label:'Refresh'},{id:'readall',label:'Mark all read'},{id:'clearall',label:'Clear'},{id:'closebtn',label:'Close'}]});
  }}});
  root.querySelector('#refresh').onclick = () => void render();
  root.querySelector('#readall').onclick = async () => { try { await call('read',{ids:'*'}); await render(); feedback('All notifications marked read.'); } catch (e) { feedback(e.message); } };
  root.querySelector('#clearall').onclick = async () => { if (!await AppUIDialog.confirmAsync('Clear all notifications? This removes the notification history.')) return; try { await call('clear'); await render(); feedback('Notification history cleared.'); } catch (e) { feedback(e.message); } };
  root.querySelector('#closebtn').onclick = () => { try { if (window.pywebview?.api?.close) window.pywebview.api.close(); else window.close(); } catch (_) {} };
  void render(); arm(0);
  if (typeof window.AppUIEventBus === 'function') {
    try {
      bus = new AppUIEventBus(['app:system/notify:center']);
      bus.onAny(channel => { if (channel === 'app:system/notify:center') void render(); });
      bus.onStatus(status => { busLive = status === 'connected'; if (busLive) { clearTimeout(timer); void render(); } else arm(300); });
    } catch (_) { busLive = false; }
  }
  const safety = setInterval(() => void render(true),15000);
  window.addEventListener('pagehide', () => { closed = true; clearTimeout(timer); clearInterval(safety); abort.abort(); if (bus) bus.close(); if (toolbar) toolbar.destroy(); }, {once:true});
});
