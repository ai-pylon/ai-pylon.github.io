/* AppUIComments — renders a flat/threaded comment list from an archived source. */
const AppUIComments = (() => {
  function create({comments = [], capturedAt = ''} = {}) {
    const sec = document.createElement('section');
    sec.className = 'appui-comments';
    const dateLabel = capturedAt ? ` (${String(capturedAt).slice(0, 10)} 기준)` : '';
    const h = document.createElement('h4');
    h.className = 'appui-comments-title';
    h.textContent = `댓글 ${comments.length}개${dateLabel}`;
    sec.append(h);
    const fragment = document.createDocumentFragment();
    for (const c of comments) {
      const depth = c.depth || 0;
      const item = document.createElement('div');
      item.className = 'appui-comment' + (depth > 0 ? ' appui-comment-reply' : '');
      if (depth > 0) item.style.setProperty('--depth', depth);
      const meta = document.createElement('div');
      meta.className = 'appui-comment-meta';
      const author = document.createElement('strong');
      author.className = 'appui-comment-author';
      author.textContent = c.author || '익명';
      meta.append(author);
      if (c.date) {
        const date = document.createElement('span');
        date.className = 'appui-comment-date';
        date.textContent = c.date;
        meta.append(date);
      }
      const text = document.createElement('p');
      text.className = 'appui-comment-text';
      text.textContent = c.text || '';
      item.append(meta, text);
      fragment.append(item);
    }
    sec.append(fragment);
    return sec;
  }
  return {create};
})();
window.AppUIComments = AppUIComments;
