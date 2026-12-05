import { store, load } from "./storage.js";

export function getEditHistory() { return load('editHistory', []); }

export function saveEditToHistory(instruction, original, replacement) {
    var history = getEditHistory();
    history.push({
      time: new Date().toISOString(),
      instruction: instruction,
      original: (original || '').slice(0, 200),
      replacement: (replacement || '').slice(0, 200),
    });
    if (history.length > 50) history = history.slice(-50);
    store('editHistory', history);
  }
