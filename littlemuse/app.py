"""FastAPI app: static UI + JSON API (M1 + M2).

Endpoints under /api are deliberately small. Chat goes through
route() -> agent loop, and every model call goes through EmberClient;
all non-model features (memory, budget) keep working in read-only mode.
M2 adds persisted chats (+SSE streaming), reminders/tasks/automations,
the inbox + approvals gate, and the timeline with checkpoints/undo.
"""
from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI, Query
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel

from .agent import handle_chat, run_turn_stream
from .approvals import ApprovalStore
from .chats import ChatStore, maybe_summarize
from .config import Settings, get_settings
from .ember_client import (
    BudgetRefused, EmberClient, Ledger, default_provider, estimate_cost,
    estimate_tokens,
)
from .mailer import mailer_from_env
from .memory import MemoryStore, ensure_seed
from .router import route
from .scheduler import SchedulerStore, SchedulerTicker
from .timeline import TimelineStore, UndoUnavailable

STATIC_DIR = Path(__file__).parent / "static"


class ChatRequest(BaseModel):
    message: str


class WriteRequest(BaseModel):
    path: str
    content: str


class RememberRequest(BaseModel):
    fact: str


class CreateChatRequest(BaseModel):
    name: str = "Untitled chat"


class RenameChatRequest(BaseModel):
    name: str


class ScheduleRequest(BaseModel):
    kind: str
    title: str
    body: str = ""
    schedule_kind: str = "once"
    run_at: str | None = None
    time_of_day: str | None = None
    weekday: int | None = None
    cron: str | None = None


class ProposeRequest(BaseModel):
    kind: str
    title: str
    payload: dict = {}


class EditApprovalRequest(BaseModel):
    payload: dict | None = None
    title: str | None = None


