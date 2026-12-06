function addChartFromTemplate() {
  if (!window.plotTemplates || window.plotTemplates.length === 0) {
    alert('No templates available. Define templates in plot-preset.js first.');
    return;
  }
  
  const name = prompt('Enter chart name:', `Chart ${nextChartId + 1}`);
  if (!name) return;
  
  const templatesByType = {};
  window.plotTemplates.forEach((t, idx) => {
    if (!templatesByType[t.fileType]) templatesByType[t.fileType] = [];
    templatesByType[t.fileType].push({ ...t, idx });
  });
  
  const html = Object.entries(templatesByType).map(([fileType, templates]) => 
    `<div style="margin:10px 0;padding:10px;border:1px solid #ddd;border-radius:3px;">
      <strong>${fileType}</strong> (${templates.length} traces)
      <div style="margin-top:5px;">
        ${templates.map(t => 
          `<label style="display:block;margin:3px 0;font-size:12px;">
            <input type="checkbox" value="${t.idx}" checked> ${t.legendName || t.yCol}
          </label>`
        ).join('')}
      </div>
    </div>`
  ).join('');
  
  const dialog = document.createElement('div');
  dialog.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;border:1px solid #ddd;box-shadow:0 4px 10px rgba(0,0,0,0.3);z-index:2000;padding:20px;border-radius:4px;min-width:400px;max-height:80vh;overflow-y:auto;';
  dialog.innerHTML = `<h3 style="margin:0 0 15px 0;">Select Templates</h3>
    <div>${html}</div>
    <div style="margin-top:15px;text-align:right;">
      <button onclick="this.parentElement.parentElement.remove();document.getElementById('templateDialogOverlay').remove();" style="padding:8px 15px;background:#6c757d;color:white;border:none;border-radius:3px;margin-right:5px;">Cancel</button>
      <button onclick="applySelectedTemplates('${name}')" style="padding:8px 15px;background:#28a745;color:white;border:none;border-radius:3px;">Create</button>
    </div>`;
  
  const overlay = document.createElement('div');
  overlay.id = 'templateDialogOverlay';
  overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:1999;';
  overlay.onclick = () => { dialog.remove(); overlay.remove(); };
  
  document.body.appendChild(overlay);
  document.body.appendChild(dialog);
}

function applySelectedTemplates(chartName) {
  const selected = Array.from(document.querySelectorAll('#templateDialogOverlay ~ div input[type="checkbox"]:checked')).map(cb => parseInt(cb.value));
  document.querySelector('#templateDialogOverlay ~ div').remove();
  document.getElementById('templateDialogOverlay').remove();
  
  plotCharts.push({ id: nextChartId, name: chartName, traces: [] });
  activeChartId = nextChartId;
  nextChartId++;
  renderChartList();
  renderPlotContainers();
  
  selected.forEach(idx => {
    if (window.plotTemplates[idx]) {
      applyTraceTemplate(window.plotTemplates[idx]);
    }
  });
  
  updatePlotControls();
  showInfo(`Created chart "${chartName}" with ${selected.length} template(s) applied.`);
}
