// Column context menu and utilities
let columnSortState = {};

function showColumnMenu(event, columnName, fileName, tableIdx) {
  event.preventDefault();
  const position = {x: event.clientX ?? event.pageX, y: event.clientY ?? event.pageY};
  const items = [
    {label: 'Add Column...', action: () => addColumnFromContext(columnName, fileName)},
    {label: 'Rename Column', action: () => renameColumn(columnName, fileName)},
    {label: 'Hide Column', action: () => hideColumn(columnName, fileName)},
    {label: 'Sort Ascending', action: () => sortColumn(columnName, tableIdx, 'asc')},
    {label: 'Sort Descending', action: () => sortColumn(columnName, tableIdx, 'desc')},
    {label: 'Filter...', action: () => showFilterDialog(columnName, fileName)},
    {label: 'Reorder...', action: () => reorderColumn(columnName, fileName, tableIdx)},
  ];
  return window.AppUIReady.then(() => AppUIContextMenu.show(position, items));
}

function addColumnFromContext(columnName, fileName) {
  if (typeof switchView === 'function') switchView('columns');
  document.getElementById('customColName').value = '';
  document.getElementById('customColFormula').value = columnName;
  document.getElementById('customColDescription').value = '';
  document.getElementById('customColFilter').value = fileName;
  document.getElementById('customColName').focus();
}

function sortColumn(columnName, tableIdx, direction) {
  columnSortState[tableIdx] = { column: columnName, direction };
  renderPreviewTables();
}

function showColumnsByFileType() {
  if (!window.processedData) {
    alert('No data loaded. Please load files first.');
    return;
  }
  const fileTypeColumns = {};
  Object.keys(window.processedData).forEach(key => {
    const fileName = key.split('_').pop();
    if (!fileTypeColumns[fileName]) {
      fileTypeColumns[fileName] = Object.keys(window.processedData[key]);
    }
  });
  const container = document.getElementById('columnsByFileTypeContent');
  container.innerHTML = Object.entries(fileTypeColumns).sort((a, b) => a[0].localeCompare(b[0])).map(([fileType, columns]) => `<div style="margin-bottom:15px;padding:10px;background:white;border:1px solid #ddd;border-radius:3px;"><strong style="color:#007bff;font-size:14px;">${fileType}</strong><div style="margin-top:8px;font-size:12px;">${columns.map(col => `<span style="display:inline-block;margin:3px;padding:3px 8px;background:#e9ecef;border-radius:3px;">${col}</span>`).join('')}</div></div>`).join('');
  document.getElementById('columnsByFileType').style.display = 'block';
}

function exportCustomColumns() {
  let code = `// Column preset\n// Load this file in HTML: <script src="js/column-preset.js"></script>\n\n`;
  if (customColumns.length > 0) code += `if (typeof customColumns !== 'undefined') {\n  customColumns.push(\n${customColumns.map(c => `    ${JSON.stringify(c)}`).join(',\n')}\n  );\n  if (typeof renderCustomColumns === 'function') renderCustomColumns();\n}\n\n`;
  if (hiddenColumns.length > 0) code += `if (typeof hiddenColumns !== 'undefined') {\n  hiddenColumns.push(\n${hiddenColumns.map(c => `    ${JSON.stringify(c)}`).join(',\n')}\n  );\n  if (typeof renderHiddenColumns === 'function') renderHiddenColumns();\n}\n\n`;
  if (columnRenames.length > 0) code += `if (typeof columnRenames !== 'undefined') {\n  columnRenames.push(\n${columnRenames.map(r => `    ${JSON.stringify(r)}`).join(',\n')}\n  );\n  if (typeof renderColumnRenames === 'function') renderColumnRenames();\n}\n\n`;
  if (columnFilters.length > 0) code += `if (typeof columnFilters !== 'undefined') {\n  columnFilters.push(\n${columnFilters.map(f => `    ${JSON.stringify(f)}`).join(',\n')}\n  );\n  if (typeof renderFilterList === 'function') renderFilterList();\n}\n\n`;
  if (Object.keys(columnOrders).length > 0) code += `if (typeof columnOrders !== 'undefined') {\n${Object.entries(columnOrders).map(([k, v]) => `  columnOrders[${JSON.stringify(k)}] = ${JSON.stringify(v)};`).join('\n')}\n}`;
  document.getElementById('exportText').value = code;
  document.getElementById('exportDialog').style.display = 'block';
}

function showImportDialog() {
  const code = prompt('Paste the custom columns preset code:');
  if (!code) return;
  try {
    eval(code);
    renderCustomColumns();
    if (currentView === 'preview') renderPreviewTables();
    alert('Preset imported successfully!');
  } catch (e) {
    alert('Error importing preset: ' + e.message);
  }
}

function copyExport() {
  const text = document.getElementById('exportText');
  text.select();
  document.execCommand('copy');
  alert('Copied to clipboard!');
}
