"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE, apiFetch, AuthError, proxyPath, vlcLink, withToken, type StreamItem } from "../lib/api";
import { formatDuration, loadDurations, saveDuration, type Durations } from "../lib/durations";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "../lib/settings";
import { loadWatched, markWatched, type Watched } from "../lib/watched";
import { loadFavorites, removeFavorite, toggleFavorite, type Favorites } from "../lib/favorites";
import { clearProgress, loadProgress, saveProgress, type ProgressMap } from "../lib/progress";
import { isUhd } from "../lib/device";
import { loadHls } from "../lib/hls";
import { useI18n } from "../lib/i18n";
import { useScenePreview, type PreviewSource } from "../hooks/useScenePreview";
import { usePlayer } from "../hooks/usePlayer";
import { useWakeLock } from "../hooks/useWakeLock";
import Player from "./Player";
import { FilmIcon } from "./Brand";
import { AlertIcon, ArrowLeftIcon, CloseIcon, LockIcon, SearchIcon, TrashIcon } from "./Icons";
import ThemeSwitcher from "./ThemeSwitcher";
import StreamList, { type ListState } from "./StreamList";
import FeaturedHero from "./FeaturedHero";
import ContinueWatching from "./ContinueWatching";
import NewVideos from "./NewVideos";
import BottomNav from "./BottomNav";
import PlayerPlaylist from "./PlayerPlaylist";

interface Props {
  token: string;
  screen: Screen;
  onAuthFail: () => void;
  onLock: () => void;
}

export type Screen = "library" | "player";

type SmartSyncState = {
  item: StreamItem;
  status: "checking" | "syncing" | "error";
  message: string;
};

type SyncProgress = {
  status: "idle" | "queued" | "running" | "completed" | "failed";
  progress: number;
  completed: number;
  total: number;
  failed: number;
  message: string;
  run_id: string | null;
  scope: "all" | "stream";
  stream_id: string | null;
  updated_at: number;
};

function isSyncProgress(value: unknown): value is SyncProgress {
  if (!value || typeof value !== "object") return false;
  const progress = value as Record<string, unknown>;
  return (
    ["idle", "queued", "running", "completed", "failed"].includes(String(progress.status)) &&
    typeof progress.progress === "number" &&
    progress.progress >= 0 &&
    progress.progress <= 100 &&
    Number.isSafeInteger(progress.completed) &&
    Number.isSafeInteger(progress.total) &&
    Number.isSafeInteger(progress.failed) &&
    typeof progress.message === "string" &&
    (progress.run_id === null || typeof progress.run_id === "string") &&
    ["all", "stream"].includes(String(progress.scope)) &&
    (progress.stream_id === null || typeof progress.stream_id === "string") &&
    typeof progress.updated_at === "number"
  );
}

const PREPARED_STREAM_KEY = "stream-viewer-prepared-stream";
const STREAM_CACHE_KEY = "stream-viewer-streams-cache";

type PreparedStream = {
  child_url?: string;
  page_url?: string;
};

function rememberPreparedStream(id: string, resolved?: PreparedStream) {
  try {
    sessionStorage.setItem(
      PREPARED_STREAM_KEY,
      JSON.stringify({ id, at: Date.now(), child_url: resolved?.child_url, page_url: resolved?.page_url })
    );
  } catch {}
}

