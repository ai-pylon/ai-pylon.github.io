import { state } from "./state.js";
import { el } from "./helpers.js";
import { docRoot } from "./document-safety.js";
import { fleetBase } from "./fleet.js";
import { hiddenSlides } from "./document-state.js";
import { isFormatDisabled } from "./dialogs.js";

export const viewerMenu = {
      File: [
        { id: 'open_file', label: 'Open file…', shortcut: 'Ctrl+O' },
        { id: 'edit_document', label: 'Edit document', disabled: () => !/\.(md|marp|docx|pptx)$/i.test(state.source) || state.converting },
        { separator: true },
        { id: 'convert_again', label: 'Convert again', disabled: () => !state.source || state.converting },
        { id: 'cancel', label: 'Cancel conversion', disabled: () => !state.converting },
        { separator: true },
        { id: 'live_progress', label: 'Live progress', checked: () => el('stream-mode')?.checked ?? true },
        { separator: true },
        { id: 'download', label: 'Download output', disabled: () => !state.downloadReady },
        { id: 'download_original', label: 'Download original file', disabled: () => !state.lastOpenedFile && !state.source },
        { id: 'download_zip', label: 'Download as ZIP (HTML + images)', disabled: () => state.currentView === 'html' ? !docRoot() : !el('output') },
        { id: 'print', label: 'Print', disabled: () => !state.slideNumbers.length && state.currentView === 'html' },
        { id: 'export_slide', label: 'Export current slide', disabled: () => state.currentView !== 'html' || !state.slideNumbers.length },
        { id: 'copy_text', label: 'Copy text', disabled: () => state.currentView === 'html' },
      ],
      View: [
        { id: 'view_as', label: 'View as', submenu: [
          { id: 'view_html', label: 'HTML', checked: () => (el('view-format')?.value || 'html') === 'html' },
          { id: 'view_md', label: 'Markdown', checked: () => el('view-format')?.value === 'md', disabled: () => isFormatDisabled('md') },
          { id: 'view_md_marp', label: 'Markdown · Marp', checked: () => el('view-format')?.value === 'md-marp', disabled: () => isFormatDisabled('md-marp') },
          { id: 'view_md_marp_css', label: 'Markdown · Marp+CSS', checked: () => el('view-format')?.value === 'md-marp-css', disabled: () => isFormatDisabled('md-marp-css') },
          { id: 'view_md_gitlab', label: 'Markdown · GitLab', checked: () => el('view-format')?.value === 'md-gitlab', disabled: () => isFormatDisabled('md-gitlab') },
          { id: 'view_txt', label: 'Plain text', checked: () => el('view-format')?.value === 'txt' },
        ] },
        { separator: true },
        { id: 'zoom_in', label: 'Zoom in', shortcut: '+' },
        { id: 'zoom_out', label: 'Zoom out', shortcut: '-' },
        { id: 'zoom_reset', label: 'Reset zoom', shortcut: '0' },
        { id: 'fit_width', label: 'Fit width', checked: () => state.fitWidth },
        { id: 'fit_page', label: 'Fit page', checked: () => state.fitPage },
        { id: 'dark_preview', label: 'Dark preview', checked: () => state.darkPreview },
        { id: 'layout', label: 'Layout', submenu: [
          { id: 'mode_scroll', label: 'Continuous scroll', checked: () => state.viewMode === 'scroll' },
          { id: 'mode_single', label: 'Single slide', checked: () => state.viewMode === 'single' },
          { id: 'mode_split', label: 'Split (side by side)', checked: () => state.viewMode === 'split' },
          { id: 'mode_sidetext', label: 'Slides + Text', checked: () => state.viewMode === 'sidetext' },
          { separator: true },
          { id: 'split_2', label: 'Split · 2-up', checked: () => state.viewMode === 'split' && state.splitCount === 2 },
          { id: 'split_3', label: 'Split · 3-up', checked: () => state.viewMode === 'split' && state.splitCount === 3 },
          { id: 'split_4', label: 'Split · 4-up', checked: () => state.viewMode === 'split' && state.splitCount === 4 },
        ] },
        { id: 'fullscreen', label: 'Fullscreen', shortcut: 'F11' },
        { id: 'show_all_slides', label: 'Show hidden slides', disabled: () => !hiddenSlides.size },
        { id: 'server_png', label: 'Server-rendered thumbnails', checked: () => state.serverPng },
        { separator: true },
        { id: 'left', label: 'Left sidebar', checked: () => !document.querySelector('.ai-app-left')?.classList.contains('ai-app-hidden') },
        { id: 'right', label: 'Right sidebar', checked: () => !document.querySelector('.ai-app-right')?.classList.contains('ai-app-hidden') },
      ],
      Go: [
        { id: 'go_prev', label: 'Previous page', shortcut: '↑', disabled: () => state.currentView !== 'html' || !state.slideNumbers.length },
        { id: 'go_next', label: 'Next page', shortcut: '↓', disabled: () => state.currentView !== 'html' || !state.slideNumbers.length },
        { id: 'go_first', label: 'First page', shortcut: 'Home', disabled: () => state.currentView !== 'html' || !state.slideNumbers.length },
        { id: 'go_last', label: 'Last page', shortcut: 'End', disabled: () => state.currentView !== 'html' || !state.slideNumbers.length },
        { separator: true },
        { id: 'go_to', label: 'Go to page…', shortcut: 'Ctrl+G', disabled: () => state.currentView !== 'html' || !state.slideNumbers.length },
        { separator: true },
        { id: 'go_next_comment', label: 'Next comment', shortcut: 'C', disabled: () => state.currentView !== 'html' || !state.slideComments.size },
        { id: 'go_prev_comment', label: 'Previous comment', shortcut: 'Shift+C', disabled: () => state.currentView !== 'html' || !state.slideComments.size },
        { id: 'go_next_note', label: 'Next note', shortcut: 'N', disabled: () => state.currentView !== 'html' || ![...state.slideNotes.values()].some(t => (t || '').trim()) },
        { id: 'go_prev_note', label: 'Previous note', shortcut: 'Shift+N', disabled: () => state.currentView !== 'html' || ![...state.slideNotes.values()].some(t => (t || '').trim()) },
      ],
      Find: [
        { id: 'find', label: 'Find…', shortcut: 'Ctrl+F', disabled: () => !state.slideNumbers.length && state.currentView === 'html' },
        { id: 'find_next', label: 'Next match', disabled: () => !state.searchMatches.length },
        { id: 'find_prev', label: 'Previous match', disabled: () => !state.searchMatches.length },
        { id: 'find_clear', label: 'Clear', disabled: () => !state.searchMatches.length },
      ],
      Help: [
        { id: 'shortcuts', label: 'Keyboard shortcuts' },
        { id: 'about', label: 'About' },
      ],
    };
