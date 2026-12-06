"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { daysLeft, type Watched } from "../lib/watched";
import { formatDuration, type Durations } from "../lib/durations";
import { readCachedFrames, type FrameSet } from "../lib/hlsFrames";
import { FilmIcon } from "./Brand";
import SyncButton from "./SyncButton";

export type ListState = "loading" | "ready" | "error";
const PAGE_SIZE = 10;

function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const StreamCard = memo(function StreamCard({
  item,
  n,
  active,
  token,
  watchedUntil,
  seconds,
  onSelect,
}: {
  item: StreamItem;
  n: number;
  active: boolean;
  token: string;
  watchedUntil?: number;
  seconds?: number;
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
      setPreviewMessage("Play this stream once to build its preview.");
      return;
    }
    setFrames(cached);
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
        <span className="stream-card__poster" aria-hidden="true">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="stream-card__image" src={src} alt="" loading="lazy" decoding="async" onError={() => setImgFailed(true)} />
          ) : (
            <span className="stream-card__placeholder"><FilmIcon size={28} /></span>
          )}
          {previewing && frames?.frames.length ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="stream-card__frame" src={frames.frames[frameIndex]} alt="" />
          ) : null}
          <span className="stream-card__number">#{n}</span>
          {formatDuration(seconds) && <span className="duration duration--thumb">{formatDuration(seconds)}</span>}
          <span className="stream-card__play" aria-hidden="true">▶</span>
        </span>
        <span className="stream-card__info">
          <span className="stream-card__heading">
            <span className="stream-card__title">{item.title || item.resolution || "Untitled stream"}</span>
            <span className="badge">{item.label || "N/A"}</span>
          </span>
          <span className="stream-card__meta">
            {item.title && item.resolution ? `${item.resolution} · ` : ""}
            {item.status || "unknown"}
            {item.created_at ? ` · ${formatDate(item.created_at)}` : ""}
          </span>
          {watchedUntil && (
            <span className="watched" title={`Label disappears in ${daysLeft(watchedUntil)} day(s)`}>
              Watched · {daysLeft(watchedUntil)}d left
            </span>
          )}
          {previewMessage && <span className="stream-card__preview-note" role="status">{previewMessage}</span>}
        </span>
      </button>
      <button
        type="button"
        className="stream-card__preview"
        aria-label={`${previewing ? "Stop" : "Show"} preview for ${item.title || `stream ${n}`}`}
        aria-pressed={previewing}
        onClick={() => (previewing ? hidePreview() : void showPreview())}
      >
        {previewing ? "Stop preview" : "Preview"}
      </button>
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
  onSelect: (item: StreamItem) => void;
  onReload: () => void;
}

export default function StreamList({ items, listState, listError, activeId, token, watched, durations, onSelect, onReload }: Props) {
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState("all");
  const [page, setPage] = useState(1);
  const deferredQuery = useDeferredValue(query);
  const listBodyRef = useRef<HTMLDivElement>(null);

  const indexed = useMemo(() => items.map((item, i) => ({ item, n: i + 1 })), [items]);
  const labels = useMemo(() => Array.from(new Set(items.map((i) => i.label || "N/A"))), [items]);

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return indexed.filter(({ item }) => {
      if (label !== "all" && (item.label || "N/A") !== label) return false;
      if (!q) return true;
      return `${item.title ?? ""} ${item.id} ${item.label ?? ""} ${item.resolution ?? ""} ${item.status ?? ""}`.toLowerCase().includes(q);
    });
  }, [indexed, deferredQuery, label]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageItems = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
  }, [page, currentPage]);

  function renderPagination(position: "top" | "bottom") {
    if (pageCount <= 1) return null;
    const changePage = (nextPage: number) => {
      setPage(nextPage);
      listBodyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    return (
      <nav className={`pagination pagination--${position}`} aria-label="Stream pages">
        <button type="button" className="btn pagination__button" onClick={() => changePage(currentPage - 1)} disabled={currentPage === 1}>
          Previous
        </button>
        <span className="pagination__label" aria-live="polite">
          Page {currentPage} of {pageCount}
        </span>
        <button type="button" className="btn pagination__button" onClick={() => changePage(currentPage + 1)} disabled={currentPage === pageCount}>
          Next
        </button>
      </nav>
    );
  }

  return (
    <section className="panel list" id="streams" aria-label="Streams">
      <div className="list__head">
        <h2 className="list__title">Streams</h2>
        <span className="muted">
          {listState === "ready" ? `${visible.length}${visible.length !== items.length ? ` / ${items.length}` : ""}` : ""}
        </span>
      </div>

      <SyncButton token={token} />

      <div className="list__tools">
        <input
          id="stream-search"
          className="input"
          type="search"
          placeholder="Search title, id, resolution…"
          aria-label="Search streams"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        {labels.length > 1 && (
          <div className="chips" role="group" aria-label="Filter by quality">
            {["all", ...labels].map((l) => (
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
                {l === "all" ? "All" : l}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="list__body" ref={listBodyRef}>
        {listState === "loading" && (
          <ul className="stream-cards" aria-busy="true" aria-label="Loading streams">
            {Array.from({ length: PAGE_SIZE }, (_, i) => (
              <li key={i} className="skeleton" />
            ))}
          </ul>
        )}

        {listState === "error" && (
          <div className="empty" role="alert">
            <p>Could not load streams.</p>
            <p className="muted">{listError}</p>
            <button type="button" className="btn" onClick={onReload}>
              Retry
            </button>
          </div>
        )}

        {listState === "ready" && visible.length === 0 && (
          <div className="empty">
            <p>{items.length === 0 ? "No streams found." : "No streams match your filter."}</p>
          </div>
        )}

        {listState === "ready" && visible.length > 0 && (
          <>
            {renderPagination("top")}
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
                  onSelect={onSelect}
                />
              ))}
            </ul>
            {renderPagination("bottom")}
          </>
        )}
      </div>
    </section>
  );
}
