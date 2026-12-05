import { writingState } from "./context.js";

export function store(key, val) { AppUI.utils.storage.setJSON(writingState.STORAGE_PREFIX + key, val); }
export function load(key, def) { return AppUI.utils.storage.getJSON(writingState.STORAGE_PREFIX + key, def); }
