// Column filter management
let columnFilters = [];
let filterPanelExpanded = false;
let currentFilterFile = null;
let plotConfigPanelExpanded = true;

function toggleFilterPanel() {
  filterPanelExpanded = !filterPanelExpanded;
  const content = document.getElementById('filterPanelContent');
  const toggle = document.getElementById('filterPanelToggle');
  content.style.display = filterPanelExpanded ? 'block' : 'none';
  toggle.textContent = filterPanelExpanded ? '▼' : '▶';
}

function togglePlotConfigPanel() {
  plotConfigPanelExpanded = !plotConfigPanelExpanded;
  const content = document.getElementById('plotConfigContent');
  const toggle = document.getElementById('plotConfigToggle');
  content.style.display = plotConfigPanelExpanded ? 'block' : 'none';
  toggle.textContent = plotConfigPanelExpanded ? '▼' : '▶';
}

function showFilterDialog(columnName, fileName) {
  currentFilterFile = fileName;
  const colInput = document.getElementById('filterColumn');
  const valInput = document.getElementById('filterValue');
  const panel = document.getElementById('filterPanel');
  if (!colInput || !valInput || !panel) return;
  panel.style.display = 'block';
  colInput.value = columnName;
  valInput.value = '';
  updateFilterValueSuggestions(columnName, fileName);
  valInput.focus();
  if (!filterPanelExpanded) toggleFilterPanel();
}

function updateFilterValueSuggestions(columnName, fileName) {
  const valInput = document.getElementById('filterValue');
  if (!valInput) return;
  let datalist = document.getElementById('filterValueList');
  if (!datalist) {
    datalist = document.createElement('datalist');
    datalist.id = 'filterValueList';
    document.body.appendChild(datalist);
  }
  valInput.setAttribute('list', 'filterValueList');
  const uniqueValues = new Set();
  if (window.processedData) {
    Object.keys(window.processedData).forEach(key => {
      const data = window.processedData[key];
      if (data[columnName]) {
        data[columnName].slice(0, 100).forEach(v => uniqueValues.add(v));
      }
    });
  }
  datalist.innerHTML = Array.from(uniqueValues).slice(0, 50).map(v => `<option value="${v}">`).join('');
}

function addColumnFilter() {
  const column = document.getElementById('filterColumn').value.trim();
  const operator = document.getElementById('filterOperator').value;
  const value = document.getElementById('filterValue').value.trim();
  const scope = document.getElementById('filterScope').value;
  if (!column || !value) return;
  const file = scope === 'all' ? null : currentFilterFile;
  columnFilters.push({ column, operator, value, file });
  document.getElementById('filterColumn').value = '';
  document.getElementById('filterValue').value = '';
  renderFilterList();
  renderPreviewTables();
}

function removeColumnFilter(idx) {
  columnFilters.splice(idx, 1);
  renderFilterList();
  renderFilterColList();
  if (currentView === 'preview') renderPreviewTables();
}

function clearColumnFilters() {
  columnFilters = [];
  renderFilterList();
  renderFilterColList();
  if (currentView === 'preview') renderPreviewTables();
}

function addColumnFilterFromTab() {
  const column = document.getElementById('filterColName').value.trim();
  const operator = document.getElementById('filterColOperator').value;
  const value = document.getElementById('filterColValue').value.trim();
  const filter = document.getElementById('filterColFilter').value.trim();
  if (!column || !value) return;
  columnFilters.push({ column, operator, value, file: filter || null });
  document.getElementById('filterColName').value = '';
  document.getElementById('filterColValue').value = '';
  document.getElementById('filterColFilter').value = '';
  renderFilterList();
  renderFilterColList();
  if (currentView === 'preview') renderPreviewTables();
  if (typeof saveToLocalStorage === 'function') saveToLocalStorage(true);
}

