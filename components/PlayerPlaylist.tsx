"use client";

import { formatDuration, type Durations } from "../lib/durations";
import { withToken, type StreamItem } from "../lib/api";
import { FilmIcon } from "./Brand";

interface Props {
  items: StreamItem[];
  currentId: string | null;
  token: string;
  durations: Durations;
  onSelect: (item: StreamItem) => void;
}

export default function PlayerPlaylist({ items, currentId, token, durations, onSelect }: Props) {
  const currentIndex = currentId ? items.findIndex((item) => String(item.id) === currentId) : -1;
  const queue = items.slice(Math.max(0, currentIndex));
  const next = queue[1];

  return (
    <aside className="playlist" aria-label="Video playlist">
      <div className="playlist__head">
        <div>
          <p className="eyebrow">Keep watching</p>
          <h2>Playlist</h2>
        </div>
        <span className="playlist__count">{queue.length} videos</span>
      </div>
      {next && (
        <button type="button" className="btn btn--primary playlist__next" onClick={() => onSelect(next)}>
          <span aria-hidden="true">▶</span>
          Play next
        </button>
      )}
      {queue.length === 0 ? (
        <p className="playlist__empty">No videos in the playlist.</p>
      ) : (
        <ol className="playlist__items">
          {queue.map((item, queueIndex) => {
            const id = String(item.id);
            const isCurrent = id === currentId;
            const title = item.title || `Stream ${items.findIndex((entry) => String(entry.id) === id) + 1}`;
            const duration = item.duration ?? durations[id];
            return (
              <li key={id}>
                <button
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
                    {isCurrent && <span className="playlist__playing" aria-hidden="true">▶</span>}
                  </span>
                  <span className="playlist__details">
                    <span className="playlist__label">
                      {isCurrent ? "Now playing" : currentIndex >= 0 && queueIndex === 1 ? "Up next" : `#${items.findIndex((entry) => String(entry.id) === id) + 1}`}
                    </span>
                    <span className="playlist__title">{title}</span>
                    <span className="playlist__meta">{item.resolution || item.label || "Stream"}{duration ? ` · ${formatDuration(duration)}` : ""}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}
