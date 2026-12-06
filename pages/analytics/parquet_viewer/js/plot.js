// Plot functionality
let plotCharts = [{ id: 0, name: 'New Chart', traces: [] }];
let activeChartId = 0;
let nextChartId = 1;
let presetChartsLoaded = false;
let colorPickerState = { idx: null, originalColor: null };

function getActiveChart() {
  return plotCharts.find(c => c.id === activeChartId) || plotCharts[0];
}

function getPlotTraces() {
  return getActiveChart().traces;
}

function setPlotTraces(traces) {
  getActiveChart().traces = traces;
}

function updatePlotControls() {
  const plotTraces = getPlotTraces();
  if (plotTraces.length === 0) {
    previewColumns();
    return;
  }
  
  if (!window.parquetData || !window.parquetData[plotTraces[0].fileKey]) {
    previewColumns();
    return;
  }
  const data = window.parquetData[plotTraces[0].fileKey];
  let columns = Object.keys(data);
  const fileName = plotTraces[0].name.split('/')[1];
  columns = applyColumnOrder(columns, fileName, 0);
  const displayColumns = applyColumnRenames(columns, fileName);
  const xSelect = document.getElementById('xColumn');
  const ySelect = document.getElementById('yColumn');
  const groupSelect = document.getElementById('groupColumn');
  const currentX = xSelect.value;
  const currentY = ySelect.value;
  const currentGroup = groupSelect.value;
  
  if (columns.length === 0) return;
  
  xSelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  ySelect.innerHTML = columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  groupSelect.innerHTML = '<option value="">None</option>' + columns.map((c, i) => `<option value="${c}">${displayColumns[i]}</option>`).join('');
  
  if (currentX && columns.includes(currentX)) xSelect.value = currentX;
  if (currentY && columns.includes(currentY)) ySelect.value = currentY;
  else if (columns.length >= 2) ySelect.selectedIndex = 1;
  if (currentGroup && columns.includes(currentGroup)) groupSelect.value = currentGroup;
}

function renderPlot() {
  const plotTraces = getPlotTraces();
  if (plotTraces.length === 0) return;
  
  showInfo('Rendering plot...');
  setTimeout(() => renderPlotAsync(), 10);
}

