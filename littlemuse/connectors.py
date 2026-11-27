"""Optional connectors (M3): off by default, keys only from the environment.

Every adapter sits behind a small interface so tests run entirely on the
in-memory fakes in this module (zero network, zero spend). Nothing here is
called from the chat path unless its env key is present. Status reporting
never includes key values — only on/off + key present yes/no.

- Pinecone (PINECONE_API_KEY): semantic recall alongside local BM25,
  using Pinecone integrated embeddings (no non-Ember LLM).
- Box (BOX_DEVELOPER_TOKEN): list/import Box files, sync artifacts out.
- Exa (EXA_API_KEY): web search (PRD opt-in, own sub-budget).
- Browserbase (BROWSERBASE_API_KEY): hosted browser sessions.
- Vocal Bridge (VOCAL_BRIDGE_API_KEY): optional speech-to-text backend;
  voice dictation itself uses the browser's free Web Speech API.

Gateway mode: when the Sprites gateway has discovered a connector, every
adapter uses its gateway base URL with the provider path appended and NO
auth header (the gateway injects credentials); when not discovered, the
env key path below is used exactly as before. Factories take an optional
``gateway_map`` (see :mod:`littlemuse.gateway`); tests pass fakes.
"""
from __future__ import annotations

import hashlib
import os
import struct


CONNECTOR_KEY_ENVS = {
    "pinecone": "PINECONE_API_KEY",
    "box": "BOX_DEVELOPER_TOKEN",
    "exa": "EXA_API_KEY",
    "browserbase": "BROWSERBASE_API_KEY",
    "vocal-bridge": "VOCAL_BRIDGE_API_KEY",
    "agentmail": "AGENTMAIL_API_KEY",
}


def _gateway_map(gateway_map=None) -> dict:
    if gateway_map is not None:
        return gateway_map
    from . import gateway

    return gateway.peek()  # never fetches: peek only (tests stay offline)


def _gw_base(name: str, gateway_map=None):
    from . import gateway

    return gateway.get_base_url(name, _gateway_map(gateway_map))


# Connectors whose service runs a non-Ember AI model; off in Ember-only mode.
NON_EMBER_AI_CONNECTORS = ("pinecone", "exa", "vocal-bridge", "huggingface")


def connector_status(env=None, gateway_map=None) -> list:
    """[{name, enabled, key_env, key_present, via_gateway, gateway_base_url}]

    ``enabled`` is the gateway discovery OR the env key. Keys never leave env.
    """
    env = os.environ if env is None else env

    def present(name: str) -> bool:
        return bool((env.get(name) or "").strip())

    out = []
    for name in ("pinecone", "box", "exa", "browserbase", "vocal-bridge", "agentmail"):
        key_env = CONNECTOR_KEY_ENVS[name]
        via = bool(_gw_base(name, gateway_map))
        blocked = name in NON_EMBER_AI_CONNECTORS and ember_only()
        out.append({
            "name": name,
            "enabled": (via or present(key_env)) and not blocked,
            "ember_only_disabled": blocked,
            "key_env": key_env,
            "key_present": present(key_env),
            "via_gateway": via,
            "gateway_base_url": _gw_base(name, gateway_map),
            "connected_via": "gateway" if via else ("key" if present(key_env) else None),
        })
    return out


# --- Pinecone semantic index ----------------------------------------------------


def ember_only() -> bool:
    """Ember-only mode (default on): every AI feature runs on Muse Ember.

    Disables connectors that call other AI models (Pinecone integrated
    embeddings, Exa neural search, Vocal Bridge voice, Hugging Face Whisper).
    Set LITTLEMUSE_EMBER_ONLY=0 to re-enable them.
    """
    v = (os.environ.get("LITTLEMUSE_EMBER_ONLY", "1") or "1").strip().lower()
    return v not in ("0", "false", "no", "off")


class SemanticIndex:
    """Interface: embedding-backed recall alongside local BM25."""

    def upsert(self, chunk_id: str, text: str) -> None:
        raise NotImplementedError

    def query(self, text: str, top_k: int = 5) -> list:
        raise NotImplementedError


