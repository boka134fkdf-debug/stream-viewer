# """
# sync_segments.py

# Sync all video streams -> update each stream's segments on the API
# (so the player frontend can use them later in online mode).

# Flow per stream:
#   1. GET  /streams                      (all pages)
#   2. decrypt stream url -> page url
#   3. handler.scrape_variants(page_url)  -> select variant -> child_url (m3u8)
#   4. fetch the m3u8 and parse every segment URL (incl. EXT-X-MAP init segment)
#   5. encrypt segmentUrl + every segmentsUrl entry
#   6. send to /streams/{id}/segments

# Body sent:
# {
#   "segments": {
#     "segmentUrl": "<encrypted m3u8 url>",
#     "segmentsUrl": ["<encrypted segment>", ...]
#   }
# }

# Usage:
#     python sync_segments.py
#     python sync_segments.py --concurrency 4
#     python sync_segments.py --id 55a447e7-c438-4d11-892d-a1d96f22f8d7
#     python sync_segments.py --dry-run
#     python sync_segments.py --allow-av1      # keep AV1 even if an H.264/HEVC variant exists

# Env:
#     STREAM_API_BASE_URL   default https://localhost:8080/api/external
#     SEGMENTS_HTTP_METHOD  default PATCH (set to PUT / POST if your API needs it)
# """

# import argparse
# import asyncio
# import os
# import re
# import sys
# from dataclasses import dataclass, field
# from urllib.parse import urljoin

# import httpx

# from handlers import get_handler
# from security import decrypt_url, encrypt_url  # encrypt_url must be the inverse of decrypt_url

# API_BASE_URL = os.environ.get(
#     "STREAM_API_BASE_URL",
#     "",
# )
# SEGMENTS_HTTP_METHOD = os.environ.get("SEGMENTS_HTTP_METHOD", "PATCH").upper()

# USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
# PAGE_SIZE = 100
# MAX_RETRIES = 3

# MAP_URI_RE = re.compile(r'URI="([^"]+)"')
# OG_IMAGE_RE = re.compile(
#     r'<meta\b[^>]*?(?:property|name)\s*=\s*["\'](?:og:image(?::secure_url)?|twitter:image)["\'][^>]*?>', re.I
# )
# CONTENT_RE = re.compile(r'content\s*=\s*["\']([^"\']+)["\']', re.I)


# @dataclass
# class SyncResult:
#     stream_id: str
#     ok: bool
#     segments: int = 0
#     error: str = ""


# @dataclass
# class Summary:
#     results: list[SyncResult] = field(default_factory=list)

#     @property
#     def success(self) -> int:
#         return sum(1 for r in self.results if r.ok)

#     @property
#     def failed(self) -> int:
#         return sum(1 for r in self.results if not r.ok)


# # --------------------------------------------------------------------------- #
# # API helpers
# # --------------------------------------------------------------------------- #
# async def request_with_retry(client: httpx.AsyncClient, method: str, url: str, **kwargs) -> httpx.Response:
#     last_exc: Exception | None = None
#     for attempt in range(1, MAX_RETRIES + 1):
#         try:
#             resp = await client.request(method, url, **kwargs)
#             resp.raise_for_status()
#             return resp
#         except (httpx.HTTPError, httpx.TimeoutException) as exc:
#             last_exc = exc
#             # don't retry on 4xx (except 429)
#             if isinstance(exc, httpx.HTTPStatusError):
#                 code = exc.response.status_code
#                 if 400 <= code < 500 and code != 429:
#                     raise
#             if attempt < MAX_RETRIES:
#                 await asyncio.sleep(1.5 * attempt)
#     assert last_exc is not None
#     raise last_exc


# async def fetch_all_streams(api_base_url: str, client: httpx.AsyncClient) -> list[dict]:
#     streams_url = f"{api_base_url.rstrip('/')}/streams"
#     all_items: list[dict] = []
#     page = 1
#     while True:
#         resp = await request_with_retry(
#             client, "GET", streams_url, params={"page": page, "page_size": PAGE_SIZE}
#         )
#         payload = resp.json()
#         items = payload.get("items", []) if isinstance(payload, dict) else payload
#         if not isinstance(items, list) or not items:
#             break
#         all_items.extend(items)
#         if len(items) < PAGE_SIZE:
#             break
#         page += 1
#     return all_items


