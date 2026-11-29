export const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/$/, "");
export const TOKEN_KEY = "stream_viewer_token";

export type StreamItem = {
  id: string | number;
  label?: string;
  resolution?: string;
  status?: string;
  created_at?: string;
};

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
