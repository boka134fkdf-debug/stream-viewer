"use client";

// Scene thumbnails for an HLS stream, generated on this device (no ffmpeg, no new API field).
// Same idea as the offline app's videoFrames.ts: seek a hidden <video> and copy frames to a canvas.
// Here the hidden video is fed by hls.js through the worker proxy, so every frame costs one segment
// download. Frames are cached in IndexedDB, so each stream is only ever processed once per device.

import { loadHls } from "./hls";

export interface FrameSet {
  duration: number;
  /** Evenly spaced JPEG data urls: frame i is at duration * (i + 1) / (frames.length + 1). */
  frames: string[];
}

export const FRAME_COUNT = 20;
const THUMB_WIDTH = 320;
const JPEG_QUALITY = 0.6;
const SEEK_TIMEOUT_MS = 15_000;

export interface Job {
  cancelled: boolean;
}

// ---------- persistent cache ----------
const DB_NAME = "stream-viewer-frames";
const STORE = "frames";
let dbPromise: Promise<IDBDatabase | null> | null = null;
const memory = new Map<string, FrameSet>();

function openDb(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function readCachedFrames(key: string): Promise<FrameSet | null> {
  const hit = memory.get(key);
  if (hit) return hit;
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => {
        const v = req.result as FrameSet | undefined;
        if (v && Array.isArray(v.frames) && v.frames.length > 0) memory.set(key, v);
        resolve(v && v.frames?.length ? v : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCachedFrames(key: string, value: FrameSet) {
  memory.set(key, value);
  const db = await openDb();
  try {
    db?.transaction(STORE, "readwrite").objectStore(STORE).put(value, key);
  } catch {
    /* storage full / blocked: frames just get rebuilt next time */
  }
}

// ---------- generation ----------
function paintWait(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    const rvfc = (video as unknown as { requestVideoFrameCallback?: (cb: () => void) => void }).requestVideoFrameCallback;
    const fallback = setTimeout(resolve, 250);
    if (rvfc) {
      rvfc.call(video, () => {
        clearTimeout(fallback);
        resolve();
      });
    }
  });
}

/**
 * Returns the cached frames, or builds them (reporting partial sets through onProgress so the
 * scrub bar fills in as frames arrive). Resolves null on any failure or when cancelled.
 * Typical failures: no MSE support, or a codec this device cannot decode (e.g. AV1 on older iPhones).
 */
export async function getStreamFrames(opts: {
  key: string;
  url: string;
  token: string;
  job: Job;
  onProgress?: (partial: FrameSet) => void;
  count?: number;
}): Promise<FrameSet | null> {
  const { key, url, token, job, onProgress, count = FRAME_COUNT } = opts;
  const cached = await readCachedFrames(key);
  if (cached) return cached;
  if (job.cancelled) return null;

  const Hls = await loadHls();
  if (!Hls || !Hls.isSupported() || job.cancelled) return null;

  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  video.setAttribute("playsinline", "true");
  const canvas = document.createElement("canvas");

  const hls = new Hls({
    enableWorker: true,
    maxBufferLength: 6,
    maxMaxBufferLength: 10,
    backBufferLength: 0,
    manifestLoadingMaxRetry: 2,
    levelLoadingMaxRetry: 2,
    fragLoadingMaxRetry: 2,
    xhrSetup: (xhr) => xhr.setRequestHeader("Authorization", `Bearer ${token}`),
  });

  let rejectFatal: (e: Error) => void = () => {};
  const fatal = new Promise<never>((_, reject) => (rejectFatal = reject));
  fatal.catch(() => {});
  hls.on(Hls.Events.ERROR, (_e, data) => {
    if (data.fatal) rejectFatal(new Error(data.details));
  });

  const seek = (t: number) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error("seek timeout")), SEEK_TIMEOUT_MS);
      const poll = setInterval(() => job.cancelled && finish(new Error("cancelled")), 250);
      const onSeeked = () => finish();
      function finish(err?: Error) {
        clearTimeout(timer);
        clearInterval(poll);
        video.removeEventListener("seeked", onSeeked);
        err ? reject(err) : resolve();
      }
      video.addEventListener("seeked", onSeeked);
      video.currentTime = t;
    });

  try {
    const duration = await Promise.race([
      new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("playlist timeout")), 20_000);
        hls.on(Hls.Events.LEVEL_LOADED, (_e, data) => {
          clearTimeout(timer);
          if (data.details.live) reject(new Error("live stream"));
          else resolve(data.details.totalduration);
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      }),
      fatal,
    ]);
    if (!Number.isFinite(duration) || duration <= 0) return null;

    const frames: string[] = [];
    for (let i = 1; i <= count; i++) {
      if (job.cancelled) return null;
      await Promise.race([seek((duration * i) / (count + 1)), fatal]);
      await paintWait(video);
      if (!video.videoWidth) throw new Error("no video size");
      const scale = Math.min(1, THUMB_WIDTH / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL("image/jpeg", JPEG_QUALITY));
      onProgress?.({ duration, frames: frames.slice() });
    }
    const done = { duration, frames };
    void writeCachedFrames(key, done);
    return done;
  } catch {
    return null;
  } finally {
    hls.destroy();
    video.removeAttribute("src");
    video.load();
  }
}
