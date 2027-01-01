"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type Hls from "hls.js";
import { API_BASE, proxyPath, withToken } from "../lib/api";
import { isApple, isAppleMobile } from "../lib/device";
import { loadHls } from "../lib/hls";

export type Phase = "idle" | "loading" | "buffering" | "playing" | "paused" | "error";
export type Engine = "native" | "hls.js";

export interface PlayerState {
  phase: Phase;
  message: string;
  engine: Engine | null;
  needsTap: boolean;
  /** True after the current stream reaches the end of playback. */
  ended?: boolean;
  /** Set when retrying cannot help because this device lacks a decoder for the stream. */
  unsupported?: "av1";
  /** The stream was handed to an external player (VLC). */
  external?: boolean;
}

type Fail = (reason: string, final?: boolean, unsupported?: "av1") => void;

export interface PlayRequest {
  childUrl: string;
  referer: string;
  /** 4K / HEVC: Apple devices should try their native player first. */
  preferNative: boolean;
  /** Optional resume timestamp in seconds. */
  startPosition?: number;
  /** Called once when an upstream 401/403/410 expired-link error stops playback mid-stream. */
  onExpired?: (resumeAt: number) => void;
}

function av1Mse(): string {
  try {
    const w = window as unknown as {
      ManagedMediaSource?: typeof MediaSource;
      MediaSource?: typeof MediaSource;
    };
    const M = w.ManagedMediaSource || w.MediaSource;
    return M?.isTypeSupported('video/mp4; codecs="av01.0.05M.08"') ? "yes" : "no";
  } catch {
    return "?";
  }
}

/** If nothing is playing after this long, the current engine is considered stuck. */
const START_TIMEOUT_MS = 15_000;

const MEDIA_ERRORS: Record<number, string> = {
  1: "Playback was aborted",
  2: "Network error while loading the video",
  3: "The video could not be decoded",
  4: "This video format is not supported",
};

const INITIAL: PlayerState = {
  phase: "idle",
  message: "Select a stream to start watching",
  engine: null,
  needsTap: false,
};

/**
 * Engine selection + fallback for HLS:
 *  - Apple + 4K  -> native first, hls.js second
 *  - everything else -> hls.js first (header auth, best control), native second
 * Each engine has a start watchdog, so a stalled stream falls through to the other engine
 * instead of hanging forever.
 */
