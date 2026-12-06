function exportPlotTraces() {
  if (plotCharts.every(c => c.traces.length === 0)) {
    alert('No traces to export.');
    return;
  }
  const code = `// Plot preset
// Load this file in HTML: <script src="js/plot-preset.js"></script>

if (typeof plotCharts !== 'undefined') {
  plotCharts = ${JSON.stringify(plotCharts, null, 2)};
  activeChartId = ${activeChartId};
  nextChartId = ${nextChartId};
  if (typeof renderChartList === 'function') {
    renderChartList();
    renderPlotContainers();
    updateTraceList();
  }
}`;
  document.getElementById('plotExportText').value = code;
  document.getElementById('plotExportDialog').style.display = 'block';
}

function copyPlotExport() {
  const text = document.getElementById('plotExportText');
  text.select();
  document.execCommand('copy');
  alert('Copied to clipboard!');
}

function importPlotPreset() {
  const code = prompt('Paste the plot preset code:');
  if (!code) return;
  try {
    eval(code);
    if (typeof renderChartList === 'function') {
      renderChartList();
      renderPlotContainers();
      updateTraceList();
    }
    showInfo('Plot preset imported successfully!');
  } catch (e) {
    showInfo('Error importing plot preset: ' + e.message, true);
  }
}

function applyTraceTemplate(template) {
  if (!template.fileType || !window.parquetData) return;
  
  const plotTraces = getPlotTraces();
  const matchingFiles = Object.keys(window.parquetData).filter(key => key.endsWith('_' + template.fileType));
  
  matchingFiles.forEach(fileKey => {
    const folderName = fileKey.replace('_' + template.fileType, '').replace(/_/g, '.');
    const name = `${folderName}/${template.fileType}`;
    
    if (plotTraces.some(t => t.fileKey === fileKey)) return;
    
    const trace = {
      name,
      fileKey,
      visible: true,
      xCol: template.xCol,
      yCol: template.yCol,
      groupCol: template.groupCol || ''
    };
    
    if (template.legendName) trace.legendName = template.legendName;
    if (template.hoverCols) trace.hoverCols = template.hoverCols;
    if (template.color) trace.color = template.color;
    
    plotTraces.push(trace);
  });
  
  setPlotTraces(plotTraces);
  updateTraceList();
  renderPlot();
}
