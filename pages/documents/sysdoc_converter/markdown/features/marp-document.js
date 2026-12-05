/** Pure text transformations for Marp documents. */
(function() {
  'use strict';

  function updateFrontmatter(text, key, value) {
    var match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match) return text;
    var yaml = match[1];
    var pattern = new RegExp('^' + escapeRegExp(key) + ':.*$', 'm');
    if (!value && value !== 0) yaml = yaml.replace(new RegExp('^' + escapeRegExp(key) + ':.*\\n?', 'm'), '');
    else if (pattern.test(yaml)) yaml = yaml.replace(pattern, function() { return key + ': ' + value; });
    else yaml += '\n' + key + ': ' + value;
    return '---\n' + yaml + '\n---\n' + text.slice(match[0].length);
  }

  function updateSlideLayout(text, slideIndex, layout) {
    var slides = text.split(/\n---\n/);
    if (slideIndex < 0 || slideIndex >= slides.length) return text;
    var slideText = slides[slideIndex].replace(/<!--\s*layout:\s*[^>]*-->\n?/g, '');
    if (layout) {
      slideText = '<!-- layout: ' + layout + ' -->\n' + slideText.replace(/^\n+/, '\n');
    }
    slides[slideIndex] = slideText;
    return slides.join('\n---\n');
  }

  function getSlideNotes(text, slideIndex) {
    var section = splitContent(text);
    if (slideIndex < 0) slideIndex = 0;
    var slideText = section.slides[slideIndex] || '';
    var singleLine = slideText.match(/<!--\s*notes?\s*:?\s*(.+?)\s*-->/s);
    var multiLine = slideText.match(/<!--\s*notes?\s*:?\s*\n([\s\S]*?)-->/);
    return multiLine ? multiLine[1].trim() : (singleLine ? singleLine[1].trim() : '');
  }

  function setSlideNotes(text, slideIndex, notes) {
    var section = splitContent(text);
    if (slideIndex < 0 || slideIndex >= section.slides.length) return text;
    var slideText = section.slides[slideIndex]
      .replace(/\n?<!--\s*notes?\s*:?\s*[\s\S]*?-->/g, '');
    notes = notes.trim();
    if (notes) {
      var noteBlock = notes.indexOf('\n') >= 0
        ? '\n<!-- notes\n' + notes + '\n-->'
        : '\n<!-- note: ' + notes + ' -->';
      slideText = slideText.trimEnd() + noteBlock;
    }
    section.slides[slideIndex] = slideText;
    return text.substring(0, section.contentStart) + section.slides.join('\n---\n');
  }

  function parseProperties(text) {
    var properties = {};
    var frontmatter = text.match(/^---\n([\s\S]*?)\n---/);
    if (!frontmatter) return properties;
    var yaml = frontmatter[1];
    var propertyBlock = yaml.match(/properties:\s*\n((?:\s+\w+:.*\n?)*)/);
    if (propertyBlock) {
      propertyBlock[1].split('\n').forEach(function(line) {
        var pair = line.match(/^\s+(\w+):\s*(.*)$/);
        if (pair) properties[pair[1]] = pair[2].trim();
      });
    }
    yaml.split('\n').forEach(function(line) {
      var pair = line.match(/^(\w+):\s*(.+)$/);
      if (pair && pair[1] !== 'properties') properties['_' + pair[1]] = pair[2];
    });
    return properties;
  }

  function splitContent(text) {
    var contentStart = 0;
    if (text.startsWith('---')) {
      var frontmatterEnd = text.indexOf('\n---\n', 3);
      if (frontmatterEnd > 0) contentStart = frontmatterEnd + 5;
    }
    return {
      contentStart: contentStart,
      slides: text.substring(contentStart).split('\n---\n')
    };
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  window.MarpDocument = {
    getSlideNotes: getSlideNotes,
    parseProperties: parseProperties,
    setSlideNotes: setSlideNotes,
    updateFrontmatter: updateFrontmatter,
    updateSlideLayout: updateSlideLayout
  };
})();
