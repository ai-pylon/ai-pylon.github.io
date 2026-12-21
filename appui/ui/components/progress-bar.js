/**
 * AppUIProgressBar — reusable determinate / indeterminate progress bar widget.
 *
 * Usage:
 *   const pb = AppUIProgressBar.create({
 *     label: 'Auto-Enrich (ADN-503)',
 *     value: 0,
 *     max: 5,
 *     detail: 'Fetching providers…',
 *   });
 *   container.append(pb.el);
 *   pb.update({ value: 2, detail: 'AVDBS ✓' });
 *   pb.complete('Applied 6 fields.');
 *   pb.fail('Timed out.');
 */
var AppUIProgressBar = window.AppUIProgressBar || (function () {
  var TONES = { accent: 'accent', success: 'success', warning: 'warning', error: 'error' };

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  function create(opts) {
    var o = Object.assign({
      label: '',
      detail: '',
      meta: '',
      value: 0,
      max: 100,
      indeterminate: false,
      tone: 'accent',
      compact: false,
      showPercent: true,
    }, opts || {});

    var root = document.createElement('div');
    root.className = 'appui-progress' + (o.compact ? ' appui-progress-compact' : '');

    var header = document.createElement('div');
    header.className = 'appui-progress-head';
    var labelEl = document.createElement('span');
    labelEl.className = 'appui-progress-label';
    var metaEl = document.createElement('span');
    metaEl.className = 'appui-progress-meta';
    header.append(labelEl, metaEl);

    var track = document.createElement('div');
    track.className = 'appui-progress-track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-valuemin', '0');

    var fill = document.createElement('div');
    fill.className = 'appui-progress-fill';
    track.append(fill);

    var detailEl = document.createElement('div');
    detailEl.className = 'appui-progress-detail';

    root.append(header, track, detailEl);

    var state = {
      label: String(o.label || ''),
      detail: String(o.detail || ''),
      meta: o.meta != null ? String(o.meta) : '',
      hasCustomMeta: o.meta !== undefined && o.meta !== '',
      value: Number(o.value || 0),
      max: Number(o.max > 0 ? o.max : 100),
      indeterminate: Boolean(o.indeterminate),
      tone: TONES[o.tone] || 'accent',
      showPercent: o.showPercent !== false,
    };

    function render() {
      root.dataset.tone = state.tone;
      labelEl.textContent = state.label;
      if (state.label) {
        track.setAttribute('aria-label', state.label);
      }
      var pct = 0;
      if (state.indeterminate) {
        root.classList.add('is-indeterminate');
        track.removeAttribute('aria-valuenow');
        track.setAttribute('aria-valuemax', String(state.max));
        fill.style.width = '';
        metaEl.textContent = state.hasCustomMeta ? state.meta : '';
      } else {
        root.classList.remove('is-indeterminate');
        var maxV = state.max > 0 ? state.max : 100;
        var curV = clamp(Number.isFinite(state.value) ? state.value : 0, 0, maxV);
        pct = Math.round((curV / maxV) * 100);
        track.setAttribute('aria-valuemax', String(maxV));
        track.setAttribute('aria-valuenow', String(curV));
        fill.style.width = pct + '%';
        metaEl.textContent = state.hasCustomMeta
          ? state.meta
          : (state.showPercent ? pct + '%' : '');
      }
      header.hidden = !state.label && !metaEl.textContent;
      detailEl.textContent = state.detail;
      detailEl.hidden = !state.detail;
    }

    function update(patch) {
      if (!patch || typeof patch !== 'object') return api;
      if ('label' in patch) state.label = String(patch.label || '');
      if ('detail' in patch) state.detail = String(patch.detail || '');
      if ('meta' in patch) {
        state.meta = patch.meta != null ? String(patch.meta) : '';
        state.hasCustomMeta = state.meta !== '';
      }
      if ('max' in patch && Number(patch.max) > 0) state.max = Number(patch.max);
      if ('value' in patch) {
        if (patch.value === null || patch.value === undefined) {
          state.indeterminate = true;
        } else {
          state.value = Number(patch.value);
          if (!('indeterminate' in patch)) state.indeterminate = false;
        }
      }
      if ('indeterminate' in patch) state.indeterminate = Boolean(patch.indeterminate);
      if ('tone' in patch && TONES[patch.tone]) state.tone = TONES[patch.tone];
      if ('showPercent' in patch) state.showPercent = Boolean(patch.showPercent);
      render();
      return api;
    }

    function setIndeterminate(on, detail) {
      var patch = { indeterminate: on !== false };
      if (detail !== undefined) patch.detail = detail;
      return update(patch);
    }

    function complete(detail, meta) {
      return update({
        indeterminate: false,
        value: state.max,
        tone: 'success',
        detail: detail !== undefined ? detail : state.detail,
        meta: meta !== undefined ? meta : '100%',
      });
    }

    function fail(detail, meta) {
      return update({
        indeterminate: false,
        tone: 'error',
        detail: detail !== undefined ? detail : state.detail,
        meta: meta !== undefined ? meta : 'Error',
      });
    }

    function destroy() {
      root.remove();
    }

    var api = {
      el: root,
      update: update,
      setIndeterminate: setIndeterminate,
      complete: complete,
      fail: fail,
      destroy: destroy,
    };
    render();
    return api;
  }

  return { create: create };
})();
window.AppUIProgressBar = AppUIProgressBar;
