"""Watchable browsing through the Browserbase connector (Fly gateway).

Session lifecycle (verified on the Sprite via the gateway):
  POST {base}/v1/sessions {"timeout": 300} -> {"id", "connectUrl"}
  GET  {base}/v1/sessions?status=RUNNING
  POST {base}/v1/sessions/{id} {"status": "REQUEST_RELEASE"}

The live-view debug endpoint and /v1/usage are NOT supported (403), so the
UI streams frames over our own SSE endpoint using CDP screencast.

Safety: read-only plan only — navigate, wait, read visible text, scroll,
click same-site links. Never submit forms, log in, or purchase. Hard caps:
120s wall clock, max 12 page actions. Always releases the session.

Tests use FakeBrowser / fake gateway fns; no live traffic.
"""
from __future__ import annotations

import base64
import io
import json
import queue
import threading
import time
import uuid

MAX_WALL_SECONDS = 120.0
MAX_ACTIONS = 12
SCREENCAST_QUALITY = 70
SCREENCAST_WIDTH = 1024
PAGE_TEXT_CAP = 6000


# --- gateway session calls (fake these in tests) ---------------------------

def create_session(base_url: str, timeout_seconds: int = 300) -> dict:
    import httpx

    resp = httpx.post(
        f"{base_url.rstrip('/')}/v1/sessions",
        json={"timeout": timeout_seconds}, timeout=20.0,
    )
    resp.raise_for_status()
    return resp.json()


def list_sessions(base_url: str) -> list:
    import httpx

    resp = httpx.get(
        f"{base_url.rstrip('/')}/v1/sessions",
        params={"status": "RUNNING"}, timeout=20.0,
    )
    resp.raise_for_status()
    data = resp.json()
    if isinstance(data, dict):
        return data.get("sessions", [])
    return data if isinstance(data, list) else []


def release_session(base_url: str, session_id: str) -> None:
    import httpx

    httpx.post(
        f"{base_url.rstrip('/')}/v1/sessions/{session_id}",
        json={"status": "REQUEST_RELEASE"}, timeout=10.0,
    )


# --- planning (Ember, effort low) -------------------------------------------

PLAN_SYSTEM = (
    "You plan a small safe read-only web browse. Read-only only: navigate, "
    "search, scroll, click same-site links, read visible text. Never submit "
    "forms, log in, or purchase. Return ONLY a JSON array of steps; each step "
    "is {\"action\": \"navigate\"|\"search\"|\"scroll\"|\"click\"|\"read\"|\"wait\", "
    "\"url\": ..., \"query\": ..., \"selector\": ..., \"seconds\": ...}. "
    "Keep to at most 8 steps."
)

PLAN_SCHEMA = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "action": {"type": "string"},
            "url": {"type": ["string", "null"]},
            "query": {"type": ["string", "null"]},
            "selector": {"type": ["string", "null"]},
            "seconds": {"type": ["integer", "null"]},
        },
        "required": ["action", "url", "query", "selector", "seconds"],
        "additionalProperties": False,
    },
}

ALLOWED_ACTIONS = {"navigate", "search", "scroll", "click", "read", "wait"}


def plan_steps(client, goal: str, start_url: str | None) -> list:
    """Ask Ember (effort low) for a compact read-only plan. Never raises."""
    goal = (goal or "").strip()
    start_url = (start_url or "").strip()
    try:
        from .ember_client import STABLE_PREFIX

        res = client.chat(
            "browse-plan",
            [
                {"role": "system", "content": STABLE_PREFIX + "\n" + PLAN_SYSTEM},
                {"role": "user", "content": f"Goal: {goal}\nStart URL: {start_url or '(none)'}"},
            ],
            effort="low",
            max_output_tokens=512,
            json_schema={"type": "object", "properties": {"steps": PLAN_SCHEMA},
                         "required": ["steps"], "additionalProperties": False},
        )
        parsed = json.loads(res.text or "{}")
        steps = parsed.get("steps") if isinstance(parsed, dict) else parsed
        if isinstance(steps, list):
            clean = [s for s in steps if isinstance(s, dict)
                     and str(s.get("action") or "") in ALLOWED_ACTIONS][:8]
            if clean:
                return clean
    except Exception:
        pass
    # Fallback plan (offline-safe): navigate to start or nothing.
    if start_url:
        return [{"action": "navigate", "url": start_url, "query": None,
                 "selector": None, "seconds": None},
                {"action": "read", "url": None, "query": None,
                 "selector": None, "seconds": None}]
    return [{"action": "read", "url": None, "query": None,
             "selector": None, "seconds": None}]


def _host(url: str) -> str:
    try:
        from urllib.parse import urlparse
        return (urlparse(url or "").hostname or "").lower()
    except Exception:
        return ""


