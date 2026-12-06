// Column order management
let columnOrders = {};
let reorderContext = null;

function reorderColumn(columnName, fileName, tableIdx) {
  const file = window.parquetIndex ? Object.values(window.parquetIndex).flat().find(f => f.name === fileName) : null;
  if (!file || !window.parquetData || !window.parquetData[file.key]) return;
  const data = window.parquetData[file.key];
  let expanded = expandData(data);
  expanded = applyCustomColumns(expanded, fileName);
  expanded = applyHiddenColumns(expanded, fileName);
  let columns = Object.keys(expanded);
  columns = applyColumnOrder(columns, fileName, tableIdx);
  reorderContext = { columnName, fileName, tableIdx, columns };
  document.getElementById('reorderColName').textContent = columnName;
  const list = document.getElementById('reorderColList');
  list.innerHTML = `<div style="padding:10px;border:1px solid #ddd;margin:5px 0;cursor:pointer;background:#f0f0f0;" onclick="applyReorder('__first__')"><strong>[Move to First]</strong></div>` + columns.filter(c => c !== columnName).map(c => `<div style="padding:10px;border:1px solid #ddd;margin:5px 0;cursor:pointer;" onmouseover="this.style.background='#f0f0f0'" onmouseout="this.style.background='white'" onclick="applyReorder('${c}')">${c}</div>`).join('');
  document.getElementById('reorderDialog').style.display = 'block';
  document.getElementById('reorderDialogOverlay').style.display = 'block';
}

function closeReorderDialog() {
  document.getElementById('reorderDialog').style.display = 'none';
  document.getElementById('reorderDialogOverlay').style.display = 'none';
  reorderContext = null;
}

function applyReorder(targetCol) {
  if (!reorderContext) return;
  const { columnName, fileName, tableIdx, columns } = reorderContext;
  const key = fileName;
  if (!columnOrders[key]) columnOrders[key] = [...columns];
  const currentOrder = columnOrders[key];
  const fromIdx = currentOrder.indexOf(columnName);
  if (fromIdx === -1) return;
  currentOrder.splice(fromIdx, 1);
  if (targetCol === '__first__') {
    currentOrder.unshift(columnName);
  } else {
    const toIdx = currentOrder.indexOf(targetCol);
    if (toIdx === -1) return;
    currentOrder.splice(toIdx + 1, 0, columnName);
  }
  closeReorderDialog();
  renderColumnOrderList();
  renderPreviewTables();
}

function clearColumnOrders() {
  if (!confirm('Clear all column orders?')) return;
  for (let key in columnOrders) delete columnOrders[key];
  renderColumnOrderList();
  renderPreviewTables();
}

function removeColumnOrder(fileName) {
  delete columnOrders[fileName];
  renderColumnOrderList();
  renderPreviewTables();
}

function renderColumnOrderList() {
  const container = document.getElementById('columnOrderList');
  if (!container) return;
  const orders = Object.entries(columnOrders);
  if (orders.length === 0) {
    container.innerHTML = '<div style="color:#666;text-align:center;padding:20px;">No custom column orders defined.</div>';
    return;
  }
  container.innerHTML = '<table style="width:100%;border-collapse:collapse;"><thead><tr><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">File</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;">Column Order</th><th style="padding:8px;border:1px solid #ddd;background:#007bff;color:white;width:100px;">Action</th></tr></thead><tbody>' + orders.map(([file, order]) => {
    const orderDisplay = Array.isArray(order) ? order.join(', ') : (typeof order === 'object' ? JSON.stringify(order) : String(order));
    return `<tr><td style="padding:8px;border:1px solid #ddd;">${file}</td><td style="padding:8px;border:1px solid #ddd;font-size:11px;">${orderDisplay}</td><td style="padding:8px;border:1px solid #ddd;text-align:center;"><button onclick="removeColumnOrder('${file}')" style="padding:5px 10px;background:#dc3545;">Remove</button></td></tr>`;
  }).join('') + '</tbody></table>';
}

function applyColumnOrder(columns, fileName, tableIdx) {
  const key = fileName;
  if (!columnOrders[key]) return columns;
  const order = columnOrders[key];
  if (Array.isArray(order)) {
    return order.filter(c => columns.includes(c)).concat(columns.filter(c => !order.includes(c)));
  }
  if (typeof order !== 'object') return columns;
  const result = [...columns];
  Object.entries(order).forEach(([col, config]) => {
    if (config && config.after && columns.includes(col)) {
      const currentIdx = result.indexOf(col);
      if (currentIdx > -1) result.splice(currentIdx, 1);
      const afterIdx = result.indexOf(config.after);
      if (afterIdx > -1) {
        result.splice(afterIdx + 1, 0, col);
      } else {
        result.push(col);
      }
    }
  });
  return result;
}
