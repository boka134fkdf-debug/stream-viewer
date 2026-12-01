"use client";

import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { daysLeft, type Watched } from "../lib/watched";
import { formatDuration, type Durations } from "../lib/durations";
import { FilmIcon } from "./Brand";
import SyncButton from "./SyncButton";

export type ListState = "loading" | "ready" | "error";

function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const StreamRow = memo(function StreamRow({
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
  useEffect(() => setImgFailed(false), [item.thumb]);
  const src = item.thumb && !imgFailed ? withToken(item.thumb, token) : null;
  return (
    <li>
      <button
        type="button"
        className={"row" + (active ? " row--active" : "")}
        aria-current={active ? "true" : undefined}
        onClick={() => onSelect(item)}
      >
        <span className="row__thumb" aria-hidden="true">
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="" loading="lazy" decoding="async" onError={() => setImgFailed(true)} />
          ) : (
            <FilmIcon size={20} />
          )}
          {formatDuration(seconds) && <span className="duration duration--thumb">{formatDuration(seconds)}</span>}
        </span>
        <span className="row__body">
          <span className="row__top">
            <span className="row__title">
              <span className="tape">#{n}</span>
              <span className="row__name">{item.title || item.resolution || "unknown"}</span>
            </span>
            <span className="badge">{item.label || "N/A"}</span>
          </span>
          <span className="row__sub">
            {item.title ? `${item.resolution || "unknown"} · ` : ""}
            {item.status || "unknown"}
            {item.created_at ? ` · ${formatDate(item.created_at)}` : ""}
          </span>
          <span className="row__sub" title={id}>
            {id}
          </span>
          {watchedUntil && (
            <span className="watched" title={`Label disappears in ${daysLeft(watchedUntil)} day(s)`}>
              Watched · {daysLeft(watchedUntil)}d left
            </span>
          )}
        </span>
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
  onLock: () => void;
}

export default function StreamList({ items, listState, listError, activeId, token, watched, durations, onSelect, onReload, onLock }: Props) {
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState("all");
  const deferredQuery = useDeferredValue(query);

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

  return (
    <section className="panel list" aria-label="Streams">
      <div className="list__head">
        <h2 className="list__title">Streams</h2>
        <span className="muted">
          {listState === "ready" ? `${visible.length}${visible.length !== items.length ? ` / ${items.length}` : ""}` : ""}
        </span>
        <button type="button" className="link-btn" onClick={onLock}>
          Lock
        </button>
      </div>

      <SyncButton token={token} />

      <div className="list__tools">
        <input
          className="input"
          type="search"
          placeholder="Search title, id, resolution…"
          aria-label="Search streams"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {labels.length > 1 && (
          <div className="chips" role="group" aria-label="Filter by quality">
            {["all", ...labels].map((l) => (
              <button
                key={l}
                type="button"
                className={"chip" + (label === l ? " chip--on" : "")}
                aria-pressed={label === l}
                onClick={() => setLabel(l)}
              >
                {l === "all" ? "All" : l}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="list__body">
        {listState === "loading" && (
          <ul className="rows" aria-busy="true" aria-label="Loading streams">
            {Array.from({ length: 6 }, (_, i) => (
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
          <ul className="rows">
            {visible.map(({ item, n }) => (
              <StreamRow key={String(item.id)} item={item} n={n} active={activeId === String(item.id)} token={token} watchedUntil={watched[String(item.id)]} seconds={item.duration ?? durations[String(item.id)]} onSelect={onSelect} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
