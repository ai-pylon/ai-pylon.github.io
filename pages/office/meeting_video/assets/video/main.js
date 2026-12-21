// office/meeting_video page: the shell (Downloads | video | Transcript / Info / AI), menus, drag & drop and the
// ?src= / ?url= deep links. Ported from v1 pages/media/video/modules/app.js + layout.js.
import {state} from './state.js';
import {setStatus} from './util.js';
import {onSrcLoaded, onTranscript, openLocalFiles, openSrc, pickLocalFiles, seek} from './player.js';
import {renderChapterStrip, renderOutlinePanel} from './chapters.js';
import {addNoteAt, exportMeetingNotes, indexSlides, loadSidecars, makeChapters, translateDialog} from './extras.js';
import {clearAnnotations, copyTranscript, exportSRT, renderTranscriptPanel} from './transcript.js';
import {renderDownloadControls, renderLibrary, samePath, startDownload} from './library.js';
import {renderFiles, revealInTree} from './files.js';
import {loadMaterial, renderMaterial} from './material.js';
import {renderInfoPanel} from './info.js';
import {renderSlidesPanel} from './slides.js';
import {extractActionItems, renderAIPanel, summarizeSelection, explainCurrentSlide} from './ai.js?v=4';

function renderBody(body) {
  const owner = AppUI.services.lifecycle.createViewScope({host: body});
  const area = document.createElement('div'); area.id = 'vp-video-area'; area.className = 'vp-video-wrap';
  const empty = document.createElement('div'); empty.className = 'vp-empty';
  empty.innerHTML = '<h2>\ud83c\udfac Video player</h2>' +
    '<p>Pick a recording in the library (or the workspace tree) on the left, paste a recording link above, or drop a video (+ its .vtt) here.</p>' +
    '<p style="font-size:11px">Downloads SharePoint / Stream / Teams recordings with their subtitles.</p>';
  area.append(empty);
  body.replaceChildren(area);
  owner.listen(area, 'video:explain-slide', explainCurrentSlide);
  owner.listen(area, 'video:layout', renderChapterStrip);
  owner.add(() => { if (state.mediaHost === area) { state.clockToken++; state.videoEl?.pause?.(); state.videoEl = null; state.mediaHost = null; } });
  const dnd = AppUI.components.DnD;
  if (dnd?.makeDropZone) {
    owner.add(dnd.makeDropZone(area, {effectAllowed: 'copy', canDrop: () => owner.current(),
      onHover: () => { area.style.borderColor = 'var(--accent)'; },
      onLeave: () => { area.style.borderColor = ''; },
      onDrop: (data, event) => { area.style.borderColor = ''; if (data._type === 'external') openLocalFiles(event.dataTransfer?.files); }}));
  }
  // deep links: ?src=<path|vfs url> opens a file (the previewer / a bookmark), ?url=<link> downloads one
  AppUI.services.lifecycle.wait(owner, 0, {isCurrent: owner.current}).then(current => {
    if (!current) return;
    const q = new URLSearchParams(location.search);
    const src = q.get('src') || q.get('path');
    const url = q.get('url');
    const t = parseFloat(q.get('t') || '');
    if (src) openSrc(src).then(() => {          // ?t=<seconds>: a VIS node / citation opens at its moment
      const v = state.videoEl;
      if (!v || !Number.isFinite(t) || t <= 0) return;
      if (v.readyState >= 1) seek(t); else v.addEventListener('loadedmetadata', () => seek(t), {once: true});
    });
    else if (url && /^https?:\/\//i.test(url)) {
      const input = document.getElementById('vp-url'); if (input) input.value = url;
      startDownload(url);
    }
  });
  return () => owner.destroy();
}

function setSpeed(rate) {
  AppUI.utils.storage.set('vp-speed', String(rate));
  if (state.videoEl) state.videoEl.playbackRate = rate;
  const sel = document.getElementById('vp-speed'); if (sel) sel.value = String(rate);
  setStatus('Speed ' + rate + 'x');
}

