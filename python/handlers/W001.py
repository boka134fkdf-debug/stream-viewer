"""KhmerVideo / W001: prefers H.264 HLS master playlists (iOS Safari compatible)
by parsing inline player JSON (window.initials) and <link rel="preload"> tags."""
from __future__ import annotations

import json
import re
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from .base import BaseDomainHandler, is_av1_text

_INITIALS_RE = re.compile(r"window\.initials\s*=\s*", re.I)
_ANY_M3U8_RE = re.compile(r'https?:\\?/\\?/[^"\'<>\s]+\.m3u8[^"\'<>\s]*', re.I)


def _unescape_url(raw: str, page_url: str) -> str:
    cleaned = raw.replace("\\/", "/").replace("&amp;", "&").strip()
    return urljoin(page_url, cleaned)


def _collect_m3u8_strings(node: object, out: list[str]) -> None:
    if isinstance(node, str):
        if ".m3u8" in node.lower():
            out.append(node)
    elif isinstance(node, dict):
        # Prefer primary url/fallback keys first for stable ordering.
        for key in ("url", "fallback"):
            val = node.get(key)
            if isinstance(val, str) and ".m3u8" in val.lower():
                out.append(val)
        for key, val in node.items():
            if key in ("url", "fallback") and isinstance(val, str):
                continue
            _collect_m3u8_strings(val, out)
    elif isinstance(node, list):
        for item in node:
            _collect_m3u8_strings(item, out)


def _walk_hls_sources(node: object, buckets: dict[str, list[str]]) -> None:
    """Recursively locate `hls` objects inside window.initials JSON and bucket URLs by codec key."""
    if isinstance(node, dict):
        hls = node.get("hls")
        if isinstance(hls, dict):
            for codec_key, val in hls.items():
                k = str(codec_key).lower()
                found: list[str] = []
                _collect_m3u8_strings(val, found)
                if not found:
                    continue
                if "h264" in k or "avc" in k:
                    buckets["h264"].extend(found)
                elif "h265" in k or "hevc" in k:
                    buckets["h265"].extend(found)
                elif "av1" in k or "av01" in k:
                    buckets["av1"].extend(found)
                else:
                    buckets["other"].extend(found)
        for val in node.values():
            if isinstance(val, (dict, list)):
                _walk_hls_sources(val, buckets)
    elif isinstance(node, list):
        for item in node:
            if isinstance(item, (dict, list)):
                _walk_hls_sources(item, buckets)


def _parse_initials_json(html: str) -> dict | None:
    decoder = json.JSONDecoder()
    for match in _INITIALS_RE.finditer(html):
        start = html.find("{", match.end())
        if start == -1:
            continue
        try:
            obj, _ = decoder.raw_decode(html, start)
            if isinstance(obj, dict):
                return obj
        except ValueError:
            continue
    return None


def extract_master_urls_from_html(html: str, page_url: str) -> list[str]:
    """Return candidate master .m3u8 URLs ranked for universal compatibility:
    1. Explicit H.264/AVC HLS URLs from window.initials JSON (plays on iOS, Android, Windows)
    2. Explicit H.265/HEVC HLS URLs from window.initials JSON
    3. Non-AV1 <link rel="preload"> .m3u8 URLs
    4. Other non-AV1 HLS URLs from window.initials / HTML
    5. AV1 / remaining <link rel="preload"> URLs as final fallback
    """
    buckets: dict[str, list[str]] = {"h264": [], "h265": [], "other": [], "av1": []}
    initials = _parse_initials_json(html)
    if initials:
        _walk_hls_sources(initials, buckets)

    h264_urls = [_unescape_url(u, page_url) for u in buckets["h264"]]
    h265_urls = [_unescape_url(u, page_url) for u in buckets["h265"]]
    json_other = [_unescape_url(u, page_url) for u in buckets["other"] if not is_av1_text(u)]
    json_av1 = [_unescape_url(u, page_url) for u in buckets["av1"]]

    preload_non_av1: list[str] = []
    preload_fallback: list[str] = []
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup.find_all("link", rel="preload"):
        href = tag.get("href")
        if not href:
            continue
        resolved = _unescape_url(href, page_url)
        if ".m3u8" in resolved.lower() and not is_av1_text(resolved):
            preload_non_av1.append(resolved)
        else:
            preload_fallback.append(resolved)

    html_non_av1: list[str] = []
    html_av1: list[str] = []
    for raw in _ANY_M3U8_RE.findall(html):
        resolved = _unescape_url(raw, page_url)
        if is_av1_text(resolved):
            html_av1.append(resolved)
        else:
            html_non_av1.append(resolved)

    ordered = h264_urls + h265_urls + preload_non_av1 + json_other + html_non_av1 + preload_fallback + json_av1 + html_av1
    deduped: list[str] = []
    seen: set[str] = set()
    for url in ordered:
        if url not in seen:
            seen.add(url)
            deduped.append(url)
    return deduped


class W001Handler(BaseDomainHandler):
    name = "xhamster"
    domains = ("xhamster.com",)  # adjust to your real domain(s)

    def find_master_urls(self, session: requests.Session, page_url: str) -> list[str]:
        html = self.fetch_html(session, page_url)
        return extract_master_urls_from_html(html, page_url)

    def find_master_url(self, session: requests.Session, page_url: str) -> str | None:
        urls = self.find_master_urls(session, page_url)
        return urls[0] if urls else None
