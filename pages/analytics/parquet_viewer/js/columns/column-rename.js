// Column rename management
let columnRenames = [];

function addColumnRename() {
  const oldName = document.getElementById('renameColOldName').value.trim();
  const newName = document.getElementById('renameColNewName').value.trim();
  const filter = document.getElementById('renameColFilter').value.trim();
  if (!oldName || !newName) return;
  if (columnRenames.find(r => r.oldName === oldName && r.filter === (filter || null))) return;
  columnRenames.push({ oldName, newName, filter: filter || null });
  document.getElementById('renameColOldName').value = '';
  document.getElementById('renameColNewName').value = '';
  document.getElementById('renameColFilter').value = '';
  renderColumnRenames();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function renameColumn(columnName, fileName) {
  const newName = prompt(`Rename column "${columnName}" to:`, columnName);
  if (!newName || newName === columnName) return;
  const existing = columnRenames.find(r => r.oldName === columnName && r.filter === fileName);
  if (existing) {
    existing.newName = newName;
  } else {
    columnRenames.push({ oldName: columnName, newName, filter: fileName });
  }
  renderColumnRenames();
  renderPreviewTables();
}

function removeColumnRename(oldName, filter) {
  const idx = columnRenames.findIndex(r => r.oldName === oldName && r.filter === filter);
  if (idx > -1) columnRenames.splice(idx, 1);
  renderColumnRenames();
  renderPreviewTables();
}

function clearColumnRenames() {
  columnRenames.length = 0;
  renderColumnRenames();
  renderPreviewTables();
}

function renderColumnRenames() {
  const container = document.getElementById('renameColList');
  if (!container) return;
  if (columnRenames.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No renamed columns.</div>';
    return;
  }
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Original Name</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">New Name</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Apply To</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:150px;">Action</th></tr></thead><tbody>' + columnRenames.map((r, idx) => `<tr><td style="padding:8px;border:1px solid #ddd;">${r.oldName}</td><td style="padding:8px;border:1px solid #ddd;">${r.newName}</td><td style="padding:8px;border:1px solid #ddd;">${r.filter || 'All files'}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="editColumnRename(${idx})" style="padding:5px 10px;background:#ffc107;margin-right:5px;">Edit</button><button onclick="removeColumnRename('${r.oldName}', ${r.filter ? `'${r.filter}'` : 'null'})" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`).join('') + '</tbody></table>';
}

function editColumnRename(idx) {
  const rename = columnRenames[idx];
  const newName = prompt(`Rename column "${rename.oldName}" to:`, rename.newName);
  if (newName && newName !== rename.oldName) {
    columnRenames[idx].newName = newName;
    renderColumnRenames();
    renderPreviewTables();
  }
}

function applyColumnRenames(columns, fileName) {
  return columns.map(col => {
    const rename = columnRenames.find(r => r.oldName === col && (!r.filter || fileName.includes(r.filter)));
    return rename ? rename.newName : col;
  });
}

function getOriginalColumnName(displayName, fileName) {
  const rename = columnRenames.find(r => r.newName === displayName && (!r.filter || fileName.includes(r.filter)));
  return rename ? rename.oldName : displayName;
}

function isColumnRenamed(columnName, fileName) {
  return columnRenames.some(r => r.oldName === columnName && (!r.filter || fileName.includes(r.filter)));
}