# async def push_segments(
#     api_base_url: str,
#     client: httpx.AsyncClient,
#     stream_id: str,
#     segment_url: str,
#     segments_url: list[str],
#     thumbnail_url: str | None = None,
#     duration: float | None = None,
# ) -> None:
#     url = f"{api_base_url.rstrip('/')}/streams/{stream_id}/segments"
#     body = {
#         "segments": {
#             "segmentUrl": segment_url,
#             "segmentsUrl": segments_url,
#         }
#     }
#     if thumbnail_url:
#         # The viewer's worker reads this back (encrypted). Your API must store the extra field.
#         body["segments"]["thumbnailUrl"] = thumbnail_url
#     if duration:
#         body["segments"]["durationSeconds"] = round(duration)
#     await request_with_retry(client, SEGMENTS_HTTP_METHOD, url, json=body)


# # --------------------------------------------------------------------------- #
# # m3u8 parsing
# # --------------------------------------------------------------------------- #
# def parse_playlist(text: str, base_url: str) -> tuple[list[str], list[str]]:
#     """
#     Returns (segments, variant_playlists).
#     - segments: absolute URLs of media segments (init segment from EXT-X-MAP first)
#     - variant_playlists: absolute URLs if this is a master playlist
#     """
#     segments: list[str] = []
#     variants: list[str] = []
#     expect_variant = False

#     for raw in text.splitlines():
#         line = raw.strip()
#         if not line:
#             continue

#         if line.startswith("#EXT-X-STREAM-INF"):
#             expect_variant = True
#             continue

#         if line.startswith("#EXT-X-MAP:"):
#             m = MAP_URI_RE.search(line)
#             if m:
#                 init_url = urljoin(base_url, m.group(1))
#                 if init_url not in segments:
#                     segments.append(init_url)
#             continue

#         if line.startswith("#"):
#             continue

#         abs_url = urljoin(base_url, line)
#         if expect_variant:
#             variants.append(abs_url)
#             expect_variant = False
#         else:
#             segments.append(abs_url)

#     return segments, variants


# async def collect_segments(
#     client: httpx.AsyncClient, child_url: str, referer: str | None
# ) -> tuple[str, list[str]]:
#     """Fetch the playlist (following a master -> media hop if needed)."""
#     headers = {"Referer": referer} if referer else {}
#     current_url = child_url

#     for _ in range(3):  # master -> media safety loop
#         resp = await request_with_retry(client, "GET", current_url, headers=headers)
#         segments, variants = parse_playlist(resp.text, str(resp.url))
#         if segments:
#             return current_url, segments
#         if variants:
#             current_url = variants[0]
#             continue
#         break

#     raise RuntimeError("Playlist has no segments")


# EXTINF_RE = re.compile(r"#EXTINF:([0-9.]+)")


# async def fetch_duration(client: httpx.AsyncClient, playlist_url: str, referer: str | None) -> float | None:
#     """Total length in seconds = sum of every #EXTINF in the media playlist."""
#     try:
#         headers = {"Referer": referer} if referer else {}
#         resp = await request_with_retry(client, "GET", playlist_url, headers=headers)
#         total = sum(float(x) for x in EXTINF_RE.findall(resp.text))
#         return total or None
#     except Exception:  # noqa: BLE001
#         return None


# async def find_thumbnail(client: httpx.AsyncClient, page_url: str) -> str | None:
#     """og:image / twitter:image of the source page, or None."""
#     try:
#         resp = await client.get(page_url, headers={"Accept": "text/html"})
#         if resp.status_code != 200:
#             return None
#         for tag in OG_IMAGE_RE.findall(resp.text[:200_000]):
#             m = CONTENT_RE.search(tag)
#             if m:
#                 return urljoin(str(resp.url), m.group(1).replace("&amp;", "&"))
#     except Exception:  # noqa: BLE001
#         pass
#     return None


