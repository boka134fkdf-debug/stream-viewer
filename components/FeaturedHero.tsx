"use client";

import { useCallback, useEffect, useMemo, useState, type FocusEvent, type PointerEvent } from "react";
import { withToken, type StreamItem } from "../lib/api";
import { isHighRes } from "../lib/device";
import { formatDuration, type Durations } from "../lib/durations";
import type { Favorites } from "../lib/favorites";
import { formatLocalizedDate, useI18n } from "../lib/i18n";
import { BookmarkIcon, ChevronLeftIcon, ChevronRightIcon, GridIcon, PauseIcon, PlayIcon, ShuffleIcon } from "./Icons";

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

function pickRandomIds(pool: StreamItem[], count = 5): string[] {
  const ids = pool.map((it) => String(it.id));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, count);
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
  const { lang, t } = useI18n();

  // Prefer FHD (1080p) and 2K/4K streams; fall back to full list only if none exist.
  const eligible = useMemo(() => {
    const hi = items.filter(isHighRes);
    return hi.length > 0 ? hi : items;
  }, [items]);

  const eligibleKey = useMemo(() => eligible.map((it) => String(it.id)).join(","), [eligible]);
  const [featuredIds, setFeaturedIds] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [direction, setDirection] = useState<"next" | "previous">("next");

  const reshuffle = useCallback(() => {
    setFeaturedIds(pickRandomIds(eligible, 5));
    setIndex(0);
    setImageFailed(false);
  }, [eligible]);

  useEffect(() => {
    if (!eligible.length) {
      setFeaturedIds([]);
      return;
    }
    setFeaturedIds(pickRandomIds(eligible, 5));
    setIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibleKey]);

  const featured = useMemo(() => {
    if (!featuredIds.length) return eligible.slice(0, 5);
    const byId = new Map(eligible.map((it) => [String(it.id), it]));
    const picked = featuredIds.map((id) => byId.get(id)).filter((x): x is StreamItem => Boolean(x));
    return picked.length ? picked : eligible.slice(0, 5);
  }, [eligible, featuredIds]);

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
  const formattedDate = formatLocalizedDate(item?.created_at, lang);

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
      aria-label={t.featured}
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
            aria-label={t.prevSlide}
            onClick={() => changeSlide(index - 1, "previous")}
          >
            <ChevronLeftIcon size={22} />
          </button>
          <button
            type="button"
            className="hero__arrow hero__arrow--next"
            aria-label={t.nextSlide}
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
              {loading ? t.preparingLibrary : item ? t.featured : "Stream Viewer"}
            </span>
            {item?.label && <span className="hero__badge">{item.label}</span>}
            {item?.resolution && <span className="hero__detail">{item.resolution}</span>}
            {durationLabel && <span className="hero__detail">{durationLabel}</span>}
          </div>

          <h2 className="hero__title">
            {loading ? (
              <span className="hero__skeleton-line hero__skeleton-line--title" aria-label={t.preparingLibrary} />
            ) : (
              item?.title || (item ? t.untitledStream : t.emptyHeroTitle)
            )}
          </h2>

          <p className="hero__description">
            {loading ? (
              <span className="hero__skeleton-line hero__skeleton-line--description" />
            ) : item ? (
              [item.status ? `${t.statusPrefix} ${item.status}` : "", formattedDate ? `${t.addedPrefix} ${formattedDate}` : ""]
                .filter(Boolean)
                .join(" · ") || t.readyToWatch
            ) : (
              t.emptyHeroSub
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
                  <span>{t.play}</span>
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
                  <span>{favorites[String(item.id)] ? t.inMyList : t.myList}</span>
                </button>
              )}
              <button type="button" className="hero__browse" onClick={onBrowse}>
                <GridIcon size={17} />
                <span>{t.browseLibrary}</span>
              </button>
            </div>
          )}
        </div>

        {featured.length > 1 && (
          <div className="hero__footer">
            <div className="hero__dots" role="group" aria-label={t.featured}>
              {featured.map((stream, dotIndex) => (
                <button
                  key={String(stream.id)}
                  type="button"
                  className={"hero__dot" + (dotIndex === index ? " hero__dot--active" : "")}
                  aria-label={`${dotIndex + 1} / ${featured.length}: ${stream.title || stream.resolution || t.untitledStream}`}
                  aria-pressed={dotIndex === index}
                  onClick={() => changeSlide(dotIndex)}
                />
              ))}
            </div>
            <div className="hero__meta-controls">
              <span className="hero__counter" aria-live="off">
                {String(index + 1).padStart(2, "0")} / {String(featured.length).padStart(2, "0")}
              </span>
              {eligible.length > 5 && (
                <button
                  type="button"
                  className="hero__shuffle"
                  aria-label={t.shuffle}
                  title={t.shuffle}
                  onClick={reshuffle}
                >
                  <ShuffleIcon size={13} />
                </button>
              )}
              {!reducedMotion && (
                <button
                  type="button"
                  className="hero__pause"
                  aria-label={userPaused ? t.resumeSlideshow : t.pauseSlideshow}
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