def _fake_vector(text: str, dims: int = 16) -> list:
    """Deterministic hash-projection vector for the fake (tests only)."""
    seeds = [(text[i:i + 8], i) for i in range(0, max(0, len(text) - 7), 8)] or [(text, 0)]
    vec = [0.0] * dims
    for chunk, pos in seeds:
        digest = hashlib.sha256(chunk.encode("utf-8")).digest()
        for j in range(0, len(digest), 4):
            word = struct.unpack(">I", digest[j:j + 4])[0] / 2**32 - 0.5
            vec[(pos + j) % dims] += word
    return vec


class FakePineconeIndex(SemanticIndex):
    """In-memory fake: hashed vectors + cosine. Tests ONLY."""

    via_gateway = False

    def __init__(self, dims: int = 16):
        self._dims = dims
        self._rows: dict[str, tuple[list, str]] = {}
        self._indexes: list[dict] = []

    def list_indexes(self) -> list:
        return list(self._indexes)

    def describe_index(self, name: str | None = None) -> dict:
        for ix in self._indexes:
            if ix["name"] == (name or "littlemuse"):
                return ix
        raise KeyError(name or "littlemuse")

    def create_index(self, name: str | None = None) -> dict:
        entry = {"name": name or "littlemuse", "dimension": 1536, "metric": "cosine"}
        self._indexes.append(entry)
        return entry

    def index_exists(self, name: str | None = None) -> bool:
        return any(ix["name"] == (name or "littlemuse") for ix in self._indexes)

    def upsert(self, chunk_id: str, text: str) -> None:
        self._rows[chunk_id] = (_fake_vector(text, self._dims), text)

    def query(self, text: str, top_k: int = 5) -> list:
        qv = _fake_vector(text, self._dims)
        scored = []
        for cid, (vec, _) in self._rows.items():
            dot = sum(a * b for a, b in zip(qv, vec))
            nq = sum(a * a for a in qv) ** 0.5 or 1.0
            nv = sum(a * a for a in vec) ** 0.5 or 1.0
            scored.append((dot / (nq * nv), cid))
        scored.sort(reverse=True)
        return [{"chunk_id": cid, "score": round(score, 4)}
                for score, cid in scored[:top_k]]


class PineconeIndex(SemanticIndex):
    """Live adapter: Pinecone integrated embeddings over REST+httpx.

    Sends chunk text to Pinecone's inference embed endpoint and queries the
    configured index. Kept minimal and lazy-importing httpx; tests must
    never construct this (they use FakePineconeIndex instead).

    Gateway mode (``base_url`` set, no key): paths are appended to the
    gateway base and no ``Api-Key`` header is sent.
    """

    INFERENCE_URL = "https://api.pinecone.io/v1/embed"

    def __init__(self, api_key: str = "", index_name: str = "littlemuse",
                 base_url: str | None = None):
        self.via_gateway = bool(base_url)
        if base_url:
            self.api_key = ""
            self.base_url = base_url.rstrip("/")
            self.embed_url = f"{self.base_url}/v1/embed"
        else:
            if not api_key:
                raise RuntimeError("PINECONE_API_KEY is required for the Pinecone adapter")
            self.api_key = api_key
            self.base_url = "https://api.pinecone.io"
            self.embed_url = self.INFERENCE_URL
        self.index_name = index_name
        self._vectors: dict[str, list] = {}

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json"}
        if self.api_key:
            h["Api-Key"] = self.api_key
        return h

    def list_indexes(self) -> list:
        import httpx

        resp = httpx.get(f"{self.base_url}/indexes", headers=self._headers(),
                         timeout=20.0)
        resp.raise_for_status()
        return resp.json().get("indexes", [])

    def describe_index(self, name: str | None = None) -> dict:
        import httpx

        resp = httpx.get(f"{self.base_url}/indexes/{name or self.index_name}",
                         headers=self._headers(), timeout=20.0)
        resp.raise_for_status()
        return resp.json()

    def create_index(self, name: str | None = None) -> dict:
        """Create an index (approval-gated by the caller)."""
        import httpx

        resp = httpx.post(f"{self.base_url}/indexes", headers=self._headers(),
                          json={"name": name or self.index_name,
                                "dimension": 1536, "metric": "cosine"},
                          timeout=30.0)
        resp.raise_for_status()
        return resp.json()

    def index_exists(self, name: str | None = None) -> bool:
        try:
            return True if self.list_indexes() else False
        except Exception:
            return False

    def _embed(self, texts: list[str]) -> list:
        import httpx

        resp = httpx.post(
            self.embed_url,
            headers=self._headers(),
            json={"model": "pinecone-content-v1", "inputs": texts,
                  "parameters": {"input_type": "query"}},
            timeout=20.0,
        )
        resp.raise_for_status()
        return [row["values"] for row in resp.json()["embeddings"]]

    def upsert(self, chunk_id: str, text: str) -> None:
        self._vectors[chunk_id] = self._embed([text])[0]

    def query(self, text: str, top_k: int = 5) -> list:
        qv = self._embed([text])[0]
        scored = sorted(
            ((sum(a * b for a, b in zip(qv, v)), cid)
             for cid, v in self._vectors.items()),
            reverse=True,
        )
        return [{"chunk_id": cid, "score": round(score, 4)}
                for score, cid in scored[:top_k]]


