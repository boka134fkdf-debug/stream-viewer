"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { readCachedFrames, type FrameSet } from "../lib/hlsFrames";
import { FilmIcon } from "./Brand";

interface Props {
  items: StreamItem[];
  token: string;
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
  onPlay,
}: {
  item: StreamItem;
  token: string;
  onPlay: (item: StreamItem) => void;
}) {
  const [frames, setFrames] = useState<FrameSet | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewMessage, setPreviewMessage] = useState("");
  const [frameIndex, setFrameIndex] = useState(0);
  const previewRequest = useRef(0);
  const title = item.title || `Stream ${item.id}`;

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
      setPreviewMessage("Play once to create a preview.");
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

  return (
    <article className="new-video" role="listitem" onPointerEnter={handlePointerEnter} onPointerLeave={handlePointerLeave}>
      <button
        type="button"
        className="new-video__select"
        aria-label={`Play ${title}`}
        onClick={() => onPlay(item)}
        onFocus={() => void showPreview()}
        onBlur={hidePreview}
      >
        <span className="new-video__poster">
          {item.thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={withToken(item.thumb, token)} alt="" loading="lazy" decoding="async" />
          ) : (
            <span className="new-video__placeholder"><FilmIcon size={28} /></span>
          )}
          {previewing && frames?.frames.length ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="new-video__frame" src={frames.frames[frameIndex]} alt="" />
          ) : null}
          <span className="new-video__badges">
            {item.resolution && <span className="new-video__badge">{item.resolution}</span>}
            {item.label && <span className="new-video__badge new-video__badge--accent">{item.label}</span>}
          </span>
          <span className="new-video__play" aria-hidden="true">▶</span>
          <span className="new-video__info">
            <span className="new-video__title">{title}</span>
            {formatAddedDate(item.created_at) && (
              <span className="new-video__date">{formatAddedDate(item.created_at)}</span>
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="new-video__preview"
        aria-label={`${previewing ? "Stop" : "Show"} preview for ${title}`}
        aria-pressed={previewing}
        onClick={() => (previewing ? hidePreview() : void showPreview())}
      >
        {previewing ? "Stop" : "Preview"}
      </button>
      {previewMessage && <span className="new-video__preview-note" role="status">{previewMessage}</span>}
    </article>
  );
}

export default function NewVideos({ items, token, loading = false, onPlay }: Props) {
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
      <section className="new-videos new-videos--loading" aria-labelledby="new-videos-title" aria-busy="true">
        <div className="new-videos__head">
          <div>
            <p className="new-videos__eyebrow">Getting your library ready</p>
            <h2 className="new-videos__title" id="new-videos-title">New videos</h2>
          </div>
        </div>
        <div className="new-videos__track" role="list" aria-label="Loading new videos">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="new-video-skeleton" role="listitem">
              <span className="new-video-skeleton__poster" />
              <span className="new-video-skeleton__line" />
              <span className="new-video-skeleton__line new-video-skeleton__line--short" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (latest.length === 0) return null;

  const scroll = (direction: -1 | 1) => {
    trackRef.current?.scrollBy({ left: direction * trackRef.current.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <section className="new-videos" aria-labelledby="new-videos-title">
      <div className="new-videos__head">
        <div>
          <p className="new-videos__eyebrow">Recently added</p>
          <h2 className="new-videos__title" id="new-videos-title">New videos</h2>
        </div>
        {latest.length > 2 && (
          <div className="new-videos__controls">
            <button type="button" aria-label="Scroll to previous new videos" onClick={() => scroll(-1)}>‹</button>
            <button type="button" aria-label="Scroll to more new videos" onClick={() => scroll(1)}>›</button>
          </div>
        )}
      </div>
      <div className="new-videos__track" ref={trackRef} role="list" aria-label="Recently added videos">
        {latest.map((item) => (
          <NewVideoCard key={String(item.id)} item={item} token={token} onPlay={onPlay} />
        ))}
      </div>
    </section>
  );
}
