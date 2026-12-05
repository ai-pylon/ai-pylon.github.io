import {state} from '../state.js';
import {docRoot} from '../document-safety.js';
import {el} from '../helpers.js';

let active;
export function stopObjectPick() {active?.destroy();}

function own(host) {
  stopObjectPick();
  const generation = state.generation, source = state.source, view = state.currentView;
  const scope = AppUI.services.lifecycle.createViewScope({host,
    isCurrent: () => active === scope && state.generation === generation && state.source === source && state.currentView === view,
  });
  active = scope;
  scope.add(() => {if (active === scope) active = null;});
  return scope;
}

export function startObjectPick(onPick) {
  stopObjectPick();
  const root = docRoot(), output = el('output');
  if (!(root?.host && output?.contains(root.host))) {
    const pre = output?.querySelector('pre');
    return pre ? startTextPick(pre, onPick) : false;
  }
  const scope = own(root.host);
  let highlighted = null, outline = '';
  const restore = () => {if (highlighted) highlighted.style.outline = outline; highlighted = null;};
  scope.add(restore);
  scope.listen(root, 'mouseover', event => {
    if (!scope.current()) {scope.destroy(); return;}
    const target = event.target;
    if (target === highlighted) return;
    restore();
    if (target?.nodeType === 1) {
      highlighted = target; outline = target.style.outline; target.style.outline = '2px solid #e23';
    }
  }, true);
  scope.listen(root, 'click', event => {
    if (!scope.current()) {scope.destroy(); return;}
    event.preventDefault(); event.stopPropagation();
    const target = event.target;
    const picked = {selector: _elSelector(target), text: (target.textContent || '').trim().slice(0, 120),
      slide: typeof state.currentSlide === 'number' ? state.currentSlide : null};
    scope.destroy(); onPick?.(picked);
  }, true);
  return true;
}

function startTextPick(pre, onPick) {
  const scope = own(pre);
  pre.classList.add('pick-text-active');
  scope.add(() => pre.classList.remove('pick-text-active'));
  const finish = () => {
    if (!scope.current()) {scope.destroy(); return;}
    const selection = window.getSelection?.();
    const text = selection ? String(selection).trim() : '';
    if (!text) return;
    // A selection outside this document must not become its report anchor.
    const range = selection.getRangeAt(0);
    if (!pre.contains(range.startContainer) || !pre.contains(range.endContainer)) return;
    let line = null, offset = null;
    try {
      const before = document.createRange(); before.selectNodeContents(pre);
      before.setEnd(range.startContainer, range.startOffset);
      const value = before.toString(); offset = value.length; line = value.split('\n').length;
    } catch (error) { /* best-effort anchor */ }
    scope.destroy();
    onPick?.({selector: line != null ? 'text:line ' + line : 'text-selection', text: text.slice(0, 160),
      line, offset, slide: typeof state.currentSlide === 'number' ? state.currentSlide : null});
  };
  scope.listen(pre, 'mouseup', finish, true);
  scope.listen(pre, 'keyup', finish, true);
  return true;
}

function _elSelector(elm) {
    if (!elm || elm.nodeType !== 1) return '';
    if (elm.id) return '#' + elm.id;
    var parts = [], node = elm, depth = 0;
    while (node && node.nodeType === 1 && depth < 4) {
      var sel = node.tagName.toLowerCase();
      if (node.className && typeof node.className === 'string') {
        var cls = node.className.trim().split(/\s+/).slice(0, 2).join('.');
        if (cls) sel += '.' + cls;
      }
      var parent = node.parentNode;
      if (parent && parent.children && parent.children.length > 1) {
        var idx = Array.prototype.indexOf.call(parent.children, node) + 1;
        sel += ':nth-child(' + idx + ')';
      }
      parts.unshift(sel); node = parent; depth++;
    }
    return parts.join(' > ');
  }
