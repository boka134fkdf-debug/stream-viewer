const FAVORITES_KEY = "stream-viewer-favorites";

export type Favorites = Record<string, number>;

export function loadFavorites(): Favorites {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Favorites = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && v > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function toggleFavorite(id: string): Favorites {
  const current = loadFavorites();
  if (id in current) delete current[id];
  else current[id] = Date.now();
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(current));
  } catch {}
  return current;
}

export function removeFavorite(id: string): Favorites {
  const current = loadFavorites();
  if (id in current) {
    delete current[id];
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(current));
    } catch {}
  }
  return current;
}
