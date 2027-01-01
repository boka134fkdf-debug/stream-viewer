"""
sync_segments.py

Sync all video streams -> update each stream's segments on the API
(so the player frontend can use them later in online mode).

Flow per stream:
  1. GET  /streams                      (all pages)
  2. decrypt stream url -> page url
  3. handler.scrape_variants(page_url)  -> select variant -> child_url (m3u8)
     (retried up to 10 times per stream on "No stream variants to select from")
  4. fetch the m3u8 and parse every segment URL (incl. EXT-X-MAP init segment)
  5. encrypt segmentUrl (plus optional thumbnailUrl) -> send to API /streams/{id}/segments
  6. encrypt segmentsUrl -> store in Worker Durable Object cache (/api/sync/segments-cache)

Body sent to API:
{
  "segments": {
    "segmentUrl": "<encrypted m3u8 url>",
    "thumbnailUrl": "<optional encrypted thumbnail url>",
    "durationSeconds": 1234
  }
}

Usage:
    python sync_segments.py
    python sync_segments.py --concurrency 4
    python sync_segments.py --id 55a447e7-c438-4d11-892d-a1d96f22f8d7
    python sync_segments.py --dry-run
    python sync_segments.py --allow-av1      # keep AV1 even if an H.264/HEVC variant exists

Env:
    STREAM_API_BASE_URL   default https://localhost:8080/api/external
    SEGMENTS_HTTP_METHOD  default PATCH (set to PUT / POST if your API needs it)
"""

import argparse
import asyncio
import os
import re
import sys
import time
from dataclasses import dataclass, field
from urllib.parse import urljoin

import httpx

from handlers import get_handler
from handlers.base import SAFARI_NO_AV1_USER_AGENT
from security import decrypt_url, encrypt_url  # encrypt_url must be the inverse of decrypt_url

API_BASE_URL = os.environ.get(
    "STREAM_API_BASE_URL",
    "",
)
SEGMENTS_HTTP_METHOD = os.environ.get("SEGMENTS_HTTP_METHOD", "PATCH").upper()

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
PAGE_SIZE = 100
MAX_RETRIES = 3

# Per-stream retry for the scrape + select step
RETRY_MSG = "No stream variants to select from"
VARIANT_ATTEMPTS = 10
VARIANT_DELAY = 10  # seconds between attempts
WORKER_API_BASE_URL = os.environ.get("WORKER_API_BASE_URL", "").rstrip("/")
SYNC_RETRY_CALLBACK_SECRET = os.environ.get("SYNC_RETRY_CALLBACK_SECRET", "")
SYNC_RETRY_ATTEMPT = int(os.environ.get("SYNC_RETRY_ATTEMPT", "0"))
SYNC_STREAM_ID = os.environ.get("STREAM_ID", "")
SYNC_DRY_RUN = os.environ.get("DRY_RUN", "false").lower() == "true"
SYNC_ALLOW_AV1 = os.environ.get("ALLOW_AV1", "false").lower() == "true"
SYNC_RUN_ID = os.environ.get("GITHUB_RUN_ID", "")

MAP_URI_RE = re.compile(r'URI="([^"]+)"')
OG_IMAGE_RE = re.compile(
    r'<meta\b[^>]*?(?:property|name)\s*=\s*["\'](?:og:image(?::secure_url)?|twitter:image)["\'][^>]*?>', re.I
)
CONTENT_RE = re.compile(r'content\s*=\s*["\']([^"\']+)["\']', re.I)


@dataclass
class SyncResult:
    stream_id: str
    ok: bool
    segments: int = 0
    error: str = ""


@dataclass
class Summary:
    results: list[SyncResult] = field(default_factory=list)

    @property
    def success(self) -> int:
        return sum(1 for r in self.results if r.ok)

    @property
    def failed(self) -> int:
        return sum(1 for r in self.results if not r.ok)


# --------------------------------------------------------------------------- #
# API helpers
# --------------------------------------------------------------------------- #
async def request_with_retry(client: httpx.AsyncClient, method: str, url: str, **kwargs) -> httpx.Response:
    last_exc: Exception | None = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            resp = await client.request(method, url, **kwargs)
            resp.raise_for_status()
            return resp
        except (httpx.HTTPError, httpx.TimeoutException) as exc:
            last_exc = exc
            # don't retry on 4xx (except 429)
            if isinstance(exc, httpx.HTTPStatusError):
                code = exc.response.status_code
                if 400 <= code < 500 and code != 429:
                    raise
            if attempt < MAX_RETRIES:
                await asyncio.sleep(1.5 * attempt)
    assert last_exc is not None
    raise last_exc


