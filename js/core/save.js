const memory = new Map();

/** localStorage when the frame allows it, plain memory when it does not. */
export function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) return JSON.parse(raw);
  } catch { /* refused or damaged: use memory */ }
  return memory.has(key) ? memory.get(key) : fallback;
}

export function write(key, value) {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch { /* refused: memory still holds it */ }
}

export function erase(key) {
  memory.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch { /* refused */ }
}

export const SAVE = 'krungmai.save.v1';
export const SETTINGS = 'krungmai.settings.v1';