def semantic_index_from_env(env=None, gateway_map=None) -> SemanticIndex | None:
    if ember_only():
        return None
    env = os.environ if env is None else env
    base = _gw_base("pinecone", gateway_map)
    if base:
        return PineconeIndex(base_url=base)
    key = (env.get("PINECONE_API_KEY") or "").strip()
    if not key:
        return None
    return PineconeIndex(api_key=key)


# --- Box files ------------------------------------------------------------------

class BoxFiles:
    """Interface: list/import remote files (Box)."""

    def list_files(self) -> list:
        raise NotImplementedError

    def download(self, file_id: str) -> tuple[str, bytes]:
        raise NotImplementedError

    def upload(self, name: str, data: bytes) -> dict:
        raise NotImplementedError


class FakeBoxFiles(BoxFiles):
    """In-memory fake for tests."""

    via_gateway = False

    def __init__(self, files: dict | None = None):
        self._files: dict[str, bytes] = dict(files or {})

    def list_files(self) -> list:
        return [{"id": name, "name": name, "size": len(data)}
                for name, data in sorted(self._files.items())]

    def download(self, file_id: str) -> tuple[str, bytes]:
        if file_id not in self._files:
            raise KeyError(file_id)
        return file_id, self._files[file_id]

    def upload(self, name: str, data: bytes) -> dict:
        self._files[name] = data
        return {"id": name, "name": name, "size": len(data)}


class BoxFilesAdapter(BoxFiles):
    """Live Box adapter over the REST API (developer token). Tests: never.

    Gateway mode (``base_url`` set): paths appended to the gateway base, no
    Authorization header.
    """

    BASE_URL = "https://api.box.com/2.0"
    UPLOAD_URL = "https://upload.box.com/api/2.0/files/content"

    def __init__(self, token: str = "", base_url: str | None = None):
        self.via_gateway = bool(base_url)
        if base_url:
            self.token = ""
            self.base_url = base_url.rstrip("/")
        else:
            if not token:
                raise RuntimeError("BOX_DEVELOPER_TOKEN is required for the Box adapter")
            self.token = token
            self.base_url = self.BASE_URL

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self.token}"} if self.token else {}

    def list_files(self) -> list:
        import httpx

        resp = httpx.get(
            f"{self.base_url}/folders/0/items",
            headers=self._headers(), timeout=20.0,
        )
        resp.raise_for_status()
        return resp.json().get("entries", [])

    def download(self, file_id: str) -> tuple[str, bytes]:
        import httpx

        resp = httpx.get(
            f"{self.base_url}/files/{file_id}/content",
            headers=self._headers(), timeout=30.0,
        )
        resp.raise_for_status()
        return file_id, resp.content

    def upload(self, name: str, data: bytes) -> dict:
        import httpx

        url = f"{self.base_url}/files/content" if self.via_gateway else self.UPLOAD_URL
        resp = httpx.post(
            url,
            headers=self._headers(),
            data={"attributes": f'{{"name": "{name}", "parent": {{"id": "0"}}}}'},
            files={"file": (name, data)}, timeout=60.0,
        )
        resp.raise_for_status()
        return resp.json()["entries"][0]


