/* Pure Markdown section selection; the saved document stays intact. */
(function(root) {
  function sectionSource(text, cursor) {
    const match = text.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
    const frontmatter = match?.[0] || '';
    const firstBodyLine = frontmatter.split('\n').length - 1;
    const lines = text.split('\n');
    const headings = [];
    let fence = false;
    lines.forEach((line, index) => {
      if (index < firstBodyLine) return;
      if (/^```|^~~~/.test(line)) fence = !fence;
      const heading = !fence && line.match(/^(#{1,6})\s+/);
      if (heading) headings.push({line: index, level: heading[1].length});
    });
    if (!headings.length) return text;
    const active = headings.filter(h => h.line <= cursor).pop() || headings[0];
    const next = headings.find(h => h.line > active.line && h.level <= active.level);
    return frontmatter + '\n' + lines.slice(active.line, next?.line).join('\n');
  }
  const api = {sectionSource};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SysDocMarkdown = api;
})(typeof window !== 'undefined' ? window : globalThis);
