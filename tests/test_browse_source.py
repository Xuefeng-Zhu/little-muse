"""Browse source attribution: never a footer/policy page."""
from __future__ import annotations

from littlemuse import browse


def test_pick_source_prefers_product_page_over_footer():
    chunks = [
        ("https://www.target.com/s?searchTerm=lego", "LEGO Duplo set $29.99 in stock. Add to cart. " * 10),
        ("https://www.target.com/c/target-privacy-policy/-/N-4sr7p", "Privacy Policy. We value your privacy. " * 10),
    ]
    assert browse.pick_source(chunks) == chunks[0][0]


def test_pick_source_never_footer_even_if_only_footer_has_words():
    chunks = [
        ("https://example.com/page", "Welcome to our store."),
        ("https://example.com/privacy-policy", "price policy terms $"),
    ]
    assert "privacy" not in browse.pick_source(chunks)


def test_looks_footer_covers_policy_links():
    assert browse._looks_footer("https://www.target.com/c/target-privacy-policy/-/N-4sr7p")
    assert not browse._looks_footer("https://www.target.com/p/lego-duplo/-/A-123")


class _FakePage:
    def __init__(self, url, text):
        self.url = url
        self._text = text

    def inner_text(self, _sel):
        return self._text


def test_execute_real_source_is_results_page_not_footer(monkeypatch):
    """Fake browser reads results then footer: source stays the results page."""
    results_url = "https://shop.example/list"
    footer_url = "https://shop.example/privacy-policy"
    texts = {
        results_url: "Toy car $12.99 in stock, add to cart. " * 8,
        footer_url: "Privacy policy terms footer. " * 8,
    }
    queue = [results_url, footer_url]

    class FakePage(_FakePage):
        def __init__(self):
            super().__init__(results_url, texts[results_url])
            self._queue = queue

        def inner_text(self, _sel):
            url = self._queue.pop(0) if self._queue else self.url
            self.url = url
            return texts[url]

    class FakeCtx:
        def __init__(self):
            self.pages = [FakePage()]

        def new_page(self):
            return self.pages[0]

        def new_cdp_session(self, _p):
            raise RuntimeError("no cdp")

    class FakeBrowser:
        def __init__(self):
            self.contexts = [FakeCtx()]

        def close(self):
            pass

    class FakeChromium:
        @staticmethod
        def connect_over_cdp(_url):
            return FakeBrowser()

    class FakePW:
        chromium = FakeChromium

    class CtxMgr:
        def __enter__(self):
            return FakePW()

        def __exit__(self, *a):
            return False

    import playwright.sync_api as pw_mod

    monkeypatch.setattr(pw_mod, "sync_playwright", lambda: CtxMgr())
    result = browse.execute_real(
        "ws://fake",
        [{"action": "read"}, {"action": "read"}],
        lambda ev: None,
    )
    assert result["source"] == results_url
    assert result["source"] != footer_url
