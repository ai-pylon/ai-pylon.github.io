
export function renderDiff(ctx) {
    ctx.resultScope?.destroy();
    ctx.resultScope = AppUI.services.lifecycle.createScope();
    const output = ctx.root.querySelector('#dv-output');
    if (!output) return;

    const leftLines = ctx.leftText.split('\n');
    const rightLines = ctx.rightText.split('\n');

    if (leftLines.length === 1 && leftLines[0] === '' && rightLines.length === 1 && rightLines[0] === '') {
      output.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-muted,#888)">Paste or upload text in both panels, then click Compare</div>';
      updateStats(ctx, null);
      return;
    }

    try { ctx.diffResult = AppUI.utils.diff.changes(leftLines, rightLines); }
    catch (error) { ctx.diffResult = null; output.textContent = error.message; updateStats(ctx, null); return; }
    const stats = AppUI.utils.diff.stats(ctx.diffResult);
    updateStats(ctx, stats);

    if (ctx.viewMode === 'side') {
      renderSideBySide(ctx, output, ctx.diffResult);
    } else {
      renderUnified(ctx, output, ctx.diffResult);
    }
  }
export function renderSideBySide(ctx, container, diff) {
    let leftHtml = '';
    let rightHtml = '';

    diff.forEach(d => {
      const cls = d.type;
      if (d.type === 'equal') {
        leftHtml += `<div class="dv-line"><span class="dv-line-num">${d.leftNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.left)}</span></div>`;
        rightHtml += `<div class="dv-line"><span class="dv-line-num">${d.rightNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.right)}</span></div>`;
      } else if (d.type === 'removed') {
        leftHtml += `<div class="dv-line removed"><span class="dv-line-num">${d.leftNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.left)}</span></div>`;
        rightHtml += `<div class="dv-line empty"><span class="dv-line-num"></span><span class="dv-line-content"></span></div>`;
      } else if (d.type === 'added') {
        leftHtml += `<div class="dv-line empty"><span class="dv-line-num"></span><span class="dv-line-content"></span></div>`;
        rightHtml += `<div class="dv-line added"><span class="dv-line-num">${d.rightNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.right)}</span></div>`;
      } else if (d.type === 'changed') {
        leftHtml += `<div class="dv-line changed"><span class="dv-line-num">${d.leftNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.left)}</span></div>`;
        rightHtml += `<div class="dv-line changed"><span class="dv-line-num">${d.rightNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.right)}</span></div>`;
      }
    });

    container.innerHTML = `<div class="dv-side-by-side"><div class="dv-side-left">${leftHtml}</div><div class="dv-side-right">${rightHtml}</div></div>`;

    // Sync scroll
    const left = container.querySelector('.dv-side-left');
    const right = container.querySelector('.dv-side-right');
    let syncing = false;
    ctx.resultScope.listen(left, 'scroll', () => {
      if (syncing) return;
      syncing = true;
      right.scrollTop = left.scrollTop;
      syncing = false;
    });
    ctx.resultScope.listen(right, 'scroll', () => {
      if (syncing) return;
      syncing = true;
      left.scrollTop = right.scrollTop;
      syncing = false;
    });
  }
export function renderUnified(ctx, container, diff) {
    let html = '';
    diff.forEach(d => {
      if (d.type === 'equal') {
        html += `<div class="dv-line"><span class="dv-line-num">${d.leftNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.left)}</span></div>`;
      } else if (d.type === 'removed') {
        html += `<div class="dv-line removed"><span class="dv-line-num">${d.leftNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.left)}</span></div>`;
      } else if (d.type === 'added') {
        html += `<div class="dv-line added"><span class="dv-line-num">${d.rightNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.right)}</span></div>`;
      } else if (d.type === 'changed') {
        html += `<div class="dv-line removed"><span class="dv-line-num">${d.leftNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.left)}</span></div>`;
        html += `<div class="dv-line added"><span class="dv-line-num">${d.rightNum}</span><span class="dv-line-content">${AppUI.utils.text.esc(d.right)}</span></div>`;
      }
    });
    container.innerHTML = `<div class="dv-unified">${html}</div>`;
  }
export function updateStats(ctx, stats) {
    const el = ctx.root.querySelector('#dv-stats');
    if (!el) return;
    if (!stats) {
      el.innerHTML = '';
      return;
    }
    el.innerHTML = `
      <span class="added">+${stats.added} added</span>
      <span class="removed">-${stats.removed} removed</span>
      <span class="changed">~${stats.changed} changed</span>
    `;
  }
export function generateUnifiedText(ctx) {
    if (!ctx.diffResult) return '';
    const lines = [];
    ctx.diffResult.forEach(d => {
      if (d.type === 'equal') lines.push('  ' + d.left);
      else if (d.type === 'removed') lines.push('- ' + d.left);
      else if (d.type === 'added') lines.push('+ ' + d.right);
      else if (d.type === 'changed') {
        lines.push('- ' + d.left);
        lines.push('+ ' + d.right);
      }
    });
    return lines.join('\n');
  }
