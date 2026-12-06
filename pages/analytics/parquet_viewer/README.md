# Parquet Viewer page

`viewer.htm` and `parquet_js_reader.htm` share the same page scripts. Keep both
entrypoints updated when splitting or versioning assets.

Both entrypoints load AppUI foundation and contextMenu without the AppUI shell.
Column actions use `AppUIContextMenu` callbacks; notification history remains
page-owned while transient feedback uses `AppUIToast` with shared component
styles. Both adapters wait for `AppUIReady`, preserving early calls while the
runtime loads. Keep the entrypoint asset versions synchronized.

Chart controls load `js/plot-chart-templates.js`,
`js/plot-chart-traces.js`, then `js/plot-charts.js`. Templates own the
template-selection dialog and chart creation from templates. Trace controls own
the per-chart trace list, merging, hover-column helper, and legend/hover/list
toggles. Chart management retains add/remove/switch/rename, missing-file loading,
chart-list rendering and plot-container rendering. These scripts declare global
functions for the existing inline handlers and read current chart state when
called.

Preview handling loads `js/preview-controls.js`, `js/preview-add.js`, then
`js/preview.js`. Controls own file/column selection and trace templates;
the add module commits selected traces to the active chart; the renderer
builds preview traces and preserves legend visibility. The add path shares one
duplicate check and trace constructor for whole-file and group-filtered
selections, retaining the whole-file selection precedence.

The memory view loads three classic scripts in order:

- `js/memory-stats.js`: expanded/preview/compressed cache accounting, column
  size estimates and byte formatting.
- `js/memory-details.js`: the per-file details dialog and its close action.
- `js/memory-manager.js`: summary rendering, cache unload controls and refresh.

These scripts retain the page's global function names because generated buttons
use inline handlers. The statistics and details modules declare functions only;
the manager initializes the shared `currentMemoryStats` variable before any
user action can call them. Accounting reads the current browser cache objects
each time, so replacing a cache during unload does not leave stale references.

Storage management loads `js/storage-transfer.js`, `js/storage-presets.js`, then
`js/storage.js`. The transfer module owns JSON import/export, clipboard actions,
and file downloads. The preset module owns preset loading, export, and reset.
The main module owns local settings persistence and storage-tab rendering,
including the shared `currentStorageTab` state. Preset loading resolves current
column/plot globals when called, retaining the existing replacement behavior
when a configuration is imported. These modules also retain global handlers for
the generated inline buttons.

`js/plot-data-traces.js` builds Plotly data traces from file caches and column selections. It owns merged-file expansion, grouping, hover rows, colors and axis bindings; `js/plot.js` retains chart state, layout and Plotly rendering. Both entry pages load the trace builder before the renderer. Grouped hover text follows the original row indexes, including interleaved groups and merged files.
