// Hidden column management
let hiddenColumns = [];

function addHiddenColumn() {
  const name = document.getElementById('hiddenColName').value.trim();
  const filter = document.getElementById('hiddenColFilter').value.trim();
  if (!name) return;
  if (hiddenColumns.find(c => c.name === name && c.filter === (filter || null))) return;
  hiddenColumns.push({ name, filter: filter || null });
  document.getElementById('hiddenColName').value = '';
  document.getElementById('hiddenColFilter').value = '';
  renderHiddenColumns();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function removeHiddenColumn(name, filter) {
  const idx = hiddenColumns.findIndex(c => c.name === name && c.filter === filter);
  if (idx > -1) hiddenColumns.splice(idx, 1);
  renderHiddenColumns();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function clearHiddenColumns() {
  hiddenColumns.length = 0;
  renderHiddenColumns();
  if (currentView === 'preview') renderPreviewTables();
}

function renderHiddenColumns() {
  const container = document.getElementById('hiddenColList');
  if (!container) return;
  if (hiddenColumns.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No hidden columns defined.</div>';
    return;
  }
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Column Name</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Apply To</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:150px;">Action</th></tr></thead><tbody>' + hiddenColumns.map((c, idx) => `<tr><td style="padding:8px;border:1px solid #ddd;">${c.name}</td><td style="padding:8px;border:1px solid #ddd;">${c.filter || 'All files'}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="editHiddenColumn(${idx})" style="padding:5px 10px;background:#ffc107;margin-right:5px;">Edit</button><button onclick="removeHiddenColumn('${c.name}', ${c.filter ? `'${c.filter}'` : 'null'})" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`).join('') + '</tbody></table>';
}

function editHiddenColumn(idx) {
  const col = hiddenColumns[idx];
  document.getElementById('hiddenColName').value = col.name;
  document.getElementById('hiddenColFilter').value = col.filter || '';
  removeHiddenColumn(col.name, col.filter);
}

function applyHiddenColumns(expanded, fileName) {
  hiddenColumns.forEach(col => {
    if (col.filter && !fileName.includes(col.filter)) return;
    if (expanded[col.name]) delete expanded[col.name];
  });
  return expanded;
}

function hideColumn(columnName, fileName) {
  if (!hiddenColumns.find(c => c.name === columnName && c.filter === fileName)) {
    hiddenColumns.push({ name: columnName, filter: fileName });
  }
  renderPreviewTables();
}
