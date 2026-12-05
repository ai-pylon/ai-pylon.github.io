import { state } from './state.js';
import { el, setCurrentUser, status } from "./helpers.js";
import { setViewMode } from "./navigation.js";

// --- Boot ---------------------------------------------------------------
  // Sidebar toggles mounted into the AppUI status bar's right slot (bottom-right
  // corner), the framework-supported affordance for status-area controls (same
  // slot the theme toggle uses). They mirror the View-menu items and reflect the
  // collapsed state via aria-pressed.
  // User-account indicator on the RIGHT of the menubar (default alice). Clicking
  // it opens a change-user dialog; the chosen id drives the file_storage Files
  // listing + save-to-storage.
  function mountUserIndicator() {
    // Superseded by the shared account control (account.js, loaded by shell.js),
    // which mounts a consistent fleet-wide button into #app-menubar. Keep this
    // as a no-op so existing call sites + updateUserIndicator() stay harmless.
    return;
    // eslint-disable-next-line no-unreachable
    var menubar = document.getElementById('app-menubar');
    if (!menubar || document.getElementById('user-indicator')) return;
    var btn = document.createElement('button');
    btn.id = 'user-indicator';
    btn.type = 'button';
    btn.className = 'ai-app-user';
    btn.title = 'Change user';
    btn.setAttribute('aria-label', 'Current user — click to change');
    btn.addEventListener('click', openChangeUserDialog);
    menubar.appendChild(btn);   // flex row; CSS margin-left:auto floats it right
    updateUserIndicator();
  }
  function updateUserIndicator() {
    var btn = document.getElementById('user-indicator');
    if (btn) btn.innerHTML = '<span class="ai-app-user-icon">\u25CB</span>' +
      '<span class="ai-app-user-name"></span>';
    var nameEl = btn && btn.querySelector('.ai-app-user-name');
    if (nameEl) nameEl.textContent = state.currentUser;
  }
  function openChangeUserDialog() {
    // Prefer the shared account dialog (change + fleet-app links) for a
    // consistent control across the fleet; fall back to a simple prompt.
    if (window.AppUIAccount && AppUIAccount.open) { AppUIAccount.open(); return; }
    if (window.AppUIDialog && AppUIDialog.prompt) {
      AppUIDialog.prompt('Change user id (scopes File storage + saves)', state.currentUser, function (v) {
        if (v != null && v.trim()) { setCurrentUser(v); status('User: ' + state.currentUser); }
      });
      return;
    }
    // Fallback (no AppUI dialog): minimal inline prompt.
    var v = window.prompt('User id', state.currentUser);
    if (v != null && v.trim()) { setCurrentUser(v); status('User: ' + state.currentUser); }
  }

  function mountSidebarToggles(container) {
    const make = (side, label, glyph) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-app-sidebar-toggle';
      btn.textContent = glyph;
      btn.title = `Toggle ${label} sidebar`;
      btn.setAttribute('aria-label', `Toggle ${label} sidebar`);
      const selector = side === 'left' ? '.ai-app-left' : '.ai-app-right';
      const sync = () => {
        const shown = !document.querySelector(selector)?.classList.contains('ai-app-hidden');
        btn.setAttribute('aria-pressed', shown ? 'true' : 'false');
      };
      btn.addEventListener('click', () => {
        if (side === 'left') state.shell?.toggleLeftSidebar(); else state.shell?.toggleRightSidebar();
        sync(); window.requestAnimationFrame(sync);
      });
      sync();   // initial state (synchronous)
      return btn;
    };
    // View-mode buttons: Scroll (continuous) / Single (one) / Split (two side
    // by side). All three visible in the status bar; the active one is pressed.
    const mkMode = (mode, glyph, label) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-app-mode-toggle';
      btn.dataset.mode = mode;
      btn.textContent = glyph;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', String(state.viewMode === mode));
      btn.addEventListener('click', () => setViewMode(mode));
      return btn;
    };
    const scrollBtn = mkMode('scroll', '≣', 'Continuous scroll view');
    const singleBtn = mkMode('single', '▭', 'One-by-one (single slide) view');
    const splitBtn = mkMode('split', '⊟', 'Split (two slides side by side)');
    // Fullscreen toggle for the reading pane.
    const fs = document.createElement('button');
    fs.type = 'button';
    fs.className = 'ai-app-fs-toggle';
    fs.textContent = '⛶';
    fs.title = 'Fullscreen (F11 / Esc to exit)';
    fs.setAttribute('aria-label', 'Toggle fullscreen');
    fs.setAttribute('aria-pressed', 'false');
    fs.addEventListener('click', toggleFullscreen);
    container.append(scrollBtn, singleBtn, splitBtn, fs, make('left', 'left', '⇤'), make('right', 'right', '⇥'));
  }

  // --- Fullscreen ---------------------------------------------------------
  // Present the reading pane (#output) fullscreen using the Fullscreen API.
  function toggleFullscreen() {
    const target = el('output');
    if (!target) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      (target.requestFullscreen ? target.requestFullscreen() : Promise.reject()).catch(() => {});
    }
  }
export { mountUserIndicator, updateUserIndicator, mountSidebarToggles, toggleFullscreen };

