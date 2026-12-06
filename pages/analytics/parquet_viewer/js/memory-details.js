// Memory details dialog; uses shared page statistics and formatting.
function showMemoryDetails(fileKey) {
  currentMemoryStats = getMemoryStats();
  const file = currentMemoryStats.files.find(f => f.key === fileKey);
  if (!file || !file.details) return;
  
  const modal = document.getElementById('memoryDetailsModal');
  const overlay = document.getElementById('memoryDetailsOverlay');
  const content = document.getElementById('memoryDetailsContent');
  
  let html = `<div style="margin-bottom:10px;"><strong>File:</strong> ${fileKey}</div>`;
  html += `<div style="margin-bottom:10px;"><strong>Total:</strong> ${formatBytes(file.size)}</div>`;
  html += `<table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:12px;">`;
  html += `<thead><tr style="background:#f5f5f5;">`;
  html += `<th style="padding:8px;border:1px solid #ddd;text-align:left;">Column</th>`;
  if (file.loaded) {
    html += `<th style="padding:8px;border:1px solid #ddd;text-align:right;">Rows</th>`;
  }
  html += `<th style="padding:8px;border:1px solid #ddd;text-align:right;">Size</th>`;
  if (file.compressed) {
    html += `<th style="padding:8px;border:1px solid #ddd;text-align:center;">Type</th>`;
  }
  html += `<th style="padding:8px;border:1px solid #ddd;text-align:left;">Sample</th>`;
  html += `</tr></thead><tbody>`;
  
  file.details.forEach((d, idx) => {
    html += `<tr>`;
    html += `<td style="padding:6px;border:1px solid #ddd;">${d.col}</td>`;
    if (file.loaded) {
      html += `<td style="padding:6px;border:1px solid #ddd;text-align:right;">${d.rows.toLocaleString()}</td>`;
    }
    html += `<td style="padding:6px;border:1px solid #ddd;text-align:right;">${formatBytes(d.size)}</td>`;
    if (file.compressed) {
      html += `<td style="padding:6px;border:1px solid #ddd;text-align:center;font-size:10px;">${d.compressionType || '-'}</td>`;
    }
    
    let sampleText = '';
    if (file.loaded && d.sample && Array.isArray(d.sample)) {
      sampleText = d.sample.map(s => {
        if (typeof s === 'string') {
          return s.length > 25 ? s.substring(0, 25) + '...' : s;
        }
        return String(s);
      }).join(', ');
      if (sampleText.length > 60) sampleText = sampleText.substring(0, 60) + '...';
    } else if (file.compressed && d.sample) {
      if (d.sample._const !== undefined) {
        sampleText = `const: ${JSON.stringify(d.sample._const).substring(0, 40)} × ${d.sample._len}`;
      } else if (d.sample._rle) {
        sampleText = `rle: ${d.sample._rle.length} runs`;
      } else if (d.sample._base !== undefined) {
        sampleText = `base: ${d.sample._base} + ${d.sample._offsets.length} offsets`;
      } else if (d.sample._zero_array !== undefined) {
        sampleText = `zero_array[${d.sample._zero_array}] × ${d.sample._len}`;
      } else {
        sampleText = JSON.stringify(d.sample).substring(0, 50);
      }
    }
    html += `<td style="padding:6px;border:1px solid #ddd;font-family:monospace;font-size:10px;">${sampleText}</td>`;
    html += `</tr>`;
  });
  
  html += `</tbody></table>`;
  html += `<div style="margin-top:15px;padding:10px;background:#f8f9fa;border-radius:4px;font-size:11px;color:#666;">`;
  if (file.loaded) {
    html += `<strong>Calculation:</strong> Arrays count nested items. Strings use 2 bytes/char. Numbers use 8 bytes.`;
  } else {
    html += `<strong>Calculation:</strong> JSON string length. Compression reduces size 80-95%.`;
  }
  html += `</div>`;
  
  content.innerHTML = html;
  modal.style.display = 'block';
  overlay.style.display = 'block';
}

function closeMemoryDetails() {
  document.getElementById('memoryDetailsModal').style.display = 'none';
  document.getElementById('memoryDetailsOverlay').style.display = 'none';
}

