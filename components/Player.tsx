"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { PlayerState } from "../hooks/usePlayer";
import { vlcLink } from "../lib/api";
import type { FrameSet } from "../lib/hlsFrames";
import { useI18n } from "../lib/i18n";
import Controls from "./Controls";
import {
  AlertIcon,
  BookmarkIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  KeyboardIcon,
  MoonIcon,
  NextTrackIcon,
  PlayIcon,
  RefreshIcon,
  RepeatIcon,
  TrashIcon,
} from "./Icons";

type SleepMode = null | 15 | 30 | 45 | 60 | "end";
const SLEEP_CYCLE: SleepMode[] = [null, 15, 30, 45, 60, "end"];

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  state: PlayerState;
  title: string;
  badge: string;
  resolution?: string;
  duration?: string;
  nextTitle?: string;
  poster?: string | null;
  isSaved?: boolean;
  onToggleFavorite?: () => void;
  onDelete?: () => void;
  frames?: FrameSet | null;
  theater?: boolean;
  onToggleTheater?: () => void;
  onRetry: () => void;
  onResume: () => void;
  /** Skip to the next stream (offered when this one can never play on this device, or at end of video). */
  onNext?: () => void;
  getDebug: () => string;
  getExternalUrl: () => string;
}

export default function Player({
  videoRef,
  state,
  title,
  badge,
  resolution,
  duration,
  nextTitle,
  poster,
  isSaved = false,
  onToggleFavorite,
  onDelete,
  frames,
  theater = false,
  onToggleTheater,
  onRetry,
  onResume,
  onNext,
  getDebug,
  getExternalUrl,
}: Props) {
  const { t } = useI18n();
  const { phase, message, engine, needsTap, ended } = state;
  const frameRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [debug, setDebug] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [fitMode, setFitMode] = useState<"contain" | "cover">("contain");
  const [looping, setLooping] = useState(false);
  const [sleepMode, setSleepMode] = useState<SleepMode>(null);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemainingMin, setSleepRemainingMin] = useState<number | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const flashToast = useCallback((text: string) => {
    setStatusToast(text);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setStatusToast(null), 1800);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    []
  );

  // Allow AirPlay on Safari / iOS.
  useEffect(() => {
    videoRef.current?.setAttribute("x-webkit-airplay", "allow");
  }, [videoRef]);

  // Sync loop state with the <video> element.
  useEffect(() => {
    if (videoRef.current) videoRef.current.loop = looping;
  }, [looping, videoRef]);

  const toggleFit = useCallback(() => {
    setFitMode((prev) => {
      const next = prev === "contain" ? "cover" : "contain";
      flashToast(next === "cover" ? t.fill : t.fit);
      return next;
    });
  }, [flashToast, t.fill, t.fit]);

  const toggleLoop = useCallback(() => {
    setLooping((prev) => {
      const next = !prev;
      flashToast(next ? t.loopOn : t.loopOff);
      return next;
    });
  }, [flashToast, t.loopOn, t.loopOff]);

  const cycleSleep = useCallback(() => {
    setSleepMode((prev) => {
      const next = SLEEP_CYCLE[(SLEEP_CYCLE.indexOf(prev) + 1) % SLEEP_CYCLE.length] ?? null;
      if (next === null) {
        setSleepEndsAt(null);
        setSleepRemainingMin(null);
        flashToast(t.sleepOff);
      } else if (next === "end") {
        setSleepEndsAt(null);
        setSleepRemainingMin(null);
        flashToast(t.sleepEndedPause);
      } else {
        setSleepEndsAt(Date.now() + next * 60_000);
        setSleepRemainingMin(next);
        flashToast(`${t.sleepSetPrefix} ${next}${t.sleepMinutesShort}`);
      }
      return next;
    });
  }, [flashToast, t.sleepOff, t.sleepEndedPause, t.sleepSetPrefix, t.sleepMinutesShort]);

  // Live sleep timer countdown.
  useEffect(() => {
    if (!sleepEndsAt) return;
    const tick = () => {
      const leftMs = sleepEndsAt - Date.now();
      if (leftMs <= 0) {
        videoRef.current?.pause();
        setSleepMode(null);
        setSleepEndsAt(null);
        setSleepRemainingMin(null);
        flashToast(t.sleepPaused);
        return;
      }
      setSleepRemainingMin(Math.ceil(leftMs / 60_000));
    };
    const timer = setInterval(tick, 10_000);
    tick();
    return () => clearInterval(timer);
  }, [sleepEndsAt, videoRef, flashToast, t.sleepPaused]);

  // Pause and clear sleep timer when set to "end of video".
  useEffect(() => {
    if (!ended || sleepMode !== "end") return;
    setSleepMode(null);
    flashToast(t.sleepPaused);
  }, [ended, sleepMode, flashToast, t.sleepPaused]);

  // Cancelable 5-second "Up Next" auto-play countdown when a stream finishes (unless looping or sleep="end").
  useEffect(() => {
    if (!ended || !onNext || looping || sleepMode === "end") {
      setCountdown(null);
      return;
    }
    setCountdown(5);
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          onNext();
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [ended, onNext, looping, sleepMode]);

  // Full lock-screen / Control Center MediaSession metadata + controls.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      if (phase === "playing" || phase === "paused") {
        ms.metadata = new MediaMetadata({
          title,
          artist: "Stream Viewer",
          artwork: poster ? [{ src: poster, sizes: "512x288", type: "image/jpeg" }] : [],
        });
      }
      ms.setActionHandler("play", () => void videoRef.current?.play().catch(() => {}));
      ms.setActionHandler("pause", () => videoRef.current?.pause());
      ms.setActionHandler("seekbackward", (details) => {
        const v = videoRef.current;
        if (v) v.currentTime = Math.max(0, v.currentTime - (details.seekOffset || 10));
      });
      ms.setActionHandler("seekforward", (details) => {
        const v = videoRef.current;
        if (v && Number.isFinite(v.duration)) {
          v.currentTime = Math.min(v.duration, v.currentTime + (details.seekOffset || 10));
        }
      });
      ms.setActionHandler("seekto", (details) => {
        const v = videoRef.current;
        if (v && typeof details.seekTime === "number" && Number.isFinite(v.duration)) {
          v.currentTime = Math.min(v.duration, Math.max(0, details.seekTime));
        }
      });
      ms.setActionHandler("nexttrack", onNext ? () => onNext() : null);
    } catch {}
    return () => {
      try {
        ms.setActionHandler("play", null);
        ms.setActionHandler("pause", null);
        ms.setActionHandler("seekbackward", null);
        ms.setActionHandler("seekforward", null);
        ms.setActionHandler("seekto", null);
        ms.setActionHandler("nexttrack", null);
      } catch {}
    };
  }, [phase, title, poster, videoRef, onNext]);

  // Keep lock-screen scrubber position in sync.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const updatePos = () => {
      if (typeof ms.setPositionState !== "function") return;
      if (!Number.isFinite(v.duration) || v.duration <= 0) return;
      const pos = Math.min(v.duration, Math.max(0, v.currentTime || 0));
      try {
        ms.setPositionState({ duration: v.duration, playbackRate: v.playbackRate || 1, position: pos });
      } catch {}
    };
    v.addEventListener("timeupdate", updatePos);
    v.addEventListener("ratechange", updatePos);
    v.addEventListener("seeked", updatePos);
    return () => {
      v.removeEventListener("timeupdate", updatePos);
      v.removeEventListener("ratechange", updatePos);
      v.removeEventListener("seeked", updatePos);
    };
  }, [videoRef]);

  async function toggleDebug() {
    if (debug) {
      setDebug(null);
      return;
    }
    const text = getDebug();
    setDebug(text);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  async function copyLink() {
    const url = getExternalUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {}
  }

  const busy = phase === "loading" || phase === "buffering";
  const showControls = phase === "playing" || phase === "buffering" || phase === "paused";
  const externalUrl = getExternalUrl();
  const statusTone =
    phase === "playing"
      ? "live"
      : phase === "error"
      ? "error"
      : busy
      ? "busy"
      : "idle";

  const sleepLabel =
    sleepMode === "end"
      ? t.sleepEndOfVideo
      : sleepRemainingMin !== null
      ? `${sleepRemainingMin}${t.sleepMinutesShort}`
      : t.sleep;

  return (
    <section className="player" aria-label={title}>
      <div className="player__frame" ref={frameRef}>
        <video
          ref={videoRef}
          className={"player__video" + (fitMode === "cover" ? " player__video--fill" : "")}
          playsInline
          preload="metadata"
          aria-label={title}
        />

        {showControls && (
          <Controls
            videoRef={videoRef}
            frameRef={frameRef}
            frames={frames ?? null}
            poster={poster}
            title={title}
            onNext={onNext}
            theater={theater}
            onToggleTheater={onToggleTheater}
            fitMode={fitMode}
            onToggleFit={toggleFit}
            onToggleLoop={toggleLoop}
            statusToast={statusToast}
          />
        )}

        {phase === "idle" && !state.external && (
          <div className="overlay overlay--passive">
            <p className="overlay__message">{message}</p>
          </div>
        )}

        {phase === "idle" && state.external && (
          <div className="overlay">
            <p className="overlay__message">{message}</p>
            <div className="overlay__actions">
              <a className="btn btn--primary" href={vlcLink(externalUrl)}>
                <ExternalLinkIcon size={16} />
                <span>{t.openInVlcAgain}</span>
              </a>
              <button type="button" className="btn" onClick={copyLink}>
                {linkCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                <span>{linkCopied ? t.copied : t.copyLink}</span>
              </button>
            </div>
          </div>
        )}

        {busy && (
          <div className="overlay overlay--passive" role="status">
            <span className="spinner" aria-hidden="true" />
            {phase === "loading" && <p className="overlay__message">{message}</p>}
          </div>
        )}

        {needsTap && phase !== "error" && (
          <div className="overlay">
            <button type="button" className="play-btn" onClick={onResume} aria-label={t.playVideo}>
              <PlayIcon size={30} />
            </button>
          </div>
        )}

        {ended && countdown !== null && onNext && (
          <div className="upnext-overlay" role="status" aria-live="polite">
            <div className="upnext-overlay__text">
              <span className="eyebrow">
                {t.upNextIn} {countdown}s
              </span>
              <strong>{nextTitle || t.nextStream}</strong>
            </div>
            <div className="upnext-overlay__actions">
              <button type="button" className="btn btn--primary btn--sm" onClick={() => { setCountdown(null); onNext(); }}>
                <NextTrackIcon size={15} />
                <span>{t.playNow}</span>
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setCountdown(null)}>
                {t.cancel}
              </button>
            </div>
          </div>
        )}

        {phase === "error" && (
          <div className="overlay overlay--error" role="alert">
            <span className="overlay__error-icon" aria-hidden="true">
              <AlertIcon size={28} />
            </span>
            <p className="overlay__message">{message}</p>
            <div className="overlay__actions">
              {state.unsupported && onNext ? (
                <button type="button" className="btn btn--primary" onClick={onNext}>
                  <NextTrackIcon size={16} />
                  <span>{t.nextStream}</span>
                </button>
              ) : (
                !state.unsupported && (
                  <button type="button" className="btn btn--primary" onClick={onRetry}>
                    <RefreshIcon size={16} />
                    <span>{t.tryAgain}</span>
                  </button>
                )
              )}
              {state.unsupported && externalUrl && (
                <>
                  <a className="btn" href={vlcLink(externalUrl)}>
                    <ExternalLinkIcon size={16} />
                    <span>{t.openInVlc}</span>
                  </a>
                  <button type="button" className="btn" onClick={copyLink}>
                    {linkCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                    <span>{linkCopied ? t.copied : t.copyLink}</span>
                  </button>
                </>
              )}
              <button type="button" className="btn" onClick={toggleDebug}>
                <CopyIcon size={16} />
                <span>{copied ? t.copiedDebug : t.debugInfo}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="player__info">
        <div className="player__info-main">
          <div className="player__badges">
            <span className="badge badge--accent">{badge}</span>
            {resolution && resolution !== badge && <span className="badge">{resolution}</span>}
            {duration && <span className="duration">{duration}</span>}
          </div>
          <h1 className="player__title">{title}</h1>
          <div className="player__status-row" aria-live="polite">
            <span className={`status-dot status-dot--${statusTone}`} aria-hidden="true" />
            <span className="player__status">
              {phase === "playing"
                ? `${t.playing}${engine ? ` · ${engine}` : ""}`
                : phase === "error"
                ? t.playbackFailed
                : state.external
                ? t.openedInVlc
                : message}
            </span>
          </div>
        </div>

        <div className="player__info-actions">
          {onToggleFavorite && (
            <button
              type="button"
              className={"btn btn--sm " + (isSaved ? "btn--saved" : "btn--ghost")}
              aria-pressed={isSaved}
              onClick={onToggleFavorite}
            >
              <BookmarkIcon size={15} filled={isSaved} />
              <span>{isSaved ? t.saved : t.myList}</span>
            </button>
          )}
          <button
            type="button"
            className={"btn btn--sm " + (looping ? "btn--active-pill" : "btn--ghost")}
            aria-pressed={looping}
            onClick={toggleLoop}
            title={t.loop}
          >
            <RepeatIcon size={15} />
            <span>{t.loop}</span>
          </button>
          <button
            type="button"
            className={"btn btn--sm " + (sleepMode !== null ? "btn--active-pill" : "btn--ghost")}
            aria-pressed={sleepMode !== null}
            onClick={cycleSleep}
            title={t.sleep}
          >
            <MoonIcon size={15} />
            <span>{sleepLabel}</span>
          </button>
          {externalUrl && (
            <>
              <a className="btn btn--sm btn--ghost" href={vlcLink(externalUrl)} title={t.openInVlc}>
                <ExternalLinkIcon size={15} />
                <span>VLC</span>
              </a>
              <button type="button" className="btn btn--sm btn--ghost" onClick={copyLink}>
                {linkCopied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                <span>{linkCopied ? t.copied : t.copyLink}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn--sm btn--ghost player__shortcuts-btn"
            aria-expanded={showShortcuts}
            onClick={() => setShowShortcuts((v) => !v)}
            title={t.shortcuts}
          >
            <KeyboardIcon size={15} />
            <span>{t.shortcuts}</span>
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={toggleDebug} aria-expanded={Boolean(debug)}>
            <span>{debug ? t.hideDebug : copied ? t.copied : t.diagnostics}</span>
          </button>
          {onDelete && (
            <button type="button" className="btn btn--sm btn--danger-ghost" onClick={onDelete} title={t.deleteBtn}>
              <TrashIcon size={14} />
              <span>{t.deleteBtn}</span>
            </button>
          )}
        </div>
      </div>

      {showShortcuts && (
        <div className="shortcuts-bar" role="region" aria-label={t.shortcuts}>
          <span><kbd>Space</kbd> / <kbd>K</kbd> {t.shortcutPlayPause}</span>
          <span><kbd>J</kbd> / <kbd>L</kbd> {t.shortcutSeek}</span>
          <span><kbd>0</kbd>–<kbd>9</kbd> 0%–90%</span>
          <span><kbd>M</kbd> {t.shortcutMute}</span>
          <span><kbd>F</kbd> {t.shortcutFullscreen}</span>
          <span><kbd>T</kbd> {t.shortcutTheater}</span>
          <span><kbd>Z</kbd> {t.shortcutFit}</span>
          <span><kbd>R</kbd> {t.shortcutLoop}</span>
          <span><strong>{t.shortcutHold2x}</strong> {t.shortcutHoldDesc}</span>
          <span><strong>{t.shortcutDoubleTap}</strong> {t.shortcutDoubleTapDesc}</span>
        </div>
      )}

      {debug && <pre className="debug">{debug}</pre>}
    </section>
  );
}
