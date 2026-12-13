"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { formatDuration, type Durations } from "../lib/durations";
import { readCachedFrames, type FrameSet } from "../lib/hlsFrames";
import { progressFraction, type ProgressMap } from "../lib/progress";
import type { Watched } from "../lib/watched";
import { FilmIcon } from "./Brand";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, EyeIcon, PlayIcon } from "./Icons";

interface Props {
  items: StreamItem[];
  token: string;
  durations?: Durations;
  watched?: Watched;
  progress?: ProgressMap;
  loading?: boolean;
  onPlay: (item: StreamItem) => void;
}

function formatAddedDate(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function NewVideoCard({
  item,
  token,
  duration,
  isWatched,
  resumeRatio,
  onPlay,
}: {
  item: StreamItem;
  token: string;
  duration?: number;
  isWatched: boolean;
  resumeRatio: number;
  onPlay: (item: StreamItem) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [frames, setFrames] = useState<FrameSet | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewMessage, setPreviewMessage] = useState("");
  const [frameIndex, setFrameIndex] = useState(0);
  const previewRequest = useRef(0);
  const title = item.title || `Stream ${item.id}`;
  const formattedDuration = formatDuration(duration);
  const formattedDate = formatAddedDate(item.created_at);

  useEffect(() => setImgFailed(false), [item.thumb]);

  useEffect(() => {
    if (!previewing || !frames || frames.frames.length < 2) return;
    const timer = setInterval(() => setFrameIndex((index) => (index + 1) % frames.frames.length), 850);
    return () => clearInterval(timer);
  }, [previewing, frames]);

  async function showPreview() {
    const request = ++previewRequest.current;
    setPreviewMessage("");
    const cached = frames ?? (await readCachedFrames(String(item.id)));
    if (request !== previewRequest.current) return;
    if (!cached?.frames.length) {
      setPreviewing(false);
      setPreviewMessage("Play once to enable scene preview.");
      return;
    }
    setFrames(cached);
    setFrameIndex(0);
    setPreviewing(true);
  }

  function hidePreview() {
    previewRequest.current++;
    setPreviewing(false);
    setPreviewMessage("");
  }

  function handlePointerEnter(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse") void showPreview();
  }

  function handlePointerLeave(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse") hidePreview();
  }

  const src = item.thumb && !imgFailed ? withToken(item.thumb, token) : null;

  return (
    <article className="rail-card" role="listitem" onPointerEnter={handlePointerEnter} onPointerLeave={handlePointerLeave}>
      <button
        type="button"
        className="rail-card__select"
        aria-label={`Play ${title}`}
        onClick={() => onPlay(item)}
        onFocus={() => void showPreview()}
        onBlur={hidePreview}
      >
        <span className="media-stage">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="media-stage__img"
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <span className="media-stage__placeholder">
              <FilmIcon size={28} />
            </span>
          )}
          {previewing && frames?.frames.length ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="media-stage__frame" src={frames.frames[frameIndex]} alt="" />
          ) : null}
          <span className="media-stage__badges">
            {item.label && <span className="pill-badge pill-badge--accent">{item.label}</span>}
            {item.resolution && <span className="pill-badge">{item.resolution}</span>}
          </span>
          {formattedDuration && <span className="duration duration--overlay">{formattedDuration}</span>}
          <span className="media-stage__play" aria-hidden="true">
            <PlayIcon size={20} />
          </span>
          {resumeRatio > 0 ? (
            <span className="media-stage__progress" aria-hidden="true">
              <span style={{ width: `${Math.round(resumeRatio * 100)}%` }} />
            </span>
          ) : isWatched ? (
            <span className="media-stage__watched-bar" aria-hidden="true" />
          ) : null}
        </span>

        <span className="rail-card__body">
          <span className="rail-card__title">{title}</span>
          <span className="rail-card__meta">
            {formattedDate || "Recently added"}
            {isWatched ? " · Watched" : ""}
          </span>
        </span>
      </button>

      <button
        type="button"
        className={"preview-toggle" + (previewing ? " preview-toggle--active" : "")}
        aria-label={`${previewing ? "Stop" : "Show"} preview for ${title}`}
        aria-pressed={previewing}
        onClick={() => (previewing ? hidePreview() : void showPreview())}
      >
        {previewing ? <CloseIcon size={13} /> : <EyeIcon size={13} />}
        <span>{previewing ? "Stop" : "Preview"}</span>
      </button>

      {previewMessage && (
        <span className="card-toast" role="status">
          {previewMessage}
        </span>
      )}
    </article>
  );
}

export default function NewVideos({ items, token, durations = {}, watched = {}, progress = {}, loading = false, onPlay }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const latest = useMemo(
    () =>
      [...items]
        .sort((a, b) => {
          const dateA = Date.parse(a.created_at || "");
          const dateB = Date.parse(b.created_at || "");
          return (Number.isFinite(dateB) ? dateB : 0) - (Number.isFinite(dateA) ? dateA : 0);
        })
        .slice(0, 10),
    [items]
  );

  if (loading) {
    return (
      <section className="rail-section rail-section--loading" id="recent" aria-labelledby="new-videos-title" aria-busy="true">
        <div className="section-head">
          <div>
            <p className="eyebrow eyebrow--accent">Just added</p>
            <h2 className="section-title" id="new-videos-title">Recently Added</h2>
          </div>
        </div>
        <div className="rail-track" role="list" aria-label="Loading recently added videos">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="rail-skeleton" role="listitem">
              <span className="skeleton-box rail-skeleton__poster" />
              <span className="skeleton-box rail-skeleton__line" />
              <span className="skeleton-box rail-skeleton__line rail-skeleton__line--short" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (latest.length === 0) return null;

  const scroll = (direction: -1 | 1) => {
    trackRef.current?.scrollBy({ left: direction * trackRef.current.clientWidth * 0.78, behavior: "smooth" });
  };

  return (
    <section className="rail-section" id="recent" aria-labelledby="new-videos-title">
      <div className="section-head">
        <div>
          <p className="eyebrow eyebrow--accent">Fresh arrivals</p>
          <h2 className="section-title" id="new-videos-title">Recently Added</h2>
        </div>
        {latest.length > 2 && (
          <div className="rail-controls">
            <button type="button" className="icon-circle" aria-label="Scroll to previous new videos" onClick={() => scroll(-1)}>
              <ChevronLeftIcon size={18} />
            </button>
            <button type="button" className="icon-circle" aria-label="Scroll to more new videos" onClick={() => scroll(1)}>
              <ChevronRightIcon size={18} />
            </button>
          </div>
        )}
      </div>
      <div className="rail-track" ref={trackRef} role="list" aria-label="Recently added videos">
        {latest.map((item) => {
          const id = String(item.id);
          return (
            <NewVideoCard
              key={id}
              item={item}
              token={token}
              duration={item.duration ?? durations[id]}
              isWatched={Boolean(watched[id])}
              resumeRatio={progressFraction(progress[id])}
              onPlay={onPlay}
            />
          );
        })}
      </div>
    </section>
  );
}
