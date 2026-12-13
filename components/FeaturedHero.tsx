"use client";

import { useEffect, useState, type FocusEvent, type PointerEvent } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { formatDuration, type Durations } from "../lib/durations";
import type { Favorites } from "../lib/favorites";
import { BookmarkIcon, ChevronLeftIcon, ChevronRightIcon, GridIcon, PauseIcon, PlayIcon } from "./Icons";

interface Props {
  items: StreamItem[];
  token: string;
  durations?: Durations;
  favorites?: Favorites;
  loading?: boolean;
  onPlay: (item: StreamItem) => void;
  onBrowse: () => void;
  onToggleFavorite?: (id: string) => void;
}

export default function FeaturedHero({
  items,
  token,
  durations = {},
  favorites = {},
  loading = false,
  onPlay,
  onBrowse,
  onToggleFavorite,
}: Props) {
  const featured = items.slice(0, 5);
  const [index, setIndex] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [direction, setDirection] = useState<"next" | "previous">("next");

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(0, featured.length - 1)));
  }, [featured.length]);

  const item = featured[index];
  useEffect(() => setImageFailed(false), [item?.id]);

  const autoPaused = hoverPaused || focusPaused || userPaused || reducedMotion;

  useEffect(() => {
    if (autoPaused || featured.length < 2) return;
    const timer = setInterval(() => {
      setDirection("next");
      setIndex((current) => (current + 1) % featured.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [featured.length, autoPaused]);

  const image = item?.thumb && !imageFailed ? withToken(item.thumb, token) : null;
  const durationLabel = item ? formatDuration(item.duration ?? durations[String(item.id)]) : "";
  const formattedDate = item?.created_at
    ? (() => {
        const d = new Date(item.created_at);
        return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
      })()
    : "";

  const changeSlide = (nextIndex: number, nextDirection?: "next" | "previous") => {
    setImageFailed(false);
    setDirection(nextDirection ?? (nextIndex >= index ? "next" : "previous"));
    setIndex((nextIndex + featured.length) % featured.length);
  };

  const pauseOnMouse = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse") setHoverPaused(true);
  };
  const resumeOnMouse = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse") setHoverPaused(false);
  };
  const handleFocusCapture = () => setFocusPaused(true);
  const handleBlurCapture = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocusPaused(false);
    }
  };

  return (
    <section
      className={"hero" + (loading ? " hero--loading" : "")}
      aria-label="Featured streams"
      aria-roledescription="carousel"
      aria-busy={loading}
      onPointerEnter={pauseOnMouse}
      onPointerLeave={resumeOnMouse}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={item?.id}
          className={`hero__image hero__image--${direction}`}
          src={image}
          alt=""
          fetchPriority="high"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="hero__art" aria-hidden="true" />
      )}

      <div className="hero__scrim" aria-hidden="true" />

      {featured.length > 1 && (
        <>
          <button
            type="button"
            className="hero__arrow hero__arrow--prev"
            aria-label="Previous featured stream"
            onClick={() => changeSlide(index - 1, "previous")}
          >
            <ChevronLeftIcon size={22} />
          </button>
          <button
            type="button"
            className="hero__arrow hero__arrow--next"
            aria-label="Next featured stream"
            onClick={() => changeSlide(index + 1, "next")}
          >
            <ChevronRightIcon size={22} />
          </button>
        </>
      )}

      <div className="hero__inner">
        <div key={item?.id ?? "empty"} className={`hero__content hero__content--${direction}`}>
          <div className="hero__eyebrow">
            <span className="hero__kicker">
              <span className="hero__kicker-dot" aria-hidden="true" />
              {loading ? "Preparing library" : item ? "Featured spotlight" : "Private cinema"}
            </span>
            {item?.label && <span className="hero__badge">{item.label}</span>}
            {item?.resolution && <span className="hero__detail">{item.resolution}</span>}
            {durationLabel && <span className="hero__detail">{durationLabel}</span>}
          </div>

          <h2 className="hero__title">
            {loading ? (
              <span className="hero__skeleton-line hero__skeleton-line--title" aria-label="Loading featured video" />
            ) : (
              item?.title || (item ? "Untitled stream" : "Your private cinema awaits")
            )}
          </h2>

          <p className="hero__description">
            {loading ? (
              <span className="hero__skeleton-line hero__skeleton-line--description" />
            ) : item ? (
              [item.status ? `Status: ${item.status}` : "", formattedDate ? `Added ${formattedDate}` : ""]
                .filter(Boolean)
                .join(" · ") || "Ready for instant playback from your private collection."
            ) : (
              "Browse your collection and pick something to watch."
            )}
          </p>

          {loading ? (
            <div className="hero__loading-actions" aria-hidden="true">
              <span />
              <span />
            </div>
          ) : (
            <div className="hero__actions">
              {item && (
                <button type="button" className="hero__play" onClick={() => onPlay(item)}>
                  <PlayIcon size={18} />
                  <span>Play Now</span>
                </button>
              )}
              {item && onToggleFavorite && (
                <button
                  type="button"
                  className={"hero__browse" + (favorites[String(item.id)] ? " hero__browse--saved" : "")}
                  aria-pressed={Boolean(favorites[String(item.id)])}
                  onClick={() => onToggleFavorite(String(item.id))}
                >
                  <BookmarkIcon size={17} filled={Boolean(favorites[String(item.id)])} />
                  <span>{favorites[String(item.id)] ? "In My List" : "My List"}</span>
                </button>
              )}
              <button type="button" className="hero__browse" onClick={onBrowse}>
                <GridIcon size={17} />
                <span>Browse Catalog</span>
              </button>
            </div>
          )}
        </div>

        {featured.length > 1 && (
          <div className="hero__footer">
            <div className="hero__dots" role="group" aria-label="Choose featured stream">
              {featured.map((stream, dotIndex) => (
                <button
                  key={String(stream.id)}
                  type="button"
                  className={"hero__dot" + (dotIndex === index ? " hero__dot--active" : "")}
                  aria-label={`Show featured stream ${dotIndex + 1} of ${featured.length}: ${stream.title || stream.resolution || "Untitled"}`}
                  aria-pressed={dotIndex === index}
                  onClick={() => changeSlide(dotIndex)}
                />
              ))}
            </div>
            <div className="hero__meta-controls">
              <span className="hero__counter" aria-live="off">
                {String(index + 1).padStart(2, "0")} / {String(featured.length).padStart(2, "0")}
              </span>
              {!reducedMotion && (
                <button
                  type="button"
                  className="hero__pause"
                  aria-label={userPaused ? "Resume featured slideshow" : "Pause featured slideshow"}
                  aria-pressed={userPaused}
                  onClick={() => setUserPaused((p) => !p)}
                >
                  {userPaused ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