def box_files_from_env(env=None, gateway_map=None) -> BoxFiles | None:
    env = os.environ if env is None else env
    base = _gw_base("box", gateway_map)
    if base:
        return BoxFilesAdapter(base_url=base)
    token = (env.get("BOX_DEVELOPER_TOKEN") or "").strip()
    if not token:
        return None
    return BoxFilesAdapter(token=token)


# --- Web tools (Exa / Browserbase) + Vocal Bridge: interfaces only ---------------

class WebSearch:
    """Interface for opt-in web search (PRD: own sub-budget, off by default)."""

    def search(self, query: str, top_k: int = 5) -> list:
        raise NotImplementedError


class FakeExaSearch(WebSearch):
    """In-memory fake for tests."""

    via_gateway = False

    def __init__(self, results: dict | None = None):
        self._results = results or {}

    def search(self, query: str, top_k: int = 5) -> list:
        hits = [r for key, rs in self._results.items()
                for r in rs if key.lower() in (query or "").lower()]
        return hits[:top_k]


class ExaSearch(WebSearch):
    """Live Exa adapter (EXA_API_KEY). Tests: never.

    Gateway mode (``base_url`` set): ``/search`` appended to the gateway
    base, no ``x-api-key`` header.
    """

    BASE_URL = "https://api.exa.ai/search"

    def __init__(self, api_key: str = "", base_url: str | None = None):
        self.via_gateway = bool(base_url)
        if base_url:
            self.api_key = ""
            self.search_url = base_url.rstrip("/") + "/search"
        else:
            if not api_key:
                raise RuntimeError("EXA_API_KEY is required for the Exa adapter")
            self.api_key = api_key
            self.search_url = self.BASE_URL

    def search(self, query: str, top_k: int = 5) -> list:
        import httpx

        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["x-api-key"] = self.api_key
        resp = httpx.post(
            self.search_url,
            headers=headers,
            json={"query": query, "numResults": top_k}, timeout=20.0,
        )
        resp.raise_for_status()
        return resp.json().get("results", [])


def exa_search_from_env(env=None, gateway_map=None) -> WebSearch | None:
    """ExaSearch via gateway discovery, else via EXA_API_KEY, else None."""
    if ember_only():
        return None
    env = os.environ if env is None else env
    base = _gw_base("exa", gateway_map)
    if base:
        return ExaSearch(base_url=base)
    key = (env.get("EXA_API_KEY") or "").strip()
    if not key:
        return None
    return ExaSearch(api_key=key)


class Browser:
    """Interface for hosted-browser automation (Browserbase)."""

    def open_session(self) -> dict:
        raise NotImplementedError

    def fetch_page(self, url: str) -> dict:
        raise NotImplementedError


class FakeBrowserbase(Browser):
    via_gateway = False
    def open_session(self) -> dict:
        return {"session_id": "fake-session", "status": "ok"}

    def fetch_page(self, url: str) -> dict:
        return {"url": url, "status": "ok", "content": f"[fake page content for {url}]"}


class Browserbase(Browser):
    """Live Browserbase adapter (BROWSERBASE_API_KEY). Tests: never.

    Gateway mode (``base_url`` set): paths appended to the gateway base, no
    ``X-API-Key`` header.
    """

    BASE_URL = "https://api.browserbase.com/v1/sessions"

    def __init__(self, api_key: str = "", base_url: str | None = None):
        self.via_gateway = bool(base_url)
        if base_url:
            self.api_key = ""
            self.base_url = base_url.rstrip("/")
        else:
            if not api_key:
                raise RuntimeError("BROWSERBASE_API_KEY is required for the Browserbase adapter")
            self.api_key = api_key
            self.base_url = "https://api.browserbase.com/v1"

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json"}
        if self.api_key:
            h["X-API-Key"] = self.api_key
        return h

    def open_session(self) -> dict:
        import httpx

        resp = httpx.post(
            f"{self.base_url}/sessions", headers=self._headers(),
            json={}, timeout=20.0,
        )
        resp.raise_for_status()
        return resp.json()

    def fetch_page(self, url: str) -> dict:
        """Fetch a public page in a hosted browser (approval-gated live)."""
        import httpx

        resp = httpx.post(
            f"{self.base_url}/fetch", headers=self._headers(),
            json={"url": url}, timeout=30.0,
        )
        resp.raise_for_status()
        return resp.json()


