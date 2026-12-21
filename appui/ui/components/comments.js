/* AppUIComments — renders a flat/threaded comment list from an archived source.
 * create({comments, capturedAt, total})
 *   comments: [{id, author, text, date, date_text, date_precision, depth, reply_to, likes, dislikes, best, best_rank}]
 *   total:    the site's own comment count, when it differs from what was captured.
 * Best comments are listed first (with a link to their place in the thread); dates are shown as captured
 * absolute times, prefixed with "약" when they were estimated from the site's relative text. */
const AppUIComments = (() => {
  const APPROX = new Set(['estimated', 'hour', 'day']);

  function element(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function renderOne(c, {inBest = false, anchorPrefix = ''} = {}) {
    const depth = inBest ? 0 : (c.depth || 0);
    const item = element('div', 'appui-comment' + (depth > 0 ? ' appui-comment-reply' : '') + (c.best ? ' appui-comment-best' : ''));
    if (depth > 0) item.style.setProperty('--depth', depth);
    if (!inBest && c.id && anchorPrefix) item.id = anchorPrefix + c.id;
    const meta = element('div', 'appui-comment-meta');
    meta.append(element('strong', 'appui-comment-author', c.author || '익명'));
    if (c.best) meta.append(element('span', 'appui-comment-badge', 'BEST'));
    if (c.reply_to) meta.append(element('span', 'appui-comment-reply-to', '↳ ' + c.reply_to));
    if (c.date) {
      const date = element('span', 'appui-comment-date', (APPROX.has(c.date_precision) ? '약 ' : '') + c.date);
      if (c.date_text && c.date_text !== c.date) date.title = '사이트 표시: ' + c.date_text + ' (캡처 시점 기준)';
      meta.append(date);
    }
    if (c.likes || c.dislikes) {
      const votes = element('span', 'appui-comment-votes');
      if (c.likes) votes.append(element('span', 'appui-comment-up', '▲ ' + Number(c.likes).toLocaleString()));
      if (c.dislikes) votes.append(element('span', 'appui-comment-down', '▼ ' + Number(c.dislikes).toLocaleString()));
      meta.append(votes);
    }
    if (inBest && c.id && anchorPrefix) {
      const go = element('a', 'appui-comment-goto', '댓글로 가기');
      go.href = '#' + anchorPrefix + c.id;
      go.onclick = event => {
        const target = document.getElementById(anchorPrefix + c.id);
        if (!target) return;
        event.preventDefault();
        target.scrollIntoView({behavior: 'smooth', block: 'center'});
        target.classList.add('appui-comment-flash');
        setTimeout(() => target.classList.remove('appui-comment-flash'), 1600);
      };
      meta.append(go);
    }
    item.append(meta, element('p', 'appui-comment-text', c.text || ''));
    return item;
  }

  let instance = 0;
  function create({comments = [], capturedAt = '', total = null} = {}) {
    const anchorPrefix = 'appui-c' + (++instance) + '-';
    const sec = element('section', 'appui-comments');
    const dateLabel = capturedAt ? ` (${String(capturedAt).slice(0, 10)} 기준)` : '';
    const count = total && Number(total) !== comments.length
      ? `댓글 ${Number(total).toLocaleString()}개 · 저장 ${comments.length.toLocaleString()}개`
      : `댓글 ${comments.length.toLocaleString()}개`;
    sec.append(element('h4', 'appui-comments-title', count + dateLabel));

    const best = comments.filter(c => c.best).sort((a, b) => (a.best_rank || 99) - (b.best_rank || 99));
    if (best.length) {
      const box = element('div', 'appui-comments-best');
      box.append(element('h5', 'appui-comments-subtitle', '베스트 댓글'));
      for (const c of best) box.append(renderOne(c, {inBest: true, anchorPrefix}));
      sec.append(box);
    }
    const fragment = document.createDocumentFragment();
    for (const c of comments) fragment.append(renderOne(c, {anchorPrefix}));
    sec.append(fragment);
    return sec;
  }
  return {create};
})();
window.AppUIComments = AppUIComments;
