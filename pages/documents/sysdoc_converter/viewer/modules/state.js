// Mutable state shared by the page feature modules.
export const state = {
  shell: null,
  currentUser: (function () {
    try {
      var q = new URLSearchParams(window.location.search).get('user');
      if (q && q.trim()) return q.trim();
      var shared = window.localStorage && localStorage.getItem('appui.account.user');
      if (shared && shared.trim()) return shared.trim();
      var s = window.localStorage && localStorage.getItem('sysdoc_fs_user');
      if (s && s.trim()) return s.trim();
    } catch (e) { /* ignore */ }
    return 'alice';
  })(),
  // Hidden slides / text: the converter ops default to show_hidden=false (NEXT_ROUND #15); a ?show_hidden=1 deep
  // link keeps the old "reveal everything" review view.
  showHidden: (function () {
    try { return /^(1|true|yes|on)$/i.test(new URLSearchParams(window.location.search).get('show_hidden') || ''); }
    catch (e) { return false; }
  })(),
  statusText: '',
  viewMode: 'scroll',
  splitCount: 2,
  generation: 0,
  source: '',
  base: '',
  job: null,
  events: null,
  upload: null,
  downloadUrl: '',
  storageOrigin: null,
  lastOpenedFile: null,
  lastUploadJobId: '',
  lastUploadArtifact: '',
  pageCount: 0,
  poller: null,
  uploadedText: null,
  uploadedFormat: '',
  lastCapabilities: null,
  lastConverted: null,
  converting: false,
  downloadReady: false,
  _reportRefresh: null,
  docFrame: null,
  slideStyleEl: null,
  thumbObserver: null,
  slideNumbers: [],
  currentSlide: 0,
  keyHandler: null,
  scrollHandler: null,
  slideSeen: new Set(),
  slideHeadHtml: '',
  slidePageW: 1280,
  slidePageH: 720,
  searchMatches: [],
  searchIndex: -1,
  zoom: 1,
  fitWidth: false,
  fitPage: false,
  darkPreview: false,
  _activeRightTab: 'details',
  _docStateReady: false,
  _cvStyleEl: null,
  docShadow: null,
  _previewHtml: '',
  serverPng: false,
  _pngJob: null,
  _pngJobPromise: null,
  _snapActive: 0,
  currentView: 'html',
  slideTitles: new Map(),
  slideNotes: new Map(),
  pptxHidden: new Set(),
  slideComments: new Map(),
  streaming: false,
  streamStylesDone: false,
};
