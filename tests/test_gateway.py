"""Fly gateway discovery: fakes only, never the network."""
import littlemuse.gateway as gw


PAYLOAD = {
    "available": ["meta", "box"],
    "connections": [
        {"id": "c1", "provider": "meta",
         "gateway_base_url": "https://api.sprites.dev/v1/gateway/meta/abc",
         "display_name": "Meta"},
        {"id": "c2", "provider": "box",
         "gateway_base_url": "https://api.sprites.dev/v1/gateway/box/def/",
         "display_name": "Box"},
        {"id": "c3", "provider": "meta",
         "gateway_base_url": "https://duplicate.example"},  # first wins
        {"bad": True},
    ],
}


def test_parse_list_payload():
    mapping = gw.parse_list_payload(PAYLOAD)
    assert mapping == {
        "meta": "https://api.sprites.dev/v1/gateway/meta/abc",
        "box": "https://api.sprites.dev/v1/gateway/box/def",
    }
    assert gw.parse_list_payload(None) == {}
    assert gw.parse_list_payload({}) == {}
    assert gw.parse_list_payload({"connections": "nope"}) == {}


def test_refresh_caches_and_respects_ttl(monkeypatch):
    calls = []
    monkeypatch.setattr(gw, "_fetch", lambda url: calls.append(url) or PAYLOAD)
    gw.clear_cache()
    first = gw.get_gateway_map()
    assert first["meta"].endswith("/meta/abc")
    # Fresh cache: no second fetch.
    assert gw.get_gateway_map() == first
    assert len(calls) == 1
    # Forced refresh re-fetches.
    gw.get_gateway_map(force=True)
    assert len(calls) == 2
    # Vacuously expired cache re-fetches (10-minute TTL).
    with monkeypatch.context() as m:
        m.setattr(gw, "_cache_at", 0.0)
        # monotonic never near 0, so this is expired
        import time

        m.setattr(gw, "_cache_at", time.monotonic() - 601)
        gw.get_gateway_map()
        assert len(calls) == 3


def test_off_sprite_returns_empty_no_crash(monkeypatch):
    def boom(url):
        raise ConnectionError("not on a sprite")

    monkeypatch.setattr(gw, "_fetch", boom)
    gw.clear_cache()
    assert gw.get_gateway_map() == {}
    assert gw.get_base_url("meta") is None


def test_env_override_url(monkeypatch):
    seen = []
    monkeypatch.setattr(gw, "_fetch_payload",
                        lambda url: seen.append(url) or PAYLOAD)
    gw.clear_cache()
    m = gw.get_gateway_map(env={"LITTLEMUSE_GATEWAY_LIST_URL": "http://fake/list"})
    assert m["meta"].endswith("/meta/abc")
    assert seen == ["http://fake/list"]
    assert gw.list_url({}) == gw.DEFAULT_LIST_URL


def test_get_base_url_aliases():
    m = {"vocalbridge": "https://gw/vocalbridge/x", "meta": "https://gw/meta/y"}
    assert gw.get_base_url("vocal-bridge", m) == "https://gw/vocalbridge/x"
    assert gw.get_base_url("META", m) == "https://gw/meta/y"
    assert gw.get_base_url("box", m) is None
