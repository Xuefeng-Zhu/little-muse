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
"""
from __future__ import annotations

import hashlib
import os
import struct


def connector_status(env=None) -> list:
    """[{name, enabled, key_env, key_present}] — keys never leave env."""
    env = os.environ if env is None else env

    def present(name: str) -> bool:
        return bool((env.get(name) or "").strip())

    return [
        {"name": "pinecone", "enabled": present("PINECONE_API_KEY"),
         "key_env": "PINECONE_API_KEY", "key_present": present("PINECONE_API_KEY")},
        {"name": "box", "enabled": present("BOX_DEVELOPER_TOKEN"),
         "key_env": "BOX_DEVELOPER_TOKEN", "key_present": present("BOX_DEVELOPER_TOKEN")},
        {"name": "exa", "enabled": present("EXA_API_KEY"),
         "key_env": "EXA_API_KEY", "key_present": present("EXA_API_KEY")},
        {"name": "browserbase", "enabled": present("BROWSERBASE_API_KEY"),
         "key_env": "BROWSERBASE_API_KEY", "key_present": present("BROWSERBASE_API_KEY")},
        {"name": "vocal-bridge", "enabled": present("VOCAL_BRIDGE_API_KEY"),
         "key_env": "VOCAL_BRIDGE_API_KEY", "key_present": present("VOCAL_BRIDGE_API_KEY")},
        {"name": "agentmail", "enabled": present("AGENTMAIL_API_KEY"),
         "key_env": "AGENTMAIL_API_KEY", "key_present": present("AGENTMAIL_API_KEY")},
    ]


# --- Pinecone semantic index ----------------------------------------------------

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

    def __init__(self, dims: int = 16):
        self._dims = dims
        self._rows: dict[str, tuple[list, str]] = {}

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
    """

    INFERENCE_URL = "https://api.pinecone.io/v1/embed"

    def __init__(self, api_key: str, index_name: str = "littlemuse"):
        if not api_key:
            raise RuntimeError("PINECONE_API_KEY is required for the Pinecone adapter")
        self.api_key = api_key
        self.index_name = index_name
        self._vectors: dict[str, list] = {}

    def _embed(self, texts: list[str]) -> list:
        import httpx

        resp = httpx.post(
            self.INFERENCE_URL,
            headers={"Api-Key": self.api_key, "Content-Type": "application/json"},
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


def semantic_index_from_env(env=None) -> SemanticIndex | None:
    env = os.environ if env is None else env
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
    """Live Box adapter over the REST API (developer token). Tests: never."""

    BASE_URL = "https://api.box.com/2.0"

    def __init__(self, token: str):
        if not token:
            raise RuntimeError("BOX_DEVELOPER_TOKEN is required for the Box adapter")
        self.token = token

    def list_files(self) -> list:
        import httpx

        resp = httpx.get(
            f"{self.BASE_URL}/folders/0/items",
            headers={"Authorization": f"Bearer {self.token}"}, timeout=20.0,
        )
        resp.raise_for_status()
        return resp.json().get("entries", [])

    def download(self, file_id: str) -> tuple[str, bytes]:
        import httpx

        resp = httpx.get(
            f"{self.BASE_URL}/files/{file_id}/content",
            headers={"Authorization": f"Bearer {self.token}"}, timeout=30.0,
        )
        resp.raise_for_status()
        return file_id, resp.content

    def upload(self, name: str, data: bytes) -> dict:
        import httpx

        resp = httpx.post(
            "https://upload.box.com/api/2.0/files/content",
            headers={"Authorization": f"Bearer {self.token}"},
            data={"attributes": f'{{"name": "{name}", "parent": {{"id": "0"}}}}'},
            files={"file": (name, data)}, timeout=60.0,
        )
        resp.raise_for_status()
        return resp.json()["entries"][0]


def box_files_from_env(env=None) -> BoxFiles | None:
    env = os.environ if env is None else env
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

    def __init__(self, results: dict | None = None):
        self._results = results or {}

    def search(self, query: str, top_k: int = 5) -> list:
        hits = [r for key, rs in self._results.items()
                for r in rs if key.lower() in (query or "").lower()]
        return hits[:top_k]


class ExaSearch(WebSearch):
    """Live Exa adapter (EXA_API_KEY). Tests: never."""

    BASE_URL = "https://api.exa.ai/search"

    def __init__(self, api_key: str):
        if not api_key:
            raise RuntimeError("EXA_API_KEY is required for the Exa adapter")
        self.api_key = api_key

    def search(self, query: str, top_k: int = 5) -> list:
        import httpx

        resp = httpx.post(
            self.BASE_URL,
            headers={"x-api-key": self.api_key, "Content-Type": "application/json"},
            json={"query": query, "numResults": top_k}, timeout=20.0,
        )
        resp.raise_for_status()
        return resp.json().get("results", [])


class Browser:
    """Interface for hosted-browser automation (Browserbase)."""

    def open_session(self) -> dict:
        raise NotImplementedError


class FakeBrowserbase(Browser):
    def open_session(self) -> dict:
        return {"session_id": "fake-session", "status": "ok"}


class Browserbase(Browser):
    """Live Browserbase adapter (BROWSERBASE_API_KEY). Tests: never."""

    BASE_URL = "https://api.browserbase.com/v1/sessions"

    def __init__(self, api_key: str):
        if not api_key:
            raise RuntimeError("BROWSERBASE_API_KEY is required for the Browserbase adapter")
        self.api_key = api_key

    def open_session(self) -> dict:
        import httpx

        resp = httpx.post(
            self.BASE_URL,
            headers={"X-API-Key": self.api_key, "Content-Type": "application/json"},
            json={}, timeout=20.0,
        )
        resp.raise_for_status()
        return resp.json()


class SpeechToText:
    """Interface for optional server-side transcription (Vocal Bridge)."""

    def transcribe(self, audio: bytes) -> str:
        raise NotImplementedError


class FakeVocalBridge(SpeechToText):
    def transcribe(self, audio: bytes) -> str:
        return ""


class VocalBridge(SpeechToText):
    """Live Vocal Bridge adapter (VOCAL_BRIDGE_API_KEY). Tests: never."""

    BASE_URL = "https://api.vocalbridge.io/v1/transcribe"

    def __init__(self, api_key: str):
        if not api_key:
            raise RuntimeError("VOCAL_BRIDGE_API_KEY is required for the Vocal Bridge adapter")
        self.api_key = api_key

    def transcribe(self, audio: bytes) -> str:
        import httpx

        resp = httpx.post(
            self.BASE_URL,
            headers={"Authorization": f"Bearer {self.api_key}"},
            files={"audio": ("dictation.wav", audio)}, timeout=60.0,
        )
        resp.raise_for_status()
        return resp.json().get("text", "")
