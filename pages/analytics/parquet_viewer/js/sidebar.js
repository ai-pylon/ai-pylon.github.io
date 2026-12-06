// Sidebar functionality
let sidebarWidth = 350;
let isResizing = false;

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const collapseBtn = document.getElementById('collapseBtn');
  const isCollapsed = sidebar.classList.contains('collapsed');
  
  if (isCollapsed) {
    sidebar.classList.remove('collapsed');
    sidebar.style.width = sidebarWidth + 'px';
    collapseBtn.textContent = '◀';
  } else {
    const computedWidth = sidebar.offsetWidth;
    if (computedWidth > 0) {
      sidebarWidth = computedWidth;
    }
    sidebar.classList.add('collapsed');
    collapseBtn.textContent = '▶';
  }
  
  setTimeout(() => {
    if (currentView === 'plot') {
      const containerId = `plotContainer_${activeChartId}`;
      const container = document.getElementById(containerId);
      if (container && typeof Plotly !== 'undefined') {
        Plotly.Plots.resize(containerId);
      }
    }
  }, 300);
}

function initResize() {
  const resizeHandle = document.getElementById('resizeHandle');
  const sidebar = document.getElementById('sidebar');
  
  if (!resizeHandle || !sidebar) return;
  
  resizeHandle.addEventListener('mousedown', (e) => {
    if (e.target.id === 'collapseBtn' || e.target.closest('#collapseBtn')) return;
    isResizing = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const newWidth = e.clientX;
    if (newWidth >= 200 && newWidth <= 800) {
      sidebar.style.width = newWidth + 'px';
      sidebarWidth = newWidth;
    }
  });

  document.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (currentView === 'plot') {
        const containerId = `plotContainer_${activeChartId}`;
        const container = document.getElementById(containerId);
        if (container && typeof Plotly !== 'undefined') {
          Plotly.Plots.resize(containerId);
        }
      }
    }
  });
}
