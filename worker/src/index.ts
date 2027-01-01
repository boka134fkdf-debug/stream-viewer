import { decryptUrl, titleFromUrl, type Env } from "./resolve";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

function corsHeaders(env: Env): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Range",
    "Access-Control-Allow-Methods": "GET, HEAD, POST, DELETE, OPTIONS",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, X-Cache",
    Vary: "Origin",
  };
}

function json(env: Env, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(env) },
  });
}

/** Constant-time string compare via SHA-256 digests. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

/** Returns the presented token if valid, else null. Header first, ?t= for native-HLS players. */
async function authenticate(req: Request, url: URL, env: Env): Promise<string | null> {
  if (!env.ACCESS_TOKEN) return null;
  const header = req.headers.get("Authorization") || "";
  const presented = header.startsWith("Bearer ") ? header.slice(7) : url.searchParams.get("t") || "";
  return presented && (await safeEqual(presented, env.ACCESS_TOKEN)) ? presented : null;
}

function hostAllowed(target: URL, env: Env): boolean {
  if (target.protocol !== "https:" && target.protocol !== "http:") return false;
  const list = (env.PROXY_ALLOWED_HOSTS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length === 0 || list.includes(target.hostname);
}

function proxyUrl(abs: string, referer: string, queryToken: string | null): string {
  let p = `/proxy?url=${encodeURIComponent(abs)}`;
  if (referer) p += `&ref=${encodeURIComponent(referer)}`;
  if (queryToken) p += `&t=${encodeURIComponent(queryToken)}`;
  return p;
}

/** Port of rewrite_m3u8. Emits worker-relative URLs; the client resolves them against the worker origin. */
function rewriteM3u8(text: string, baseUrl: string, referer: string, queryToken: string | null): string {
  const abs = (u: string) => new URL(u, baseUrl).toString();
  return text
    .split(/\r?\n/)
    .map((line) => {
      const s = line.trim();
      if (!s) return line;
      if (s.startsWith("#")) {
        // Rewrite every URI="..." attribute (EXT-X-MAP, EXT-X-KEY, EXT-X-MEDIA, ...)
        return s.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${proxyUrl(abs(uri), referer, queryToken)}"`);
      }
      return proxyUrl(abs(s), referer, queryToken);
    })
    .join("\n");
}

const STREAM_CACHE_TTL_MS = 10_000;
const PUBLIC_CACHE_TTL_MS = 15 * 60_000;
const PREVIEW_CACHE_TTL_MS = 3 * 60_000;
const SEGMENTS_CACHE_TTL_MS = 3 * 60 * 60_000;
type PublicPageData = { items: unknown[]; page: number; page_size: number; has_more: boolean };
const publicPageMemCache = new Map<string, { base: string; at: number; data: PublicPageData }>();
const streamByIdMemCache = new Map<string, { base: string; at: number; item: any }>();
const publicItemMemCache = new Map<string, { base: string; at: number; item: unknown }>();

async function invalidateStreamsCache(env?: Env, ctx?: ExecutionContext, wait = false): Promise<void> {
  publicPageMemCache.clear();
  streamByIdMemCache.clear();
  publicItemMemCache.clear();
  if (env?.SYNC_DISPATCHER) {
    const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
    const task = env.SYNC_DISPATCHER.get(id)
      .fetch("https://sync-dispatcher/cache/clear", { method: "POST" })
      .then(() => undefined)
      .catch(() => undefined);
    if (wait) {
      await task;
    } else if (ctx) {
      ctx.waitUntil(task);
    } else {
      void task;
    }
  }
}

async function readDoCache(env: Env, key: string): Promise<unknown | null> {
  if (!env.SYNC_DISPATCHER) return null;
  try {
    const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
    const res = await env.SYNC_DISPATCHER.get(id).fetch(`https://sync-dispatcher/cache/get?key=${encodeURIComponent(key)}`);
    if (!res.ok) return null;
    const data: any = await res.json();
    return data?.hit ? data.value : null;
  } catch {
    return null;
  }
}

function writeDoCache(env: Env, ctx: ExecutionContext | undefined, key: string, value: unknown, ttlMs: number) {
  if (!env.SYNC_DISPATCHER) return;
  const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
  const task = env.SYNC_DISPATCHER.get(id)
    .fetch("https://sync-dispatcher/cache/put", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, value, ttl_ms: ttlMs }),
    })
    .catch(() => {});
  if (ctx) ctx.waitUntil(task);
  else void task;
}

function deleteDoCache(env: Env, ctx: ExecutionContext | undefined, key: string) {
  if (!env.SYNC_DISPATCHER) return;
  const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
  const task = env.SYNC_DISPATCHER.get(id)
    .fetch(`https://sync-dispatcher/cache/delete?key=${encodeURIComponent(key)}`, { method: "POST" })
    .catch(() => {});
  if (ctx) ctx.waitUntil(task);
  else void task;
}

async function readDoSegmentsCache(
  env: Env,
  streamId: string,
  metaOnly = false
): Promise<{ hit: boolean; segments_url: string[]; segments_count: number }> {
  const empty = { hit: false, segments_url: [], segments_count: 0 };
  if (!env.SYNC_DISPATCHER) return empty;
  try {
    const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
    const qs = `id=${encodeURIComponent(streamId)}${metaOnly ? "&meta=1" : ""}`;
    const res = await env.SYNC_DISPATCHER.get(id).fetch(`https://sync-dispatcher/segcache/get?${qs}`);
    if (!res.ok) return empty;
    const data: any = await res.json();
    if (!data?.hit) return empty;
    return {
      hit: true,
      segments_url: Array.isArray(data.segments_url) ? data.segments_url : [],
      segments_count: typeof data.segments_count === "number" ? data.segments_count : 0,
    };
  } catch {
    return empty;
  }
}

function deleteDoSegmentsCache(env: Env, ctx: ExecutionContext | undefined, streamId: string) {
  if (!env.SYNC_DISPATCHER) return;
  const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
  const task = env.SYNC_DISPATCHER.get(id)
    .fetch(`https://sync-dispatcher/segcache/delete?id=${encodeURIComponent(streamId)}`, { method: "POST" })
    .catch(() => {});
  if (ctx) ctx.waitUntil(task);
  else void task;
}

/** Inject ?t=<token> into a token-free cached preview.m3u8 template for native HLS clients (iOS). */
function applyTokenToPreview(template: string, queryToken: string | null): string {
  if (!queryToken) return template;
  const suffix = `&t=${encodeURIComponent(queryToken)}`;
  return template
    .split(/\r?\n/)
    .map((raw) => {
      const line = raw.trim();
      if (line.startsWith("/proxy?")) return `${line}${suffix}`;
      if (line.includes('URI="/proxy?')) {
        return line.replace(/URI="(\/proxy\?[^"]+)"/g, (_m, u) => `URI="${u}${suffix}"`);
      }
      return raw;
    })
    .join("\n");
}

const DEFAULT_PAGE_SIZE = 24;

/** Fetch a single SQL LIMIT/OFFSET page from FastAPI (never scans the full table). */
async function fetchStreamPage(env: Env, page: number, pageSize: number): Promise<any[]> {
  const base = env.STREAM_API_BASE_URL.replace(/\/$/, "");
  const res = await fetch(`${base}/streams?page=${page}&page_size=${pageSize}`, {
    headers: { "User-Agent": UA },
  });
  if (!res.ok) throw new Error(`Upstream list failed: ${res.status}`);
  const payload: any = await res.json();
  const batch = Array.isArray(payload) ? payload : payload?.items ?? [];
  return Array.isArray(batch) ? batch : [];
}

/** Fetch a single stream row by UUID primary key (1 row read instead of scanning all streams). */
async function fetchStreamById(env: Env, streamId: string, forceRefresh = false): Promise<any | null> {
  const base = env.STREAM_API_BASE_URL.replace(/\/$/, "");
  const cached = streamByIdMemCache.get(streamId);
  if (!forceRefresh && cached && cached.base === base && Date.now() - cached.at < STREAM_CACHE_TTL_MS) {
    return cached.item;
  }
  const res = await fetch(`${base}/streams/${encodeURIComponent(streamId)}`, {
    headers: { "User-Agent": UA },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Upstream stream failed: ${res.status}`);
  const item: any = await res.json();
  if (item && typeof item === "object") {
    if (streamByIdMemCache.size > 200) streamByIdMemCache.clear();
    streamByIdMemCache.set(streamId, { base, at: Date.now(), item });
    return item;
  }
  return null;
}

interface ParsedSegment {
  extinf: string;
  duration: number;
  uri: string;
  mapLine: string | null;
  keyLine: string | null;
  byteRange: string | null;
}

function rewriteTagUri(line: string, baseUrl: string, referer: string, queryToken: string | null): string {
  const abs = (u: string) => new URL(u, baseUrl).toString();
  return line.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${proxyUrl(abs(uri), referer, queryToken)}"`);
}

function pickMasterPreviewVariant(text: string, baseUrl: string): string | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const candidates: Array<{ url: string; bw: number; av1: boolean }> = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("#EXT-X-STREAM-INF:")) continue;
    const attrs = lines[i];
    const next = lines.slice(i + 1).find((l) => l && !l.startsWith("#"));
    if (!next) continue;
    const bw = Number(/(?:^|[:,])BANDWIDTH=(\d+)/i.exec(attrs)?.[1] ?? 0);
    const av1 = /av01|av1/i.test(`${attrs} ${next}`);
    candidates.push({ url: new URL(next, baseUrl).toString(), bw, av1 });
  }
  if (candidates.length === 0) return null;
  const nonAv1 = candidates.filter((c) => !c.av1);
  const pool = nonAv1.length > 0 ? nonAv1 : candidates;
  pool.sort((a, b) => (a.bw || 9e9) - (b.bw || 9e9));
  return pool[0].url;
}

