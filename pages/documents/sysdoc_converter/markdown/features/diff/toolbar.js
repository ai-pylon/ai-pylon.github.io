import {renderDiff,updateStats,generateUnifiedText} from './render.js';
export function renderToolbar(ctx, container) {
    container.innerHTML = `
      <div class="dv-toolbar">
        <button id="dv-compare">Compare</button>
        <button id="dv-side" class="active">Side-by-Side</button>
        <button id="dv-unified">Unified</button>
        <button id="dv-copy">Copy Diff</button>
        <button id="dv-clear">Clear</button>
        <div class="dv-stats" id="dv-stats"></div>
      </div>
    `;

    ctx.scope.listen(container.querySelector('#dv-compare'), 'click', () => {
      if (!ctx.current()) return;
      ctx.leftText = ctx.root.querySelector('#dv-left').value;
      ctx.rightText = ctx.root.querySelector('#dv-right').value;
      ctx.root.querySelector('#dv-input-section').style.display = 'none';
      ctx.root.querySelector('#dv-output').style.display = 'flex';
      renderDiff(ctx);
    });

    ctx.scope.listen(container.querySelector('#dv-side'), 'click', () => {
      if (!ctx.current()) return;
      ctx.viewMode = 'side';
      container.querySelector('#dv-side').classList.add('active');
      container.querySelector('#dv-unified').classList.remove('active');
      renderDiff(ctx);
    });

    ctx.scope.listen(container.querySelector('#dv-unified'), 'click', () => {
      if (!ctx.current()) return;
      ctx.viewMode = 'unified';
      container.querySelector('#dv-unified').classList.add('active');
      container.querySelector('#dv-side').classList.remove('active');
      renderDiff(ctx);
    });

    ctx.scope.listen(container.querySelector('#dv-copy'), 'click', () => {
      if (!ctx.current()) return;
      const text = generateUnifiedText(ctx);
      if (text) {
        AppUI.utils.core.copyText(text).then(() => {
          if (!ctx.current()) return;
          container.querySelector('#dv-copy').textContent = '✓ Copied';
          const timer = setTimeout(() => {if (ctx.current()) container.querySelector('#dv-copy').textContent = 'Copy Diff';}, 2000);
          ctx.scope.add(() => clearTimeout(timer));
        }).catch(error => {if (ctx.current()) AppUI.components.Toast?.error(error.message);});
      }
    });

    ctx.scope.listen(container.querySelector('#dv-clear'), 'click', () => {
      if (!ctx.current()) return;
      ctx.leftText = '';
      ctx.rightText = '';
      ctx.diffResult = null;
      ctx.resultScope?.destroy();
      ctx.root.querySelector('#dv-input-section').style.display = 'flex';
      ctx.root.querySelector('#dv-output').style.display = 'none';
      ctx.root.querySelector('#dv-left').value = '';
      ctx.root.querySelector('#dv-right').value = '';
      updateStats(ctx, null);
    });
  }
