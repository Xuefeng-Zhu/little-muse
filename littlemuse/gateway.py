"""Sprites API gateway discovery (Fly.io Sprite ``little-muse``).

All external services go through the Sprites API gateway, which injects
credentials so no API key ever lives on the Sprite. Discovery is a single
unauthenticated GET that only works from inside a Sprite:

    GET https://api.sprites.dev/v1/gateway/list

returns ``{"available": [...], "connections": [{"id", "provider",
"gateway_base_url", ...}]}``. Each connection's ``gateway_base_url`` is the
per-provider base (e.g. ``.../v1/gateway/meta/<connection_id>``); provider
paths are appended and no auth header is sent (the gateway strips/ignores
auth and injects credentials).

This module caches the parsed ``provider -> base URL`` map, refreshes it on
demand and every 10 minutes, and is safe off-Sprite: the request uses a
short timeout and any failure yields an empty map (no crash, no real key).

Tests must never hit the network: fake the fetch by monkeypatching
``_fetch`` (or ``_fetch_payload``) or seed ``set_cache()``.
"""
from __future__ import annotations

import os
import threading
import time

DEFAULT_LIST_URL = "https://api.sprites.dev/v1/gateway/list"
CACHE_TTL_SECONDS = 600.0  # refresh on demand and every 10 minutes
FETCH_TIMEOUT_SECONDS = 2.0  # short: off-Sprite must fail fast

_lock = threading.Lock()
_cache: dict = {}
_cache_at: float | None = None


def list_url(env=None) -> str:
    """Discovery URL; override with LITTLEMUSE_GATEWAY_LIST_URL (tests)."""
    env = os.environ if env is None else env
    return (env.get("LITTLEMUSE_GATEWAY_LIST_URL") or "").strip() or DEFAULT_LIST_URL


def parse_list_payload(data) -> dict:
    """Provider -> gateway_base_url from a list payload. Never raises."""
    out: dict = {}
    if not isinstance(data, dict):
        return out
    conn = data.get("connections")
    if not isinstance(conn, list):
        return out
    for c in conn:
        if not isinstance(c, dict):
            continue
        provider = str(c.get("provider") or "").strip().lower()
        base = str(c.get("gateway_base_url") or "").strip().rstrip("/")
        if provider and base and provider not in out:
            out[provider] = base
    return out


def _fetch_payload(url: str):
    import httpx

    resp = httpx.get(url, timeout=FETCH_TIMEOUT_SECONDS)
    resp.raise_for_status()
    return resp.json()


def _fetch(url: str) -> dict:
    """One discovery fetch. Fake this in tests (no network)."""
    return _fetch_payload(url)


def _do_fetch(env=None, url: str | None = None) -> dict:
    try:
        data = _fetch(url or list_url(env))
    except Exception:
        return {}
    return parse_list_payload(data)


def set_cache(mapping: dict | None) -> None:
    """Seed the cache (tests/fakes). ``None`` clears to empty."""
    global _cache, _cache_at
    with _lock:
        _cache = dict(mapping or {})
        _cache_at = time.monotonic()


def clear_cache() -> None:
    global _cache, _cache_at
    with _lock:
        _cache = {}
        _cache_at = None


def cached_at() -> float | None:
    with _lock:
        return _cache_at


def peek() -> dict:
    """Last known map without fetching (may be empty on first boot)."""
    with _lock:
        return dict(_cache)


def refresh(env=None, url: str | None = None) -> dict:
    """Force re-discovery now, update the cache, and return the map."""
    fetched = _do_fetch(env, url)
    set_cache(fetched)
    return dict(fetched)


def get_gateway_map(force: bool = False, env=None, url: str | None = None) -> dict:
    """Cached discovery: fetch if forced or older than 10 minutes."""
    if force:
        return refresh(env, url)
    with _lock:
        cached, at = dict(_cache), _cache_at
    if at is not None and (time.monotonic() - at) < CACHE_TTL_SECONDS:
        return cached
    return refresh(env, url)


# App connector name -> Sprites gateway provider name.
CONNECTOR_PROVIDERS = {
    "meta": "meta",
    "pinecone": "pinecone",
    "box": "box",
    "exa": "exa",
    "browserbase": "browserbase",
    "vocal-bridge": "vocalbridge",
    "vocalbridge": "vocalbridge",
    "agentmail": "agentmail",
    "apify": "apify",
    "github": "github",
    "huggingface": "huggingface",
}


def get_base_url(provider: str, gateway_map: dict | None = None) -> str | None:
    """Gateway base for a provider/connector; None when not discovered."""
    name = CONNECTOR_PROVIDERS.get((provider or "").strip().lower(),
                                   (provider or "").strip().lower())
    mapping = peek() if gateway_map is None else gateway_map
    base = mapping.get(name)
    return base.rstrip("/") if base else None


def discoveries(env=None, url: str | None = None, force: bool = False) -> dict:
    """The full cached discovery (provider -> base URL)."""
    return get_gateway_map(force=force, env=env, url=url)
