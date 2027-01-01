"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { daysLeft, type Watched } from "../lib/watched";
import { formatDuration, type Durations } from "../lib/durations";
import type { Favorites } from "../lib/favorites";
import { formatLocalizedDate, useI18n } from "../lib/i18n";
import { progressFraction, type ProgressMap } from "../lib/progress";
import { useCardPreviewGesture } from "../hooks/useCardPreviewGesture";
import { FilmIcon } from "./Brand";
import CardLivePreview from "./CardLivePreview";
import { BookmarkIcon, CheckIcon, CloseIcon, EyeIcon, PlayIcon, RefreshIcon, SearchIcon, TrashIcon } from "./Icons";

export type ListState = "loading" | "ready" | "error";
type SortOrder = "default" | "newest" | "title";
const PAGE_SIZE = 12;

function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const StreamCard = memo(function StreamCard({
  item,
  n,
  active,
  token,
  watchedUntil,
  seconds,
  resumeRatio,
  isSaved,
  onSelect,
  onToggleFavorite,
  onDelete,
}: {
  item: StreamItem;
  n: number;
  active: boolean;
  token: string;
  watchedUntil?: number;
  seconds?: number;
  resumeRatio: number;
  isSaved: boolean;
  onSelect: (item: StreamItem) => void;
  onToggleFavorite?: (id: string) => void;
  onDelete?: (item: StreamItem) => void;
}) {
  const { lang, t } = useI18n();
  const id = String(item.id);
  const cardRef = useRef<HTMLLIElement>(null);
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
  } = useCardPreviewGesture(`catalog-${id}`, cardRef);

  useEffect(() => setImgFailed(false), [item.thumb]);
  const src = item.thumb && !imgFailed ? withToken(item.thumb, token) : null;

  const title = item.title || item.resolution || "Untitled stream";
  const formattedDuration = formatDuration(seconds);

  return (
    <li
      ref={cardRef}
      className={
        "stream-card" +
        (active ? " stream-card--active" : "") +
        (holding ? " card--holding" : "") +
        (previewing ? " card--previewing" : "")
      }
      {...gestureProps}
    >
      <button
        type="button"
        className="stream-card__select"
        aria-current={active ? "true" : undefined}
        onClick={() => {
          if (shouldIgnoreClick()) return;
          stopPreview();
          onSelect(item);
        }}
      >
        <span className="media-stage" aria-hidden="true">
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
            <CardLivePreview item={item} token={token} durationHint={seconds} onUnavailable={handleUnavailable} />
          )}

          {!previewing && (
            <span className="media-stage__badges">
              <span className="pill-badge">#{n}</span>
              {item.label && <span className="pill-badge pill-badge--accent">{item.label}</span>}
            </span>
          )}

          {!previewing && formattedDuration && <span className="duration duration--overlay">{formattedDuration}</span>}

          {!previewing && (
            <span className="media-stage__play">
              <PlayIcon size={20} />
            </span>
          )}

          {!previewing &&
            (resumeRatio > 0 ? (
              <span className="media-stage__progress">
                <span style={{ width: `${Math.round(resumeRatio * 100)}%` }} />
              </span>
            ) : watchedUntil ? (
              <span className="media-stage__watched-bar" />
            ) : null)}
        </span>

        <span className="stream-card__body">
          <span className="stream-card__title">{title}</span>
          <span className="stream-card__footer">
            <span className="stream-card__meta">
              {[item.title && item.resolution ? item.resolution : "", item.created_at ? formatLocalizedDate(item.created_at, lang) : item.status || ""]
                .filter(Boolean)
                .join(" · ") || t.readyToStream}
            </span>
            {watchedUntil && (
              <span className="watched-pill" title={`Watched mark expires in ${daysLeft(watchedUntil)} day(s)`}>
                <CheckIcon size={11} />
                <span>{t.watched}</span>
              </span>
            )}
          </span>
        </span>
      </button>

      <div className="card-actions" data-card-action="group">
        {onDelete && (
          <button
            type="button"
            data-card-action="delete"
            className="card-icon-btn card-icon-btn--danger"
            aria-label={`${t.deleteBtn} ${title}`}
            title={t.deleteBtn}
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
            aria-label={isSaved ? t.removeFromMyList : t.saveToMyList}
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
          aria-label={previewing ? t.stopLivePreview : t.playLivePreview}
          aria-pressed={previewing}
          onClick={() => (previewing ? stopPreview() : startPreview())}
        >
          {previewing ? <CloseIcon size={13} /> : <EyeIcon size={13} />}
          <span>{previewing ? t.stop : t.preview}</span>
        </button>
      </div>

      {note && (
        <span className="card-toast" role="status">
          {note}
        </span>
      )}
    </li>
  );
});

