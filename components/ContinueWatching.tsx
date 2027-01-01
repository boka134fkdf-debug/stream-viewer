"use client";

import { useMemo, useRef } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { formatDuration } from "../lib/durations";
import { useI18n } from "../lib/i18n";
import { progressFraction, type ProgressMap } from "../lib/progress";
import { FilmIcon } from "./Brand";
import CardLivePreview from "./CardLivePreview";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, PlayIcon } from "./Icons";
import { useCardPreviewGesture } from "../hooks/useCardPreviewGesture";

interface Props {
  items: StreamItem[];
  token: string;
  progress: ProgressMap;
  onPlay: (item: StreamItem) => void;
  onDismiss: (id: string) => void;
}

function ContinueCard({
  item,
  token,
  time,
  duration,
  ratio,
  onPlay,
  onDismiss,
}: {
  item: StreamItem;
  token: string;
  time: number;
  duration: number;
  ratio: number;
  onPlay: (item: StreamItem) => void;
  onDismiss: (id: string) => void;
}) {
  const { t } = useI18n();
  const id = String(item.id);
  const cardRef = useRef<HTMLElement>(null);
  const { previewing, holding, shouldIgnoreClick, handleUnavailable, gestureProps } = useCardPreviewGesture(
    `continue-${id}`,
    cardRef
  );

  const title = item.title || `Stream ${id}`;
  const remaining = Math.max(0, duration - time);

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
        aria-label={`${t.resume} ${title} ${formatDuration(time)}`}
        onClick={() => {
          if (shouldIgnoreClick()) return;
          onPlay(item);
        }}
      >
        <span className="media-stage">
          {item.thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="media-stage__img" src={withToken(item.thumb, token)} alt="" loading="lazy" decoding="async" />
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
              <span className="pill-badge pill-badge--accent">{t.resume} {formatDuration(time)}</span>
            </span>
          )}
          {!previewing && remaining > 0 && (
            <span className="duration duration--overlay">{formatDuration(remaining)} {t.timeLeft}</span>
          )}
          {!previewing && (
            <span className="media-stage__play" aria-hidden="true">
              <PlayIcon size={20} />
            </span>
          )}
          <span className="media-stage__progress" aria-hidden="true">
            <span style={{ width: `${Math.round(ratio * 100)}%` }} />
          </span>
        </span>

        <span className="rail-card__body">
          <span className="rail-card__title">{title}</span>
          <span className="rail-card__meta">
            {Math.round(ratio * 100)}% {t.watchedPct} · {item.label || item.resolution || t.streamFallback}
          </span>
        </span>
      </button>

      <button
        type="button"
        data-card-action="dismiss"
        className="card-corner-btn"
        aria-label={t.removeFromContinue}
        title={t.removeFromContinue}
        onClick={() => onDismiss(id)}
      >
        <CloseIcon size={13} />
      </button>
    </article>
  );
}

export default function ContinueWatching({ items, token, progress, onPlay, onDismiss }: Props) {
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(() => {
    const byId = new Map(items.map((it) => [String(it.id), it]));
    return Object.entries(progress)
      .map(([id, entry]) => ({ item: byId.get(id), entry }))
      .filter((x): x is { item: StreamItem; entry: ProgressMap[string] } => Boolean(x.item))
      .sort((a, b) => b.entry.at - a.entry.at)
      .slice(0, 10);
  }, [items, progress]);

  if (entries.length === 0) return null;

  const scroll = (dir: -1 | 1) => {
    trackRef.current?.scrollBy({ left: dir * trackRef.current.clientWidth * 0.78, behavior: "smooth" });
  };

  return (
    <section className="rail-section" id="continue" aria-labelledby="continue-title">
      <div className="section-head">
        <div>
          <h2 className="section-title" id="continue-title">{t.continueWatching}</h2>
        </div>
        {entries.length > 2 && (
          <div className="rail-controls">
            <button type="button" className="icon-circle" aria-label={t.scrollPrev} onClick={() => scroll(-1)}>
              <ChevronLeftIcon size={18} />
            </button>
            <button type="button" className="icon-circle" aria-label={t.scrollNext} onClick={() => scroll(1)}>
              <ChevronRightIcon size={18} />
            </button>
          </div>
        )}
      </div>

      <div className="rail-track" ref={trackRef} role="list" aria-label={t.continueWatching}>
        {entries.map(({ item, entry }) => (
          <ContinueCard
            key={String(item.id)}
            item={item}
            token={token}
            time={entry.time}
            duration={entry.duration}
            ratio={progressFraction(entry)}
            onPlay={onPlay}
            onDismiss={onDismiss}
          />
        ))}
      </div>
    </section>
  );
}
