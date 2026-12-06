"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE, apiFetch, AuthError, proxyPath, vlcLink, withToken, type StreamItem } from "../lib/api";
import { formatDuration, loadDurations, saveDuration, type Durations } from "../lib/durations";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "../lib/settings";
import { loadWatched, markWatched, type Watched } from "../lib/watched";
import { isUhd } from "../lib/device";
import { useScenePreview, type PreviewSource } from "../hooks/useScenePreview";
import { usePlayer } from "../hooks/usePlayer";
import Player from "./Player";
import { FilmIcon } from "./Brand";
import ThemeSwitcher from "./ThemeSwitcher";
import StreamList, { type ListState } from "./StreamList";
import FeaturedHero from "./FeaturedHero";
import NewVideos from "./NewVideos";
import BottomNav from "./BottomNav";

interface Props {
  token: string;
  screen: Screen;
  onAuthFail: () => void;
  onLock: () => void;
}

export type Screen = "library" | "player";

export default function Viewer({ token, screen, onAuthFail, onLock }: Props) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const { state, actions } = usePlayer(videoRef, token);

  const [items, setItems] = useState<StreamItem[]>([]);
  const [listState, setListState] = useState<ListState>("loading");
  const [listError, setListError] = useState("");
  const [active, setActive] = useState<StreamItem | null>(null);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const autoSelectRef = useRef(false);

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [watched, setWatched] = useState<Watched>({});
  useEffect(() => {
    setSettings(loadSettings());
    setWatched(loadWatched());
  }, []);
  const [durations, setDurations] = useState<Durations>({});
  useEffect(() => setDurations(loadDurations()), []);
  const autoVlcRef = useRef(false);
  autoVlcRef.current = settings.autoVlc;

  // A stream counts as watched once it really starts playing (kept for 7 days).
  useEffect(() => {
    if (state.phase === "playing" && active) setWatched(markWatched(String(active.id)));
  }, [state.phase, active]);

  // Learn each stream's length from the player the first time it loads.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !active) return;
    const id = String(active.id);
    const onDur = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) setDurations(saveDuration(id, v.duration));
    };
    v.addEventListener("durationchange", onDur);
    return () => v.removeEventListener("durationchange", onDur);
  }, [active]);

  // Scene thumbnails for the scrub bar (built on this device, cached per stream).
  const [previewSrc, setPreviewSrc] = useState<PreviewSource | null>(null);
  const frames = useScenePreview(previewSrc, settings.scenePreview, state.phase === "playing", token);

  const ticketRef = useRef(0);
  const authFailRef = useRef(onAuthFail);
  useEffect(() => {
    authFailRef.current = onAuthFail;
  }, [onAuthFail]);

  const loadStreams = useCallback(async () => {
    setListState("loading");
    try {
      const res = await apiFetch(token, "/api/streams");
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = await res.json();
      setItems(Array.isArray(data?.items) ? data.items : []);
      setListState("ready");
    } catch (err) {
      if (err instanceof AuthError) return authFailRef.current();
      setListError(err instanceof Error ? err.message : String(err));
      setListState("error");
    }
  }, [token]);

  useEffect(() => {
    void loadStreams();
  }, [loadStreams]);

  useEffect(() => {
    if (screen === "player") {
      setRequestedId(new URLSearchParams(window.location.search).get("id"));
    }
  }, [screen]);

  const select = useCallback(
    async (item: StreamItem) => {
      const ticket = ++ticketRef.current; // a newer click wins over a slower earlier one
      setActive(item);
      setPreviewSrc(null);
      actions.begin("Finding stream…");
      try {
        const res = await apiFetch(token, `/api/streams/${encodeURIComponent(String(item.id))}/resolve`, {
          method: "POST",
        });
        const data = await res.json().catch(() => ({}));
        if (ticket !== ticketRef.current) return;
        if (!res.ok || !data?.child_url) {
          actions.fail(data?.error ? String(data.error) : `Could not load stream (HTTP ${res.status})`);
          return;
        }
        if (autoVlcRef.current) {
          const url = withToken(API_BASE + proxyPath(data.child_url, data.page_url ?? ""), token);
          actions.openExternal(url);
          setWatched(markWatched(String(item.id)));
          window.location.href = vlcLink(url); // the "Open in VLC again" button covers browsers that block this
          return;
        }
        setPreviewSrc({ key: String(item.id), url: API_BASE + proxyPath(data.child_url, data.page_url ?? "") });
        await actions.play({
          childUrl: data.child_url,
          referer: data.page_url ?? "",
          preferNative: isUhd(item),
        });
      } catch (err) {
        if (err instanceof AuthError) return authFailRef.current();
        if (ticket === ticketRef.current) actions.fail(err instanceof Error ? err.message : String(err));
      }
    },
    [token, actions]
  );

  useEffect(() => {
    if (screen !== "player" || listState !== "ready" || !requestedId || autoSelectRef.current) return;
    const item = items.find((stream) => String(stream.id) === requestedId);
    if (!item) return;
    autoSelectRef.current = true;
    void select(item);
  }, [screen, listState, requestedId, items, select]);

  const openPlayer = useCallback(
    (item: StreamItem) => router.push(`/watch/?id=${encodeURIComponent(String(item.id))}`),
    [router]
  );

  // The API's value wins; otherwise whatever the player learned.
  const durationOf = (i: StreamItem) => i.duration ?? durations[String(i.id)];
  const activeIndex = active ? items.findIndex((i) => String(i.id) === String(active.id)) : -1;
  const title = active
    ? active.title || `#${activeIndex + 1} · ${active.resolution || "unknown"}`
    : "No stream selected";
  const playNext = useCallback(() => {
    if (activeIndex < 0 || activeIndex >= items.length - 1) return;
    const next = items[activeIndex + 1];
    router.replace(`/watch/?id=${encodeURIComponent(String(next.id))}`);
    void select(next);
  }, [activeIndex, items, router, select]);

  const browseStreams = useCallback(() => {
    document.getElementById("streams")?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const focusSearch = useCallback(() => {
    document.getElementById("stream-search")?.focus();
  }, []);

  return (
    <main className={`app page-enter${screen === "library" ? " app--library" : " app--player"}`} id="home">
      <header className="topbar">
        <div className="brand">
          <span className="brand__logo brand__logo--mark">
            <FilmIcon />
          </span>
          <div>
            <p className="eyebrow">{screen === "player" ? "Now playing" : "Private collection"}</p>
            <h1 className="brand__title">{screen === "player" ? "Stream Viewer" : "STREAM VIEWER"}</h1>
          </div>
        </div>
        {screen === "library" && (
          <button type="button" className="search-button" aria-label="Search streams" onClick={focusSearch}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
          </button>
        )}
        {screen === "player" && (
          <div className="topbar__actions">
            <button type="button" className="btn" onClick={() => router.push("/")}>
              Back to streams
            </button>
            <button type="button" className="link-btn" onClick={onLock}>
              Lock
            </button>
          </div>
        )}
        {screen === "player" && (
          <ThemeSwitcher
            settings={settings}
            onChange={(patch) => {
              const next = { ...settings, ...patch };
              setSettings(next);
              saveSettings(next);
            }}
          />
        )}
      </header>
      {screen === "library" && (
        <>
          <NewVideos items={items} token={token} onPlay={openPlayer} />
          <FeaturedHero items={items} token={token} onPlay={openPlayer} onBrowse={browseStreams} />
        </>
      )}
      <div className={`layout layout--${screen}`}>
        {screen === "player" ? (
          <div className="player-col">
            <Player
              videoRef={videoRef}
              state={state}
              title={title}
              frames={frames}
              duration={active ? formatDuration(durationOf(active)) : ""}
              badge={active?.label || active?.resolution || "IDLE"}
              onRetry={() => active && void select(active)}
              onResume={actions.resume}
              onNext={activeIndex >= 0 && activeIndex < items.length - 1 ? playNext : undefined}
              getDebug={actions.getDebug}
              getExternalUrl={actions.getExternalUrl}
            />
          </div>
        ) : (
          <StreamList
            items={items}
            listState={listState}
            listError={listError}
            token={token}
            watched={watched}
            durations={durations}
            activeId={active ? String(active.id) : null}
            onSelect={openPlayer}
            onReload={loadStreams}
          />
        )}
      </div>
      {screen === "library" && (
        <BottomNav
          onHome={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          onStreams={browseStreams}
          onAccount={onLock}
        />
      )}
    </main>
  );
}
