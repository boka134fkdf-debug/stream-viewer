"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react";
import type { FrameSet } from "../lib/hlsFrames";
import { useI18n } from "../lib/i18n";
import {
  AspectIcon,
  FullscreenIcon,
  NextTrackIcon,
  PauseIcon,
  PipIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  TheaterIcon,
  VolumeIcon,
} from "./Icons";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const PREVIEW_W = 148;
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

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  frameRef: RefObject<HTMLElement | null>;
  frames: FrameSet | null;
  poster?: string | null;
  title?: string;
  onNext?: () => void;
  theater?: boolean;
  onToggleTheater?: () => void;
  fitMode?: "contain" | "cover";
  onToggleFit?: () => void;
  onToggleLoop?: () => void;
  statusToast?: string | null;
}

/** Custom cinema player controls with filmstrip scrub bar, pro keyboard shortcuts, volume, PiP, fit/fill, and theater mode. */
export default function Controls({
  videoRef,
  frameRef,
  frames,
  poster,
  title,
  onNext,
  theater = false,
  onToggleTheater,
  fitMode = "contain",
  onToggleFit,
  onToggleLoop,
  statusToast,
}: Props) {
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragging = useRef(false);

  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [paused, setPaused] = useState(true);
  const [rate, setRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canPip, setCanPip] = useState(false);
  const [visible, setVisible] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [seekFlash, setSeekFlash] = useState<{ side: "left" | "right"; delta: number; seq: number } | null>(null);
  const [boosting, setBoosting] = useState(false);
  const lastTapRef = useRef<{ time: number; side: "left" | "center" | "right" }>({ time: 0, side: "center" });
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boostActiveRef = useRef(false);
  const preBoostRateRef = useRef(1);

  useEffect(
    () => () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (boostTimerRef.current) clearTimeout(boostTimerRef.current);
    },
    []
  );

  const total = dur || frames?.duration || 0;

  useEffect(() => {
    setCanPip(typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled));
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // ---- mirror the <video> state ----
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const sync = () => {
      setCur(v.currentTime || 0);
      if (Number.isFinite(v.duration)) setDur(v.duration);
      setPaused(v.paused);
      setRate(v.playbackRate);
      setMuted(v.muted || v.volume === 0);
      setVolume(v.volume);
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
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
    poke();
  }, [videoRef, poke]);

  const skip = useCallback(
    (d: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.currentTime = clamp(v.currentTime + d, 0, Number.isFinite(v.duration) ? v.duration : v.currentTime + d);
      poke();
    },
    [videoRef, poke]
  );

  const cycleSpeed = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = SPEEDS[(SPEEDS.indexOf(v.playbackRate) + 1) % SPEEDS.length] ?? 1;
    poke();
  }, [videoRef, poke]);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.muted || v.volume === 0) {
      v.muted = false;
      if (v.volume === 0) v.volume = 0.8;
    } else {
      v.muted = true;
    }
    poke();
  }, [videoRef, poke]);

  const changeVolume = useCallback(
    (next: number) => {
      const v = videoRef.current;
      if (!v) return;
      const clamped = clamp(next, 0, 1);
      v.volume = clamped;
      v.muted = clamped === 0;
      poke();
    },
    [videoRef, poke]
  );

  const togglePip = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => {});
    } else if (v.requestPictureInPicture) {
      void v.requestPictureInPicture().catch(() => {});
    }
    poke();
  }, [videoRef, poke]);

  const fullscreen = useCallback(() => {
    const el = frameRef.current;
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el?.requestFullscreen) void el.requestFullscreen().catch(() => v?.webkitEnterFullscreen?.());
    else v?.webkitEnterFullscreen?.();
  }, [frameRef, videoRef]);

  // ---- pro keyboard shortcuts ----
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      const key = e.key.toLowerCase();
      if (e.key === " " && target?.tagName !== "BUTTON") {
        e.preventDefault();
        togglePlay();
      } else if (key === "k") {
        e.preventDefault();
        togglePlay();
      } else if (key === "j" || (e.key === "ArrowLeft" && target !== trackRef.current)) {
        e.preventDefault();
        skip(-10);
      } else if (key === "l" || (e.key === "ArrowRight" && target !== trackRef.current)) {
        e.preventDefault();
        skip(10);
      } else if (e.key === "ArrowUp") {
        const v = videoRef.current;
        if (v) {
          e.preventDefault();
          changeVolume((v.muted ? 0 : v.volume) + 0.1);
        }
      } else if (e.key === "ArrowDown") {
        const v = videoRef.current;
        if (v) {
          e.preventDefault();
          changeVolume((v.muted ? 0 : v.volume) - 0.1);
        }
      } else if (key === "m") {
        e.preventDefault();
        toggleMute();
      } else if (key === "f") {
        e.preventDefault();
        fullscreen();
      } else if (key === "t" && onToggleTheater) {
        e.preventDefault();
        onToggleTheater();
      } else if (key === "z" && onToggleFit) {
        e.preventDefault();
        onToggleFit();
      } else if (key === "r" && onToggleLoop) {
        e.preventDefault();
        onToggleLoop();
      } else if (e.key === "," || e.key === ".") {
        const v = videoRef.current;
        if (v && v.paused && Number.isFinite(v.duration)) {
          e.preventDefault();
          v.currentTime = clamp(v.currentTime + (e.key === "." ? 1 / 30 : -1 / 30), 0, v.duration);
          poke();
        }
      } else if (/^[0-9]$/.test(e.key)) {
        const v = videoRef.current;
        if (v && Number.isFinite(v.duration) && v.duration > 0) {
          e.preventDefault();
          v.currentTime = (Number(e.key) / 10) * v.duration;
          poke();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlay, skip, toggleMute, changeVolume, fullscreen, onToggleTheater, onToggleFit, onToggleLoop, videoRef, poke]);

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

  const shown = scrub ?? hover;
  const progress = scrub ?? (total ? cur / total : 0);
  const n = frames?.frames.length ?? 0;
  const hasFrames = n > 0;
  const frameAt = (f: number) => (n ? frames!.frames[clamp(Math.round(f * (n + 1)) - 1, 0, n - 1)] : null);
  const trackW = trackRef.current?.clientWidth ?? 0;
  const previewLeft = shown === null ? 0 : clamp(shown * trackW, PREVIEW_W / 2, Math.max(PREVIEW_W / 2, trackW - PREVIEW_W / 2));

  const endBoost = useCallback(() => {
    if (boostTimerRef.current) {
      clearTimeout(boostTimerRef.current);
      boostTimerRef.current = null;
    }
    if (boostActiveRef.current) {
      boostActiveRef.current = false;
      setBoosting(false);
      const v = videoRef.current;
      if (v) v.playbackRate = preBoostRateRef.current;
    }
  }, [videoRef]);

  const handleTapDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button > 0) return;
    const v = videoRef.current;
    if (!v || v.paused) return;
    if (boostTimerRef.current) clearTimeout(boostTimerRef.current);
    boostTimerRef.current = setTimeout(() => {
      const vid = videoRef.current;
      if (!vid || vid.paused) return;
      preBoostRateRef.current = vid.playbackRate || 1;
      vid.playbackRate = 2;
      boostActiveRef.current = true;
      setBoosting(true);
      try {
        navigator.vibrate?.(10);
      } catch {}
    }, 380);
  };

  const handleTapArea = (e: RPointerEvent<HTMLDivElement>) => {
    if (boostActiveRef.current) {
      endBoost();
      return;
    }
    endBoost();

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = rect.width ? (e.clientX - rect.left) / rect.width : 0.5;
    const side: "left" | "center" | "right" = relX < 0.3 ? "left" : relX > 0.7 ? "right" : "center";

    // Touch double-tap left/right to seek ±10s (standard mobile video UX).
    if (e.pointerType !== "mouse") {
      const now = Date.now();
      if (side !== "center" && lastTapRef.current.side === side && now - lastTapRef.current.time < 320) {
        const delta = side === "left" ? -10 : 10;
        skip(delta);
        setSeekFlash((prev) => ({ side, delta, seq: (prev?.seq ?? 0) + 1 }));
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        flashTimerRef.current = setTimeout(() => setSeekFlash(null), 650);
        lastTapRef.current = { time: 0, side: "center" };
        return;
      }
      lastTapRef.current = { time: now, side };
      if (visible) togglePlay();
      else poke();
      return;
    }

    if (visible) togglePlay();
    else poke();
  };

  return (
    <div
      className={"ctl" + (visible ? "" : " ctl--hidden")}
      onPointerMove={(e) => e.pointerType === "mouse" && poke()}
    >
      <div
        className="ctl__tap"
        onPointerDown={handleTapDown}
        onPointerUp={handleTapArea}
        onPointerCancel={endBoost}
        onPointerLeave={endBoost}
        onDoubleClick={fullscreen}
        onContextMenu={(e) => boosting && e.preventDefault()}
      />

      {boosting && (
        <div className="speed-boost-pill" role="status" aria-live="polite">
          {t.speed2x}
        </div>
      )}

      {!boosting && statusToast && (
        <div className="player-toast" role="status" aria-live="polite">
          {statusToast}
        </div>
      )}

      {seekFlash && (
        <div key={seekFlash.seq} className={`seek-flash seek-flash--${seekFlash.side}`} aria-hidden="true">
          {seekFlash.delta > 0 ? `+${seekFlash.delta}s` : `${seekFlash.delta}s`}
        </div>
      )}

      {isFullscreen && title && (
        <div className="ctl__top">
          <span className="ctl__top-title">{title}</span>
        </div>
      )}

      <div className="ctl__bar">
        <div
          ref={trackRef}
          className={"track" + (hasFrames ? " track--filmstrip" : "") + (scrub !== null ? " track--scrubbing" : "")}
          role="slider"
          aria-label={t.seekTimeline}
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(cur)}
          aria-valuetext={`${clock(cur)} / ${clock(total)}`}
          tabIndex={0}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") {
              e.preventDefault();
              skip(10);
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              skip(-10);
            }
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
              {(frameAt(shown) || poster) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={(frameAt(shown) || poster)!} alt="" draggable={false} />
              )}
              <span>{clock(shown * total)}</span>
            </div>
          )}
        </div>

        <div className="ctl__row">
          <button type="button" className="ctl__btn" onClick={togglePlay} aria-label={paused ? t.playVideo : t.pauseVideo} title={paused ? t.playVideo : t.pauseVideo}>
            {paused ? <PlayIcon size={20} /> : <PauseIcon size={20} />}
          </button>

          <button type="button" className="ctl__btn" onClick={() => skip(-10)} aria-label={t.rewind10} title={t.rewind10}>
            <SkipBackIcon size={20} />
          </button>

          <button type="button" className="ctl__btn" onClick={() => skip(10)} aria-label={t.forward10} title={t.forward10}>
            <SkipForwardIcon size={20} />
          </button>

          {onNext && (
            <button type="button" className="ctl__btn" onClick={onNext} aria-label={t.playNext} title={t.playNext}>
              <NextTrackIcon size={19} />
            </button>
          )}

          <div className="ctl__volume">
            <button type="button" className="ctl__btn" onClick={toggleMute} aria-label={muted ? t.unmute : t.mute} title={muted ? t.unmute : t.mute}>
              <VolumeIcon size={20} muted={muted} />
            </button>
            <input
              type="range"
              className="ctl__volume-slider"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label={t.volume}
              onChange={(e) => changeVolume(parseFloat(e.target.value))}
            />
          </div>

          <span className="ctl__time">
            <span>{clock(scrub !== null ? scrub * total : cur)}</span>
            <span className="ctl__time-sep">/</span>
            <span className="ctl__time-total">{clock(total)}</span>
          </span>

          <span className="ctl__spacer" />

          <button type="button" className="ctl__speed" onClick={cycleSpeed} aria-label={`${t.playbackSpeed} ${rate}×`} title={t.playbackSpeed}>
            {rate}×
          </button>

          {onToggleFit && (
            <button
              type="button"
              className={"ctl__btn" + (fitMode === "cover" ? " ctl__btn--active" : "")}
              onClick={onToggleFit}
              aria-label={t.aspectRatio}
              aria-pressed={fitMode === "cover"}
              title={`${fitMode === "cover" ? t.fill : t.fit} (Z)`}
            >
              <AspectIcon size={19} filled={fitMode === "cover"} />
            </button>
          )}

          {canPip && (
            <button type="button" className="ctl__btn ctl__btn--desktop" onClick={togglePip} aria-label={t.pip} title={t.pip}>
              <PipIcon size={19} />
            </button>
          )}

          {onToggleTheater && !isFullscreen && (
            <button
              type="button"
              className={"ctl__btn ctl__btn--desktop" + (theater ? " ctl__btn--active" : "")}
              onClick={onToggleTheater}
              aria-label={theater ? t.exitTheater : t.theater}
              aria-pressed={theater}
              title={theater ? t.exitTheater : t.theater}
            >
              <TheaterIcon size={19} active={theater} />
            </button>
          )}

          <button type="button" className="ctl__btn" onClick={fullscreen} aria-label={isFullscreen ? t.exitFullscreen : t.fullscreen} title={isFullscreen ? t.exitFullscreen : t.fullscreen}>
            <FullscreenIcon size={19} active={isFullscreen} />
          </button>
        </div>
      </div>
    </div>
  );
}