state.app = AppUI.createApp({
  id: 'media-video',
  title: '\ud83c\udfac Video',
  leftSidebar: {title: 'Videos', width: 260, tabs: [
    {id: 'library', label: 'Library', active: true, render: renderLibrary},
    {id: 'files', label: 'Files', render: renderFiles},
  ]},
  rightSidebar: {title: 'Transcript & AI', width: 380, tabs: [
    {id: 'transcript', label: 'Transcript', active: true, render: el => { state.panels.transcript = el; return renderTranscriptPanel(el); }},
    {id: 'info', label: 'Info', render: el => { state.panels.info = el; return renderInfoPanel(el); }},
    {id: 'material', label: 'Material', render: el => { state.panels.material = el; renderMaterial(el); }},
    {id: 'outline', label: 'Outline', render: el => { state.panels.outline = el; return renderOutlinePanel(el); }},
    {id: 'slides', label: 'Slides', render: el => { state.panels.slides = el; return renderSlidesPanel(el); }},
    {id: 'ai', label: 'AI', render: el => { state.panels.ai = el; return renderAIPanel(el); }},
  ]},
  menu: {
    File: [
      {id: 'open_local', label: 'Open local files...'},
      {id: 'copy_transcript', label: 'Copy transcript'},
      {id: 'export_srt', label: 'Export SRT...'},
      {id: 'export_notes', label: 'Export meeting notes (.summary.md)'},
      {id: 'export_notes_docx', label: 'Export meeting notes (+ .docx)'},
    ],
    Playback: [
      {id: 'speed_1', label: 'Speed 1x'},
      {id: 'speed_15', label: 'Speed 1.5x'},
      {id: 'speed_2', label: 'Speed 2x'},
    ],
    AI: [
      {id: 'ai_action_items', label: 'Extract action items...'},
      {id: 'ai_summarize', label: 'Summarize selection'},
      {id: 'ai_clear', label: 'Clear annotations'},
      {id: 'ai_chapters', label: 'Generate chapters'},
      {id: 'ai_index_slides', label: 'Index slides (OCR)'},
      {id: 'ai_translate', label: 'Translate subtitles...'},
      {id: 'ai_note', label: 'Add note at current time'},
    ],
  },
  onAction(_menu, id) {
    if (id === 'open_local') pickLocalFiles();
    else if (id === 'copy_transcript') copyTranscript();
    else if (id === 'export_srt') exportSRT();
    else if (id === 'speed_1') setSpeed(1);
    else if (id === 'speed_15') setSpeed(1.5);
    else if (id === 'speed_2') setSpeed(2);
    else if (id === 'ai_action_items') extractActionItems();
    else if (id === 'ai_summarize') summarizeSelection();
    else if (id === 'ai_clear') clearAnnotations();
    else if (id === 'ai_chapters') makeChapters({refresh: state.chapters.length > 0});
    else if (id === 'ai_index_slides') indexSlides();
    else if (id === 'ai_translate') translateDialog();
    else if (id === 'ai_note') addNoteAt();
    else if (id === 'export_notes') exportMeetingNotes();
    else if (id === 'export_notes_docx') exportMeetingNotes({docx: true});
  },
  // the download bar chooses WHAT to show: AppUI leaves out a navigation region in a preview (?embed=1&panes=content,right)
  content: {top: {render: renderDownloadControls, navigation: true}, body: {render: renderBody}},
  statusBar: {},
});

onTranscript(() => {
  if (state.panels.transcript?.isConnected) renderTranscriptPanel(state.panels.transcript);
  if (state.panels.info?.isConnected) renderInfoPanel(state.panels.info);
  if (state.panels.slides?.isConnected) renderSlidesPanel(state.panels.slides);
  if (state.panels.outline?.isConnected) renderOutlinePanel(state.panels.outline);
  if (state.panels.material?.isConnected) renderMaterial(state.panels.material);
  renderChapterStrip();
  document.querySelectorAll('.vp-lib-item').forEach(b => b.classList.toggle('active', samePath(b.dataset.src, state.src)));
});
onSrcLoaded(loadSidecars);
onSrcLoaded(revealInTree);
onSrcLoaded(loadMaterial);