/**
 * Build a tiny 3-scene (~12s) VOD HLS highlight reel from a full media playlist
 * (segments at ~28%, ~54%, ~76% separated by #EXT-X-DISCONTINUITY).
 * Eliminates seeking stalls on iOS and downloads only 3 segments instead of parsing 1000+.
 */
function buildPreviewM3u8(text: string, baseUrl: string, referer: string, queryToken: string | null): string | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  let version = "7";
  let currentMap: string | null = null;
  let currentKey: string | null = null;
  let pendingExtinf: string | null = null;
  let pendingDuration = 4;
  let pendingByteRange: string | null = null;
  const segments: ParsedSegment[] = [];

  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith("#EXT-X-VERSION:")) {
      version = line.slice("#EXT-X-VERSION:".length).trim() || version;
    } else if (line.startsWith("#EXT-X-MAP:")) {
      currentMap = rewriteTagUri(line, baseUrl, referer, queryToken);
    } else if (line.startsWith("#EXT-X-KEY:")) {
      currentKey = rewriteTagUri(line, baseUrl, referer, queryToken);
    } else if (line.startsWith("#EXTINF:")) {
      pendingExtinf = line;
      const d = parseFloat(line.slice("#EXTINF:".length));
      pendingDuration = Number.isFinite(d) && d > 0 ? d : 4;
    } else if (line.startsWith("#EXT-X-BYTERANGE:")) {
      pendingByteRange = line;
    } else if (!line.startsWith("#")) {
      if (pendingExtinf) {
        const absUri = new URL(line, baseUrl).toString();
        segments.push({
          extinf: pendingExtinf,
          duration: pendingDuration,
          uri: proxyUrl(absUri, referer, queryToken),
          mapLine: currentMap,
          keyLine: currentKey,
          byteRange: pendingByteRange,
        });
      }
      pendingExtinf = null;
      pendingByteRange = null;
    }
  }

  if (segments.length === 0) return null;

  const stops = segments.length <= 3
    ? segments.map((_, idx) => idx)
    : Array.from(new Set([
        Math.floor(segments.length * 0.28),
        Math.floor(segments.length * 0.54),
        Math.floor(segments.length * 0.76),
      ])).map((i) => Math.min(segments.length - 1, Math.max(0, i)));

  const chosen = stops.map((i) => segments[i]);
  const targetDur = Math.max(2, Math.ceil(Math.max(...chosen.map((s) => s.duration))));

  const out: string[] = [
    "#EXTM3U",
    `#EXT-X-VERSION:${version}`,
    `#EXT-X-TARGETDURATION:${targetDur}`,
    "#EXT-X-MEDIA-SEQUENCE:0",
    "#EXT-X-PLAYLIST-TYPE:VOD",
  ];

  chosen.forEach((seg, idx) => {
    if (idx > 0) out.push("#EXT-X-DISCONTINUITY");
    if (seg.keyLine) out.push(seg.keyLine);
    if (seg.mapLine) out.push(seg.mapLine);
    out.push(seg.extinf);
    if (seg.byteRange) out.push(seg.byteRange);
    out.push(seg.uri);
  });

  out.push("#EXT-X-ENDLIST");
  return out.join("\n");
}

async function handleStreamPreview(
  streamId: string,
  env: Env,
  queryToken: string | null,
  ctx?: ExecutionContext,
  forceRefresh = false
): Promise<Response> {
  const previewHeaders = (cacheStatus: string) => ({
    ...corsHeaders(env),
    "Content-Type": "application/vnd.apple.mpegurl",
    // Never cache playlists in the browser: avoids serving stale expired URLs or header/query auth mismatches (401).
    "Cache-Control": "no-store",
    // Place Vary AFTER corsHeaders(env) so it is not overwritten back to "Origin".
    Vary: "Origin, Authorization",
    "X-Cache": cacheStatus,
  });

  // Use shared Durable Object cache (no isolate RAM cache) so any sync/clear invalidates previews globally.
  if (!forceRefresh) {
    const doHit = await readDoCache(env, `preview:${streamId}`);
    if (typeof doHit === "string" && doHit.startsWith("#EXTM3U")) {
      return new Response(applyTokenToPreview(doHit, queryToken), { headers: previewHeaders("HIT-DO") });
    }
  }

  const item = await fetchStreamById(env, streamId, forceRefresh);
  if (!item || !item.url) return json(env, { error: "Stream not found" }, 404);

  const pageUrl = await decryptUrl(item.url, env);
  if (!pageUrl) return json(env, { error: "Could not decrypt stream url" }, 400);

  // Always read fresh segments from the API so a newly synced stream rebuilds previews immediately.
  const segments = await fetchSegments(env, streamId, null);
  if (!segments) return json(env, { error: "No synced segments" }, 404);

  let playlistUrl = await decryptUrl(segments.segmentUrl, env);
  if (!playlistUrl) return json(env, { error: "Could not decrypt segmentUrl" }, 400);

  const TRANSIENT_STATUSES = new Set([403, 429, 500, 502, 503, 504]);

  for (let hop = 0; hop < 3; hop++) {
    const target = new URL(playlistUrl);
    if (!hostAllowed(target, env)) return json(env, { error: "Host not allowed" }, 403);
    let res = await fetch(target.toString(), {
      headers: { "User-Agent": UA, Referer: pageUrl },
      redirect: "follow",
    });
    if (!res.ok && TRANSIENT_STATUSES.has(res.status)) {
      const firstStatus = res.status;
      await res.body?.cancel().catch(() => {});
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
      const retryHeaders: Record<string, string> = { "User-Agent": UA, Referer: pageUrl };
      if (firstStatus === 403 && pageUrl) {
        try {
          const origin = new URL(pageUrl).origin;
          retryHeaders["Referer"] = `${origin}/`;
          retryHeaders["Origin"] = origin;
        } catch {}
      }
      res = await fetch(target.toString(), { headers: retryHeaders, redirect: "follow" });
    }
    if (!res.ok) {
      if (EXPIRED_STATUSES.has(res.status)) {
        deleteDoCache(env, ctx, `preview:${streamId}`);
        return new Response(
          JSON.stringify({ error: `Upstream ${res.status}`, expired: true, upstream_status: res.status }),
          {
            status: 502,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...corsHeaders(env) },
          }
        );
      }
      return json(env, { error: `Upstream ${res.status}` }, 502);
    }
    const text = await res.text();
    const effectiveUrl = res.url || target.toString();

    if (text.includes("#EXT-X-STREAM-INF:")) {
      const variantUrl = pickMasterPreviewVariant(text, effectiveUrl);
      if (!variantUrl) break;
      playlistUrl = variantUrl;
      continue;
    }

    // Build a token-free template for caching, then inject queryToken for native HLS callers.
    const template = buildPreviewM3u8(text, effectiveUrl, pageUrl, null);
    if (!template) return json(env, { error: "Playlist has no segments" }, 404);
    writeDoCache(env, ctx, `preview:${streamId}`, template, PREVIEW_CACHE_TTL_MS);

    return new Response(applyTokenToPreview(template, queryToken), { headers: previewHeaders("MISS") });
  }

  return json(env, { error: "Could not build preview playlist" }, 404);
}

/**
 * What the browser gets for the list: no encrypted urls, no segment arrays.
 * - title: decrypted from item.url (last path segment of the source page)
 * - thumb: worker-relative /proxy path for the thumbnail image, when the API provides one.
 *   Accepted sources (encrypted with the Fernet key, or a plain http(s) url):
 *   item.thumbnail_url | thumbnailUrl | image_url | imageUrl | thumbnail | item.segments.thumbnailUrl
 */
async function publicItem(item: any, env: Env) {
  const out: Record<string, unknown> = {
    id: item.id,
    label: item.label,
    resolution: item.resolution,
    status: item.status,
    created_at: item.created_at,
  };
  let pageUrl: string | null = null;
  if (typeof item.url === "string" && item.url) {
    pageUrl = await decryptUrl(item.url, env);
    const title = pageUrl ? titleFromUrl(pageUrl) : null;
    if (title) out.title = title;
  }
  const dur = Number(item.duration_seconds ?? item.durationSeconds ?? item.duration ?? item.segments?.durationSeconds);
  if (Number.isFinite(dur) && dur > 0) out.duration = Math.round(dur);
  const rawThumb =
    item.thumbnail_url ?? item.thumbnailUrl ?? item.image_url ?? item.imageUrl ?? item.thumbnail ?? item.segments?.thumbnailUrl;
  if (typeof rawThumb === "string" && rawThumb) {
    const imgUrl = /^https?:\/\//i.test(rawThumb) ? rawThumb : await decryptUrl(rawThumb, env);
    if (imgUrl) {
      out.thumb = `/proxy?url=${encodeURIComponent(imgUrl)}&img=1` + (pageUrl ? `&ref=${encodeURIComponent(pageUrl)}` : "");
    }
  }
  return out;
}