def browserbase_from_env(env=None, gateway_map=None) -> Browser | None:
    env = os.environ if env is None else env
    base = _gw_base("browserbase", gateway_map)
    if base:
        return Browserbase(base_url=base)
    key = (env.get("BROWSERBASE_API_KEY") or "").strip()
    if not key:
        return None
    return Browserbase(api_key=key)


class SpeechToText:
    """Interface for optional server-side transcription (Vocal Bridge)."""

    def transcribe(self, audio: bytes) -> str:
        raise NotImplementedError

    def status(self) -> dict:
        raise NotImplementedError

    def request_call_token(self) -> dict:
        raise NotImplementedError


class FakeVocalBridge(SpeechToText):
    via_gateway = False

    def transcribe(self, audio: bytes) -> str:
        return ""

    def status(self) -> dict:
        return {"status": "ok", "via_gateway": False}

    def request_call_token(self) -> dict:
        return {"token": "fake-token", "status": "ok"}


class VocalBridge(SpeechToText):
    """Live Vocal Bridge adapter (VOCAL_BRIDGE_API_KEY). Tests: never.

    Status only plus a start-call token request (behind a button).
    Gateway mode (``base_url`` set): paths appended, no auth header.
    """

    BASE_URL = "https://api.vocalbridge.io/v1/transcribe"

    def __init__(self, api_key: str = "", base_url: str | None = None):
        self.via_gateway = bool(base_url)
        if base_url:
            self.api_key = ""
            self.base_url = base_url.rstrip("/")
        else:
            if not api_key:
                raise RuntimeError("VOCAL_BRIDGE_API_KEY is required for the Vocal Bridge adapter")
            self.api_key = api_key
            self.base_url = "https://api.vocalbridge.io/v1"

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}

    def status(self) -> dict:
        import httpx

        resp = httpx.get(f"{self.base_url}/status", headers=self._headers(),
                         timeout=20.0)
        resp.raise_for_status()
        return resp.json()

    def request_call_token(self) -> dict:
        import httpx

        resp = httpx.post(f"{self.base_url}/calls/token", headers=self._headers(),
                          json={}, timeout=20.0)
        resp.raise_for_status()
        return resp.json()

    def transcribe(self, audio: bytes) -> str:
        import httpx

        resp = httpx.post(
            f"{self.base_url}/transcribe",
            headers=self._headers(),
            files={"audio": ("dictation.wav", audio)}, timeout=60.0,
        )
        resp.raise_for_status()
        return resp.json().get("text", "")


def vocal_bridge_from_env(env=None, gateway_map=None) -> SpeechToText | None:
    if ember_only():
        return None
    env = os.environ if env is None else env
    base = _gw_base("vocal-bridge", gateway_map)
    if base:
        return VocalBridge(base_url=base)
    key = (env.get("VOCAL_BRIDGE_API_KEY") or "").strip()
    if not key:
        return None
    return VocalBridge(api_key=key)


# --- AgentMail: inboxes + messages (sending stays approval-gated) -------------

# --- Hugging Face Whisper (dictation + audio attachments, gateway only) -----

class WhisperUnavailable(Exception):
    """The huggingface gateway connector is not discovered."""


class FakeWhisper:
    """Offline fake: returns fixed text. Tests only; never hits network."""

    via_gateway = False

    def __init__(self, text: str = "hello from whisper"):
        self.text = text
        self.calls: list = []

    def transcribe(self, audio: bytes, content_type: str = "audio/webm") -> str:
        self.calls.append((bytes(audio), content_type))
        return self.text


WHISPER_MODEL_PATH = "/models/openai/whisper-large-v3-turbo"
WHISPER_ROUTER_PATH = "/hf-inference/models/openai/whisper-large-v3-turbo"


