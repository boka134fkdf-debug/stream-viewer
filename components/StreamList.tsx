"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { daysLeft, type Watched } from "../lib/watched";
import { formatDuration, type Durations } from "../lib/durations";
import { readCachedFrames, type FrameSet } from "../lib/hlsFrames";
import { progressFraction, type ProgressMap } from "../lib/progress";
import { FilmIcon } from "./Brand";
import { CheckIcon, CloseIcon, EyeIcon, PlayIcon, RefreshIcon, SearchIcon } from "./Icons";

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
  onSelect,
}: {
  item: StreamItem;
  n: number;
  active: boolean;
  token: string;
  watchedUntil?: number;
  seconds?: number;
  resumeRatio: number;
  onSelect: (item: StreamItem) => void;
}) {
  const id = String(item.id);
  const [imgFailed, setImgFailed] = useState(false);
  const [frames, setFrames] = useState<FrameSet | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewMessage, setPreviewMessage] = useState("");
  const [frameIndex, setFrameIndex] = useState(0);
  const previewRequest = useRef(0);

  useEffect(() => setImgFailed(false), [item.thumb]);
  const src = item.thumb && !imgFailed ? withToken(item.thumb, token) : null;

  useEffect(() => {
    if (!previewing || !frames || frames.frames.length < 2) return;
    const timer = setInterval(() => setFrameIndex((index) => (index + 1) % frames.frames.length), 850);
    return () => clearInterval(timer);
  }, [previewing, frames]);

  async function showPreview() {
    const request = ++previewRequest.current;
    setPreviewMessage("");
    const cached = frames ?? (await readCachedFrames(id));
    if (request !== previewRequest.current) return;
    if (!cached?.frames.length) {
      setPreviewing(false);
      setPreviewMessage("Play once to generate scene preview.");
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

  const title = item.title || item.resolution || "Untitled stream";
  const formattedDuration = formatDuration(seconds);

  return (
    <li
      className={"stream-card" + (active ? " stream-card--active" : "")}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <button
        type="button"
        className="stream-card__select"
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(item)}
        onFocus={() => void showPreview()}
        onBlur={hidePreview}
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
          {previewing && frames?.frames.length ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="media-stage__frame" src={frames.frames[frameIndex]} alt="" />
          ) : null}

          <span className="media-stage__badges">
            <span className="pill-badge">#{n}</span>
            {item.label && <span className="pill-badge pill-badge--accent">{item.label}</span>}
          </span>

          {formattedDuration && <span className="duration duration--overlay">{formattedDuration}</span>}

          <span className="media-stage__play">
            <PlayIcon size={20} />
          </span>

          {resumeRatio > 0 ? (
            <span className="media-stage__progress">
              <span style={{ width: `${Math.round(resumeRatio * 100)}%` }} />
            </span>
          ) : watchedUntil ? (
            <span className="media-stage__watched-bar" />
          ) : null}
        </span>

        <span className="stream-card__body">
          <span className="stream-card__title">{title}</span>
          <span className="stream-card__footer">
            <span className="stream-card__meta">
              {[item.title && item.resolution ? item.resolution : "", item.created_at ? formatDate(item.created_at) : item.status || ""]
                .filter(Boolean)
                .join(" · ") || "Ready to stream"}
            </span>
            {watchedUntil && (
              <span className="watched-pill" title={`Watched mark expires in ${daysLeft(watchedUntil)} day(s)`}>
                <CheckIcon size={11} />
                <span>Watched</span>
              </span>
            )}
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
  onSelect: (item: StreamItem) => void;
  onReload: () => void;
}

export default function StreamList({ items, listState, listError, activeId, token, watched, durations, progress = {}, onSelect, onReload }: Props) {
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState("all");
  const [hideWatched, setHideWatched] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("default");
  const [page, setPage] = useState(1);
  const deferredQuery = useDeferredValue(query);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const indexed = useMemo(() => items.map((item, i) => ({ item, n: i + 1 })), [items]);
  const labels = useMemo(() => Array.from(new Set(items.map((i) => i.label || "N/A"))), [items]);
  const hasWatched = useMemo(() => Object.keys(watched).length > 0, [watched]);

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const filtered = indexed.filter(({ item }) => {
      if (label !== "all" && (item.label || "N/A") !== label) return false;
      if (hideWatched && watched[String(item.id)]) return false;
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
  }, [indexed, deferredQuery, label, hideWatched, watched, sortOrder]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageItems = visible.slice(0, currentPage * PAGE_SIZE);

  useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
  }, [page, currentPage]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || currentPage >= pageCount) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPage((current) => Math.min(current + 1, pageCount));
        }
      },
      { rootMargin: "320px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [currentPage, pageCount]);

  const activeFilterCount = (label !== "all" ? 1 : 0) + (hideWatched ? 1 : 0) + (query.trim() ? 1 : 0);

  return (
    <section className="catalog" id="streams" aria-labelledby="catalog-title">
      <div className="section-head catalog__head">
        <div className="catalog__heading">
          <p className="eyebrow eyebrow--accent">Full library</p>
          <div className="catalog__title-row">
            <h2 className="section-title" id="catalog-title">All Streams</h2>
            {listState === "ready" && (
              <span className="count-pill">
                {visible.length}
                {visible.length !== items.length ? ` of ${items.length}` : ""}
              </span>
            )}
          </div>
        </div>

        <label className="sort-control">
          <span className="sort-control__label">Sort</span>
          <select
            className="sort-select"
            value={sortOrder}
            aria-label="Sort streams"
            onChange={(e) => {
              setSortOrder(e.target.value as SortOrder);
              setPage(1);
            }}
          >
            <option value="default">Library order</option>
            <option value="newest">Newest first</option>
            <option value="title">Title A–Z</option>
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
            placeholder="Search by title, quality, resolution, or ID…"
            aria-label="Search streams"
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
              aria-label="Clear search"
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

        {(labels.length > 1 || hasWatched) && (
          <div className="chips" role="group" aria-label="Filter streams">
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
                  {l === "all" ? "All qualities" : l}
                </button>
              ))}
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
                Unwatched only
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
                  setPage(1);
                }}
              >
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      <div className="catalog__body">
        {listState === "loading" && (
          <ul className="stream-cards" aria-busy="true" aria-label="Loading streams">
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
            <p className="empty-state__title">Could not load your library</p>
            <p className="muted">{listError}</p>
            <button type="button" className="btn btn--primary" onClick={onReload}>
              <RefreshIcon size={16} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {listState === "ready" && visible.length === 0 && (
          <div className="empty-state">
            <p className="empty-state__title">{items.length === 0 ? "Your library is empty" : "No matching streams"}</p>
            <p className="muted">
              {items.length === 0
                ? "Sync your library from Settings to load available videos."
                : "Try clearing your search or switching quality filters."}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setQuery("");
                  setLabel("all");
                  setHideWatched(false);
                  setPage(1);
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {listState === "ready" && visible.length > 0 && (
          <div className="list__results">
            <ul className="stream-cards">
              {pageItems.map(({ item, n }) => (
                <StreamCard
                  key={String(item.id)}
                  item={item}
                  n={n}
                  active={activeId === String(item.id)}
                  token={token}
                  watchedUntil={watched[String(item.id)]}
                  seconds={item.duration ?? durations[String(item.id)]}
                  resumeRatio={progressFraction(progress[String(item.id)])}
                  onSelect={onSelect}
                />
              ))}
            </ul>
            {currentPage < pageCount && (
              <div ref={sentinelRef} className="list__sentinel" role="status" aria-label="Loading more streams as you scroll" />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
