// Teams page composition. Feature modules share one live state object.
import { esc } from './teams/helpers.js';
import { createConversations } from './teams/conversations.js';
import { createMessages } from './teams/messages.js?v=1';
import { createInteractions } from './teams/interactions.js';
import { createMedia } from './teams/media.js';
import { createExports } from './teams/exports.js?v=2';

export function mountTeams() {
  const state = {
    contentEl: null,
    leftEl: null,
    rightEl: null,
    curConv: null,
    convById: {},
    selectMode: false,
    selected: {},
    curMessages: [],
    backwardLink: "",
    convBackward: "",
    allConvs: [],
    convFilter: "",
    convKindFilter: "all",
    msgFilter: "",
    app: null,
  };
  const actions = {renderRight};
  Object.assign(actions, createConversations({state, actions}));
  Object.assign(actions, createMessages({state, actions}));
  Object.assign(actions, createInteractions({state, actions}));
  Object.assign(actions, createMedia());
  Object.assign(actions, createExports({state, actions}));

  state.app = AppUI.createApp({
    id: "integrations-teams", title: "Teams",
    menu: {
      View: [ { id: "refresh", label: "Refresh conversations" }, { id: "signin", label: "Sign in to Teams…" } ],
      Conversation: [
        { id: "fetchmore", label: "Fetch more messages" },
        { id: "gallery", label: "Toggle gallery (attachments)" },
        { id: "select", label: "Toggle select mode" },
        { separator: true },
        { id: "export_file", label: "Export to Markdown file…" },
        { id: "export_vfs", label: "Export to workspace / VFS…" },
        { id: "dump_all", label: "Dump all (whole history to the first message)" },
      ],
    },
    onAction: function (_m, id) {
      if (id === "refresh") actions.loadConvs();
      else if (id === "signin") actions.doSignin();
      else if (id === "fetchmore") actions.fetchMore();
      else if (id === "gallery") actions.toggleGallery();
      else if (id === "select") actions.toggleSelect();
      else if (id === "export_file") actions.exportFile();
      else if (id === "export_vfs") actions.exportVfs();
      else if (id === "dump_all") actions.dumpAll();
    },
    leftSidebar: { width: 310, render: function (el) { state.leftEl = el; } },
    rightSidebar: { width: 300, tabs: [
      // Details — the existing conversation-details pane (unchanged: it still
      // renders through state.rightEl + renderRight(), called on conv change).
      { id: "tm-details", label: "Details", closable: false,
        render: function (el) { state.rightEl = el; renderRight(); } },
      // Assistant — the AI chat as a 2nd tab (manifest chat_profile
      // "office/teams.assistant"). Teams owns its right sidebar, so the chat is
      // a sibling TAB, not an #app-right drop-in.
      { id: "tm-ai", label: "🤖 Assistant", closable: false,
        render: function (el) {
          el.textContent = "Loading assistant…";
          if (!(window.AppUIAssets && window.AppUIAssets.load)) return;
          window.AppUIAssets.load("feedback", "aiSidebar").then(function () {
            if (!(window.AppUIChatPanel && window.AppUIChatPanel.mountProfile)) { el.textContent = "Assistant unavailable."; return; }
            el.textContent = "";
            window.AppUIChatPanel.mountProfile(el, "office/teams.assistant", {
              context: function () {
                if (!state.curConv) return "No conversation open.";
                var c = state.curConv;
                return "Current conversation: " + (c.topic || c.name || c.id || "(untitled)")
                  + " — " + ((state.curMessages || []).length) + " messages loaded";
              },
            });
          }).catch(function () { el.textContent = "Assistant failed to load."; });
        } },
    ]},
    content: { render: function (el) { state.contentEl = el; el.classList.add("tm-content");
      el.innerHTML = '<div class="tm-bar" id="tm-bar"></div><div class="tm-msgs" id="tm-msgs">' +
        '<div class="tm-empty">Pick a conversation on the left.</div></div>'; } },
    statusbar: {},
  });

  // --- right pane (conversation details) (TODO UX [P3]) ------------------
  function renderRight() {
    if (!state.rightEl) return;
    if (!state.curConv) { state.rightEl.innerHTML = '<div class="tm-rpane"><div class="tm-rempty">No conversation selected.</div></div>'; return; }
    var c = state.curConv;
    var kind = c.kind || (c.is_meeting ? "meeting" : "group");
    var imgCount = 0, fileCount = 0, people = {};
    (state.curMessages || []).forEach(function (m) {
      (m.images || []).forEach(function () { imgCount++; });
      (m.files || []).forEach(function () { fileCount++; });
      if (m.sender) people[m.sender] = (people[m.sender] || 0) + 1;
    });
    var top = Object.keys(people).sort(function (a, b) { return people[b] - people[a]; }).slice(0, 8);
    state.rightEl.innerHTML =
      '<div class="tm-rpane">' +
      '<div class="tm-rh">Details</div>' +
      '<div class="tm-rrow"><span>Type</span><b>' + esc(kind) + '</b></div>' +
      '<div class="tm-rrow"><span>Loaded</span><b>' + (state.curMessages || []).length + ' msgs</b></div>' +
      '<div class="tm-rrow"><span>Images</span><b>' + imgCount + '</b></div>' +
      '<div class="tm-rrow"><span>Files</span><b>' + fileCount + '</b></div>' +
      '<div class="tm-rh">People</div>' +
      '<div class="tm-rpeople">' + (top.length ? top.map(function (p) {
        return '<div class="tm-rperson">' + esc(p) + ' <span>' + people[p] + '</span></div>'; }).join("")
        : '<div class="tm-rempty">—</div>') + '</div>' +
      '<div class="tm-rbtns"><button id="r-gallery">🖼 Attachments</button></div>' +
      '</div>';
    var gb = state.rightEl.querySelector("#r-gallery"); if (gb) gb.addEventListener("click", actions.toggleGallery);
  }

  actions.loadConvs();
}

mountTeams();
