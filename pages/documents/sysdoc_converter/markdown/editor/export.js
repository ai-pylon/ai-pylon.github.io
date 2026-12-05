export async function exportDocument(ctx) {
    const generation=ctx.state.generation,revision=ctx.state.revision;
    const current=()=>!ctx.scope?.destroyed&&generation===ctx.state.generation&&revision===ctx.state.revision;
    if(!current())return;
    // On-the-fly in-memory source: convert the text and DOWNLOAD the bytes
    // (no server path, no managed file). Live/file sources keep the path flow.
    if (ctx.state.source.kind === 'memory' && ctx.downloadExport) { await ctx.downloadExport(); return; }
    await ctx.save();
    if(!current())return;
    let input = ctx.state.path;
    if (ctx.state.source.kind !== 'file') {
      input = ctx.normalizePath(ctx.el('md-path').value);
      ctx.el('md-path').value = input;
      await ctx.call('file.write', {path:input, content:ctx.editor.getValue()});
      if(!current())return;
    }
    const meta = ctx.binding(ctx.editor.getValue());
    if (!['pptx', 'docx'].includes(meta.output)) throw new Error('Set output: pptx or output: docx in the frontmatter.');
    const output = input.replace(/\\/g, '/').replace(/(?:\.marp)?\.md$/i, '.' + meta.output);
    ctx.status('Exporting with ' + (meta.template || 'default template') + '…');
    const result = await ctx.call('sysdoc_converter.convert', {input, format: meta.output, output, template: meta.template});
    if(!current())return;
    ctx.notify('Exported ' + result.file, 'success');
    ctx.el('md-output').textContent = 'Open exported ' + meta.output.toUpperCase();
    ctx.el('md-output').href = (window.SysDocRuntime?.viewer || '/pages/documents/sysdoc_editor/viewer/') + '?path=' + encodeURIComponent(result.file);
    ctx.el('md-output').hidden = false;
  }
