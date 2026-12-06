  // Media player and transcription policy; no source-editor or layout state.
  function _createMediaPreview({ box, api, sshUrl, esc, jpost, refreshWorkspace }) {
    // MEDIA (audio/video): play inline by STREAMING the file bytes via GET
    // /v1/vfs/raw (the browser's native <audio>/<video> handles range requests,
    // decode, and caching). A Transcribe action calls the STREAM (Graph) STT
    // backend (/api/stt/stream) — cloud-based Microsoft Stream transcription
    // that supports many languages (incl. Korean) with a language hint — instead
    // of the local SAPI backend (en-US only → "no speech detected" on Korean).
    // This replaces the old behavior where media fell through to the Raw/text
    // previewer and the open flow tried to read the binary AS TEXT.
    function showMediaUrl(mediaPath, e2) {
      var raw = api("/v1/vfs/raw") + "?url=" + encodeURIComponent(sshUrl(mediaPath));
      var fn = String(mediaPath).split("/").pop() || "media";
      var isVid = /^(mp4|m4v|mov|webm|mkv|avi)$/i.test(e2 || "");
      // SIZE GUARD: a multi-GB video shouldn't auto-stream on a slow/metered link
      // (even with preload="metadata" a seek pulls ranges, and some codecs the
      // browser can't range-seek will try the whole file). Probe the size cheaply
      // via a range:0-0 GET (Content-Range carries the total), and above a soft
      // cap show a "large file — stream anyway / download" choice instead of
      // mounting the player immediately. Best-effort: on any probe failure we
      // just render the player (current behavior).
      var _SOFT_CAP = 500 * 1024 * 1024;   // 500 MB
      function _render(forceStream) {
        _renderMediaPlayer(forceStream);
      }
      // Probe size first; render the player (or the oversize prompt) from the result.
      fetch(raw, { method: "GET", headers: { Range: "bytes=0-0" }, credentials: "same-origin" })
        .then(function (r) {
          var total = 0;
          try {
            var cr = r.headers.get("Content-Range") || "";   // "bytes 0-0/12345"
            var m = /\/(\d+)\s*$/.exec(cr);
            if (m) total = parseInt(m[1], 10) || 0;
            if (!total) { var cl = r.headers.get("Content-Length"); if (cl && (r.status === 200)) total = parseInt(cl, 10) || 0; }
          } catch (e) {}
          if (total && total > _SOFT_CAP) { _renderOversize(total); return; }
          _render(false);
        })
        .catch(function () { _render(false); });

      function _fmtMB(n) { return (n / 1048576).toFixed(0) + " MB"; }
      function _renderOversize(total) {
        box.innerHTML =
          '<div style="padding:16px 18px;max-width:640px;margin:0 auto">' +
            '<div style="font-size:13px;font-weight:600;color:var(--text-primary,#e3e5e8);margin-bottom:8px;word-break:break-word">🎵 ' + esc(fn) + '</div>' +
            '<div style="font-size:12px;color:var(--text-muted,#9aa0a6);margin-bottom:12px">This is a large media file (' + esc(_fmtMB(total)) + '). Streaming it over a slow link can be heavy. Stream it anyway, or download it.</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
              '<button id="ws-media-stream" class="ai-btn ai-btn-primary" style="font-size:12px">▶ Stream anyway</button>' +
              '<a class="ai-btn" style="font-size:12px;text-decoration:none" href="' + esc(raw) + '" download="' + esc(fn) + '">⇩ Download</a>' +
            '</div>' +
          '</div>';
        try { var b = box.querySelector("#ws-media-stream"); if (b) b.onclick = function () { _render(true); }; } catch (e) {}
      }

      function _renderMediaPlayer(forceStream) {
      // `forceStream` is only informational here (the player is the same); kept
      // so the oversize path can mount the full player on explicit confirmation.
      var player = isVid
        ? '<video controls preload="metadata" style="max-width:100%;max-height:60vh;background:#000" src="' + esc(raw) + '"></video>'
        : '<audio controls preload="metadata" style="width:100%;max-width:640px" src="' + esc(raw) + '"></audio>';
      var _langs = [["en", "English"], ["", "Auto-detect"], ["ko", "Korean"], ["ja", "Japanese"], ["zh", "Chinese"], ["sv", "Swedish"]];
      var _langSel = '<select id="ws-stt-lang" class="ai-input" title="Transcription language" style="font-size:11px;padding:2px 4px">' +
        _langs.map(function (l) { return '<option value="' + l[0] + '"' + (l[0] === "en" ? " selected" : "") + '>' + l[1] + '</option>'; }).join("") + '</select>';
      box.innerHTML =
        '<div style="padding:16px 18px;max-width:760px;margin:0 auto">' +
          '<div style="font-size:13px;font-weight:600;color:var(--text-primary,#e3e5e8);margin-bottom:10px;word-break:break-word">🎵 ' + esc(fn) + '</div>' +
          player +
          '<div style="margin-top:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<button id="ws-stt-btn" class="ai-btn ai-btn-primary" style="font-size:12px">⠿ Transcribe (Stream)</button>' +
            _langSel +
            '<span id="ws-stt-stat" style="font-size:11px;color:var(--text-muted,#9aa0a6)"></span>' +
          '</div>' +
          '<div id="ws-stt-out" style="margin-top:10px;white-space:pre-wrap;word-break:break-word;font-size:13px;' +
            'line-height:1.5;color:var(--text-primary,#e3e5e8);background:var(--bg-elevated,#2b2d31);' +
            'border:1px solid var(--border,#3f4147);border-radius:8px;padding:10px 12px;display:none"></div>' +
          '<div id="ws-media-err" style="margin-top:8px;font-size:11px;color:var(--color-danger,#ed4245)"></div>' +
        '</div>';
      var mediaEl = box.querySelector("audio,video");
      if (mediaEl) mediaEl.onerror = function () {
        var e = box.querySelector("#ws-media-err");
        if (!e) return;
        e.textContent = "Couldn't stream this media file — checking why…";
        // Probe the raw route to distinguish a real stream failure from an
        // online-only OneDrive placeholder (409 cloud_placeholder) so the message
        // is accurate + actionable, not a misleading "unsupported codec".
        try {
          fetch(raw, { method: "GET", headers: { Range: "bytes=0-0" }, credentials: "same-origin" })
            .then(function (r) {
              if (r.status === 409) {
                return r.json().then(function (j) {
                  e.textContent = (j && j.error) ||
                    "This file is online-only (not downloaded from OneDrive). Open it in OneDrive/Explorer to download it, then retry — or use Download / Open with.";
                }).catch(function () {
                  e.textContent = "This file is online-only (not downloaded from OneDrive). Download it first, or use Open with.";
                });
              }
              e.textContent = "Couldn't stream this media file (unsupported codec, or the raw route is unavailable). Use Download / Open with.";
            })
            .catch(function () {
              e.textContent = "Couldn't stream this media file (unsupported codec, or the raw route is unavailable). Use Download / Open with.";
            });
        } catch (ex) {
          e.textContent = "Couldn't stream this media file (unsupported codec, or the raw route is unavailable). Use Download / Open with.";
        }
      };
      // Subtitle sidecar + existing-transcript auto-load. We derive the sibling
      // base (<stem>) and, best-effort (HEAD via a range:0-0 GET so we don't pull
      // the whole file), check for a <stem>.vtt (attach as a <track> on video) and
      // a <stem>.txt (show the previously-saved transcript in the output pane so a
      // re-opened media file shows its transcript without re-transcribing).
      (function () {
        var _stem = String(mediaPath).replace(/\.[^.\/]+$/, "");
        function _rawOf(p) { return api("/v1/vfs/raw") + "?url=" + encodeURIComponent(sshUrl(p)); }
        function _exists(p, cb) {
          // range:0-0 → 206 with 1 byte (or 200) if present; 404/4xx if not.
          fetch(_rawOf(p), { method: "GET", headers: { Range: "bytes=0-0" }, credentials: "same-origin" })
            .then(function (r) { cb(r.ok || r.status === 206 || r.status === 200); })
            .catch(function () { cb(false); });
        }
        // .vtt → <track> (video only; <audio> has no visible track UI)
        if (mediaEl && isVid) {
          _exists(_stem + ".vtt", function (ok) {
            if (!ok) return;
            try {
              var tr = document.createElement("track");
              tr.kind = "subtitles"; tr.label = "Captions"; tr.srclang = "en";
              tr.src = _rawOf(_stem + ".vtt"); tr.default = true;
              mediaEl.appendChild(tr);
            } catch (e) {}
          });
        }
        // .txt → show the saved transcript in the output pane
        _exists(_stem + ".txt", function (ok) {
          if (!ok) return;
          fetch(_rawOf(_stem + ".txt"), { credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.text() : ""; })
            .then(function (t) {
              t = String(t || "").trim();
              if (!t) return;
              var out = box.querySelector("#ws-stt-out");
              var stat = box.querySelector("#ws-stt-stat");
              if (out) { out.style.display = ""; out.textContent = t; }
              if (stat) { stat.style.color = "var(--text-muted,#9aa0a6)"; stat.textContent = "↳ saved transcript (" + (_stem.split("/").pop()) + ".txt)"; }
            }).catch(function () {});
        });
      })();
      // Transcribe via the STREAM (Graph) backend. It reads a real FS PATH, so
      // strip the vfs:// prefix (local self-FS files are bare vfs://<abs path>).
      var btn = box.querySelector("#ws-stt-btn");
      if (btn) btn.onclick = function () {
        var out = box.querySelector("#ws-stt-out");
        var stat = box.querySelector("#ws-stt-stat");
        var langEl = box.querySelector("#ws-stt-lang");
        var lang = langEl ? langEl.value : "en";
        var _fsPath = String(sshUrl(mediaPath)).replace(/^vfs:\/\/(ssh:\/\/[^/]+\/)?/, "");
        if (!_fsPath) { if (stat) stat.textContent = "couldn't resolve the file path"; return; }
        btn.disabled = true;
        if (stat) { stat.style.color = "var(--accent,#7aa2f7)"; stat.textContent = "transcribing via Stream (uploads to OneDrive, may take a while)…"; }
        if (out) { out.style.display = ""; out.textContent = ""; }
        var body = { path: _fsPath };
        if (lang) body.language = lang;   // '' = auto-detect
        _sttStream(body, out, function (ok, msg) {
          btn.disabled = false;
          if (stat) { stat.style.color = ok ? "var(--color-success,#43b581)" : "var(--color-danger,#ed4245)"; stat.textContent = msg; }
        }, mediaPath);
      };
      }
    }
    // POST /api/stt/stream (Microsoft Stream / Graph) — cloud transcription that
    // supports many languages. It's a plain JSON response (not SSE): it uploads
    // the file to OneDrive, runs Stream transcription, and returns the text. The
    // response may be {transcript, segments}, {result:{transcript}}, {result:"…"},
    // {text}, or a bare string — unwrap permissively (mirrors the stt page).
    function _sttStream(body, out, done, _savePath) {
      var base = _sttBase();
      fetch(base + "/api/stt/stream", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }).then(function (resp) {
        return resp.json().then(function (j) { return { ok: resp.ok, status: resp.status, j: j }; });
      }).then(function (r) {
        var j = r.j || {};
        if (!r.ok) { done(false, "STT " + r.status + ": " + (j.error || "")); if (out) out.textContent = j.error || ""; return; }
        if (j._error || j.error) {
          var em = j._error || j.error;
          if (out) out.textContent = em;
          done(false, "STT: " + em);
          return;
        }
        var text = "";
        if (typeof j === "string") text = j;
        else if (j.transcript) text = j.transcript;
        else if (j.text) text = j.text;
        else if (j.result != null) text = (typeof j.result === "string") ? j.result : (j.result.transcript || j.result.text || "");
        text = String(text || "");
        if (text.trim()) {
          if (out) out.textContent = text;
          var nseg = (j.segments && j.segments.length) || (j.result && j.result.segments && j.result.segments.length) || 0;
          // SAVE the transcript CO-LOCATED next to the audio as <stem>.txt (same
          // pattern as the pptx→.html/.md twins), so the result persists and is
          // openable later — not just shown transiently. Best-effort; the on-
          // screen text is authoritative even if the write fails.
          if (_savePath) {
            try {
              var _txtUrl = String(_savePath).replace(/\.[^.\/]+$/, "") + ".txt";
              jpost("/v1/vfs/write", { url: sshUrl(_txtUrl), content: text })
                .then(function (w) {
                  if (w && w.j && w.j.ok) {
                    try { refreshWorkspace(); } catch (e) {}
                    done(true, "✓ saved " + (_txtUrl.split("/").pop()) + (nseg ? " (" + nseg + " segments)" : ""));
                  } else {
                    done(true, "✓ done (couldn't save the .txt: " + ((w && w.j && w.j.error) || "write failed") + ")");
                  }
                })
                .catch(function (e) { done(true, "✓ done (save failed: " + (e && e.message) + ")"); });
              return;
            } catch (e) { /* fall through to plain done */ }
          }
          done(true, "✓ done" + (nseg ? " (" + nseg + " segments)" : ""));
          return;
        }
        // No transcript text. The Stream(Graph) backend is upload-then-manual: it
        // returns {status:'uploaded', message, editor_url} WITHOUT a transcript
        // (it uploads to OneDrive, then the captions are generated in the Stream
        // editor). Surface THAT honestly (+ a link) instead of a vague 'empty'.
        if (j.status === "uploaded" || j.editor_url || j.message) {
          var msg = j.message || "Uploaded to OneDrive — generate captions in the Stream editor.";
          if (out) {
            out.innerHTML = esc(msg) +
              (j.editor_url ? ('<br><a href="' + esc(j.editor_url) + '" target="_blank" rel="noopener" style="color:var(--accent,#5865f2)">Open Stream editor →</a>') : "");
          }
          done(false, "uploaded — finish in the Stream editor (this backend doesn't auto-transcribe)");
          return;
        }
        if (out) out.textContent = "(no transcript returned)";
        done(false, "no transcript — the Stream backend returned nothing usable");
      }).catch(function (e) {
        done(false, "STT unreachable: " + (e && e.message) + " — is the STT service running + Graph signed in?");
      });
    }
    // Resolve the STT service base URL. On the ai-pylon PLATFORM the app shares
    // the origin (/api/… routes locally). As a decoupled standalone (remote_ws
    // on its own port) the STT tool is NOT local — point at the platform via
    // window.STT_URL if injected, else the same host on the platform port 9090
    // (the documented default), else same-origin as a last resort.
    function _sttBase() {
      try { if (window.STT_URL) return String(window.STT_URL).replace(/\/+$/, ""); } catch (e) {}
      try {
        if (/\/pages\//.test(window.location.pathname)) return window.location.origin;   // platform page
        return window.location.protocol + "//" + window.location.hostname + ":9090";      // standalone → platform
      } catch (e) { return ""; }
    }
    return { showMediaUrl: showMediaUrl };
  }
