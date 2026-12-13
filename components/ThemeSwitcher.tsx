"use client";

import { useEffect, useRef, useState } from "react";
import type { Settings } from "../lib/settings";
import { CheckIcon, SettingsIcon } from "./Icons";
import SyncButton from "./SyncButton";

export const THEME_KEY = "stream-viewer-theme";
export const STYLE_KEY = "stream-viewer-style";

const THEMES = [
  { id: "cozy", label: "Cinema", swatch: "#f43f5e", bar: "#070910" },
  { id: "light", label: "Studio", swatch: "#d91a4a", bar: "#ebf0fa" },
  { id: "lavender", label: "Amethyst", swatch: "#a78bfa", bar: "#0e0b1a" },
  { id: "ocean", label: "Ocean", swatch: "#38bdf8", bar: "#06121e" },
  { id: "mint", label: "Mint", swatch: "#0f766e", bar: "#e5f5ed" },
  { id: "sunset", label: "Amber", swatch: "#fb923c", bar: "#150c0c" },
] as const;

const UI_STYLES = [
  { id: "liquid", label: "Liquid Glass", hint: "iOS 26 specular & fluid" },
  { id: "glass", label: "Normal Glass", hint: "Clean subtle frosted" },
  { id: "glassmorphism", label: "Glassmorphism", hint: "Vibrant frosted glow" },
  { id: "cinema", label: "OLED Solid", hint: "Deep matte contrast" },
  { id: "minimal", label: "Minimal Flat", hint: "Crisp & distraction-free" },
] as const;

function applyTheme(id: string) {
  const t = THEMES.find((x) => x.id === id) ?? THEMES[0];
  document.documentElement.dataset.theme = t.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bar);
  return t.id;
}

function applyStyle(id: string) {
  const s = UI_STYLES.find((x) => x.id === id) ?? UI_STYLES[0];
  document.documentElement.dataset.style = s.id;
  return s.id;
}

/** Theme, UI material style, and playback settings popover, persisted locally on this device. */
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
  const [uiStyle, setUiStyle] = useState("liquid");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme || "cozy");
    setUiStyle(document.documentElement.dataset.style || "liquid");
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

  function chooseTheme(id: string) {
    setTheme(applyTheme(id));
    try {
      localStorage.setItem(THEME_KEY, id);
    } catch {}
  }

  function chooseStyle(id: string) {
    setUiStyle(applyStyle(id));
    try {
      localStorage.setItem(STYLE_KEY, id);
    } catch {}
  }

  return (
    <div className="mood" ref={root}>
      <button
        type="button"
        className="btn btn--ghost mood__btn"
        aria-expanded={open}
        aria-controls="mood-panel"
        aria-label={onAutoVlc ? "Settings, theme, and style" : "Appearance settings"}
        onClick={() => setOpen((o) => !o)}
      >
        <SettingsIcon size={17} />
        <span className="mood__btn-label">{onAutoVlc ? "Settings" : "Appearance"}</span>
      </button>
      {open && (
        <div id="mood-panel" className="mood__panel" role="dialog" aria-label={onAutoVlc ? "Settings" : "Appearance"}>
          <div className="mood__head">
            <h2>{onAutoVlc ? "Preferences" : "Appearance"}</h2>
            <p className="eyebrow">Saved on this device</p>
          </div>

          <div className="mood__group">
            <p className="eyebrow">UI Surface Style</p>
            <div className="style-grid" role="group" aria-label="UI surface styles">
              {UI_STYLES.map((s) => {
                const selected = uiStyle === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className="style-opt"
                    aria-pressed={selected}
                    onClick={() => chooseStyle(s.id)}
                  >
                    <span className={`style-opt__chip style-opt__chip--${s.id}`} aria-hidden="true">
                      {selected && <CheckIcon size={11} />}
                    </span>
                    <span className="style-opt__text">
                      <strong>{s.label}</strong>
                      <span>{s.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mood__section">
            <div className="mood__group">
              <p className="eyebrow">Color Theme</p>
              <div className="mood__grid" role="group" aria-label="Theme presets">
                {THEMES.map((t) => {
                  const selected = theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className="mood__opt"
                      aria-pressed={selected}
                      onClick={() => chooseTheme(t.id)}
                    >
                      <span className="mood__swatch" style={{ background: t.swatch }} aria-hidden="true">
                        {selected && <CheckIcon size={12} />}
                      </span>
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {settings && onChange && (
              <>
                {token && (
                  <div className="mood__group">
                    <p className="eyebrow">Library</p>
                    <SyncButton token={token} onStarted={onSyncStart} />
                    <label className="switch">
                      <span>
                        <strong>Allow deleting streams</strong>
                        <span className="switch__hint">Shows a delete button on stream cards and the player. Confirmation is always required.</span>
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={settings.allowDelete}
                        onChange={(e) => onChange({ allowDelete: e.target.checked })}
                      />
                    </label>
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
                      <span className="switch__hint">Generates scrub bar thumbnails in the background on desktop.</span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={settings.scenePreview}
                      onChange={(e) => onChange({ scenePreview: e.target.checked })}
                    />
                  </label>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
