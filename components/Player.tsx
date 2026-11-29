"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { PlayerState } from "../hooks/usePlayer";
import { vlcLink } from "../lib/api";
import type { FrameSet } from "../lib/hlsFrames";
import Controls from "./Controls";

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  state: PlayerState;
  title: string;
  badge: string;
  duration?: string;
  frames?: FrameSet | null;
  onRetry: () => void;
  onResume: () => void;
  /** Skip to the next stream (offered when this one can never play on this device). */
  onNext?: () => void;
  getDebug: () => string;
  getExternalUrl: () => string;
}

export default function Player({ videoRef, state, title, badge, duration, frames, onRetry, onResume, onNext, getDebug, getExternalUrl }: Props) {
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

  async function copyDebug() {
    const text = getDebug();
    setDebug(text);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(getExternalUrl());
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {}
  }

  const busy = phase === "loading" || phase === "buffering";
  const showControls = phase === "playing" || phase === "buffering" || phase === "paused";

  return (
    <section className="player" aria-label="Video player">
      <div className="player__frame" ref={frameRef}>
        <video ref={videoRef} className="player__video" playsInline preload="metadata" aria-label={title} />

        {showControls && <Controls videoRef={videoRef} frameRef={frameRef} frames={frames ?? null} />}
        {phase === "idle" && !state.external && (
          <div className="overlay overlay--passive">
            <p>{message}</p>
          </div>
        )}
        {phase === "idle" && state.external && (
          <div className="overlay">
            <p>{message}</p>
            <div className="overlay__actions">
              <a className="btn btn--primary" href={vlcLink(getExternalUrl())}>
                Open in VLC again
              </a>
              <button type="button" className="btn" onClick={copyLink}>
                {linkCopied ? "Link copied" : "Copy link"}
              </button>
            </div>
          </div>
        )}
        {busy && (
          <div className="overlay overlay--passive" role="status">
            <span className="spinner" aria-hidden="true" />
            {phase === "loading" && <p>{message}</p>}
          </div>
        )}
        {needsTap && phase !== "error" && (
          <div className="overlay">
            <button type="button" className="play-btn" onClick={onResume} aria-label="Play">
              <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
                <path d="M8 5v14l11-7z" fill="currentColor" />
              </svg>
            </button>
          </div>
        )}
        {phase === "error" && (
          <div className="overlay overlay--error" role="alert">
            <p>{message}</p>
            <div className="overlay__actions">
              {state.unsupported && onNext ? (
                <button type="button" className="btn btn--primary" onClick={onNext}>
                  Next stream
                </button>
              ) : (
                // Retrying cannot add a missing decoder, so only offer it for other failures.
                !state.unsupported && (
                  <button type="button" className="btn btn--primary" onClick={onRetry}>
                    Try again
                  </button>
                )
              )}
              {state.unsupported && (
                <>
                  <a
                    className="btn"
                    href={vlcLink(getExternalUrl())}
                  >
                    Open in VLC
                  </a>
                  <button type="button" className="btn" onClick={copyLink}>
                    {linkCopied ? "Link copied" : "Copy link"}
                  </button>
                </>
              )}
              <button type="button" className="btn" onClick={copyDebug}>
                {copied ? "Copied" : "Copy debug info"}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="player__bar">
        <div className="player__meta">
          <strong className="player__title">{title}</strong>
          <span className="player__status" aria-live="polite">
            {phase === "playing" ? `Playing${engine ? ` · ${engine}` : ""}` : phase === "error" ? "Playback failed" : state.external ? "Opened in VLC" : message}
          </span>
        </div>
        <span className="player__tags">
          {duration && <span className="duration">{duration}</span>}
          <span className="badge">{badge}</span>
        </span>
      </div>

      {debug && <pre className="debug">{debug}</pre>}
    </section>
  );
}
