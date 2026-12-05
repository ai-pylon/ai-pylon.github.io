// flowing.js — the SINGLE source of truth for "is this a flowing/continuous
// document?" (#12). A flowing doc is a Word document OR an HTML document (e.g.
// 3gpp_spec's COMBINED whole-spec <prefix>.htm) — it reads as ONE continuous
// scroll with a chapter Outline, NOT a deck of fixed slides/pages.
//
// Historically the decision was duplicated: open.js inferred it from the file
// EXTENSION, and conversion.js re-inferred it from a `docx-continuous` marker in
// the rendered HTML (because a combined .htm has no .docx extension). Both now
// route through here so future changes touch one predicate.

const WORD_RE = /\.(docx?|docm|dotx|dotm|rtf)$/i;
const HTML_RE = /\.(html?|htm)$/i;

// Is this filename a WORD document (by extension)?
export function isWordName(name) {
  return WORD_RE.test(String(name || ''));
}

// Is this filename an HTML document (by extension)?
export function isHtmlName(name) {
  return HTML_RE.test(String(name || ''));
}

// Is this filename a FLOWING document (Word OR HTML) — the primary predicate
// open.js uses to decide continuous-flow layout.
export function isFlowingName(name) {
  return isWordName(name) || isHtmlName(name);
}

// Does rendered HTML markup look like a flowing docx-continuous document? Used
// as a FALLBACK when the input filename didn't betray it (a combined spec .htm
// whose markup is docx-continuous but whose name is just ".htm").
export function isFlowingHtml(html) {
  return /docx-continuous/.test(String(html || ''));
}
