
export function setupDrop(ctx, panel, side) {
    ctx.scope.listen(panel, 'dragover', e => {
      e.preventDefault();
      panel.classList.add('dragover');
    });
    ctx.scope.listen(panel, 'dragleave', () => {
      panel.classList.remove('dragover');
    });
    ctx.scope.listen(panel, 'drop', e => {
      e.preventDefault();
      panel.classList.remove('dragover');
      const file = e.dataTransfer.files[0];
      if (file) readFile(ctx, file, side);
    });
  }
export function readFile(ctx, file, side) {
    if (!ctx.current()) return;
    ctx.readers ||= new Map();
    const previous = ctx.readers.get(side);
    if (previous?.readyState === 1) previous.abort();
    const reader = new FileReader();
    ctx.readers.set(side, reader);
    ctx.scope.add(() => {if (reader.readyState === 1) reader.abort();});
    ctx.scope.listen(reader, 'load', () => {
      if (!ctx.current() || ctx.readers.get(side) !== reader) return;
      if (side === 'left') {
        ctx.leftText = reader.result;
        const ta = ctx.root.querySelector('#dv-left');
        if (ta) ta.value = ctx.leftText;
      } else {
        ctx.rightText = reader.result;
        const ta = ctx.root.querySelector('#dv-right');
        if (ta) ta.value = ctx.rightText;
      }
    });
    reader.readAsText(file);
  }
