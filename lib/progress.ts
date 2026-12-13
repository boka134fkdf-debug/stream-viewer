const PROGRESS_KEY = "stream-viewer-progress";
const MAX_ENTRIES = 120;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SavedProgress {
  /** Playback position in seconds. */
  time: number;
  /** Total duration in seconds. */
  duration: number;
  /** Last updated epoch ms. */
  at: number;
}

export type ProgressMap = Record<string, SavedProgress>;

export function loadProgress(): ProgressMap {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const now = Date.now();
    const out: ProgressMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== "object") continue;
      const entry = v as Partial<SavedProgress>;
      if (
        typeof entry.time === "number" &&
        typeof entry.duration === "number" &&
        typeof entry.at === "number" &&
        entry.time > 0 &&
        entry.duration > 0 &&
        now - entry.at < TTL_MS
      ) {
        out[k] = { time: entry.time, duration: entry.duration, at: entry.at };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProgress(id: string, time: number, duration: number): ProgressMap {
  const current = loadProgress();
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return current;

  // Clear saved progress near the very start (< 8s) or once nearly finished (>= 95%).
  const ratio = time / duration;
  if (time < 8 || ratio >= 0.95) {
    if (id in current) {
      delete current[id];
      persist(current);
    }
    return current;
  }

  current[id] = { time: Math.floor(time), duration: Math.round(duration), at: Date.now() };
  const keys = Object.keys(current);
  if (keys.length > MAX_ENTRIES) {
    keys
      .sort((a, b) => current[a].at - current[b].at)
      .slice(0, keys.length - MAX_ENTRIES)
      .forEach((k) => delete current[k]);
  }
  persist(current);
  return current;
}

export function clearProgress(id: string): ProgressMap {
  const current = loadProgress();
  if (id in current) {
    delete current[id];
    persist(current);
  }
  return current;
}

export function progressFraction(entry?: SavedProgress): number {
  if (!entry || entry.duration <= 0) return 0;
  return Math.min(1, Math.max(0, entry.time / entry.duration));
}

function persist(map: ProgressMap) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {}
}