function renderFilterColList() {
  const container = document.getElementById('filterColList');
  if (!container) return;
  if (columnFilters.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No filters defined.</div>';
    return;
  }
  const opLabels = { includes: 'Includes', excludes: 'Excludes', equals: 'Equals', gt: '>', lt: '<', gte: '≥', lte: '≤' };
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Column</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Operator</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Value</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Apply To</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:150px;">Action</th></tr></thead><tbody>' + columnFilters.map((f, idx) => `<tr><td style="padding:8px;border:1px solid #ddd;">${f.column}</td><td style="padding:8px;border:1px solid #ddd;">${opLabels[f.operator]}</td><td style="padding:8px;border:1px solid #ddd;">${f.value}</td><td style="padding:8px;border:1px solid #ddd;">${f.file || 'All files'}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="editColumnFilter(${idx})" style="padding:5px 10px;background:#ffc107;margin-right:5px;">Edit</button><button onclick="removeColumnFilter(${idx})" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`).join('') + '</tbody></table>';
}

function editColumnFilter(idx) {
  const filter = columnFilters[idx];
  document.getElementById('filterColName').value = filter.column;
  document.getElementById('filterColOperator').value = filter.operator;
  document.getElementById('filterColValue').value = filter.value;
  document.getElementById('filterColFilter').value = filter.file || '';
  removeColumnFilter(idx);
}

function renderFilterList() {
  const list = document.getElementById('filterList');
  const count = document.getElementById('filterCount');
  if (!list) return;
  count.textContent = columnFilters.length > 0 ? `(${columnFilters.length} active)` : '';
  if (columnFilters.length === 0) {
    list.innerHTML = '<div style="color:#666;font-size:12px;padding:5px;">No filters applied</div>';
    return;
  }
  const opLabels = { includes: '⊃', excludes: '⊅', equals: '=', gt: '>', lt: '<', gte: '≥', lte: '≤' };
  list.innerHTML = columnFilters.map((f, idx) => `<span style="display:inline-block;background:#17a2b8;color:white;padding:5px 10px;margin:2px;border-radius:3px;cursor:pointer;font-size:12px;" onclick="editColumnFilterFromTag(${idx})" title="Click to edit">${f.column} ${opLabels[f.operator]} "${f.value}" ${f.file ? `[${f.file}]` : '[All]'} <span onclick="event.stopPropagation();removeColumnFilter(${idx})">×</span></span>`).join('');
}

function editColumnFilterFromTag(idx) {
  const filter = columnFilters[idx];
  document.getElementById('filterColumn').value = filter.column;
  document.getElementById('filterOperator').value = filter.operator;
  document.getElementById('filterValue').value = filter.value;
  const panel = document.getElementById('filterPanel');
  if (panel) panel.style.display = 'block';
  if (!filterPanelExpanded) toggleFilterPanel();
  removeColumnFilter(idx);
}

function renderFilterPane() {
  renderFilterList();
}

function applyColumnFilters(expanded, fileName) {
  columnFilters.forEach(filter => {
    if (filter.file && filter.file !== fileName) return;
    if (expanded[filter.column]) {
      const indices = [];
      for (let i = 0; i < expanded[filter.column].length; i++) {
        const val = expanded[filter.column][i];
        const filterVal = filter.value;
        let match = false;
        switch (filter.operator) {
          case 'includes': match = String(val).includes(filterVal); break;
          case 'excludes': match = !String(val).includes(filterVal); break;
          case 'equals': match = String(val) === filterVal; break;
          case 'gt': match = Number(val) > Number(filterVal); break;
          case 'lt': match = Number(val) < Number(filterVal); break;
          case 'gte': match = Number(val) >= Number(filterVal); break;
          case 'lte': match = Number(val) <= Number(filterVal); break;
        }
        if (match) indices.push(i);
      }
      Object.keys(expanded).forEach(col => {
        expanded[col] = indices.map(i => expanded[col][i]);
      });
    }
  });
  return expanded;
}
