import { writingState } from "./context.js";
import { flash } from "./helpers.js";
import { store, load } from "./storage.js";

export function loadIntent() {
    writingState.intentProfile = load('intentProfile', '');
    writingState.intentHistory = load('intentHistory', []);
  }

export function rememberIntent(instruction) {
    writingState.intentHistory.push(instruction);
    if (writingState.intentHistory.length > 20) writingState.intentHistory = writingState.intentHistory.slice(-20);
    store('intentHistory', writingState.intentHistory);
  }

export function buildIntentContext() {
    var parts = [];
    if (writingState.intentProfile) parts.push('Writing profile: ' + writingState.intentProfile);
    if (writingState.intentHistory.length) {
      parts.push('Recent instructions:\n' + writingState.intentHistory.slice(-5).map(function(h) { return '- ' + h; }).join('\n'));
    }
    return parts.length ? parts.join('\n\n') : '';
  }

export function manageIntent() {
    var msg = 'Current profile: ' + (writingState.intentProfile || '(empty)') + '\n\n' +
      'Remembered (' + writingState.intentHistory.length + '):\n' +
      writingState.intentHistory.slice(-5).join('\n') + '\n\n' +
      'Enter new profile (or leave empty to keep current):';
    AppUIDialog.prompt(msg, writingState.intentProfile, function(newProfile) {
      if (newProfile == null || writingState.scope?.destroyed) return;
      writingState.intentProfile = newProfile;
      store('intentProfile', writingState.intentProfile);
      flash('Profile updated');
    });
  }
