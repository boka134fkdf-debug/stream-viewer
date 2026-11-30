"""
Handler registry. To support a new site:
  1. create handlers/<site>.py with a BaseDomainHandler subclass
  2. add it to HANDLERS below
"""
from __future__ import annotations

import logging

from .base import BaseDomainHandler
from .W001 import W001Handler
from .W002 import W002Handler

log = logging.getLogger("stream_worker.handlers")

HANDLERS: list[type[BaseDomainHandler]] = [
    W001Handler,
    W002Handler,
]

# Used when no handler matches the URL's domain, so existing behaviour
# (the original khmervideo flow) is preserved for anything unrecognised.
DEFAULT_HANDLER: type[BaseDomainHandler] = W001Handler


def get_handler(url: str) -> BaseDomainHandler:
    for handler_cls in HANDLERS:
        if handler_cls.matches(url):
            return handler_cls()
    log.info("No handler registered for %s - using default (%s)", url, DEFAULT_HANDLER.name)
    return DEFAULT_HANDLER()


__all__ = ["BaseDomainHandler", "get_handler", "HANDLERS"]
