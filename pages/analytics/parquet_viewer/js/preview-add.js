// Commit selected preview traces to the active chart.
function addTracesToPlot() {
  const plotDiv = document.getElementById(`plotContainer_${activeChartId}`);
  if (!plotDiv) {
    showInfo('Plot container not found.', true);
    return;
  }
  
  const xCol = document.getElementById('xColumn').value;
  const ySelect = document.getElementById('yColumn');
  const yCols = Array.from(ySelect.selectedOptions).map(opt => opt.value);
  const groupCol = document.getElementById('groupColumn').value;
  const traceType = document.getElementById('traceTypeSelect') ? document.getElementById('traceTypeSelect').value : 'scatter';
  
  if (!xCol || yCols.length === 0) {
    showInfo('Please select X and Y columns.', true);
    return;
  }
  
  const visiblePreviewTraces = new Set();
  const fileToGroups = new Map();
  
  if (plotDiv.data) {
    plotDiv.data.forEach(trace => {
      const visible = trace.visible === undefined || trace.visible === true || trace.visible === 'true';
      
      if (trace.name && trace.name.startsWith('[Preview]') && visible) {
        const fullName = trace.name.replace('[Preview] ', '');
        const lastUnderscore = fullName.lastIndexOf('_');
        const slashPos = fullName.indexOf('/');
        
        if (lastUnderscore > slashPos) {
          const fileName = fullName.substring(0, lastUnderscore);
          const groupValue = fullName.substring(lastUnderscore + 1);
          if (!fileToGroups.has(fileName)) fileToGroups.set(fileName, new Set());
          fileToGroups.get(fileName).add(groupValue);
        } else {
          visiblePreviewTraces.add(fullName);
        }
      }
    });
  }
  
  let added = 0;
  const selected = [];
  document.querySelectorAll('input[type="checkbox"][data-name]:checked').forEach(cb => {
    selected.push({ folder: cb.dataset.folder, name: cb.dataset.name });
  });
  
  const plotTraces = getPlotTraces();
  
  selected.forEach(item => {
    const file = window.parquetIndex[item.folder].find(f => f.name === item.name);
    const traceName = `${item.folder}/${item.name}`;
    
    if (file && window.processedData && window.processedData[file.key]) {
      yCols.forEach(yCol => {
        const unrestricted = visiblePreviewTraces.size === 0 && fileToGroups.size === 0;
        const wholeFileVisible = visiblePreviewTraces.has(traceName);
        if (!unrestricted && !wholeFileVisible && !fileToGroups.has(traceName)) return;
        const existingTrace = plotTraces.find(t =>
          t.name === traceName && t.xCol === xCol && t.yCol === yCol && t.groupCol === groupCol
        );
        if (existingTrace) return;
        const trace = { name: traceName, fileKey: file.key, visible: true,
          xCol, yCol, groupCol, traceType };
        if (!unrestricted && !wholeFileVisible) {
          trace.visibleGroups = Array.from(fileToGroups.get(traceName));
        }
        plotTraces.push(trace);
        added++;
      });
    }
  });
  
  if (added > 0) {
    setPlotTraces(plotTraces);
    updatePlotControls();
    updateTraceList();
    renderPlot();
    showInfo(`Added ${added} trace(s). Total: ${plotTraces.length}`);
  } else {
    showInfo('No new traces to add.', true);
  }
}
