"use client";

import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { API_BASE, apiFetch, proxyPath, withToken, type StreamItem } from "../lib/api";
import { isAppleMobile } from "../lib/device";
import { loadHls } from "../lib/hls";
import { readCachedFrames, type FrameSet } from "../lib/hlsFrames";

type ResolvedPreview = {
  child_url: string;
  page_url: string;
  at: number;
};

const RESOLVE_TTL_MS = 5 * 60_000;
const resolvedCache = new Map<string, ResolvedPreview>();

// Global coordinator: ensures only one card streams a live preview at a time.
let activePreviewId: string | null = null;
const previewListeners = new Set<(id: string | null) => void>();

export function claimCardPreview(id: string) {
  if (activePreviewId === id) return;
  activePreviewId = id;
  previewListeners.forEach((fn) => fn(id));
}

export function releaseCardPreview(id: string) {
  if (activePreviewId !== id) return;
  activePreviewId = null;
  previewListeners.forEach((fn) => fn(null));
}

export function subscribeCardPreview(listener: (activeId: string | null) => void): () => void {
  previewListeners.add(listener);
  return () => previewListeners.delete(listener);
}

async function resolvePreviewUrl(id: string, token: string): Promise<ResolvedPreview | null> {
  const hit = resolvedCache.get(id);
  if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return hit;

  const res = await apiFetch(token, `/api/streams/${encodeURIComponent(id)}/resolve`, { method: "POST" });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data?.child_url) return null;
  const entry: ResolvedPreview = {
    child_url: String(data.child_url),
    page_url: String(data.page_url ?? ""),
    at: Date.now(),
  };
  resolvedCache.set(id, entry);
  return entry;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
}

// Highlight scene checkpoints through the video (avoids slow intros & end credits).
const SCENE_STOPS = [0.28, 0.54, 0.76];
const SCENE_DWELL_MS = 4200;

interface Props {
  item: StreamItem;
  token: string;
  durationHint?: number;
  onUnavailable?: (reason: string) => void;
}

/**
 * Plays a muted, inline live video preview jumping straight to the best highlight scenes
 * (28% -> 54% -> 76% of the video). Falls back cleanly to cached scene frames if the device
 * cannot decode the live stream (e.g. AV1 on older iPhones).
 */
