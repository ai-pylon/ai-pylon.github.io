// Memory view rendering, refresh and unload controls.
function unloadFile(fileKey) {
  if (window.processedData && window.processedData[fileKey]) {
    delete window.processedData[fileKey];
    if (typeof addNotification === 'function') addNotification(`Unloaded expanded data: ${fileKey}`, 'info');
    renderMemoryView();
  }
  if (window.previewData && window.previewData[fileKey]) {
    delete window.previewData[fileKey];
    renderMemoryView();
  }
}

function unloadCompressed(fileKey) {
  if (window.parquetData && window.parquetData[fileKey]) {
    delete window.parquetData[fileKey];
    if (window.processedData && window.processedData[fileKey]) {
      delete window.processedData[fileKey];
    }
    if (window.previewData && window.previewData[fileKey]) {
      delete window.previewData[fileKey];
    }
    if (typeof addNotification === 'function') addNotification(`Unloaded compressed data: ${fileKey}`, 'info');
    renderMemoryView();
  }
}

function unloadAll() {
  if (confirm('Unload all expanded data from memory?')) {
    clearExpandedCache();
    if (typeof addNotification === 'function') addNotification('All expanded data unloaded', 'info');
    renderMemoryView();
  }
}

function unloadAllCompressed() {
  if (confirm('Unload all data (compressed + expanded)?')) {
    window.processedData = {};
    window.previewData = {};
    window.parquetData = {};
    if (typeof addNotification === 'function') addNotification('All data unloaded', 'warning');
    renderMemoryView();
  }
}

