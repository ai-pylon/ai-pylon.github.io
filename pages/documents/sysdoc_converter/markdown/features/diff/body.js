import {readFile,setupDrop} from './inputs.js';
import {renderDiff} from './render.js';
export function renderBody(ctx, container) {
    container.innerHTML = `
      <div class="dv-container">
        <div class="dv-input-panels" id="dv-input-section">
          <div class="dv-input-panel" id="dv-panel-left">
            <div class="dv-input-header">
              <label>Left (Original)</label>
              <label class="dv-upload-btn">📎 Upload<input type="file" id="dv-file-left" accept="text/*,.json,.xml,.csv,.md,.py,.js,.ts,.html,.css"></label>
            </div>
            <textarea class="dv-textarea" id="dv-left" placeholder="Paste or drop text here..."></textarea>
          </div>
          <div class="dv-input-panel" id="dv-panel-right">
            <div class="dv-input-header">
              <label>Right (Modified)</label>
              <label class="dv-upload-btn">📎 Upload<input type="file" id="dv-file-right" accept="text/*,.json,.xml,.csv,.md,.py,.js,.ts,.html,.css"></label>
            </div>
            <textarea class="dv-textarea" id="dv-right" placeholder="Paste or drop text here..."></textarea>
          </div>
        </div>
        <div class="dv-output" id="dv-output" style="display:none"></div>
      </div>
    `;

    // Set up file uploads
    ctx.scope.listen(ctx.root.querySelector('#dv-file-left'), 'change', e => {
      if (!ctx.current()) return;
      if (e.target.files[0]) readFile(ctx, e.target.files[0], 'left');
    });
    ctx.scope.listen(ctx.root.querySelector('#dv-file-right'), 'change', e => {
      if (!ctx.current()) return;
      if (e.target.files[0]) readFile(ctx, e.target.files[0], 'right');
    });

    // Set up drag-and-drop
    setupDrop(ctx, ctx.root.querySelector('#dv-panel-left'), 'left');
    setupDrop(ctx, ctx.root.querySelector('#dv-panel-right'), 'right');

    // If loaded from URL, auto-compare
    if (ctx.leftText || ctx.rightText) {
      ctx.root.querySelector('#dv-left').value = ctx.leftText;
      ctx.root.querySelector('#dv-right').value = ctx.rightText;
      if (ctx.leftText && ctx.rightText) {
        ctx.root.querySelector('#dv-input-section').style.display = 'none';
        ctx.root.querySelector('#dv-output').style.display = 'flex';
        renderDiff(ctx);
      }
    }
  }
