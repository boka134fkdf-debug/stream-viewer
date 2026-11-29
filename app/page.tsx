"use client";

import Hls from "hls.js";
import { useCallback, useEffect, useRef, useState } from "react";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/$/, "");
const TOKEN_KEY = "stream_viewer_token";

type StreamItem = {
  id: string | number;
  label?: string;
  resolution?: string;
  status?: string;
  created_at?: string;
};

/** iPhone / iPad (iPadOS reports itself as MacIntel with touch). */
function isAppleMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/** Desktop Safari (not Chrome/Edge/Firefox/Android, which also mention "Safari" in the UA). */
function isDesktopSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  return /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);
}

type Engine = "native" | "hls";
const NATIVE_START_TIMEOUT_MS = 15000;

export default function Page() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [gateError, setGateError] = useState("");

  useEffect(() => {
    try {
      setToken(localStorage.getItem(TOKEN_KEY));
    } catch {}
    setReady(true);
  }, []);

  if (!ready) return null;

  if (!token) {
    return (
      <form
        className="panel gate"
        onSubmit={(e) => {
          e.preventDefault();
          const t = draft.trim();
          if (!t) return;
          try {
            localStorage.setItem(TOKEN_KEY, t);
          } catch {}
          setGateError("");
          setToken(t);
        }}
      >
        <strong>Private viewer</strong>
        <input
          type="password"
          placeholder="Access token"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoFocus
        />
        <button type="submit">Unlock</button>
        {gateError && <div className="error">{gateError}</div>}
      </form>
    );
  }

  return (
    <Viewer
      token={token}
      onAuthFail={() => {
        try {
          localStorage.removeItem(TOKEN_KEY);
        } catch {}
        setGateError("Token rejected");
        setToken(null);
      }}
      onLogout={() => {
        try {
          localStorage.removeItem(TOKEN_KEY);
        } catch {}
        setToken(null);
      }}
    />
  );
}

