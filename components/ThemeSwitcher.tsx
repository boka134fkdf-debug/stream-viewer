"use client";

import { useEffect, useRef, useState } from "react";
import type { Settings } from "../lib/settings";
import { CheckIcon, SettingsIcon } from "./Icons";
import SyncButton from "./SyncButton";

export const THEME_KEY = "stream-viewer-theme";

const THEMES = [
  { id: "cozy", label: "Cinema", swatch: "#e11d48", bar: "#06060a" },
  { id: "light", label: "Studio", swatch: "#be123c", bar: "#f8f9fc" },
  { id: "lavender", label: "Amethyst", swatch: "#a78bfa", bar: "#0e0c1a" },
  { id: "ocean", label: "Ocean", swatch: "#38bdf8", bar: "#08121d" },
  { id: "mint", label: "Mint", swatch: "#0f766e", bar: "#f2fbf7" },
  { id: "sunset", label: "Amber", swatch: "#f59e0b", bar: "#140d0a" },
] as const;

function apply(id: string) {
  const t = THEMES.find((x) => x.id === id) ?? THEMES[0];
  document.documentElement.dataset.theme = t.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bar);
  return t.id;
}

/** Theme & playback settings popover, persisted locally on this device. */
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
      <button
        type="button"
        className="btn btn--ghost mood__btn"
        aria-expanded={open}
        aria-controls="mood-panel"
        aria-label={onAutoVlc ? "Settings and theme" : "Color theme"}
        onClick={() => setOpen((o) => !o)}
      >
        <SettingsIcon size={17} />
        <span className="mood__btn-label">{onAutoVlc ? "Settings" : "Theme"}</span>
      </button>
      {open && (
        <div id="mood-panel" className="mood__panel" role="dialog" aria-label={onAutoVlc ? "Settings" : "Color theme"}>
          <div className="mood__head">
            <h2>{onAutoVlc ? "Preferences" : "Appearance"}</h2>
            <p className="eyebrow">Saved on this device</p>
          </div>
          <div className="mood__grid" role="group" aria-label="Theme presets">
            {THEMES.map((t) => {
              const selected = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  className="mood__opt"
                  aria-pressed={selected}
                  onClick={() => choose(t.id)}
                >
                  <span className="mood__swatch" style={{ background: t.swatch }} aria-hidden="true">
                    {selected && <CheckIcon size={12} />}
                  </span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
          {settings && onChange && (
            <div className="mood__section">
              {token && (
                <div className="mood__group">
                  <p className="eyebrow">Library Sync</p>
                  <SyncButton token={token} onStarted={onSyncStart} />
                </div>
              )}
              <div className="mood__group">
                <p className="eyebrow">Playback</p>
                <label className="switch">
                  <span>
                    <strong>Open in VLC automatically</strong>
                    <span className="switch__hint">Hand streams directly to VLC. Helpful for AV1 on older iPhones.</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={settings.autoVlc}
                    onChange={(e) => onChange({ autoVlc: e.target.checked })}
                  />
                </label>
                <label className="switch">
                  <span>
                    <strong>Scene preview filmstrip</strong>
                    <span className="switch__hint">Generates hover & scrub thumbnails in the background. Uses extra data.</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={settings.scenePreview}
                    onChange={(e) => onChange({ scenePreview: e.target.checked })}
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
