    {
      // Saved AI-CHAT transcript (.pylon-ws/chats/<id>.json) -> a readable
      // conversation view (user + assistant bubbles, markdown-rendered bot
      // replies, attachment chips) instead of raw JSON. Matches by PATH
      // (.pylon-ws/chats/*.json) AND by CONTENT (a json with {id, history[],
      // backend}) so any saved chat opens as a chat regardless of filename. The
      // plain "JSON / YAML" view is still offered in the dropdown. First (before
      // fpt/data) so a chat json DEFAULTS to this view.
      id: "chat", label: "Chat",
      match: function (n) {
        n = String(n || "").replace(/\\/g, "/");
        return /\.json$/i.test(n) && /(^|\/)\.pylon-ws\/chats\//i.test(n);
      },
      // CONTENT signature: a chat transcript json has a history array whose
      // items carry {kind:'user'|'bot', text|timeline}. Cheap substring pre-test
      // before the full parse so a big non-chat json isn't parsed needlessly.
      sniff: function (text, n) {
        if (!/\.json$/i.test(String(n || ""))) return false;
        var s = String(text || "");
        if (s.indexOf('"history"') < 0 || (s.indexOf('"kind"') < 0 && s.indexOf('"timeline"') < 0)) return false;
        var d; try { d = JSON.parse(s); } catch (e) { return false; }
        return !!(d && typeof d === "object" && Array.isArray(d.history) &&
                  d.history.length && d.history[0] && (d.history[0].kind || d.history[0].timeline));
      },
      render: _renderChatTranscript
    },
    {
      // FPT BacklogItem JSON → the FORMATTED item view (hierarchy + fields +
      // Competence Area Estimates), the same renderer the Code & Trackers dialog
      // uses. Matches a .json file whose parsed content looks like an FPT item
      // (mainReqIdentity / backlogItemType / estimatesBreakdown). First so a
      // saved FPT item DEFAULTS to this formatted view (not raw JSON); the plain
      // "JSON / YAML" renderer is still offered in the dropdown.
      id: "fpt", label: "FPT Item",
      // Default selection is by FILENAME (content isn't loaded yet), so match the
      // names FPT's save uses: "<mainReqIdentity> - <itemName>.json" (mainReqId =
      // FPTA-… or "NN NN-…/…") or the fpt-<id>.json fallback. render() still
      // JSON-parses + verifies it's an FPT item, falling back to raw otherwise.
      match: function (n) {
        n = String(n || "");
        if (!/\.json$/i.test(n)) return false;
        var base = n.split("/").pop();
        // FPT identities that _suggestName puts at the START of the filename:
        //   FPTA-MR005006-SP1 - …    |    105 65-0937/04791 - …    |    fpt-7198563.json
        return /^(FPTA-[A-Z]*\d|fpt-\d{3,}|\d{2,3}\s?\d{2}-\d)/i.test(base);
      },
      // CONTENT SIGNATURE: a .json file whose PARSED body has the FPT shape is an
      // FPT item regardless of its filename. This is the declarative version of
      // the content check render() used to do inline — now the framework can pick
      // the FPT previewer by CONTENT (e.g. a "notes.json" that is actually a saved
      // FPT item). Cheap-guarded to .json + a quick substring pre-test before the
      // full parse so a big non-FPT json isn't parsed needlessly.
      sniff: function (text, n) {
        if (!/\.json$/i.test(String(n || ""))) return false;
        var s = String(text || "");
        if (s.indexOf("mainReqIdentity") < 0 && s.indexOf("backlogItemType") < 0 &&
            s.indexOf("estimatesBreakdown") < 0 && s.indexOf("itemName") < 0) return false;
        var it; try { it = JSON.parse(s); } catch (e) { return false; }
        return !!(it && typeof it === "object" &&
                  (it.mainReqIdentity || it.backlogItemType || it.estimatesBreakdown ||
                   (it.id && it.itemName !== undefined)));
      },
      render: function (ctx) {
        var it;
        try { it = JSON.parse(ctx.src); } catch (e) { it = null; }
        var isFpt = it && typeof it === "object" &&
                    (it.mainReqIdentity || it.backlogItemType || it.estimatesBreakdown ||
                     (it.id && it.itemName !== undefined));
        if (!isFpt) {
          // Not actually an FPT item → defer to the JSON renderer via switchTo.
          try { return ctx.switchTo("data"); } catch (e) {}
          ctx.box.innerHTML = ""; var pr = document.createElement("pre");
          pr.style.cssText = "white-space:pre-wrap;padding:10px;font-size:12px"; pr.textContent = ctx.src || "";
          ctx.box.appendChild(pr); return;
        }
        var _fptUrl = _fptItemUrl(it) || (_FPT_BASE_DEFAULT + "/");
        ctx.box.innerHTML =
          '<div style="display:flex;align-items:center;gap:8px;padding:8px 18px 0;max-width:900px;margin:0 auto">' +
            '<span style="flex:1;font-size:12px;color:var(--text-muted,#9aa0a6)">FPT item · ' +
            esc(it.mainReqIdentity || ("id " + (it.id || ""))) + '</span>' +
            '<a class="ai-btn" href="' + esc(_fptUrl) + '" target="_blank" rel="noopener" ' +
            'style="font-size:12px;padding:3px 10px;text-decoration:none" ' +
            'title="Open this item on the FPT site">↗ Open in FPT</a>' +
            '<button class="fpt-refresh ai-btn" style="font-size:12px;padding:3px 10px" ' +
            'title="Re-fetch the latest data from FPT and update this file">↻ Refresh</button>' +
            '<span class="fpt-refresh-stat" style="font-size:11px;color:var(--text-muted,#9aa0a6)"></span>' +
          '</div>' +
          '<div class="fpt-item-view" style="padding:10px 18px 14px;max-width:900px;margin:0 auto;' +
          'color:var(--text-primary,#e3e5e8)"></div>';
        var view = ctx.box.querySelector(".fpt-item-view");
        view.innerHTML = '<div class="ws-hint" style="padding:10px">Loading FPT view…</div>';
        _fptView().then(function (_f) {
          try { view.innerHTML = _f.renderFptItem(it); } catch (e) { view.textContent = ctx.src; return; }
          try { _f.wireFptHierButtons(view); } catch (e) {}
        }).catch(function () { view.textContent = ctx.src; });
        // Refresh: re-fetch the item fresh, re-render, and write the updated JSON
        // back to THIS file (so the saved copy stays current). Uses the item id.
        var rbtn = ctx.box.querySelector(".fpt-refresh");
        var rstat = ctx.box.querySelector(".fpt-refresh-stat");
        if (rbtn) rbtn.onclick = function () {
          var id = it.id || (it.mainReqIdentity || "");
          if (!id) { rstat.textContent = "no id"; return; }
          rbtn.disabled = true; rstat.style.color = "var(--accent,#7aa2f7)"; rstat.textContent = "refreshing…";
          _fptFetchItem(String(id), function (fresh, err) {
            rbtn.disabled = false;
            if (!fresh) { rstat.style.color = "var(--color-danger,#ed4245)"; rstat.textContent = "failed: " + (err || "not found"); return; }
            _fptView().then(function (_f) {
              try { view.innerHTML = _f.renderFptItem(fresh); _f.wireFptHierButtons(view); } catch (e) {}
            }).catch(function () {});
            rstat.style.color = "var(--color-success,#43b581)"; rstat.textContent = "✓ updated";
            // Persist the fresh JSON back to the previewed file (best-effort).
            try {
              if (ctx.path) {
                jpost("/v1/vfs/write", { url: sshUrl(ctx.path), content: JSON.stringify(fresh, null, 2) })
                  .catch(function () {});
              }
            } catch (e) {}
          }, true);
        };
      }
    },
