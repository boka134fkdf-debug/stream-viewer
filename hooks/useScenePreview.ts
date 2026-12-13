"use client";

import { useEffect, useState } from "react";
import { isAppleMobile } from "../lib/device";
import { FRAME_COUNT, getStreamFrames, readCachedFrames, type FrameSet } from "../lib/hlsFrames";

export interface PreviewSource {
  /** Stable per stream (the stream id). */
  key: string;
  /** Absolute or worker-relative playlist url (header auth is added for hls.js). */
  url: string;
  /** Optional lightweight 3-segment preview playlist URL (used on iOS for low memory/bandwidth). */
  previewUrl?: string;
}

/**
 * Scene thumbnails for the stream that is playing.
 * Cached frames appear immediately; otherwise generation starts once playback is steady,
 * so it never competes with initial startup buffering.
 */
export function useScenePreview(src: PreviewSource | null, enabled: boolean, playing: boolean, token: string): FrameSet | null {
  const [set, setSet] = useState<FrameSet | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const key = src?.key ?? null;
  const url = src?.url ?? null;
  const previewUrl = src?.previewUrl;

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

  // Wait until playback is steady before extracting scrub-bar frames.
  // Desktop/Android starts at 3s (12 frames via hls.js); iOS starts at 5s (6 frames via lightweight preview.m3u8).
  useEffect(() => {
    if (!enabled || !key || !playing || armed === key) return;
    const delay = isAppleMobile() ? 5000 : 3000;
    const t = setTimeout(() => setArmed(key), delay);
    return () => clearTimeout(t);
  }, [enabled, key, playing, armed]);

  const complete = Boolean(set && set.frames.length >= (isAppleMobile() ? 6 : FRAME_COUNT));
  useEffect(() => {
    if (!enabled || !key || !url || armed !== key || complete) return;
    const job = { cancelled: false };
    void getStreamFrames({
      key,
      url,
      previewUrl,
      token,
      job,
      onProgress: (p) => !job.cancelled && setSet(p),
    }).then((r) => !job.cancelled && r && setSet(r));
    return () => {
      job.cancelled = true;
    };
  }, [enabled, key, url, previewUrl, armed, complete, token]);

  return enabled ? set : null;
}