function renderPlotAsync() {
  const plotTraces = getPlotTraces();
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: plotTraces=', plotTraces);
  if (plotTraces.length === 0) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: no traces, returning');
    return;
  }
  
  const chart = getActiveChart();
  
  const traces = buildPlotDataTraces(plotTraces, {
    getColumn: id => document.getElementById(id).value,
    getOrExpandData
  });

  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: generated traces=', traces.length);
  if (traces.length === 0) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: no traces generated, returning');
    const containerId = `plotContainer_${activeChartId}`;
    const container = document.getElementById(containerId);
    if (container) {
      const reasons = [];
      if (plotTraces.length === 0) reasons.push('No traces added to chart');
      else if (plotTraces.every(t => !t.visible)) reasons.push('All traces are hidden');
      else {
        const missingData = plotTraces.filter(t => t.visible && (!window.parquetData || !window.parquetData[t.fileKey]));
        if (missingData.length > 0) reasons.push(`${missingData.length} trace(s) missing data files`);
        const missingCols = plotTraces.filter(t => t.visible && window.parquetData && window.parquetData[t.fileKey] && (!window.parquetData[t.fileKey][t.xCol] || !window.parquetData[t.fileKey][t.yCol]));
        if (missingCols.length > 0) reasons.push(`${missingCols.length} trace(s) have invalid columns`);
      }
      const msg = reasons.length > 0 ? reasons.join(', ') : 'No traces generated';
      container.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;color:#666;padding:20px;text-align:center;"><div style="font-size:18px;margin-bottom:10px;">⚠️ No Plot Data</div><div style="font-size:14px;">${msg}</div><div style="font-size:12px;margin-top:10px;color:#999;">Load files from sidebar or add traces in Plot Configuration</div></div>`;
    }
    return;
  }
  
  const containerId = `plotContainer_${activeChartId}`;
  const container = document.getElementById(containerId);
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: containerId=', containerId, 'container=', container);
  if (!container) {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: container not found!');
    return;
  }
  
  const xCol = plotTraces[0].xCol || document.getElementById('xColumn').value;
  const yCol = plotTraces[0].yCol || document.getElementById('yColumn').value;
  const fileName = plotTraces[0].name.split('/')[1];
  const cols = window.parquetData && window.parquetData[plotTraces[0].fileKey] ? Object.keys(window.parquetData[plotTraces[0].fileKey]) : [];
  const displayCols = applyColumnRenames(cols, fileName);
  const xLabel = displayCols[cols.indexOf(xCol)] || xCol;
  const yLabel = displayCols[cols.indexOf(yCol)] || yCol;
  const showLegend = chart.showLegend !== false;
  const unifiedHover = chart.unifiedHover !== false;
  const hasBarTraces = plotTraces.some(t => t.visible && t.traceType === 'bar');
  const layout = {
    title: { text: chart.name, font: { size: 16 } },
    xaxis: { title: xLabel },
    yaxis: { title: yLabel },
    height: container.offsetHeight,
    margin: { r: 80, t: 50 },
    showlegend: showLegend,
    legend: { x: 0.98, y: 0.98, xanchor: 'right', yanchor: 'top', bgcolor: 'rgba(255,255,255,0.8)', bordercolor: '#ddd', borderwidth: 1 },
    hovermode: unifiedHover ? 'x unified' : 'closest'
  };
  
  if (hasBarTraces) {
    layout.barmode = 'stack';
  }
  
  const hasY2 = plotTraces.some(t => t.visible && t.yaxis === 'y2');
  if (hasY2) {
    const y2Trace = plotTraces.find(t => t.visible && t.yaxis === 'y2');
    const y2Col = y2Trace.yCol;
    const y2FileKey = y2Trace.fileKey;
    const y2FileName = y2Trace.name.split('/')[1];
    const y2Cols = y2FileKey && window.parquetData && window.parquetData[y2FileKey] ? Object.keys(window.parquetData[y2FileKey]) : [];
    const y2DisplayCols = applyColumnRenames(y2Cols, y2FileName);
    const y2Label = y2DisplayCols[y2Cols.indexOf(y2Col)] || y2Col;
    layout.yaxis2 = { title: y2Label, overlaying: 'y', side: 'right' };
  }
  
  if (chart.yaxisRange) {
    const range = chart.yaxisRange.split(',').map(v => parseFloat(v.trim()));
    if (range.length === 2 && !isNaN(range[0]) && !isNaN(range[1])) {
      layout.yaxis.range = range;
    }
  }
  if (chart.yaxis2Range) {
    const range = chart.yaxis2Range.split(',').map(v => parseFloat(v.trim()));
    if (range.length === 2 && !isNaN(range[0]) && !isNaN(range[1])) {
      if (!layout.yaxis2) layout.yaxis2 = { overlaying: 'y', side: 'right' };
      layout.yaxis2.range = range;
    }
  }
  
  if (traces.length > 0 && traces[0].x.length > 0) {
    const firstX = traces[0].x[0];
    if (typeof firstX === 'string' && (firstX.includes('-') || firstX.includes(':'))) {
      layout.xaxis.type = 'date';
    }
  }
  
  const config = { responsive: true };
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: calling Plotly.react with', traces.length, 'traces');
  Plotly.react(containerId, traces, layout, config).then(() => {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('renderPlotAsync: Plotly.react completed');
    showInfo('Plot ready.');
  }).catch(err => {
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).error('renderPlotAsync: Plotly.react error:', err);
  });
}

let resizeTimeout;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimeout);
  resizeTimeout = setTimeout(() => {
    if (currentView === 'plot') {
      const containerId = `plotContainer_${activeChartId}`;
      if (document.getElementById(containerId) && typeof Plotly !== 'undefined') {
        Plotly.Plots.resize(containerId);
      }
    }
  }, 250);
});
