// Configuration JSON transfer and file downloads.
function downloadTextFile(filename, text) {
  AppUICore.downloadText(text, filename, 'text/javascript');
}

function copyStorageToClipboard() {
  const stored = localStorage.getItem('parquetViewerData');
  if (!stored) {
    showInfo('No data to copy', true);
    return;
  }
  
  const data = JSON.parse(stored);
  const jsonStr = JSON.stringify(data, null, 2);
  
  navigator.clipboard.writeText(jsonStr).then(() => {
    showInfo('Copied to clipboard!');
  }).catch(err => {
    showInfo('Failed to copy: ' + err.message, true);
  });
}

function downloadStorage() {
  const stored = localStorage.getItem('parquetViewerData');
  if (!stored) {
    showInfo('No data to download', true);
    return;
  }
  
  const data = JSON.parse(stored);
  AppUICore.downloadJson(data, 'parquet-viewer-config.json');
  showInfo('Downloaded configuration file');
}

function importStorage() {
  const text = document.getElementById('importStorageText').value.trim();
  if (!text) {
    showInfo('Please paste JSON data first', true);
    return;
  }
  
  try {
    const data = JSON.parse(text);
    localStorage.setItem('parquetViewerData', JSON.stringify(data));
    loadFromLocalStorage();
    renderStorageView();
    showInfo('Imported and loaded configuration');
  } catch (e) {
    showInfo('Invalid JSON: ' + e.message, true);
  }
}