interface SyncedSegments {
  segmentUrl: string; // encrypted
  segmentsUrl?: string[]; // legacy optional; segment URLs are now cached in Worker DO (segcache:*)
}

/**
 * Get the synced (encrypted) segments metadata for a stream.
 * Uses item.segments when the list endpoint already returns it,
 * otherwise GET /streams/{id}/segments. Returns null if the stream was never synced.
 */
async function fetchSegments(env: Env, streamId: string, item: any): Promise<SyncedSegments | null> {
  let segments: any = item?.segments;

  if (!segments) {
    const res = await fetch(
      `${env.STREAM_API_BASE_URL.replace(/\/$/, "")}/streams/${encodeURIComponent(streamId)}/segments`,
      { headers: { "User-Agent": UA } }
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Segments API failed: ${res.status}`);
    const payload: any = await res.json();
    segments = payload?.segments ?? payload;
  }

  if (!segments || typeof segments !== "object" || !segments.segmentUrl) return null;
  return {
    segmentUrl: segments.segmentUrl,
    segmentsUrl: Array.isArray(segments.segmentsUrl) ? segments.segmentsUrl : undefined,
  };
}

/**
 * Safari / iOS native HLS is strict about segment MIME types; hls.js is not.
 * Sources often send segments as application/octet-stream or image/*, so normalise by extension.
 */
const SEGMENT_TYPES: Record<string, string> = {
  ts: "video/mp2t",
  m4s: "video/iso.segment",
  mp4: "video/mp4",
  m4v: "video/mp4",
  cmfv: "video/mp4",
  init: "video/mp4",
  m4a: "audio/mp4",
  cmfa: "audio/mp4",
  aac: "audio/aac",
  mp3: "audio/mpeg",
  vtt: "text/vtt",
  webvtt: "text/vtt",
};

function segmentContentType(pathname: string, upstreamType: string | null): string {
  const t = (upstreamType || "").toLowerCase();
  // The source already says it is media: trust it (e.g. fMP4 served from a .ts-looking path).
  if (t.startsWith("video/") || t.startsWith("audio/") || t.startsWith("text/vtt")) return upstreamType as string;
  const ext = pathname.split("?")[0].split(".").pop()?.toLowerCase() || "";
  if (SEGMENT_TYPES[ext]) return SEGMENT_TYPES[ext];
  return "video/mp2t"; // octet-stream / image/* / missing: treat as MPEG-TS
}

async function handleProxy(
  req: Request,
  url: URL,
  env: Env,
  queryToken: string | null,
  ctx?: ExecutionContext
): Promise<Response> {
  const target = url.searchParams.get("url");
  if (!target) return json(env, { error: "Missing url parameter" }, 400);

  let targetUrl: URL;
  try {
    targetUrl = new URL(target);
  } catch {
    return json(env, { error: "Bad url" }, 400);
  }
  if (!hostAllowed(targetUrl, env)) return json(env, { error: "Host not allowed" }, 403);

  const referer = url.searchParams.get("ref") || "";
  const headers: Record<string, string> = { "User-Agent": UA };
  if (referer) headers["Referer"] = referer;
  const range = req.headers.get("Range");
  if (range) headers["Range"] = range;

  const isImg = url.searchParams.get("img") === "1";
  const maybePlaylist = targetUrl.pathname.includes(".m3u8");
  const edgeCacheable = req.method === "GET" && !range && (isImg || !maybePlaylist);
  // Token-free normalized cache key (only reached after authenticate() succeeds).
  const edgeCacheKey = edgeCacheable
    ? new Request(
        `https://cache.stream-viewer.internal/proxy?url=${encodeURIComponent(targetUrl.toString())}&ref=${encodeURIComponent(referer)}&img=${isImg ? "1" : "0"}`,
        { method: "GET" }
      )
    : null;

  const edgeCache = edgeCacheKey ? ((caches as unknown as { default?: Cache }).default ?? null) : null;
  if (edgeCache && edgeCacheKey) {
    try {
      const hit = await edgeCache.match(edgeCacheKey);
      if (hit) {
        const hitHeaders = new Headers(hit.headers);
        for (const [k, v] of Object.entries(corsHeaders(env))) hitHeaders.set(k, v);
        hitHeaders.set("X-Cache", "HIT-EDGE");
        return new Response(hit.body, { status: hit.status, headers: hitHeaders });
      }
    } catch {}
  }

  // Only use cf.cacheEverything for images. For video segments we explicitly cache verified 200 OK
  // responses in caches.default above so transient upstream 403s are never cached by Cloudflare.
  const cfOpts = isImg ? { cacheTtl: 86400, cacheEverything: true } : undefined;
  const TRANSIENT_STATUSES = new Set([403, 429, 500, 502, 503, 504]);

  const fetchUpstream = (reqHeaders: Record<string, string>) =>
    fetch(targetUrl.toString(), {
      headers: reqHeaders,
      redirect: "follow",
      ...(cfOpts ? { cf: cfOpts } : {}),
    } as RequestInit);

  let upstream = await fetchUpstream(headers);

  // Retry once on transient CDN 403/5xx/429 bursts for video segments & playlists.
  // On 403, normalize Referer/Origin to the clean origin (some CDNs reject long query strings).
  if (!isImg && !upstream.ok && upstream.status !== 206 && TRANSIENT_STATUSES.has(upstream.status)) {
    const firstStatus = upstream.status;
    await upstream.body?.cancel().catch(() => {});
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
    const retryHeaders: Record<string, string> = { ...headers };
    if (firstStatus === 403 && referer) {
      try {
        const origin = new URL(referer).origin;
        retryHeaders["Referer"] = `${origin}/`;
        retryHeaders["Origin"] = origin;
      } catch {}
    }
    upstream = await fetchUpstream(retryHeaders);
  }
  if (!upstream.ok && upstream.status !== 206) {
    if (EXPIRED_STATUSES.has(upstream.status)) {
      return new Response(
        JSON.stringify({
          error: `Upstream ${upstream.status}`,
          expired: true,
          upstream_status: upstream.status,
        }),
        {
          status: 502,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...corsHeaders(env) },
        }
      );
    }
    return json(env, { error: `Upstream ${upstream.status}` }, 502);
  }

  // Thumbnails: pass images through with their real type (segments are never treated as images).
  if (isImg) {
    const ct = upstream.headers.get("Content-Type") || "";
    if (!ct.toLowerCase().startsWith("image/")) return json(env, { error: "Not an image" }, 415);
    const res = new Response(upstream.body, {
      headers: {
        "Content-Type": ct,
        "Cache-Control": "private, max-age=86400",
        "X-Cache": "MISS",
        ...corsHeaders(env),
      },
    });
    if (edgeCache && edgeCacheKey && ctx) {
      const toCache = new Response(res.clone().body, {
        status: 200,
        headers: { "Content-Type": ct, "Cache-Control": "public, max-age=86400" },
      });
      ctx.waitUntil(edgeCache.put(edgeCacheKey, toCache).catch(() => {}));
    }
    return res;
  }

  const isPlaylist =
    targetUrl.pathname.includes(".m3u8") ||
    (upstream.headers.get("Content-Type") || "").includes("mpegurl");

  if (isPlaylist) {
    const text = await upstream.text();
    return new Response(rewriteM3u8(text, upstream.url || targetUrl.toString(), referer, queryToken), {
      headers: {
        "Content-Type": "application/vnd.apple.mpegurl",
        "Cache-Control": "no-store",
        ...corsHeaders(env),
      },
    });
  }

  const out = new Headers(corsHeaders(env));
  const contentType = segmentContentType(targetUrl.pathname, upstream.headers.get("Content-Type"));
  out.set("Content-Type", contentType);
  // Signed segments are immutable until expiry: cache aggressively in browser & edge POP.
  out.set("Cache-Control", "private, max-age=3600, immutable");
  out.set("Accept-Ranges", upstream.headers.get("Accept-Ranges") || "bytes");
  out.set("X-Cache", "MISS");
  // A stale Content-Length breaks strict clients when the body was transparently decoded.
  const encoded = !!upstream.headers.get("Content-Encoding");
  for (const h of ["Content-Length", "Content-Range"]) {
    const v = upstream.headers.get(h);
    if (v && !(encoded && h === "Content-Length")) out.set(h, v);
  }
  const res = new Response(req.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers: out });
  if (edgeCache && edgeCacheKey && ctx && upstream.status === 200) {
    const cacheHeaders = new Headers({
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=3600, immutable",
      "Accept-Ranges": out.get("Accept-Ranges") || "bytes",
    });
    const cl = out.get("Content-Length");
    if (cl) cacheHeaders.set("Content-Length", cl);
    const toCache = new Response(res.clone().body, { status: 200, headers: cacheHeaders });
    ctx.waitUntil(edgeCache.put(edgeCacheKey, toCache).catch(() => {}));
  }
  return res;
}

/** Triggers the "Sync segments" GitHub Action (workflow_dispatch). The GitHub token never leaves the Worker. */
async function handleSync(env: Env): Promise<Response> {
  return await dispatchCoordinated(env, undefined, "manual");
}

const DEFAULT_MAX_SYNC_RETRIES = 10;

