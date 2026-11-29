"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

interface Props {
  token: string;
  onAuthFail: () => void;
  onLock: () => void;
}

export default function Viewer({ token, onAuthFail, onLock }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { state, actions } = usePlayer(videoRef, token);

  const [items, setItems] = useState<StreamItem[]>([]);
  const [listState, setListState] = useState<ListState>("loading");
  const [listError, setListError] = useState("");
  const [active, setActive] = useState<StreamItem | null>(null);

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

  // Keep the list rows memoised: they always get the same callback identity.
  const selectRef = useRef(select);
  useEffect(() => {
    selectRef.current = select;
  }, [select]);
  const onSelect = useCallback((item: StreamItem) => void selectRef.current(item), []);

  // The API's value wins; otherwise whatever the player learned.
  const durationOf = (i: StreamItem) => i.duration ?? durations[String(i.id)];
  const activeIndex = active ? items.findIndex((i) => String(i.id) === String(active.id)) : -1;
  const title = active
    ? active.title || `#${activeIndex + 1} · ${active.resolution || "unknown"}`
    : "No stream selected";

  return (
    <main className="app page-enter">
      <header className="topbar">
        <div className="brand">
          <span className="brand__logo">
            <FilmIcon />
          </span>
          <div>
            <p className="eyebrow">Private library</p>
            <h1 className="brand__title">Stream Viewer</h1>
          </div>
        </div>
        <ThemeSwitcher
          settings={settings}
          onChange={(patch) => {
            const next = { ...settings, ...patch };
            setSettings(next);
            saveSettings(next);
          }}
        />
      </header>
      <div className="layout">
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
            onNext={activeIndex >= 0 && activeIndex < items.length - 1 ? () => void select(items[activeIndex + 1]) : undefined}
            getDebug={actions.getDebug}
            getExternalUrl={actions.getExternalUrl}
          />
        </div>
        <StreamList
          items={items}
          listState={listState}
          listError={listError}
          token={token}
          watched={watched}
          durations={durations}
          activeId={active ? String(active.id) : null}
          onSelect={onSelect}
          onReload={loadStreams}
          onLock={onLock}
        />
      </div>
    </main>
  );
}
