// Shared page state of the video player.
export const APP = 'office/meeting_video';
export const state = {
  app: null,
  src: '',              // the open video (a path / vfs url), '' for a local (picked) file
  title: '',
  entries: [],          // [{start, end, speaker, text}] seconds
  tracks: [],           // transcript sidecars [{file, lang, format}]
  track: null,
  metadata: {},
  videoEl: null,
  mediaHost: null,
  embedded: false,          // the OneDrive/Stream web player is shown instead of the page's own <video>
  material: [],             // documents beside the video (material.js): [{name, path, size, ext, shared}]
  materialSrc: '',          // the src that `material` was listed for
  materialTotal: 0,
  materialError: '',
  materialRecord: '',       // the library record id of the open video ('' = not a library recording)
  autoScroll: true,
  lastActiveIdx: -1,
  userSeekUntil: 0,
  clockToken: 0,
  subtitleOffsetMs: 0,
  syncKey: '',
  selection: null,      // {text, start, end, timeStart, timeEnd} - the range sent to the AI
  panels: {},
  chat: null,
  chatReady: null,
  frameHost: null,
  seenFrame: null,
  slides: [],
  slidesSource: '',
  slidesVideo: null,
  notes: [],            // [{id, t, text, by}] bookmarks (<stem>.notes.json)
  annotations: [],      // [{idx, label, text}] AI notes pinned under a cue (data, not DOM)
  chapters: [],         // [{id, start, end, title}] (LLM, stored in the folder metadata)
  slideIndex: [],       // OCR'd slides [{id, start, end, title, text, thumb}] (<stem>.slides.json)
  secondary: null,      // {file, lang, entries} a second (translated) subtitle track
  speakerFilter: '',
  query: '',            // the transcript search text
  transcriptView: null, // {refresh, reveal} handle of the virtual list
  chapterStrip: null,
};