async def fetch_all_streams(api_base_url: str, client: httpx.AsyncClient) -> list[dict]:
    streams_url = f"{api_base_url.rstrip('/')}/streams"
    all_items: list[dict] = []
    page = 1
    while True:
        resp = await request_with_retry(
            client, "GET", streams_url, params={"page": page, "page_size": PAGE_SIZE}
        )
        payload = resp.json()
        items = payload.get("items", []) if isinstance(payload, dict) else payload
        if not isinstance(items, list) or not items:
            break
        all_items.extend(items)
        if len(items) < PAGE_SIZE:
            break
        page += 1
    return all_items


async def report_sync_progress(
    client: httpx.AsyncClient,
    status: str,
    completed: int,
    total: int,
    failed: int,
    message: str,
    scope: str,
    stream_id: str | None,
) -> None:
    """Best-effort progress callback; a reporting outage must not cancel the stream sync."""
    if not WORKER_API_BASE_URL and not SYNC_RETRY_CALLBACK_SECRET and not SYNC_RUN_ID:
        return
    if not WORKER_API_BASE_URL or not SYNC_RETRY_CALLBACK_SECRET or not SYNC_RUN_ID:
        print("[progress] callback settings are incomplete; progress will not be reported.", file=sys.stderr, flush=True)
        return

    try:
        response = await client.post(
            f"{WORKER_API_BASE_URL}/api/sync/progress",
            headers={"Authorization": f"Bearer {SYNC_RETRY_CALLBACK_SECRET}"},
            json={
                "run_id": SYNC_RUN_ID,
                "status": status,
                "completed": completed,
                "total": total,
                "failed": failed,
                "message": message,
                "scope": scope,
                "stream_id": stream_id if scope == "stream" else None,
            },
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        print(f"[progress] callback failed: {exc}", file=sys.stderr, flush=True)
        return

    if not response.is_success:
        print(f"[progress] callback rejected (HTTP {response.status_code}).", file=sys.stderr, flush=True)


async def push_segments(
    api_base_url: str,
    client: httpx.AsyncClient,
    stream_id: str,
    segment_url: str,
    thumbnail_url: str | None = None,
    duration: float | None = None,
) -> None:
    url = f"{api_base_url.rstrip('/')}/streams/{stream_id}/segments"
    body = {
        "segments": {
            "segmentUrl": segment_url,
        }
    }
    if thumbnail_url:
        # The viewer's worker reads this back (encrypted). Your API must store the extra field.
        body["segments"]["thumbnailUrl"] = thumbnail_url
    if duration:
        body["segments"]["durationSeconds"] = round(duration)
    await request_with_retry(client, SEGMENTS_HTTP_METHOD, url, json=body)


async def push_segments_to_worker_cache(
    client: httpx.AsyncClient,
    stream_id: str,
    segments_url: list[str],
) -> bool:
    """Best-effort cache write of encrypted segment URLs to the Worker Durable Object cache."""
    if not WORKER_API_BASE_URL or not SYNC_RETRY_CALLBACK_SECRET:
        return False
    try:
        response = await client.post(
            f"{WORKER_API_BASE_URL}/api/sync/segments-cache",
            headers={"Authorization": f"Bearer {SYNC_RETRY_CALLBACK_SECRET}"},
            json={
                "stream_id": stream_id,
                "segments_url": segments_url,
            },
            timeout=15.0,
        )
    except httpx.HTTPError as exc:
        print(f"[cache] {stream_id} segments cache failed: {exc}", file=sys.stderr, flush=True)
        return False

    if not response.is_success:
        print(
            f"[cache] {stream_id} segments cache rejected (HTTP {response.status_code}).",
            file=sys.stderr,
            flush=True,
        )
        return False
    return True


# --------------------------------------------------------------------------- #
# m3u8 parsing
# --------------------------------------------------------------------------- #
def parse_playlist(text: str, base_url: str) -> tuple[list[str], list[str]]:
    """
    Returns (segments, variant_playlists).
    - segments: absolute URLs of media segments (init segment from EXT-X-MAP first)
    - variant_playlists: absolute URLs if this is a master playlist
    """
    segments: list[str] = []
    variants: list[str] = []
    expect_variant = False

    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue

        if line.startswith("#EXT-X-STREAM-INF"):
            expect_variant = True
            continue

        if line.startswith("#EXT-X-MAP:"):
            m = MAP_URI_RE.search(line)
            if m:
                init_url = urljoin(base_url, m.group(1))
                if init_url not in segments:
                    segments.append(init_url)
            continue

        if line.startswith("#"):
            continue

        abs_url = urljoin(base_url, line)
        if expect_variant:
            variants.append(abs_url)
            expect_variant = False
        else:
            segments.append(abs_url)

    return segments, variants


EXTINF_RE = re.compile(r"#EXTINF:([0-9.]+)")


def parse_duration(text: str) -> float | None:
    total = sum(float(x) for x in EXTINF_RE.findall(text))
    return total or None


async def collect_segments(
    client: httpx.AsyncClient, child_url: str, referer: str | None
) -> tuple[str, list[str], float | None]:
    """Fetch the playlist (following a master -> media hop if needed) and compute duration in one pass."""
    headers = {"Referer": referer} if referer else {}
    current_url = child_url

    for _ in range(3):  # master -> media safety loop
        resp = await request_with_retry(client, "GET", current_url, headers=headers)
        segments, variants = parse_playlist(resp.text, str(resp.url))
        if segments:
            return current_url, segments, parse_duration(resp.text)
        if variants:
            current_url = variants[0]
            continue
        break

    raise RuntimeError("Playlist has no segments")


async def fetch_duration(client: httpx.AsyncClient, playlist_url: str, referer: str | None) -> float | None:
    """Total length in seconds = sum of every #EXTINF in the media playlist."""
    try:
        headers = {"Referer": referer} if referer else {}
        resp = await request_with_retry(client, "GET", playlist_url, headers=headers)
        return parse_duration(resp.text)
    except Exception:  # noqa: BLE001
        return None


def extract_thumbnail_from_html(html: str, base_url: str) -> str | None:
    """Extract og:image / twitter:image from already-fetched HTML without an extra HTTP request."""
    if not html:
        return None
    for tag in OG_IMAGE_RE.findall(html[:200_000]):
        m = CONTENT_RE.search(tag)
        if m:
            return urljoin(base_url, m.group(1).replace("&amp;", "&"))
    return None


async def find_thumbnail(client: httpx.AsyncClient, page_url: str) -> str | None:
    """og:image / twitter:image of the source page, or None."""
    try:
        resp = await client.get(page_url, headers={"Accept": "text/html"})
        if resp.status_code != 200:
            return None
        return extract_thumbnail_from_html(resp.text, str(resp.url))
    except Exception:  # noqa: BLE001
        pass
    return None


# --------------------------------------------------------------------------- #
# Codec check (AV1 needs a hardware decoder that most phones do not have)
# --------------------------------------------------------------------------- #
def codec_from_declaration(codecs: str) -> str:
    """Infer codec from an #EXT-X-STREAM-INF CODECS="..." attribute without a network request."""
    c = (codecs or "").lower()
    if "av01" in c:
        return "av1"
    if "hvc1" in c or "hev1" in c:
        return "hevc"
    if "avc1" in c or "avc3" in c:
        return "avc"
    return "unknown"


async def sniff_codec(client: httpx.AsyncClient, init_url: str, referer: str | None) -> str:
    """
    Look inside the first 64 KB of the fMP4 init segment (first entry from EXT-X-MAP)
    and return "av1", "hevc", "avc" or "unknown". MPEG-TS segments have no codec box -> "unknown".
    """
    headers = {"Range": "bytes=0-65535"}
    if referer:
        headers["Referer"] = referer
    try:
        resp = await request_with_retry(client, "GET", init_url, headers=headers)
    except Exception:  # noqa: BLE001
        return "unknown"
    data = resp.content[:65536]
    if b"av01" in data or b"av1C" in data:
        return "av1"
    if b"hvc1" in data or b"hev1" in data:
        return "hevc"
    if b"avc1" in data or b"avc3" in data:
        return "avc"
    return "unknown"


def _variant_height(v: dict) -> int:
    if v.get("height"):
        return int(v["height"])
    res = str(v.get("resolution") or "")
    if "x" in res:
        try:
            return int(res.split("x", 1)[1])
        except ValueError:
            return 0
    return 0


async def pick_playable(
    client: httpx.AsyncClient,
    variants: list[dict],
    chosen: dict,
    playlist_url: str,
    segments: list[str],
    page_url: str,
    avoid_av1: bool,
    handler=None,
    label: str = "",
    duration: float | None = None,
) -> tuple[str, list[str], str, float | None]:
    """
    If the chosen variant is AV1, look for another variant (closest resolution first)
    that is not. If all variants from the first master playlist are AV1, also probe
    remaining candidate master playlists and a desktop Safari 16 UA (no AV1 support)
    to coax H.264/HEVC from UA-negotiating CDNs. Returns (playlist_url, segments, codec, duration).
    """
    declared = codec_from_declaration(str(chosen.get("codecs") or ""))
    codec = declared if declared != "unknown" else await sniff_codec(client, segments[0], page_url)
    if codec != "av1" or not avoid_av1:
        return playlist_url, segments, codec, duration

    want = _variant_height(chosen)
    tried_urls: set[str] = {chosen.get("child_url") or "", playlist_url}

    async def _try_pool(pool: list[dict]) -> tuple[str, list[str], str, float | None] | None:
        candidates = [
            v for v in pool
            if v.get("child_url")
            and v["child_url"] not in tried_urls
            and "av01" not in str(v.get("codecs") or "").lower()
        ]
        candidates.sort(key=lambda v: (abs(_variant_height(v) - want), -(v.get("bandwidth") or 0)))
        for v in candidates:
            tried_urls.add(v["child_url"])
            try:
                alt_url, alt_segments, alt_duration = await collect_segments(client, v["child_url"], page_url)
            except Exception:  # noqa: BLE001
                continue
            alt_declared = codec_from_declaration(str(v.get("codecs") or ""))
            alt_codec = alt_declared if alt_declared != "unknown" else await sniff_codec(client, alt_segments[0], page_url)
            if alt_codec != "av1":
                print(f"       AV1 variant replaced by {alt_codec} ({v.get('resolution') or _variant_height(v)})")
                return alt_url, alt_segments, alt_codec, alt_duration
        return None

    found = await _try_pool(variants)
    if found:
        return found

    # Second chance: inspect ALL candidate master playlists on the page + re-fetch with Safari 16 UA.
    extra_masters_checked = 0
    if handler is not None:
        for ua in (None, SAFARI_NO_AV1_USER_AGENT):
            try:
                extra_variants = await asyncio.to_thread(
                    handler.scrape_variants, page_url, ua, True
                )
            except TypeError:
                continue
            except Exception:  # noqa: BLE001
                continue
            extra_masters_checked += len({v.get("master_url") for v in extra_variants if v.get("master_url")})
            found = await _try_pool(extra_variants)
            if found:
                return found

    print(
        f"       WARNING: only AV1 is available for this stream "
        f"(checked {len(tried_urls)} variant(s), {extra_masters_checked} master(s); will not play on older iPhones)"
    )
    return playlist_url, segments, codec, duration


# --------------------------------------------------------------------------- #
# Scrape + select with per-stream retry
# --------------------------------------------------------------------------- #
async def scrape_and_select(
    handler,
    page_url: str,
    label: str,
    stream_id: str,
    attempts: int = VARIANT_ATTEMPTS,
    avoid_av1: bool = True,
) -> tuple[list[dict], dict | None]:
    """
    Scrape variants and select one. Re-scrapes from scratch on every attempt and
    retries ONLY the "No stream variants to select from" error; anything else raises.
    """
    for attempt in range(1, attempts + 1):
        try:
            variants = await asyncio.to_thread(handler.scrape_variants, page_url)
            try:
                variant = handler.select_variant(variants, label, avoid_av1=avoid_av1)
            except TypeError:
                variant = handler.select_variant(variants, label)
            return variants, variant
        except RuntimeError as exc:
            if RETRY_MSG not in str(exc) or attempt == attempts:
                raise
            print(
                f"[retry] {stream_id}  attempt {attempt}/{attempts}: {exc}; sleeping {VARIANT_DELAY}s",
                file=sys.stderr,
                flush=True,
            )
            await asyncio.sleep(VARIANT_DELAY)
    raise RuntimeError(RETRY_MSG)  # unreachable, keeps type checkers happy


async def preflight_first_stream(
    client: httpx.AsyncClient,
    item: dict,
    retry_attempt: int,
) -> bool:
    """Return True when the Worker accepted a retry dispatch for the first stream."""
    encrypted_page = item.get("url")
    if not encrypted_page:
        raise RuntimeError("Item missing encrypted url")

    stream_id = str(item.get("id"))
    label = item.get("label") or "FHD"
    page_url = decrypt_url(encrypted_page)
    if not page_url:
        raise RuntimeError("Could not decrypt stream url")
    handler = get_handler(page_url)

    try:
        _, variant = await scrape_and_select(
            handler, page_url, label, stream_id, attempts=1
        )
    except RuntimeError as exc:
        if RETRY_MSG not in str(exc):
            raise
        if not WORKER_API_BASE_URL or not SYNC_RETRY_CALLBACK_SECRET:
            raise RuntimeError(
                "The first-stream preflight found no variants, but "
                "WORKER_API_BASE_URL / SYNC_RETRY_CALLBACK_SECRET are not configured"
            ) from exc

        response = await client.post(
            f"{WORKER_API_BASE_URL}/api/sync/retry",
            headers={"Authorization": f"Bearer {SYNC_RETRY_CALLBACK_SECRET}"},
            json={
                "retry_attempt": retry_attempt,
                "stream_id": stream_id,
                "error": RETRY_MSG,
                "stream_filter": SYNC_STREAM_ID,
                "dry_run": SYNC_DRY_RUN,
                "allow_av1": SYNC_ALLOW_AV1,
            },
        )
        if response.status_code != 202:
            try:
                details = response.json().get("error")
            except (ValueError, AttributeError):
                details = None
            raise RuntimeError(
                str(details or f"Worker rejected retry callback (HTTP {response.status_code})")
            )
        print(
            f"[retry] Worker accepted preflight retry {retry_attempt + 1} "
            f"for first stream {stream_id}; ending this run before syncing streams.",
            flush=True,
        )
        return True

    if not variant or not variant.get("child_url"):
        raise RuntimeError(f"No variant found for {label}")
    print(f"[preflight] First stream {stream_id} has a selectable variant.", flush=True)
    return False


# --------------------------------------------------------------------------- #
# Per-stream sync
# --------------------------------------------------------------------------- #
async def sync_one(
    api_base_url: str,
    client: httpx.AsyncClient,
    item: dict,
    sem: asyncio.Semaphore,
    dry_run: bool,
    avoid_av1: bool = True,
) -> SyncResult:
    stream_id = str(item.get("id"))
    async with sem:
        try:
            encrypted_page = item.get("url")
            if not encrypted_page:
                raise RuntimeError("Item missing encrypted url")

            label = item.get("label") or "FHD"
            page_url = decrypt_url(encrypted_page)

            handler = get_handler(page_url)
            variants, variant = await scrape_and_select(handler, page_url, label, stream_id, avoid_av1=avoid_av1)
            if not variant or not variant.get("child_url"):
                raise RuntimeError(f"No variant found for {label}")

            playlist_url, segments, duration = await collect_segments(client, variant["child_url"], page_url)
            playlist_url, segments, codec, duration = await pick_playable(
                client, variants, variant, playlist_url, segments, page_url, avoid_av1,
                handler=handler, label=label, duration=duration,
            )

            # Reuse HTML already fetched during scraping (avoids a duplicate page download per stream).
            cached_html = getattr(handler, "last_html", None)
            cached_url = getattr(handler, "last_html_url", None) or page_url
            thumb = extract_thumbnail_from_html(cached_html, cached_url) if cached_html else None
            if not thumb:
                existing_thumb = (
                    item.get("thumbnail_url")
                    or item.get("thumbnailUrl")
                    or (item.get("segments") or {}).get("thumbnailUrl")
                )
                if not existing_thumb:
                    thumb = await find_thumbnail(client, page_url)
            enc_thumb = encrypt_url(thumb) if thumb else None

            enc_segment_url = encrypt_url(playlist_url)
            seg_count = len(segments)

            if dry_run:
                print(f"[dry-run] {stream_id}: {seg_count} segments")
            else:
                await push_segments(api_base_url, client, stream_id, enc_segment_url, enc_thumb, duration)
                if WORKER_API_BASE_URL and SYNC_RETRY_CALLBACK_SECRET:
                    enc_segments = [encrypt_url(s) for s in segments]
                    await push_segments_to_worker_cache(client, stream_id, enc_segments)

            print(f"[ok]   {stream_id}  ({seg_count} segments, codec={codec}, thumb={'yes' if enc_thumb else 'no'}, duration={round(duration) if duration else '?'}s)")
            return SyncResult(stream_id, True, seg_count)
        except Exception as exc:  # noqa: BLE001
            msg = f"{type(exc).__name__}: {exc}"
            print(f"[fail] {stream_id}  {msg}", file=sys.stderr)
            return SyncResult(stream_id, False, error=msg)


# --------------------------------------------------------------------------- #
# Main
# --------------------------------------------------------------------------- #
PROGRESS_INTERVAL_SEC = 2.0


def apply_shard(items: list[dict], shard: str | None) -> list[dict]:
    """Slice items deterministically across parallel runners using `INDEX/TOTAL` (0-based)."""
    if not shard:
        return items
    parts = shard.strip().split("/")
    if len(parts) != 2 or not parts[0].isdigit() or not parts[1].isdigit():
        raise ValueError(f"Invalid --shard value '{shard}'. Expected INDEX/TOTAL (e.g. 0/4).")
    idx, total = int(parts[0]), int(parts[1])
    if total < 1 or idx < 0 or idx >= total:
        raise ValueError(f"Invalid --shard range '{shard}'. Expected 0 <= INDEX < TOTAL.")
    return [item for i, item in enumerate(items) if i % total == idx]


async def main(
    api_base_url: str,
    concurrency: int,
    only_id: str | None,
    dry_run: bool,
    avoid_av1: bool = True,
    retry_attempt: int = SYNC_RETRY_ATTEMPT,
    shard: str | None = None,
) -> int:
    limits = httpx.Limits(
        max_connections=max(30, concurrency * 3),
        max_keepalive_connections=max(20, concurrency * 2),
    )
    async with httpx.AsyncClient(
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
        timeout=30.0,
        limits=limits,
    ) as client:
        print("Loading stream list...")
        items = await fetch_all_streams(api_base_url, client)
        if only_id:
            items = [x for x in items if str(x.get("id")) == only_id]
        elif shard:
            total_before = len(items)
            items = apply_shard(items, shard)
            print(f"Shard {shard}: selected {len(items)} of {total_before} stream(s).")
        print(f"Found {len(items)} stream(s). Syncing with concurrency={concurrency}...")

        if items and await preflight_first_stream(client, items[0], retry_attempt):
            return 0

        scope = "stream" if only_id else "all"
        await report_sync_progress(
            client,
            "running",
            completed=0,
            total=len(items),
            failed=0,
            message=f"Starting sync for {len(items)} stream(s).",
            scope=scope,
            stream_id=only_id,
        )
        sem = asyncio.Semaphore(concurrency)
        tasks = [
            asyncio.create_task(sync_one(api_base_url, client, item, sem, dry_run, avoid_av1))
            for item in items
        ]
        results: list[SyncResult] = []
        last_report = time.monotonic()
        for task in asyncio.as_completed(tasks):
            results.append(await task)
            completed = len(results)
            now = time.monotonic()
            # Throttle progress callbacks to ~every 2s so 1K+ streams don't flood the Worker.
            if completed == len(items) or (now - last_report) >= PROGRESS_INTERVAL_SEC:
                last_report = now
                failed = sum(1 for result in results if not result.ok)
                await report_sync_progress(
                    client,
                    "running",
                    completed=completed,
                    total=len(items),
                    failed=failed,
                    message=f"Processed {completed} of {len(items)} stream(s).",
                    scope=scope,
                    stream_id=only_id,
                )

        summary = Summary(list(results))
        print(f"\nDone. success={summary.success} failed={summary.failed}")
        if summary.failed:
            print("Failed streams:")
            for r in summary.results:
                if not r.ok:
                    print(f"  - {r.stream_id}: {r.error}")
        await report_sync_progress(
            client,
            "failed" if summary.failed else "completed",
            completed=len(results),
            total=len(items),
            failed=summary.failed,
            message=f"Sync finished with {summary.success} successful and {summary.failed} failed stream(s).",
            scope="stream" if only_id else "all",
            stream_id=only_id,
        )
        return 1 if summary.failed else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Sync stream segments to the API")
    parser.add_argument("--concurrency", type=int, default=12, help="parallel streams (default 12)")
    parser.add_argument("--id", dest="only_id", default=None, help="sync a single stream id")
    parser.add_argument("--shard", default=None, help="slice streams across runners as INDEX/TOTAL (e.g. 0/4)")
    parser.add_argument("--dry-run", action="store_true", help="scrape and encrypt but don't call the API")
    parser.add_argument("--allow-av1", action="store_true", help="keep AV1 variants even when another codec exists")
    args = parser.parse_args()

    try:
        sys.exit(
            asyncio.run(
                main(
                    API_BASE_URL,
                    args.concurrency,
                    args.only_id,
                    args.dry_run,
                    not args.allow_av1,
                    shard=args.shard,
                )
            )
        )
    except KeyboardInterrupt:
        sys.exit(130)