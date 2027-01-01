export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/$/, "");
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");
export const TOKEN_KEY = "stream_viewer_token";

export const libraryHref = () => `${BASE_PATH}/`;
export const watchHref = (id: string) => `${BASE_PATH}/watch/?id=${encodeURIComponent(id)}`;

export type StreamItem = {
  id: string | number;
  label?: string;
  resolution?: string;
  status?: string;
  created_at?: string;
  /** Decrypted from the stream url by the worker. */
  title?: string;
  /** Worker-relative image path, present when the API provides a thumbnail. */
  thumb?: string;
  /** Length in seconds, when the API provides it (otherwise learned on first play). */
  duration?: number;
};

/** Absolute proxy url that carries the token in the query string, for <img>, VLC and other header-less clients. */
export function withToken(pathOrUrl: string, token: string): string {
  const abs = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : (API_BASE || location.origin) + pathOrUrl;
  return `${abs}${abs.includes("?") ? "&" : "?"}t=${encodeURIComponent(token)}`;
}

export function proxyPath(childUrl: string, referer: string): string {
  return `/proxy?url=${encodeURIComponent(childUrl)}` + (referer ? `&ref=${encodeURIComponent(referer)}` : "");
}

/** Link that opens a stream in VLC (iOS uses x-callback with return URL, Android / desktop use vlc://). */
export function vlcLink(streamUrl: string): string {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!ios) return `vlc://${streamUrl}`;
  const ret = typeof window !== "undefined" ? `&x-success=${encodeURIComponent(window.location.href)}` : "";
  return `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(streamUrl)}${ret}`;
}

export class AuthError extends Error {
  constructor() {
    super("Unauthorized");
    this.name = "AuthError";
  }
}

/** fetch against the worker with the bearer token. Throws AuthError on 401. */
export async function apiFetch(token: string, path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(API_BASE + path, {
    ...init,
    headers: { ...(init?.headers || {}), Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new AuthError();
  return res;
}

/** localStorage can throw (private mode, blocked storage) - never let that crash the page. */
export const tokenStore = {
  get(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(value: string) {
    try {
      localStorage.setItem(TOKEN_KEY, value);
    } catch {}
  },
  clear() {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {}
  },
};