function renderMemoryView() {
  currentMemoryStats = getMemoryStats();
  const stats = currentMemoryStats;
  const view = document.getElementById('memoryView');
  if (!view) return;

  const totalMemory = stats.totalSize + stats.compressedSize;
  const savingsPercent = stats.totalSize > 0 ? (((stats.totalSize - stats.compressedSize) / stats.totalSize) * 100).toFixed(1) : 0;

  let html = `
    <div style="margin-bottom:20px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h2 style="margin:0;">Memory Management</h2>
        <button onclick="refreshMemoryView()" style="padding:8px 15px;background:#007bff;color:white;border:none;border-radius:3px;cursor:pointer;">🔄 Refresh</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:15px;margin:20px 0;">
        <div style="padding:15px;background:#e3f2fd;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#1976d2;">${stats.loadedFiles}</div>
          <div style="color:#666;">Expanded</div>
        </div>
        <div style="padding:15px;background:#e1f5fe;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#0288d1;">${stats.previewFiles}</div>
          <div style="color:#666;">Preview</div>
        </div>
        <div style="padding:15px;background:#fff3e0;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#f57c00;">${stats.compressedFiles}</div>
          <div style="color:#666;">Compressed</div>
        </div>
        <div style="padding:15px;background:#e8f5e9;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#388e3c;">${formatBytes(totalMemory)}</div>
          <div style="color:#666;">Total Memory</div>
        </div>
        <div style="padding:15px;background:#f3e5f5;border-radius:4px;">
          <div style="font-size:24px;font-weight:bold;color:#7b1fa2;">${savingsPercent}%</div>
          <div style="color:#666;">Compression</div>
        </div>
      </div>
      <div style="margin:15px 0;display:flex;gap:10px;">
        <button onclick="unloadAll()" style="padding:10px 20px;background:#ff9800;color:white;border:none;border-radius:3px;cursor:pointer;flex:1;">
          Clear Expanded (${formatBytes(stats.totalSize)})
        </button>
        <button onclick="unloadAllCompressed()" style="padding:10px 20px;background:#dc3545;color:white;border:none;border-radius:3px;cursor:pointer;flex:1;">
          Clear All (${formatBytes(totalMemory)})
        </button>
        <button onclick="refreshMemoryView()" style="padding:10px 20px;background:#28a745;color:white;border:none;border-radius:3px;cursor:pointer;flex:1;">
          🔄 Refresh
        </button>
      </div>
      <div style="padding:10px;background:${stats.totalSize > 100000000 ? '#fff3cd' : '#e8f5e9'};border:1px solid ${stats.totalSize > 100000000 ? '#ffc107' : '#4caf50'};border-radius:4px;margin:10px 0;font-size:13px;">
        <strong>${stats.totalSize > 100000000 ? '⚠️ High Memory:' : '✓ Optimized:'}</strong> ${stats.totalSize > 100000000 ? 'Click Clear Expanded then reload files to apply optimization.' : 'Arrays stored as strings.'}
      </div>
    </div>
    <div style="margin-top:20px;">
      <h3>Files in Memory</h3>
      <table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:13px;">
        <thead>
          <tr style="background:#f5f5f5;">
            <th style="padding:8px;text-align:left;border:1px solid #ddd;">File</th>
            <th style="padding:8px;text-align:center;border:1px solid #ddd;">State</th>
            <th style="padding:8px;text-align:right;border:1px solid #ddd;">Size</th>
            <th style="padding:8px;text-align:center;border:1px solid #ddd;">Action</th>
          </tr>
        </thead>
        <tbody>
  `;

  stats.files.sort((a, b) => {
    if (a.loaded !== b.loaded) return a.loaded ? -1 : 1;
    if (a.preview !== b.preview) return a.preview ? -1 : 1;
    if (a.compressed !== b.compressed) return a.compressed ? -1 : 1;
    return b.size - a.size;
  }).forEach(file => {
    let statusColor, statusText, statusBg;
    if (file.loaded) {
      statusColor = '#1976d2';
      statusText = '🔵 Expanded';
      statusBg = '#e3f2fd';
    } else if (file.preview) {
      statusColor = '#0288d1';
      statusText = '🔷 Preview';
      statusBg = '#e1f5fe';
    } else if (file.compressed) {
      statusColor = '#f57c00';
      statusText = '🟠 Compressed';
      statusBg = '#fff3e0';
    } else {
      statusColor = '#999';
      statusText = '○ Not Loaded';
      statusBg = '#fafafa';
    }
    
    const detailsBtn = file.details ? `<button onclick="showMemoryDetails('${file.key.replace(/'/g, "\\'")}')">Details</button>` : '';
    const detailsBtnStyle = 'padding:4px 8px;background:#17a2b8;color:white;border:none;border-radius:3px;cursor:pointer;font-size:11px;margin-left:5px;';
    const detailsBtnFinal = detailsBtn ? detailsBtn.replace('<button', `<button style="${detailsBtnStyle}"`) : '';
    html += `
      <tr style="background:${statusBg};">
        <td style="padding:8px;border:1px solid #ddd;">${file.key}</td>
        <td style="padding:8px;border:1px solid #ddd;color:${statusColor};font-weight:bold;text-align:center;">${statusText}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:right;">${formatBytes(file.size)}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:center;">
          ${file.loaded ? `<button onclick="unloadFile('${file.key}')" style="padding:4px 10px;background:#ff9800;color:white;border:none;border-radius:3px;cursor:pointer;font-size:12px;">Unload</button>` : 
            file.compressed ? `<button onclick="unloadCompressed('${file.key}')" style="padding:4px 10px;background:#dc3545;color:white;border:none;border-radius:3px;cursor:pointer;font-size:12px;">Remove</button>` : '-'}
          ${detailsBtnFinal}
        </td>
      </tr>
    `;
  });

  html += `
        </tbody>
      </table>
    </div>
    <div id="memoryDetailsModal" style="display:none;position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:white;border:2px solid #ddd;box-shadow:0 4px 20px rgba(0,0,0,0.3);z-index:2000;padding:20px;border-radius:8px;min-width:500px;max-width:80%;max-height:80vh;overflow-y:auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px;">
        <h3 style="margin:0;">Memory Breakdown</h3>
        <button onclick="closeMemoryDetails()" style="padding:5px 10px;background:#6c757d;color:white;border:none;border-radius:3px;cursor:pointer;">Close</button>
      </div>
      <div id="memoryDetailsContent"></div>
    </div>
    <div id="memoryDetailsOverlay" style="display:none;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:1999;" onclick="closeMemoryDetails()"></div>
  `;

  const rawDataHtml = `
    <div style="margin-top:30px;padding:15px;background:#f8f9fa;border:1px solid #dee2e6;border-radius:4px;">
      <h3>Raw Variables</h3>
      <div style="margin:10px 0;">
        <strong>window.parquetData keys:</strong>
        <pre style="background:#fff;padding:10px;border:1px solid #ddd;overflow:auto;max-height:200px;font-size:11px;">${window.parquetData ? JSON.stringify(Object.keys(window.parquetData), null, 2) : 'undefined'}</pre>
      </div>
      <div style="margin:10px 0;">
        <strong>window.processedData keys:</strong>
        <pre style="background:#fff;padding:10px;border:1px solid #ddd;overflow:auto;max-height:200px;font-size:11px;">${window.processedData ? JSON.stringify(Object.keys(window.processedData), null, 2) : 'undefined'}</pre>
      </div>
      <div style="margin:10px 0;">
        <strong>window.previewData keys:</strong>
        <pre style="background:#fff;padding:10px;border:1px solid #ddd;overflow:auto;max-height:200px;font-size:11px;">${window.previewData ? JSON.stringify(Object.keys(window.previewData), null, 2) : 'undefined'}</pre>
      </div>
    </div>
  `;
  
  if (stats.files.length === 0) {
    view.innerHTML = `
      <div style="padding:40px;text-align:center;color:#666;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
          <h2 style="margin:0;">No Files in Memory</h2>
          <button onclick="refreshMemoryView()" style="padding:8px 15px;background:#007bff;color:white;border:none;border-radius:3px;cursor:pointer;">🔄 Refresh</button>
        </div>
        <p>Check files in the sidebar and click Refresh.</p>
        <p style="font-size:12px;margin-top:20px;">Debug: parquetData=${window.parquetData ? Object.keys(window.parquetData).length : 0}, processedData=${window.processedData ? Object.keys(window.processedData).length : 0}, previewData=${window.previewData ? Object.keys(window.previewData).length : 0}</p>
      </div>
      ${rawDataHtml}
    `;
  } else {
    view.innerHTML = html + rawDataHtml;
  }
}

