"use client";

import { useEffect, useState, type PointerEvent } from "react";
import { withToken, type StreamItem } from "../lib/api";

interface Props {
  items: StreamItem[];
  token: string;
  loading?: boolean;
  onPlay: (item: StreamItem) => void;
  onBrowse: () => void;
}

export default function FeaturedHero({ items, token, loading = false, onPlay, onBrowse }: Props) {
  const featured = items.slice(0, 5);
  const [index, setIndex] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [direction, setDirection] = useState<"next" | "previous">("next");

  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(0, featured.length - 1)));
  }, [featured.length]);

  const item = featured[index];
  useEffect(() => setImageFailed(false), [item?.id]);

  useEffect(() => {
    if (paused || featured.length < 2) return;
    const timer = setInterval(() => {
      setDirection("next");
      setIndex((current) => (current + 1) % featured.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [featured.length, paused]);

  const image = item?.thumb && !imageFailed ? withToken(item.thumb, token) : null;
  const changeSlide = (nextIndex: number, nextDirection?: "next" | "previous") => {
    setImageFailed(false);
    setDirection(nextDirection ?? (nextIndex >= index ? "next" : "previous"));
    setIndex((nextIndex + featured.length) % featured.length);
  };
  const pauseOnMouse = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse") setPaused(true);
  };
  const resumeOnMouse = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse") setPaused(false);
  };

  return (
    <section
      className={"hero" + (loading ? " hero--loading" : "")}
      aria-label="Featured streams"
      aria-busy={loading}
      onPointerEnter={pauseOnMouse}
      onPointerLeave={resumeOnMouse}
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={item?.id} className={`hero__image hero__image--${direction}`} src={image} alt="" fetchPriority="high" onError={() => setImageFailed(true)} />
      ) : (
        <div className="hero__art" aria-hidden="true" />
      )}
      {featured.length > 1 && (
        <>
          <button type="button" className="hero__arrow hero__arrow--prev" aria-label="Previous featured stream" onClick={() => changeSlide(index - 1, "previous")}>
            ‹
          </button>
          <button type="button" className="hero__arrow hero__arrow--next" aria-label="Next featured stream" onClick={() => changeSlide(index + 1, "next")}>
            ›
          </button>
        </>
      )}
      <div key={item?.id ?? "empty"} className={`hero__content hero__content--${direction}`}>
        <div className="hero__eyebrow">
          <span className="hero__kicker">{loading ? "Preparing your library" : item ? "Featured in your library" : "Your private library"}</span>
          {item?.label && <span className="hero__badge">{item.label}</span>}
          {item?.resolution && <span className="hero__detail">{item.resolution}</span>}
        </div>
        <h2 className="hero__title">
          {loading ? <span className="hero__skeleton-line hero__skeleton-line--title" aria-label="Loading featured video" /> : item?.title || (item ? "Untitled stream" : "Your next story starts here")}
        </h2>
        <p className="hero__description">
          {loading ? <span className="hero__skeleton-line hero__skeleton-line--description" /> : item
            ? [item.status, item.created_at ? new Date(item.created_at).toLocaleDateString() : ""].filter(Boolean).join(" · ") ||
              "Ready to play from your private library."
            : "Browse your collection and choose something to watch."}
        </p>
        {loading ? (
          <div className="hero__loading-actions" aria-hidden="true"><span /><span /></div>
        ) : (
          <div className="hero__actions">
            {item && (
              <button type="button" className="hero__play" onClick={() => onPlay(item)}>
                <span aria-hidden="true">▶</span>
                Play now
              </button>
            )}
            <button type="button" className="hero__browse" onClick={onBrowse}>
              Browse streams
            </button>
          </div>
        )}
        {featured.length > 1 && (
          <div className="hero__dots" role="group" aria-label="Choose featured stream">
            {featured.map((stream, dotIndex) => (
              <button
                key={String(stream.id)}
                type="button"
                className={"hero__dot" + (dotIndex === index ? " hero__dot--active" : "")}
                aria-label={`Show featured stream ${dotIndex + 1}: ${stream.title || stream.resolution || "Untitled"}`}
                aria-pressed={dotIndex === index}
                onClick={() => changeSlide(dotIndex)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
