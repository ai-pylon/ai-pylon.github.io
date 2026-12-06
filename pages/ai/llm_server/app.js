/* LLM Chat page — a THIN mount of the SHARED AppUIChatSurface component.
 *
 * Phase 2 of the chat-UI convergence: the page no longer implements its own
 * button bar, capability object, dialogs, transport wiring or tool tree. All of
 * that now lives in ONE reusable component — window.AppUIChatSurface (shipped in
 * appui/src/content/chat-surface.js, loaded via the aiSidebar bundle) — which
 * BOTH this page and any host (e.g. the workspace sidebar) mount.
 *
 * The page is a HOST that provides the BARE capability set: it has no workspace,
 * so currentLocation / saveLink / openInContent are NOT provided (📍 / 🔗 stay
 * hidden; ↗ exports to a new tab). The server-backed capabilities (config,
 * serverHistory, jobs, steer, attachments, export) ARE provided — they're this
 * app's own ops + stream.
 *
 * Native ES module (strict mode, own scope); nothing is exposed on window. */

let app = null;
let surface = null;

// --- device-login MFA banner (AUTH_DEVICE_LOGIN #8) -------------------------
// Poll llm.login_status and, when a Microsoft sign-in is mid-flight, show a
// live banner so the user isn't guessing: the device code to enter, and — once
// the Authenticator number-match gate is reached — a big "enter N on your
// phone" prompt, plus a Resend button that re-mints the code. The number/state
// already reach login_status (it reads them back from the notify hub), so this
// is a pure page-UI consumer: NO polling of the login browser tab (that is the
// self-interference AUTH_DEVICE_LOGIN #4 warns against — status is the only
// thing we read, never the tab).
const LOGIN = {timer: null, el: null, busy: false};

async function _op(op, body) {
  try {
    const r = await fetch('/v1/apps/ai/llm_server/' + op, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body || {})});
    return await r.json();
  } catch (e) { return {error: String(e)}; }
}

function _escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g,
    c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
}

function _loginBanner() {
  if (LOGIN.el) return LOGIN.el;
  const host = document.getElementById('app-content-top') || document.body;
  const el = document.createElement('div');
  el.id = 'llm-login-banner';
  el.style.cssText = 'display:none;margin:8px 12px;padding:10px 14px;border-radius:8px;'
    + 'font:14px/1.4 system-ui,sans-serif;border:1px solid #d2a10655;background:#fff8e1;color:#5f4b00;';
  host.appendChild(el);
  LOGIN.el = el;
  return el;
}

function _renderLogin(st) {
  const el = _loginBanner();
  const state = (st && st.state) || 'none';
  // Terminal / not-signing-in states hide the banner.
  if (!st || st.error || ['authenticated', 'none', 'n/a'].indexOf(state) >= 0) {
    // surface a transient error briefly, else hide
    if (st && st.error && state === 'error') {
      el.style.display = '';
      el.style.borderColor = '#d92d3a55'; el.style.background = '#fdecea'; el.style.color = '#7a1016';
      el.innerHTML = '<b>Sign-in failed:</b> ' + _escHtml(st.error)
        + ' <button id="llm-resend" style="margin-left:8px">Try again</button>';
      _wireResend(el);
    } else {
      el.style.display = 'none';
    }
    return;
  }
  el.style.display = '';
  el.style.borderColor = '#d2a10655'; el.style.background = '#fff8e1'; el.style.color = '#5f4b00';
  let html = '';
  if (st.mfa_pending && st.mfa_number) {
    // The Authenticator number-match gate — the headline the user needs NOW.
    html = '<span style="font-size:15px">📲 <b>Approve sign-in: enter '
      + '<span style="font-size:20px;letter-spacing:1px">' + _escHtml(st.mfa_number)
      + '</span> in Microsoft Authenticator</span>';
  } else if (st.mfa_pending) {
    html = '📲 <b>Approve the sign-in request</b> in Microsoft Authenticator on your phone.';
  } else if (st.browser_complete) {
    html = '⏳ Signed in — finishing token capture…';
  } else if (st.user_code) {
    const uri = st.verification_uri || 'https://microsoft.com/devicelogin';
    html = '🔑 To sign in, open <a href="' + _escHtml(uri) + '" target="_blank" rel="noopener">'
      + _escHtml(uri) + '</a> and enter code <b style="letter-spacing:1px">'
      + _escHtml(st.user_code) + '</b>.';
  } else {
    html = 'Signing in…';
  }
  html += ' <button id="llm-resend" style="margin-left:10px">Resend</button>';
  el.innerHTML = html;
  _wireResend(el);
}