def _same_host(a: str, b: str) -> bool:
    return bool(a) and a == b


def _looks_sensitive(url: str) -> bool:
    u = (url or "").lower()
    return any(w in u for w in ("login", "signin", "sign-in", "checkout",
                                "cart", "payment", "purchase"))


_FOOTER_WORDS = ("privacy", "policy", "terms", "footer", "cookie",
                 "legal", "accessibility", "sitemap", "about-us")


def _looks_footer(url: str, text: str = "") -> bool:
    """Footer/policy links never carry answer facts."""
    u = (url or "").lower()
    return any(w in u for w in _FOOTER_WORDS)


_PRICE_WORDS = ("$", "price", "cost", "in stock", "out of stock", "add to cart",
                "sale", "discount", "hours", "open", "closed", "available")


def pick_source(chunks: list) -> str:
    """Pick the URL whose extracted text the answer came from.

    ``chunks`` is [(url, text), ...] in visit order. Prefers the page where
    product/price-like text was found; never footer/policy URLs.
    """
    best, best_score = "", -1
    for url, text in chunks:
        u = url or ""
        if not u or _looks_footer(u):
            continue
        score = 0
        t = (text or "").lower()
        if any(w in t for w in _PRICE_WORDS):
            score += 2
        if len(t) > 200:
            score += 1
        if score > best_score:
            best, best_score = u, score
    if best:
        return best
    return next((u for u, _ in chunks if u), "")


# --- fake browser (offline UI / e2e / tests) ---------------------------------

def _fake_jpeg(text: str) -> str:
    """Tiny generated JPEG (base64) so frames render in mock mode."""
    try:
        from PIL import Image, ImageDraw

        img = Image.new("RGB", (320, 200), (255, 243, 214))
        d = ImageDraw.Draw(img)
        d.rectangle([8, 8, 312, 30], outline=(220, 180, 80))
        d.text((14, 14), (text or "Little Muse browser")[:48], fill=(60, 50, 30))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=55)
        return base64.b64encode(buf.getvalue()).decode("ascii")
    except Exception:
        # 1x1 transparent PNG fallback (never empty)
        raw = base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII="
        )
        return base64.b64encode(raw).decode("ascii")


class FakeBrowser:
    """Yields generated frames + steps. No network, no playwright."""

    via_gateway = False

    def __init__(self, goal: str = "", start_url: str | None = None):
        self.goal = goal
        self.start_url = start_url or "https://example.com"

    def run(self, on_event) -> dict:
        host = _host(self.start_url) or "example.com"
        steps = [
            f"Opening {host}",
            f"Searching for '{(self.goal or 'fresh air')[:40]}'",
            "Reading prices",
            "Done checking",
        ]
        for i, s in enumerate(steps):
            on_event({"type": "step", "text": s, "url": self.start_url})
            on_event({"type": "frame", "data": _fake_jpeg(s), "url": self.start_url})
            time.sleep(0.05)
        summary = (
            f"Checked {host} for: {self.goal or 'your request'}. "
            "Found current stock and price details (mock data)."
        )
        on_event({"type": "done", "summary": summary, "url": self.start_url,
                  "frame": _fake_jpeg("done")})
        return {"summary": summary, "url": self.start_url,
                "text": summary, "source": self.start_url}


# --- real browser execution (playwright connect_over_cdp) --------------------


def _settle(page, max_ms: int = 9000) -> None:
    """Wait for JS-heavy pages (search results, product grids) to render real content."""
    try:
        page.wait_for_load_state("networkidle", timeout=max_ms)
    except Exception:
        pass
    try:
        prev = -1
        for _ in range(6):
            n = len(page.inner_text("body") or "")
            if n == prev and n > 1500:
                break
            prev = n
            page.wait_for_timeout(700)
    except Exception:
        pass


def _extract_text(page) -> str:
    try:
        text = page.inner_text("body")
    except Exception:
        try:
            text = page.evaluate("() => document.body ? document.body.innerText : ''")
        except Exception:
            text = ""
    return (text or "").strip()[:PAGE_TEXT_CAP]


