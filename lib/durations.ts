const KEY = "stream-viewer-durations";

/** id -> seconds. Learned from the player the first time a stream loads (no extra requests). */
export type Durations = Record<string, number>;

export function loadDurations(): Durations {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "number" && v > 0));
  } catch {
    return {};
  }
}

export function saveDuration(id: string, seconds: number): Durations {
  const next = { ...loadDurations(), [id]: Math.round(seconds) };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  return next;
}

/** 75 -> "1:15", 3725 -> "1:02:05" */
export function formatDuration(total?: number): string {
  if (!total || !Number.isFinite(total) || total <= 0) return "";
  const s = Math.round(total);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
