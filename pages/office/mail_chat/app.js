/* Mail Chat: a chat relayed by e-mail (Gmail <-> work Outlook). The page sends from this host's Gmail and picks the
 * signed answers up again; the work laptop's office/mail_chat.poll answers them. */
(function () {
  var ROOT = location.pathname.split('/apps/')[0];
  var POLL_MS = 30000;

  async function op(name, args) {
    var r = await fetch(ROOT + '/v1/apps/office/mail_chat/' + name, {
      method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-Confirm': 'true'},
      body: JSON.stringify(args || {}),
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || j.ok === false) throw new Error(j.error || j._error || ('HTTP ' + r.status));
    return j;
  }

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }

  function render(host) {
    host.innerHTML = '';
    var wrap = el('div', {style: 'max-width:760px;margin:16px auto;display:flex;flex-direction:column;gap:10px'});
    var state = el('div', {style: 'font-size:12px;opacity:.75'}, 'Checking…');
    var log = el('div', {style: 'border:1px solid var(--ai-border,#ccc);border-radius:8px;padding:10px;min-height:260px;' +
                                 'max-height:60vh;overflow:auto;display:flex;flex-direction:column;gap:8px'});
    var row = el('div', {style: 'display:flex;gap:8px'});
    var input = el('textarea', {rows: '2', placeholder: 'Message (sent by e-mail; an answer takes a minute or two)',
                                style: 'flex:1;resize:vertical;padding:6px'});
    var send = el('button', {type: 'button', class: 'ai-btn ai-btn-primary'}, 'Send');
    var check = el('button', {type: 'button', class: 'ai-btn'}, 'Check now');
    row.appendChild(input); row.appendChild(send); row.appendChild(check);
    wrap.appendChild(state); wrap.appendChild(log); wrap.appendChild(row);
    host.appendChild(wrap);

    function show(messages) {
      log.innerHTML = '';
      (messages || []).forEach(function (m) {
        var mine = m.dir === 'q';
        var b = el('div', {style: 'align-self:' + (mine ? 'flex-end' : 'flex-start') + ';max-width:80%;padding:6px 10px;' +
                                   'border-radius:8px;white-space:pre-wrap;background:' + (mine ? 'var(--ai-accent-soft,#e8f0fe)' : 'var(--ai-surface-2,#f3f3f3)')});
        b.appendChild(el('div', {style: 'font-size:11px;opacity:.6'},
          (mine ? 'you' : 'work') + ' · ' + new Date((m.at || 0) * 1000).toLocaleString()));
        b.appendChild(el('div', null, m.text || ''));
        log.appendChild(b);
      });
      log.scrollTop = log.scrollHeight;
    }

    async function refresh(pick) {
      try {
        var r = pick ? await op('inbox', {}) : await op('messages', {});
        show(r.messages);
        if (pick) state.textContent = 'Checked ' + new Date().toLocaleTimeString() +
          (r.new && r.new.length ? ' · ' + r.new.length + ' new' : '') +
          (r.skipped && r.skipped.length ? ' · ' + r.skipped.length + ' ignored' : '');
      } catch (e) { state.textContent = 'Error: ' + e.message; }
    }

    send.onclick = async function () {
      var text = input.value.trim();
      if (!text) return;
      send.disabled = true;
      try { await op('send', {text: text, confirm: true}); input.value = ''; await refresh(false); state.textContent = 'Sent; waiting for the answer…'; }
      catch (e) { state.textContent = 'Not sent: ' + e.message; }
      send.disabled = false;
    };
    check.onclick = function () { refresh(true); };

    op('status', {}).then(function (s) {
      state.textContent = s.ready_to_send ? 'Ready (answers are checked every 30 s)' :
        'Not ready: ' + [!s.key && 'no signing key', !s.gmail_connected && 'Gmail not connected',
                         !(s.config || {}).work && 'no work address'].filter(Boolean).join(', ');
    }).catch(function (e) { state.textContent = 'Error: ' + e.message; });
    refresh(false);
    setInterval(function () { if (!document.hidden) refresh(true); }, POLL_MS);
  }

  window.AppUI.createApp({
    id: 'office/mail_chat', title: 'Mail Chat',
    content: {render: render},
    statusBar: {left: 'Mail Chat'},
  });
})();
