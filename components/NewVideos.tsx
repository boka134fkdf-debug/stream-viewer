"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { formatDuration, type Durations } from "../lib/durations";
import type { Favorites } from "../lib/favorites";
import { progressFraction, type ProgressMap } from "../lib/progress";
import type { Watched } from "../lib/watched";
import { useCardPreviewGesture } from "../hooks/useCardPreviewGesture";
import { FilmIcon } from "./Brand";
import CardLivePreview from "./CardLivePreview";
import { BookmarkIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, EyeIcon, PlayIcon, TrashIcon } from "./Icons";

interface Props {
  items: StreamItem[];
  token: string;
  durations?: Durations;
  watched?: Watched;
  progress?: ProgressMap;
  favorites?: Favorites;
  loading?: boolean;
  onPlay: (item: StreamItem) => void;
  onToggleFavorite?: (id: string) => void;
  onDelete?: (item: StreamItem) => void;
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
  isSaved,
  onPlay,
  onToggleFavorite,
  onDelete,
}: {
  item: StreamItem;
  token: string;
  duration?: number;
  isWatched: boolean;
  resumeRatio: number;
  isSaved: boolean;
  onPlay: (item: StreamItem) => void;
  onToggleFavorite?: (id: string) => void;
  onDelete?: (item: StreamItem) => void;
}) {
  const id = String(item.id);
  const cardRef = useRef<HTMLElement>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const {
    previewing,
    holding,
    note,
    startPreview,
    stopPreview,
    shouldIgnoreClick,
    handleUnavailable,
    gestureProps,
  } = useCardPreviewGesture(`recent-${id}`, cardRef);

  const title = item.title || `Stream ${item.id}`;
  const formattedDuration = formatDuration(duration);
  const formattedDate = formatAddedDate(item.created_at);

  useEffect(() => setImgFailed(false), [item.thumb]);
  const src = item.thumb && !imgFailed ? withToken(item.thumb, token) : null;

  return (
    <article
      ref={cardRef}
      className={"rail-card" + (holding ? " card--holding" : "") + (previewing ? " card--previewing" : "")}
      role="listitem"
      {...gestureProps}
    >
      <button
        type="button"
        className="rail-card__select"
        aria-label={`Play ${title}`}
        onClick={() => {
          if (shouldIgnoreClick()) return;
          stopPreview();
          onPlay(item);
        }}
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

          {previewing && (
            <CardLivePreview item={item} token={token} durationHint={duration} onUnavailable={handleUnavailable} />
          )}

          {!previewing && (
            <span className="media-stage__badges">
              {item.label && <span className="pill-badge pill-badge--accent">{item.label}</span>}
              {item.resolution && <span className="pill-badge">{item.resolution}</span>}
            </span>
          )}
          {!previewing && formattedDuration && <span className="duration duration--overlay">{formattedDuration}</span>}
          {!previewing && (
            <span className="media-stage__play" aria-hidden="true">
              <PlayIcon size={20} />
            </span>
          )}
          {!previewing &&
            (resumeRatio > 0 ? (
              <span className="media-stage__progress" aria-hidden="true">
                <span style={{ width: `${Math.round(resumeRatio * 100)}%` }} />
              </span>
            ) : isWatched ? (
              <span className="media-stage__watched-bar" aria-hidden="true" />
            ) : null)}
        </span>

        <span className="rail-card__body">
          <span className="rail-card__title">{title}</span>
          <span className="rail-card__meta">
            {formattedDate || "Recently added"}
            {isWatched ? " · Watched" : ""}
          </span>
        </span>
      </button>

      <div className="card-actions" data-card-action="group">
        {onDelete && (
          <button
            type="button"
            data-card-action="delete"
            className="card-icon-btn card-icon-btn--danger"
            aria-label={`Delete ${title}`}
            title={`Delete ${title}`}
            onClick={() => onDelete(item)}
          >
            <TrashIcon size={13} />
          </button>
        )}
        {onToggleFavorite && (
          <button
            type="button"
            data-card-action="favorite"
            className={"card-icon-btn" + (isSaved ? " card-icon-btn--saved" : "")}
            aria-label={isSaved ? `Remove ${title} from My List` : `Save ${title} to My List`}
            aria-pressed={isSaved}
            onClick={() => onToggleFavorite(id)}
          >
            <BookmarkIcon size={13} filled={isSaved} />
          </button>
        )}
        <button
          type="button"
          data-card-action="preview"
          className={"preview-toggle" + (previewing ? " preview-toggle--active" : "")}
          aria-label={`${previewing ? "Stop" : "Play"} live preview for ${title}`}
          aria-pressed={previewing}
          onClick={() => (previewing ? stopPreview() : startPreview())}
        >
          {previewing ? <CloseIcon size={13} /> : <EyeIcon size={13} />}
          <span>{previewing ? "Stop" : "Preview"}</span>
        </button>
      </div>

      {note && (
        <span className="card-toast" role="status">
          {note}
        </span>
      )}
    </article>
  );
}

export default function NewVideos({
  items,
  token,
  durations = {},
  watched = {},
  progress = {},
  favorites = {},
  loading = false,
  onPlay,
  onToggleFavorite,
  onDelete,
}: Props) {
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
              isSaved={Boolean(favorites[id])}
              onPlay={onPlay}
              onToggleFavorite={onToggleFavorite}
              onDelete={onDelete}
            />
          );
        })}
      </div>
    </section>
  );
}
