"use client";

import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { API_BASE, type StreamItem } from "../lib/api";
import { isAppleMobile } from "../lib/device";
import { loadHls } from "../lib/hls";
import { readCachedFrames, type FrameSet } from "../lib/hlsFrames";
import { useI18n } from "../lib/i18n";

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

const PREVIEW_TIMEOUT_MS = 9000;

interface Props {
  item: StreamItem;
  token: string;
  durationHint?: number;
  onUnavailable?: (reason: string) => void;
}

/**
 * Plays a lightweight 3-scene looping highlight reel served by GET /api/streams/:id/preview.m3u8
 * (28% -> 54% -> 76% of the video). Zero /resolve waterfall and zero currentTime seeking,
 * so it starts fast on Windows/Android and works natively on iOS Safari for H.264/HEVC streams.
 */
export default function CardLivePreview({ item, token, onUnavailable }: Props) {
  const { t } = useI18n();
  const id = String(item.id);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<"loading" | "playing" | "fallback">("loading");
  const [sceneIdx, setSceneIdx] = useState(0);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [fallbackFrames, setFallbackFrames] = useState<FrameSet | null>(null);
  const fallbackFramesRef = useRef<FrameSet | null>(null);
  fallbackFramesRef.current = fallbackFrames;
  const [frameIdx, setFrameIdx] = useState(0);

  // Read any cached scene frames immediately (used if live video falls back on AV1-only iOS streams).
  useEffect(() => {
    let alive = true;
    void readCachedFrames(id).then((cached) => {
      if (alive && cached?.frames.length) {
        setFallbackFrames(cached);
        setFrameIdx(Math.floor(cached.frames.length * 0.28));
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
    let ready = false;
    const video = videoRef.current;
    if (!video) return;

    const previewBase = `${API_BASE}/api/streams/${encodeURIComponent(id)}/preview.m3u8`;

    const triggerFallback = (reason: string) => {
      if (cancelled || ready) return;
      clearTimeout(watchdog);
      hls?.destroy();
      hls = null;
      setStatus("fallback");
      // When cached scene frames exist, transition quietly to the slideshow instead of showing an error toast.
      if (!fallbackFramesRef.current?.frames.length) {
        onUnavailable?.(reason);
      }
    };

    const watchdog = setTimeout(() => {
      if (!ready) {
        triggerFallback(
          isAppleMobile()
            ? "Preview unavailable on iOS (stream may be AV1)."
            : "Preview timed out."
        );
      }
    }, PREVIEW_TIMEOUT_MS);

    const markReady = () => {
      if (cancelled || ready) return;
      ready = true;
      clearTimeout(watchdog);
      setStatus("playing");
    };

    const onTimeUpdate = () => {
      if (cancelled) return;
      if (video.currentTime > 0.05) markReady();
      const dur = video.duration;
      if (Number.isFinite(dur) && dur > 0) {
        const frac = Math.min(0.999, Math.max(0, video.currentTime / dur));
        const idx = Math.min(2, Math.floor(frac * 3));
        setSceneIdx(idx);
        setSceneProgress((frac * 3) - idx);
      }
    };

    // Ensure strict iOS Safari muted inline autoplay attributes are present in DOM before setting src.
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.loop = true;
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");

    video.addEventListener("playing", markReady);
    video.addEventListener("timeupdate", onTimeUpdate);

    void (async () => {
      let retried = false;
      try {
        const nativeOk = Boolean(video.canPlayType("application/vnd.apple.mpegurl"));

        const loadNative = (forceRefresh: boolean) => {
          const qs = `t=${encodeURIComponent(token)}${forceRefresh ? "&refresh=1" : ""}`;
          video.src = `${previewBase}?${qs}`;
          video.load();
          void video.play().catch(() => {
            if (!cancelled && !ready) triggerFallback("Tap card to open full video.");
          });
        };

        // iOS / iPadOS: feed the 3-scene highlight reel directly to Apple's native HLS player.
        if (isAppleMobile() && nativeOk) {
          video.disableRemotePlayback = false;
          video.onerror = () => {
            if (!retried && !ready && !cancelled) {
              retried = true;
              loadNative(true);
              return;
            }
            triggerFallback("Preview unsupported on this iPhone (AV1).");
          };
          loadNative(false);
          return;
        }

        const HlsCtor = await loadHls();
        if (cancelled) return;

        const mountHls = (HlsCtor: typeof Hls, src: string, isRetry: boolean) => {
          hls?.destroy();
          const instance = new HlsCtor({
            enableWorker: true,
            lowLatencyMode: false,
            startFragPrefetch: true,
            maxBufferLength: 16,
            maxMaxBufferLength: 24,
            backBufferLength: 0,
            manifestLoadingMaxRetry: isRetry ? 1 : 0,
            levelLoadingMaxRetry: isRetry ? 1 : 0,
            fragLoadingMaxRetry: isRetry ? 2 : 1,
            fragLoadingRetryDelay: isRetry ? 500 : 300,
            xhrSetup: (xhr) => xhr.setRequestHeader("Authorization", `Bearer ${token}`),
          });
          hls = instance;
          instance.on(HlsCtor.Events.MANIFEST_PARSED, () => {
            if (cancelled || hls !== instance) return;
            video.muted = true;
            void video.play().catch(() => {});
          });
          instance.on(HlsCtor.Events.ERROR, (_evt, data) => {
            if (cancelled || hls !== instance || !data.fatal) return;
            if (!retried && !ready) {
              retried = true;
              mountHls(HlsCtor, `${previewBase}?refresh=1`, true);
              return;
            }
            triggerFallback("Preview unavailable.");
          });
          instance.loadSource(src);
          instance.attachMedia(video);
        };

        if (HlsCtor && HlsCtor.isSupported()) {
          mountHls(HlsCtor, previewBase, false);
        } else if (nativeOk) {
          video.onerror = () => {
            if (!retried && !ready && !cancelled) {
              retried = true;
              loadNative(true);
              return;
            }
            triggerFallback("Preview unavailable.");
          };
          loadNative(false);
        } else {
          triggerFallback("Live preview unsupported.");
        }
      } catch {
        triggerFallback("Could not load preview.");
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(watchdog);
      video.removeEventListener("playing", markReady);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.onerror = null;
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [id, token, onUnavailable]);

  const showFallbackSlideshow = status === "fallback" && Boolean(fallbackFrames?.frames.length);

  return (
    <span className="live-preview" aria-hidden="true">
      {showFallbackSlideshow && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="live-preview__frame" src={fallbackFrames!.frames[frameIdx]} alt="" />
      )}

      <video
        ref={videoRef}
        className={"live-preview__video" + (status === "playing" ? " live-preview__video--ready" : "")}
        muted
        playsInline
        autoPlay
        loop
        preload="auto"
      />

      {(status === "loading" || status === "playing" || showFallbackSlideshow) && (
        <span className="live-preview__hud">
          <span className="live-preview__pill">
            <span className={"live-preview__dot" + (status === "loading" ? " live-preview__dot--loading" : "")} />
            <span>
              {status === "loading"
                ? t.loadingPreview
                : status === "playing"
                ? `${t.scene} ${sceneIdx + 1}/3`
                : t.preview}
            </span>
          </span>
        </span>
      )}

      {status === "playing" && (
        <span className="live-preview__scenes">
          {[0, 1, 2].map((i) => {
            const fill = i < sceneIdx ? 100 : i === sceneIdx ? Math.round(sceneProgress * 100) : 0;
            return (
              <span key={i} className="live-preview__seg">
                <span className="live-preview__seg-fill" style={{ width: `${fill}%` }} />
              </span>
            );
          })}
        </span>
      )}
    </span>
  );
}
