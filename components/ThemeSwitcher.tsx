"use client";

import { useEffect, useRef, useState } from "react";
import type { Settings } from "../lib/settings";
import { SettingsIcon } from "./Icons";
import SyncButton from "./SyncButton";

export const THEME_KEY = "stream-viewer-theme";

type Pref = "system" | "light" | "dark";

const OPTIONS: { id: Pref; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

const BAR: Record<"light" | "dark", string> = { dark: "#0f0f11", light: "#f6f5f2" };

function resolve(pref: Pref): "light" | "dark" {
  if (pref !== "system") return pref;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme(pref: Pref) {
  const resolved = resolve(pref);
  const root = document.documentElement;
  root.dataset.themePref = pref;
  root.dataset.theme = resolved;
  // Keep the browser chrome (iOS status bar, Android toolbar) in step with an explicit choice.
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    if (pref === "system") return;
    meta.removeAttribute("media");
    meta.setAttribute("content", BAR[resolved]);
  });
}

function readPref(): Pref {
  const value = document.documentElement.dataset.themePref;
  return value === "light" || value === "dark" ? value : "system";
}

/** Settings popover (bottom sheet on phones): appearance, library and playback. Saved on this device. */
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
  const [open, setOpen] = useState(false);
  const [pref, setPref] = useState<Pref>("system");
  const root = useRef<HTMLDivElement>(null);
  const full = Boolean(settings && onChange);

  useEffect(() => setPref(readPref()), []);

  // Follow the OS while the preference is "system".
  useEffect(() => {
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const sync = () => applyTheme("system");
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [pref]);

  // On phones the settings are a modal sheet: stop the page behind it from scrolling.
  useEffect(() => {
    if (!open || !window.matchMedia("(max-width: 767px)").matches) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = prev;
    };
  }, [open]);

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

  function choose(next: Pref) {
    setPref(next);
    applyTheme(next);
    try {
      if (next === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {}
  }

  return (
    <div className="prefs" ref={root}>
      <button
        type="button"
        className="btn btn--ghost btn--sm prefs__btn"
        aria-expanded={open}
        aria-controls="prefs-panel"
        aria-label={full ? "Settings" : "Appearance"}
        onClick={() => setOpen((o) => !o)}
      >
        <SettingsIcon size={18} />
        <span className="prefs__btn-label">{full ? "Settings" : "Appearance"}</span>
      </button>

      {open && <div className="prefs__backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}

      {open && (
        <div id="prefs-panel" className="prefs__panel" role="dialog" aria-label={full ? "Settings" : "Appearance"}>
          <div className="prefs__head">
            <h2>{full ? "Settings" : "Appearance"}</h2>
            <span className="eyebrow">Saved on this device</span>
          </div>

          <div className="prefs__group">
            <p className="prefs__label">Appearance</p>
            <div className="seg" role="group" aria-label="Theme">
              {OPTIONS.map((o) => (
                <button key={o.id} type="button" className="seg__opt" aria-pressed={pref === o.id} onClick={() => choose(o.id)}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {settings && onChange && (
            <>
              {token && (
                <div className="prefs__group">
                  <p className="prefs__label">Library</p>
                  <SyncButton token={token} onStarted={onSyncStart} />
                  <label className="switch">
                    <span>
                      <strong>Allow deleting streams</strong>
                      <span className="switch__hint">
                        Shows a delete button on cards and in the player. Always asks to confirm.
                      </span>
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

              <div className="prefs__group">
                <p className="prefs__label">Playback</p>
                <label className="switch">
                  <span>
                    <strong>Open in VLC automatically</strong>
                    <span className="switch__hint">Hand streams straight to VLC. Useful for AV1 on older iPhones.</span>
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
                    <strong>Scene preview on the timeline</strong>
                    <span className="switch__hint">Builds scrub-bar thumbnails in the background on desktop.</span>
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
      )}
    </div>
  );
}
