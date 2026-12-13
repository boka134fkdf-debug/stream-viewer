"use client";

import { useEffect, useState } from "react";
import { isAppleMobile } from "../lib/device";
import { FRAME_COUNT, getStreamFrames, readCachedFrames, type FrameSet } from "../lib/hlsFrames";

export interface PreviewSource {
  /** Stable per stream (the stream id). */
  key: string;
  /** Absolute or worker-relative playlist url (header auth is added for hls.js). */
  url: string;
}

/**
 * Scene thumbnails for the stream that is playing.
 * Cached frames appear immediately; otherwise generation starts a couple of seconds after playback
 * begins, so it never competes with the video the person actually asked for.
 */
export function useScenePreview(src: PreviewSource | null, enabled: boolean, playing: boolean, token: string): FrameSet | null {
  const [set, setSet] = useState<FrameSet | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const key = src?.key ?? null;
  const url = src?.url ?? null;

  // New stream: reset, then show anything already cached.
  useEffect(() => {
    setSet(null);
    setArmed(null);
    if (!enabled || !key) return;
    let stale = false;
    void readCachedFrames(key).then((r) => !stale && r && setSet(r));
    return () => {
      stale = true;
    };
  }, [key, enabled]);

  // Wait until the video has buffered smoothly before starting background thumbnail extraction.
  // Skip background extraction on iOS/iPadOS: opening a second <video> + hls.js instance
  // competes for WebKit's hardware decoder and ManagedMediaSource memory, stalling playback.
  useEffect(() => {
    if (!enabled || !key || !playing || armed === key || isAppleMobile()) return;
    const t = setTimeout(() => setArmed(key), 6000);
    return () => clearTimeout(t);
  }, [enabled, key, playing, armed]);

  const complete = set?.frames.length === FRAME_COUNT;
  useEffect(() => {
    if (!enabled || !key || !url || armed !== key || complete) return;
    const job = { cancelled: false };
    void getStreamFrames({
      key,
      url,
      token,
      job,
      onProgress: (p) => !job.cancelled && setSet(p),
    }).then((r) => !job.cancelled && r && setSet(r));
    return () => {
      job.cancelled = true;
    };
  }, [enabled, key, url, armed, complete, token]);

  return enabled ? set : null;
}