# # --------------------------------------------------------------------------- #
# # Codec check (AV1 needs a hardware decoder that most phones do not have)
# # --------------------------------------------------------------------------- #
# async def sniff_codec(client: httpx.AsyncClient, init_url: str, referer: str | None) -> str:
#     """
#     Look inside the fMP4 init segment (first entry from EXT-X-MAP) and return
#     "av1", "hevc", "avc" or "unknown". MPEG-TS segments have no codec box -> "unknown".
#     """
#     headers = {"Referer": referer} if referer else {}
#     try:
#         resp = await request_with_retry(client, "GET", init_url, headers=headers)
#     except Exception:  # noqa: BLE001
#         return "unknown"
#     data = resp.content[:262144]
#     if b"av01" in data or b"av1C" in data:
#         return "av1"
#     if b"hvc1" in data or b"hev1" in data:
#         return "hevc"
#     if b"avc1" in data or b"avc3" in data:
#         return "avc"
#     return "unknown"


# async def pick_playable(
#     client: httpx.AsyncClient,
#     variants: list[dict],
#     chosen: dict,
#     playlist_url: str,
#     segments: list[str],
#     page_url: str,
#     avoid_av1: bool,
# ) -> tuple[str, list[str], str]:
#     """
#     If the chosen variant is AV1, look for another variant (closest resolution first)
#     that is not. Returns (playlist_url, segments, codec). Falls back to the original.
#     """
#     codec = await sniff_codec(client, segments[0], page_url)
#     if codec != "av1" or not avoid_av1:
#         return playlist_url, segments, codec

#     want = chosen.get("height") or 0
#     others = [v for v in variants if v.get("child_url") and v["child_url"] != chosen["child_url"]]
#     others.sort(key=lambda v: (abs((v.get("height") or 0) - want), -(v.get("bandwidth") or 0)))
#     for v in others:
#         try:
#             alt_url, alt_segments = await collect_segments(client, v["child_url"], page_url)
#         except Exception:  # noqa: BLE001
#             continue
#         alt_codec = await sniff_codec(client, alt_segments[0], page_url)
#         if alt_codec != "av1":
#             print(f"       AV1 variant replaced by {alt_codec} ({v.get('width')}x{v.get('height')})")
#             return alt_url, alt_segments, alt_codec
#     print("       WARNING: only AV1 is available for this stream (will not play on older iPhones)")
#     return playlist_url, segments, codec


# # --------------------------------------------------------------------------- #
# # Per-stream sync
# # --------------------------------------------------------------------------- #
# async def sync_one(
#     api_base_url: str,
#     client: httpx.AsyncClient,
#     item: dict,
#     sem: asyncio.Semaphore,
#     dry_run: bool,
#     avoid_av1: bool = True,
# ) -> SyncResult:
#     stream_id = str(item.get("id"))
#     async with sem:
#         try:
#             encrypted_page = item.get("url")
#             if not encrypted_page:
#                 raise RuntimeError("Item missing encrypted url")

#             label = item.get("label") or "FHD"
#             page_url = decrypt_url(encrypted_page)

#             handler = get_handler(page_url)
#             variants = await asyncio.to_thread(handler.scrape_variants, page_url)
#             variant = handler.select_variant(variants, label)
#             if not variant or not variant.get("child_url"):
#                 raise RuntimeError(f"No variant found for {label}")

#             playlist_url, segments = await collect_segments(client, variant["child_url"], page_url)
#             playlist_url, segments, codec = await pick_playable(
#                 client, variants, variant, playlist_url, segments, page_url, avoid_av1
#             )

#             duration = await fetch_duration(client, playlist_url, page_url)
#             thumb = await find_thumbnail(client, page_url)
#             enc_thumb = encrypt_url(thumb) if thumb else None

#             enc_segment_url = encrypt_url(playlist_url)
#             enc_segments = [encrypt_url(s) for s in segments]

