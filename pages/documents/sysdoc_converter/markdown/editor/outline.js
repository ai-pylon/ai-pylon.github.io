export function updateWordCount(ctx) {
    const elc = ctx.el('md-wordcount');
    if (!elc || !ctx.editor) return;
    // Count words + lines of the BODY (strip a leading YAML frontmatter block).
    let text = ctx.editor.getValue();
    const fm = text.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
    if (fm) text = text.slice(fm[0].length);
    const words = (text.match(/\S+/g) || []).length;
    const lines = ctx.editor.lineCount();
    elc.textContent = (ctx.state.dirty ? '• ' : '') + words.toLocaleString() + ' word' + (words === 1 ? '' : 's') + ' · ' + lines + ' line' + (lines === 1 ? '' : 's');
    elc.title = ctx.state.dirty ? 'Unsaved changes' : 'Saved';
  }

export function updateOutline(ctx) {
    if(!ctx.el('nds-chapters-list')||!ctx.editor)return;
    ctx.outline.update(ctx.editor.getValue());
    const meta = ctx.binding(ctx.editor.getValue());
    ctx.state.template = meta.template; ctx.state.output = meta.output;
    ctx.el('md-binding').textContent = meta.template ? 'Template: ' + meta.template + ' · Output: ' + meta.output.toUpperCase() : (ctx.state.source.kind === 'node' ? 'Database node #' + ctx.state.source.id : ctx.state.source.kind === 'blog' ? 'Blog draft: ' + ctx.state.source.name : 'Markdown document');
    ctx.highlightOutline();
    ctx.filterOutline(ctx.el('md-outline-search')?.value||'');
  }

export function filterOutline(ctx,query){ctx.outline.filter(query);}

export function highlightOutline(ctx){if(ctx.editor)ctx.outline.highlight(ctx.editor.getCursor().line);}
