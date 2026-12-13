"""KhmerVideo / W001: prefers H.264 HLS master playlists (iOS Safari compatible)
before falling back to AV1 or the first <link rel="preload"> playlist."""
from __future__ import annotations

import re
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from .base import BaseDomainHandler, is_av1_text

# Matches JSON blocks like: "h264":{"url":"https:\/\/...m3u8","fallback":"https:\/\/...m3u8"}
_HLS_H264_BLOCK_RE = re.compile(r'"h264"\s*:\s*\{([^}]{1,2000})\}', re.I)
_HLS_H265_BLOCK_RE = re.compile(r'"h265"\s*:\s*\{([^}]{1,2000})\}', re.I)
_JSON_URL_RE = re.compile(r'"(?:url|fallback)"\s*:\s*"([^"]+\.m3u8[^"]*)"', re.I)
_ANY_M3U8_RE = re.compile(r'https?:\\?/\\?/[^"\'<>\s]+\.m3u8[^"\'<>\s]*', re.I)


def _unescape_url(raw: str, page_url: str) -> str:
    cleaned = raw.replace("\\/", "/").replace("&amp;", "&").strip()
    return urljoin(page_url, cleaned)


def extract_master_urls_from_html(html: str, page_url: str) -> list[str]:
    """Return candidate master .m3u8 URLs ranked for universal compatibility:
    1. Explicit H.264 HLS URLs from inline player JSON (plays on iOS, Android, Windows)
    2. Non-AV1 <link rel="preload"> .m3u8 URLs
    3. Explicit H.265/HEVC HLS URLs from inline JSON
    4. Any other non-AV1 .m3u8 URLs in the HTML
    5. First <link rel="preload"> (including AV1) as final fallback
    """
    h264_urls: list[str] = []
    h265_urls: list[str] = []
    preload_non_av1: list[str] = []
    preload_fallback: list[str] = []
    other_non_av1: list[str] = []

    for block in _HLS_H264_BLOCK_RE.findall(html):
        for raw in _JSON_URL_RE.findall(block):
            h264_urls.append(_unescape_url(raw, page_url))

    for block in _HLS_H265_BLOCK_RE.findall(html):
        for raw in _JSON_URL_RE.findall(block):
            h265_urls.append(_unescape_url(raw, page_url))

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

    for raw in _ANY_M3U8_RE.findall(html):
        resolved = _unescape_url(raw, page_url)
        if not is_av1_text(resolved):
            other_non_av1.append(resolved)

    ordered = h264_urls + preload_non_av1 + h265_urls + other_non_av1 + preload_fallback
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
