const KEY = "stream-viewer-settings";

export interface Settings {
  /** Hand the stream to VLC as soon as it is selected, instead of playing in the page. */
  autoVlc: boolean;
  /** Build a filmstrip + hover preview for the scrub bar (downloads a few segments once per stream). */
  scenePreview: boolean;
  /** Show delete buttons on stream cards and the player (still requires confirmation). */
  allowDelete: boolean;
}

export const DEFAULT_SETTINGS: Settings = { autoVlc: false, scenePreview: true, allowDelete: false };
const DEFAULTS = DEFAULT_SETTINGS;

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      autoVlc: p.autoVlc === true,
      scenePreview: p.scenePreview !== false,
      allowDelete: p.allowDelete === true,
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}
