"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react";
import type { FrameSet } from "../lib/hlsFrames";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const PREVIEW_W = 132;
const HIDE_AFTER_MS = 3000;

function clock(total: number): string {
  if (!Number.isFinite(total) || total < 0) total = 0;
  const s = Math.floor(total);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
    {children}
  </svg>
);

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  frameRef: RefObject<HTMLElement | null>;
  frames: FrameSet | null;
}

/** Custom controls with a filmstrip scrub bar and a floating scene preview (same idea as the offline player). */
export default function Controls({ videoRef, frameRef, frames }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragging = useRef(false);

  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [paused, setPaused] = useState(true);
  const [rate, setRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [visible, setVisible] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null); // fraction while dragging
  const [hover, setHover] = useState<number | null>(null); // fraction while hovering (mouse)

  const total = dur || frames?.duration || 0;

  // ---- mirror the <video> state ----
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const sync = () => {
      setCur(v.currentTime || 0);
      if (Number.isFinite(v.duration)) setDur(v.duration);
      setPaused(v.paused);
      setRate(v.playbackRate);
      setMuted(v.muted);
      try {
        const b = v.buffered;
        setBuffered(b.length ? b.end(b.length - 1) : 0);
      } catch {}
    };
    const events = ["timeupdate", "durationchange", "loadedmetadata", "play", "pause", "ratechange", "volumechange", "progress", "seeked"];
    events.forEach((e) => v.addEventListener(e, sync));
    sync();
    return () => events.forEach((e) => v.removeEventListener(e, sync));
  }, [videoRef]);

  // ---- auto-hide while playing ----
  const poke = useCallback(() => {
    setVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused && !dragging.current) setVisible(false);
    }, HIDE_AFTER_MS);
  }, [videoRef]);
  useEffect(() => {
    if (paused) {
      setVisible(true);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    } else poke();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [paused, poke]);

  // ---- actions ----
  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
    poke();
  };
  const skip = (d: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = clamp(v.currentTime + d, 0, Number.isFinite(v.duration) ? v.duration : v.currentTime + d);
    poke();
  };
  const cycleSpeed = () => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = SPEEDS[(SPEEDS.indexOf(v.playbackRate) + 1) % SPEEDS.length] ?? 1;
    poke();
  };
  const toggleMute = () => {
    const v = videoRef.current;
    if (v) v.muted = !v.muted;
    poke();
  };
  const fullscreen = () => {
    const el = frameRef.current;
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el?.requestFullscreen) void el.requestFullscreen().catch(() => v?.webkitEnterFullscreen?.());
    else v?.webkitEnterFullscreen?.(); // iPhone: only the video itself can go fullscreen
  };

  // ---- scrub bar ----
  const fracAt = (e: RPointerEvent) => {
    const r = trackRef.current?.getBoundingClientRect();
    return r && r.width ? clamp((e.clientX - r.left) / r.width, 0, 1) : 0;
  };
  const onDown = (e: RPointerEvent) => {
    if (!total) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrub(fracAt(e));
    poke();
  };
  const onMove = (e: RPointerEvent) => {
    const f = fracAt(e);
    if (dragging.current) setScrub(f);
    else if (e.pointerType === "mouse") setHover(f);
  };
  const onUp = (e: RPointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    const f = fracAt(e);
    setScrub(null);
    const v = videoRef.current;
    if (v && total) v.currentTime = f * total;
    poke();
  };
  const onCancel = () => {
    dragging.current = false;
    setScrub(null);
  };

  const shown = scrub ?? hover; // fraction the preview points at
  const progress = scrub ?? (total ? cur / total : 0);
  const n = frames?.frames.length ?? 0;
  const frameAt = (f: number) => (n ? frames!.frames[clamp(Math.round(f * (n + 1)) - 1, 0, n - 1)] : null);
  const trackW = trackRef.current?.clientWidth ?? 0;
  const previewLeft = shown === null ? 0 : clamp(shown * trackW, PREVIEW_W / 2, Math.max(PREVIEW_W / 2, trackW - PREVIEW_W / 2));

  return (
    <div className={"ctl" + (visible ? "" : " ctl--hidden")} onPointerMove={(e) => e.pointerType === "mouse" && poke()}>
      <div className="ctl__tap" onClick={() => (visible ? togglePlay() : poke())} />
      <div className="ctl__bar">
        <div
          ref={trackRef}
          className="track"
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(cur)}
          aria-valuetext={`${clock(cur)} of ${clock(total)}`}
          tabIndex={0}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") skip(10);
            else if (e.key === "ArrowLeft") skip(-10);
          }}
        >
          <div className="track__strip">
            {frames?.frames.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={src} alt="" draggable={false} />
            ))}
          </div>
          {total > 0 && <div className="track__buf" style={{ width: `${clamp(buffered / total, 0, 1) * 100}%` }} />}
          <div className="track__fill" style={{ width: `${progress * 100}%` }} />
          <div className="track__knob" style={{ left: `${progress * 100}%` }} />

          {shown !== null && total > 0 && (
            <div className="preview" style={{ left: previewLeft }}>
              {frameAt(shown) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={frameAt(shown)!} alt="" draggable={false} />
              )}
              <span>{clock(shown * total)}</span>
            </div>
          )}
        </div>

        <div className="ctl__row">
          <button type="button" className="ctl__btn" onClick={togglePlay} aria-label={paused ? "Play" : "Pause"}>
            <Svg>{paused ? <path d="M8 5v14l11-7z" /> : <path d="M6 5h4v14H6zM14 5h4v14h-4z" />}</Svg>
          </button>
          <button type="button" className="ctl__btn" onClick={() => skip(-10)} aria-label="Back 10 seconds">
            <Svg>
              <path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z" />
              <text x="12" y="17" fontSize="7" fontWeight="700" textAnchor="middle">10</text>
            </Svg>
          </button>
          <button type="button" className="ctl__btn" onClick={() => skip(10)} aria-label="Forward 10 seconds">
            <Svg>
              <path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z" />
              <text x="12" y="17" fontSize="7" fontWeight="700" textAnchor="middle">10</text>
            </Svg>
          </button>
          <span className="ctl__time">
            {clock(scrub !== null ? scrub * total : cur)} / {clock(total)}
          </span>
          <span className="ctl__spacer" />
          <button type="button" className="ctl__speed" onClick={cycleSpeed} aria-label="Playback speed">
            {rate}×
          </button>
          <button type="button" className="ctl__btn" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>
            <Svg>
              {muted ? (
                <path d="M16.5 12a4.5 4.5 0 0 0-2.5-4v2.2l2.4 2.4c.1-.2.1-.4.1-.6zM19 12c0 .9-.2 1.8-.5 2.6l1.5 1.5A9 9 0 0 0 21 12a9 9 0 0 0-6-8.5v2.1A7 7 0 0 1 19 12zM4.3 3 3 4.3 7.7 9H3v6h4l5 5v-6.7l4.3 4.3c-.7.5-1.4.9-2.3 1.2v2.1a9 9 0 0 0 3.7-1.8l2 2 1.3-1.3L4.3 3zM12 4 9.9 6.1 12 8.2V4z" />
              ) : (
                <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" />
              )}
            </Svg>
          </button>
          <button type="button" className="ctl__btn" onClick={fullscreen} aria-label="Fullscreen">
            <Svg>
              <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" />
            </Svg>
          </button>
        </div>
      </div>
    </div>
  );
}