async function dispatchWorkflow(env: Env, inputs?: Record<string, string>): Promise<Response> {
  const repo = (env.GITHUB_REPO || "").trim();
  if (!env.GITHUB_DISPATCH_TOKEN || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    return json(env, { error: "Sync is not configured on the server (GITHUB_REPO / GITHUB_DISPATCH_TOKEN)." }, 503);
  }
  const workflow = (env.GITHUB_WORKFLOW || "sync-segments.yml").trim();
  const ref = (env.GITHUB_REF || "main").trim();

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "stream-viewer-worker",
      },
      body: JSON.stringify({ ref, ...(inputs ? { inputs } : {}) }),
    }
  );

  if (res.status === 204) return json(env, { ok: true, repo, workflow, ref }, 202);
  if (res.status === 401 || res.status === 403) {
    return json(env, { error: "GitHub rejected the token (needs Actions: read & write on the repo)." }, 502);
  }
  if (res.status === 404) {
    return json(env, { error: "Workflow or repo not found. Check GITHUB_REPO, the workflow file name and the token's repo access." }, 502);
  }
  if (res.status === 422) {
    return json(env, { error: `Workflow cannot run on "${ref}". It needs workflow_dispatch on that branch.` }, 502);
  }
  return json(env, { error: `GitHub API error ${res.status}` }, 502);
}

type DispatchMode = "manual" | "automatic" | "retry";
type SyncProgressStatus = "idle" | "queued" | "running" | "completed" | "failed";

interface SyncProgress {
  status: SyncProgressStatus;
  progress: number;
  completed: number;
  total: number;
  failed: number;
  message: string;
  run_id: string | null;
  scope: "all" | "stream";
  stream_id: string | null;
  updated_at: number;
}

function isSyncProgress(value: unknown): value is SyncProgress {
  if (!value || typeof value !== "object") return false;
  const progress = value as Record<string, unknown>;
  return (
    ["idle", "queued", "running", "completed", "failed"].includes(String(progress.status)) &&
    typeof progress.progress === "number" &&
    progress.progress >= 0 &&
    progress.progress <= 100 &&
    Number.isSafeInteger(progress.completed) &&
    Number.isSafeInteger(progress.total) &&
    Number.isSafeInteger(progress.failed) &&
    typeof progress.message === "string" &&
    (progress.run_id === null || typeof progress.run_id === "string") &&
    ["all", "stream"].includes(String(progress.scope)) &&
    (progress.stream_id === null || typeof progress.stream_id === "string") &&
    typeof progress.updated_at === "number"
  );
}

const IDLE_SYNC_PROGRESS: SyncProgress = {
  status: "idle",
  progress: 0,
  completed: 0,
  total: 0,
  failed: 0,
  message: "",
  run_id: null,
  scope: "all",
  stream_id: null,
  updated_at: 0,
};

async function dispatchCoordinated(
  env: Env,
  inputs: Record<string, string> | undefined,
  mode: DispatchMode
): Promise<Response> {
  if (!env.SYNC_DISPATCHER) return json(env, { error: "Sync dispatch protection is not configured." }, 503);
  const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
  return env.SYNC_DISPATCHER.get(id).fetch("https://sync-dispatcher/dispatch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ inputs, mode }),
  });
}

