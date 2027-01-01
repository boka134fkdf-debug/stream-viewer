"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LANG_OPTIONS, useI18n } from "../lib/i18n";
import type { Settings } from "../lib/settings";
import { CloseIcon, SettingsIcon } from "./Icons";
import SyncButton from "./SyncButton";

export const THEME_KEY = "stream-viewer-theme";
export const SURFACE_KEY = "stream-viewer-surface";

type Pref = "system" | "light" | "dark";
type SurfacePref = "glass" | "solid";

const BAR: Record<"light" | "dark", string> = { dark: "#0f0f11", light: "#f6f5f2" };

function resolve(pref: Pref): "light" | "dark" {
  if (pref !== "system") return pref;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function syncThemeColorMeta(resolved: "light" | "dark") {
  const color = BAR[resolved];
  const metas = Array.from(document.querySelectorAll('meta[name="theme-color"]'));
  if (metas.length === 0) {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = color;
    document.head.appendChild(meta);
    return;
  }
  metas.forEach((meta, index) => {
    if (index === 0) {
      meta.removeAttribute("media");
      meta.setAttribute("content", color);
    } else {
      meta.remove();
    }
  });
}

function applyTheme(pref: Pref) {
  const resolved = resolve(pref);
  const root = document.documentElement;
  root.dataset.themePref = pref;
  root.dataset.theme = resolved;
  syncThemeColorMeta(resolved);
}

function applySurface(next: SurfacePref) {
  document.documentElement.dataset.surface = next;
}

function readPref(): Pref {
  const value = document.documentElement.dataset.themePref;
  return value === "light" || value === "dark" ? value : "system";
}

function readSurface(): SurfacePref {
  return document.documentElement.dataset.surface === "solid" ? "solid" : "glass";
}

/** Settings popover on desktop, full modal bottom sheet (portaled to body) on phones. */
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
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pref, setPref] = useState<Pref>("system");
  const [surface, setSurface] = useState<SurfacePref>("glass");
  const [isMobile, setIsMobile] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const full = Boolean(settings && onChange);

  useEffect(() => {
    const saved = readPref();
    setPref(saved);
    setSurface(readSurface());
    syncThemeColorMeta(resolve(saved));
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    setIsMobile(mq.matches);
    const onChangeMq = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChangeMq);
    return () => mq.removeEventListener("change", onChangeMq);
  }, []);

  // Follow the OS while the preference is "system".
  useEffect(() => {
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const sync = () => applyTheme("system");
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [pref]);

  // Lock background scroll while the mobile bottom sheet is open (body + html for iOS Safari).
  useEffect(() => {
    if (!open || !isMobile) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtml = html.style.overflow;
    const prevBody = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      html.style.overflow = prevHtml;
      body.style.overflow = prevBody;
    };
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function chooseTheme(next: Pref) {
    setPref(next);
    applyTheme(next);
    try {
      if (next === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {}
  }

  function chooseSurface(next: SurfacePref) {
    setSurface(next);
    applySurface(next);
    try {
      localStorage.setItem(SURFACE_KEY, next);
    } catch {}
  }

  const themeOptions: { id: Pref; label: string }[] = [
    { id: "system", label: t.themeSystem },
    { id: "light", label: t.themeLight },
    { id: "dark", label: t.themeDark },
  ];

  const surfaceOptions: { id: SurfacePref; label: string }[] = [
    { id: "glass", label: t.surfaceGlass },
    { id: "solid", label: t.surfaceSolid },
  ];

  const panelContent = (
    <div
      id="prefs-panel"
      ref={panelRef}
      className={"prefs__panel" + (isMobile ? " prefs__panel--sheet" : "")}
      role="dialog"
      aria-modal={isMobile ? "true" : undefined}
      aria-label={full ? t.settings : t.appearance}
    >
      {isMobile && <div className="prefs__grab" aria-hidden="true" />}

      <div className="prefs__head">
        <div className="prefs__head-copy">
          <h2>{full ? t.settings : t.appearance}</h2>
          <span className="eyebrow">{t.savedOnDevice}</span>
        </div>
        <button
          type="button"
          className="prefs__close"
          aria-label={t.closeSettings}
          onClick={() => setOpen(false)}
        >
          <CloseIcon size={18} />
        </button>
      </div>

      <div className="prefs__body">
        <div className="prefs__group">
          <p className="prefs__label">{t.themeLabel}</p>
          <div className="seg" role="group" aria-label={t.themeLabel}>
            {themeOptions.map((o) => (
              <button
                key={o.id}
                type="button"
                className="seg__opt"
                aria-pressed={pref === o.id}
                onClick={() => chooseTheme(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="prefs__group">
          <p className="prefs__label">{t.surfaceLabel}</p>
          <div className="seg" role="group" aria-label={t.surfaceLabel}>
            {surfaceOptions.map((o) => (
              <button
                key={o.id}
                type="button"
                className="seg__opt"
                aria-pressed={surface === o.id}
                onClick={() => chooseSurface(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="prefs__group">
          <p className="prefs__label">{t.languageLabel}</p>
          <div className="seg" role="group" aria-label={t.languageLabel}>
            {LANG_OPTIONS.map((o) => (
              <button
                key={o.id}
                type="button"
                className="seg__opt"
                title={o.name}
                aria-pressed={lang === o.id}
                onClick={() => setLang(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        {settings && onChange && (
          <>
            {token && (
              <div className="prefs__group">
                <p className="prefs__label">{t.librarySection}</p>
                <SyncButton token={token} onStarted={onSyncStart} />
                <label className="switch">
                  <span>
                    <strong>{t.allowDelete}</strong>
                    <span className="switch__hint">{t.allowDeleteHint}</span>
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
              <p className="prefs__label">{t.playbackSection}</p>
              <label className="switch">
                <span>
                  <strong>{t.keepAwake}</strong>
                  <span className="switch__hint">{t.keepAwakeHint}</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={settings.keepAwake}
                  onChange={(e) => onChange({ keepAwake: e.target.checked })}
                />
              </label>
              <label className="switch">
                <span>
                  <strong>{t.autoVlc}</strong>
                  <span className="switch__hint">{t.autoVlcHint}</span>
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
                  <strong>{t.scenePreview}</strong>
                  <span className="switch__hint">{t.scenePreviewHint}</span>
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
  );

  return (
    <div className="prefs" ref={rootRef}>
      <button
        type="button"
        className="btn btn--ghost btn--sm prefs__btn"
        aria-expanded={open}
        aria-controls="prefs-panel"
        aria-label={full ? t.settings : t.appearance}
        onClick={() => setOpen((o) => !o)}
      >
        <SettingsIcon size={18} />
        <span className="prefs__btn-label">{full ? t.settings : t.appearance}</span>
      </button>

      {open &&
        (isMobile && typeof document !== "undefined"
          ? createPortal(
              <div className="prefs-sheet-root">
                <div className="prefs__backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
                {panelContent}
              </div>,
              document.body
            )
          : panelContent)}
    </div>
  );
}