class HuggingFaceWhisper:
    """Whisper transcription via the Fly gateway connector ``huggingface``.

    POST {base}/models/openai/whisper-large-v3-turbo with the raw audio
    bytes and the audio's Content-Type; if that route 403s, retry the
    router form POST {base}/hf-inference/models/openai/whisper-large-v3-turbo.
    No auth header: the gateway injects credentials. Tests fake the
    ``_post`` transport (no live calls).
    """

    via_gateway = True

    def __init__(self, base_url: str):
        self.base_url = base_url.rstrip("/")

    @staticmethod
    def _post(url: str, audio: bytes, content_type: str):
        import httpx

        return httpx.post(url, content=audio,
                          headers={"Content-Type": content_type}, timeout=60.0)

    def transcribe(self, audio: bytes,
                   content_type: str = "audio/webm") -> str:
        if not audio:
            raise ValueError("Audio is empty.")
        resp = self._post(self.base_url + WHISPER_MODEL_PATH, audio, content_type)
        if resp.status_code == 403:
            resp = self._post(self.base_url + WHISPER_ROUTER_PATH, audio,
                              content_type)
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, dict):
            return str(data.get("text") or "")
        return str(data or "")


def huggingface_whisper_from_env(env=None, gateway_map=None) -> HuggingFaceWhisper | None:
    """Gateway connector only; None when the huggingface connector is absent."""
    if ember_only():
        return None
    base = _gw_base("huggingface", gateway_map)
    if not base:
        return None
    return HuggingFaceWhisper(base_url=base)


class AgentMailLimitExceeded(Exception):
    """Raised on 403 limit_exceeded when creating an inbox."""


class AgentMail:
    """AgentMail adapter via the gateway (no auth header) or API key.

    Endpoints (under the gateway base, e.g. .../v1/gateway/agentmail/<id>):
      GET  {base}/v0/inboxes
      POST {base}/v0/inboxes {username, display_name, client_id}
      GET  {base}/v0/inboxes/{inbox_id}/messages?limit=20
      POST {base}/v0/inboxes/{inbox_id}/messages/send {to, subject, text}
      POST {base}/v0/inboxes/{inbox_id}/messages/{message_id}/reply {text}
    """

    def __init__(self, api_key: str = "", base_url: str | None = None):
        self.via_gateway = bool(base_url)
        if base_url:
            self.api_key = ""
            self.base_url = base_url.rstrip("/")
        else:
            if not api_key:
                raise RuntimeError("AGENTMAIL_API_KEY is required for the AgentMail adapter")
            self.api_key = api_key
            # Direct API uses the /v1 root; gateway appends /v0/... itself.
            self.base_url = "https://api.agentmail.to/v1"

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}

    def _url(self, path: str) -> str:
        # Gateway base already ends at the connection root; direct base is /v1.
        # Provider paths are /v0/... in both cases.
        return f"{self.base_url.rstrip('/')}{path}"

    def list_inboxes(self) -> list:
        import httpx

        resp = httpx.get(self._url("/v0/inboxes"), headers=self._headers(),
                         timeout=20.0)
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, dict):
            return data.get("inboxes", data.get("items", data.get("data", [])))
        return data if isinstance(data, list) else []

    def create_inbox(self, username: str, display_name: str, client_id: str) -> dict:
        import httpx

        resp = httpx.post(
            self._url("/v0/inboxes"), headers=self._headers(),
            json={"username": username, "display_name": display_name,
                  "client_id": client_id},
            timeout=20.0,
        )
        if resp.status_code == 403:
            try:
                payload = resp.json()
            except Exception:
                payload = {}
            code = str((payload or {}).get("code") or "")
            msg = str((payload or {}).get("message") or "")
            if "limit" in (code + " " + msg).lower() or "limit_exceeded" in (code + msg):
                raise AgentMailLimitExceeded("Inbox limit reached on your AgentMail plan")
            resp.raise_for_status()
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, dict):
            return data.get("inbox", data)
        return {"email": str(data)}

    def list_messages(self, inbox_id: str, limit: int = 20) -> list:
        import httpx

        resp = httpx.get(
            self._url(f"/v0/inboxes/{inbox_id}/messages"),
            headers=self._headers(), params={"limit": int(limit)}, timeout=20.0,
        )
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, dict):
            return data.get("messages", data.get("items", data.get("data", [])))
        return data if isinstance(data, list) else []

    def get_message(self, inbox_id: str, message_id: str) -> dict:
        """Full message (list results carry only a preview)."""
        import httpx
        from urllib.parse import quote

        resp = httpx.get(
            self._url(f"/v0/inboxes/{inbox_id}/messages/{quote(message_id, safe='')}"),
            headers=self._headers(), timeout=20.0,
        )
        resp.raise_for_status()
        data = resp.json()
        return data if isinstance(data, dict) else {}

    def send_message(self, inbox_id: str, to: str, subject: str, text: str) -> dict:
        import httpx

        resp = httpx.post(
            self._url(f"/v0/inboxes/{inbox_id}/messages/send"),
            headers=self._headers(),
            json={"to": to, "subject": subject, "text": text}, timeout=20.0,
        )
        resp.raise_for_status()
        try:
            return resp.json()
        except Exception:
            return {"status": resp.status_code}

    def reply_message(self, inbox_id: str, message_id: str, text: str) -> dict:
        import httpx

        resp = httpx.post(
            self._url(f"/v0/inboxes/{inbox_id}/messages/{message_id}/reply"),
            headers=self._headers(), json={"text": text}, timeout=20.0,
        )
        resp.raise_for_status()
        try:
            return resp.json()
        except Exception:
            return {"status": resp.status_code}


