const KEY = "stream-viewer-settings";

export interface Settings {
  /** Hand the stream to VLC as soon as it is selected, instead of playing in the page. */
  autoVlc: boolean;
}

const DEFAULTS: Settings = { autoVlc: false };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const p = JSON.parse(raw) as Partial<Settings>;
    return { autoVlc: p.autoVlc === true };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}
