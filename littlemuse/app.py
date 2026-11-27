"""FastAPI app: static UI + JSON API (M1 + M2).

Endpoints under /api are deliberately small. Chat goes through
route() -> agent loop, and every model call goes through EmberClient;
all non-model features (memory, budget) keep working in read-only mode.
M2 adds persisted chats (+SSE streaming), reminders/tasks/automations,
the inbox + approvals gate, and the timeline with checkpoints/undo.
"""
from __future__ import annotations

import contextlib
import json
import threading
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel

from .agent import handle_chat, run_turn_stream
from .avatar import AVATAR_FRAMES, CHARACTERS, AvatarStore
from .approvals import ApprovalStore
from .browse import BrowseManager
from .user_settings import UserSettingsStore
from .artifacts import ArtifactStore, generate_outline
from .briefing import BriefingStore
from .chats import ChatStore, maybe_summarize
from .config import Settings, get_settings
from . import gateway
from .connectors import (
    agentmail_from_env, box_files_from_env, browserbase_from_env,
    connector_status, ember_only, semantic_index_from_env, vocal_bridge_from_env,
)
from .consolidation import (
    CONSOLIDATION_TITLE, ensure_consolidation_schedule, run_consolidation,
)
from .ember_client import (
    BudgetRefused, EmberClient, Ledger, default_provider, describe_provider,
    estimate_cost, estimate_tokens,
)
from .feed import FeedStore, exa_search_from_env, get_or_generate_feed
from .file_library import FileLibrary
from .goals import GOAL_CHECKIN_TITLE, GoalsStore, ensure_goal_checkin_automation
from .home import build_home
from .ideas import IdeasStore, suggest_ideas
from .mailer import mailer_from_env
from .memory import MemoryStore, ensure_seed
from .router import route
from .scheduler import SchedulerStore, SchedulerTicker
from .skills import SkillStore
from .timeline import LEGACY_TOOL_VERBS, TimelineStore, UndoUnavailable

_TOOL_VERBS_RICH = dict(LEGACY_TOOL_VERBS)


def _human_tool_summary(name: str, args: dict | None, message: str) -> str:
    """One-line human summary of a tool call, for activity rows.

    Never leaks tool names, call ids, or memory paths — only a plain
    sentence like ``Looked up Mia in memory``.
    """
    name = (name or "").strip()
    args = args or {}

    def arg(key: str, cap: int = 48) -> str:
        val = str(args.get(key) or "").strip()
        val = " ".join(val.split())
        return val[:cap] + ("…" if len(val) > cap else "")

    if name == "memory_search":
        q = arg("query") or " ".join(str(message or "").split())[:48]
        return f"Looked up {q} in memory" if q else "Looked in memory"
    if name == "file_search":
        q = arg("query") or " ".join(str(message or "").split())[:48]
        return f"Searched your files for {q}" if q else "Searched your files"
    if name == "remember_fact":
        return "Saved to memory"
    if name == "memory_write":
        return "Saved to memory"
    if name == "reminder_create":
        title = arg("title", 50)
        return f"Set a reminder: {title}" if title else "Set a reminder"
    if name == "task_create":
        title = arg("title", 50)
        return f"Set a task: {title}" if title else "Set a task"
    if name == "automation_create":
        title = arg("title", 50)
        return f"Set up an automation: {title}" if title else "Set up an automation"
    if name == "goal_update":
        return "Updated a goal"
    return _TOOL_VERBS_RICH.get(name, "Did a task")

STATIC_DIR = Path(__file__).parent / "static"
WEB_DIR = Path(__file__).parent / "web"


class ChatRequest(BaseModel):
    message: str = ""
    image: str | None = None  # data URI; downscaled before the model call
    context: str | None = None  # extracted attachment text, this turn only


class AttachmentRequest(BaseModel):
    name: str = ""
    data: str = ""  # data URI or base64 file bytes


class VoiceTokenRequest(BaseModel):
    participant_name: str = "User"


class VoiceTurnRequest(BaseModel):
    chat_id: int
    text: str


class VoiceCallRequest(BaseModel):
    chat_id: int
    started_at: float
    duration_sec: float = 0.0
    cost_usd: float = 0.0
    captions: list = []


class AvatarUpdateRequest(BaseModel):
    kind: str | None = None
    character: str | None = None
    color: str | None = None
    name: str | None = None


class SkillRequest(BaseModel):
    content: str


class ArtifactRequest(BaseModel):
    title: str = ""
    kind: str = "pdf"
    prompt: str = ""


class ShareRequest(BaseModel):
    public: bool = True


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


class IdeaRequest(BaseModel):
    title: str = ""
    body: str = ""
    kind: str = "reminder"
    payload: dict = {}


class GoalRequest(BaseModel):
    title: str = ""
    description: str = ""
    progress: int = 0


class BrowseStartRequest(BaseModel):
    goal: str = ""
    start_url: str | None = None


class UserSettingsRequest(BaseModel):
    browse_enabled: bool | None = None
    approval_policy: dict | None = None
    agentmail_inbox_id: str | None = None
    dictation_engine: str | None = None


