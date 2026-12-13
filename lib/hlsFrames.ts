"use client";

// Scene thumbnails for an HLS stream, generated on this device (no ffmpeg, no new API field).
// Desktop/Android: seeks a hidden <video> via hls.js after loadedmetadata (12 evenly spaced frames).
// iOS/iPadOS: uses the lightweight 3-segment preview.m3u8 over native HLS to avoid competing with
// the main player's decoder/memory. Frames are cached in IndexedDB per stream.

import { isAppleMobile } from "./device";
import { loadHls } from "./hls";

export interface FrameSet {
  duration: number;
  /** Evenly spaced JPEG data urls: frame i is at duration * (i + 1) / (frames.length + 1). */
  frames: string[];
}

export const FRAME_COUNT = 12;
const IOS_FRAME_COUNT = 6;
const THUMB_WIDTH = 320;
const JPEG_QUALITY = 0.62;
const SEEK_TIMEOUT_MS = 12_000;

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

// ---------- helpers ----------
function waitReady(video: HTMLVideoElement, minState: number, job: Job, timeoutMs = 15_000): Promise<void> {
  if (video.readyState >= minState) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("video ready timeout")), timeoutMs);
    const poll = setInterval(() => {
      if (job.cancelled) finish(new Error("cancelled"));
      else if (video.readyState >= minState) finish();
    }, 150);
    const onReady = () => {
      if (video.readyState >= minState) finish();
    };
    const onErr = () => finish(new Error("video error"));
    function finish(err?: Error) {
      clearTimeout(timer);
      clearInterval(poll);
      video.removeEventListener("loadedmetadata", onReady);
      video.removeEventListener("loadeddata", onReady);
      video.removeEventListener("canplay", onReady);
      video.removeEventListener("error", onErr);
      err ? reject(err) : resolve();
    }
    video.addEventListener("loadedmetadata", onReady);
    video.addEventListener("loadeddata", onReady);
    video.addEventListener("canplay", onReady);
    video.addEventListener("error", onErr);
  });
}

function paintWait(video: HTMLVideoElement, job: Job): Promise<void> {
  return waitReady(video, 2, job, 5000).then(
    () =>
      new Promise((resolve) => {
        const rvfc = (video as unknown as { requestVideoFrameCallback?: (cb: () => void) => void }).requestVideoFrameCallback;
        const fallback = setTimeout(resolve, 180);
        if (rvfc) {
          rvfc.call(video, () => {
            clearTimeout(fallback);
            resolve();
          });
        }
      })
  );
}

function captureFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, THUMB_WIDTH / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  try {
    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  } catch {
    return null;
  }
}

/**
 * Returns the cached frames, or builds them (reporting partial sets through onProgress so the
 * scrub bar fills in as frames arrive). Resolves null on any failure or when cancelled.
 */
export async function getStreamFrames(opts: {
  key: string;
  url: string;
  previewUrl?: string;
  token: string;
  job: Job;
  onProgress?: (partial: FrameSet) => void;
  count?: number;
}): Promise<FrameSet | null> {
  const { key, url, previewUrl, token, job, onProgress } = opts;
  const cached = await readCachedFrames(key);
  if (cached) return cached;
  if (job.cancelled) return null;

  const video = document.createElement("video");
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.crossOrigin = "anonymous";
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  const canvas = document.createElement("canvas");

  const seek = (t: number) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error("seek timeout")), SEEK_TIMEOUT_MS);
      const poll = setInterval(() => job.cancelled && finish(new Error("cancelled")), 200);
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

  // iOS/iPadOS path: extract 6 frames from the lightweight 3-segment preview.m3u8 using native HLS.
  if (isAppleMobile()) {
    const src = previewUrl ? `${previewUrl}?t=${encodeURIComponent(token)}` : `${url}&t=${encodeURIComponent(token)}`;
    const targetCount = opts.count ?? IOS_FRAME_COUNT;
    try {
      video.src = src;
      video.load();
      await waitReady(video, 1, job, 15_000);
      const dur = video.duration;
      if (!Number.isFinite(dur) || dur <= 0) return null;

      const frames: string[] = [];
      for (let i = 1; i <= targetCount; i++) {
        if (job.cancelled) return null;
        await seek((dur * i) / (targetCount + 1));
        await paintWait(video, job);
        const dataUrl = captureFrame(video, canvas);
        if (dataUrl) {
          frames.push(dataUrl);
          onProgress?.({ duration: dur, frames: frames.slice() });
        }
      }
      if (!frames.length) return null;
      const done = { duration: dur, frames };
      void writeCachedFrames(key, done);
      return done;
    } catch {
      return null;
    } finally {
      video.removeAttribute("src");
      video.load();
    }
  }

  // Desktop / Android path: use hls.js and wait for loadedmetadata BEFORE seeking.
  const Hls = await loadHls();
  if (!Hls || !Hls.isSupported() || job.cancelled) return null;

  const targetCount = opts.count ?? FRAME_COUNT;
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

  try {
    const manifestDuration = await Promise.race([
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

    // Wait for MediaSource + <video> metadata before seeking (fixes silent seek timeouts).
    await Promise.race([waitReady(video, 1, job, 15_000), fatal]);
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : manifestDuration;
    if (!Number.isFinite(duration) || duration <= 0) return null;

    const frames: string[] = [];
    for (let i = 1; i <= targetCount; i++) {
      if (job.cancelled) return null;
      await Promise.race([seek((duration * i) / (targetCount + 1)), fatal]);
      await Promise.race([paintWait(video, job), fatal]);
      const dataUrl = captureFrame(video, canvas);
      if (dataUrl) {
        frames.push(dataUrl);
        onProgress?.({ duration, frames: frames.slice() });
      }
    }
    if (!frames.length) return null;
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