def _sse(payload: dict) -> str:
    return "data: " + json.dumps(payload) + "\n\n"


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

    chats = ChatStore(settings.db_path)
    scheduler = SchedulerStore(settings.db_path)
    approvals = ApprovalStore(settings.db_path)
    approvals.ensure()
    timeline = TimelineStore(settings.db_path, settings.data_dir, settings.memory_dir)
    mailer = mailer_from_env()
    main_chat = chats.ensure_main()

    # -- scheduler delivery (automations run under the "automation" bucket) --
    def run_automation(item: dict) -> str:
        prompt = item.get("body") or item.get("title") or ""
        cap = settings.automation_per_run_cap
        est = estimate_cost(estimate_tokens(prompt), 512)
        if est > cap:
            note = (
                f"Automation '{item['title']}' skipped: per-run cap "
                f"${cap:.4f} (estimate ${est:.4f})."
            )
            timeline.log("automation", note, item["id"])
            return note
        try:
            result = handle_chat(
                prompt, client, store, scheduler=scheduler,
                approvals=approvals, bucket="automation",
            )
        except BudgetRefused as exc:
            note = f"Automation '{item['title']}' refused: {exc.friendly}"
            timeline.log("automation", note, item["id"])
            return note
        note = (
            f"Ran automation '{item['title']}': "
            f"{(result.get('content') or '')[:200]}"
        )
        timeline.log("automation", note, item["id"])
        return note

    def deliver(item: dict, late: bool) -> str:
        if item["kind"] == "automation":
            return run_automation(item)
        note = f"{item['kind']} due: {item['title']}"
        if late:
            note += " (delivered late — missed while the app was off)"
        timeline.log("delivery", note, item["id"])
        return note

    # Startup catch-up: record late deliveries for anything missed while off.
    scheduler.fire_due(deliver)

    ticker = SchedulerTicker(scheduler, deliver, settings.scheduler_interval_seconds)

    app = FastAPI(title="Little Muse", version="2.0.0")
    app.state.chats = chats
    app.state.scheduler = scheduler
    app.state.approvals = approvals
    app.state.timeline = timeline
    app.state.mailer = mailer
    app.state.deliver = deliver
    app.state.run_automation = run_automation
    app.state.main_chat = main_chat

    @app.on_event("startup")
    def _startup():
        ticker.start()

    @app.on_event("shutdown")
    def _shutdown():
        ticker.stop()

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

    def _chat_result(chat_id: int, message: str, result: dict) -> dict:
        chats.add_message(chat_id, "assistant", result.get("content", ""))
        timeline.log(
            "chat",
            f"Chat in '{(chats.get(chat_id) or {}).get('name', chat_id)}': "
            f"{message[:80]} — {result.get('content', '')[:120]}",
            chat_id,
        )
        for tool_name in result.get("tools_used") or []:
            timeline.log("tool", f"Tool {tool_name} in chat #{chat_id}", chat_id)
        try:
            summary = maybe_summarize(
                chats, chat_id, client,
                threshold=settings.summary_threshold_tokens,
                keep_recent=settings.summary_keep_recent,
            )
        except BudgetRefused:
            summary = None  # summary is background work; never block the reply
        if summary:
            timeline.log("summary", f"Chat #{chat_id} summarized: {summary[:200]}", chat_id)
        return result

    @app.post("/api/chat")
    def chat(body: ChatRequest):
        message = (body.message or "").strip()
        if not message:
            return JSONResponse({"error": "Message is empty."}, status_code=400)
        try:
            result = handle_chat(
                message, client, store, scheduler=scheduler, approvals=approvals
            )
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
        timeline.log("chat", f"Chat: {message[:80]}", None)
        return result

    # -- chats ---------------------------------------------------------------
    @app.get("/api/chats")
    def list_chats(include_archived: bool = False):
        return {"chats": chats.list_chats(include_archived=include_archived)}

    @app.post("/api/chats")
    def create_chat(body: CreateChatRequest):
        return chats.create_chat(body.name)

    @app.get("/api/chats/{chat_id}")
    def get_chat(chat_id: int):
        chat = chats.get(chat_id)
        if chat is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        return {"chat": chat, "messages": chats.messages(chat_id)}

    @app.post("/api/chats/{chat_id}/rename")
    def rename_chat(chat_id: int, body: RenameChatRequest):
        try:
            chat = chats.rename(chat_id, body.name)
        except ValueError:
            return JSONResponse({"error": "chat name is empty"}, status_code=400)
        if chat is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        return chat

    @app.post("/api/chats/{chat_id}/archive")
    def archive_chat(chat_id: int):
        chat = chats.set_archived(chat_id, True)
        if chat is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        return chat

    @app.post("/api/chats/{chat_id}/unarchive")
    def unarchive_chat(chat_id: int):
        chat = chats.set_archived(chat_id, False)
        if chat is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        return chat

    @app.post("/api/chats/{chat_id}/messages")
    def post_chat_message(chat_id: int, body: ChatRequest):
        message = (body.message or "").strip()
        if not message:
            return JSONResponse({"error": "Message is empty."}, status_code=400)
        if chats.get(chat_id) is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        history = chats.history(chat_id)
        chats.add_message(chat_id, "user", message)
        try:
            result = handle_chat(
                message, client, store, history=history,
                scheduler=scheduler, approvals=approvals,
            )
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
        return _chat_result(chat_id, message, result)

    @app.post("/api/chats/{chat_id}/stream")
    def post_chat_stream(chat_id: int, body: ChatRequest):
        message = (body.message or "").strip()
        if chats.get(chat_id) is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        history = chats.history(chat_id)
        chats.add_message(chat_id, "user", message)

        def gen():
            try:
                decision = route(message, client)
            except BudgetRefused as exc:
                yield _sse({"type": "error", "message": exc.friendly,
                            "readonly": exc.reason == "readonly"})
                return
            result = None
            try:
                stream = run_turn_stream(
                    message, client, store, decision=decision, history=history,
                    scheduler=scheduler, approvals=approvals,
                )
                while True:
                    try:
                        delta = next(stream)
                    except StopIteration as stop:
                        result = stop.value
                        break
                    yield _sse({"type": "delta", "text": delta})
            except BudgetRefused as exc:
                yield _sse({"type": "error", "message": exc.friendly,
                            "readonly": exc.reason == "readonly"})
                return
            result["intent"] = decision["intent"]
            result["readonly"] = False
            _chat_result(chat_id, message, result)
            yield _sse({"type": "done", "result": result})

        return StreamingResponse(gen(), media_type="text/event-stream")

    # -- reminders / tasks / automations -------------------------------------
    @app.post("/api/schedule")
    def create_schedule_item(body: ScheduleRequest):
        try:
            item = scheduler.create(
                body.kind, title=body.title, body=body.body,
                schedule_kind=body.schedule_kind, run_at=body.run_at,
                time_of_day=body.time_of_day, weekday=body.weekday, cron=body.cron,
            )
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log(
            "schedule",
            f"Created {item['kind']} #{item['id']}: {item['title']}",
            item["id"],
        )
        return item

    @app.get("/api/schedule")
    def list_schedule_items(kind: str | None = None, status: str | None = None):
        return {"items": scheduler.list_items(kind=kind, status=status)}

    @app.get("/api/reminders")
    def list_reminders():
        return {
            "reminders": scheduler.list_items(kind="reminder"),
            "deliveries": scheduler.recent_deliveries(),
        }

    @app.post("/api/schedule/{item_id}/cancel")
    def cancel_schedule_item(item_id: int):
        item = scheduler.cancel(item_id)
        if item is None:
            return JSONResponse({"error": "no active item with that id"}, status_code=404)
        timeline.log(
            "schedule", f"Cancelled {item['kind']} #{item['id']}: {item['title']}", item["id"]
        )
        return item

    @app.post("/api/schedule/tick")
    def tick_schedule():
        deliveries = scheduler.fire_due(deliver)
        return {"deliveries": deliveries}

    # -- inbox + approvals -----------------------------------------------------
    @app.get("/api/inbox")
    def inbox():
        return {
            "emails": approvals.list_emails(),
            "outbox": approvals.list_outbox(),
            "approvals": approvals.list_approvals(),
        }

    @app.get("/api/approvals")
    def list_approvals(status: str | None = None):
        return {"approvals": approvals.list_approvals(status=status)}

    @app.post("/api/approvals")
    def propose_approval(body: ProposeRequest):
        try:
            approval = approvals.propose(body.kind, body.title, body.payload)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log(
            "approval",
            f"Proposed {approval['kind']} #{approval['id']}: {approval['title']}",
            approval["id"],
        )
        return approval

    @app.post("/api/approvals/{approval_id}/edit")
    def edit_approval(approval_id: int, body: EditApprovalRequest):
        try:
            approval = approvals.edit(approval_id, payload=body.payload, title=body.title)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        if approval is None:
            return JSONResponse({"error": "approval not found"}, status_code=404)
        timeline.log("approval", f"Edited approval #{approval_id}", approval_id)
        return approval

    @app.post("/api/approvals/{approval_id}/approve")
    def approve(approval_id: int):
        approval = approvals.get(approval_id)
        if approval is None:
            return JSONResponse({"error": "approval not found"}, status_code=404)
        if approval["status"] != "pending":
            return JSONResponse({"error": f"already {approval['status']}"}, status_code=400)
        # Snapshot before the approved write so Undo can restore pre-state.
        checkpoint = timeline.checkpoint(f"before approval #{approval_id}")
        try:
            receipt = approvals.execute(approval, scheduler, store, mailer)
        except Exception as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        done = approvals.decide(approval_id, "executed", receipt)
        timeline.log(
            "approval",
            f"Approved {done['kind']} #{approval_id} ({receipt}); "
            f"checkpoint #{checkpoint['id']}",
            approval_id,
        )
        return {"approval": done, "checkpoint": checkpoint, "receipt": receipt}

    @app.post("/api/approvals/{approval_id}/decline")
    def decline(approval_id: int):
        try:
            approval = approvals.decide(approval_id, "declined", "declined by user")
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        if approval is None:
            return JSONResponse({"error": "approval not found"}, status_code=404)
        timeline.log("approval", f"Declined {approval['kind']} #{approval_id}", approval_id)
        return approval

    # -- timeline + undo -------------------------------------------------------
    @app.get("/api/timeline")
    def get_timeline(limit: int = Query(100, ge=1, le=500)):
        return {"events": timeline.list_events(limit), "checkpoint": timeline.latest_checkpoint()}

    @app.post("/api/timeline/checkpoint")
    def make_checkpoint():
        checkpoint = timeline.checkpoint("manual")
        timeline.log("checkpoint", f"Manual checkpoint #{checkpoint['id']}", checkpoint["id"])
        return checkpoint

    @app.post("/api/timeline/undo")
    def undo():
        try:
            restored = timeline.undo(settings.undo_window_seconds)
        except UndoUnavailable as exc:
            return JSONResponse({"error": exc.friendly, "reason": exc.reason}, status_code=409)
        timeline.log("undo", f"Restored checkpoint #{restored['id']} ({restored['label']})",
                     restored["id"])
        return {"restored": restored}

    # -- memory (M1) ----------------------------------------------------------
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

    # -- budget (M1) ------------------------------------------------------------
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
