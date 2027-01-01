"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDuration, type Durations } from "../lib/durations";
import { withToken, type StreamItem } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { Watched } from "../lib/watched";
import { FilmIcon } from "./Brand";
import { CheckIcon, CloseIcon, PlayIcon, SearchIcon } from "./Icons";

interface Props {
  items: StreamItem[];
  currentId: string | null;
  token: string;
  durations: Durations;
  watched: Watched;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onSelect: (item: StreamItem) => void;
}

export default function PlayerPlaylist({
  items,
  currentId,
  token,
  durations,
  watched,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onSelect,
}: Props) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const currentRef = useRef<HTMLButtonElement | null>(null);

  const currentIndex = currentId ? items.findIndex((item) => String(item.id) === currentId) : -1;
  const next = currentIndex >= 0 ? items[currentIndex + 1] : undefined;

  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [currentId]);

  const filteredItems = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const mapped = items.map((item, index) => ({ item, index }));
    if (!q) return mapped;
    return mapped.filter(({ item }) => `${item.title ?? ""} ${item.label ?? ""} ${item.resolution ?? ""} ${item.id}`.toLowerCase().includes(q));
  }, [items, filter]);

  const nextDuration = next ? formatDuration(next.duration ?? durations[String(next.id)]) : "";

  return (
    <aside className="playlist" aria-label={t.upNext}>
      <div className="playlist__head">
        <div>
          <h2>{t.upNext}</h2>
        </div>
        <span className="count-pill">
          {currentIndex >= 0 ? `${currentIndex + 1} / ${items.length}` : `${items.length}`}
        </span>
      </div>

      {next && (
        <div className="playlist__upnext">
          <button type="button" className="upnext-card" onClick={() => onSelect(next)}>
            <span className="upnext-card__thumb">
              {next.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={withToken(next.thumb, token)} alt="" loading="lazy" decoding="async" />
              ) : (
                <FilmIcon size={20} />
              )}
              <span className="upnext-card__play" aria-hidden="true">
                <PlayIcon size={16} />
              </span>
              {nextDuration && <span className="duration duration--mini">{nextDuration}</span>}
            </span>
            <span className="upnext-card__info">
              <span className="upnext-card__tag">{t.playNext}</span>
              <span className="upnext-card__title">{next.title || `${t.streamFallback} ${currentIndex + 2}`}</span>
              <span className="upnext-card__meta">{next.resolution || next.label || t.streamFallback}</span>
            </span>
          </button>
        </div>
      )}

      {items.length > 8 && (
        <div className="playlist__search">
          <span className="playlist__search-icon" aria-hidden="true">
            <SearchIcon size={14} />
          </span>
          <input
            type="search"
            className="playlist__search-input"
            placeholder={t.filterQueue}
            aria-label={t.filterQueue}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {filter && (
            <button type="button" className="playlist__search-clear" aria-label={t.clearSearch} onClick={() => setFilter("")}>
              <CloseIcon size={13} />
            </button>
          )}
        </div>
      )}

      {filteredItems.length === 0 ? (
        <p className="playlist__empty">{items.length === 0 ? t.queueEmpty : t.queueNoMatch}</p>
      ) : (
        <ol className="playlist__items">
          {filteredItems.map(({ item, index }) => {
            const id = String(item.id);
            const isCurrent = id === currentId;
            const isUpNext = currentIndex >= 0 && index === currentIndex + 1;
            const title = item.title || `Stream ${index + 1}`;
            const duration = formatDuration(item.duration ?? durations[id]);
            const isWatched = Boolean(watched[id]);

            return (
              <li key={id}>
                <button
                  ref={isCurrent ? currentRef : undefined}
                  type="button"
                  className={"playlist__item" + (isCurrent ? " playlist__item--current" : "")}
                  aria-current={isCurrent ? "true" : undefined}
                  onClick={() => onSelect(item)}
                >
                  <span className="playlist__thumb">
                    {item.thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={withToken(item.thumb, token)} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <FilmIcon size={18} />
                    )}
                    {isCurrent && (
                      <span className="playlist__playing" aria-hidden="true">
                        <span className="eq-bars">
                          <i />
                          <i />
                          <i />
                        </span>
                      </span>
                    )}
                    {duration && <span className="duration duration--mini">{duration}</span>}
                  </span>

                  <span className="playlist__details">
                    <span className="playlist__topline">
                      <span className={"playlist__label" + (isCurrent ? " playlist__label--now" : "")}>
                        {isCurrent ? t.nowPlaying : isUpNext ? t.upNext : `#${index + 1}`}
                      </span>
                      {isWatched && !isCurrent && (
                        <span className="playlist__watched" aria-label={t.watched}>
                          <CheckIcon size={11} />
                        </span>
                      )}
                    </span>
                    <span className="playlist__title">{title}</span>
                    <span className="playlist__meta">
                      {[item.label, item.resolution].filter(Boolean).join(" · ") || t.streamFallback}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {hasMore && onLoadMore && (
            <li className="playlist__more-row">
              <button
                type="button"
                className="btn btn--ghost btn--sm btn--full playlist__more"
                disabled={loadingMore}
                onClick={onLoadMore}
              >
                {loadingMore && <span className="spinner spinner--sm" aria-hidden="true" />}
                <span>{loadingMore ? t.loadingMore : t.loadMore}</span>
              </button>
            </li>
          )}
        </ol>
      )}
    </aside>
  );
}