class FakeAgentMail:
    """In-memory fake for tests: list/create/list/send/reply + limit."""

    via_gateway = False

    def __init__(self, inboxes: list | None = None, limit_exceeded: bool = False):
        self._inboxes = list(inboxes or [
            {"inbox_id": "inbox-fake-1", "email": "little-muse-a1b2@agentmail.to",
             "display_name": "Little Muse"},
            {"inbox_id": "inbox-hearth-1", "email": "hearth-x1@agentmail.to",
             "display_name": "Hearth family"},
        ])
        self._messages: dict[str, list] = {}
        self.sent: list = []
        self.replied: list = []
        self.limit_exceeded = limit_exceeded

    def list_inboxes(self) -> list:
        return list(self._inboxes)

    def create_inbox(self, username: str, display_name: str, client_id: str) -> dict:
        if self.limit_exceeded or len(self._inboxes) >= 3 and not any(
            i.get("client_id") == client_id for i in self._inboxes
        ):
            raise AgentMailLimitExceeded("Inbox limit reached on your AgentMail plan")
        inbox = {"inbox_id": f"inbox-{username}", "email": f"{username}@agentmail.to",
                 "display_name": display_name, "client_id": client_id}
        # Idempotent on client_id
        for i in self._inboxes:
            if i.get("client_id") == client_id:
                return i
        self._inboxes.append(inbox)
        return inbox

    def list_messages(self, inbox_id: str, limit: int = 20) -> list:
        return list(self._messages.get(inbox_id, []))[: int(limit)]

    def add_message(self, inbox_id: str, msg: dict) -> None:
        self._messages.setdefault(inbox_id, []).append(msg)

    def send_message(self, inbox_id: str, to: str, subject: str, text: str) -> dict:
        self.sent.append({"inbox_id": inbox_id, "to": to, "subject": subject, "text": text})
        return {"id": f"msg-{len(self.sent)}", "status": "sent"}

    def reply_message(self, inbox_id: str, message_id: str, text: str) -> dict:
        self.replied.append({"inbox_id": inbox_id, "message_id": message_id, "text": text})
        return {"id": f"reply-{len(self.replied)}", "status": "sent"}


def agentmail_from_env(env=None, gateway_map=None) -> AgentMail | None:
    env = os.environ if env is None else env
    base = _gw_base("agentmail", gateway_map)
    if base:
        return AgentMail(base_url=base)
    key = (env.get("AGENTMAIL_API_KEY") or "").strip()
    if not key:
        return None
    return AgentMail(api_key=key)