def execute_real(connect_url: str, steps: list, on_event, *,
                 wall: float = MAX_WALL_SECONDS) -> dict:
    """Run steps over CDP with screencast frames. Always releases caller-side."""
    from playwright.sync_api import sync_playwright

    deadline = time.monotonic() + wall
    chunks: list[tuple[str, str]] = []  # (page URL, extracted text) per read
    actions = 0
    visited_host = ""
    final_url = ""
    with sync_playwright() as pw:
        browser = pw.chromium.connect_over_cdp(connect_url)
        contexts = browser.contexts
        context = contexts[0] if contexts else browser.new_context()
        page = context.pages[0] if context.pages else context.new_page()

        cdp = None
        try:
            cdp = context.new_cdp_session(page)

            def _on_frame(evt):
                data = evt.get("data") if isinstance(evt, dict) else None
                if data:
                    try:
                        on_event({"type": "frame", "data": data,
                                  "url": final_url or page.url})
                    except Exception:
                        pass

            try:
                cdp.on("Page.screencastFrame", _on_frame)
                cdp.send("Page.startScreencast", {
                    "format": "jpeg", "quality": SCREENCAST_QUALITY,
                    "maxWidth": SCREENCAST_WIDTH, "everyNthFrame": 2,
                })
            except Exception:
                cdp = None  # screencast unavailable; screenshot fallback below
        except Exception:
            cdp = None

        def _shot():
            if cdp is not None:
                return  # screencast frames already flowing
            try:
                shot = page.screenshot(type="jpeg", quality=70)
                on_event({"type": "frame",
                          "data": base64.b64encode(shot).decode("ascii"),
                          "url": page.url})
            except Exception:
                pass

        try:
            for step in steps:
                if actions >= MAX_ACTIONS or time.monotonic() > deadline:
                    break
                action = str(step.get("action") or "read")
                actions += 1
                if action == "navigate":
                    url = str(step.get("url") or "").strip()
                    if not url:
                        continue
                    if not visited_host:
                        visited_host = _host(url)
                    final_url = url
                    on_event({"type": "step", "text": f"Opening {_host(url) or url}",
                              "url": url})
                    page.goto(url, wait_until="domcontentloaded", timeout=20000)
                    _settle(page)
                    _shot()
                elif action == "search":
                    q = str(step.get("query") or "").strip()
                    on_event({"type": "step", "text": f"Searching for '{q[:60]}'",
                              "url": page.url})
                    # Safe search: only use a same-site search box if present;
                    # never submit forms otherwise — fall back to site search URL
                    # construction via navigate when host known.
                    try:
                        page.fill("input[name='q'], input[type='search']", q)
                        page.wait_for_timeout(400)
                        _shot()
                    except Exception:
                        pass  # never submit forms
                elif action == "scroll":
                    on_event({"type": "step", "text": "Scrolling", "url": page.url})
                    try:
                        page.evaluate("() => window.scrollBy(0, 600)")
                        page.wait_for_timeout(300)
                        _shot()
                    except Exception:
                        pass
                elif action == "click":
                    sel = str(step.get("selector") or "a").strip() or "a"
                    on_event({"type": "step",
                              "text": "Opening a linked page", "url": page.url})
                    try:
                        # Same-site link clicks only; skip submits/buttons.
                        links = page.query_selector_all("a[href]")
                        target = None
                        for link in links:
                            try:
                                href = link.get_attribute("href") or ""
                                if not href or href.startswith(("#", "javascript:", "mailto:")):
                                    continue
                                if _looks_sensitive(href) or _looks_footer(href):
                                    continue
                                if _same_host(_host(href), _host(page.url)) or not visited_host:
                                    target = href
                                    break
                            except Exception:
                                continue
                        if target:
                            from urllib.parse import urljoin
                            full = urljoin(page.url, target)
                            if _same_host(_host(full), _host(page.url)):
                                page.goto(full, wait_until="domcontentloaded", timeout=15000)
                                _settle(page)
                                _shot()
                    except Exception:
                        pass
                elif action == "wait":
                    try:
                        secs = int(step.get("seconds") or 1)
                    except Exception:
                        secs = 1
                    page.wait_for_timeout(min(3, max(0, secs)) * 1000)
                elif action == "read":
                    on_event({"type": "step", "text": "Reading prices", "url": page.url})
                    t = _extract_text(page)
                    if t:
                        chunks.append((page.url, t))
                        _shot()
        finally:
            try:
                if cdp is not None:
                    cdp.send("Page.stopScreencast", {})
            except Exception:
                pass
            try:
                browser.close()
            except Exception:
                pass

    source = pick_source(chunks) or final_url
    summary = "\n".join(t for _, t in chunks)[:PAGE_TEXT_CAP] or "Finished browsing (no text extracted)."
    return {"summary": summary, "url": source, "text": summary, "source": source}


# --- job manager (SSE source of truth) ---------------------------------------

