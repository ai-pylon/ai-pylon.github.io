import { mountContent } from "./modules/content-body.js";
import { viewerMenu } from "./modules/menu.js";
import { onAction } from "./modules/on-action.js";
import { mountReady } from "./modules/mount-ready.js";
// appui-global-guard: ready-loaded -- bootstrap.js imports this after AppUIReady.
// Viewer entry point; feature modules retain the conversion and reading behavior.
import { state } from './modules/state.js';
import "./modules/navigation.js";
import "./modules/helpers.js";
import "./modules/zoom.js";
import "./modules/search.js";
import "./modules/clipboard.js";
import "./modules/document-safety.js";
import "./modules/print.js";
import "./modules/side-text.js";
import "./modules/bundle-export.js";
import "./modules/fleet.js";
import { saveDocState } from "./modules/document-state.js";
import "./modules/dialogs.js";
import { mountSidebarToggles } from "./modules/shell-controls.js";
import "./modules/open.js";
import { populateThumbRail } from "./modules/thumbnail-rail.js";
import { renderCommentsTab, updateComments } from "./modules/comments.js";
import { renderDetails, renderFormats, renderNotesTab, renderOutlineTab, renderSlidesTab } from "./modules/regions.js";
import { renderOutlineList } from "./modules/outline.js";
import { renderReportGapTab } from "./modules/reports.js";
import { renderAssistantTab } from "./modules/assistant.js";
import "./modules/conversion.js";
import { updateDetails } from "./modules/details.js";
import { updateNotes } from "./modules/annotations.js";
import "./modules/thumbnails.js";
import "./modules/raster.js";
import "./modules/bundle-read.js";
import "./modules/streaming.js";
import "./modules/docx-layout.js";
import "./modules/rendering.js";
import "./modules/convert.js";

state.shell = AppUI.createApp({
    id: 'sysdoc_editor',
    title: 'SysDoc Editor',
    leftSidebar: { width: 200, tabs: [
      { id: 'slides', label: 'Slides', active: true, render: renderSlidesTab, activate: () => populateThumbRail() },
      { id: 'outline', label: 'Outline', render: renderOutlineTab, activate: () => renderOutlineList() },
      // Files tab removed: file upload/management is owned by remote-ws + the
      // file/vfs app. This page focuses on CONVERSION + reading of the
      // document handed to it, not browsing/managing a file store.
    ] },
    content: { render: mountContent },
    rightSidebar: { width: 280, tabs: [
      { id: 'details', label: 'Details', active: true, render: renderDetails, activate: () => { state._activeRightTab = 'details'; saveDocState(); updateDetails(state.slideNumbers.length || null); renderFormats(); } },
      { id: 'notes', label: 'Notes', render: renderNotesTab, activate: () => { state._activeRightTab = 'notes'; saveDocState(); updateNotes(); } },
      { id: 'comments', label: 'Comments', render: renderCommentsTab, activate: () => { state._activeRightTab = 'comments'; saveDocState(); updateComments(); } },
      { id: 'report', label: 'Report', render: renderReportGapTab, activate: () => { state._activeRightTab = 'report'; saveDocState(); } },
      // AI assistant — the manifest chat_profile "documents/sysdoc_converter.editor"
      // mounted here grounded in the VIEWER's open document + current slide/page.
      { id: 'assistant', label: '🤖 Assistant', render: renderAssistantTab, activate: () => { state._activeRightTab = 'assistant'; saveDocState(); } },
    ] },
    statusBar: { right: mountSidebarToggles },
    menu: viewerMenu,
    onAction: onAction,
    onReady: mountReady,
  });
