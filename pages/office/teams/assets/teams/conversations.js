// Teams conversations feature. Shared state and cross-feature actions are page-owned.
import { esc, callOp, fmtDate } from './helpers.js';

export function createConversations({state, actions}) {
  // --- left pane (conversations) -----------------------------------------
  function sideState(html) {
    if (!state.leftEl) return;
    state.leftEl.innerHTML = '<div class="tm-side-h">Conversations</div>' + html;
    var sb = state.leftEl.querySelector("#tm-signin"); if (sb) sb.addEventListener("click", doSignin);
    var rb = state.leftEl.querySelector("#tm-retry"); if (rb) rb.addEventListener("click", loadConvs);
  }

  async function doSignin() {
    state.app.setStatus("Opening Teams sign-in in the managed browser…");
    sideState('<div class="tm-note">A browser is opening — sign in to Teams, then <b>Retry</b>.' +
              '<div class="tm-btns"><button id="tm-retry">Retry</button></div></div>');
    var r = await callOp("signin", {});
    state.app.setStatus(r && r.ok ? "Signed in — click Retry." : ("Sign-in: " + ((r && r.error) || "see the browser")));
  }

  // The saved list is NOT live: say so on the pane (the old list looked like a working chat), and try to mint the token once.
  function staleBanner(detail) {
    if (!state.leftEl) return;
    var h = state.leftEl.querySelector(".tm-side-h");
    if (!h || state.leftEl.querySelector(".tm-stale")) return;
    h.insertAdjacentHTML("afterend", '<div class="tm-note tm-stale"><b>Saved list - not live.</b> Not signed in to Teams' +
      (detail ? '<div class="tm-sub">' + esc(detail) + '</div>' : '') +
      '<div class="tm-btns"><button id="tm-signin">Sign in to Teams</button><button id="tm-retry">Retry</button></div></div>');
    var sb = state.leftEl.querySelector("#tm-signin"); if (sb) sb.addEventListener("click", async function () { await doSignin(); loadConvs(); });
    var rb = state.leftEl.querySelector("#tm-retry"); if (rb) rb.addEventListener("click", loadConvs);
  }

  // One silent re-mint per page load (the managed browser usually still holds the session); a success reloads the list.
  async function autoSignin() {
    if (state.autoSigninTried) return;
    state.autoSigninTried = true;
    var r = await callOp("signin", {});
    if (r && r.ok) loadConvs();
  }

  async function loadConvs() {
    if (!state.leftEl) { setTimeout(loadConvs, 20); return; }

    // 1) Show the CACHED conversation list instantly (no network), if any.
    var cache = await callOp("conversations", { cached_only: true });
    var haveCache = cache && cache.ok && (cache.conversations || []).length;
    if (haveCache) {
      renderConvs(cache.conversations, true);          // true = show refreshing indicator
      state.app.setStatus(cache.count + " cached · refreshing…");
    } else {
      sideState('<div class="tm-loading">Loading… (first load may stage the browser — up to ~30s)</div>');
      state.app.setStatus("Loading Teams conversations…");
    }

    // 2) Fetch FRESH in the background.
    var r = await callOp("conversations", { page_size: 60 });
    if (r && r.ok) state.convBackward = r.backward_link || "";
    if (!r || !r.ok) {
      if (!haveCache)
        sideState('<div class="tm-note"><b>Teams unavailable.</b><div class="tm-sub">' +
          esc((r && r.error) || "no endpoint") + '</div><div class="tm-btns"><button id="tm-retry">Retry</button></div></div>');
      else { renderConvs(cache.conversations, false); state.app.setStatus("Showing cached · refresh failed"); }
      if (!haveCache) state.app.setStatus("Teams unavailable");
      return;
    }
    if (r.signed_in === false && (r.conversations || []).length) {   // the server answered from its saved list (no token)
      renderConvs(r.conversations, false);
      staleBanner(r.detail);
      state.app.setStatus("Showing saved conversations - not signed in to Teams");
      autoSignin();
      return;
    }
    if (r.signed_in === false && !(r.conversations || []).length) {
      if (!haveCache)
        sideState('<div class="tm-note"><b>Not signed in to Teams.</b><div class="tm-sub">' +
          'Sign in once in the managed browser, then retry.</div><div class="tm-btns">' +
          '<button id="tm-signin">Sign in to Teams…</button><button id="tm-retry">Retry</button></div></div>');
      else { renderConvs(cache.conversations, false); staleBanner(r.detail); state.app.setStatus("Showing cached (not signed in)"); autoSignin(); }
      if (!haveCache) state.app.setStatus("Not signed in to Teams");
      return;
    }
    if (!(r.conversations || []).length) {
      sideState('<div class="tm-note">No conversations.<div class="tm-btns"><button id="tm-retry">Retry</button></div></div>');
      state.app.setStatus("Signed in · 0 conversations"); return;
    }
    renderConvs(r.conversations, false);
    state.app.setStatus(r.count + " conversation(s)");
  }

  function renderConvs(convs, refreshing) {
    state.allConvs = convs || [];
    state.convById = {};
    state.allConvs.forEach(function (c) { state.convById[c.id] = c; });
    paintConvs(refreshing);
  }

  function convMatches(c) {
    if (state.convKindFilter !== "all") {
      var k = c.kind || (c.is_meeting ? "meeting" : "group");
      if (k !== state.convKindFilter) return false;
    }
    if (state.convFilter) {
      var hay = ((c.topic || "") + " " + (c.last_sender || "") + " " + (c.last_preview || "")).toLowerCase();
      if (hay.indexOf(state.convFilter) < 0) return false;
    }
    return true;
  }

  function paintConvs(refreshing) {
    var ind = refreshing
      ? '<span class="tm-side-ind"><span class="tm-spin"></span> refreshing…</span>' : '';
    var tabs = ["all", "meeting", "group", "oneonone"].map(function (k) {
      var lbl = { all: "All", meeting: "📅 Meetings", group: "👥 Groups", oneonone: "💬 1:1" }[k];
      return '<button class="tm-ctab' + (state.convKindFilter === k ? " on" : "") + '" data-k="' + k + '">' + lbl + '</button>';
    }).join("");
    state.leftEl.innerHTML =
      '<div class="tm-side-h">Conversations' + ind + '</div>' +
      '<div class="tm-cfilter"><input id="tm-cq" placeholder="Filter conversations…" spellcheck="false" value="' + esc(state.convFilter) + '"></div>' +
      '<div class="tm-ctabs">' + tabs + '</div>' +
      '<div class="tm-convs"></div>' +
      '<button class="tm-older tm-convs-older" id="tm-cmore">' +
        (state.convBackward ? "↓ Load older conversations" : "— no older conversations —") + '</button>';
    var list = state.leftEl.querySelector(".tm-convs");
    var shown = state.allConvs.filter(convMatches);
    if (!shown.length) {
      list.innerHTML = '<div class="tm-none">No conversations match.</div>';
    }
    shown.forEach(function (c) {
      var b = document.createElement("button"); b.className = "tm-conv"; b.dataset.cid = c.id;
      var icon = c.kind === "meeting" || c.is_meeting ? "📅" : c.kind === "oneonone" ? "💬" : "👥";
      b.innerHTML =
        '<div class="tm-conv-top"><span class="tm-topic">' +
        icon + ' ' + esc(c.topic || c.last_sender || "(chat)") + '</span>' +
        '<span class="tm-date">' + esc(fmtDate(c.last_message_ts)) + '</span></div>' +
        '<div class="tm-prev">' + (c.last_sender ? '<span class="tm-prev-who">' + esc(c.last_sender) + ': </span>' : '') +
        esc(c.last_preview || "") + '</div>';
      b.addEventListener("click", function () { selectConv(c); });
      // Prefetch cached messages on hover so the click paints instantly
      // (TODO Perf — Client [P3]).
      b.addEventListener("mouseenter", function () { prefetchConv(c.id); });
      list.appendChild(b);
    });
    var q = state.leftEl.querySelector("#tm-cq");
    if (q) q.addEventListener("input", function () {
      state.convFilter = this.value.toLowerCase();
      var sel = this.selectionStart; paintConvs(refreshing);
      var q2 = state.leftEl.querySelector("#tm-cq"); if (q2) { q2.focus(); try { q2.setSelectionRange(sel, sel); } catch (e) {} }
    });
    state.leftEl.querySelectorAll(".tm-ctab").forEach(function (t) {
      t.addEventListener("click", function () { state.convKindFilter = t.dataset.k; paintConvs(refreshing); });
    });
    var cmore = state.leftEl.querySelector("#tm-cmore");
    if (cmore) { cmore.disabled = !state.convBackward; cmore.addEventListener("click", loadOlderConvs); }
    if (state.curConv) setActive(state.curConv.id);
    var want = (state.curConv && state.curConv.id) || new URLSearchParams(location.search).get("c");
    if (want && state.convById[want] && (!state.curConv || state.curConv.id !== want)) selectConv(state.convById[want]);
  }

  var _prefetched = {};
  function prefetchConv(cid) {
    if (_prefetched[cid]) return; _prefetched[cid] = 1;
    callOp("messages", { conversation_id: cid, cached_only: true });  // warms nothing server-side but harmless; real warm below
  }

  async function loadOlderConvs() {
    if (!state.convBackward) return;
    state.app.setStatus("Loading older conversations…");
    var r = await callOp("conversations", { before: state.convBackward, page_size: 60 });
    if (!r || !r.ok) { state.app.setStatus("Could not load older: " + ((r && r.error) || "?")); return; }
    state.convBackward = r.backward_link || "";
    var add = (r.conversations || []).filter(function (c) { return !state.convById[c.id]; });
    state.allConvs = state.allConvs.concat(add);
    state.allConvs.forEach(function (c) { state.convById[c.id] = c; });
    paintConvs(false);
    state.app.setStatus(state.allConvs.length + " conversation(s)" + (state.convBackward ? " · more below" : ""));
  }

  function setActive(cid) {
    if (!state.leftEl) return;
    state.leftEl.querySelectorAll(".tm-conv").forEach(function (b) { b.classList.toggle("active", b.dataset.cid === cid); });
  }

  var _selTimer = null;
  function selectConv(c) {
    state.curConv = c; state.selectMode = false; state.selected = {}; state.backwardLink = "";
    setActive(c.id);
    try { var u = new URL(location.href); u.searchParams.set("c", c.id);
      history.replaceState({c:c.id}, "", u.pathname + u.search + u.hash); } catch (e) {}
    // Debounce rapid clicking through the list (TODO Perf — Client [P3]): only
    // the settled selection actually loads.
    if (_selTimer) clearTimeout(_selTimer);
    _selTimer = setTimeout(function () { if (state.curConv && state.curConv.id === c.id) actions.loadMsgs(); }, 120);
  }
  return { doSignin, loadConvs };
}