function takePreparedStream(id: string): PreparedStream | null {
  try {
    const raw = sessionStorage.getItem(PREPARED_STREAM_KEY);
    sessionStorage.removeItem(PREPARED_STREAM_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { id?: unknown; at?: unknown; child_url?: unknown; page_url?: unknown };
    if (value.id !== id || typeof value.at !== "number" || Date.now() - value.at >= 120_000) return null;
    return {
      child_url: typeof value.child_url === "string" ? value.child_url : undefined,
      page_url: typeof value.page_url === "string" ? value.page_url : undefined,
    };
  } catch {
    return null;
  }
}

const LIBRARY_PAGE_SIZE = 24;

type CachedStreamList = {
  items: StreamItem[];
  page: number;
  hasMore: boolean;
};

function loadCachedStreams(): CachedStreamList | null {
  try {
    const raw = sessionStorage.getItem(STREAM_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: unknown; items?: unknown; page?: unknown; hasMore?: unknown };
    if (typeof parsed.at !== "number" || Date.now() - parsed.at > 10 * 60_000 || !Array.isArray(parsed.items)) return null;
    return {
      items: parsed.items as StreamItem[],
      page: typeof parsed.page === "number" && parsed.page >= 1 ? parsed.page : 1,
      hasMore: parsed.hasMore === true,
    };
  } catch {
    return null;
  }
}

function saveCachedStreams(items: StreamItem[], page: number, hasMore: boolean) {
  try {
    sessionStorage.setItem(STREAM_CACHE_KEY, JSON.stringify({ at: Date.now(), items, page, hasMore }));
  } catch {}
}

function clearCachedStreams() {
  try {
    sessionStorage.removeItem(STREAM_CACHE_KEY);
    sessionStorage.removeItem(PREPARED_STREAM_KEY);
  } catch {}
}

export default function Viewer({ token, screen, onAuthFail, onLock }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const { state, actions } = usePlayer(videoRef, token);

  const [items, setItems] = useState<StreamItem[]>([]);
  const [apiPage, setApiPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const apiPageRef = useRef(1);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  apiPageRef.current = apiPage;
  hasMoreRef.current = hasMore;
  const [listState, setListState] = useState<ListState>("loading");
  const [listError, setListError] = useState("");
  const [active, setActive] = useState<StreamItem | null>(null);
  const [requestedId, setRequestedId] = useState<string | null>(null);
  const [openingVideo, setOpeningVideo] = useState<StreamItem | null>(null);
  const [theater, setTheater] = useState(false);
  const [activeNav, setActiveNav] = useState<"home" | "streams">("home");
  const autoSelectRef = useRef(false);
  const openingVideoRef = useRef(false);
  const openingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openingPanelRef = useRef<HTMLElement>(null);

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  useWakeLock(
    screen === "player" &&
      settings.keepAwake &&
      (state.phase === "playing" || state.phase === "buffering" || state.phase === "loading")
  );
  const [watched, setWatched] = useState<Watched>({});
  const [favorites, setFavorites] = useState<Favorites>({});
  const [progressMap, setProgressMap] = useState<ProgressMap>({});
  const progressRef = useRef<ProgressMap>({});
  progressRef.current = progressMap;
  const [smartSync, setSmartSync] = useState<SmartSyncState | null>(null);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [monitoringSync, setMonitoringSync] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<StreamItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const smartSyncRequestRef = useRef(0);
  const startupCheckRef = useRef(false);
  const autoRefreshRef = useRef<{ id: string; at: number } | null>(null);
  const loadStreamsRef = useRef<((forceRefresh?: boolean) => Promise<void>) | null>(null);
  const selectRef = useRef<((item: StreamItem, preResolved?: PreparedStream | null, resumeOverride?: number) => Promise<void>) | null>(null);
  const syncProgressRef = useRef<HTMLElement>(null);
  const deleteModalRef = useRef<HTMLElement>(null);
  const syncBlocking = syncProgress?.status === "queued" || syncProgress?.status === "running";
  const openingBlocking = !!openingVideo && !syncBlocking;
  const deleteBlocking = !!pendingDelete && !syncBlocking && !openingBlocking;
  const pageBlocking = syncBlocking || openingBlocking || deleteBlocking;

  useEffect(() => {
    setSettings(loadSettings());
    setWatched(loadWatched());
    setFavorites(loadFavorites());
    setProgressMap(loadProgress());
    // Warm up the hls.js chunk early so both playback and card hover previews start without JS delay.
    if (screen === "player") {
      void loadHls();
    } else {
      const warm = setTimeout(() => void loadHls(), 1200);
      return () => clearTimeout(warm);
    }
  }, [screen]);

  const handleToggleFavorite = useCallback((id: string) => {
    setFavorites(toggleFavorite(id));
  }, []);

  const handleDismissContinue = useCallback((id: string) => {
    setProgressMap(clearProgress(id));
  }, []);

  const requestDelete = useCallback((item: StreamItem) => {
    setDeleteError("");
    setPendingDelete(item);
  }, []);

  const cancelDelete = useCallback(() => {
    if (deleting) return;
    setPendingDelete(null);
    setDeleteError("");
  }, [deleting]);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete || deleting) return;
    const id = String(pendingDelete.id);
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await apiFetch(token, `/api/streams/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const data: any = await res.json().catch(() => ({}));
        throw new Error(data?.error ? String(data.error) : `Could not delete stream (HTTP ${res.status}).`);
      }
      setItems((prev) => {
        const next = prev.filter((it) => String(it.id) !== id);
        saveCachedStreams(next, apiPageRef.current, hasMoreRef.current);
        return next;
      });
      setProgressMap(clearProgress(id));
      setFavorites(removeFavorite(id));
      setPendingDelete(null);
      if (screen === "player" && active && String(active.id) === id) {
        router.push("/");
      }
    } catch (err) {
      if (err instanceof AuthError) {
        setPendingDelete(null);
        authFailRef.current();
      } else {
        setDeleteError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setDeleting(false);
    }
  }, [pendingDelete, deleting, token, screen, active, router]);

  useEffect(() => {
    if (!deleteBlocking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelDelete();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deleteBlocking, cancelDelete]);

  useEffect(() => {
    if (!pageBlocking) return;
    const previousOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    if (syncBlocking) syncProgressRef.current?.focus();
    else if (openingBlocking) openingPanelRef.current?.focus();
    else if (deleteBlocking) deleteModalRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
    };
  }, [pageBlocking, syncBlocking, openingBlocking, deleteBlocking]);

  useEffect(
    () => () => {
      if (openingTimeoutRef.current) clearTimeout(openingTimeoutRef.current);
    },
    []
  );

  // Track active nav section on library screen and bind "/" to quick search.
  useEffect(() => {
    if (screen !== "library") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      e.preventDefault();
      const input = document.getElementById("stream-search") as HTMLInputElement | null;
      if (input) {
        input.scrollIntoView({ behavior: "smooth", block: "center" });
        input.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const catalogEl = document.getElementById("streams");
    if (!catalogEl) return () => window.removeEventListener("keydown", onKeyDown);
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setActiveNav(entry.isIntersecting || entry.boundingClientRect.top < 120 ? "streams" : "home");
      },
      { rootMargin: "-100px 0px -55% 0px", threshold: 0 }
    );
    observer.observe(catalogEl);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      observer.disconnect();
    };
  }, [screen]);

  const [durations, setDurations] = useState<Durations>({});
  useEffect(() => setDurations(loadDurations()), []);
  const autoVlcRef = useRef(false);
  autoVlcRef.current = settings.autoVlc;

  // A stream counts as watched once it really starts playing (kept for 7 days).
  useEffect(() => {
    if (state.phase === "playing" && active) setWatched(markWatched(String(active.id)));
  }, [state.phase, active]);

  // Learn each stream's length and persist resume position every ~5s, on pause, and on leave.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !active) return;
    const id = String(active.id);
    let lastSavedAt = 0;
    const onDur = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) setDurations(saveDuration(id, v.duration));
    };
    const persistNow = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) {
        setProgressMap(saveProgress(id, v.currentTime || 0, v.duration));
      }
    };
    const onTime = () => {
      const now = Date.now();
      if (now - lastSavedAt < 5000) return;
      lastSavedAt = now;
      persistNow();
    };
    const onEnded = () => setProgressMap(clearProgress(id));
    v.addEventListener("durationchange", onDur);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("pause", persistNow);
    v.addEventListener("ended", onEnded);
    window.addEventListener("pagehide", persistNow);
    return () => {
      persistNow();
      v.removeEventListener("durationchange", onDur);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("pause", persistNow);
      v.removeEventListener("ended", onEnded);
      window.removeEventListener("pagehide", persistNow);
    };
  }, [active]);

  // Scene thumbnails for the scrub bar (built on this device, cached per stream).
  const [previewSrc, setPreviewSrc] = useState<PreviewSource | null>(null);
  const frames = useScenePreview(previewSrc, settings.scenePreview, state.phase === "playing", token);

  const ticketRef = useRef(0);
  const authFailRef = useRef(onAuthFail);
  useEffect(() => {
    authFailRef.current = onAuthFail;
  }, [onAuthFail]);

  const readSyncProgress = useCallback(async (): Promise<SyncProgress> => {
    const res = await apiFetch(token, "/api/sync/progress");
    const data: unknown = await res.json();
    if (!res.ok) {
      const message =
        data && typeof data === "object" && "error" in data
          ? String(data.error)
          : `Could not read sync progress (HTTP ${res.status}).`;
      throw new Error(message);
    }
    if (!isSyncProgress(data)) throw new Error("The Worker returned invalid sync progress.");
    return data;
  }, [token]);

  const onSyncStarted = useCallback((scope: "all" | "stream" = "all", streamId: string | null = null) => {
    clearCachedStreams();
    setSyncProgress((current) =>
      current && ["queued", "running"].includes(current.status)
        ? current
        : {
            status: "queued",
            progress: 0,
            completed: 0,
            total: 0,
            failed: 0,
            message: "Sync queued. Waiting for the GitHub workflow…",
            run_id: null,
            scope,
            stream_id: streamId,
            updated_at: Date.now(),
          }
    );
    setMonitoringSync(true);
  }, []);

  useEffect(() => {
    if (!monitoringSync) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let idleChecks = 0;
    let failedReads = 0;
    const schedule = (delay: number) => {
      timer = setTimeout(() => void poll(), delay);
    };
    const poll = async () => {
      try {
        const latest = await readSyncProgress();
        if (cancelled) return;
        failedReads = 0;
        if (latest.status === "idle") {
          idleChecks += 1;
          if (idleChecks < 150) {
            schedule(2_000);
            return;
          }
          setSyncProgress((current) =>
            current
              ? { ...current, status: "failed", message: "GitHub has not sent a progress update. Check the Actions run or retry from Settings." }
              : current
          );
          setMonitoringSync(false);
          return;
        }
        idleChecks = 0;
        setSyncProgress(latest);
        if (latest.status === "queued" || latest.status === "running") {
          schedule(2_000);
        } else {
          setMonitoringSync(false);
          if (latest.status === "completed") {
            clearCachedStreams();
            void loadStreamsRef.current?.(true);
          }
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof AuthError) {
          setMonitoringSync(false);
          authFailRef.current();
          return;
        }
        failedReads += 1;
        if (failedReads >= 6) {
          setSyncProgress((current) =>
            current
              ? { ...current, message: "Progress updates are temporarily unavailable. The sync may still be running." }
              : current
          );
          setMonitoringSync(false);
          return;
        }
        schedule(3_000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [monitoringSync, readSyncProgress]);

  const checkLibraryOnStartup = useCallback(
    async (item: StreamItem) => {
      try {
        clearCachedStreams();
        const current = await readSyncProgress();
        if (current.status === "queued" || current.status === "running") {
          setSyncProgress(current);
          setMonitoringSync(true);
          return;
        }

        const res = await apiFetch(token, "/api/sync/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stream_id: String(item.id) }),
        });
        const data: any = await res.json().catch(() => ({}));
        if (res.status === 202 && data?.syncing === true) {
          onSyncStarted();
          return;
        }
        if (!res.ok) throw new Error(data?.error ? String(data.error) : `Background stream check failed (HTTP ${res.status}).`);
        if (data?.ready !== true) throw new Error("The background stream check returned an invalid response.");
        setSyncProgress(null);
      } catch (err) {
        if (err instanceof AuthError) {
          authFailRef.current();
          return;
        }
        setSyncProgress({
          status: "failed",
          progress: 0,
          completed: 0,
          total: 0,
          failed: 0,
          message: `Background check failed: ${err instanceof Error ? err.message : String(err)}`,
          run_id: null,
          scope: "all",
          stream_id: null,
          updated_at: Date.now(),
        });
      }
    },
    [onSyncStarted, readSyncProgress, token]
  );

  const prepareSelectedStream = useCallback(
    async (item: StreamItem): Promise<PreparedStream | null> => {
      const requestId = ++smartSyncRequestRef.current;
      setSmartSync({ item, status: "checking", message: "Checking the stream and its first segment…" });
      try {
        for (let attempt = 0; attempt < 120; attempt++) {
          if (requestId !== smartSyncRequestRef.current) return null;
          const res = await apiFetch(token, `/api/streams/${encodeURIComponent(String(item.id))}/prepare`, {
            method: "POST",
          });
          const data = await res.json().catch(() => ({}));
          if (requestId !== smartSyncRequestRef.current) return null;
          if (res.ok && data?.ready === true) {
            setSmartSync(null);
            return {
              child_url: typeof data.child_url === "string" ? data.child_url : undefined,
              page_url: typeof data.page_url === "string" ? data.page_url : undefined,
            };
          }
          if (res.status === 202 && data?.syncing === true) {
            onSyncStarted(data.scope === "stream" ? "stream" : "all", data.scope === "stream" ? String(item.id) : null);
            setSmartSync({
              item,
              status: "syncing",
              message: data.deduplicated
                ? "A sync is already in progress. Waiting for fresh segments…"
                : "Expired segments found. Syncing this video before playback…",
            });
            await new Promise<void>((resolve) => setTimeout(resolve, 2_000));
            continue;
          }
          throw new Error(data?.error ? String(data.error) : `Could not check stream (HTTP ${res.status}).`);
        }
        throw new Error("Sync is taking longer than expected. You can retry from the home screen.");
      } catch (err) {
        if (requestId !== smartSyncRequestRef.current) return null;
        if (err instanceof AuthError) {
          setSmartSync(null);
          authFailRef.current();
        } else {
          setSmartSync({
            item,
            status: "error",
            message: err instanceof Error ? err.message : String(err),
          });
        }
        return null;
      }
    },
    [onSyncStarted, token]
  );

  const stopSmartSync = useCallback(() => {
    smartSyncRequestRef.current++;
    setSmartSync(null);
  }, []);

  const loadStreams = useCallback(async (forceRefresh = false) => {
    const cached = loadCachedStreams();
    if (cached && cached.items.length > 0 && !forceRefresh) {
      setItems(cached.items);
      setApiPage(cached.page);
      setHasMore(cached.hasMore);
      setListState("ready");
      return;
    }
    if (cached && cached.items.length > 0) {
      setItems(cached.items);
      setApiPage(cached.page);
      setHasMore(cached.hasMore);
      setListState("ready");
    } else {
      setListState("loading");
    }
    try {
      const qs = `page=1&page_size=${LIBRARY_PAGE_SIZE}${forceRefresh ? "&refresh=1" : ""}`;
      const res = await apiFetch(token, `/api/streams?${qs}`);
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = await res.json();
      const fresh = Array.isArray(data?.items) ? (data.items as StreamItem[]) : [];
      const more = Boolean(data?.has_more);
      setItems(fresh);
      setApiPage(1);
      setHasMore(more);
      saveCachedStreams(fresh, 1, more);
      setListState("ready");
    } catch (err) {
      if (err instanceof AuthError) return authFailRef.current();
      if (!cached || cached.items.length === 0) {
        setListError(err instanceof Error ? err.message : String(err));
        setListState("error");
      }
    }
  }, [token]);

  const loadMoreStreams = useCallback(async () => {
    if (!hasMoreRef.current || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const nextPage = apiPageRef.current + 1;
    try {
      const res = await apiFetch(token, `/api/streams?page=${nextPage}&page_size=${LIBRARY_PAGE_SIZE}`);
      if (!res.ok) return;
      const data = await res.json();
      const batch = Array.isArray(data?.items) ? (data.items as StreamItem[]) : [];
      const more = Boolean(data?.has_more) && batch.length > 0;
      setItems((prev) => {
        const seen = new Set(prev.map((it) => String(it.id)));
        const merged = [...prev, ...batch.filter((it) => !seen.has(String(it.id)))];
        saveCachedStreams(merged, nextPage, more);
        return merged;
      });
      setApiPage(nextPage);
      setHasMore(more);
    } catch (err) {
      if (err instanceof AuthError) authFailRef.current();
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [token]);

  useEffect(() => {
    loadStreamsRef.current = loadStreams;
  }, [loadStreams]);

  useEffect(() => {
    void loadStreams(false);
  }, [loadStreams]);

  useEffect(() => {
    if (screen !== "library" || listState !== "ready" || !items.length || startupCheckRef.current) return;
    startupCheckRef.current = true;
    void checkLibraryOnStartup(items[0]);
  }, [screen, listState, items, checkLibraryOnStartup]);

  useEffect(() => {
    if (screen === "player") {
      setRequestedId(new URLSearchParams(window.location.search).get("id"));
      openingVideoRef.current = false;
      setOpeningVideo(null);
      if (openingTimeoutRef.current) clearTimeout(openingTimeoutRef.current);
    }
  }, [screen]);

  const select = useCallback(
    async (item: StreamItem, preResolved: PreparedStream | null = null, resumeOverride?: number) => {
      const id = String(item.id);
      const ticket = ++ticketRef.current;
      setActive(item);
      setPreviewSrc(null);
      actions.begin("Starting stream…");
      try {
        const prepared = preResolved ?? takePreparedStream(id) ?? (await prepareSelectedStream(item));
        if (ticket !== ticketRef.current) return;
        if (!prepared) {
          actions.fail("The stream could not be prepared. Check the sync status and try again.");
          return;
        }
        let childUrl = prepared.child_url;
        let pageUrl = prepared.page_url ?? "";
        // Only hit /resolve if /prepare did not already return the decrypted playlist URL.
        if (!childUrl) {
          const res = await apiFetch(token, `/api/streams/${encodeURIComponent(id)}/resolve`, {
            method: "POST",
          });
          const data = await res.json().catch(() => ({}));
          if (ticket !== ticketRef.current) return;
          if (!res.ok || !data?.child_url) {
            actions.fail(data?.error ? String(data.error) : `Could not load stream (HTTP ${res.status})`);
            return;
          }
          childUrl = String(data.child_url);
          pageUrl = String(data.page_url ?? "");
        }
        if (autoVlcRef.current) {
          const url = withToken(API_BASE + proxyPath(childUrl, pageUrl), token);
          actions.openExternal(url);
          setWatched(markWatched(id));
          window.location.href = vlcLink(url);
          return;
        }
        setPreviewSrc({
          key: id,
          url: API_BASE + proxyPath(childUrl, pageUrl),
          previewUrl: `${API_BASE}/api/streams/${encodeURIComponent(id)}/preview.m3u8`,
        });
        const startPosition =
          resumeOverride && resumeOverride > 2 ? resumeOverride : progressRef.current[id]?.time;
        await actions.play({
          childUrl,
          referer: pageUrl,
          preferNative: isUhd(item),
          startPosition,
          onExpired: (resumeAt: number) => {
            if (ticket !== ticketRef.current) return;
            const prev = autoRefreshRef.current;
            // Limit automatic recovery to once per stream every 5 minutes to prevent loops.
            if (prev && prev.id === id && Date.now() - prev.at < 5 * 60_000) {
              actions.fail("Playback interrupted by upstream server (403). Tap Try again or sync from Settings.");
              return;
            }
            autoRefreshRef.current = { id, at: Date.now() };
            clearCachedStreams();
            const dur = videoRef.current?.duration || item.duration || 0;
            if (resumeAt > 2 && Number.isFinite(dur) && dur > 0) {
              setProgressMap(saveProgress(id, resumeAt, dur));
            }
            void (async () => {
              const refreshTicket = ++ticketRef.current;
              actions.begin(t.linkExpiredRefreshing);
              const fresh = await prepareSelectedStream(item);
              if (refreshTicket !== ticketRef.current) return;
              if (!fresh) {
                actions.fail("The stream could not be refreshed. Check the sync status and try again.");
                return;
              }
              await selectRef.current?.(item, fresh, resumeAt);
            })();
          },
        });
      } catch (err) {
        if (err instanceof AuthError) return authFailRef.current();
        if (ticket === ticketRef.current) actions.fail(err instanceof Error ? err.message : String(err));
      }
    },
    [token, actions, prepareSelectedStream, t.linkExpiredRefreshing]
  );

  selectRef.current = select;

  useEffect(() => {
    if (screen !== "player" || listState !== "ready" || !requestedId || autoSelectRef.current) return;
    const existing = items.find((stream) => String(stream.id) === requestedId);
    if (existing) {
      autoSelectRef.current = true;
      void select(existing);
      return;
    }
    // Deep link or stream on a later page: fetch only that 1 row by UUID.
    autoSelectRef.current = true;
    void (async () => {
      try {
        const res = await apiFetch(token, `/api/streams/${encodeURIComponent(requestedId)}`);
        if (!res.ok) {
          actions.fail(`Stream not found (HTTP ${res.status}).`);
          return;
        }
        const data = await res.json().catch(() => ({}));
        const fetched = data?.item as StreamItem | undefined;
        if (!fetched) {
          actions.fail("Stream not found.");
          return;
        }
        setItems((prev) => (prev.some((x) => String(x.id) === String(fetched.id)) ? prev : [fetched, ...prev]));
        await select(fetched);
      } catch (err) {
        if (err instanceof AuthError) return authFailRef.current();
        actions.fail(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [screen, listState, requestedId, items, select, token, actions]);

  const openPlayer = useCallback(
    async (item: StreamItem) => {
      if (openingVideoRef.current) return;
      openingVideoRef.current = true;
      setOpeningVideo(item);
      void loadHls(); // warm up hls.js chunk in parallel with /prepare
      let navigationRequested = false;
      try {
        const prepared = await prepareSelectedStream(item);
        if (!prepared) return;
        rememberPreparedStream(String(item.id), prepared);
        router.push(`/watch/?id=${encodeURIComponent(String(item.id))}`);
        navigationRequested = true;
        openingTimeoutRef.current = setTimeout(() => {
          if (screen !== "library" || !openingVideoRef.current) return;
          openingVideoRef.current = false;
          setOpeningVideo(null);
          setSmartSync({ item, status: "error", message: "The player did not open. Please try selecting the video again." });
        }, 30_000);
      } catch (err) {
        setSmartSync({
          item,
          status: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (!navigationRequested) {
          openingVideoRef.current = false;
          setOpeningVideo(null);
        }
      }
    },
    [prepareSelectedStream, router, screen]
  );

  const selectFromPlaylist = useCallback(
    async (item: StreamItem) => {
      if (openingVideoRef.current) return;
      openingVideoRef.current = true;
      setOpeningVideo(item);
      try {
        const prepared = await prepareSelectedStream(item);
        if (!prepared) return;
        router.replace(`/watch/?id=${encodeURIComponent(String(item.id))}`);
        await select(item, prepared);
      } finally {
        openingVideoRef.current = false;
        setOpeningVideo(null);
      }
    },
    [prepareSelectedStream, router, select]
  );

  const durationOf = (i: StreamItem) => i.duration ?? durations[String(i.id)];
  const activeIndex = active ? items.findIndex((i) => String(i.id) === String(active.id)) : -1;
  const title = active
    ? active.title || `#${activeIndex + 1} · ${active.resolution || "unknown"}`
    : t.noStreamSelected;

  const playNext = useCallback(() => {
    if (activeIndex < 0 || activeIndex >= items.length - 1) return;
    const next = items[activeIndex + 1];
    void selectFromPlaylist(next);
  }, [activeIndex, items, selectFromPlaylist]);

  const scrollHome = useCallback(() => {
    setActiveNav("home");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const scrollRecent = useCallback(() => {
    document.getElementById("recent")?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const browseStreams = useCallback(() => {
    setActiveNav("streams");
    document.getElementById("streams")?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const focusSearch = useCallback(() => {
    setActiveNav("streams");
    const input = document.getElementById("stream-search") as HTMLInputElement | null;
    if (input) {
      input.scrollIntoView({ behavior: "smooth", block: "center" });
      input.focus({ preventScroll: true });
    }
  }, []);

  return (
    <main
      className={`app page-enter${screen === "library" ? " app--library" : " app--player"}${theater ? " app--theater" : ""}`}
      id="home"
    >
      <div className="app__content" inert={pageBlocking ? true : undefined}>
        <header className="topbar">
          <div className="topbar__inner">
            <div className="topbar__left">
              {screen === "player" ? (
                <button type="button" className="btn btn--ghost topbar__back" onClick={() => router.push("/")}>
                  <ArrowLeftIcon size={17} />
                  <span>{t.library}</span>
                </button>
              ) : (
                <button type="button" className="brand brand--button" onClick={scrollHome} aria-label="Stream Viewer Home">
                  <span className="brand__logo">
                    <FilmIcon size={20} />
                  </span>
                  <span className="brand__title">Stream Viewer</span>
                </button>
              )}

              {screen === "library" && (
                <nav className="topbar__nav" aria-label={t.primaryNavLabel}>
                  <button
                    type="button"
                    className={"topbar__nav-link" + (activeNav === "home" ? " topbar__nav-link--active" : "")}
                    onClick={scrollHome}
                  >
                    {t.home}
                  </button>
                  <button type="button" className="topbar__nav-link" onClick={scrollRecent}>
                    {t.newTab}
                  </button>
                  <button
                    type="button"
                    className={"topbar__nav-link" + (activeNav === "streams" ? " topbar__nav-link--active" : "")}
                    onClick={browseStreams}
                  >
                    {t.library}
                  </button>
                </nav>
              )}
            </div>

            {screen === "player" && (
              <div className="topbar__crumb" aria-hidden="true">
                <span className="topbar__crumb-brand">Stream Viewer</span>
                <span className="topbar__crumb-sep">/</span>
                <span className="topbar__crumb-title">{title}</span>
              </div>
            )}

            <div className="topbar__right">
              {screen === "library" && (
                <button
                  type="button"
                  className="topbar__search-trigger"
                  aria-label={t.searchStreamsLabel}
                  onClick={focusSearch}
                >
                  <SearchIcon size={16} />
                  <span className="topbar__search-text">{t.searchLibrary}</span>
                  <kbd className="topbar__search-kbd">/</kbd>
                </button>
              )}

              <ThemeSwitcher
                settings={settings}
                token={token}
                onSyncStart={onSyncStarted}
                onChange={(patch) => {
                  const next = { ...settings, ...patch };
                  setSettings(next);
                  saveSettings(next);
                }}
              />

              <button
                type="button"
                className="btn btn--ghost topbar__lock"
                onClick={onLock}
                aria-label={t.lockLibrary}
                title={t.lockLibrary}
              >
                <LockIcon size={16} />
                <span className="topbar__lock-label">{t.lock}</span>
              </button>
            </div>
          </div>
        </header>

        {screen === "library" && (
          <>
            <FeaturedHero
              items={items}
              token={token}
              durations={durations}
              favorites={favorites}
              loading={listState === "loading"}
              onPlay={openPlayer}
              onBrowse={browseStreams}
              onToggleFavorite={handleToggleFavorite}
            />
            <ContinueWatching
              items={items}
              token={token}
              progress={progressMap}
              onPlay={openPlayer}
              onDismiss={handleDismissContinue}
            />
            <NewVideos
              items={items}
              token={token}
              durations={durations}
              watched={watched}
              progress={progressMap}
              favorites={favorites}
              loading={listState === "loading"}
              onPlay={openPlayer}
              onToggleFavorite={handleToggleFavorite}
              onDelete={settings.allowDelete ? requestDelete : undefined}
            />
          </>
        )}

        {smartSync && (
          <div className="auto-sync" role={smartSync.status === "error" ? "alert" : "status"}>
            {smartSync.status !== "error" && <span className="spinner spinner--sm" aria-hidden="true" />}
            <div className="auto-sync__text">
              <strong>{smartSync.status === "error" ? t.couldNotPrepare : `${t.preparingVideoPrefix} ${smartSync.item.title || t.streamFallback}`}</strong>
              <span>{smartSync.message}</span>
            </div>
            <div className="auto-sync__actions">
              {smartSync.status === "error" ? (
                <button
                  type="button"
                  onClick={() => (screen === "library" ? void openPlayer(smartSync.item) : void select(smartSync.item))}
                >
                  {t.retry}
                </button>
              ) : (
                <button type="button" onClick={stopSmartSync}>
                  {t.cancel}
                </button>
              )}
            </div>
          </div>
        )}

        <div className={`layout layout--${screen}${theater ? " layout--theater" : ""}`}>
          {screen === "player" ? (
            <>
              <div className="player-col">
                <Player
                  videoRef={videoRef}
                  state={state}
                  title={title}
                  frames={frames}
                  duration={active ? formatDuration(durationOf(active)) : ""}
                  badge={active?.label || active?.resolution || "IDLE"}
                  resolution={active?.resolution}
                  nextTitle={activeIndex >= 0 && activeIndex < items.length - 1 ? items[activeIndex + 1]?.title || `Stream ${activeIndex + 2}` : undefined}
                  poster={active?.thumb ? withToken(active.thumb, token) : null}
                  isSaved={active ? Boolean(favorites[String(active.id)]) : false}
                  onToggleFavorite={active ? () => handleToggleFavorite(String(active.id)) : undefined}
                  onDelete={settings.allowDelete && active ? () => requestDelete(active) : undefined}
                  theater={theater}
                  onToggleTheater={() => setTheater((t) => !t)}
                  onRetry={() => {
                    if (!active) return;
                    autoRefreshRef.current = null;
                    void select(active);
                  }}
                  onResume={actions.resume}
                  onNext={activeIndex >= 0 && activeIndex < items.length - 1 ? playNext : undefined}
                  getDebug={actions.getDebug}
                  getExternalUrl={actions.getExternalUrl}
                />
              </div>
              <PlayerPlaylist
                items={items}
                currentId={active ? String(active.id) : null}
                token={token}
                durations={durations}
                watched={watched}
                hasMore={hasMore}
                loadingMore={loadingMore}
                onLoadMore={() => void loadMoreStreams()}
                onSelect={selectFromPlaylist}
              />
            </>
          ) : (
            <StreamList
              items={items}
              listState={listState}
              listError={listError}
              token={token}
              watched={watched}
              durations={durations}
              progress={progressMap}
              favorites={favorites}
              activeId={active ? String(active.id) : null}
              hasMore={hasMore}
              loadingMore={loadingMore}
              onLoadMore={() => void loadMoreStreams()}
              onSelect={openPlayer}
              onToggleFavorite={handleToggleFavorite}
              onDelete={settings.allowDelete ? requestDelete : undefined}
              onReload={() => void loadStreams(true)}
            />
          )}
        </div>

        {screen === "library" && (
          <BottomNav
            activeTab={activeNav}
            onHome={scrollHome}
            onStreams={browseStreams}
            onSearch={focusSearch}
            onAccount={onLock}
          />
        )}
      </div>

      {pageBlocking && (
        <div
          className="sync-backdrop"
          aria-hidden="true"
          onClick={deleteBlocking ? cancelDelete : undefined}
        />
      )}

      {deleteBlocking && pendingDelete && (
        <aside
          className="confirm-dialog"
          ref={deleteModalRef}
          tabIndex={-1}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-dialog-title"
          aria-describedby="delete-dialog-desc"
        >
          <span className="confirm-dialog__icon" aria-hidden="true">
            <TrashIcon size={22} />
          </span>
          <span className="eyebrow">{t.deletePermanent}</span>
          <h2 id="delete-dialog-title">{t.deleteConfirmTitle}</h2>
          <p id="delete-dialog-desc" className="confirm-dialog__desc">
            <strong>{pendingDelete.title || `${t.streamFallback} #${pendingDelete.id}`}</strong> {t.deleteConfirmBody}
          </p>
          {deleteError && (
            <p className="gate__error confirm-dialog__error" role="alert">
              <AlertIcon size={15} />
              <span>{deleteError}</span>
            </p>
          )}
          <div className="confirm-dialog__actions">
            <button type="button" className="btn btn--ghost" disabled={deleting} onClick={cancelDelete}>
              {t.cancel}
            </button>
            <button type="button" className="btn btn--danger" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting ? <span className="spinner spinner--sm" aria-hidden="true" /> : <TrashIcon size={15} />}
              <span>{deleting ? t.deleting : t.deleteAction}</span>
            </button>
          </div>
        </aside>
      )}

      {openingBlocking && openingVideo && (
        <aside
          className="video-opening"
          ref={openingPanelRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="video-opening-title"
          aria-describedby="video-opening-message"
        >
          <span className="spinner" aria-hidden="true" />
          <span className="eyebrow">{t.preparingStream}</span>
          <strong id="video-opening-title">{openingVideo.title || t.preparingStream}</strong>
          <span id="video-opening-message">{t.checkingOpening}</span>
        </aside>
      )}

      {syncProgress && syncProgress.status !== "idle" && (
        <aside
          className={`sync-progress sync-progress--${syncProgress.status}`}
          ref={syncProgressRef}
          tabIndex={-1}
          role={syncBlocking ? "dialog" : syncProgress.status === "failed" ? "alert" : "status"}
          aria-modal={syncBlocking}
          aria-labelledby="sync-progress-heading"
          aria-describedby="sync-progress-message"
          aria-live="polite"
        >
          <div className="sync-progress__head">
            <div className="sync-progress__title">
              <span className="eyebrow eyebrow--accent">
                {syncProgress.status === "queued"
                  ? t.syncGettingReady
                  : syncProgress.status === "running"
                  ? t.syncInProgress
                  : syncProgress.status === "completed"
                  ? t.syncComplete
                  : t.syncNeedsAttention}
              </span>
              <strong id="sync-progress-heading">
                {syncProgress.scope === "all" ? t.refreshingLibrary : t.refreshingSegments}
              </strong>
            </div>
            <span className="sync-progress__value">{syncProgress.progress}%</span>
            {!syncBlocking && (
              <button
                type="button"
                className="sync-progress__dismiss"
                aria-label={t.dismissSync}
                onClick={() => setSyncProgress(null)}
              >
                <CloseIcon size={16} />
              </button>
            )}
          </div>
          <div
            className="sync-progress__track"
            role="progressbar"
            aria-label="GitHub sync progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={syncProgress.progress}
          >
            <span style={{ width: `${syncProgress.progress}%` }} />
          </div>
          <div className="sync-progress__foot">
            <span id="sync-progress-message">{syncProgress.message}</span>
            {syncProgress.total > 0 && (
              <span className="sync-progress__count">
                {syncProgress.completed}/{syncProgress.total} {t.videosLabel}
                {syncProgress.failed ? ` · ${syncProgress.failed} ${t.failedLabel}` : ""}
              </span>
            )}
          </div>
        </aside>
      )}
    </main>
  );
}
