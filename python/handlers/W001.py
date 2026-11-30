"""KhmerVideo: the master playlist is referenced by <link rel="preload" href="...">."""
from __future__ import annotations

from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from .base import BaseDomainHandler


class W001Handler(BaseDomainHandler):
    name = "xhamster"
    domains = ("xhamster.com",)  # adjust to your real domain(s)

    def find_master_url(self, session: requests.Session, page_url: str) -> str | None:
        html = self.fetch_html(session, page_url)
        soup = BeautifulSoup(html, "html.parser")
        preload_link = soup.find("link", rel="preload")
        if not preload_link or not preload_link.get("href"):
            return None
        return urljoin(page_url, preload_link["href"])
