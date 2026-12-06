"use client";

import { useEffect, useRef, useState } from "react";
import type { Settings } from "../lib/settings";
import SyncButton from "./SyncButton";

export const THEME_KEY = "stream-viewer-theme";

const THEMES = [
  { id: "cozy", label: "Midnight", swatch: "#e8b64a", bar: "#0a0c12" },
  { id: "light", label: "Light", swatch: "#bf5b7e", bar: "#fff8fa" },
  { id: "lavender", label: "Lavender", swatch: "#bea4f5", bar: "#191627" },
  { id: "ocean", label: "Ocean", swatch: "#69c9dd", bar: "#0f1b27" },
  { id: "mint", label: "Mint", swatch: "#429167", bar: "#f0faf4" },
  { id: "sunset", label: "Sunset", swatch: "#ffa66f", bar: "#26171f" },
] as const;

function apply(id: string) {
  const t = THEMES.find((x) => x.id === id) ?? THEMES[0];
  document.documentElement.dataset.theme = t.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bar);
  return t.id;
}

/** "Color mood" picker, same six moods as the offline library. Saved on this device. */
export default function ThemeSwitcher({
  settings,
  onChange,
  token,
  onSyncStart,
}: {
  settings?: Settings;
  onChange?: (patch: Partial<Settings>) => void;
  token?: string;
  onSyncStart?: () => void;
} = {}) {
  const onAutoVlc = onChange;
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState("cozy");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme || "cozy");
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function choose(id: string) {
    setTheme(apply(id));
    try {
      localStorage.setItem(THEME_KEY, id);
    } catch {}
  }

  return (
    <div className="mood" ref={root}>
      <button type="button" className="btn mood__btn" aria-expanded={open} aria-controls="mood-panel" onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /><path d="m19.4 15 .1.1a1.8 1.8 0 0 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .9v.2a1.8 1.8 0 0 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.9l-.1.1a1.8 1.8 0 0 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.9-3H3.7a1.8 1.8 0 0 1 0-3.6h.2a1.8 1.8 0 0 0 .9-3l-.1-.1a1.8 1.8 0 0 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.9v-.2a1.8 1.8 0 0 1 3.6 0v.2a1.8 1.8 0 0 0 3 .9l.1-.1a1.8 1.8 0 0 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .9 3h.2a1.8 1.8 0 0 1 0 3.6h-.2a1.8 1.8 0 0 0-.9 3Z" /></svg>
        {onAutoVlc ? "Settings" : "Mood"}
      </button>
      {open && (
        <div id="mood-panel" className="mood__panel" role="dialog" aria-label="Color mood">
          <div className="mood__head">
            <h2>{onAutoVlc ? "Settings" : "Make it yours"}</h2>
            <p className="eyebrow">Saved on this device</p>
          </div>
          <div className="mood__grid">
            {THEMES.map((t) => (
              <button key={t.id} type="button" className="mood__opt" aria-pressed={theme === t.id} onClick={() => choose(t.id)}>
                <span className="mood__swatch" style={{ background: t.swatch }} aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
          {settings && onChange && (
            <div className="mood__section">
              {token && (
                <>
                  <p className="eyebrow">Library</p>
                  <SyncButton token={token} onStarted={onSyncStart} />
                </>
              )}
              <p className="eyebrow">Playback</p>
              <label className="switch">
                <span>
                  <strong>Open in VLC automatically</strong>
                  <span className="muted">Hand the stream to VLC when you select it. Needed for AV1 on older iPhones.</span>
                </span>
                <input type="checkbox" role="switch" checked={settings.autoVlc} onChange={(e) => onChange({ autoVlc: e.target.checked })} />
              </label>
              <label className="switch">
                <span>
                  <strong>Scene preview on the seek bar</strong>
                  <span className="muted">Builds a filmstrip once per stream in the background. Uses extra data; turn off on slow connections.</span>
                </span>
                <input type="checkbox" role="switch" checked={settings.scenePreview} onChange={(e) => onChange({ scenePreview: e.target.checked })} />
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