class MilestoneRequest(BaseModel):
    title: str = ""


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
        if (settings.provider or "auto") in ("auto", "gateway"):
            # Discover the Fly gateway before choosing the provider; off-Sprite
            # this returns {} quickly and auto falls back to key or mock.
            gateway.get_gateway_map()
        client = EmberClient(settings, ledger=ledger, provider=default_provider(settings))
    else:
        client.ledger = ledger

    chats = ChatStore(settings.db_path)
    scheduler = SchedulerStore(settings.db_path)
    approvals = ApprovalStore(settings.db_path)
    approvals.ensure()
    timeline = TimelineStore(settings.db_path, settings.data_dir, settings.memory_dir)
    mailer = mailer_from_env()
    skills = SkillStore(settings.skills_dir)
    skills.ensure_seed()
    file_library = FileLibrary(
        settings.db_path, semantic_index=semantic_index_from_env()
    )
    file_library.ensure()
    artifacts = ArtifactStore(settings.db_path, settings.artifacts_dir)
    artifacts.ensure()
    goals = GoalsStore(settings.db_path)
    goals.ensure()
    ideas_store = IdeasStore(settings.db_path)
    ideas_store.ensure()
    feed_store = FeedStore(settings.db_path)
    feed_store.ensure()
    briefings = BriefingStore(settings.db_path)
    briefings.ensure()
    avatar_store = AvatarStore(settings.db_path, settings.data_dir)
    avatar_store.ensure()
    user_settings = UserSettingsStore(settings.data_dir)
    from .voice import VoiceStore

    voice_store = VoiceStore(settings.db_path)
    voice_store.ensure()
    browse = BrowseManager(gateway_map_fn=lambda: gateway.peek(), client=client)
    main_chat = chats.ensure_main()

    # In-flight work registry for the header status line: an active chat
    # stream or a running background job (automation/consolidation) counts;
    # merely scheduled items (reminders that exist but are not running) do not.
    inflight = {"lock": threading.Lock(), "streams": 0, "background": 0}

    @contextlib.contextmanager
    def inflight_span(kind: str):
        with inflight["lock"]:
            inflight[kind] = inflight.get(kind, 0) + 1
        try:
            yield
        finally:
            with inflight["lock"]:
                inflight[kind] = max(0, inflight.get(kind, 0) - 1)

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
                skills=skills, file_library=file_library, artifacts=artifacts,
                goals=goals, avatar_store=avatar_store,
                browse=browse, user_settings=user_settings,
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

    def run_consolidation_job(item: dict) -> str:
        outcome = run_consolidation(client, store, approvals)
        if outcome.get("error"):
            note = f"Memory consolidation refused: {outcome['error']}"
        elif outcome["approval_ids"]:
            note = (
                f"Memory consolidation proposed {len(outcome['approval_ids'])} edit(s) "
                f"as approvals #{outcome['approval_ids']} (nothing applied yet)"
            )
        else:
            note = "Memory consolidation: no edits proposed for today."
        timeline.log("consolidation", note, item["id"])
        return note

    def run_goal_checkin_job(item: dict) -> str:
        note = goals.check_in_text()
        timeline.log("goal", note.replace("\n", " ")[:500], item["id"])
        return note

    AGENTMAIL_POLL_TITLE = "AgentMail poll"

    def poll_agentmail() -> int:
        """Fetch new AgentMail messages into the inbox store.

        Returns count of newly stored messages. Zero cost (no model call)."""
        cfg = user_settings.get()
        inbox_id = cfg.get("agentmail_inbox_id")
        if not inbox_id:
            return 0
        adapter = agentmail_from_env()
        if adapter is None:
            return 0
        try:
            messages = adapter.list_messages(str(inbox_id), limit=20)
        except Exception:
            return 0
        added = 0
        for m in messages or []:
            if not isinstance(m, dict):
                continue
            mid = str(m.get("id") or m.get("message_id") or m.get("messageId") or "")
            from_addr = m.get("from") or m.get("from_addr") or m.get("sender") or ""
            from_addr = from_addr if isinstance(from_addr, str) else str(from_addr)
            subj = str(m.get("subject") or "(no subject)")
            body = m.get("body") or m.get("text") or m.get("extracted_text") or ""
            if not body and mid and hasattr(adapter, "get_message"):
                try:
                    full = adapter.get_message(str(inbox_id), mid)
                    body = full.get("extracted_text") or full.get("text") or full.get("preview") or ""
                except Exception:
                    body = ""
            body = body or m.get("preview") or m.get("snippet") or ""
            body = body if isinstance(body, str) else str(body)
            ts = m.get("ts") or m.get("timestamp") or m.get("date")
            ts_f = None
            if isinstance(ts, (int, float)):
                ts_f = float(ts)
            elif isinstance(ts, str):
                try:
                    ts_f = float(ts)
                except ValueError:
                    ts_f = None
            stored = approvals.add_agentmail_message(
                agentmail_id=mid, from_addr=from_addr or "unknown@agentmail.to",
                subject=subj, body=body, ts=ts_f,
            )
            if stored is not None:
                added += 1
        if added:
            timeline.log("agentmail", f"Imported {added} new AgentMail message(s)", None)
        return added

    def ensure_agentmail_poll_schedule() -> None:
        try:
            existing = scheduler.list_items(status="active")
            if any(i.get("title") == AGENTMAIL_POLL_TITLE for i in existing):
                return
            scheduler.create(
                "automation", title=AGENTMAIL_POLL_TITLE,
                body="Poll the AgentMail inbox.",
                schedule_kind="cron", cron="*/2 * * * *",
            )
        except Exception:
            pass

    def deliver(item: dict, late: bool) -> str:
        with inflight_span("background"):
            if item["kind"] == "automation":
                if item.get("title") == CONSOLIDATION_TITLE:
                    return run_consolidation_job(item)
                if item.get("title") == GOAL_CHECKIN_TITLE:
                    return run_goal_checkin_job(item)
                if item.get("title") == AGENTMAIL_POLL_TITLE:
                    added = poll_agentmail()
                    return f"AgentMail poll: {added} new message(s)."
                return run_automation(item)
            note = f"{item['kind']} due: {item['title']}"
            if late:
                note += " (delivered late — missed while the app was off)"
            timeline.log("delivery", note, item["id"])
            return note

    # M4 background jobs: weekly goal check-in + nightly consolidation.
    ensure_goal_checkin_automation(scheduler)
    ensure_consolidation_schedule(
        scheduler, time_of_day=getattr(settings, "consolidation_time_of_day", "23:00")
    )
    ensure_agentmail_poll_schedule()

    # Startup catch-up: record late deliveries for anything missed while off.
    scheduler.fire_due(deliver)

    ticker = SchedulerTicker(scheduler, deliver, settings.scheduler_interval_seconds)

    app = FastAPI(title="Little Muse", version="2.0.0")
    app.state.chats = chats
    app.state.scheduler = scheduler
    app.state.approvals = approvals
    app.state.timeline = timeline
    app.state.mailer = mailer
    app.state.skills = skills
    app.state.file_library = file_library
    app.state.artifacts = artifacts
    app.state.deliver = deliver
    app.state.run_automation = run_automation
    app.state.main_chat = main_chat
    app.state.goals = goals
    app.state.ideas = ideas_store
    app.state.feed = feed_store
    app.state.briefings = briefings
    app.state.avatar_store = avatar_store
    app.state.client = client
    app.state.store = store
    app.state.user_settings = user_settings
    app.state.browse = browse

    @app.on_event("startup")
    def _startup():
        ticker.start()

    @app.on_event("shutdown")
    def _shutdown():
        ticker.stop()

    @app.get("/", response_class=HTMLResponse)
    def root():
        web_index = WEB_DIR / "index.html"
        if web_index.is_file():
            return FileResponse(str(web_index), media_type="text/html")
        return HTMLResponse("<html><body><p>Little Muse frontend missing – run frontend npm run build.</p></body></html>", status_code=503)

    @app.get("/assets/{path:path}")
    def web_asset(path: str):
        assets_dir = (WEB_DIR / "assets").resolve()
        candidate = (assets_dir / path).resolve()
        if assets_dir not in candidate.parents and candidate != assets_dir:
            raise HTTPException(status_code=404, detail="not found")
        if not candidate.is_file():
            raise HTTPException(status_code=404, detail="not found")
        media = {
            ".js": "text/javascript", ".css": "text/css", ".html": "text/html",
            ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg",
            ".svg": "image/svg+xml", ".woff2": "font/woff2", ".map": "application/json",
        }.get(candidate.suffix, "application/octet-stream")
        return FileResponse(str(candidate), media_type=media)

    @app.get("/static/avatar-96.png")
    def avatar_96():
        return FileResponse(str(STATIC_DIR / "avatar-96.png"), media_type="image/png")

    @app.get("/static/avatar-192.png")
    def avatar_192():
        return FileResponse(str(STATIC_DIR / "avatar-192.png"), media_type="image/png")

    @app.get("/static/avatar-512.png")
    def avatar_512():
        return FileResponse(str(STATIC_DIR / "avatar-512.png"), media_type="image/png")

    @app.get("/static/brand/{name}")
    def brand_icon(name: str):
        if name not in {f"icon-{n}.png" for n in (32, 96, 180, 192, 512)}:
            raise HTTPException(status_code=404, detail="not found")
        return FileResponse(str(STATIC_DIR / "brand" / name), media_type="image/png")

    @app.get("/favicon.ico")
    def favicon():
        return FileResponse(str(STATIC_DIR / "brand" / "icon-32.png"), media_type="image/png")

    @app.get("/static/avatars/{frame}")
    def avatar_frame(frame: str):
        allowed = {
            f"{c}-{f}-{w}.webp"
            for c in CHARACTERS for f in AVATAR_FRAMES for w in (128, 384)
        }
        name = Path(frame).name
        if name not in allowed:
            raise HTTPException(status_code=404, detail="not found")
        return FileResponse(str(STATIC_DIR / "avatars" / name), media_type="image/webp")

    @app.get("/api/profile/avatar")
    def avatar_get():
        return avatar_store.get()

    @app.put("/api/profile/avatar")
    def avatar_put(body: AvatarUpdateRequest):
        try:
            updated = avatar_store.update(
                character=body.character, color=body.color,
                name=body.name, kind=body.kind,
            )
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log("avatar", f"Avatar updated ({updated['character']}, {updated['name']})", None)
        return updated

    @app.post("/api/profile/avatar/photo")
    async def avatar_photo(file: UploadFile):
        data = await file.read()
        try:
            updated = avatar_store.save_photo(data, file.filename or "")
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log("avatar", "Avatar photo uploaded", None)
        return updated

    @app.get("/api/profile/avatar/photo")
    def avatar_photo_get():
        path = avatar_store.photo_path()
        if path is None or not path.is_file():
            return JSONResponse({"error": "no avatar photo"}, status_code=404)
        media = {".png": "image/png", ".jpg": "image/jpeg",
                 ".webp": "image/webp"}.get(path.suffix, "image/png")
        return FileResponse(str(path), media_type=media)

    @app.get("/api/health")
    def health():
        report = describe_provider(settings)
        return {
            "ok": True,
            "model": settings.model,
            "provider": report["provider"],
            "provider_display": report["display"],
            "gateway_available": report["gateway_available"],
            "mode": client.mode(),
        }

    @app.get("/api/status")
    def agent_status():
        """Header status derived from genuine in-flight work only.

        ``streaming`` (a chat turn in progress) and ``background_running``
        (an automation job executing right now) are the only "running"
        sources; merely scheduled items don't count. Otherwise the app is
        ``idle`` — or reports how many approvals are waiting.
        """
        with inflight["lock"]:
            streaming = inflight.get("streams", 0) > 0
            background = inflight.get("background", 0) > 0
        pending = len(approvals.list_approvals(status="pending"))
        if streaming or background:
            return {
                "status": "running", "text": "Working…",
                "streaming": streaming, "background_running": background,
                "approvals_waiting": pending,
            }
        if pending:
            return {
                "status": "approvals",
                "text": f"{pending} approval" + ("s" if pending != 1 else "") + " waiting",
                "streaming": False, "background_running": False,
                "approvals_waiting": pending,
            }
        return {
            "status": "idle", "text": "Idle",
            "streaming": False, "background_running": False,
            "approvals_waiting": 0,
        }

    def _downscale_image(data_uri: str | None) -> str | None:
        if not data_uri:
            return None
        from .images import downscale_data_uri

        return downscale_data_uri(data_uri)

    def _chat_result(chat_id: int, message: str, result: dict) -> dict:
        chats.add_message(chat_id, "assistant", result.get("content", ""))
        chat_name = (chats.get(chat_id) or {}).get("name") or "chat"
        timeline.log("chat", f"Answered in {chat_name}", chat_id)
        detail = result.get("tools_detail") or [
            {"name": n, "arguments": {}} for n in (result.get("tools_used") or [])
        ]
        for item in detail:
            timeline.log(
                "tool",
                _human_tool_summary(item.get("name", ""), item.get("arguments") or {}, message),
                chat_id,
            )
        try:
            summary = maybe_summarize(
                chats, chat_id, client,
                threshold=settings.summary_threshold_tokens,
                keep_recent=settings.summary_keep_recent,
            )
        except BudgetRefused:
            summary = None  # summary is background work; never block the reply
        if summary:
            timeline.log("summary", "Summarized a chat", chat_id)
        return result

    @app.post("/api/chat")
    def chat(body: ChatRequest):
        message = (body.message or "").strip()
        if not message and not body.image and not body.context:
            return JSONResponse({"error": "Message is empty."}, status_code=400)
        try:
            image_uri = _downscale_image(body.image)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        try:
            with inflight_span("streams"):
                result = handle_chat(
                    message, client, store, scheduler=scheduler, approvals=approvals,
                    skills=skills, file_library=file_library, artifacts=artifacts,
                    image_data_uri=image_uri, goals=goals, avatar_store=avatar_store,
                    browse=browse, user_settings=user_settings,
                    document_context=(body.context or None),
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
        timeline.log("chat", "Answered a question", None)
        for item in result.get("tools_detail") or [
            {"name": n, "arguments": {}} for n in (result.get("tools_used") or [])
        ]:
            timeline.log(
                "tool",
                _human_tool_summary(item.get("name", ""), item.get("arguments") or {}, message),
                None,
            )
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
        limit = 30
        msgs = chats.messages(chat_id, limit=limit)
        first_id = msgs[0]["id"] if msgs else None
        has_more = chats.has_older(chat_id, before=first_id) if first_id is not None else False
        return {"chat": chat, "messages": msgs, "has_more": has_more}

    @app.get("/api/chats/{chat_id}/messages")
    def get_chat_messages(chat_id: int, before: int | None = None, limit: int = 30):
        if chats.get(chat_id) is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        n = max(1, min(int(limit or 30), 100))
        msgs = chats.messages(chat_id, before=before, limit=n)
        first_id = msgs[0]["id"] if msgs else before
        has_more = chats.has_older(chat_id, before=first_id) if first_id is not None else False
        return {"messages": msgs, "has_more": has_more}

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
        if not message and not body.image and not body.context:
            return JSONResponse({"error": "Message is empty."}, status_code=400)
        if chats.get(chat_id) is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        history = chats.history(chat_id)
        chats.add_message(chat_id, "user", message)
        try:
            image_uri = _downscale_image(body.image)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        try:
            with inflight_span("streams"):
                result = handle_chat(
                    message, client, store, history=history,
                    scheduler=scheduler, approvals=approvals,
                    skills=skills, file_library=file_library, artifacts=artifacts,
                    image_data_uri=image_uri, goals=goals, avatar_store=avatar_store,
                    browse=browse, user_settings=user_settings,
                    document_context=(body.context or None),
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
        try:
            image_uri = _downscale_image(body.image)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)

        def _stream_gen():
            # Manually guard inflight so the counter is released BEFORE the
            # terminal done/error SSE chunk is yielded. This makes
            # /api/status flip to idle within the same tick as the client
            # sees the turn end, including on error and on client disconnect.
            released = False

            def _release():
                nonlocal released
                if released:
                    return
                released = True
                with inflight["lock"]:
                    if inflight.get("streams", 0) > 0:
                        inflight["streams"] -= 1
                    try:
                        # keep inflight registered for status
                        inflight["streams"] = max(0, inflight["streams"])
                    except Exception:
                        pass

            with inflight["lock"]:
                inflight["streams"] = inflight.get("streams", 0) + 1
            try:
                yield from _gen(chat_id, message, history, image_uri, _release, body.context or None)
            finally:
                _release()

        def _gen(chat_id: int, message: str, history: list, image_uri: str | None, _release, document_context: str | None = None):
            try:
                decision = route(message, client, skills=skills)
            except BudgetRefused as exc:
                _release()
                yield _sse({"type": "error", "message": exc.friendly,
                            "readonly": exc.reason == "readonly"})
                return
            result = None
            try:
                stream = run_turn_stream(
                    message, client, store, decision=decision, history=history,
                    scheduler=scheduler, approvals=approvals,
                    skills=skills, file_library=file_library, artifacts=artifacts,
                    image_data_uri=image_uri, goals=goals, avatar_store=avatar_store,
                    browse=browse, user_settings=user_settings,
                    document_context=document_context,
                )
                while True:
                    try:
                        delta = next(stream)
                    except StopIteration as stop:
                        result = stop.value
                        break
                    if isinstance(delta, dict):
                        if delta.get("type") == "thinking":
                            yield _sse({"type": "thinking", "text": delta.get("text", "")})
                        else:
                            yield _sse({"type": "worker", **delta})
                    else:
                        yield _sse({"type": "delta", "text": delta})
            except BudgetRefused as exc:
                _release()
                yield _sse({"type": "error", "message": exc.friendly,
                            "readonly": exc.reason == "readonly"})
                return
            except Exception as exc:
                _release()
                yield _sse({"type": "error", "message": str(exc),
                            "readonly": False})
                return
            result["intent"] = decision["intent"]
            result["readonly"] = False
            _chat_result(chat_id, message, result)
            _release()
            yield _sse({"type": "done", "result": result})

        return StreamingResponse(_stream_gen(), media_type="text/event-stream")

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
            receipt = approvals.execute(
                approval, scheduler, store, mailer_from_env(), artifacts=artifacts,
                connectors={
                    "pinecone": semantic_index_from_env(),
                    "box": box_files_from_env(),
                    "browserbase": browserbase_from_env(),
                    "vocal_bridge": vocal_bridge_from_env(),
                    "agentmail": agentmail_from_env(),
                    "browse": browse,
                },
            )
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

    # -- skills (M3) --------------------------------------------------------------
    @app.get("/api/skills")
    def skills_list():
        return {"skills": skills.list_skills()}

    @app.get("/api/skills/{name}")
    def skill_get(name: str):
        skill = skills.get(name)
        if skill is None:
            return JSONResponse({"error": "skill not found"}, status_code=404)
        return skill

    @app.post("/api/skills")
    def skill_save(body: SkillRequest):
        try:
            saved = skills.create_or_update(body.content)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log("skill", f"Saved skill {saved['name']}", None)
        return saved

    @app.delete("/api/skills/{name}")
    def skill_delete(name: str):
        if not skills.delete(name):
            return JSONResponse({"error": "skill not found"}, status_code=404)
        timeline.log("skill", f"Deleted skill {name}", None)
        return {"ok": True}

    # -- artifacts (M3) -----------------------------------------------------------
    @app.get("/api/artifacts")
    def artifacts_list():
        return {"artifacts": artifacts.list_artifacts()}

    @app.post("/api/artifacts")
    def artifact_create(body: ArtifactRequest):
        try:
            outline = generate_outline(client, body.prompt or body.title)
            item = artifacts.create(body.title or outline["title"], body.kind, outline)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        except BudgetRefused as exc:
            return JSONResponse({"error": exc.friendly}, status_code=409)
        timeline.log("artifact", f"Created artifact #{item['id']}: {item['title']} ({item['kind']})", item["id"])
        return item

    @app.get("/api/artifacts/{artifact_id}")
    def artifact_get(artifact_id: int):
        item = artifacts.get(artifact_id)
        if item is None:
            return JSONResponse({"error": "artifact not found"}, status_code=404)
        return item

    @app.get("/api/artifacts/{artifact_id}/download")
    def artifact_download(artifact_id: int):
        item = artifacts.get(artifact_id)
        if item is None:
            return JSONResponse({"error": "artifact not found"}, status_code=404)
        path = artifacts.file_path(item)
        if not path.is_file():
            return JSONResponse({"error": "artifact file is missing"}, status_code=404)
        media = {
            "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "pdf": "application/pdf",
            "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "html": "text/html",
        }.get(item["kind"], "application/octet-stream")
        return FileResponse(str(path), media_type=media, filename=path.name)

    @app.get("/api/artifacts/{artifact_id}/preview")
    def artifact_preview(artifact_id: int):
        item = artifacts.get(artifact_id)
        if item is None:
            return JSONResponse({"error": "artifact not found"}, status_code=404)
        path = artifacts.file_path(item)
        if not path.is_file():
            return JSONResponse({"error": "artifact file is missing"}, status_code=404)
        if item["kind"] == "html":
            return FileResponse(str(path), media_type="text/html")
        if item["kind"] == "pdf":
            return FileResponse(str(path), media_type="application/pdf")
        # Otherwise preview shows the outline the model wrote.
        return JSONResponse({
            "kind": item["kind"], "title": item["title"],
            "public": item["public"], "outline": item["outline"],
        })

    @app.post("/api/artifacts/{artifact_id}/share")
    def artifact_share(artifact_id: int, body: ShareRequest):
        item = artifacts.get(artifact_id)
        if item is None:
            return JSONResponse({"error": "artifact not found"}, status_code=404)
        if body.public:
            # Pages are private by default: sharing needs an approval.
            approval = approvals.propose(
                "page_share", f"Share page #{artifact_id} publicly",
                {"id": artifact_id},
            )
            timeline.log("approval", f"Proposed page share for #{artifact_id}", approval["id"])
            return {"approval": approval, "shared": False}
        updated = artifacts.set_public(artifact_id, False)
        timeline.log("artifact", f"Page #{artifact_id} made private", artifact_id)
        return {"artifact": updated, "shared": False}

    # -- files / ask-my-files (M3) ------------------------------------------------
    @app.post("/api/files")
    async def files_upload(file: UploadFile):
        data = await file.read()
        try:
            saved = file_library.add_file(file.filename or "", data)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log("file", f"Uploaded {saved['name']} ({saved['chunks']} chunks)", None)
        return saved

    @app.get("/api/files")
    def files_list():
        return {"files": file_library.list_files()}

    @app.get("/api/files/{name}/text")
    def files_text(name: str):
        text = file_library.get_file_text(name)
        if text is None:
            return JSONResponse({"error": "file not found"}, status_code=404)
        return {"name": name, "text": text}

    @app.get("/api/files/search")
    def files_search(q: str = Query(...), top_k: int = Query(5, ge=1, le=20)):
        hits = file_library.search(q, top_k=top_k)
        return {"q": q, "results": hits,
                "citations": [h["citation"] for h in hits]}

    # -- connectors / settings (M3 + Fly gateway) -------------------------------
    @app.get("/api/connectors")
    def connectors():
        mapping = gateway.get_gateway_map()
        return {
            "connectors": connector_status(gateway_map=mapping),
            "gateway": mapping,
        }

    @app.post("/api/connectors/refresh")
    def connectors_refresh():
        mapping = gateway.refresh()
        return {
            "connectors": connector_status(gateway_map=mapping),
            "gateway": mapping,
        }

    _KEY_ENVS = {
        "Box": "BOX_DEVELOPER_TOKEN", "Pinecone": "PINECONE_API_KEY",
        "Browserbase": "BROWSERBASE_API_KEY",
        "Vocal Bridge": "VOCAL_BRIDGE_API_KEY", "AgentMail": "AGENTMAIL_API_KEY",
    }

    def _off(name: str):
        key = _KEY_ENVS.get(name, "API_KEY")
        return JSONResponse(
            {"error": f"{name} is off (set {key} or connect via the Fly gateway)"},
            status_code=409,
        )

    @app.get("/api/pinecone")
    def pinecone_status():
        index = semantic_index_from_env()
        if index is None:
            return _off("Pinecone")
        indexes = []
        try:
            indexes = index.list_indexes()
        except Exception:
            indexes = []
        return {
            "via_gateway": bool(getattr(index, "via_gateway", False)),
            "indexes": indexes,
            "index_exists": bool(indexes),
            "message": "No index yet" if not indexes else
                       f"{len(indexes)} index(es) connected",
        }

    @app.post("/api/pinecone/create-index")
    def pinecone_create_index():
        index = semantic_index_from_env()
        if index is None:
            return _off("Pinecone")
        approval = approvals.propose(
            "pinecone_create_index", "Create Pinecone index 'littlemuse'",
            {"name": "littlemuse"},
        )
        timeline.log("approval", f"Proposed Pinecone index create #{approval['id']}",
                     approval["id"])
        return {"approval": approval, "created": False}

    @app.get("/api/box/files")
    def box_list():
        box = box_files_from_env()
        if box is None:
            return _off("Box")
        return {"files": box.list_files(), "via_gateway": bool(getattr(box, "via_gateway", False))}

    @app.post("/api/box/upload-artifact/{artifact_id}")
    def box_upload_artifact(artifact_id: int):
        box = box_files_from_env()
        if box is None:
            return _off("Box")
        item = artifacts.get(artifact_id)
        if item is None:
            return JSONResponse({"error": "artifact not found"}, status_code=404)
        approval = approvals.propose(
            "box_upload_artifact", f"Upload '{item['title']}' to Box",
            {"artifact_id": artifact_id},
        )
        timeline.log("approval", f"Proposed Box upload for #{artifact_id}",
                     approval["id"])
        return {"approval": approval, "uploaded": False}

    @app.get("/api/agentmail/inboxes")
    def agentmail_inboxes():
        adapter = agentmail_from_env()
        if adapter is None:
            return _off("AgentMail")
        return {"inboxes": adapter.list_inboxes(),
                "via_gateway": bool(getattr(adapter, "via_gateway", False))}

    @app.get("/api/browserbase/session")
    def browserbase_session():
        browser = browserbase_from_env()
        if browser is None:
            return _off("Browserbase")
        return browser.open_session()

    @app.post("/api/browserbase/fetch")
    def browserbase_fetch(body: dict):
        browser = browserbase_from_env()
        if browser is None:
            return _off("Browserbase")
        payload = body.get("payload") if isinstance(body, dict) else None
        url = str((payload or {}).get("url") or body.get("url") or "").strip()
        if not url:
            return JSONResponse({"error": "a URL is required"}, status_code=400)
        approval = approvals.propose(
            "browser_fetch", f"Fetch {url} in a hosted browser", {"url": url},
        )
        timeline.log("approval", f"Proposed Browserbase fetch #{approval['id']}",
                     approval["id"])
        return {"approval": approval, "fetched": False}

    # -- real-time voice mode (Vocal Bridge) --------------------------------
    @app.post("/api/voice/token")
    def voice_token(body: VoiceTokenRequest):
        from . import voice as voice_mod

        try:
            token = voice_mod.request_voice_token(
                (body.participant_name or "User").strip() or "User")
        except voice_mod.VoiceUnavailable as exc:
            return JSONResponse(
                {"error": str(exc)}, status_code=503,
                headers={"Cache-Control": "no-store"})
        except voice_mod.VoiceUpstreamError as exc:
            return JSONResponse(
                {"error": voice_mod.UNAVAILABLE_MESSAGE,
                 "detail": str(exc)}, status_code=502,
                headers={"Cache-Control": "no-store"})
        return JSONResponse(token, headers={"Cache-Control": "no-store"})

    @app.post("/api/voice/turn")
    def voice_turn(body: VoiceTurnRequest):
        from .voice import format_voice_reply

        text = (body.text or "").strip()
        if not text:
            return JSONResponse({"error": "Message is empty."},
                                status_code=400)
        if chats.get(body.chat_id) is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        history = chats.history(body.chat_id)
        chats.add_message(body.chat_id, "user", text, via="voice")
        try:
            with inflight_span("streams"):
                result = handle_chat(
                    text, client, store, history=history,
                    scheduler=scheduler, approvals=approvals,
                    skills=skills, file_library=file_library,
                    artifacts=artifacts, goals=goals,
                    avatar_store=avatar_store, browse=browse,
                    user_settings=user_settings, voice_mode=True,
                )
        except BudgetRefused as exc:
            readonly = exc.reason == "readonly"
            return {
                "text": exc.friendly,
                "cost_usd": 0.0,
                "readonly": readonly,
                "mode": "readonly" if readonly else client.mode(),
            }
        spoken = format_voice_reply(result.get("content", ""))
        chats.add_message(body.chat_id, "assistant", spoken, via="voice")
        chat_name = (chats.get(body.chat_id) or {}).get("name") or "chat"
        timeline.log("chat", f"Voice turn in {chat_name}", body.chat_id)
        return {"text": spoken, "cost_usd": result.get("cost_usd", 0.0)}

    @app.get("/api/voice/calls")
    def voice_calls_list(chat_id: int):
        if chats.get(chat_id) is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        return {"calls": voice_store.list_for_chat(chat_id)}

    @app.post("/api/voice/calls")
    def voice_call_record(body: VoiceCallRequest):
        if chats.get(body.chat_id) is None:
            return JSONResponse({"error": "chat not found"}, status_code=404)
        return voice_store.record(
            body.chat_id, body.started_at, body.duration_sec,
            body.cost_usd, body.captions)

    @app.get("/api/vocal/status")
    def vocal_status():
        voice = vocal_bridge_from_env()
        if voice is None:
            return _off("Vocal Bridge")
        return {**voice.status(),
                "via_gateway": bool(getattr(voice, "via_gateway", False))}

    @app.post("/api/vocal/call-token")
    def vocal_call_token():
        voice = vocal_bridge_from_env()
        if voice is None:
            return _off("Vocal Bridge")
        approval = approvals.propose(
            "voice_call_token", "Request a start-call token", {},
        )
        timeline.log("approval", f"Proposed start-call token #{approval['id']}",
                     approval["id"])
        return {"approval": approval, "requested": False}

    @app.post("/api/box/import/{file_id}")
    def box_import(file_id: str):
        box = box_files_from_env()
        if box is None:
            return _off("Box")
        try:
            name, data = box.download(file_id)
            saved = file_library.add_file(name, data)
        except (KeyError, ValueError) as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log("file", f"Imported Box file {saved['name']}", None)
        return saved

    # -- M4: Home, Feed, Ideas, Goals, consolidation ----------------------------
    def _feed_emails():
        try:
            return approvals.list_emails()[:3]
        except Exception:
            return []

    @app.get("/api/home")
    def home():
        cfg = user_settings.get()
        agentmail = {
            "configured": bool(cfg.get("agentmail_inbox_id")),
            "email": cfg.get("agentmail_email"),
            "inbox_id": cfg.get("agentmail_inbox_id"),
        }
        return build_home(
            client=client, scheduler=scheduler, approvals=approvals,
            feed_store=feed_store, goals=goals, briefings=briefings,
            memory_store=store, agentmail=agentmail,
        )

    @app.get("/api/feed")
    def feed_list(day: str | None = None):
        if day:
            return {"day": day, "items": feed_store.list_for_day(day)}
        return {"items": feed_store.latest(limit=20)}

    @app.post("/api/feed/generate")
    def feed_generate():
        exa = exa_search_from_env()
        outcome = get_or_generate_feed(
            feed_store, client=client, memory_store=store, scheduler=scheduler,
            approvals=approvals, emails=_feed_emails(), exa_search=exa,
        )
        timeline.log(
            "feed",
            f"Feed generated ({outcome['source']}, {len(outcome['items'])} items, fresh={outcome['fresh']})",
            None,
        )
        return outcome

    @app.get("/api/ideas")
    def ideas_list(status: str | None = None):
        # Lazily top up from memory+reminders (zero spend).
        open_titles = [i["title"] for i in ideas_store.list_ideas(status="open")]
        for idea in suggest_ideas(store, scheduler, approvals, open_titles):
            ideas_store.create_idea(
                idea["title"], idea["body"], idea["kind"], idea["payload"]
            )
        return {"ideas": ideas_store.list_ideas(status=status)}

    @app.post("/api/ideas")
    def idea_create(body: IdeaRequest):
        try:
            created = ideas_store.create_idea(
                body.title, body.body, body.kind, body.payload
            )
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log("idea", f"Created idea #{created['id']}: {created['title']}", created["id"])
        return created

    @app.post("/api/ideas/{idea_id}/accept")
    def idea_accept(idea_id: int):
        try:
            outcome = ideas_store.accept(
                idea_id, scheduler=scheduler, approvals=approvals
            )
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=404 if "not found" in str(exc) else 400)
        timeline.log(
            "idea",
            f"Accepted idea #{idea_id} ({outcome['receipt']['kind']})",
            idea_id,
        )
        return outcome

    @app.post("/api/ideas/{idea_id}/dismiss")
    def idea_dismiss(idea_id: int):
        try:
            dismissed = ideas_store.dismiss(idea_id)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        if dismissed is None:
            return JSONResponse({"error": "idea not found"}, status_code=404)
        timeline.log("idea", f"Dismissed idea #{idea_id}", idea_id)
        return dismissed

    @app.get("/api/goals")
    def goals_list(status: str | None = None):
        return {"goals": goals.list_goals(status=status)}

    @app.post("/api/goals")
    def goal_create(body: GoalRequest):
        try:
            created = goals.create_goal(body.title, body.description, body.progress)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        timeline.log("goal", f"Created goal #{created['id']}: {created['title']}", created["id"])
        return created

    @app.get("/api/goals/{goal_id}")
    def goal_get(goal_id: int):
        goal = goals.get(goal_id)
        if goal is None:
            return JSONResponse({"error": "goal not found"}, status_code=404)
        return goal

    @app.delete("/api/goals/{goal_id}")
    def goal_delete(goal_id: int):
        if not goals.delete(goal_id):
            return JSONResponse({"error": "goal not found"}, status_code=404)
        timeline.log("goal", f"Deleted goal #{goal_id}", goal_id)
        return {"deleted": True}

    @app.post("/api/goals/{goal_id}/milestones")
    def goal_add_milestone(goal_id: int, body: MilestoneRequest):
        try:
            milestone = goals.add_milestone(goal_id, body.title)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        if milestone is None:
            return JSONResponse({"error": "goal not found"}, status_code=404)
        timeline.log("goal", f"Added milestone to goal #{goal_id}", goal_id)
        return goal_get(goal_id)

    @app.post("/api/goals/{goal_id}/progress")
    def goal_set_progress(goal_id: int, body: GoalRequest):
        updated = goals.update_progress(goal_id, body.progress)
        if updated is None:
            return JSONResponse({"error": "goal not found"}, status_code=404)
        timeline.log("goal", f"Goal #{goal_id} at {updated['progress']}%", goal_id)
        return updated

    @app.post("/api/goals/{goal_id}/milestones/{milestone_id}/done")
    def goal_milestone_done(goal_id: int, milestone_id: int):
        updated = goals.set_milestone_done(milestone_id, True)
        if updated is None or updated["id"] != goal_id:
            return JSONResponse({"error": "milestone not found"}, status_code=404)
        timeline.log("goal", f"Goal #{goal_id} milestone #{milestone_id} done", goal_id)
        return updated

    @app.post("/api/goals/{goal_id}/milestones/{milestone_id}/reopen")
    def goal_milestone_reopen(goal_id: int, milestone_id: int):
        updated = goals.set_milestone_done(milestone_id, False)
        if updated is None or updated["id"] != goal_id:
            return JSONResponse({"error": "milestone not found"}, status_code=404)
        timeline.log("goal", f"Goal #{goal_id} milestone #{milestone_id} reopened", goal_id)
        return updated

    @app.post("/api/memory/consolidation/run")
    def consolidation_run(day: str | None = None):
        outcome = run_consolidation(client, store, approvals, day_iso=day)
        timeline.log(
            "consolidation",
            f"Consolidation run: {len(outcome['approval_ids'])} proposed edit(s), "
            "nothing applied without approval",
            None,
        )
        return outcome

    @app.get("/api/memory/consolidation/day")
    def consolidation_day(day: str | None = None):
        from .briefing import today_iso

        return {"day": day or today_iso()}

    # -- chat attachments + dictation (Whisper via huggingface gateway) -------
    @app.post("/api/chat/attachments/document")
    def attachment_document(body: AttachmentRequest):
        from . import attachments as att

        name = (body.name or "attachment").strip() or "attachment"
        if not att.is_document(name):
            return JSONResponse({"error": "Unsupported document type."}, status_code=400)
        try:
            raw, _media = att.decode_data_uri(body.data or "")
            text = att.document_context(name, raw, client)
        except (ValueError, Exception) as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
        return {"name": name, "text": text}

    @app.post("/api/dictation/transcribe")
    async def dictation_transcribe(file: UploadFile):
        from . import attachments as att
        from .connectors import huggingface_whisper_from_env

        name = (file.filename or "audio.webm").strip() or "audio.webm"
        if not att.is_audio(name):
            return JSONResponse({"error": "Unsupported audio type."}, status_code=400)
        raw = await file.read()
        if not raw:
            return JSONResponse({"error": "Audio is empty."}, status_code=400)
        whisper = huggingface_whisper_from_env()
        if whisper is None:
            return JSONResponse({"error": "Whisper is not connected.", "available": False}, status_code=503)
        try:
            text = whisper.transcribe(raw, att.audio_content_type(name, file.content_type or "audio/webm"))
        except Exception as exc:
            return JSONResponse({"error": f"Transcription failed: {exc}"}, status_code=502)
        return {"text": text}

    @app.get("/api/dictation/status")
    def dictation_status():
        from .connectors import huggingface_whisper_from_env

        whisper = huggingface_whisper_from_env()
        return {"whisper_available": whisper is not None}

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

    # -- user settings (browse toggle, approvals policy, AgentMail inbox) ------
    def _settings_payload():
        cfg = user_settings.get()
        discovered = bool(gateway.get_base_url("browserbase"))
        return {
            "browse_enabled": cfg.get("browse_enabled"),
            "browse_effective": user_settings.browse_enabled(discovered),
            "browse_discovered": discovered,
            "approval_policy": cfg.get("approval_policy") or {"browse": "auto-allow"},
            "agentmail_inbox_id": cfg.get("agentmail_inbox_id"),
            "agentmail_email": cfg.get("agentmail_email"),
            "agentmail_display_name": cfg.get("agentmail_display_name"),
            "dictation_engine": cfg.get("dictation_engine") or "auto",
            "whisper_available": (not ember_only()) and bool(gateway.get_base_url("huggingface")),
            "ember_only": ember_only(),
        }

    @app.get("/api/user-settings")
    def user_settings_get():
        return _settings_payload()

    @app.put("/api/user-settings")
    def user_settings_put(body: UserSettingsRequest):
        patch: dict = {}
        if body.browse_enabled is not None:
            patch["browse_enabled"] = bool(body.browse_enabled)
        if body.approval_policy is not None:
            patch["approval_policy"] = body.approval_policy
        if body.dictation_engine in ("auto", "browser", "whisper"):
            patch["dictation_engine"] = body.dictation_engine
        if patch:
            user_settings.update(patch)
        return _settings_payload()

    # -- watchable browsing -----------------------------------------------------
    @app.post("/api/browse/start")
    def browse_start(body: BrowseStartRequest):
        goal = (body.goal or "").strip()
        if not goal:
            return JSONResponse({"error": "a browse goal is required"}, status_code=400)
        # Explicit off is respected; auto resolves to discovered-or-mock-fake.
        if user_settings.get().get("browse_enabled") is False:
            return JSONResponse({"error": "Web browsing is turned off."}, status_code=409)
        job = browse.start(goal, body.start_url)
        return {"job_id": job.id, "status": job.status}

    @app.get("/api/browse/{job_id}")
    def browse_get(job_id: str):
        job = browse.get(job_id)
        if job is None:
            return JSONResponse({"error": "browse job not found"}, status_code=404)
        return job.snapshot()

    @app.get("/api/browse/{job_id}/stream")
    def browse_stream(job_id: str):
        job = browse.get(job_id)
        if job is None:
            return JSONResponse({"error": "browse job not found"}, status_code=404)

        def _gen():
            # Replay already-emitted events first (client may connect after
            # a fast fake run), then stream live ones. The job queue only
            # carries live events; replayed ones are not re-queued.
            snap = job.snapshot()
            for ev in snap.get("events") or []:
                yield _sse(ev)
            if job.status in ("done", "error"):
                return
            # Drain any live events that arrived since the snapshot by
            # preferring snapshot diff in the queue reader: the queue may
            # already hold events we just replayed, so track count.
            replayed = len(snap.get("events") or [])
            # Consume queue items; skip the first `replayed` queued copies
            # only if the queue was populated before we snapshotted. In the
            # common live path the queue is ahead of the snapshot, and any
            # skipped duplicates are identical to what we already sent.
            skipped = 0
            # Peek: if queue head duplicates replayed prefix, skip it once.
            # Simple and safe: never skip — worst case one duplicate frame,
            # and the UI's newest-frame-wins rendering absorbs it.
            for ev in job.stream():
                yield _sse(ev)

        return StreamingResponse(_gen(), media_type="text/event-stream")

    # -- AgentMail inbox settings -------------------------------------------------
    @app.get("/api/agentmail/settings")
    def agentmail_settings():
        cfg = user_settings.get()
        inbound = []
        adapter = agentmail_from_env()
        # Never offer Hearth-owned inboxes.
        try:
            raw = adapter.list_inboxes() if adapter is not None else []
        except Exception:
            raw = []
        for item in raw or []:
            if not isinstance(item, dict):
                continue
            display = str(item.get("display_name") or "")
            if display.startswith("Hearth"):
                continue
            inbound.append(item)
        return {
            "configured": bool(cfg.get("agentmail_inbox_id")),
            "inbox_id": cfg.get("agentmail_inbox_id"),
            "email": cfg.get("agentmail_email"),
            "display_name": cfg.get("agentmail_display_name"),
            "inboxes": inbound,
        }

    @app.post("/api/agentmail/inbox/create")
    def agentmail_create():
        from .connectors import AgentMailLimitExceeded
        import secrets

        adapter = agentmail_from_env()
        if adapter is None:
            return _off("AgentMail")
        username = f"little-muse-{secrets.token_hex(2)}"
        try:
            inbox = adapter.create_inbox(username, "Little Muse", "little-muse-main")
        except AgentMailLimitExceeded:
            return JSONResponse(
                {"error": "Inbox limit reached on your AgentMail plan",
                 "code": "limit_exceeded"},
                status_code=403,
            )
        except Exception as exc:
            # Tolerate 403 shapes from the real API even when httpx raises.
            msg = str(exc)
            if "limit" in msg.lower() or "403" in msg:
                return JSONResponse(
                    {"error": "Inbox limit reached on your AgentMail plan",
                     "code": "limit_exceeded"},
                    status_code=403,
                )
            return JSONResponse({"error": msg}, status_code=500)
        inbox_id = str(inbox.get("inbox_id") or inbox.get("id") or "")
        email = str(inbox.get("email") or "")
        user_settings.update({
            "agentmail_inbox_id": inbox_id,
            "agentmail_email": email,
            "agentmail_display_name": str(inbox.get("display_name") or "Little Muse"),
        })
        ensure_agentmail_poll_schedule()
        return {"inbox": inbox, "configured": True}

    @app.post("/api/agentmail/inbox/use")
    def agentmail_use(body: dict):
        adapter = agentmail_from_env()
        if adapter is None:
            return _off("AgentMail")
        inbox_id = str((body or {}).get("inbox_id") or "").strip()
        if not inbox_id:
            return JSONResponse({"error": "inbox_id is required"}, status_code=400)
        found = None
        try:
            candidates = adapter.list_inboxes()
        except Exception as exc:
            return JSONResponse({"error": str(exc)}, status_code=500)
        for item in candidates or []:
            if not isinstance(item, dict):
                continue
            if str(item.get("inbox_id") or item.get("id") or "") == inbox_id:
                if str(item.get("display_name") or "").startswith("Hearth"):
                    return JSONResponse(
                        {"error": "Cannot use a Hearth inbox."}, status_code=400,
                    )
                found = item
                break
        if found is None:
            return JSONResponse({"error": "inbox not found"}, status_code=404)
        user_settings.update({
            "agentmail_inbox_id": inbox_id,
            "agentmail_email": str(found.get("email") or ""),
            "agentmail_display_name": str(found.get("display_name") or ""),
        })
        ensure_agentmail_poll_schedule()
        return {"configured": True, "inbox": found}

    @app.post("/api/agentmail/poll")
    def agentmail_poll():
        added = poll_agentmail()
        return {"added": added}

    return app


app = create_app()
