"""
Base class for per-domain handlers.

A handler's only mandatory job is `find_master_url(session, page_url)`:
given a page URL, return the master .m3u8 URL (or None if the page has none).
Subclasses may also override `find_master_urls(session, page_url)` to return
multiple candidate master playlists in priority order (e.g. H.264 before AV1).
Everything else (downloading the master playlist, parsing variants, checking
reachability, picking the right resolution) is shared here.
"""
from __future__ import annotations

import logging
import re
from abc import ABC, abstractmethod
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse

import requests

log = logging.getLogger("stream_worker.handlers")

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
# Desktop Safari 16 has no AV1 support, encouraging CDNs that negotiate by UA to serve H.264/HEVC
# while still returning full desktop resolutions (1080p/4K).
SAFARI_NO_AV1_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Safari/605.1.15"
)


# --------------------------------------------------------------------------
# Shared helpers
# --------------------------------------------------------------------------

def resolution_to_height(resolution: str) -> int | None:
    """Turn a resolution label like '1080p', '720', or '1920x1080' into a
    target height in pixels."""
    if not resolution:
        return None
    resolution = resolution.strip().lower()
    if "x" in resolution:
        m = re.search(r"x(\d{3,4})", resolution)
    else:
        m = re.search(r"(\d{3,4})\s*p?$", resolution)
    return int(m.group(1)) if m else None


def get_label(height: int) -> str:
    if height < 480:
        return "SD"
    elif height < 720:
        return "SD"
    elif height < 1080:
        return "HD"
    elif height < 2160:
        return "FHD"
    else:
        return "4K"


def is_av1_text(value: str) -> bool:
    """Return True when a CODECS attribute or URL clearly identifies an AV1 stream."""
    return bool(re.search(r"(?:^|[^a-z0-9])(av01|av1)(?:[^a-z0-9]|$)", value or "", re.I))


def parse_master_playlist_entries(text: str) -> list[dict]:
    """Parse #EXT-X-STREAM-INF entries -> [{"resolution", "uri", "bandwidth", "codecs"}, ...]."""
    entries: list[dict] = []
    lines = [l.strip() for l in text.splitlines()]
    for i, line in enumerate(lines):
        if not line.startswith("#EXT-X-STREAM-INF"):
            continue
        uri = next((l for l in lines[i + 1:] if l and not l.startswith("#")), None)
        if not uri:
            continue

        res = None
        m = re.search(r"RESOLUTION=(\d+x\d+)", line)
        if m:
            res = m.group(1)
        else:
            m = re.search(r'NAME="?(\d{3,4})p', line) or re.search(r"[-_](\d{3,4})p[-_.]", uri)
            if m:
                h = int(m.group(1))
                res = f"{round(h * 16 / 9 / 2) * 2}x{h}"
        if not res:
            continue

        bw_match = re.search(r"(?:^|[:,])BANDWIDTH=(\d+)", line)
        codecs_match = re.search(r'CODECS="([^"]+)"', line)
        entries.append(
            {
                "resolution": res,
                "uri": uri,
                "bandwidth": int(bw_match.group(1)) if bw_match else 0,
                "codecs": codecs_match.group(1) if codecs_match else "",
            }
        )
    return entries


def parse_master_playlist(text: str) -> list[tuple[str, str]]:
    """Parse #EXT-X-STREAM-INF entries -> [(resolution 'WxH', uri), ...]."""
    return [(e["resolution"], e["uri"]) for e in parse_master_playlist_entries(text)]


def fetch_child_info(
    session: requests.Session,
    res: str,
    child_filename: str,
    master_url: str,
    bandwidth: int = 0,
    codecs: str = "",
) -> dict:
    width, height = map(int, res.split("x"))
    child_url = urljoin(master_url, child_filename)
    reachable = False
    try:
        r = session.head(child_url, timeout=10, allow_redirects=True)
        reachable = r.status_code == 200
    except requests.RequestException as e:
        log.debug("HEAD %s failed: %s", child_url, e)
    return {
        "resolution": res,
        "width": width,
        "height": height,
        "bandwidth": bandwidth,
        "codecs": codecs,
        "label": get_label(height),
        "child_url": child_url,
        "reachable": reachable,
        "master_url": master_url,
    }


# --------------------------------------------------------------------------
# Base handler
# --------------------------------------------------------------------------

