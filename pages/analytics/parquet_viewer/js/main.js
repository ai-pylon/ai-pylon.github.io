// Main application state and initialization
let currentView = 'preview';
let loadedData = { datasets: [], names: [] };

function init() {
  const plotView = document.getElementById('plotView');
  const filterPanel = document.getElementById('filterPanel');
  const plotConfigPanel = document.getElementById('plotConfigPanel');
  if (plotView) plotView.style.display = 'none';
  if (filterPanel) filterPanel.style.display = 'block';
  if (plotConfigPanel) plotConfigPanel.style.display = 'none';
  initResize();
  
  if (typeof loadFromLocalStorage === 'function') {
    const stored = localStorage.getItem('parquetViewerData');
    if (stored) loadFromLocalStorage();
  }
  
  const basePath = document.getElementById('basePath').value;
  if (basePath && basePath.trim()) {
    loadIndex();
  } else {
    showInfo('Enter base path and click "Load Index" to start.');
    document.getElementById('basePath').focus();
  }
}

function switchView(view) {
  currentView = view;
  document.querySelectorAll('.view-tabs button').forEach(b => b.classList.remove('active'));
  if (event && event.target) event.target.classList.add('active');
  
  const tableView = document.getElementById('tableView');
  const previewView = document.getElementById('previewView');
  const columnsView = document.getElementById('columnsView');
  const columnInfoView = document.getElementById('columnInfoView');
  const plotView = document.getElementById('plotView');
  const memoryView = document.getElementById('memoryView');
  const notificationsView = document.getElementById('notificationsView');
  const storageView = document.getElementById('storageView');
  const filterPanel = document.getElementById('filterPanel');
  const plotConfigPanel = document.getElementById('plotConfigPanel');
  
  if (tableView) tableView.style.display = 'none';
  if (previewView) previewView.style.display = 'none';
  if (columnsView) columnsView.style.display = 'none';
  if (columnInfoView) columnInfoView.style.display = 'none';
  if (plotView) plotView.style.display = 'none';
  if (memoryView) memoryView.style.display = 'none';
  if (notificationsView) notificationsView.style.display = 'none';
  if (storageView) storageView.style.display = 'none';
  
  if (view === 'table') {
    if (tableView) tableView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    updateTablePreview();
  } else if (view === 'preview') {
    if (previewView) previewView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'block';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    renderPreviewTables();
  } else if (view === 'columns') {
    if (columnsView) columnsView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    renderCustomColumnsList();
    renderHiddenColumns();
    renderColumnRenames();
    renderFilterColList();
    renderColumnOrderList();
  } else if (view === 'plot') {
    if (plotView) plotView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'block';
    if (typeof renderPlotContainers === 'function') renderPlotContainers();
    if (typeof updatePlotControls === 'function') updatePlotControls();
    if (typeof updateTraceList === 'function') updateTraceList();
    if (typeof previewColumns === 'function') previewColumns();
    const plotTraces = typeof getPlotTraces === 'function' ? getPlotTraces() : [];
    if (plotTraces.length > 0 && typeof renderPlot === 'function') {
      renderPlot();
    } else if (typeof previewTrace === 'function') {
      previewTrace();
    }
  } else if (view === 'columnInfo') {
    if (columnInfoView) columnInfoView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    if (typeof renderColumnInfo === 'function') renderColumnInfo();
  } else if (view === 'memory') {
    if (memoryView) memoryView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    if (typeof renderMemoryView === 'function') renderMemoryView();
  } else if (view === 'notifications') {
    if (notificationsView) notificationsView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    renderNotifications();
  } else if (view === 'storage') {
    if (storageView) storageView.style.display = 'block';
    if (filterPanel) filterPanel.style.display = 'none';
    if (plotConfigPanel) plotConfigPanel.style.display = 'none';
    if (typeof renderStorageView === 'function') renderStorageView();
  }
}

window.addEventListener('DOMContentLoaded', init);
