// Tooltip functionality
function showTooltip(event, text) {
  let tooltip = document.getElementById('customTooltip');
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.id = 'customTooltip';
    tooltip.style.cssText = 'position:fixed;background:rgba(0,0,0,0.85);color:white;padding:8px 12px;border-radius:4px;font-size:12px;z-index:10000;pointer-events:none;max-width:300px;word-wrap:break-word;';
    document.body.appendChild(tooltip);
  }
  
  tooltip.innerHTML = text;
  tooltip.style.display = 'block';
  
  let left = event.pageX + 10;
  let top = event.pageY + 10;
  
  setTimeout(() => {
    const rect = tooltip.getBoundingClientRect();
    if (left + rect.width > window.innerWidth) left = event.pageX - rect.width - 10;
    if (top + rect.height > window.innerHeight) top = event.pageY - rect.height - 10;
    
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
  }, 0);
}

function showColumnTooltip(event) {
  const col = event.target.dataset.col;
  const file = event.target.dataset.file;
  const desc = getColumnDescription(col, file);
  const text = desc ? `${desc}<br><br><strong>${col}</strong>` : col;
  showTooltip(event, text);
}

function hideTooltip() {
  const tooltip = document.getElementById('customTooltip');
  if (tooltip) tooltip.style.display = 'none';
}

window.showTooltip = showTooltip;
window.hideTooltip = hideTooltip;
window.showColumnTooltip = showColumnTooltip;
