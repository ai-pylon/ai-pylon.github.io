import {state} from "../state.js";
import {_thumbLRU,thumbPng} from "../thumbnails.js";
import {status} from "../helpers.js";
import {thumbsRail} from "../document-state.js";
import {refreshThumbObserver} from "../thumbnail-rail.js";

function setServerPng(on) {
    on = !!on;
    if (on === state.serverPng) return;
    state.serverPng = on;
    try { AppUI.utils.storage.set('sysdoc_viewer.server_png', on ? '1' : '0'); } catch (e) { /* storage */ }
    // Clear rendered thumbs so they re-render via the chosen source.
    thumbPng.forEach(v => { if (v && v.url) URL.revokeObjectURL(v.url); });
    thumbPng.clear(); _thumbLRU.length = 0;
    thumbsRail()?.querySelectorAll('.thumb-preview').forEach(p => { p.replaceChildren(); delete p.dataset.done; delete p.dataset.rendering; });
    status(on ? 'Thumbnails: server-rendered PNG.' : 'Thumbnails: client snapshot.');
    refreshThumbObserver();
  }
export {setServerPng};
