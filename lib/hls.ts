import type Hls from "hls.js";

let cached: Promise<typeof Hls | null> | null = null;

/** hls.js is ~500 KB, so it is loaded on demand (and only once) instead of in the first bundle. */
export function loadHls(): Promise<typeof Hls | null> {
  cached ??= import("hls.js").then((m) => m.default).catch(() => null);
  return cached;
}
