// Table display functionality
// #28: escape cell/header text (the table previously interpolated String(val)
// straight into <td>/<th> — an XSS + correctness bug on values containing
// </td>, &, <, etc.). Reuse the shared AppUIPreviewTable.escCell when the
// foundation bundle is present (it always is here — the pages load 'foundation'),
// with a local fallback so a standalone/vendored page still escapes.
function _pqEscCell(s) {
  try {
    if (window.AppUIPreviewTable && typeof window.AppUIPreviewTable.escCell === 'function') {
      return window.AppUIPreviewTable.escCell(s);
    }
  } catch (e) {}
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;';
  });
}

// Render the header + rows into the fixed #tableHead/#tableBody, with escaping.
// Keeps the page's existing table DOM contract (shared with file-previews.js's
// renderTablePreview) while fixing the unescaped interpolation in ONE place.
function _pqFillTable(thead, tbody, allColumns, allRows) {
  thead.innerHTML = '<tr>' + allColumns.map(function (col) {
    return '<th>' + _pqEscCell(col) + '</th>';
  }).join('') + '</tr>';
  tbody.innerHTML = allRows.map(function (row) {
    return '<tr>' + allColumns.map(function (col) {
      var val = row[col];
      var display = (val === undefined || val === null) ? ''
        : (Array.isArray(val) ? JSON.stringify(val) : String(val));
      return '<td>' + _pqEscCell(display) + '</td>';
    }).join('') + '</tr>';
  }).join('');
}

function displayData(datasets, names) {
  const allRows = [];
  datasets.forEach((data, idx) => {
    const expanded = expandData(data);
    const columns = Object.keys(expanded).filter(c => expanded[c] && expanded[c].length > 0);
    if (columns.length === 0) return;
    
    const rowCount = expanded[columns[0]].length;
    for (let i = 0; i < rowCount; i++) {
      const row = { _source: names[idx], _file: names[idx], _row: i };
      columns.forEach(col => {
        row[col] = expanded[col][i];
      });
      allRows.push(row);
    }
  });

  if (allRows.length === 0) {
    showInfo('No data to display.', true);
    return;
  }

  const columnSet = new Set(['_source']);
  allRows.forEach(row => {
    Object.keys(row).forEach(k => columnSet.add(k));
  });
  const allColumns = Array.from(columnSet);
  
  document.getElementById('rowCount').textContent = allRows.length;
  document.getElementById('colCount').textContent = allColumns.length - 1;
  document.getElementById('fileCount').textContent = datasets.length;
  document.getElementById('stats').style.display = 'flex';

  const thead = document.getElementById('tableHead');
  const tbody = document.getElementById('tableBody');
  _pqFillTable(thead, tbody, allColumns, allRows);

  document.getElementById('dataTable').style.display = 'table';
  showInfo(`Loaded ${datasets.length} file(s) with ${allRows.length} total rows.`);
}
