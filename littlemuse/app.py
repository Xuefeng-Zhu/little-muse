"""FastAPI app: static UI + JSON API (M1).

Endpoints under /api are deliberately small. Chat goes through
route() -> agent loop, and every model call goes through EmberClient;
all non-model features (memory, budget) keep working in read-only mode.
"""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Query
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel

from .agent import handle_chat
from .config import Settings, get_settings
from .ember_client import BudgetRefused, EmberClient, Ledger, default_provider
from .memory import MemoryStore, ensure_seed

STATIC_DIR = Path(__file__).parent / "static"


class ChatRequest(BaseModel):
    message: str


class WriteRequest(BaseModel):
    path: str
    content: str


class RememberRequest(BaseModel):
    fact: str


def create_app(settings: Settings | None = None, client: EmberClient | None = None,
               store: MemoryStore | None = None) -> FastAPI:
    settings = settings or get_settings()
    ledger = Ledger(settings.db_path)
    ledger.ensure()
    store = store or MemoryStore(settings.memory_dir)
    ensure_seed(store)
    if client is None:
        client = EmberClient(settings, ledger=ledger, provider=default_provider(settings))
    else:
        client.ledger = ledger

    app = FastAPI(title="Little Muse", version="1.0.0")

    @app.get("/", response_class=HTMLResponse)
    def root():
        index = STATIC_DIR / "index.html"
        if index.is_file():
            return FileResponse(str(index), media_type="text/html")
        return HTMLResponse("<html><body><h1>Little Muse</h1></body></html>")

    @app.get("/api/health")
    def health():
        return {
            "ok": True,
            "model": settings.model,
            "provider": settings.provider,
            "mode": client.mode(),
        }

    @app.post("/api/chat")
    def chat(body: ChatRequest):
        message = (body.message or "").strip()
        if not message:
            return JSONResponse({"error": "Message is empty."}, status_code=400)
        try:
            result = handle_chat(message, client, store)
        except BudgetRefused as exc:
            readonly = exc.reason == "readonly"
            return {
                "content": exc.friendly,
                "cost_usd": 0.0,
                "usage": {},
                "cache_hit_pct": 0.0,
                "mode": "readonly" if readonly else client.mode(),
                "readonly": readonly,
                "intent": "budget",
                "steps": 0,
                "tools_used": [],
            }
        result["readonly"] = False
        return result

    @app.get("/api/memory/files")
    def memory_files():
        return {"files": store.list_files()}

    @app.get("/api/memory/file")
    def memory_file(path: str = Query(...)):
        try:
            return {"path": path, "content": store.read(path)}
        except FileNotFoundError:
            return JSONResponse({"error": "not found"}, status_code=404)
        except ValueError:
            return JSONResponse({"error": "unsafe path"}, status_code=400)

    @app.get("/api/memory/search")
    def memory_search(q: str = Query(...), top_k: int = Query(5, ge=1, le=20)):
        return {"q": q, "results": store.search(q, top_k=top_k)}

    @app.post("/api/memory/write")
    def memory_write(body: WriteRequest):
        try:
            rel = store.write(body.path, body.content)
        except ValueError:
            return JSONResponse({"error": "unsafe path"}, status_code=400)
        return {"path": rel, "bytes": len(body.content.encode("utf-8"))}

    @app.post("/api/memory/remember")
    def memory_remember(body: RememberRequest):
        try:
            rel = store.remember(body.fact)
        except ValueError:
            return JSONResponse({"error": "fact is empty"}, status_code=400)
        return {"path": rel}

    @app.get("/api/budget")
    def budget():
        return client.budget()

    @app.get("/api/ledger")
    def ledger_list(limit: int = Query(50, ge=1, le=500)):
        return {"calls": ledger.recent(limit)}

    @app.post("/api/budget/reset")
    def budget_reset():
        ledger.clear()
        return {"ok": True}

    return app


app = create_app()