let currentMemoryStats = null;

function refreshMemoryView() {
  if (!window.parquetData) window.parquetData = {};
  
  const checkedBoxes = document.querySelectorAll('input[type="checkbox"][data-name]:checked');
  (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Checked boxes:', checkedBoxes.length);
  
  checkedBoxes.forEach(cb => {
    const folder = cb.dataset.folder;
    const name = cb.dataset.name;
    const file = window.parquetIndex[folder].find(f => f.name === name);
    if (file && !window.parquetData[file.key]) {
      (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Loading:', file.path);
      const script = document.createElement('script');
      script.src = file.path;
      script.dataset.parquet = 'true';
      document.head.appendChild(script);
    }
  });
  
  setTimeout(() => {
    const compressedCount = window.parquetData ? Object.keys(window.parquetData).length : 0;
    const expandedCount = window.processedData ? Object.keys(window.processedData).length : 0;
    (window.AppUILogger?.console('analytics/parquet_viewer') || console).log('Refresh - Compressed:', compressedCount, 'Expanded:', expandedCount);
    renderMemoryView();
    if (typeof addNotification === 'function') {
      const stats = currentMemoryStats;
      addNotification(`Memory refreshed: ${stats.loadedFiles} expanded, ${stats.compressedFiles} compressed`, 'info');
    }
  }, 200);
}
