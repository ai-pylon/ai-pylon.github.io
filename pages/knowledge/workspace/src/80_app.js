  // ---------- content ---------- //
  function renderContent(host) {
    // Use the shell's DESIGNED content-layout: a FIXED top band
    // (#app-content-top) + a SCROLLABLE body (#app-content-body). This page's
    // template mounts a bare <main id="app-content"> (no sub-regions), so BUILD
    // the regions inside it once: make #app-content a flex column (content-
    // layout) and add a fixed top + scrolling body. The per-file header mounts
    // into the top (stays put); the preview/editor mount into the body (scroll).
    var top = document.getElementById("app-content-top");
    var body = document.getElementById("app-content-body");
    if (!body) {
      // build the regions inside the bare content host
      host.classList.add("content-layout");
      host.style.cssText = "display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden";
      host.innerHTML =
        '<div id="app-content-top" class="content-top" style="flex-shrink:0"></div>' +
        '<div id="app-content-body" class="content-body" style="flex:1;min-height:0;overflow:auto"></div>';
      top = host.querySelector("#app-content-top");
      body = host.querySelector("#app-content-body");
    }
    state._contentHost = body;
    state._contentTop = top || null;
    // The WELCOME screen renders into the body (scrolls if long).
    body.innerHTML =
      '<div style="padding:30px;max-width:620px;margin:0 auto;color:var(--text-primary,#e3e5e8)">' +
        '<h2>Workspace</h2>' +
        '<p class="ws-hint">Your data + kiro live on the remote (' + esc(state.host || "—") + '). ' +
        'This is a thin UI: a detached kiro agent runs on the remote and survives restarts.</p>' +
        '<ol class="ws-hint" style="line-height:1.9">' +
          '<li><b>Sign in</b> (Account menu) with your AD signum/password.</li>' +
          '<li><b>Open</b> a remote path in the left tree (e.g. /repo/you/...).</li>' +
          '<li><b>Select a folder</b> → sets a reference mount kiro looks at.</li>' +
          '<li><b>Chat</b> (right) with kiro — it works in your workspace, references the mount.</li>' +
        '</ol></div>';
  }

  // Self-healing accessor for the scroll BODY region. A shell re-render can wipe
  // #app-content (detaching our built regions); rebuild them if the body is gone
  // so the fixed-top + scroll-body structure always exists. Returns the body el.
  function _contentBody() {
    var b = state._contentHost;
    if (b && b.isConnected) return b;
    var host = document.getElementById("app-content");
    if (!host) return null;
    var top = host.querySelector("#app-content-top");
    var body = host.querySelector("#app-content-body");
    if (!body) {
      host.classList.add("content-layout");
      host.style.cssText = "display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden";
      host.innerHTML =
        '<div id="app-content-top" class="content-top" style="flex-shrink:0"></div>' +
        '<div id="app-content-body" class="content-body" style="flex:1;min-height:0;overflow:auto"></div>';
      top = host.querySelector("#app-content-top");
      body = host.querySelector("#app-content-body");
    }
    state._contentHost = body;
    state._contentTop = top || null;
    return body;
  }
