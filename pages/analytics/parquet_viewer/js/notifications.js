// Notification management
let notificationLog = [];

function showInfo(message, isError = false) {
  notificationLog.push({
    message,
    isError,
    timestamp: new Date().toLocaleString()
  });
  
  if (typeof currentView !== 'undefined' && currentView === 'notifications') renderNotifications();
  
  return window.AppUIReady.then(() => {
    AppUIToast[isError ? 'error' : 'info'](message, 5000);
  });
}

function renderNotifications() {
  const container = document.getElementById('notificationsList');
  if (!container) return;
  
  if (notificationLog.length === 0) {
    container.innerHTML = '<div style="text-align:center;color:#666;padding:40px;">No notifications yet.</div>';
    return;
  }
  
  container.innerHTML = notificationLog.slice().reverse().map((n, idx) => 
    `<div style="padding:12px;margin-bottom:8px;background:${n.isError ? '#f8d7da' : '#d1ecf1'};border:1px solid ${n.isError ? '#f5c6cb' : '#bee5eb'};border-radius:4px;">
      <div style="display:flex;justify-content:space-between;align-items:start;">
        <div style="flex:1;">
          <div style="font-size:11px;color:#666;margin-bottom:4px;">${n.timestamp}</div>
          <div style="color:${n.isError ? '#721c24' : '#0c5460'};">${n.message}</div>
        </div>
        <span style="font-size:20px;margin-left:10px;">${n.isError ? '❌' : 'ℹ️'}</span>
      </div>
    </div>`
  ).join('');
}

function clearNotifications() {
  if (confirm('Clear all notifications?')) {
    notificationLog = [];
    renderNotifications();
  }
}