class BaseDomainHandler(ABC):
    name: str = "base"
    domains: tuple[str, ...] = ()  # e.g. ("smey.com",) - subdomains match too

    @classmethod
    def matches(cls, url: str) -> bool:
        host = (urlparse(url).hostname or "").lower()
        return any(host == d or host.endswith("." + d) for d in cls.domains)

    # ---- hooks subclasses can override ----------------------------------

    def make_session(self, page_url: str, user_agent: str | None = None) -> requests.Session:
        session = requests.Session()
        session.headers.update({"User-Agent": user_agent or USER_AGENT, "Referer": page_url})
        return session

    @abstractmethod
    def find_master_url(self, session: requests.Session, page_url: str) -> str | None:
        """Return the master playlist URL for this page, or None if not found."""

    def find_master_urls(self, session: requests.Session, page_url: str) -> list[str]:
        """Return candidate master playlist URLs in priority order (e.g. H.264 before AV1)."""
        url = self.find_master_url(session, page_url)
        return [url] if url else []

    # ---- shared flow ------------------------------------------------------

    @staticmethod
    def fetch_html(session: requests.Session, page_url: str) -> str:
        response = session.get(page_url, timeout=20)
        response.raise_for_status()
        return response.text

    def _variants_from_master(self, session: requests.Session, master_url: str) -> list[dict]:
        log.info("[%s] master playlist: %s", self.name, master_url)
        master_response = session.get(master_url, timeout=20)
        master_response.raise_for_status()

        entries = parse_master_playlist_entries(master_response.text)
        if not entries:
            return []

        with ThreadPoolExecutor(max_workers=6) as executor:
            futures = [
                executor.submit(
                    fetch_child_info,
                    session,
                    entry["resolution"],
                    entry["uri"],
                    master_url,
                    entry["bandwidth"],
                    entry["codecs"],
                )
                for entry in entries
            ]
            variants = [f.result() for f in futures]

        variants.sort(key=lambda s: (int(s["resolution"].split("x")[0]), s.get("bandwidth", 0)))
        return variants

    def scrape_variants(self, page_url: str, user_agent: str | None = None, merge_all: bool = False) -> list[dict]:
        """Blocking (requests + thread pool) - run via asyncio.to_thread.
        Returns [] if no master playlist / variants were found.

        When `merge_all=True`, collects variants across all candidate master playlists
        (deduplicated by child_url) so callers can inspect H.264 + HEVC + AV1 together.
        """
        session = self.make_session(page_url, user_agent=user_agent)

        master_urls = self.find_master_urls(session, page_url)
        if not master_urls:
            return []

        collected: list[dict] = []
        seen_children: set[str] = set()
        last_exc: Exception | None = None

        for master_url in master_urls:
            try:
                variants = self._variants_from_master(session, master_url)
            except requests.RequestException as exc:
                last_exc = exc
                log.debug("[%s] master playlist fetch failed (%s): %s", self.name, master_url, exc)
                continue

            if not variants:
                continue

            if not merge_all:
                return variants

            for v in variants:
                key = v.get("child_url") or ""
                if key and key not in seen_children:
                    seen_children.add(key)
                    collected.append(v)

        if collected:
            collected.sort(key=lambda s: (int(s["resolution"].split("x")[0]), s.get("bandwidth", 0)))
            return collected

        if last_exc is not None:
            raise last_exc
        return []

    def select_variant(self, variants: list[dict], target_resolution: str, avoid_av1: bool = True) -> dict:
        """Pick the variant matching the stream's `resolution` field, preferring
        iOS-compatible codecs (H.264/HEVC) over AV1 when `avoid_av1` is True."""
        if not variants:
            raise RuntimeError("No stream variants to select from")

        pool = variants
        if avoid_av1:
            non_av1 = [
                v for v in variants
                if not is_av1_text(v.get("codecs", ""))
                and not is_av1_text(v.get("child_url", ""))
                and not is_av1_text(v.get("master_url", ""))
            ]
            if non_av1:
                pool = non_av1

        if not target_resolution:
            return pool[-1]

        target = target_resolution.strip()

        label_matches = [v for v in pool if v["label"].lower() == target.lower()]
        if label_matches:
            return label_matches[-1]

        target_height = resolution_to_height(target)
        if target_height:
            def height_of(v: dict) -> int:
                return int(v.get("height") or v["resolution"].split("x")[1])
            return min(pool, key=lambda v: abs(height_of(v) - target_height))

        return pool[-1]
