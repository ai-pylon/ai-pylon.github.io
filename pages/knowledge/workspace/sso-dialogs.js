export function createSsoDialogs({ _ssoSvc, _workspaceReady, status, _dlgOpen, jpost, jget, BASE, _workEmail }) {
  function ssoLoginDialog(serviceId, onEnrolled) {
    var svc = _ssoSvc(serviceId);
    if (!svc) { status("unknown SSO service: " + serviceId); return; }
    if (!_workspaceReady()) { status("workspace not available"); return; }
    if (!(window.AppUIDialog)) { status("dialog unavailable"); return; }
    var sid = null, shotTimer = null, statusTimer = null, imgEl = null, vpW = 765, vpH = 437, esStream = null;
    var closed = false, pendingTimers = new Set();
    function later(callback, delay) {
      if (closed) return null;
      var timer = setTimeout(function () {
        pendingTimers.delete(timer);
        if (!closed) callback();
      }, delay);
      pendingTimers.add(timer);
      return timer;
    }
    function stopTimers() {
      if (shotTimer) clearInterval(shotTimer);
      if (statusTimer) clearInterval(statusTimer);
      shotTimer = statusTimer = null;
      pendingTimers.forEach(clearTimeout); pendingTimers.clear();
      if (esStream) { try { esStream.close(); } catch (e) {} esStream = null; }
    }
    function teardown() {
      if (closed) return;
      closed = true; stopTimers();
      if (sid) { try { jpost("/v1/ws/sso/stop", { sid: sid }); } catch (e) {} sid = null; }
    }
    _dlgOpen({
      title: "Sign in to " + svc.label, width: 820,
      onClose: teardown,
      render: function (body, dlg) {
        body.innerHTML =
          '<div class="ws-hint" style="margin-bottom:6px">Complete the Microsoft sign-in below (click + type as normal). ' +
            'This is the real login page, shown from your remote host — your password is never stored on the pod. ' +
            'Once signed in, this service is remembered for future fetches.</div>' +
          '<div id="sso-stat" class="ws-hint" style="margin-bottom:6px;color:var(--accent,#7aa2f7)">starting…</div>' +
          '<div id="sso-view" tabindex="0" style="position:relative;width:100%;background:#111;border:1px solid var(--border,#3f4147);' +
            'border-radius:6px;overflow:hidden;min-height:300px;outline:none">' +
            '<img id="sso-img" style="display:block;width:100%;height:auto" alt="remote login">' +
            '<div id="sso-echo" style="position:absolute;left:8px;bottom:8px;max-width:90%;padding:3px 8px;' +
              'font:12px/1.4 monospace;color:#fff;background:rgba(0,0,0,.6);border-radius:4px;display:none;' +
              'pointer-events:none"></div>' +
          '</div>';
        var statEl = body.querySelector("#sso-stat");
        var view = body.querySelector("#sso-view");
        imgEl = body.querySelector("#sso-img");
        var echoEl = body.querySelector("#sso-echo");
        function setStat(t, warn) { statEl.textContent = t; statEl.style.color = warn ? "var(--color-danger,#ed4245)" : "var(--accent,#7aa2f7)"; }
        // --- Optimistic local echo: show what the user typed immediately (the
        // keystroke still flies to the remote; this just hides the ~round-trip
        // latency so typing a 2FA code feels instant). Cleared on a fresh frame.
        var echoBuf = "", echoClear = null;
        function echo(ch) {
          echoBuf += ch;
          echoEl.textContent = echoBuf.replace(/./g, "•").slice(-40);
          echoEl.style.display = "block";
          if (echoClear) clearTimeout(echoClear);
          echoClear = later(function () { echoBuf = ""; echoEl.style.display = "none"; }, 1500);
        }
        // --- Keystroke coalescing: batch rapid chars into ONE /type (one CDP
        // Input.insertText on the remote) instead of a round-trip per key.
        var typeBuf = "", typeTimer = null;
        function flushType() {
          if (typeTimer) { clearTimeout(typeTimer); typeTimer = null; }
          if (!sid || !typeBuf) return;
          var t = typeBuf; typeBuf = "";
          sendInput("type", { text: t });
        }
        function queueType(ch) {
          typeBuf += ch; echo(ch);
          if (typeTimer) clearTimeout(typeTimer);
          typeTimer = later(flushType, 60);   // ~60ms debounce
        }
        // Send an input event and SURFACE failures — a silently-dropped relay
        // (e.g. 'no such session' after a backend restart, or a wedged tunnel)
        // was why input seemed dead. On failure, tell the user to reopen.
        var _inputDead = false;
        function sendInput(kind, payload) {
          if (!sid) return;
          jpost("/v1/ws/sso/input", { sid: sid, kind: kind, payload: payload }).then(function (r) {
            if (closed || !sid) return;
            var j = r.j || {};
            if (!(r.ok && j.ok) && !_inputDead) {
              _inputDead = true;
              setStat("input not reaching the remote (" + ((j.error) || ("HTTP " + r.status)) +
                      ") — close and reopen Sign in", true);
            } else {
              // The action likely changed the page — pull a fresh frame NOW and
              // a short burst, instead of waiting for the next poll tick, so the
              // viewer feels responsive even when the transport RTT is high.
              burstShots();
            }
          }).catch(function () {
            if (closed || !sid) return;
            if (!_inputDead) { _inputDead = true; setStat("input relay failed — close and reopen Sign in", true); }
          });
        }
        // Fire a few quick frame pulls right after an input (the page is most
        // likely changing then). Driven off shot COMPLETION (not a fixed timer)
        // so it adapts to the actual transport RTT — the next pull goes out the
        // moment the previous frame lands.
        var _burst = 0;
        function burstShots() { _burst = 6; pollShot(); }
        // Apply a shot/frame payload to the viewer (shared by SSE + polling).
        function _applyFrame(j) {
          if (closed || !sid) return;
          if (j.img) { imgEl.src = "data:image/jpeg;base64," + j.img;
            if (echoBuf) { echoBuf = ""; echoEl.style.display = "none"; } }
          if (j.w) vpW = j.w;
          if (j.h) vpH = j.h;
          _applyAutofillHint(j.af);
        }
        // SSE push-frames: one long-lived stream instead of a request per frame.
        // Falls back to interval polling if the stream errors/closes.
        var _streamOk = false;
        function startStream() {
          if (!sid || esStream) return;
          try {
            esStream = new EventSource(BASE + "/v1/ws/sso/stream?sid=" + encodeURIComponent(sid));
          } catch (e) { startPolling(); return; }
          esStream.addEventListener("frame", function (ev) {
            _streamOk = true;
            try { _applyFrame(JSON.parse(ev.data)); } catch (e) {}
          });
          esStream.addEventListener("meta", function (ev) {
            try { var j = JSON.parse(ev.data); if (j.w) vpW = j.w; if (j.h) vpH = j.h; _applyAutofillHint(j.af); } catch (e) {}
          });
          esStream.addEventListener("error", function () {
            if (closed || !sid) return;
            // network/stream error — close and fall back to polling so the
            // viewer keeps working even if SSE is proxied/buffered away.
            try { esStream.close(); } catch (e) {}
            esStream = null;
            if (!shotTimer) startPolling();
          });
        }
        function startPolling() {
          if (closed || !sid || shotTimer) return;
          shotTimer = setInterval(pollShot, FAST_MS);
          later(pollShot, 200);
        }
        // Map the agent's last autofill status into a clear viewer status line so
        // the user knows what to do (e.g. the stored password was wrong → type it)
        // instead of the viewer looking stuck. Only updates on meaningful states.
        var _lastHint = "";
        function _applyAutofillHint(af) {
          if (!af || af === _lastHint) return;
          _lastHint = af;
          if (af.indexOf("idp-error:") === 0) {
            setStat("Sign-in needs you: " + af.slice(10) + " — type your password in the viewer.", true);
          } else if (af.indexOf("pw") === 0 || af.indexOf("submit-pw") >= 0) {
            setStat("Password entered — if it didn't go through, type it here and press Enter.", false);
          } else if (af.indexOf("user") === 0 || af.indexOf("next") >= 0) {
            setStat("Email filled — continuing to password…", false);
          } else if (af === "nothing-to-fill") {
            setStat("Complete the sign-in in the viewer (type any needed password / 2FA).", false);
          }
        }
        // click → forward scaled coords to the remote viewport (flush any
        // pending typed chars first so order is preserved)
        view.addEventListener("click", function (e) {
          if (!sid || !imgEl.naturalWidth) return;
          flushType();
          var rect = imgEl.getBoundingClientRect();
          var x = Math.round((e.clientX - rect.left) / rect.width * vpW);
          var y = Math.round((e.clientY - rect.top) / rect.height * vpH);
          sendInput("click", { x: x, y: y });
          view.focus();
        });
        // keyboard → coalesced characters / immediate named keys
        view.addEventListener("keydown", function (e) {
          if (!sid) return;
          if (e.key === "Enter" || e.key === "Tab" || e.key === "Backspace") {
            flushType();   // send buffered text before the control key
            sendInput("key", { key: e.key });
            if (e.key === "Backspace") { echoBuf = echoBuf.slice(0, -1); echoEl.textContent = echoBuf.replace(/./g, "•").slice(-40); }
            e.preventDefault();
          } else if (e.key.length === 1) {
            queueType(e.key);
            e.preventDefault();
          }
        });
        // Adaptive poll cadence: frames are now cheap (buffered ~5ms, small
        // JPEG), so poll fast (~350ms) while visible; pause when the tab/dialog
        // is hidden to avoid wasted round-trips; skip if a request is in flight.
        var FAST_MS = 350, shotInFlight = false;
        function pollShot() {
          if (!sid || shotInFlight) return;
          if (document.hidden) return;
          shotInFlight = true;
          jget("/v1/ws/sso/shot?sid=" + encodeURIComponent(sid)).then(function (r) {
            shotInFlight = false;
            if (closed || !sid) return;
            if (r.ok && r.j && r.j.ok && r.j.img) { _applyFrame(r.j); }
            // during a post-input burst, immediately pull the next frame
            if (_burst > 0) { _burst--; pollShot(); }
          }).catch(function () { shotInFlight = false; });
        }
        var _enrolledHits = 0;
        function pollStatus() {
          if (!sid) return;
          jget("/v1/ws/sso/status?sid=" + encodeURIComponent(sid)).then(function (r) {
            if (closed || !sid) return;
            if (r.ok && r.j && r.j.ok && r.j.enrolled) {
              // Require TWO consecutive enrolled reads before closing — a single
              // transient reading (e.g. during a mid-2FA redirect) must not tear
              // the viewer down on the user.
              if (++_enrolledHits < 2) return;
              setStat("✓ Signed in — " + svc.label + " is now remembered.", false);
              stopTimers();
              try { jpost("/v1/ws/sso/stop", { sid: sid }); } catch (e) {}
              sid = null;
              later(function () {
                try { dlg.close(); } catch (e) {}
                status(svc.label + " signed in");
                // Re-auth loop: if a fetch triggered this sign-in, resume it now.
                if (typeof onEnrolled === "function") { try { onEnrolled(); } catch (e) {} }
              }, 1200);
            } else {
              _enrolledHits = 0;   // reset on any non-enrolled reading
            }
          }).catch(function () {});
        }
        // start the remote agent. Pass a work-email for the Entra/Glean email
        // Work email for the Entra/Glean email field. The BACKEND now resolves
        // it from Active Directory (LDAP) using the connected signum, so we no
        // longer prompt here — just pass any explicit per-service value or a
        // previously-cached one; empty is fine (backend fills it).
        var _email = svc.autofillEmail || _workEmail(false);
        jpost("/v1/ws/sso/start", { start_url: svc.start_url, profile: svc.profile, sentinel: svc.sentinel, autofill_email: _email }).then(function (r) {
          // Closing while startup is in flight must not orphan a remote session.
          if (closed) {
            if (r.ok && r.j && r.j.ok && r.j.sid) jpost("/v1/ws/sso/stop", { sid: r.j.sid });
            return;
          }
          if (!(r.ok && r.j && r.j.ok)) { setStat("could not start: " + ((r.j && r.j.error) || r.status), true); return; }
          sid = r.j.sid;
          setStat("loading the sign-in page…");
          view.focus();
          startStream();                                // SSE push-frames (primary)
          statusTimer = setInterval(pollStatus, 3000);
          later(pollShot, 500);                    // one immediate frame
        }).catch(function (e) { if (!closed) setStat("start failed: " + e.message, true); });
      },
      actions: [{ label: "Cancel" }]
    });
  }

  return { ssoLoginDialog };
}
