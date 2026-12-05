import { state } from './state.js';
import { el } from "./helpers.js";
import { gotoSlide, markCurrent } from "./navigation.js";

// --- Comments (right sidebar tab) --------------------------------------
  // Show review comments for the current slide (author, time, text, replies).
  // Comments come from the converter's data-comments attribute (PPTX modern/
  // legacy comments), parsed into slideComments on ingest.
  function renderCommentsTab(panel) {
    panel.replaceChildren();
    const host = document.createElement('div');
    host.id = 'comments';
    host.className = 'comments';
    host.setAttribute('aria-label', 'Slide comments');
    panel.appendChild(host);
    updateComments();
  }
  function _fmtCommentDate(s) {
    if (!s) return '';
    const d = new Date(s);
    return isNaN(d) ? '' : d.toLocaleString();
  }
  // Human "2 days ago" style relative time (falls back to '' for bad input).
  function _relCommentDate(s) {
    if (!s) return '';
    const d = new Date(s); if (isNaN(d)) return '';
    const secs = Math.round((Date.now() - d.getTime()) / 1000);
    const abs = Math.abs(secs);
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800],
                   ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [name, span] of units) {
      if (abs >= span) {
        const v = Math.round(secs / span);
        const nm = Math.abs(v) === 1 ? name : name + 's';
        return v > 0 ? `${v} ${nm} ago` : `in ${-v} ${nm}`;
      }
    }
    return 'just now';
  }
  // Deck-wide "all comments" toggle state (per session).
  let _commentsAllMode = false;
  function _appendCommentItem(host, c, opts) {
    const item = document.createElement('div'); item.className = 'comment-item';
    const meta = document.createElement('div'); meta.className = 'comment-meta';
    const who = document.createElement('span'); who.className = 'comment-author'; who.textContent = c.author || 'Author';
    const when = document.createElement('span'); when.className = 'comment-date';
    when.textContent = _relCommentDate(c.created) || _fmtCommentDate(c.created);
    when.title = _fmtCommentDate(c.created);
    meta.append(who, when);
    item.appendChild(meta);
    if (opts && opts.slide != null) {
      // Deck-wide view: clicking the item jumps to its slide.
      item.classList.add('is-clickable');
      const badge = document.createElement('button');
      badge.type = 'button'; badge.className = 'comment-jump';
      badge.textContent = `Slide ${opts.slide}`;
      badge.addEventListener('click', () => { gotoSlide(opts.slide); markCurrent(opts.slide); });
      meta.insertBefore(badge, meta.firstChild);
    }
    const body = document.createElement('div'); body.className = 'comment-body'; body.textContent = c.text || '';
    item.appendChild(body);
    (c.replies || []).forEach(r => {
      const rep = document.createElement('div'); rep.className = 'comment-reply';
      const rmeta = document.createElement('div'); rmeta.className = 'comment-meta';
      const rwho = document.createElement('span'); rwho.className = 'comment-author'; rwho.textContent = r.author || 'Author';
      const rwhen = document.createElement('span'); rwhen.className = 'comment-date';
      rwhen.textContent = _relCommentDate(r.created) || _fmtCommentDate(r.created);
      rwhen.title = _fmtCommentDate(r.created);
      rmeta.append(rwho, rwhen);
      const rbody = document.createElement('div'); rbody.className = 'comment-body'; rbody.textContent = r.text || '';
      rep.append(rmeta, rbody);
      item.appendChild(rep);
    });
    host.appendChild(item);
  }
  function updateComments() {
    const host = el('comments'); if (!host) return;
    if (!state.slideNumbers.length) { host.innerHTML = '<p class="doc-hint">Open a document to see its comments.</p>'; return; }
    // Total comment count across the deck (for the toggle + empty state).
    let total = 0; state.slideComments.forEach(v => { total += (v || []).length; });
    host.replaceChildren();
    // Toggle row: current slide <-> whole deck (only shown when >1 slide has comments).
    if (total) {
      const bar = document.createElement('div'); bar.className = 'comments-toolbar';
      const t = document.createElement('button');
      t.type = 'button'; t.className = 'comments-mode-toggle';
      t.textContent = _commentsAllMode ? 'Show current slide' : `Show all (${total})`;
      t.addEventListener('click', () => { _commentsAllMode = !_commentsAllMode; updateComments(); });
      bar.appendChild(t);
      host.appendChild(bar);
    }
    if (_commentsAllMode) {
      if (!total) { host.insertAdjacentHTML('beforeend', '<p class="doc-hint">No comments in this document.</p>'); return; }
      state.slideNumbers.forEach(n => {
        const list = state.slideComments.get(n) || []; if (!list.length) return;
        const head = document.createElement('div'); head.className = 'comments-head';
        head.textContent = `Slide ${n} · ${list.length} comment${list.length === 1 ? '' : 's'}`;
        host.appendChild(head);
        list.forEach(c => _appendCommentItem(host, c, { slide: n }));
      });
      return;
    }
    const n = state.currentSlide || state.slideNumbers[0];
    const list = state.slideComments.get(n) || [];
    if (!list.length) { host.insertAdjacentHTML('beforeend', `<p class="doc-hint">No comments on slide ${n}.</p>`); return; }
    const head = document.createElement('div');
    head.className = 'comments-head';
    head.textContent = `Slide ${n} · ${list.length} comment${list.length === 1 ? '' : 's'}`;
    host.appendChild(head);
    list.forEach(c => _appendCommentItem(host, c));
  }
export { renderCommentsTab, updateComments };