function _wireResend(el) {
  const btn = el.querySelector('#llm-resend');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    if (LOGIN.busy) return;
    LOGIN.busy = true; btn.disabled = true; const old = btn.textContent; btn.textContent = '…';
    // Re-mint the device code + re-drive the managed-browser flow. login is
    // safety=confirm, so pass confirm:true; force:true tears down a stale flow.
    await _op('login', {force: true, confirm: true});
    LOGIN.busy = false; btn.disabled = false; btn.textContent = old;
    pollLoginOnce();
  });
}

async function pollLoginOnce() {
  const st = await _op('login_status', {});
  const shown = st && st.ok !== false ? st : {state: 'none'};
  _renderLogin(shown);
  return shown;
}

function startLoginWatch() {
  if (LOGIN.timer) return;
  // ADAPTIVE BACKOFF (AUTH_DEVICE_LOGIN #16): a self-scheduling poll instead of a
  // fixed 5s interval. Poll FAST (2s) while a sign-in is actively in flight (so
  // the code / MFA number appears within ~2s), and SLOW (20s) while idle (no
  // sign-in happening) so we don't hammer login_status over a multi-minute wait
  // or when nobody's signing in. Cadence is chosen from the observed state each
  // tick: an active flow (user_code/mfa_pending/pending/browser_complete) =>
  // fast; authenticated/none/n/a/error => slow.
  const FAST = 2000, SLOW = 20000;
  const _tick = async () => {
    let st;
    try { st = await pollLoginOnce(); } catch (e) { st = null; }
    const state = (st && st.state) || 'none';
    const active = st && (st.mfa_pending || st.user_code || st.browser_complete
      || state === 'pending' || state === 'needs_human');
    LOGIN.timer = setTimeout(_tick, active ? FAST : SLOW);
  };
  LOGIN.timer = setTimeout(_tick, 0);
}

function renderContent(el) {
  surface = window.AppUIChatSurface.create({
    container: el,
    // this app's own op dispatch + catalog + SSE stream
    appBase: '/v1/apps/ai/llm_server',
    catalogBase: '/v1/apps/platform/tool_catalog',
    streamBase: '/apps/ai/llm_server/v1',
    backend: 'kiro',
    dialog: window.AppUI?.components?.Dialog,
    setStatus: (t) => app?.setStatus?.(t),
    // BARE-PAGE capability set — the server-backed features this app provides.
    // The workspace-only capabilities are intentionally omitted (a bare page has
    // no file/folder/content area): the component hides 📍/🔗 and ↗ exports.
    capabilities: {
      config: true, serverHistory: true, jobs: true, steer: true,
      attachments: true, export: true,
      currentLocation: null, saveLink: null, openInContent: null,
      // ➕ the page has no host view of its own: the user ADDS an app's context (a workspace, a DuckDB
      // file, …) - the same chips the sidebar shows next to its live page view
      contextChips: true,
    },
  });
}

app = window.AppUI.createApp({
  id: 'ai/llm_server',
  title: 'LLM Chat',
  content: {render: renderContent},
  statusBar: {left: 'Ready'},
});

// Watch for an in-flight Microsoft device sign-in and surface the code / MFA
// number / Resend in a banner (AUTH_DEVICE_LOGIN #8). Status-read only.
startLoginWatch();
