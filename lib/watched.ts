const KEY = "stream-viewer-watched";
/** A stream keeps its "Watched" label for 7 days after it was last played. */
export const WATCHED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** id -> expiry timestamp (ms). Expired entries are dropped on read. */
export type Watched = Record<string, number>;

export function loadWatched(): Watched {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const now = Date.now();
    const out: Watched = {};
    for (const [id, exp] of Object.entries(parsed)) if (typeof exp === "number" && exp > now) out[id] = exp;
    if (Object.keys(out).length !== Object.keys(parsed).length) localStorage.setItem(KEY, JSON.stringify(out));
    return out;
  } catch {
    return {};
  }
}

/** Marks a stream watched and returns the updated map. */
export function markWatched(id: string): Watched {
  const next = { ...loadWatched(), [id]: Date.now() + WATCHED_TTL_MS };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function daysLeft(expiry: number): number {
  return Math.max(1, Math.ceil((expiry - Date.now()) / 86_400_000));
}