#             if dry_run:
#                 print(f"[dry-run] {stream_id}: {len(enc_segments)} segments")
#             else:
#                 await push_segments(api_base_url, client, stream_id, enc_segment_url, enc_segments, enc_thumb, duration)

#             print(f"[ok]   {stream_id}  ({len(enc_segments)} segments, codec={codec}, thumb={'yes' if enc_thumb else 'no'}, duration={round(duration) if duration else '?'}s)")
#             return SyncResult(stream_id, True, len(enc_segments))
#         except Exception as exc:  # noqa: BLE001
#             msg = f"{type(exc).__name__}: {exc}"
#             print(f"[fail] {stream_id}  {msg}", file=sys.stderr)
#             return SyncResult(stream_id, False, error=msg)


# # --------------------------------------------------------------------------- #
# # Main
# # --------------------------------------------------------------------------- #
# async def main(api_base_url: str, concurrency: int, only_id: str | None, dry_run: bool, avoid_av1: bool = True) -> int:
#     async with httpx.AsyncClient(
#         headers={"User-Agent": USER_AGENT},
#         follow_redirects=True,
#         timeout=30.0,
#     ) as client:
#         print("Loading stream list...")
#         items = await fetch_all_streams(api_base_url, client)
#         if only_id:
#             items = [x for x in items if str(x.get("id")) == only_id]
#         print(f"Found {len(items)} stream(s). Syncing with concurrency={concurrency}...")

#         sem = asyncio.Semaphore(concurrency)
#         results = await asyncio.gather(
#             *(sync_one(api_base_url, client, item, sem, dry_run, avoid_av1) for item in items)
#         )

#     summary = Summary(list(results))
#     print(f"\nDone. success={summary.success} failed={summary.failed}")
#     if summary.failed:
#         print("Failed streams:")
#         for r in summary.results:
#             if not r.ok:
#                 print(f"  - {r.stream_id}: {r.error}")
#     return 1 if summary.failed else 0


# if __name__ == "__main__":
#     parser = argparse.ArgumentParser(description="Sync stream segments to the API")
#     parser.add_argument("--concurrency", type=int, default=3, help="parallel streams (default 3)")
#     parser.add_argument("--id", dest="only_id", default=None, help="sync a single stream id")
#     parser.add_argument("--dry-run", action="store_true", help="scrape and encrypt but don't call the API")
#     parser.add_argument("--allow-av1", action="store_true", help="keep AV1 variants even when another codec exists")
#     args = parser.parse_args()

#     try:
#         sys.exit(asyncio.run(main(API_BASE_URL, args.concurrency, args.only_id, args.dry_run, not args.allow_av1)))
#     except KeyboardInterrupt:
#         sys.exit(130)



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
  5. encrypt segmentUrl + every segmentsUrl entry
  6. send to /streams/{id}/segments