function Viewer({
  token,
  onAuthFail,
  onLogout,
}: {
  token: string;
  onAuthFail: () => void;
  onLogout: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const attemptRef = useRef(0);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [items, setItems] = useState<StreamItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeLabel, setActiveLabel] = useState("IDLE");
  const [status, setStatus] = useState("Select a stream on the right to play");

  const api = useCallback(
    async (path: string, init?: RequestInit) => {
      const res = await fetch(API_BASE + path, {
        ...init,
        headers: { ...(init?.headers || {}), Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onAuthFail();
        throw new Error("Unauthorized");
      }
      return res;
    },
    [token, onAuthFail]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStatus("Loading stream list...");
      try {
        const res = await api("/api/streams");
        const data = await res.json();
        if (cancelled) return;
        const list: StreamItem[] = data.items || [];
        setItems(list);
        setStatus(list.length ? "Select a stream to play" : "No streams found");
      } catch (err) {
        if (!cancelled) setStatus("Request error: " + err);
      }
    })();
    return () => {
      cancelled = true;
      hlsRef.current?.destroy();
    };
  }, [api]);

  useEffect(() => {
    return () => {
      attemptRef.current++;
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      hlsRef.current?.destroy();
    };
  }, []);

  function stopPlayback() {
    const video = videoRef.current;
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    hlsRef.current?.destroy();
    hlsRef.current = null;
    if (video) {
      video.onerror = null;
      video.onplaying = null;
      video.onloadedmetadata = null;
      video.removeAttribute("src");
      video.load();
    }
  }

  /** Browser's own HLS player (Safari / iOS / iPadOS, some Android). Handles HEVC / 4K on Apple devices. */
  function startNative(video: HTMLVideoElement, proxied: string, fail: (reason: string) => void) {
    const clearWatchdog = () => {
      if (watchdogRef.current) {
        clearTimeout(watchdogRef.current);
        watchdogRef.current = null;
      }
    };
    video.onerror = () => {
      clearWatchdog();
      fail("native player error");
    };
    video.onloadedmetadata = clearWatchdog;
    video.onplaying = () => {
      clearWatchdog();
      setStatus("Playing stream");
    };
    // Some devices never fire an error for an unsupported stream, so give up after a timeout.
    watchdogRef.current = setTimeout(() => fail("native player timed out"), NATIVE_START_TIMEOUT_MS);
    // Native HLS cannot set headers, so the token goes in the query string.
    video.src = `${proxied}&t=${encodeURIComponent(token)}`;
    video.play().catch(() => setStatus("Ready — tap play to start"));
  }

  /** hls.js (Chrome, Edge, Firefox, Android, most desktop browsers) with error recovery. */
  function startHlsJs(video: HTMLVideoElement, proxied: string, fail: (reason: string) => void) {
    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      manifestLoadingMaxRetry: 3,
      levelLoadingMaxRetry: 3,
      fragLoadingMaxRetry: 4,
      // Every playlist / segment request carries the token as a header.
      xhrSetup: (xhr) => xhr.setRequestHeader("Authorization", `Bearer ${token}`),
    });
    hlsRef.current = hls;
    let netRetries = 0;
    let mediaRecoveries = 0;

    hls.loadSource(proxied);
    hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      setStatus("Playing stream");
      video.play().catch(() => setStatus("Ready — click play to start"));
    });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (!data.fatal) return;

      // The device cannot decode this codec through MSE -> hand over to another engine.
      if (
        data.details === Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR ||
        data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR
      ) {
        fail("codec not supported (" + data.details + ")");
        return;
      }
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 3) {
        netRetries++;
        setStatus(`Network error, retrying (${netRetries}/3)...`);
        hls.startLoad();
        return;
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 2) {
        mediaRecoveries++;
        setStatus("Media error, recovering...");
        if (mediaRecoveries === 2) hls.swapAudioCodec();
        hls.recoverMediaError();
        return;
      }
      fail(data.details);
    });
  }

  function playProxiedM3u8(childUrl: string, referer: string) {
    const video = videoRef.current;
    if (!video) return;
    const qs = `url=${encodeURIComponent(childUrl)}&ref=${encodeURIComponent(referer)}`;
    const proxied = `${API_BASE}/proxy?${qs}`;

    const attempt = ++attemptRef.current; // ignore callbacks from a previous stream
    stopPlayback();

    const nativeOk = !!video.canPlayType("application/vnd.apple.mpegurl");
    const hlsOk = Hls.isSupported();

    // Apple devices go native first (best HEVC / 4K support); everyone else starts with hls.js.
    // If the first engine fails, the other one is tried automatically.
    const preferNative = nativeOk && (isAppleMobile() || isDesktopSafari() || !hlsOk);
    const order: Engine[] = preferNative ? ["native", "hls"] : ["hls", "native"];
    const engines = order.filter((e) => (e === "native" ? nativeOk : hlsOk));

    if (engines.length === 0) {
      setStatus("HLS is not supported in this browser.");
      return;
    }

    const run = (i: number) => {
      if (attempt !== attemptRef.current) return;
      const engine = engines[i];
      const fail = (reason: string) => {
        if (attempt !== attemptRef.current) return;
        if (i + 1 < engines.length) {
          stopPlayback();
          setStatus(`${reason} — trying ${engines[i + 1] === "native" ? "native" : "hls.js"} player...`);
          run(i + 1);
        } else {
          stopPlayback();
          setStatus(`Playback error: ${reason}. This device may not support this stream's codec or resolution.`);
        }
      };
      if (engine === "native") startNative(video, proxied, fail);
      else startHlsJs(video, proxied, fail);
    };
    run(0);
  }

  async function selectStream(item: StreamItem) {
    const id = String(item.id);
    setActiveId(id);
    setActiveLabel(item.label || item.resolution || "STREAM");
    setStatus(`Resolving stream ${id}...`);
    try {
      const res = await api(`/api/streams/${encodeURIComponent(id)}/resolve`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setStatus("Resolve failed: " + (data.error || res.status));
        return;
      }
      setStatus("Loading playlist...");
      playProxiedM3u8(data.child_url, data.page_url);
    } catch (err) {
      setStatus("Request error: " + err);
    }
  }

  return (
    <div className="layout">
      <div className="panel">
        <video ref={videoRef} controls autoPlay playsInline />
        <div className="player-bar">
          <span>{status}</span>
          <span className="badge">{activeLabel}</span>
        </div>
      </div>

      <div className="panel">
        <div className="sidebar-header">
          <span>Streams</span>
          <span className="sub">
            {items.length} items ·{" "}
            <button className="link-btn" onClick={onLogout}>
              lock
            </button>
          </span>
        </div>
        <div className="stream-list">
          {items.map((item, idx) => (
            <button
              key={String(item.id)}
              className={"stream-item" + (activeId === String(item.id) ? " active" : "")}
              onClick={() => selectStream(item)}
            >
              <div className="item-top">
                <strong>
                  #{idx + 1} · {item.resolution || "unknown"}
                </strong>
                <span className="badge">{item.label || "N/A"}</span>
              </div>
              <div className="sub">id: {String(item.id)}</div>
              <div className="sub">
                status: {item.status || "unknown"} · {item.created_at || ""}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}