export default function CardLivePreview({ item, token, durationHint, onUnavailable }: Props) {
  const id = String(item.id);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<"loading" | "playing" | "fallback">("loading");
  const [sceneTime, setSceneTime] = useState<string>("");
  const [sceneIdx, setSceneIdx] = useState(0);
  const [fallbackFrames, setFallbackFrames] = useState<FrameSet | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);

  // Cycle cached frames immediately if available (acts as instant visual while live video buffers, or fallback).
  useEffect(() => {
    let alive = true;
    void readCachedFrames(id).then((cached) => {
      if (alive && cached?.frames.length) {
        setFallbackFrames(cached);
        setFrameIdx(Math.floor(cached.frames.length * 0.3));
      }
    });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (status !== "fallback" || !fallbackFrames || fallbackFrames.frames.length < 2) return;
    const timer = setInterval(() => {
      setFrameIdx((i) => (i + 1) % fallbackFrames.frames.length);
    }, 850);
    return () => clearInterval(timer);
  }, [status, fallbackFrames]);

  useEffect(() => {
    let cancelled = false;
    let hls: Hls | null = null;
    let hopTimer: ReturnType<typeof setInterval> | null = null;
    const video = videoRef.current;
    if (!video) return;

    const triggerFallback = (reason: string) => {
      if (cancelled) return;
      if (hopTimer) clearInterval(hopTimer);
      hls?.destroy();
      hls = null;
      setStatus("fallback");
      onUnavailable?.(reason);
    };

    const startSceneHopper = (v: HTMLVideoElement) => {
      const dur = Number.isFinite(v.duration) && v.duration > 15 ? v.duration : durationHint || 0;
      if (dur <= 15) return;

      let stopIndex = 0;
      const jumpTo = (idx: number) => {
        const target = Math.max(2, Math.min(dur - 4, Math.floor(dur * SCENE_STOPS[idx])));
        setSceneIdx(idx);
        setSceneTime(formatClock(target));
        try {
          if (Math.abs((v.currentTime || 0) - target) > 3) {
            v.currentTime = target;
          }
        } catch {}
      };

      jumpTo(0);
      hopTimer = setInterval(() => {
        if (cancelled || !v || v.paused) return;
        stopIndex = (stopIndex + 1) % SCENE_STOPS.length;
        jumpTo(stopIndex);
      }, SCENE_DWELL_MS);
    };

    const onPlaying = () => {
      if (cancelled) return;
      setStatus("playing");
      if (!hopTimer) startSceneHopper(video);
    };

    const onTimeUpdate = () => {
      if (cancelled) return;
      if (video.currentTime > 0) setSceneTime(formatClock(video.currentTime));
    };

    video.addEventListener("playing", onPlaying);
    video.addEventListener("timeupdate", onTimeUpdate);

    void (async () => {
      try {
        const resolved = await resolvePreviewUrl(id, token);
        if (cancelled) return;
        if (!resolved) {
          triggerFallback("Preview unavailable.");
          return;
        }

        const proxied = API_BASE + proxyPath(resolved.child_url, resolved.page_url);
        const startSec = durationHint && durationHint > 20 ? Math.floor(durationHint * SCENE_STOPS[0]) : -1;
        const nativeOk = Boolean(video.canPlayType("application/vnd.apple.mpegurl"));

        if (isAppleMobile() && nativeOk) {
          video.muted = true;
          video.defaultMuted = true;
          video.disableRemotePlayback = false;
          const onMeta = () => {
            if (cancelled) return;
            const dur = Number.isFinite(video.duration) ? video.duration : durationHint || 0;
            if (dur > 15) {
              const target = Math.floor(dur * SCENE_STOPS[0]);
              setSceneTime(formatClock(target));
              try {
                video.currentTime = target;
              } catch {}
            }
          };
          video.addEventListener("loadedmetadata", onMeta, { once: true });
          video.onerror = () => triggerFallback("Live preview unsupported on this device.");
          video.src = `${proxied}&t=${encodeURIComponent(token)}`;
          video.load();
          void video.play().catch(() => triggerFallback("Tap to watch full video."));
          return;
        }

        const HlsCtor = await loadHls();
        if (cancelled) return;

        if (HlsCtor && HlsCtor.isSupported()) {
          hls = new HlsCtor({
            enableWorker: true,
            lowLatencyMode: false,
            startPosition: startSec,
            startFragPrefetch: true,
            capLevelToPlayerSize: true,
            maxBufferLength: 6,
            maxMaxBufferLength: 10,
            backBufferLength: 0,
            manifestLoadingMaxRetry: 1,
            levelLoadingMaxRetry: 1,
            fragLoadingMaxRetry: 2,
            xhrSetup: (xhr) => xhr.setRequestHeader("Authorization", `Bearer ${token}`),
          });
          hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
            if (cancelled) return;
            video.muted = true;
            void video.play().catch(() => {});
          });
          hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
            if (data.fatal) triggerFallback("Live preview unavailable.");
          });
          hls.loadSource(proxied);
          hls.attachMedia(video);
        } else if (nativeOk) {
          video.muted = true;
          video.onerror = () => triggerFallback("Live preview unavailable.");
          video.src = `${proxied}&t=${encodeURIComponent(token)}`;
          video.load();
          void video.play().catch(() => triggerFallback("Live preview unavailable."));
        } else {
          triggerFallback("Live preview unsupported.");
        }
      } catch {
        triggerFallback("Could not load preview.");
      }
    })();

    return () => {
      cancelled = true;
      if (hopTimer) clearInterval(hopTimer);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.onerror = null;
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [id, token, durationHint, onUnavailable]);

  return (
    <span className="live-preview" aria-hidden="true">
      {fallbackFrames?.frames.length && status !== "playing" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="live-preview__frame" src={fallbackFrames.frames[frameIdx]} alt="" />
      ) : null}

      <video
        ref={videoRef}
        className={"live-preview__video" + (status === "playing" ? " live-preview__video--ready" : "")}
        muted
        playsInline
        autoPlay
        preload="auto"
      />

      <span className="live-preview__hud">
        <span className="live-preview__pill">
          <span className={"live-preview__dot" + (status === "loading" ? " live-preview__dot--loading" : "")} />
          <span>
            {status === "loading"
              ? "Loading scene…"
              : status === "playing"
              ? `Scene ${sceneIdx + 1}/3${sceneTime ? ` · ${sceneTime}` : ""}`
              : "Preview"}
          </span>
        </span>
      </span>

      {status === "playing" && (
        <span className="live-preview__scenes">
          {SCENE_STOPS.map((_, i) => (
            <span
              key={i}
              className={
                "live-preview__seg" +
                (i < sceneIdx ? " live-preview__seg--done" : i === sceneIdx ? " live-preview__seg--active" : "")
              }
            />
          ))}
        </span>
      )}
    </span>
  );
}
