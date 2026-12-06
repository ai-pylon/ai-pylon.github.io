// Teams messages feature. Shared state and cross-feature actions are page-owned.
import { esc, callOp } from './helpers.js';
import { createMessageView } from './message-view.js';

export function createMessages({state, actions}) {
  const { renderBar, copySelected, isAtBottom, setFetching, highlightMessage, scrollToBottom, renderMsgs, applyFind, toggleSelect } = createMessageView({state, actions, fetchMore, toggleGallery});

  function afterLoad() {
    // Deep-link to a specific message (?m=) if present; else newest at bottom.
    var wantM = new URLSearchParams(location.search).get("m");
    if (!(wantM && highlightMessage(wantM))) scrollToBottom();
  }

  async function loadMsgs() {
    renderBar();
    var oldBanner = state.contentEl.querySelector(".tm-stale"); if (oldBanner) oldBanner.remove();
    var box = state.contentEl.querySelector("#tm-msgs");
    var reqId = (state.curConv._req = (state.curConv._req || 0) + 1);
    var cid = state.curConv.id;
    // Stale-response guard (TODO #20): a late reply must match BOTH the
    // conversation we're still viewing AND the request generation. `_req` is
    // stored per-conversation OBJECT, so comparing it alone is unsafe — two
    // different conversations both start their counter at 1, so a late A
    // response (reqId=1) would pass `state.curConv._req === 1` once the user
    // switched to B (B._req=1 too) and wrongly paint A's messages into B. Gate
    // on the conversation id first, then the per-object generation.
    function stale() {
      return !state.curConv || state.curConv.id !== cid || state.curConv._req !== reqId;
    }

    // Kick the cached read AND the live fetch in PARALLEL (they're independent
    // once we know the cid) — TODO Perf — Client [P2].
    var cacheP = callOp("messages", { conversation_id: cid, cached_only: true });
    var liveP = callOp("messages", { conversation_id: cid, page_size: 30 });
    setFetching(true);

    // 1) Paint cached first (whichever returns first, usually the cache).
    var cache = await cacheP;
    if (stale()) return;   // switched conversations (or a newer load started)
    if (cache && cache.ok && (cache.messages || []).length) {
      state.curMessages = cache.messages; state.backwardLink = cache.backward_link || "";
      renderMsgs(); afterLoad();
      state.app.setStatus(state.curMessages.length + " cached · refreshing…");
    } else {
      box.innerHTML = '<div class="tm-loading">Loading messages… (first load may stage the browser)</div>';
    }

    // 2) Live result merges + re-renders.
    var r = await liveP;
    if (stale()) return;
    setFetching(false);
    if (r && r.ok && (r.signed_in === false || r.stale)) {
      // Token/session expired mid-session, or the live fetch failed and the server answered from its SAVED messages:
      // show them, but say so on the pane (a saved copy looked like a live chat) and try one silent re-sign-in.
      if (r.messages && r.messages.length) { state.curMessages = r.messages; state.backwardLink = r.backward_link || ""; renderMsgs(); }
      var bar = state.contentEl.querySelector("#tm-msgs");
      if (bar && !state.contentEl.querySelector(".tm-stale")) bar.insertAdjacentHTML("beforebegin", '<div class="tm-note tm-stale"><b>Saved messages - not live.</b> ' +
        (r.signed_in === false ? 'Not signed in to Teams.' : 'The live fetch failed.') + (r.detail ? ' <span class="tm-sub">' + esc(r.detail) + '</span>' : '') + '</div>');
      state.app.setStatus("Teams session expired - showing saved messages. Use View > Sign in to refresh.");
      if (r.signed_in === false && !state.autoSigninTried) { state.autoSigninTried = true; callOp("signin", {}).then(function (s) { if (s && s.ok && !stale()) loadMsgs(); }); }
      return;
    }
    if (!r || !r.ok) {
      if (!state.curMessages.length) box.innerHTML = '<div class="tm-empty">' + esc((r && r.error) || "failed") + '</div>';
      else state.app.setStatus((r && r.stale ? "Showing cached (offline): " : "") + ((r && r.error) || "refresh failed"));
      return;
    }
    var atBottom = isAtBottom();
    state.curMessages = r.messages || [];
    state.backwardLink = r.backward_link || "";
    renderMsgs();
    // keep the user anchored: jump to bottom only if they were already there
    // (or it's the first load with no prior cache view).
    if (atBottom) afterLoad();
    var nf = r.fetched != null ? (" · +" + r.fetched + " fetched") : "";
    state.app.setStatus(state.curMessages.length + " message(s)" + (state.backwardLink ? " · more above" : "") + nf);
  }

  // Client-side filter over LOADED messages (TODO UX [P2]): dim non-matches,
  // highlight matches; empty filter clears.

  async function fetchMore() {
    if (!state.curConv || !state.backwardLink) return;
    var box = state.contentEl.querySelector("#tm-msgs");
    var prevH = box.scrollHeight, prevTop = box.scrollTop;
    state.app.setStatus("Loading older messages…");
    var r = await callOp("messages", { conversation_id: state.curConv.id, before: state.backwardLink, page_size: 30 });
    if (!r || !r.ok) { state.app.setStatus("Could not load older: " + ((r && r.error) || "?")); return; }
    var older = r.messages || [];
    state.backwardLink = r.backward_link || "";
    if (!older.length) { state.backwardLink = ""; renderMsgs(); state.app.setStatus("No older messages."); return; }
    // PREPEND older history (both are ascending; older batch goes in front).
    state.curMessages = older.concat(state.curMessages);
    renderMsgs();
    // keep the user's view anchored where they were (don't jump to bottom).
    box.scrollTop = box.scrollHeight - prevH + prevTop;
    state.app.setStatus(state.curMessages.length + " message(s)" + (state.backwardLink ? " · more above" : ""));
  }

  async function toggleGallery() {
    if (!state.curConv) return;
    var box = state.contentEl.querySelector("#tm-msgs");
    box.innerHTML = '<div class="tm-loading">Loading attachments…</div>';
    var r = await callOp("gallery", { conversation_id: state.curConv.id, page_size: 50 });
    if (!r || !r.ok) { box.innerHTML = '<div class="tm-empty">' + esc((r && r.error) || "failed") + '</div>'; return; }
    if (!(r.files || []).length) { box.innerHTML = '<div class="tm-empty">No attachments in this conversation. ' +
      '<button id="tm-back" class="tm-link">Back to messages</button></div>';
      box.querySelector("#tm-back").addEventListener("click", renderMsgs); return; }
    box.innerHTML = '<div class="tm-gal-head">Attachments (' + r.count + ') ' +
      '<button id="tm-back" class="tm-link">← messages</button></div><div class="tm-gallery"></div>';
    var g = box.querySelector(".tm-gallery");
    (r.files || []).forEach(function (f) {
      var card = document.createElement(f.url ? "a" : "div"); card.className = "tm-gcard";
      if (f.url) { card.href = f.url; card.target = "_blank"; card.rel = "noopener"; }
      var icon = f.kind === "recording" ? "📹" : f.kind === "image" ? "🖼" : "📎";
      card.innerHTML = (f.thumbnail ? '<img class="tm-gthumb" src="' + esc(f.thumbnail) + '" alt="">' :
        '<div class="tm-gicon">' + icon + '</div>') +
        '<div class="tm-gname">' + esc(f.name || "attachment") + '</div>' +
        '<div class="tm-gmeta">' + esc(f.kind) + (f.sender ? " · " + esc(f.sender) : "") + '</div>';
      g.appendChild(card);
    });
    box.querySelector("#tm-back").addEventListener("click", renderMsgs);
    state.app.setStatus(r.count + " attachment(s)");
  }
  return { renderBar, loadMsgs, highlightMessage, toggleSelect, fetchMore, toggleGallery };
}