export function usePlayer(videoRef: RefObject<HTMLVideoElement | null>, token: string) {
  const [state, setState] = useState<PlayerState>(INITIAL);

  const stateRef = useRef(state);
  const tokenRef = useRef(token);
  const hlsRef = useRef<Hls | null>(null);
  const attemptRef = useRef(0);
  const activeRef = useRef(false);
  const hasPlayedRef = useRef(false);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detachListenersRef = useRef<(() => void) | null>(null);
  const lastHlsErrorRef = useRef("");
  const bufferCodecsRef = useRef("");
  const externalUrlRef = useRef("");

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = null;
  }, []);

  const teardown = useCallback(() => {
    clearWatchdog();
    detachListenersRef.current?.();
    detachListenersRef.current = null;
    hlsRef.current?.destroy();
    hlsRef.current = null;
    const v = videoRef.current;
    if (v) {
      v.onerror = null;
      v.removeAttribute("src");
      v.load();
    }
  }, [clearWatchdog, videoRef]);

  // Attach listeners directly to the active <video> element inside play() so SPA navigation
  // from Home -> Watch (where <video> mounts later) never misses playing/waiting/timeupdate events.
  const attachVideoListeners = useCallback(
    (v: HTMLVideoElement) => {
      detachListenersRef.current?.();
      const onPlaying = () => {
        if (!activeRef.current) return;
        hasPlayedRef.current = true;
        clearWatchdog();
        setState((s) => ({ ...s, phase: "playing", message: "", needsTap: false, ended: false }));
      };
      const onWaiting = () => {
        if (!activeRef.current) return;
        setState((s) => (s.phase === "playing" ? { ...s, phase: "buffering", message: "Buffering…" } : s));
      };
      const onEnded = () => {
        if (!activeRef.current) return;
        setState((s) => ({ ...s, phase: "paused", message: "Finished", ended: true }));
      };
      // Also clear the loading spinner when playback visibly advances (covers iOS & Safari resume quirks).
      const onTimeUpdate = () => {
        if (!activeRef.current || v.paused) return;
        if (v.readyState >= 3 || v.currentTime > 0) {
          if (stateRef.current.phase === "buffering" || stateRef.current.phase === "loading") {
            hasPlayedRef.current = true;
            clearWatchdog();
            setState((s) => ({ ...s, phase: "playing", message: "", needsTap: false, ended: false }));
          }
        }
      };
      v.addEventListener("playing", onPlaying);
      v.addEventListener("waiting", onWaiting);
      v.addEventListener("ended", onEnded);
      v.addEventListener("timeupdate", onTimeUpdate);
      detachListenersRef.current = () => {
        v.removeEventListener("playing", onPlaying);
        v.removeEventListener("waiting", onWaiting);
        v.removeEventListener("ended", onEnded);
        v.removeEventListener("timeupdate", onTimeUpdate);
      };
    },
    [clearWatchdog]
  );

  useEffect(
    () => () => {
      attemptRef.current++;
      activeRef.current = false;
      clearWatchdog();
      detachListenersRef.current?.();
      detachListenersRef.current = null;
      hlsRef.current?.destroy();
    },
    [clearWatchdog]
  );

  const tryPlay = useCallback(
    (video: HTMLVideoElement) => {
      video.play().catch((err: unknown) => {
        // Autoplay with sound is blocked (common on iOS after an async fetch): ask for a tap.
        if ((err as DOMException)?.name === "NotAllowedError") {
          clearWatchdog();
          setState((s) => ({ ...s, phase: "paused", message: "Tap to play", needsTap: true }));
        }
      });
    },
    [clearWatchdog]
  );

  const startNative = useCallback(
    (
      video: HTMLVideoElement,
      proxied: string,
      fail: Fail,
      startPosition?: number,
      onExpiredHit?: (resumeAt: number) => void
    ) => {
      video.disableRemotePlayback = false;
      video.onerror = () => {
        const code = video.error?.code ?? 0;
        if (onExpiredHit && (hasPlayedRef.current || code === 2)) {
          onExpiredHit(Math.max(0, video.currentTime || 0));
          return;
        }
        fail(MEDIA_ERRORS[code] ?? "Native player error");
      };
      if (startPosition && startPosition > 5) {
        const applyResume = () => {
          if (Number.isFinite(video.duration) && startPosition < video.duration - 5) {
            try {
              video.currentTime = startPosition;
            } catch {}
          }
        };
        video.addEventListener("loadedmetadata", applyResume, { once: true });
      }
      // Native HLS cannot set headers, so the token goes in the query string.
      video.src = `${proxied}&t=${encodeURIComponent(tokenRef.current)}`;
      video.load();
      tryPlay(video);
    },
    [tryPlay]
  );

  const startHlsJs = useCallback(
    (
      HlsCtor: typeof Hls,
      video: HTMLVideoElement,
      proxied: string,
      fail: Fail,
      arm: () => void,
      startPosition?: number,
      onExpiredHit?: (resumeAt: number) => void
    ) => {
      // Required by Apple's ManagedMediaSource spec on iOS Safari so playback does not stall.
      if (isApple()) video.disableRemotePlayback = true;
      const hls = new HlsCtor({
        enableWorker: true,
        lowLatencyMode: false,
        startPosition: startPosition && startPosition > 5 ? startPosition : -1,
        startFragPrefetch: true,
        maxBufferLength: isAppleMobile() ? 24 : 36,
        maxMaxBufferLength: isAppleMobile() ? 48 : 72,
        backBufferLength: isAppleMobile() ? 15 : 30,
        maxBufferHole: 0.5,
        highBufferWatchdogPeriod: 2,
        maxStarvationDelay: 4,
        nudgeMaxRetry: 8,
        manifestLoadingMaxRetry: 3,
        manifestLoadingRetryDelay: 800,
        levelLoadingMaxRetry: 3,
        levelLoadingRetryDelay: 800,
        fragLoadingMaxRetry: 4,
        fragLoadingRetryDelay: 800,
        fragLoadingMaxRetryTimeout: 12000,
        // Every playlist / segment request carries the token as a header.
        xhrSetup: (xhr) => xhr.setRequestHeader("Authorization", `Bearer ${tokenRef.current}`),
      });
      hlsRef.current = hls;
      let netRetries = 0;
      let mediaRecoveries = 0;
      let expiredRetryTimer: ReturnType<typeof setTimeout> | null = null;

      const isExpiredHlsError = (data: {
        type: string;
        response?: { code?: number; text?: string };
        networkDetails?: unknown;
      }): boolean => {
        if (data.type !== HlsCtor.ErrorTypes.NETWORK_ERROR) return false;
        const code = data.response?.code;
        if (code === 403 || code === 410) return true;
        if (code === 502) {
          const text =
            data.response?.text ||
            ((data.networkDetails as XMLHttpRequest | undefined)?.responseText ?? "");
          return /Upstream\s+(401|403|410)|"expired"\s*:\s*true/i.test(text);
        }
        return false;
      };

      hls.on(HlsCtor.Events.DESTROYING, () => {
        if (expiredRetryTimer) {
          clearTimeout(expiredRetryTimer);
          expiredRetryTimer = null;
        }
      });

      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        arm(); // playlist loaded: give segments a fresh window to arrive
        tryPlay(video);
      });
      hls.on(HlsCtor.Events.BUFFER_CODECS, (_evt, data) => {
        // Keep only container + codec (the raw payload includes the whole init segment).
        try {
          const compact: Record<string, string> = {};
          for (const [k, v] of Object.entries(data as unknown as Record<string, { container?: string; codec?: string }>)) {
            if (v && typeof v === "object" && v.codec) compact[k] = `${v.container ?? ""}; codecs=${v.codec}`;
          }
          bufferCodecsRef.current = JSON.stringify(compact);
        } catch {}
      });
      hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
        const d = data as unknown as { mimeType?: string; error?: { message?: string } };
        lastHlsErrorRef.current = `${data.type}/${data.details}${
          data.response ? ` http ${data.response.code}` : ""
        }${data.fatal ? " (fatal)" : ""}${d.mimeType ? ` mime=${d.mimeType}` : ""}${
          d.error?.message ? ` msg=${d.error.message}` : ""
        }`;

        // Only treat expired-link errors after hls.js has exhausted its own retries (fatal === true).
        if (!data.fatal) return;

        if (isExpiredHlsError(data)) {
          if (netRetries < 1) {
            netRetries++;
            setState((s) => ({ ...s, message: "Temporary CDN error, retrying…" }));
            if (expiredRetryTimer) clearTimeout(expiredRetryTimer);
            expiredRetryTimer = setTimeout(() => {
              expiredRetryTimer = null;
              if (hlsRef.current === hls) hls.startLoad();
            }, 600);
            return;
          }
          if (onExpiredHit) {
            onExpiredHit(Math.max(0, video.currentTime || 0));
            return;
          }
        }

        if (
          data.details === HlsCtor.ErrorDetails.BUFFER_ADD_CODEC_ERROR ||
          data.details === HlsCtor.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR
        ) {
          if (/av01|av1/i.test(`${d.mimeType ?? ""} ${bufferCodecsRef.current}`)) {
            // No other engine can decode AV1 on a device without an AV1 decoder, so stop here.
            fail("This video uses AV1, which this device cannot decode. Pick another stream, or try a desktop browser, an iPhone 15 Pro or newer, or a recent Android phone", true, "av1");
          } else {
            fail("This device cannot decode the video codec through hls.js");
          }
          return;
        }
        if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR && netRetries < 3) {
          netRetries++;
          setState((s) => ({ ...s, message: `Network error, retrying (${netRetries}/3)…` }));
          hls.startLoad();
          return;
        }
        if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
          mediaRecoveries++;
          if (mediaRecoveries === 2) hls.swapAudioCodec();
          hls.recoverMediaError();
          return;
        }
        fail(`Playback error (${data.details})`);
      });

      hls.loadSource(proxied);
      hls.attachMedia(video);
    },
    [tryPlay]
  );

  const play = useCallback(
    async (req: PlayRequest) => {
      let video = videoRef.current;
      // After instant Home -> Watch SPA switch, allow up to 2 frames for <video> to mount.
      for (let i = 0; !video && i < 2; i++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        video = videoRef.current;
      }
      if (!video) return;
      const attempt = ++attemptRef.current;
      teardown();
      activeRef.current = true;
      hasPlayedRef.current = false;
      lastHlsErrorRef.current = "";
      bufferCodecsRef.current = "";
      attachVideoListeners(video);
      setState({ phase: "loading", message: "Preparing player…", engine: null, needsTap: false });

      const HlsCtor = await loadHls();
      if (attempt !== attemptRef.current) return;

      const nativeOk = !!video.canPlayType("application/vnd.apple.mpegurl");
      const hlsOk = !!HlsCtor && HlsCtor.isSupported();
      // iPhone/iPad: prefer Apple's native HLS player first to avoid ManagedMediaSource
      // buffer stalls after the first segment; fall back to hls.js if native fails.
      const nativeFirst = nativeOk && (!hlsOk || isAppleMobile() || (isApple() && req.preferNative));
      const order: Engine[] = nativeFirst ? ["native", "hls.js"] : ["hls.js", "native"];
      const engines = order.filter((e) => (e === "native" ? nativeOk : hlsOk));

      if (engines.length === 0) {
        activeRef.current = false;
        setState({ phase: "error", message: "This browser cannot play HLS video.", engine: null, needsTap: false });
        return;
      }

      const proxied = API_BASE + proxyPath(req.childUrl, req.referer);

      // Token in the query string, so an external player (VLC, Infuse) can open it without headers.
      externalUrlRef.current = withToken(proxied, tokenRef.current);

      const runEngine = (i: number) => {
        if (attempt !== attemptRef.current) return;
        const engine = engines[i];
        const next = engines[i + 1];

        const fail: Fail = (reason, final = false, unsupported) => {
          if (attempt !== attemptRef.current) return;
          teardown();
          if (next && !final) {
            setState((s) => ({ ...s, message: `${reason}. Switching player…` }));
            runEngine(i + 1);
          } else {
            activeRef.current = false;
            setState({
              phase: "error",
              message: final ? reason : `${reason}. This device may not support this stream.`,
              engine,
              needsTap: false,
              unsupported,
            });
          }
        };
        const arm = () => {
          clearWatchdog();
          watchdogRef.current = setTimeout(() => fail("Playback did not start"), START_TIMEOUT_MS);
        };

        const onExpiredHit = req.onExpired
          ? (resumeAt: number) => {
              if (attempt !== attemptRef.current) return;
              attemptRef.current++;
              activeRef.current = false;
              teardown();
              req.onExpired!(resumeAt);
            }
          : undefined;

        setState({ phase: "loading", message: "Loading stream…", engine, needsTap: false, ended: false });
        arm();
        attachVideoListeners(video);
        if (engine === "native") startNative(video, proxied, fail, req.startPosition, onExpiredHit);
        else if (HlsCtor) startHlsJs(HlsCtor, video, proxied, fail, arm, req.startPosition, onExpiredHit);
      };
      runEngine(0);
    },
    [videoRef, teardown, attachVideoListeners, clearWatchdog, startNative, startHlsJs]
  );

  const begin = useCallback(
    (message: string) => {
      attemptRef.current++;
      activeRef.current = false;
      teardown();
      setState({ phase: "loading", message, engine: null, needsTap: false });
    },
    [teardown]
  );

  const fail = useCallback(
    (message: string) => {
      attemptRef.current++;
      activeRef.current = false;
      teardown();
      setState((s) => ({ phase: "error", message, engine: s.engine, needsTap: false }));
    },
    [teardown]
  );

  const resume = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    setState((s) => ({ ...s, phase: "loading", message: "Starting…", needsTap: false }));
    tryPlay(v);
  }, [videoRef, tryPlay]);

  const getDebug = useCallback(() => {
    const v = videoRef.current;
    const s = stateRef.current;
    return [
      `time: ${new Date().toISOString()}`,
      `ua: ${navigator.userAgent}`,
      `engine: ${s.engine ?? "-"}  phase: ${s.phase}`,
      `message: ${s.message}`,
      `native hls: ${v?.canPlayType("application/vnd.apple.mpegurl") || "no"}`,
      `av1 decode: mse=${av1Mse()} native=${v?.canPlayType('video/mp4; codecs="av01.0.05M.08"') || "no"}`,
      `readyState: ${v?.readyState}  networkState: ${v?.networkState}`,
      `currentTime: ${v?.currentTime}  size: ${v?.videoWidth}x${v?.videoHeight}`,
      `mediaError: ${v?.error ? `${v.error.code} ${v.error.message}` : "none"}`,
      `last hls.js error: ${lastHlsErrorRef.current || "none"}`,
      `hls.js buffer codecs: ${bufferCodecsRef.current || "none"}`,
    ].join("\n");
  }, [videoRef]);

  /** Stop the in-page player and remember the url that was handed to VLC. */
  const openExternal = useCallback(
    (url: string) => {
      attemptRef.current++;
      activeRef.current = false;
      teardown();
      externalUrlRef.current = url;
      setState({ phase: "idle", message: "Opened in VLC", engine: null, needsTap: false, external: true });
    },
    [teardown]
  );

  /** Stop playback, tear down hls.js / video, and return to idle state (used when navigating back to library). */
  const reset = useCallback(() => {
    attemptRef.current++;
    activeRef.current = false;
    hasPlayedRef.current = false;
    teardown();
    setState(INITIAL);
  }, [teardown]);

  const getExternalUrl = useCallback(() => externalUrlRef.current, []);

  const actions = useMemo(
    () => ({ play, begin, fail, resume, reset, getDebug, getExternalUrl, openExternal }),
    [play, begin, fail, resume, reset, getDebug, getExternalUrl, openExternal]
  );
  return { state, actions };
}
