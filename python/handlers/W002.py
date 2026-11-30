"""
smey.com: the page contains an inline script like

    html5player.setVideoHLS(' https://smey.com/<token>,<expiry>/<id>/0/hls.m3u8');

That is the master playlist; its variants look like hls-1080p-3db9e.m3u8
(the hash comes from the master playlist itself, so we never guess it).
"""
from __future__ import annotations

import re
from urllib.parse import urljoin

import requests

from .base import BaseDomainHandler

SET_VIDEO_HLS_RE = re.compile(r"setVideoHLS\(\s*['\"]([^'\"]+)['\"]\s*\)")


class W002Handler(BaseDomainHandler):
    name = "xnxx"
    domains = ("xnxx.com",)

    def find_master_url(self, session: requests.Session, page_url: str) -> str | None:
        html = self.fetch_html(session, page_url)
        m = SET_VIDEO_HLS_RE.search(html)
        if not m:
            # Raise (instead of returning None) so the worker retries/gives up
            # properly rather than downloading the HTML page as if it were a video.
            raise RuntimeError(
                "setVideoHLS(...) not found in smey page "
                "(layout changed, access blocked, or video removed)"
            )
        raw = re.sub(r"\s+", "", m.group(1))  # the site pads the URL with spaces
        return urljoin(page_url, raw)
