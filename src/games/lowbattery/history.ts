const SEEN_KEY = 'porchlight.lowbattery.seen';

export function loadSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}
export function remember(ids: string[]) {
  try {
    const recent = new Set(ids);
    const all = [...[...loadSeen()].filter((id) => !recent.has(id)), ...recent];
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