interface Props {
  items: StreamItem[];
  listState: ListState;
  listError: string;
  activeId: string | null;
  token: string;
  watched: Watched;
  durations: Durations;
  progress?: ProgressMap;
  favorites?: Favorites;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onSelect: (item: StreamItem) => void;
  onToggleFavorite?: (id: string) => void;
  onDelete?: (item: StreamItem) => void;
  onReload: () => void;
}

export default function StreamList({
  items,
  listState,
  listError,
  activeId,
  token,
  watched,
  durations,
  progress = {},
  favorites = {},
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onSelect,
  onToggleFavorite,
  onDelete,
  onReload,
}: Props) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState("all");
  const [hideWatched, setHideWatched] = useState(false);
  const [onlySaved, setOnlySaved] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("default");
  const [page, setPage] = useState(1);
  const deferredQuery = useDeferredValue(query);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const indexed = useMemo(() => items.map((item, i) => ({ item, n: i + 1 })), [items]);
  const labels = useMemo(() => Array.from(new Set(items.map((i) => i.label || "N/A"))), [items]);
  const hasWatched = useMemo(() => Object.keys(watched).length > 0, [watched]);
  const savedCount = useMemo(
    () => items.reduce((acc, item) => acc + (favorites[String(item.id)] ? 1 : 0), 0),
    [items, favorites]
  );

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const filtered = indexed.filter(({ item }) => {
      const id = String(item.id);
      if (label !== "all" && (item.label || "N/A") !== label) return false;
      if (hideWatched && watched[id]) return false;
      if (onlySaved && !favorites[id]) return false;
      if (!q) return true;
      return `${item.title ?? ""} ${item.id} ${item.label ?? ""} ${item.resolution ?? ""} ${item.status ?? ""}`.toLowerCase().includes(q);
    });

    if (sortOrder === "newest") {
      return [...filtered].sort((a, b) => {
        const da = Date.parse(a.item.created_at || "");
        const db = Date.parse(b.item.created_at || "");
        return (Number.isFinite(db) ? db : 0) - (Number.isFinite(da) ? da : 0);
      });
    }
    if (sortOrder === "title") {
      return [...filtered].sort((a, b) => (a.item.title || "").localeCompare(b.item.title || ""));
    }
    return filtered;
  }, [indexed, deferredQuery, label, hideWatched, onlySaved, watched, favorites, sortOrder]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageItems = visible.slice(0, currentPage * PAGE_SIZE);

  useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
  }, [page, currentPage]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    if (currentPage >= pageCount && !(hasMore && !loadingMore && onLoadMore)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (currentPage < pageCount) {
          setPage((current) => Math.min(current + 1, pageCount));
        } else if (hasMore && !loadingMore && onLoadMore) {
          onLoadMore();
        }
      },
      { rootMargin: "320px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [currentPage, pageCount, hasMore, loadingMore, onLoadMore]);

  const activeFilterCount = (label !== "all" ? 1 : 0) + (hideWatched ? 1 : 0) + (onlySaved ? 1 : 0) + (query.trim() ? 1 : 0);

  return (
    <section className="catalog" id="streams" aria-labelledby="catalog-title">
      <div className="section-head catalog__head">
        <div className="catalog__heading">
          <p className="eyebrow">{t.holdPreviewHint}</p>
          <div className="catalog__title-row">
            <h2 className="section-title" id="catalog-title">{t.library}</h2>
            {listState === "ready" && (
              <span className="count-pill">
                {visible.length}
                {visible.length !== items.length ? ` ${t.ofCount} ${items.length}` : ""}
              </span>
            )}
          </div>
        </div>

        <label className="sort-control">
          <span className="sort-control__label">{t.sort}</span>
          <select
            className="sort-select"
            value={sortOrder}
            aria-label={t.sort}
            onChange={(e) => {
              setSortOrder(e.target.value as SortOrder);
              setPage(1);
            }}
          >
            <option value="default">{t.sortDefault}</option>
            <option value="newest">{t.sortNewest}</option>
            <option value="title">{t.sortTitle}</option>
          </select>
        </label>
      </div>

      <div className="catalog__tools">
        <div className="search-field">
          <span className="search-field__icon" aria-hidden="true">
            <SearchIcon size={17} />
          </span>
          <input
            id="stream-search"
            className="input search-field__input"
            type="search"
            placeholder={t.searchCatalogPlaceholder}
            aria-label={t.searchStreamsLabel}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
          {query ? (
            <button
              type="button"
              className="search-field__clear"
              aria-label={t.clearSearch}
              onClick={() => {
                setQuery("");
                setPage(1);
              }}
            >
              <CloseIcon size={15} />
            </button>
          ) : (
            <kbd className="search-field__kbd" aria-hidden="true">/</kbd>
          )}
        </div>

        {(labels.length > 1 || hasWatched || savedCount > 0) && (
          <div className="chips" role="group" aria-label={t.library}>
            {labels.length > 1 &&
              ["all", ...labels].map((l) => (
                <button
                  key={l}
                  type="button"
                  className={"chip" + (label === l ? " chip--on" : "")}
                  aria-pressed={label === l}
                  onClick={() => {
                    setLabel(l);
                    setPage(1);
                  }}
                >
                  {l === "all" ? t.allQualities : l}
                </button>
              ))}
            {savedCount > 0 && (
              <button
                type="button"
                className={"chip" + (onlySaved ? " chip--on" : "")}
                aria-pressed={onlySaved}
                onClick={() => {
                  setOnlySaved((prev) => !prev);
                  setPage(1);
                }}
              >
                <BookmarkIcon size={12} filled={onlySaved} />
                <span>{t.myList} ({savedCount})</span>
              </button>
            )}
            {hasWatched && (
              <button
                type="button"
                className={"chip" + (hideWatched ? " chip--on" : "")}
                aria-pressed={hideWatched}
                onClick={() => {
                  setHideWatched((prev) => !prev);
                  setPage(1);
                }}
              >
                {t.unwatchedOnly}
              </button>
            )}
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="chip chip--reset"
                onClick={() => {
                  setQuery("");
                  setLabel("all");
                  setHideWatched(false);
                  setOnlySaved(false);
                  setPage(1);
                }}
              >
                {t.reset}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="catalog__body">
        {listState === "loading" && (
          <ul className="stream-cards" aria-busy="true" aria-label={t.preparingLibrary}>
            {Array.from({ length: PAGE_SIZE }, (_, i) => (
              <li key={i} className="stream-skeleton">
                <span className="skeleton-box stream-skeleton__poster" />
                <div className="stream-skeleton__body">
                  <span className="skeleton-box stream-skeleton__line" />
                  <span className="skeleton-box stream-skeleton__line stream-skeleton__line--short" />
                </div>
              </li>
            ))}
          </ul>
        )}

        {listState === "error" && (
          <div className="empty-state" role="alert">
            <p className="empty-state__title">{t.loadErrorTitle}</p>
            <p className="muted">{listError}</p>
            <button type="button" className="btn btn--primary" onClick={onReload}>
              <RefreshIcon size={16} />
              <span>{t.retry}</span>
            </button>
          </div>
        )}

        {listState === "ready" && visible.length === 0 && (
          <div className="empty-state">
            <p className="empty-state__title">{items.length === 0 ? t.emptyLibrary : t.noMatchingStreams}</p>
            <p className="muted">
              {items.length === 0 ? t.emptyLibraryHint : t.noMatchingHint}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setQuery("");
                  setLabel("all");
                  setHideWatched(false);
                  setOnlySaved(false);
                  setPage(1);
                }}
              >
                {t.clearFilters}
              </button>
            )}
          </div>
        )}

        {listState === "ready" && visible.length > 0 && (
          <div className="list__results">
            <ul className="stream-cards">
              {pageItems.map(({ item, n }) => {
                const id = String(item.id);
                return (
                  <StreamCard
                    key={id}
                    item={item}
                    n={n}
                    active={activeId === id}
                    token={token}
                    watchedUntil={watched[id]}
                    seconds={item.duration ?? durations[id]}
                    resumeRatio={progressFraction(progress[id])}
                    isSaved={Boolean(favorites[id])}
                    onSelect={onSelect}
                    onToggleFavorite={onToggleFavorite}
                    onDelete={onDelete}
                  />
                );
              })}
            </ul>
            {(currentPage < pageCount || hasMore) && (
              <div ref={sentinelRef} className="list__sentinel" role="status" aria-label={t.loadingMore} />
            )}
            {hasMore && onLoadMore && (
              <div className="list__more">
                <button type="button" className="btn" disabled={loadingMore} onClick={onLoadMore}>
                  {loadingMore && <span className="spinner spinner--sm" aria-hidden="true" />}
                  <span>{loadingMore ? t.loadingMore : t.loadMore}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