Body sent:
{
  "segments": {
    "segmentUrl": "<encrypted m3u8 url>",
    "segmentsUrl": ["<encrypted segment>", ...]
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
from dataclasses import dataclass, field
from urllib.parse import urljoin

import httpx

from handlers import get_handler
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


async def push_segments(
    api_base_url: str,
    client: httpx.AsyncClient,
    stream_id: str,
    segment_url: str,
    segments_url: list[str],
    thumbnail_url: str | None = None,
    duration: float | None = None,
) -> None:
    url = f"{api_base_url.rstrip('/')}/streams/{stream_id}/segments"
    body = {
        "segments": {
            "segmentUrl": segment_url,
            "segmentsUrl": segments_url,
        }
    }
    if thumbnail_url:
        # The viewer's worker reads this back (encrypted). Your API must store the extra field.
        body["segments"]["thumbnailUrl"] = thumbnail_url
    if duration:
        body["segments"]["durationSeconds"] = round(duration)
    await request_with_retry(client, SEGMENTS_HTTP_METHOD, url, json=body)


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


async def collect_segments(
    client: httpx.AsyncClient, child_url: str, referer: str | None
) -> tuple[str, list[str]]:
    """Fetch the playlist (following a master -> media hop if needed)."""
    headers = {"Referer": referer} if referer else {}
    current_url = child_url

    for _ in range(3):  # master -> media safety loop
        resp = await request_with_retry(client, "GET", current_url, headers=headers)
        segments, variants = parse_playlist(resp.text, str(resp.url))
        if segments:
            return current_url, segments
        if variants:
            current_url = variants[0]
            continue
        break

    raise RuntimeError("Playlist has no segments")


EXTINF_RE = re.compile(r"#EXTINF:([0-9.]+)")


async def fetch_duration(client: httpx.AsyncClient, playlist_url: str, referer: str | None) -> float | None:
    """Total length in seconds = sum of every #EXTINF in the media playlist."""
    try:
        headers = {"Referer": referer} if referer else {}
        resp = await request_with_retry(client, "GET", playlist_url, headers=headers)
        total = sum(float(x) for x in EXTINF_RE.findall(resp.text))
        return total or None
    except Exception:  # noqa: BLE001
        return None


async def find_thumbnail(client: httpx.AsyncClient, page_url: str) -> str | None:
    """og:image / twitter:image of the source page, or None."""
    try:
        resp = await client.get(page_url, headers={"Accept": "text/html"})
        if resp.status_code != 200:
            return None
        for tag in OG_IMAGE_RE.findall(resp.text[:200_000]):
            m = CONTENT_RE.search(tag)
            if m:
                return urljoin(str(resp.url), m.group(1).replace("&amp;", "&"))
    except Exception:  # noqa: BLE001
        pass
    return None


# --------------------------------------------------------------------------- #
# Codec check (AV1 needs a hardware decoder that most phones do not have)
# --------------------------------------------------------------------------- #
async def sniff_codec(client: httpx.AsyncClient, init_url: str, referer: str | None) -> str:
    """
    Look inside the fMP4 init segment (first entry from EXT-X-MAP) and return
    "av1", "hevc", "avc" or "unknown". MPEG-TS segments have no codec box -> "unknown".
    """
    headers = {"Referer": referer} if referer else {}
    try:
        resp = await request_with_retry(client, "GET", init_url, headers=headers)
    except Exception:  # noqa: BLE001
        return "unknown"
    data = resp.content[:262144]
    if b"av01" in data or b"av1C" in data:
        return "av1"
    if b"hvc1" in data or b"hev1" in data:
        return "hevc"
    if b"avc1" in data or b"avc3" in data:
        return "avc"
    return "unknown"


async def pick_playable(
    client: httpx.AsyncClient,
    variants: list[dict],
    chosen: dict,
    playlist_url: str,
    segments: list[str],
    page_url: str,
    avoid_av1: bool,
) -> tuple[str, list[str], str]:
    """
    If the chosen variant is AV1, look for another variant (closest resolution first)
    that is not. Returns (playlist_url, segments, codec). Falls back to the original.
    """
    codec = await sniff_codec(client, segments[0], page_url)
    if codec != "av1" or not avoid_av1:
        return playlist_url, segments, codec

    want = chosen.get("height") or 0
    others = [v for v in variants if v.get("child_url") and v["child_url"] != chosen["child_url"]]
    others.sort(key=lambda v: (abs((v.get("height") or 0) - want), -(v.get("bandwidth") or 0)))
    for v in others:
        try:
            alt_url, alt_segments = await collect_segments(client, v["child_url"], page_url)
        except Exception:  # noqa: BLE001
            continue
        alt_codec = await sniff_codec(client, alt_segments[0], page_url)
        if alt_codec != "av1":
            print(f"       AV1 variant replaced by {alt_codec} ({v.get('width')}x{v.get('height')})")
            return alt_url, alt_segments, alt_codec
    print("       WARNING: only AV1 is available for this stream (will not play on older iPhones)")
    return playlist_url, segments, codec


# --------------------------------------------------------------------------- #
# Scrape + select with per-stream retry
# --------------------------------------------------------------------------- #
async def scrape_and_select(handler, page_url: str, label: str, stream_id: str) -> tuple[list[dict], dict | None]:
    """
    Scrape variants and select one. Re-scrapes from scratch on every attempt and
    retries ONLY the "No stream variants to select from" error; anything else raises.
    """
    for attempt in range(1, VARIANT_ATTEMPTS + 1):
        try:
            variants = await asyncio.to_thread(handler.scrape_variants, page_url)
            variant = handler.select_variant(variants, label)
            return variants, variant
        except RuntimeError as exc:
            if RETRY_MSG not in str(exc) or attempt == VARIANT_ATTEMPTS:
                raise
            print(
                f"[retry] {stream_id}  attempt {attempt}/{VARIANT_ATTEMPTS}: {exc}; sleeping {VARIANT_DELAY}s",
                file=sys.stderr,
                flush=True,
            )
            await asyncio.sleep(VARIANT_DELAY)
    raise RuntimeError(RETRY_MSG)  # unreachable, keeps type checkers happy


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
            variants, variant = await scrape_and_select(handler, page_url, label, stream_id)
            if not variant or not variant.get("child_url"):
                raise RuntimeError(f"No variant found for {label}")

            playlist_url, segments = await collect_segments(client, variant["child_url"], page_url)
            playlist_url, segments, codec = await pick_playable(
                client, variants, variant, playlist_url, segments, page_url, avoid_av1
            )

            duration = await fetch_duration(client, playlist_url, page_url)
            thumb = await find_thumbnail(client, page_url)
            enc_thumb = encrypt_url(thumb) if thumb else None

            enc_segment_url = encrypt_url(playlist_url)
            enc_segments = [encrypt_url(s) for s in segments]

            if dry_run:
                print(f"[dry-run] {stream_id}: {len(enc_segments)} segments")
            else:
                await push_segments(api_base_url, client, stream_id, enc_segment_url, enc_segments, enc_thumb, duration)

            print(f"[ok]   {stream_id}  ({len(enc_segments)} segments, codec={codec}, thumb={'yes' if enc_thumb else 'no'}, duration={round(duration) if duration else '?'}s)")
            return SyncResult(stream_id, True, len(enc_segments))
        except Exception as exc:  # noqa: BLE001
            msg = f"{type(exc).__name__}: {exc}"
            print(f"[fail] {stream_id}  {msg}", file=sys.stderr)
            return SyncResult(stream_id, False, error=msg)


# --------------------------------------------------------------------------- #
# Main
# --------------------------------------------------------------------------- #
async def main(api_base_url: str, concurrency: int, only_id: str | None, dry_run: bool, avoid_av1: bool = True) -> int:
    async with httpx.AsyncClient(
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
        timeout=30.0,
    ) as client:
        print("Loading stream list...")
        items = await fetch_all_streams(api_base_url, client)
        if only_id:
            items = [x for x in items if str(x.get("id")) == only_id]
        print(f"Found {len(items)} stream(s). Syncing with concurrency={concurrency}...")

        sem = asyncio.Semaphore(concurrency)
        results = await asyncio.gather(
            *(sync_one(api_base_url, client, item, sem, dry_run, avoid_av1) for item in items)
        )

    summary = Summary(list(results))
    print(f"\nDone. success={summary.success} failed={summary.failed}")
    if summary.failed:
        print("Failed streams:")
        for r in summary.results:
            if not r.ok:
                print(f"  - {r.stream_id}: {r.error}")
    return 1 if summary.failed else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Sync stream segments to the API")
    parser.add_argument("--concurrency", type=int, default=3, help="parallel streams (default 3)")
    parser.add_argument("--id", dest="only_id", default=None, help="sync a single stream id")
    parser.add_argument("--dry-run", action="store_true", help="scrape and encrypt but don't call the API")
    parser.add_argument("--allow-av1", action="store_true", help="keep AV1 variants even when another codec exists")
    args = parser.parse_args()

    try:
        sys.exit(asyncio.run(main(API_BASE_URL, args.concurrency, args.only_id, args.dry_run, not args.allow_av1)))
    except KeyboardInterrupt:
        sys.exit(130)