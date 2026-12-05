/** Stateless syntax rendering and HTML formatting helpers for the Marp editor. */
(function() {
  'use strict';


  function highlightMarp(text) {
    var html = AppUITextUtils.esc(text);
    html = html.replace(/^(---\n)([\s\S]*?)(\n---)/m, function(match, open, body, close) {
      var highlighted = body
        .replace(/^(\s*\w[\w-]*)(:)/gm, '<span class="hl-key">$1</span><span class="hl-punct">$2</span>')
        .replace(/(\{\{[^}]+\}\})/g, '<span class="hl-template">$1</span>');
      return '<span class="hl-delim">' + open + '</span>' + highlighted
        + '<span class="hl-delim">' + close + '</span>';
    });
    html = html.replace(/^(---)\s*$/gm, '<span class="hl-delim">$1</span>');
    html = html.replace(/^(#{1,6}\s.*)$/gm, '<span class="hl-heading">$1</span>');
    html = html.replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="hl-comment">$1</span>');
    html = html.replace(/(&lt;\/?[\w-]+[^&]*?&gt;)/g, '<span class="hl-html">$1</span>');
    html = html.replace(/(```\w*)([\s\S]*?)(```)/g, '<span class="hl-code">$1$2$3</span>');
    html = html.replace(/(`[^`\n]+`)/g, '<span class="hl-code">$1</span>');
    html = html.replace(/(\*\*[^*]+\*\*)/g, '<span class="hl-bold">$1</span>');
    html = html.replace(/^(\s*[-*]\s)/gm, '<span class="hl-bullet">$1</span>');
    html = html.replace(/^(\s*\d+\.\s)/gm, '<span class="hl-bullet">$1</span>');
    return html;
  }

  function prettifyHtml(html) {
    if (!html || html.length < 100) return html;
    var result = '';
    var indent = 0;
    var tokens = html.split(/(<[^>]+>)/g);
    var voidTags = /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;
    tokens.forEach(function(token) {
      if (!token) return;
      if (token.startsWith('</')) {
        indent = Math.max(0, indent - 1);
        result += '  '.repeat(indent) + token + '\n';
      } else if (token.startsWith('<')) {
        var tagMatch = token.match(/^<(\w+)/);
        var tagName = tagMatch ? tagMatch[1] : '';
        result += '  '.repeat(indent) + token + '\n';
        if (!token.endsWith('/>') && !voidTags.test(tagName)) indent++;
      } else if (token.trim()) {
        result += '  '.repeat(indent) + token.trim() + '\n';
      }
    });
    return result.trim();
  }

  function highlightHtml(text) {
    var html = AppUITextUtils.esc(text);
    html = html.replace(/(&lt;style[^&]*?&gt;)([\s\S]*?)(&lt;\/style&gt;)/g,
      function(match, open, css, close) {
        var highlighted = css
          .replace(/([\w-]+)(\s*:\s*)/g, '<span class="hl-css-prop">$1</span>$2')
          .replace(/:\s*([^;\n{]+)/g, ': <span class="hl-css-val">$1</span>');
        return '<span class="hl-tag">' + open + '</span>' + highlighted
          + '<span class="hl-tag">' + close + '</span>';
      });
    html = html.replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="hl-comment">$1</span>');
    html = html.replace(/(&lt;\/?)(\w[\w-]*)((?:\s+[\w-]+(?:=&quot;[^&]*?&quot;)?)*\s*\/?)(&gt;)/g,
      function(match, open, tag, attrs, close) {
        var highlightedAttrs = attrs.replace(
          /([\w-]+)(=&quot;)([^&]*?)(&quot;)/g,
          '<span class="hl-attr">$1</span>$2<span class="hl-value">$3</span>$4'
        );
        return open + '<span class="hl-tag">' + tag + '</span>' + highlightedAttrs + close;
      });
    return html;
  }

  window.MarpSyntax = {
    highlightHtml: highlightHtml,
    highlightMarp: highlightMarp,
    prettifyHtml: prettifyHtml
  };
})();