class BrowseJob:
    def __init__(self, goal: str, start_url: str | None, *, fake: bool = False):
        self.id = uuid.uuid4().hex[:12]
        self.goal = goal
        self.start_url = start_url
        self.fake = fake
        self.status = "running"  # running | done | error
        self.events: list[dict] = []
        self.current_step = ""
        self.current_url = start_url or ""
        self.last_frame = ""
        self.summary = ""
        self.source = ""
        self.error = ""
        self._lock = threading.Lock()
        self._queue: queue.Queue = queue.Queue()

    def emit(self, ev: dict) -> None:
        with self._lock:
            self.events.append(ev)
            if ev.get("type") == "step":
                self.current_step = str(ev.get("text") or "")
                if ev.get("url"):
                    self.current_url = str(ev["url"])
            elif ev.get("type") == "frame":
                self.last_frame = str(ev.get("data") or "")
                if ev.get("url"):
                    self.current_url = str(ev["url"])
            elif ev.get("type") == "done":
                self.status = "done"
                self.summary = str(ev.get("summary") or "")
                if ev.get("source"):
                    self.source = str(ev["source"])
                if ev.get("frame"):
                    self.last_frame = str(ev["frame"])
            elif ev.get("type") == "error":
                self.status = "error"
                self.error = str(ev.get("message") or "")
        self._queue.put(ev)

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "id": self.id, "goal": self.goal, "start_url": self.start_url,
                "status": self.status, "current_step": self.current_step,
                "current_url": self.current_url,
                "has_frame": bool(self.last_frame),
                "last_frame": self.last_frame if self.status == "done" else "",
                "summary": self.summary, "source": self.source, "error": self.error,
                "events": list(self.events),
            }

    def stream(self, timeout: float = 125.0):
        start = time.monotonic()
        while True:
            if time.monotonic() - start > timeout:
                break
            try:
                ev = self._queue.get(timeout=1.0)
                yield ev
            except queue.Empty:
                if self.status in ("done", "error"):
                    break


class BrowseManager:
    def __init__(self, *, gateway_map_fn=None, client=None,
                 session_create=None, session_release=None):
        self._gateway_map_fn = gateway_map_fn
        self._client = client
        self._create = session_create or create_session
        self._release = session_release or release_session
        self._jobs: dict[str, BrowseJob] = {}
        self._lock = threading.Lock()
        self._threads: dict[str, threading.Thread] = {}

    def _base(self):
        m = (self._gateway_map_fn() if self._gateway_map_fn else {})
        from . import gateway as gw

        return gw.get_base_url("browserbase", m)

    def start(self, goal: str, start_url: str | None = None, *,
              fake: bool = False) -> BrowseJob:
        job = BrowseJob(goal, start_url, fake=fake)
        with self._lock:
            self._jobs[job.id] = job
        t = threading.Thread(
            target=self._run, args=(job,), name=f"browse-{job.id}", daemon=True)
        self._threads[job.id] = t
        t.start()
        return job

    def get(self, job_id: str) -> BrowseJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def _run(self, job: BrowseJob) -> None:
        wall_start = time.monotonic()
        session_id = ""
        try:
            if job.fake:
                FakeBrowser(job.goal, job.start_url).run(job.emit)
                return
            base = self._base()
            if base and self._client is not None:
                steps = plan_steps(self._client, job.goal, job.start_url)
            else:
                steps = plan_steps(FakeClient(), job.goal, job.start_url) if self._client is None else plan_steps(self._client, job.goal, job.start_url)
            if not base:
                # No gateway discovery: offline fake (tests / local dev).
                FakeBrowser(job.goal, job.start_url).run(job.emit)
                return
            sess = self._create(base, 300)
            session_id = str(sess.get("id") or "")
            connect_url = str(sess.get("connectUrl") or "")
            if not connect_url:
                job.emit({"type": "error", "message": "Browser session had no connectUrl."})
                return
            result = execute_real(connect_url, steps, job.emit)
            summary = str(result.get("summary") or "")
            if time.monotonic() - wall_start > MAX_WALL_SECONDS:
                summary = "(browse stopped at the 120s limit) " + summary
            with job._lock:
                last = job.last_frame
            job.emit({"type": "done", "summary": summary, "url": result.get("source") or result.get("url") or job.start_url or "",
                      "source": result.get("source") or "",
                      "frame": last})
        except Exception as exc:
            job.emit({"type": "error", "message": f"Browse failed: {exc}"})
        finally:
            if session_id:
                try:
                    base = self._base()
                    if base:
                        self._release(base, session_id)
                except Exception:
                    pass

    def wait(self, job: BrowseJob, timeout: float = MAX_WALL_SECONDS + 10) -> dict:
        t = self._threads.get(job.id)
        if t:
            t.join(timeout=timeout)
        snap = job.snapshot()
        return snap


class FakeClient:
    """Offline planner fallback when no Ember client is wired."""

    def chat(self, *a, **k):
        class R:
            text = '{"steps": [{"action": "read"}]}'
        return R()