async function hasActiveWorkflow(env: Env): Promise<boolean> {
  const repo = (env.GITHUB_REPO || "").trim();
  const workflow = (env.GITHUB_WORKFLOW || "sync-segments.yml").trim();
  const ref = (env.GITHUB_REF || "main").trim();
  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/runs?branch=${encodeURIComponent(ref)}&per_page=20`,
    {
      headers: {
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "stream-viewer-worker",
      },
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!res.ok) throw new Error(`Could not check active sync workflows (GitHub HTTP ${res.status}).`);
  const payload: any = await res.json();
  if (!Array.isArray(payload?.workflow_runs)) throw new Error("GitHub returned an invalid sync workflow list.");
  return payload.workflow_runs.some((run: any) => typeof run?.status === "string" && run.status !== "completed");
}

const GLOBAL_DISPATCH_GUARD_MS = 30_000;
const AUTOMATIC_SYNC_GUARD_MS = 10 * 60_000;
const DEFAULT_SCHEDULE_INTERVAL_MIN = 120;

function parseScheduleIntervalMinutes(raw: unknown, fallbackMin: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 5) return fallbackMin;
  return Math.min(24 * 60, Math.round(n));
}

/** Global serialization prevents separate clients or Worker isolates dispatching duplicate workflows. */
export class SyncDispatcher {
  private readonly state: DurableObjectState;
  private readonly env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const reqUrl = new URL(request.url);
    const pathname = reqUrl.pathname;
    if (request.method === "GET" && pathname === "/status") {
      return json(this.env, await this.state.storage.get<SyncProgress>("sync_progress") ?? IDLE_SYNC_PROGRESS);
    }

    // Persistent SQLite-backed metadata & preview cache (works on both *.workers.dev and custom domains).
    if (request.method === "GET" && pathname === "/cache/get") {
      const key = reqUrl.searchParams.get("key") || "";
      if (!key) return json(this.env, { hit: false });
      const entry = await this.state.storage.get<{ exp: number; value?: unknown; chunks?: number }>(`cache:${key}`);
      if (!entry || Date.now() > entry.exp) return json(this.env, { hit: false });
      if (typeof entry.chunks === "number" && entry.chunks > 0) {
        const parts: string[] = [];
        for (let i = 0; i < entry.chunks; i++) {
          const part = await this.state.storage.get<string>(`cache:${key}:c${i}`);
          if (typeof part !== "string") return json(this.env, { hit: false });
          parts.push(part);
        }
        try {
          return json(this.env, { hit: true, value: JSON.parse(parts.join("")) });
        } catch {
          return json(this.env, { hit: false });
        }
      }
      return json(this.env, { hit: true, value: entry.value });
    }

    if (request.method === "POST" && pathname === "/cache/put") {
      try {
        const body: any = await request.json();
        const key = typeof body?.key === "string" ? body.key : "";
        const ttlMs = Number(body?.ttl_ms) || 300_000;
        if (!key) return json(this.env, { ok: false }, 400);
        const exp = Date.now() + Math.min(24 * 60 * 60_000, Math.max(5_000, ttlMs));
        const serialized = JSON.stringify(body.value);
        // Durable Object storage has a 128 KiB per-value limit: chunk large lists safely.
        const CHUNK_SIZE = 90_000;
        if (serialized.length > CHUNK_SIZE) {
          const chunks = Math.ceil(serialized.length / CHUNK_SIZE);
          const writes: Record<string, unknown> = { [`cache:${key}`]: { exp, chunks } };
          for (let i = 0; i < chunks; i++) {
            writes[`cache:${key}:c${i}`] = serialized.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
          }
          await this.state.storage.put(writes);
        } else {
          await this.state.storage.put(`cache:${key}`, { exp, value: body.value });
        }
        return json(this.env, { ok: true });
      } catch {
        return json(this.env, { ok: false }, 400);
      }
    }

    if (request.method === "POST" && pathname === "/cache/clear") {
      const keys = await this.state.storage.list({ prefix: "cache:" });
      if (keys.size > 0) await this.state.storage.delete([...keys.keys()]);
      return json(this.env, { ok: true, cleared: keys.size });
    }

    if (request.method === "POST" && pathname === "/cache/delete") {
      const key = reqUrl.searchParams.get("key") || "";
      if (!key) return json(this.env, { ok: false }, 400);
      const baseKey = `cache:${key}`;
      const entry = await this.state.storage.get<{ chunks?: number }>(baseKey);
      const toDelete = [baseKey];
      if (typeof entry?.chunks === "number" && entry.chunks > 0) {
        for (let i = 0; i < entry.chunks; i++) toDelete.push(`${baseKey}:c${i}`);
      }
      await this.state.storage.delete(toDelete);
      return json(this.env, { ok: true, deleted: toDelete.length });
    }

    // Separate `segcache:` namespace stores synced segment URLs per stream so sync completion
    // (which clears `cache:` metadata/previews) does not wipe freshly synced segment lists.
    if (request.method === "GET" && pathname === "/segcache/get") {
      const streamId = reqUrl.searchParams.get("id") || "";
      const metaOnly = reqUrl.searchParams.get("meta") === "1";
      if (!streamId) return json(this.env, { hit: false, segments_url: [], segments_count: 0 });
      const metaKey = `segcache:${streamId}`;
      const entry = await this.state.storage.get<{ exp: number; count: number; value?: string[]; chunks?: number }>(metaKey);
      if (!entry || Date.now() > entry.exp) {
        return json(this.env, { hit: false, segments_url: [], segments_count: 0 });
      }
      if (metaOnly) {
        return json(this.env, { hit: true, segments_url: [], segments_count: entry.count });
      }
      if (typeof entry.chunks === "number" && entry.chunks > 0) {
        const parts: string[] = [];
        for (let i = 0; i < entry.chunks; i++) {
          const part = await this.state.storage.get<string>(`${metaKey}:c${i}`);
          if (typeof part !== "string") {
            return json(this.env, { hit: false, segments_url: [], segments_count: 0 });
          }
          parts.push(part);
        }
        try {
          const parsed = JSON.parse(parts.join(""));
          return json(this.env, {
            hit: true,
            segments_url: Array.isArray(parsed) ? parsed : [],
            segments_count: entry.count,
          });
        } catch {
          return json(this.env, { hit: false, segments_url: [], segments_count: 0 });
        }
      }
      return json(this.env, {
        hit: true,
        segments_url: Array.isArray(entry.value) ? entry.value : [],
        segments_count: entry.count,
      });
    }

    if (request.method === "POST" && pathname === "/segcache/put") {
      try {
        const body: any = await request.json();
        const streamId = typeof body?.stream_id === "string" ? body.stream_id.trim() : "";
        const rawSegments = body?.segments_url;
        if (!streamId || !Array.isArray(rawSegments) || !rawSegments.every((s: unknown) => typeof s === "string")) {
          return json(this.env, { error: "Invalid segments cache payload." }, 400);
        }
        const ttlMs = Number(body?.ttl_ms) || SEGMENTS_CACHE_TTL_MS;
        const exp = Date.now() + Math.min(24 * 60 * 60_000, Math.max(60_000, ttlMs));
        const metaKey = `segcache:${streamId}`;
        const prev = await this.state.storage.get<{ chunks?: number }>(metaKey);
        const serialized = JSON.stringify(rawSegments);
        const CHUNK_SIZE = 90_000;
        let newChunks = 0;
        if (serialized.length > CHUNK_SIZE) {
          newChunks = Math.ceil(serialized.length / CHUNK_SIZE);
          const writes: Record<string, unknown> = {
            [metaKey]: { exp, count: rawSegments.length, chunks: newChunks },
          };
          for (let i = 0; i < newChunks; i++) {
            writes[`${metaKey}:c${i}`] = serialized.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
          }
          await this.state.storage.put(writes);
        } else {
          await this.state.storage.put(metaKey, { exp, count: rawSegments.length, value: rawSegments });
        }
        if (prev?.chunks && prev.chunks > newChunks) {
          const stale: string[] = [];
          for (let i = newChunks; i < prev.chunks; i++) stale.push(`${metaKey}:c${i}`);
          await this.state.storage.delete(stale);
        }
        return json(this.env, { ok: true, stream_id: streamId, segments_count: rawSegments.length, exp });
      } catch {
        return json(this.env, { error: "Invalid segments cache payload." }, 400);
      }
    }

    if (request.method === "POST" && pathname === "/segcache/delete") {
      const streamId = reqUrl.searchParams.get("id") || "";
      if (!streamId) return json(this.env, { ok: false }, 400);
      const metaKey = `segcache:${streamId}`;
      const prev = await this.state.storage.get<{ chunks?: number }>(metaKey);
      const toDelete = [metaKey];
      if (prev?.chunks && prev.chunks > 0) {
        for (let i = 0; i < prev.chunks; i++) toDelete.push(`${metaKey}:c${i}`);
      }
      await this.state.storage.delete(toDelete);
      return json(this.env, { ok: true, deleted: toDelete.length });
    }

    if (pathname === "/scheduled") {
      const defaultMin = parseScheduleIntervalMinutes(this.env.SYNC_SCHEDULE_INTERVAL_MINUTES, DEFAULT_SCHEDULE_INTERVAL_MIN);
      const progress = await this.state.storage.get<SyncProgress>("sync_progress") ?? IDLE_SYNC_PROGRESS;
      const storedAt = await this.state.storage.get<number>("last_scheduled_sync_at") ?? 0;
      const lastAllAt = progress.scope === "all" && progress.status === "completed" ? progress.updated_at : 0;
      const lastSyncAt = Math.max(storedAt, lastAllAt);

      if (request.method === "GET") {
        const intervalMin = parseScheduleIntervalMinutes(reqUrl.searchParams.get("interval_minutes"), defaultMin);
        const intervalMs = intervalMin * 60_000;
        const nextDueAt = lastSyncAt ? lastSyncAt + intervalMs : Date.now();
        const remainingSec = lastSyncAt ? Math.max(0, Math.ceil((nextDueAt - Date.now()) / 1000)) : 0;
        return json(this.env, {
          ok: true,
          interval_minutes: intervalMin,
          last_sync_at: lastSyncAt || null,
          next_due_at: nextDueAt,
          remaining_seconds: remainingSec,
          due: remainingSec === 0,
          progress,
        });
      }

      if (request.method === "POST") {
        let body: any = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }
        const force = body?.force === true;
        const intervalMin = parseScheduleIntervalMinutes(body?.interval_minutes, defaultMin);
        const intervalMs = intervalMin * 60_000;
        const now = Date.now();

        if (!force && lastSyncAt > 0 && now - lastSyncAt < intervalMs) {
          const nextDueAt = lastSyncAt + intervalMs;
          const remainingSec = Math.max(1, Math.ceil((nextDueAt - now) / 1000));
          const remainingMin = Math.ceil(remainingSec / 60);
          return json(this.env, {
            ok: true,
            triggered: false,
            deduplicated: false,
            skipped: true,
            reason: "cooldown",
            interval_minutes: intervalMin,
            last_sync_at: lastSyncAt,
            next_due_at: nextDueAt,
            remaining_seconds: remainingSec,
            message: `Last full sync was recent. Next scheduled sync due in ${remainingMin}m.`,
          }, 200);
        }

        const inputs: Record<string, string> = {};
        if (body?.concurrency !== undefined && Number.isFinite(Number(body.concurrency))) {
          const c = Math.max(1, Math.min(30, Math.round(Number(body.concurrency))));
          inputs.concurrency = String(c);
        }
        if (typeof body?.shard === "string" && /^\d+\/\d+$/.test(body.shard.trim())) {
          inputs.shard = body.shard.trim();
        }
        if (typeof body?.allow_av1 === "boolean") {
          inputs.allow_av1 = String(body.allow_av1);
        }

        const dispatchRes = await this.handleDispatch({
          mode: "manual",
          inputs: Object.keys(inputs).length ? inputs : undefined,
        });
        const dispatchData: any = await dispatchRes.json().catch(() => ({}));
        if (!dispatchRes.ok) {
          return json(this.env, dispatchData, dispatchRes.status);
        }

        const triggeredAt = Date.now();
        await this.state.storage.put("last_scheduled_sync_at", triggeredAt);
        const deduplicated = dispatchData?.deduplicated === true;
        return json(this.env, {
          ok: true,
          triggered: !deduplicated,
          deduplicated,
          skipped: false,
          interval_minutes: intervalMin,
          last_sync_at: triggeredAt,
          next_due_at: triggeredAt + intervalMs,
          remaining_seconds: intervalMin * 60,
          message: deduplicated
            ? "A sync is already queued or running."
            : "Scheduled full-library sync started.",
        }, 202);
      }
    }

    if (request.method === "POST" && pathname === "/progress") {
      let payload: any;
      try {
        payload = await request.json();
      } catch {
        return json(this.env, { error: "Invalid progress update." }, 400);
      }
      if (
        !["running", "completed", "failed"].includes(payload?.status) ||
        typeof payload.run_id !== "string" ||
        !/^\d+$/.test(payload.run_id) ||
        !Number.isSafeInteger(payload.completed) ||
        !Number.isSafeInteger(payload.total) ||
        !Number.isSafeInteger(payload.failed) ||
        payload.completed < 0 ||
        payload.total < 0 ||
        payload.completed > payload.total ||
        payload.failed < 0 ||
        payload.failed > payload.completed ||
        typeof payload.message !== "string" ||
        !["all", "stream"].includes(payload.scope) ||
        (payload.scope === "stream" && (typeof payload.stream_id !== "string" || !payload.stream_id))
      ) {
        return json(this.env, { error: "Invalid progress update." }, 400);
      }

      const progress = await this.state.blockConcurrencyWhile(async () => {
        const previous = await this.state.storage.get<SyncProgress>("sync_progress");
        if (previous?.run_id === payload.run_id && ["completed", "failed"].includes(previous.status)) {
          return previous;
        }
        const percentage = payload.status === "completed"
          ? 100
          : payload.total > 0
            ? Math.floor((payload.completed / payload.total) * 100)
            : 0;
        const next: SyncProgress = {
          status: payload.status,
          progress: percentage,
          completed: payload.completed,
          total: payload.total,
          failed: payload.failed,
          message: payload.message.slice(0, 240),
          run_id: payload.run_id,
          scope: payload.scope === "stream" ? "stream" : "all",
          stream_id: payload.scope === "stream" ? payload.stream_id : null,
          updated_at: Date.now(),
        };
        await this.state.storage.put("sync_progress", next);
        if (next.status === "completed") {
          const cacheKeys = await this.state.storage.list({ prefix: "cache:" });
          if (cacheKeys.size > 0) await this.state.storage.delete([...cacheKeys.keys()]);
        }
        return next;
      });
      return json(this.env, { ok: true, progress });
    }

    if (request.method !== "POST" || pathname !== "/dispatch") {
      return json(this.env, { error: "Not found" }, 404);
    }

    let payload: any;
    try {
      payload = await request.json();
    } catch {
      return json(this.env, { error: "Invalid dispatch request." }, 400);
    }
    return await this.handleDispatch(payload);
  }

  private async handleDispatch(payload: any): Promise<Response> {
    const mode: DispatchMode = payload?.mode;
    const inputs = payload?.inputs;
    if (!["manual", "automatic", "retry"].includes(mode) ||
      (inputs !== undefined && (!inputs || typeof inputs !== "object" || Array.isArray(inputs)))) {
      return json(this.env, { error: "Invalid dispatch request." }, 400);
    }

    const repo = (this.env.GITHUB_REPO || "").trim();
    if (!this.env.GITHUB_DISPATCH_TOKEN || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
      return await dispatchWorkflow(this.env, inputs);
    }

    const inputValues: Record<string, string> | undefined = inputs
      ? Object.fromEntries(Object.entries(inputs).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : undefined;
    const streamId = mode === "automatic" ? inputValues?.stream_id : undefined;
    const automaticKey = mode === "automatic" ? `automatic:${streamId || "all"}` : "";
    const now = Date.now();
    const guard = await this.state.blockConcurrencyWhile(async () => {
      const recentGlobalDispatch = await this.state.storage.get<number>("last_dispatch");
      if (mode === "automatic" && automaticKey) {
        const recentStreamDispatch = await this.state.storage.get<number>(automaticKey);
        if (recentStreamDispatch && now - recentStreamDispatch < AUTOMATIC_SYNC_GUARD_MS) return "automatic-recent";
      }
      if (mode !== "retry" && recentGlobalDispatch && now - recentGlobalDispatch < GLOBAL_DISPATCH_GUARD_MS) {
        return "recent";
      }
      await this.state.storage.put("last_dispatch", now);
      return "acquired";
    });

    if (guard === "recent") {
      return json(this.env, { ok: true, deduplicated: true, syncing: true, message: "A sync is already queued or running." }, 202);
    }
    if (guard === "automatic-recent") {
      try {
        if (await hasActiveWorkflow(this.env)) {
          await this.ensureProgressQueued("automatic", streamId);
          return json(this.env, { ok: true, deduplicated: true, syncing: true, message: "A sync is already queued or running." }, 202);
        }
      } catch (err) {
        return json(this.env, { error: err instanceof Error ? err.message : String(err) }, 502);
      }
      return json(
        this.env,
        { error: "The recent automatic sync finished, but the stream is still expired. Use manual sync to retry." },
        409
      );
    }

    try {
      if (mode !== "retry" && (await hasActiveWorkflow(this.env))) {
        await this.ensureProgressQueued(mode, streamId);
        return json(this.env, { ok: true, deduplicated: true, syncing: true, message: "A sync is already queued or running." }, 202);
      }
      await this.state.blockConcurrencyWhile(async () => {
        if (mode === "manual") {
          const automaticKeys = await this.state.storage.list<number>({ prefix: "automatic:" });
          if (automaticKeys.size > 0) await this.state.storage.delete([...automaticKeys.keys()]);
        }
        // Always clear cached pages/items/previews whenever a sync workflow is dispatched.
        const cacheKeys = await this.state.storage.list({ prefix: "cache:" });
        if (cacheKeys.size > 0) await this.state.storage.delete([...cacheKeys.keys()]);
        if (mode === "automatic" && automaticKey) await this.state.storage.put(automaticKey, Date.now());
        if (mode !== "retry") {
          const queued: SyncProgress = {
            status: "queued",
            progress: 0,
            completed: 0,
            total: 0,
            failed: 0,
            message: "Sync queued. Waiting for the GitHub workflow…",
            run_id: null,
            scope: mode === "automatic" && streamId ? "stream" : "all",
            stream_id: mode === "automatic" && streamId ? streamId : null,
            updated_at: Date.now(),
          };
          await this.state.storage.put("sync_progress", queued);
        }
      });
      const result = await dispatchWorkflow(this.env, inputValues);
      if (!result.ok) await this.clearGuard(automaticKey, "GitHub could not start the sync workflow.");
      return result;
    } catch (err) {
      await this.clearGuard(automaticKey, err instanceof Error ? err.message : String(err));
      return json(this.env, { error: err instanceof Error ? err.message : String(err) }, 502);
    }
  }

  private async clearGuard(automaticKey: string, message: string): Promise<void> {
    await this.state.blockConcurrencyWhile(async () => {
      await this.state.storage.delete("last_dispatch");
      if (automaticKey) await this.state.storage.delete(automaticKey);
      const failed: SyncProgress = {
        status: "failed",
        progress: 0,
        completed: 0,
        total: 0,
        failed: 0,
        message: message.slice(0, 240),
        run_id: null,
        scope: automaticKey === "automatic:all" || !automaticKey ? "all" : "stream",
        stream_id: automaticKey.startsWith("automatic:") && automaticKey !== "automatic:all"
          ? automaticKey.slice("automatic:".length)
          : null,
        updated_at: Date.now(),
      };
      await this.state.storage.put("sync_progress", failed);
    });
  }

  private async ensureProgressQueued(mode: DispatchMode, streamId?: string): Promise<void> {
    await this.state.blockConcurrencyWhile(async () => {
      const current = await this.state.storage.get<SyncProgress>("sync_progress");
      if (current?.status === "queued" || current?.status === "running") return;
      const queued: SyncProgress = {
        status: "queued",
        progress: 0,
        completed: 0,
        total: 0,
        failed: 0,
        message: "A GitHub sync is already running. Waiting for progress updates…",
        run_id: null,
        scope: mode === "automatic" && streamId ? "stream" : "all",
        stream_id: mode === "automatic" && streamId ? streamId : null,
        updated_at: Date.now(),
      };
      await this.state.storage.put("sync_progress", queued);
    });
  }
}

const EXPIRED_STATUSES = new Set([401, 403, 404, 410]);

function firstPlaylistEntry(text: string): string | null {
  const uriLine = text.split(/\r?\n/).map((line) => line.trim()).find((line) => line && !line.startsWith("#"));
  if (uriLine) return uriLine;
  return /#EXT-X-PART:[^\r\n]*\bURI="([^"]+)"/i.exec(text)?.[1] ?? null;
}

async function fetchStreamResource(target: URL, env: Env, init: RequestInit): Promise<Response> {
  let current = target;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    if (!hostAllowed(current, env)) throw new Error("Stream host is not allowed by the proxy configuration.");
    const response = await fetch(current.toString(), { ...init, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;

    const location = response.headers.get("Location");
    if (!location) return response;
    await response.body?.cancel();
    if (redirects === 5) throw new Error("The stream resource exceeded the redirect limit.");
    current = new URL(location, current);
  }
  throw new Error("The stream resource exceeded the redirect limit.");
}

/** Probe the playlist and one media segment so stale signed URLs are caught before leaving the library. */
async function isStreamExpired(
  env: Env,
  playlistUrl: string,
  referer: string,
  depth = 0
): Promise<boolean> {
  if (depth > 3) throw new Error("The stream playlist contains too many nested variants.");
  const target = new URL(playlistUrl);
  if (!hostAllowed(target, env)) throw new Error("Stream host is not allowed by the proxy configuration.");
  const response = await fetchStreamResource(target, env, {
    headers: { "User-Agent": UA, Referer: referer },
    signal: AbortSignal.timeout(10_000),
  });
  if (EXPIRED_STATUSES.has(response.status)) return true;
  if (!response.ok) throw new Error(`Stream playlist check failed (upstream HTTP ${response.status}).`);

  const text = await response.text();
  if (!text.trimStart().startsWith("#EXTM3U")) throw new Error("The stream did not return a valid HLS playlist.");
  const entry = firstPlaylistEntry(text);
  if (!entry) return true;
  const entryUrl = new URL(entry, response.url || target.toString());

  if (text.includes("#EXT-X-STREAM-INF") || /\.m3u8$/i.test(entryUrl.pathname)) {
    return await isStreamExpired(env, entryUrl.toString(), referer, depth + 1);
  }
  if (!hostAllowed(entryUrl, env)) throw new Error("Stream segment host is not allowed by the proxy configuration.");

  const segment = await fetchStreamResource(entryUrl, env, {
    headers: { "User-Agent": UA, Referer: referer, Range: "bytes=0-0" },
    signal: AbortSignal.timeout(10_000),
  });
  if (EXPIRED_STATUSES.has(segment.status)) return true;
  if (!segment.ok && segment.status !== 206) {
    throw new Error(`Stream segment check failed (upstream HTTP ${segment.status}).`);
  }
  if (segment.body) await segment.body.cancel();
  return false;
}

async function startAutomaticSync(env: Env, streamId?: string): Promise<Response> {
  const result = await dispatchCoordinated(
    env,
    streamId ? { stream_id: streamId } : undefined,
    "automatic"
  );
  const data: any = await result.json();
  if (!result.ok) return json(env, data, result.status);
  return json(env, { syncing: true, deduplicated: data?.deduplicated === true }, 202);
}

async function checkStreamAndMaybeSync(env: Env, streamId: string, syncAll: boolean): Promise<Response> {
  if (env.SYNC_DISPATCHER) {
    const progress = await getSyncProgress(env);
    if (
      (progress.status === "queued" || progress.status === "running") &&
      (progress.scope === "all" || progress.stream_id === streamId)
    ) {
      return json(env, { syncing: true, deduplicated: true, scope: progress.scope }, 202);
    }
  }

  const item = await fetchStreamById(env, streamId, true);
  if (!item) return json(env, { error: "Stream ID not found." }, 404);

  if (typeof item.url !== "string" || !item.url) return json(env, { error: "Item missing encrypted url." }, 400);

  const pageUrl = await decryptUrl(item.url, env);
  if (!pageUrl) return json(env, { error: "Could not decrypt stream url." }, 400);
  // Always read the latest segments from the API so a finished sync is seen immediately.
  const segments = await fetchSegments(env, streamId, null);
  if (!segments) {
    await invalidateStreamsCache(env, undefined, true);
    return await startAutomaticSync(env, syncAll ? undefined : streamId);
  }
  const playlistUrl = await decryptUrl(segments.segmentUrl, env);
  if (!playlistUrl) return json(env, { error: "Could not decrypt segmentUrl." }, 400);
  if (await isStreamExpired(env, playlistUrl, pageUrl)) {
    await invalidateStreamsCache(env, undefined, true);
    return await startAutomaticSync(env, syncAll ? undefined : streamId);
  }
  return json(env, { ready: true, child_url: playlistUrl, page_url: pageUrl });
}

async function handleSyncSegmentsCache(req: Request, env: Env): Promise<Response> {
  const secret = env.GITHUB_SYNC_CALLBACK_SECRET || "";
  const authorization = req.headers.get("Authorization") || "";
  if (!secret) return json(env, { error: "Sync callback is not configured on the server." }, 503);
  if (!authorization.startsWith("Bearer ") || !(await safeEqual(authorization.slice(7), secret))) {
    return json(env, { error: "Unauthorized" }, 401);
  }
  if (!env.SYNC_DISPATCHER) return json(env, { error: "Sync cache storage is not configured." }, 503);

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json(env, { error: "Invalid segments cache payload." }, 400);
  }
  const streamId = typeof payload?.stream_id === "string" ? payload.stream_id.trim() : "";
  const segmentsUrl = payload?.segments_url;
  if (
    !streamId ||
    !Array.isArray(segmentsUrl) ||
    segmentsUrl.length > 25_000 ||
    !segmentsUrl.every((s: unknown) => typeof s === "string")
  ) {
    return json(env, { error: "Invalid segments cache payload." }, 400);
  }

  const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
  const response = await env.SYNC_DISPATCHER.get(id).fetch("https://sync-dispatcher/segcache/put", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      stream_id: streamId,
      segments_url: segmentsUrl,
      ttl_ms: payload?.ttl_ms,
    }),
  });
  const data: any = await response.json().catch(() => ({}));
  streamByIdMemCache.delete(streamId);
  publicItemMemCache.delete(streamId);
  return json(env, data, response.status);
}

async function handleSyncProgressCallback(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const secret = env.GITHUB_SYNC_CALLBACK_SECRET || "";
  const authorization = req.headers.get("Authorization") || "";
  if (!secret) return json(env, { error: "Sync callback is not configured on the server." }, 503);
  if (!authorization.startsWith("Bearer ") || !(await safeEqual(authorization.slice(7), secret))) {
    return json(env, { error: "Unauthorized" }, 401);
  }

  if (!env.SYNC_DISPATCHER) return json(env, { error: "Sync progress storage is not configured." }, 503);
  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json(env, { error: "Invalid progress callback payload." }, 400);
  }
  if (
    !["running", "completed", "failed"].includes(payload?.status) ||
    typeof payload.run_id !== "string" ||
    !/^\d+$/.test(payload.run_id) ||
    !Number.isSafeInteger(payload.completed) ||
    !Number.isSafeInteger(payload.total) ||
    !Number.isSafeInteger(payload.failed) ||
    payload.completed < 0 ||
    payload.total < 0 ||
    payload.completed > payload.total ||
    payload.failed < 0 ||
    payload.failed > payload.completed ||
    typeof payload.message !== "string" ||
    !["all", "stream"].includes(payload.scope) ||
    (payload.scope === "stream" && (typeof payload.stream_id !== "string" || !payload.stream_id))
  ) {
    return json(env, { error: "Invalid progress callback payload." }, 400);
  }

  const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
  const response = await env.SYNC_DISPATCHER.get(id).fetch("https://sync-dispatcher/progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data: any = await response.json();
  if (payload.status === "completed" || payload.status === "failed") {
    await invalidateStreamsCache(env, ctx, true);
  }
  return json(env, data, response.status);
}

async function getSyncProgress(env: Env): Promise<SyncProgress> {
  if (!env.SYNC_DISPATCHER) throw new Error("Sync progress storage is not configured.");
  const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
  const response = await env.SYNC_DISPATCHER.get(id).fetch("https://sync-dispatcher/status");
  if (!response.ok) throw new Error(`Could not read sync progress (HTTP ${response.status}).`);
  const data: unknown = await response.json();
  if (!isSyncProgress(data)) throw new Error("Sync progress storage returned an invalid response.");
  return data;
}

async function readSyncProgress(env: Env): Promise<Response> {
  try {
    return json(env, await getSyncProgress(env));
  } catch (err) {
    return json(env, { error: err instanceof Error ? err.message : String(err) }, 503);
  }
}

async function handleStartupSyncCheck(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json(env, { error: "Invalid startup check payload." }, 400);
  }
  if (typeof payload?.stream_id !== "string" || !payload.stream_id) {
    return json(env, { error: "A stream_id is required for the startup check." }, 400);
  }
  await invalidateStreamsCache(env, ctx, true);
  return await checkStreamAndMaybeSync(env, payload.stream_id, true);
}

async function handleSyncRetry(req: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const secret = env.GITHUB_SYNC_CALLBACK_SECRET || "";
  const authorization = req.headers.get("Authorization") || "";
  if (!secret) return json(env, { error: "Sync callback is not configured on the server." }, 503);
  if (!authorization.startsWith("Bearer ") || !(await safeEqual(authorization.slice(7), secret))) {
    return json(env, { error: "Unauthorized" }, 401);
  }

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return json(env, { error: "Invalid JSON callback payload." }, 400);
  }

  const retryAttempt = payload?.retry_attempt;
  if (
    payload?.error !== "No stream variants to select from" ||
    !Number.isInteger(retryAttempt) ||
    retryAttempt < 0 ||
    typeof payload.stream_filter !== "string" ||
    typeof payload.dry_run !== "boolean" ||
    typeof payload.allow_av1 !== "boolean"
  ) {
    return json(env, { error: "Invalid sync retry callback payload." }, 400);
  }

  const configuredMaxRetries = env.GITHUB_SYNC_MAX_RETRIES?.trim();
  const maxRetries = configuredMaxRetries ? Number(configuredMaxRetries) : DEFAULT_MAX_SYNC_RETRIES;
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
    return json(env, { error: "GITHUB_SYNC_MAX_RETRIES must be a non-negative integer." }, 503);
  }
  if (retryAttempt >= maxRetries) {
    return json(env, { error: `Preflight retry limit (${maxRetries}) reached.` }, 409);
  }

  await invalidateStreamsCache(env, ctx, true);
  const result = await dispatchCoordinated(env, {
    retry_attempt: String(retryAttempt + 1),
    stream_id: payload.stream_filter,
    dry_run: String(payload.dry_run),
    allow_av1: String(payload.allow_av1),
  }, "retry");
  if (!result.ok) return result;
  return json(
    env,
    {
      ok: true,
      retry_attempt: retryAttempt + 1,
      stream_id: typeof payload.stream_id === "string" ? payload.stream_id : undefined,
    },
    202
  );
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(env) });

    if (req.method === "POST" && url.pathname === "/api/sync/retry") {
      try {
        return await handleSyncRetry(req, env, ctx);
      } catch (err) {
        return json(env, { error: String((err as Error)?.message || err) }, 500);
      }
    }
    if (req.method === "POST" && url.pathname === "/api/sync/progress") {
      try {
        return await handleSyncProgressCallback(req, env, ctx);
      } catch (err) {
        return json(env, { error: String((err as Error)?.message || err) }, 500);
      }
    }
    if (req.method === "POST" && url.pathname === "/api/sync/segments-cache") {
      try {
        return await handleSyncSegmentsCache(req, env);
      } catch (err) {
        return json(env, { error: String((err as Error)?.message || err) }, 500);
      }
    }

    const presented = await authenticate(req, url, env);
    if (!presented) return json(env, { error: "Unauthorized" }, 401);
    // Only echo the token into rewritten URLs when the client itself used ?t= (native HLS).
    const queryToken = req.headers.get("Authorization") ? null : presented;

    try {
      if (req.method === "GET" && url.pathname === "/api/streams") {
        const forceRefresh = ["1", "true"].includes((url.searchParams.get("refresh") || "").toLowerCase());
        const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
        const pageSize = Math.min(
          100,
          Math.max(1, Number.parseInt(url.searchParams.get("page_size") || String(DEFAULT_PAGE_SIZE), 10) || DEFAULT_PAGE_SIZE)
        );
        const base = env.STREAM_API_BASE_URL.replace(/\/$/, "");
        const cacheKey = `${page}:${pageSize}`;
        const doKey = `public_page:${cacheKey}`;
        const listHeaders = (cacheStatus: string) => ({
          "Content-Type": "application/json",
          "Cache-Control": "private, max-age=60, stale-while-revalidate=120",
          "X-Cache": cacheStatus,
          ...corsHeaders(env),
        });

        const memHit = publicPageMemCache.get(cacheKey);
        if (!forceRefresh && memHit && memHit.base === base && Date.now() - memHit.at < STREAM_CACHE_TTL_MS) {
          return new Response(JSON.stringify(memHit.data), { headers: listHeaders("HIT-MEM") });
        }
        if (!forceRefresh) {
          const doCached = await readDoCache(env, doKey);
          if (doCached && typeof doCached === "object" && Array.isArray((doCached as any).items)) {
            const data = doCached as PublicPageData;
            if (publicPageMemCache.size > 50) publicPageMemCache.clear();
            publicPageMemCache.set(cacheKey, { base, at: Date.now(), data });
            return new Response(JSON.stringify(data), { headers: listHeaders("HIT-DO") });
          }
        }
        const rawItems = await fetchStreamPage(env, page, pageSize);
        const publicItems = await Promise.all(rawItems.map((it) => publicItem(it, env)));
        const data: PublicPageData = {
          items: publicItems,
          page,
          page_size: pageSize,
          has_more: rawItems.length >= pageSize,
        };
        if (publicPageMemCache.size > 50) publicPageMemCache.clear();
        publicPageMemCache.set(cacheKey, { base, at: Date.now(), data });
        writeDoCache(env, ctx, doKey, data, PUBLIC_CACHE_TTL_MS);
        return new Response(JSON.stringify(data), { headers: listHeaders("MISS") });
      }

      const itemMatch = url.pathname.match(/^\/api\/streams\/([^/]+)$/);
      if (req.method === "GET" && itemMatch) {
        const streamId = decodeURIComponent(itemMatch[1]);
        const base = env.STREAM_API_BASE_URL.replace(/\/$/, "");
        const doKey = `public_item:${streamId}`;
        const itemHeaders = (cacheStatus: string) => ({
          "Content-Type": "application/json",
          "Cache-Control": "private, max-age=60, stale-while-revalidate=120",
          "X-Cache": cacheStatus,
          ...corsHeaders(env),
        });
        const memHit = publicItemMemCache.get(streamId);
        if (memHit && memHit.base === base && Date.now() - memHit.at < STREAM_CACHE_TTL_MS) {
          return new Response(JSON.stringify({ item: memHit.item }), { headers: itemHeaders("HIT-MEM") });
        }
        const doCached = await readDoCache(env, doKey);
        if (doCached && typeof doCached === "object" && "id" in doCached) {
          if (publicItemMemCache.size > 200) publicItemMemCache.clear();
          publicItemMemCache.set(streamId, { base, at: Date.now(), item: doCached });
          return new Response(JSON.stringify({ item: doCached }), { headers: itemHeaders("HIT-DO") });
        }
        const raw = await fetchStreamById(env, streamId);
        if (!raw) return json(env, { error: "Stream not found" }, 404);
        const pub = await publicItem(raw, env);
        if (publicItemMemCache.size > 200) publicItemMemCache.clear();
        publicItemMemCache.set(streamId, { base, at: Date.now(), item: pub });
        writeDoCache(env, ctx, doKey, pub, PUBLIC_CACHE_TTL_MS);
        return new Response(JSON.stringify({ item: pub }), { headers: itemHeaders("MISS") });
      }

      const previewMatch = url.pathname.match(/^\/api\/streams\/([^/]+)\/preview\.m3u8$/);
      if ((req.method === "GET" || req.method === "HEAD") && previewMatch) {
        const forcePreviewRefresh = ["1", "true"].includes((url.searchParams.get("refresh") || "").toLowerCase());
        return await handleStreamPreview(decodeURIComponent(previewMatch[1]), env, queryToken, ctx, forcePreviewRefresh);
      }

      const segmentsCacheMatch = url.pathname.match(/^\/api\/streams\/([^/]+)\/segments$/);
      if (req.method === "GET" && segmentsCacheMatch) {
        const streamId = decodeURIComponent(segmentsCacheMatch[1]);
        const cached = await readDoSegmentsCache(env, streamId, false);
        return new Response(
          JSON.stringify({
            id: streamId,
            cached: cached.hit,
            segments_count: cached.segments_count,
            segmentsUrl: cached.segments_url,
            source: "cache",
          }),
          {
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "private, max-age=60",
              "X-Cache": cached.hit ? "HIT-DO" : "MISS",
              ...corsHeaders(env),
            },
          }
        );
      }

      const deleteMatch = url.pathname.match(/^\/api\/streams\/([^/]+)$/);
      if (req.method === "DELETE" && deleteMatch) {
        const streamId = decodeURIComponent(deleteMatch[1]);
        const upstream = await fetch(
          `${env.STREAM_API_BASE_URL.replace(/\/$/, "")}/streams/${encodeURIComponent(streamId)}`,
          { method: "DELETE", headers: { "User-Agent": UA } }
        );
        if (upstream.status === 404) return json(env, { error: "Stream not found" }, 404);
        if (!upstream.ok) {
          const errBody: any = await upstream.json().catch(() => null);
          const message = errBody?.detail || errBody?.error || `Upstream delete failed (HTTP ${upstream.status})`;
          return json(env, { error: String(message) }, upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502);
        }
        invalidateStreamsCache(env, ctx);
        deleteDoSegmentsCache(env, ctx, streamId);
        const body = upstream.status === 204 ? null : await upstream.json().catch(() => null);
        return json(env, { ok: true, id: streamId, ...(body && typeof body === "object" ? body : {}) }, 200);
      }

      if (req.method === "GET" && url.pathname === "/api/sync/progress") {
        return await readSyncProgress(env);
      }
      if (req.method === "POST" && url.pathname === "/api/sync/check") {
        return await handleStartupSyncCheck(req, env, ctx);
      }

      const m = url.pathname.match(/^\/api\/streams\/([^/]+)\/resolve$/);
      const prepare = url.pathname.match(/^\/api\/streams\/([^/]+)\/prepare$/);
      if (req.method === "POST" && prepare) {
        return await checkStreamAndMaybeSync(env, decodeURIComponent(prepare[1]), false);
      }

      if (req.method === "POST" && m) {
        const streamId = decodeURIComponent(m[1]);
        const item = await fetchStreamById(env, streamId, true);
        if (!item) return json(env, { error: "Stream ID not found" }, 404);
        if (!item.url) return json(env, { error: "Item missing encrypted url" }, 400);

        // Referer = decrypted source page url (same value the proxy needs as ?ref=)
        const pageUrl = await decryptUrl(item.url, env);
        if (!pageUrl) return json(env, { error: "Could not decrypt stream url" }, 400);

        // 1) Always fetch fresh segments metadata from the API (never from stale cache)
        //    and read segment count from the Worker DO cache.
        const segments = await fetchSegments(env, streamId, null);
        if (segments) {
          const childUrl = await decryptUrl(segments.segmentUrl, env);
          if (!childUrl) return json(env, { error: "Could not decrypt segmentUrl" }, 400);
          const segMeta = await readDoSegmentsCache(env, streamId, true);
          return json(env, {
            id: streamId,
            child_url: childUrl,
            page_url: pageUrl,
            segments_count: segMeta.hit ? segMeta.segments_count : (segments.segmentsUrl?.length ?? 0),
            source: "segments",
          });
        }

        // Not synced (or the segments API returned an unexpected shape). No scraping from the worker:
        // the source site blocks Cloudflare IPs (503), so run sync_segments.py instead.
        return json(
          env,
          { error: "No synced segments for this stream. Run sync_segments.py first." },
          404
        );
      }

      if (req.method === "POST" && url.pathname === "/api/sync") {
        await invalidateStreamsCache(env, ctx, true);
        return await handleSync(env);
      }

      if ((req.method === "GET" || req.method === "POST") && url.pathname === "/api/sync/scheduled") {
        if (!env.SYNC_DISPATCHER) return json(env, { error: "Sync dispatch protection is not configured." }, 503);
        const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
        if (req.method === "GET") {
          return env.SYNC_DISPATCHER.get(id).fetch(`https://sync-dispatcher/scheduled${url.search}`);
        }
        let body: any = {};
        try {
          body = await req.json();
        } catch {
          body = {};
        }
        // Also support query params (?force=1&interval_minutes=120&concurrency=12&shard=0/4) for simple webhooks.
        if (body.force === undefined && url.searchParams.has("force")) {
          body.force = ["1", "true", "yes"].includes((url.searchParams.get("force") || "").toLowerCase());
        }
        if (body.interval_minutes === undefined && url.searchParams.has("interval_minutes")) {
          body.interval_minutes = Number(url.searchParams.get("interval_minutes"));
        }
        if (body.concurrency === undefined && url.searchParams.has("concurrency")) {
          body.concurrency = Number(url.searchParams.get("concurrency"));
        }
        if (body.shard === undefined && url.searchParams.has("shard")) {
          body.shard = url.searchParams.get("shard");
        }
        await invalidateStreamsCache(env, ctx, true);
        return env.SYNC_DISPATCHER.get(id).fetch("https://sync-dispatcher/scheduled", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      }

      if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/proxy") {
        return await handleProxy(req, url, env, queryToken, ctx);
      }

      return json(env, { error: "Not found" }, 404);
    } catch (err) {
      return json(env, { error: String((err as Error)?.message || err) }, 500);
    }
  },

  /** Optional Cloudflare Cron Trigger handler (enable AUTO_SYNC_CRON = "true" + [triggers] crons in wrangler.toml). */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (env.AUTO_SYNC_CRON !== "true" || !env.SYNC_DISPATCHER) return;
    const defaultMin = parseScheduleIntervalMinutes(env.SYNC_SCHEDULE_INTERVAL_MINUTES, DEFAULT_SCHEDULE_INTERVAL_MIN);
    // Allow a 15-minute grace window so a previous run finishing a few minutes past the hour
    // does not cause the next 2-hour cron tick to skip.
    const cronCooldownMin = Math.max(5, defaultMin - 15);
    const id = env.SYNC_DISPATCHER.idFromName("sync-segments");
    ctx.waitUntil(
      invalidateStreamsCache(env, ctx, true).then(() =>
        env.SYNC_DISPATCHER!.get(id).fetch("https://sync-dispatcher/scheduled", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force: false, interval_minutes: cronCooldownMin }),
        })
      )
    );
  },
};
