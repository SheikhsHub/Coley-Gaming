/** Sketch It words this phone has seen recently, so new games and new rooms reach for other words first. */
const KEY = 'allhere.sketchRecent';
const MAX = 400;

export function recentSketchWords(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string').slice(-MAX) : [];
  } catch {
    return [];
  }
}

export function rememberSketchWords(words: readonly string[]) {
  if (!words.length) return;
  try {
    const fresh = new Set(words);
    const all = [...recentSketchWords().filter((w) => !fresh.has(w)), ...words].slice(-MAX);
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}
