"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { PlayerState } from "../hooks/usePlayer";
import { vlcLink } from "../lib/api";
import type { FrameSet } from "../lib/hlsFrames";
import Controls from "./Controls";
import { AlertIcon, BookmarkIcon, CheckIcon, CopyIcon, ExternalLinkIcon, KeyboardIcon, NextTrackIcon, PlayIcon, RefreshIcon, TrashIcon } from "./Icons";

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
  const { phase, message, engine, needsTap, ended } = state;
  const frameRef = useRef<HTMLDivElement>(null);
  const [debug, setDebug] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);

  // Cancelable 5-second "Up Next" auto-play countdown when a stream finishes.
  useEffect(() => {
    if (!ended || !onNext) {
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
  }, [ended, onNext]);

  // Lock-screen / control-center metadata (iOS, Android, desktop media keys).
  useEffect(() => {
    if (phase !== "playing" || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title });
    } catch {}
  }, [phase, title]);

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

  return (
    <section className="player" aria-label="Video player">
      <div className="player__frame" ref={frameRef}>
        <video ref={videoRef} className="player__video" playsInline preload="metadata" aria-label={title} />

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
                <span>Open in VLC again</span>
              </a>
              <button type="button" className="btn" onClick={copyLink}>
                {linkCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                <span>{linkCopied ? "Link copied" : "Copy link"}</span>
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
            <button type="button" className="play-btn" onClick={onResume} aria-label="Play video">
              <PlayIcon size={30} />
            </button>
          </div>
        )}

        {ended && countdown !== null && onNext && (
          <div className="upnext-overlay" role="status" aria-live="polite">
            <div className="upnext-overlay__text">
              <span className="eyebrow eyebrow--accent">Up next in {countdown}s</span>
              <strong>{nextTitle || "Next stream"}</strong>
            </div>
            <div className="upnext-overlay__actions">
              <button type="button" className="btn btn--primary btn--sm" onClick={() => { setCountdown(null); onNext(); }}>
                <NextTrackIcon size={15} />
                <span>Play now</span>
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setCountdown(null)}>
                Cancel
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
                  <span>Next stream</span>
                </button>
              ) : (
                !state.unsupported && (
                  <button type="button" className="btn btn--primary" onClick={onRetry}>
                    <RefreshIcon size={16} />
                    <span>Try again</span>
                  </button>
                )
              )}
              {state.unsupported && externalUrl && (
                <>
                  <a className="btn" href={vlcLink(externalUrl)}>
                    <ExternalLinkIcon size={16} />
                    <span>Open in VLC</span>
                  </a>
                  <button type="button" className="btn" onClick={copyLink}>
                    {linkCopied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                    <span>{linkCopied ? "Link copied" : "Copy link"}</span>
                  </button>
                </>
              )}
              <button type="button" className="btn" onClick={toggleDebug}>
                <CopyIcon size={16} />
                <span>{copied ? "Copied debug" : "Debug info"}</span>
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
                ? `Playing${engine ? ` · ${engine}` : ""}`
                : phase === "error"
                ? "Playback failed"
                : state.external
                ? "Opened in VLC"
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
              <span>{isSaved ? "Saved" : "My List"}</span>
            </button>
          )}
          {externalUrl && (
            <>
              <a className="btn btn--sm btn--ghost" href={vlcLink(externalUrl)} title="Open stream in VLC">
                <ExternalLinkIcon size={15} />
                <span>VLC</span>
              </a>
              <button type="button" className="btn btn--sm btn--ghost" onClick={copyLink}>
                {linkCopied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                <span>{linkCopied ? "Copied" : "Copy link"}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn--sm btn--ghost player__shortcuts-btn"
            aria-expanded={showShortcuts}
            onClick={() => setShowShortcuts((v) => !v)}
            title="Keyboard shortcuts & gestures"
          >
            <KeyboardIcon size={15} />
            <span>Shortcuts</span>
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={toggleDebug} aria-expanded={Boolean(debug)}>
            <span>{debug ? "Hide debug" : copied ? "Copied" : "Diagnostics"}</span>
          </button>
          {onDelete && (
            <button type="button" className="btn btn--sm btn--danger-ghost" onClick={onDelete} title="Delete this stream">
              <TrashIcon size={14} />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {showShortcuts && (
        <div className="shortcuts-bar" role="region" aria-label="Player shortcuts">
          <span><kbd>Space</kbd> / <kbd>K</kbd> Play & pause</span>
          <span><kbd>J</kbd> / <kbd>L</kbd> Seek ±10s</span>
          <span><kbd>M</kbd> Mute</span>
          <span><kbd>F</kbd> Fullscreen</span>
          <span><kbd>T</kbd> Theater</span>
          <span><strong>Hold video</strong> 2× speed</span>
          <span><strong>Double-tap edges</strong> ±10s</span>
        </div>
      )}

      {debug && <pre className="debug">{debug}</pre>}
    </section>
  );
}
