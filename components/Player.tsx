"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { PlayerState } from "../hooks/usePlayer";
import { vlcLink } from "../lib/api";
import type { FrameSet } from "../lib/hlsFrames";
import Controls from "./Controls";
import { AlertIcon, CheckIcon, CopyIcon, ExternalLinkIcon, NextTrackIcon, PlayIcon, RefreshIcon } from "./Icons";

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  state: PlayerState;
  title: string;
  badge: string;
  resolution?: string;
  duration?: string;
  frames?: FrameSet | null;
  theater?: boolean;
  onToggleTheater?: () => void;
  onRetry: () => void;
  onResume: () => void;
  /** Skip to the next stream (offered when this one can never play on this device). */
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
  frames,
  theater = false,
  onToggleTheater,
  onRetry,
  onResume,
  onNext,
  getDebug,
  getExternalUrl,
}: Props) {
  const { phase, message, engine, needsTap } = state;
  const frameRef = useRef<HTMLDivElement>(null);
  const [debug, setDebug] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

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
          <button type="button" className="btn btn--sm btn--ghost" onClick={toggleDebug} aria-expanded={Boolean(debug)}>
            <span>{debug ? "Hide debug" : copied ? "Copied" : "Diagnostics"}</span>
          </button>
        </div>
      </div>

      {debug && <pre className="debug">{debug}</pre>}
    </section>
  );
}
