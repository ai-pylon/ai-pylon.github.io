  // Saved-chat transcript view. Live-session loading is supplied by the host.
  function _createChatTranscriptPreview({esc, loadLive}) {
    return function render(ctx) {
        var owned = ctx.box.firstChild;
        function current() { return ctx.box.firstChild === owned; }
        var doc;
        try { doc = JSON.parse(ctx.src); } catch (e) { doc = null; }
        if (!doc || typeof doc !== "object") { try { return ctx.switchTo("data"); } catch (e) {} ctx.fail("Not a chat transcript."); return; }
        // LIVE POINTER: a link file carries {chat_ref:<session>} — load the
        // CURRENT transcript for that session so the link always reflects the
        // latest state. Fall back to the embedded history snapshot if the live
        // load fails (offline / session gone). A plain saved transcript has no
        // chat_ref → render it directly.
        if (doc.chat_ref && loadLive) {
          try {
            Promise.resolve(loadLive(doc.chat_ref))
              .then(function (j) {
                var live = (j && j.ok && Array.isArray(j.history) && j.history.length) ? j : null;
                var merged = live ? Object.assign({}, doc, live, { title: doc.title || (live && live.title) }) : doc;
                _renderChatDoc(merged, true, !!live);
              })
              .catch(function () { _renderChatDoc(doc, true, false); });
            // Show the snapshot immediately while the live load is in flight.
            _renderChatDoc(doc, false, false);
            return;
          } catch (e) { /* fall through to direct render */ }
        }
        _renderChatDoc(doc, false, false);

        function _renderChatDoc(doc, isLiveResult, wasLive) {
        if (!current()) return;
        var hist = doc && Array.isArray(doc.history) ? doc.history : null;
        if (!hist) { try { return ctx.switchTo("data"); } catch (e) {} ctx.fail("Not a chat transcript."); return; }
        var botHtml = function (t) {
          try { return ctx.mdToHtmlUml(String(t || "")); } catch (e) { return esc(String(t || "")); }
        };
        var _liveBadge = (doc.chat_ref ? ('<span style="font-size:10px;color:#fff;background:' +
          (wasLive ? "var(--color-success,#43b581)" : "var(--text-muted,#9aa0a6)") +
          ';border-radius:8px;padding:0 6px;margin-left:6px" title="live link to an ongoing conversation">\uD83D\uDD17 live' +
          (isLiveResult && !wasLive ? " (snapshot)" : "") + '</span>') : "");
        var head = '<div style="display:flex;align-items:center;gap:8px;padding:10px 18px 0;max-width:900px;margin:0 auto">' +
          '<span style="flex:1;font-size:13px;font-weight:600;color:var(--text-primary,#e3e5e8)">' +
          esc(doc.title || "Conversation") + _liveBadge + '</span>' +
          '<span style="font-size:11px;color:var(--text-muted,#9aa0a6)">' +
          esc([doc.backend, doc.model].filter(Boolean).join(" \u00b7 ")) +
          (doc.updated_at ? (" \u00b7 " + esc(new Date(doc.updated_at).toLocaleString())) : "") + '</span></div>';
        var rows = hist.map(function (m) {
          var isUser = (m.kind === "user");
          var txt = m.text;
          if (!txt && Array.isArray(m.timeline)) {
            txt = m.timeline.filter(function (s) { return s && s.text; }).map(function (s) { return s.text; }).join("\n\n");
          }
          var att = "";
          if (m.attached && (m.attached.name || m.attached.url)) {
            att = '<div style="margin-top:6px;font-size:11px;color:var(--text-muted,#9aa0a6)">\uD83D\uDCCE ' +
              esc(m.attached.name || (String(m.attached.url).split("/").pop())) + '</div>';
          }
          var who = isUser ? "You" : ((_altBackend() && doc.backend === _altBackend().id) ? (_altBackend().label || doc.backend) : "Assistant");
          var bubbleBg = isUser ? "var(--bg-accent-subtle,#2b3a55)" : "var(--bg-elevated,#2b2d31)";
          var body = isUser ? ('<div style="white-space:pre-wrap;word-break:break-word">' + esc(String(txt || "")) + '</div>')
                            : ('<div class="fs-mdview" style="line-height:1.55">' + botHtml(txt) + '</div>');
          return '<div style="margin:10px auto;max-width:900px">' +
            '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin:0 2px 3px">' + esc(who) + '</div>' +
            '<div style="padding:10px 14px;border-radius:10px;background:' + bubbleBg + ';' +
            'color:var(--text-primary,#e3e5e8);font-size:13px;border:1px solid var(--border,#3f4147)">' +
            body + att + '</div></div>';
        }).join("");
        ctx.box.innerHTML = head + '<div class="ws-chat-transcript" style="padding:4px 18px 18px">' + rows + '</div>';
        owned = ctx.box.firstChild;
        try { ctx.renderPlantumlBlocks(ctx.box); } catch (e) {}
        }
    };
  }
