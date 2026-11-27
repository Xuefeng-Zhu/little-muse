"""Agent loop with Ember tool calling (M1). Max 6 tool steps per turn.

Tools: memory_search, memory_write, remember_fact. Each model call goes
through EmberClient (caps, ledger, per-turn budget, terse mode). The stable
prefix is first, then retrieved memory snippets, then the user turn — so the
prompt cache sees identical bytes for the prefix on every call.
"""
from __future__ import annotations

import json

import re
from pathlib import Path

from .ember_client import EFFORTS, STABLE_PREFIX

MAX_TOOL_STEPS = 6
AGENT_SYSTEM = (
    STABLE_PREFIX
    + "\nYou may call reminder_create, task_create, automation_create, "
    "reminder_list, reminder_cancel, email_draft, memory_search, memory_write, "
    "remember_fact, skill_list, skill_load, delegate, artifact_create, "
    "goal_update, avatar_update, file_search, or browse_web. Call a tool before answering questions about the "
    "household. Use delegate for independent parallel sub-tasks (at most 3). "
    "Use file_search for uploaded files and keep citations. Confirm saves in "
    "one short sentence. Email drafts are never sent directly; they become "
    "approval cards. Artifacts are generated from outlines; HTML Pages are "
    "private until shared via approval. For live web pages (store stock, prices, "
    "opening hours, event details) call browse_web with a goal and an optional "
    "start URL; it browses read-only in a real browser and returns page text "
    "with its source URL — cite that URL in your answer."
)

# No-tools ("lite") prompt: used when the router says the turn needs no tools.
# The full AGENT_SYSTEM must not be used here — it tells the model to call
# tools it does not have, so the model announces an action it cannot take
# ("Checking Mia's profile...") and the turn ends there.
LITE_SYSTEM = (
    STABLE_PREFIX
    + "\nYou cannot call tools in this turn. You have no tool access and "
    "cannot look anything up. Answer directly from the provided context, or "
    "say what you do not know. Never say you are checking, looking up, or "
    "confirming something — you have no way to do so. If the provided "
    "context does not contain the answer, say so plainly."
)

# Household-fact signals: any of these upgrades a turn to the full tool path.
_HOUSEHOLD_NAMES = (
    "mia", "alex", "jordan", "lin",
    "little lanterns", "corner market", "daycare",
)
_HOUSEHOLD_KEYWORDS = (
    "allerg", "peanut", "lunch", "pickup", "pick up", "schedule",
    "remind", "remember", "prefer", "dislike", "school", "bus",
    "dinner", "bedtime", "doctor", "vaccin", "birthday", "routine",
    "snack", "grocery", "appointment", "medication",
)

# Pending-action announcements (tool-less final answers that are not answers).
_ANNOUNCE_PREFIXES = (
    "checking", "looking", "let me", "i'll check", "i will check",
    "i'm checking", "one moment", "hold on", "just a moment",
    "give me a moment",
)


def is_household_query(message: str, store=None, decision: dict | None = None) -> bool:
    """True when a turn may depend on household facts (memory).

    Covers router intents (memory_query / remember), any mention of a known
    person/place name (canonical demo names plus names derived from the
    memory store paths), household keywords, and any query with a BM25 hit
    in memory. Over-triggering to the full tool path is safe; under-
    triggering strands the no-tools prompt with a question it cannot answer.
    """
    if (decision or {}).get("intent") in {"memory_query", "remember"}:
        return True
    low = (message or "").lower()
    names = set(_HOUSEHOLD_NAMES)
    try:
        files = store.list_files() if store is not None else []
    except Exception:
        files = []
    for rel in files:
        parts = Path(rel).parts
        if len(parts) >= 2 and parts[0] in ("people", "places"):
            names.add(Path(rel).stem.lower().replace("-", " ").replace("_", " "))
        elif len(parts) == 1 and Path(rel).stem == "USER":
            names.add("lin")
    names.discard("")
    if any(
        name and re.search(r"\b" + re.escape(name) + r"\b", low)
        for name in names
    ):
        return True
    if any(word in low for word in _HOUSEHOLD_KEYWORDS):
        return True
    try:
        if store is not None and store.search(message or "", top_k=1):
            return True
    except Exception:
        pass
    return False


def is_announcement(text: str) -> bool:
    """True when a tool-less final answer only announces a pending action.

    Heuristic: the answer starts with Checking / Looking / Let me /
    I'll check / One moment (and kin), is short, and contains no answer
    beyond that single announcement sentence.
    """
    t = (text or "").replace("’", "'").strip()
    if not t:
        return False
    low = t.lower()
    if not low.startswith(tuple(_ANNOUNCE_PREFIXES)):
        return False
    if len(t) > 240:
        return False
    if "?" in t:
        return False  # asks the user something; not a silent announcement
    if t.count(".") > 1 or t.count("!") > 1:
        return False  # has a second sentence — it answered, not just announced
    return True

TOOLS = [
    {
        "type": "function",
        "name": "reminder_create",
        "description": "Create a reminder. Once: run_at ISO timestamp. Recurring: schedule_kind daily/weekly/cron with time_of_day, weekday, or cron instead.",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "message": {"type": ["string", "null"]},
                "run_at": {"type": ["string", "null"]},
                "schedule_kind": {
                    "type": ["string", "null"],
                    "enum": ["once", "daily", "weekly", "cron", None],
                },
                "time_of_day": {"type": ["string", "null"]},
                "weekday": {"type": ["integer", "null"]},
                "cron": {"type": ["string", "null"]},
            },
            # strict mode requires every property key to be listed
            "required": [
                "title", "message", "run_at", "schedule_kind",
                "time_of_day", "weekday", "cron",
            ],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "task_create",
        "description": "Create a recurring task (same schedule fields as reminder_create).",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "message": {"type": ["string", "null"]},
                "run_at": {"type": ["string", "null"]},
                "schedule_kind": {
                    "type": ["string", "null"],
                    "enum": ["once", "daily", "weekly", "cron", None],
                },
                "time_of_day": {"type": ["string", "null"]},
                "weekday": {"type": ["integer", "null"]},
                "cron": {"type": ["string", "null"]},
            },
            "required": [
                "title", "message", "run_at", "schedule_kind",
                "time_of_day", "weekday", "cron",
            ],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "automation_create",
        "description": "Create an automation: a saved prompt run on a schedule under the automation budget bucket.",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "prompt": {"type": "string"},
                "schedule_kind": {
                    "type": ["string", "null"],
                    "enum": ["daily", "weekly", "cron", None],
                },
                "time_of_day": {"type": ["string", "null"]},
                "weekday": {"type": ["integer", "null"]},
                "cron": {"type": ["string", "null"]},
            },
            "required": [
                "title", "prompt", "schedule_kind", "time_of_day", "weekday", "cron",
            ],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "reminder_list",
        "description": "List reminders, tasks, and automations with their next run times.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        "strict": True,
    },
    {
        "type": "function",
        "name": "reminder_cancel",
        "description": "Cancel a reminder, task, or automation by id.",
        "parameters": {
            "type": "object",
            "properties": {"id": {"type": "integer"}},
            "required": ["id"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "email_draft",
        "description": "Draft an email. It is saved as an approval card and is never sent without the user's approval.",
        "parameters": {
            "type": "object",
            "properties": {
                "to": {"type": "string"},
                "subject": {"type": "string"},
                "body": {"type": "string"},
            },
            "required": ["to", "subject", "body"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "memory_search",
        "description": "Search household Markdown memory (local BM25) for a query.",
        "parameters": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "memory_write",
        "description": "Write a Markdown file under data/memory (relative path).",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string"},
                "content": {"type": "string"},
            },
            "required": ["path", "content"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "remember_fact",
        "description": "Save a durable fact to USER.md under ## Facts.",
        "parameters": {
            "type": "object",
            "properties": {"fact": {"type": "string"}},
            "required": ["fact"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "skill_list",
        "description": "List Markdown playbook skills with names, descriptions, and triggers.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        "strict": True,
    },
    {
        "type": "function",
        "name": "skill_load",
        "description": "Load a skill playbook by name and follow its instructions.",
        "parameters": {
            "type": "object",
            "properties": {"name": {"type": "string"}},
            "required": ["name"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "delegate",
        "description": "Fan out up to 3 independent sub-tasks as parallel Ember workers (effort low, each with a small cap) and merge their results.",
        "parameters": {
            "type": "object",
            "properties": {
                "tasks": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["tasks"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "artifact_create",
        "description": "Create an artifact (docx/pdf/xlsx/pptx/html Page) from a prompt; the model writes the outline and local code renders the file.",
        "parameters": {
            "type": "object",
            "properties": {
                "kind": {"type": "string", "enum": ["docx", "pdf", "xlsx", "pptx", "html"]},
                "title": {"type": "string"},
                "prompt": {"type": "string"},
            },
            "required": ["kind", "title", "prompt"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "goal_update",
        "description": "Update a goal's progress or toggle a milestone, or add a milestone. Provide goal_id plus optional progress, milestone_title, milestone_done, and new_milestone.",
        "parameters": {
            "type": "object",
            "properties": {
                "goal_id": {"type": "integer"},
                "progress": {"type": ["integer", "null"]},
                "milestone_title": {"type": ["string", "null"]},
                "milestone_done": {"type": ["boolean", "null"]},
                "new_milestone": {"type": ["string", "null"]},
            },
            "required": ["goal_id", "progress", "milestone_title", "milestone_done", "new_milestone"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "avatar_update",
        "description": "Change the app avatar's character or display name. Character is one of boone, cactus, dino, cat, bot, cloud. Omit fields you do not want to change. No approval needed; it only changes the app's own look.",
        "parameters": {
            "type": "object",
            "properties": {
                "character": {"type": ["string", "null"]},
                "name": {"type": ["string", "null"]},
            },
            "required": ["character", "name"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "file_search",
        "description": "Search uploaded files (PDF/DOCX/TXT/MD) with local BM25; results include file + chunk citations.",
        "parameters": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "browse_web",
        "description": "Check a live web page in a real browser (read-only): store stock, prices, opening hours, event details. Browses read-only (never submits forms, logs in, or purchases); returns page text plus its source URL.",
        "parameters": {
            "type": "object",
            "properties": {
                "goal": {"type": "string"},
                "start_url": {"type": ["string", "null"]},
            },
            "required": ["goal", "start_url"],
            "additionalProperties": False,
        },
        "strict": True,
    },
]


def execute_tool(store, name: str, args: dict, *, scheduler=None, approvals=None,
                 client=None, skills=None, file_library=None, artifacts=None,
                 on_progress=None, bucket: str | None = None, goals=None,
                 avatar_store=None, browse=None, user_settings=None) -> str:
    """Run one tool. Never raises; returns output text."""
    args = args or {}
    try:
        if name in ("reminder_create", "task_create", "automation_create"):
            if scheduler is None:
                return "Error running scheduler tool: scheduler is not available."
            kind = {"reminder_create": "reminder", "task_create": "task",
                    "automation_create": "automation"}[name]
            if name == "automation_create":
                item = scheduler.create(
                    "automation",
                    title=str(args.get("title") or ""),
                    body=str(args.get("prompt") or ""),
                    schedule_kind=str(args.get("schedule_kind") or "daily"),
                    time_of_day=args.get("time_of_day"),
                    weekday=args.get("weekday"),
                    cron=args.get("cron"),
                )
                return (
                    f"Created automation #{item['id']}: {item['title']} "
                    f"({item['schedule_kind']})."
                )
            item = scheduler.create(
                kind,
                title=str(args.get("title") or ""),
                body=str(args.get("message") or ""),
                schedule_kind=str(args.get("schedule_kind") or "once"),
                run_at=args.get("run_at"),
                time_of_day=args.get("time_of_day"),
                weekday=args.get("weekday"),
                cron=args.get("cron"),
            )
            return (
                f"Created {kind} #{item['id']}: {item['title']} "
                f"(next run {item['next_run']})."
            )
        if name == "reminder_list":
            if scheduler is None:
                return "Error listing reminders: scheduler is not available."
            items = scheduler.list_items()
            if not items:
                return "No reminders, tasks, or automations yet."
            return "\n".join(
                f"#{i['id']} [{i['kind']}/{i['status']}] {i['title']} "
                f"next={i['next_run']}"
                for i in items
            )
        if name == "reminder_cancel":
            if scheduler is None:
                return "Error cancelling: scheduler is not available."
            cancelled = scheduler.cancel(int(args.get("id", 0)))
            if cancelled is None:
                return f"No active item with id {args.get('id')}."
            return f"Cancelled #{cancelled['id']}: {cancelled['title']}."
        if name == "email_draft":
            if approvals is None:
                return "Error drafting email: approvals are not available."
            payload = {
                "to": str(args.get("to", "")),
                "subject": str(args.get("subject", "")),
                "body": str(args.get("body", "")),
            }
            # Attach the configured AgentMail inbox (and thread id when the
            # model supplies one) so approval sends via AgentMail directly.
            if user_settings is not None:
                try:
                    cfg = user_settings.get()
                    if cfg.get("agentmail_inbox_id"):
                        payload["inbox_id"] = str(cfg["agentmail_inbox_id"])
                except Exception:
                    pass
            if args.get("message_id"):
                payload["message_id"] = str(args["message_id"])
            approval = approvals.propose(
                "email_draft",
                title=str(args.get("subject", "Email draft")),
                payload=payload,
            )
            return (
                f"Drafted email. It is approval #{approval['id']} and needs your "
                "approval before it goes to the outbox — nothing was sent."
            )
        if name == "memory_search":
            results = store.search(str(args.get("query", "")), top_k=4)
            if not results:
                return "No matching memory found."
            return "\n".join(f"[{r['path']}] {r['snippet']}" for r in results)
        if name == "memory_write":
            rel = store.write(str(args.get("path", "")), str(args.get("content", "")))
            return f"Wrote {rel}."
        if name == "remember_fact":
            rel = store.remember(str(args.get("fact", "")))
            return f"Saved fact to {rel}."
        if name == "skill_list":
            if skills is None:
                return "Error listing skills: skills are not available."
            items = skills.list_skills()
            if not items:
                return "No skills yet."
            return "\n".join(
                f"- {s['name']}: {s['description']} [triggers: "
                f"{', '.join(s.get('triggers') or [])}]" for s in items
            )
        if name == "skill_load":
            if skills is None:
                return "Error loading skill: skills are not available."
            skill = skills.get(str(args.get("name", "")).strip())
            if skill is None:
                return f"No skill named {args.get('name', '')!r}."
            return (
                f"Loaded playbook {skill['name']!r} "
                f"({skill['description']}):\n{skill['body']}"
            )
        if name == "delegate":
            if client is None:
                return "Error delegating: model client is not available."
            from .workers import run_workers

            outcome = run_workers(
                client, list(args.get("tasks") or []),
                on_progress=on_progress, bucket=bucket,
            )
            return outcome["text"]
        if name == "artifact_create":
            if client is None or artifacts is None:
                return "Error creating artifact: artifact tools are not available."
            from .artifacts import generate_outline

            outline = generate_outline(
                client, str(args.get("prompt") or ""), bucket=bucket
            )
            item = artifacts.create(
                str(args.get("title") or outline.get("title") or ""),
                str(args.get("kind") or "pdf"),
                outline,
            )
            return (
                f"Created artifact #{item['id']}: {item['title']!r} "
                f"({item['kind']}, {'public' if item['public'] else 'private'}). "
                "Rendered from an Ember outline locally."
            )
        if name == "goal_update":
            if goals is None:
                return "Error updating goal: goals are not available."
            try:
                goal_id = int(args.get("goal_id", 0))
            except (TypeError, ValueError):
                return f"No goal with id {args.get('goal_id')}."
            goal = goals.get(goal_id)
            if goal is None:
                return f"No goal with id {goal_id}."
            notes = []
            milestone_title = str(args.get("milestone_title") or "").strip()
            if milestone_title:
                match = next(
                    (m for m in goal["milestones"] if m["title"] == milestone_title),
                    None,
                )
                if match is None:
                    return f"No milestone titled {milestone_title!r} on goal #{goal_id}."
                done = bool(args.get("milestone_done", True))
                updated = goals.set_milestone_done(match["id"], done)
                notes.append(
                    f"Milestone {'done' if done else 'reopened'}: {milestone_title!r}"
                )
                if updated is not None:
                    goal = updated
            new_milestone = str(args.get("new_milestone") or "").strip()
            if new_milestone:
                goals.add_milestone(goal_id, new_milestone)
                notes.append(f"Added milestone: {new_milestone!r}")
            progress = args.get("progress")
            if progress is not None:
                goal = goals.update_progress(goal_id, int(progress)) or goal
                notes.append(f"Progress set to {goal['progress']}%")
            if not notes:
                notes.append(
                    f"Goal #{goal_id} is at {goal['progress']}% "
                    f"({goal['milestones_done']}/{goal['milestones_total']} milestones)."
                )
            return (
                f"Goal #{goal_id} {goal['title']!r}: {goal['progress']}% "
                f"({goal['milestones_done']}/{goal['milestones_total']} milestones). "
                + " ".join(notes)
            )
        if name == "avatar_update":
            if avatar_store is None:
                return "Error updating avatar: avatar settings are not available."
            try:
                # `color` is accepted and ignored for compatibility.
                updated = avatar_store.update(
                    character=args.get("character"),
                    color=args.get("color"),
                    name=args.get("name"),
                )
            except ValueError as exc:
                return f"Could not update avatar: {exc}"
            bits = []
            if args.get("character"):
                bits.append(f"character is now {updated['character']}")
            if args.get("name"):
                bits.append(f"name is now {updated['name']!r}")
            return ("Avatar updated: " + ", ".join(bits) + ".") if bits else "Avatar unchanged."
        if name == "file_search":
            if file_library is None:
                return "Error searching files: the file library is not available."
            hits = file_library.search(str(args.get("query", "")), top_k=4)
            if not hits:
                return "No matching file chunks found."
            return "\n".join(
                f"[{h['citation']}] {h['snippet']}" for h in hits
            )
        if name == "browse_web":
            from . import gateway as _gw

            goal = str(args.get("goal") or "").strip()
            start_url = (args.get("start_url") or "")
            start_url = str(start_url).strip() if start_url else None
            if not goal:
                return "Provide a browse goal (what to check on the page)."
            # Gate: Settings toggle + approvals policy "browse".
            enabled = True
            if user_settings is not None:
                discovered = bool(_gw.get_base_url("browserbase"))
                enabled = user_settings.browse_enabled(discovered)
            if not enabled:
                return ("Web browsing is turned off. Turn it on in Settings "
                        "→ Connectors → Browserbase (“Let Little Muse browse the web”).")
            policy = "auto-allow"
            if user_settings is not None:
                try:
                    policy = str(user_settings.get().get("approval_policy", {})
                                 .get("browse", "auto-allow"))
                except Exception:
                    policy = "auto-allow"
            if policy != "auto-allow":
                if approvals is None:
                    return "Error browsing: approvals are not available."
                ap = approvals.propose(
                    "browse",
                    f"Browse for: {goal[:60]}",
                    {"goal": goal, "start_url": start_url},
                )
                return (f"Proposed browsing as approval #{ap['id']}. "
                        "Approve it in the Inbox to browse (nothing ran yet).")
            if browse is None:
                return "Error browsing: the browser is not available."
            job = browse.start(goal, start_url)
            if on_progress:
                try:
                    on_progress({"status": "browse_started", "job_id": job.id,
                                 "goal": goal, "url": start_url or ""})
                except Exception:
                    pass
            snap = browse.wait(job)
            if snap.get("status") == "error":
                return f"Browse failed: {snap.get('error') or 'unknown error'}"
            src = snap.get("source") or snap.get("current_url") or start_url or ""
            text = (snap.get("summary") or "").strip()
            return f"Browse result (source: {src}):\n{text}\nSource: {src}"
        return f"Unknown tool: {name}"
    except Exception as exc:  # tool errors are reported to the model, not fatal
        return f"Error running {name}: {exc}"


def _snippets(store, message: str) -> str:
    try:
        results = store.search(message, top_k=4)
    except Exception:
        return ""
    if not results:
        return ""
    return "Memory context (local retrieval):\n" + "\n".join(
        f"[{r['path']}] {r['snippet']}" for r in results
    )


def _effort_for(message: str, decision: dict | None) -> str:
    effort = (decision or {}).get("effort", "low")
    if effort not in EFFORTS:
        effort = "low"
    if (decision or {}).get("needs_tools") and len(message) > 80:
        effort = "medium"  # multi-step tool plans only; never max
    return effort


def _base_messages(store, message: str, history: list | None, *,
                   skills=None, decision: dict | None = None,
                   image_data_uri: str | None = None, no_tools: bool = False,
                   voice_mode: bool = False,
                   document_context: str | None = None) -> list:
    messages = [{
        "role": "system",
        "content": LITE_SYSTEM if no_tools else AGENT_SYSTEM,
    }]
    if voice_mode:
        from .voice import VOICE_SYSTEM_ADDENDUM

        messages.append({"role": "system", "content": VOICE_SYSTEM_ADDENDUM})
    context = _snippets(store, message)
    picked = (decision or {}).get("skill") if decision else None
    if picked and skills is not None:
        skill = skills.get(str(picked))
        if skill is not None:
            messages.append({
                "role": "system",
                "content": f"Skill playbook {skill['name']!r} "
                           f"(follow it for this turn):\n{skill['body']}",
            })
    if context:
        messages.append({"role": "system", "content": context})
    if document_context:
        messages.append({"role": "system", "content": "Attached document text (context for this turn only):\n" + document_context})
    for item in history or []:
        messages.append({"role": item["role"], "content": item["content"]})
    if image_data_uri:
        from .images import image_message

        messages.append(image_message(image_data_uri, message))
    else:
        messages.append({"role": "user", "content": message})
    return messages


def _fold_result(content: str, cost: float, usage: dict, tools_used: list,
                 mode: str, tools_detail: list | None = None) -> dict:
    return {
        "content": content,
        "cost_usd": cost,
        "usage": usage,
        "cache_hit_pct": (100.0 * usage["cached_tokens"] / usage["input_tokens"])
        if usage["input_tokens"]
        else 0.0,
        "steps": len(tools_used),
        "tools_used": tools_used,
        "tools_detail": tools_detail or [],
        "mode": mode,
    }


def run_turn(message: str, client, store, *, decision: dict | None = None,
             max_steps: int = MAX_TOOL_STEPS, history: list | None = None,
             scheduler=None, approvals=None, bucket: str | None = None,
             skills=None, file_library=None, artifacts=None,
             image_data_uri: str | None = None, goals=None, avatar_store=None,
             browse=None, user_settings=None, voice_mode: bool = False,
             document_context: str | None = None) -> dict:
    """Run one chat turn with at most max_steps tool executions."""
    effort = _effort_for(message, decision)
    messages = _base_messages(store, message, history, skills=skills,
                              decision=decision, image_data_uri=image_data_uri,
                              voice_mode=voice_mode,
                              document_context=document_context)

    cost = 0.0
    usage = {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0}
    steps = 0
    tools_used: list = []
    tools_detail: list = []
    mode = "full"
    content = ""
    with client.turn_scope():
        while True:
            res = client.chat(
                "chat", messages, effort=effort, max_output_tokens=1024,
                tools=TOOLS, bucket=bucket,
            )
            cost += res.cost_usd
            for key in usage:
                usage[key] += int(res.usage.get(key, 0))
            mode = res.mode
            if not res.tool_calls:
                content = res.text
                break
            steps += 1
            if steps > max_steps:
                content = (
                    "I hit the 6 tool-step limit for this turn, so I stopped "
                    "there to protect the budget. Here's what I can summarize "
                    "from what I already found."
                )
                break
            for call in res.tool_calls:
                messages.append(
                    {
                        "type": "function_call",
                        "call_id": call["call_id"],
                        "name": call["name"],
                        "arguments": json.dumps(call.get("arguments") or {}),
                    }
                )
                output = execute_tool(
                    store, call["name"], call.get("arguments") or {},
                    scheduler=scheduler, approvals=approvals,
                    client=client, skills=skills, file_library=file_library,
                    artifacts=artifacts, bucket=bucket, goals=goals, avatar_store=avatar_store,
                    browse=browse, user_settings=user_settings,
                )
                messages.append(
                    {"type": "function_call_output", "call_id": call["call_id"], "output": output}
                )
                tools_used.append(call["name"])
                tools_detail.append(
                    {"name": call["name"], "arguments": call.get("arguments") or {}}
                )
    return _fold_result(content, cost, usage, tools_used, mode, tools_detail)


def run_turn_stream(message: str, client, store, *, decision: dict | None = None,
                    max_steps: int = MAX_TOOL_STEPS, history: list | None = None,
                    scheduler=None, approvals=None, bucket: str | None = None,
                    skills=None, file_library=None, artifacts=None,
                    image_data_uri: str | None = None, goals=None, avatar_store=None,
                    browse=None, user_settings=None,
                    document_context: str | None = None):
    """Streaming twin of run_turn: yields text deltas, returns the result dict.

    Every model call streams through EmberClient.chat_stream (same caps);
    tool calls arrive with each step's final ChatResult. Worker progress
    events are yielded as dicts ({"status": "started"|"done"|"error", ...})
    interleaved with the plain string deltas.

    Interim text emitted before a tool call is NOT yielded as delta (which
    would concatenate it with the final answer). Instead it is buffered
    per step and yielded as {"type": "thinking", "text": ...} so the UI
    can render it as a small muted line that is discarded when the final
    answer starts. Only the final step's deltas are yielded as strings."""
    effort = _effort_for(message, decision)
    messages = _base_messages(store, message, history, skills=skills,
                              decision=decision, image_data_uri=image_data_uri,
                              document_context=document_context)
    cost = 0.0
    usage = {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0}
    steps = 0
    tools_used: list = []
    tools_detail: list = []
    mode = "full"
    content = ""
    with client.turn_scope():
        while True:
            step_chunks: list[str] = []
            stream = client.chat_stream(
                "chat", messages, effort=effort, max_output_tokens=1024,
                tools=TOOLS, bucket=bucket,
            )
            res = None
            while True:
                try:
                    delta = next(stream)
                except StopIteration as stop:
                    res = stop.value
                    break
                # Buffer deltas for this step. We cannot yield yet: we need
                # to know whether this step will end with a tool call (interim
                # thinking) or is the final answer (the only delta text the
                # bubble should show).
                step_chunks.append(delta)
            cost += res.cost_usd
            for key in usage:
                usage[key] += int(res.usage.get(key, 0))
            mode = res.mode
            if not res.tool_calls:
                # Final step: replay buffered chunks as deltas. The joined
                # chunks are the only text persisted for the turn.
                joined = "".join(step_chunks)
                content = joined if step_chunks else res.text
                for chunk in step_chunks:
                    yield chunk
                # If the provider returned text but yielded no chunks
                # (edge case), stream it now so the UI still receives it.
                if not step_chunks and res.text:
                    yield res.text
                break
            else:
                # Interim step: its text (if any) is thinking, not the answer.
                interim = "".join(step_chunks)
                if interim:
                    yield {"type": "thinking", "text": interim}
            steps += 1
            if steps > max_steps:
                content = (
                    "I hit the 6 tool-step limit for this turn, so I stopped "
                    "there to protect the budget. Here's what I can summarize "
                    "from what I already found."
                )
                break
            pending_events: list = []

            def _on_progress(event):
                pending_events.append(event)

            for call in res.tool_calls:
                messages.append(
                    {
                        "type": "function_call",
                        "call_id": call["call_id"],
                        "name": call["name"],
                        "arguments": json.dumps(call.get("arguments") or {}),
                    }
                )
                output = execute_tool(
                    store, call["name"], call.get("arguments") or {},
                    scheduler=scheduler, approvals=approvals,
                    client=client, skills=skills, file_library=file_library,
                    artifacts=artifacts, on_progress=_on_progress, bucket=bucket, avatar_store=avatar_store,
                    browse=browse, user_settings=user_settings,
                )
                while pending_events:
                    yield pending_events.pop(0)
                messages.append(
                    {"type": "function_call_output", "call_id": call["call_id"], "output": output}
                )
                tools_used.append(call["name"])
                tools_detail.append(
                    {"name": call["name"], "arguments": call.get("arguments") or {}}
                )
    return _fold_result(content, cost, usage, tools_used, mode, tools_detail)


def handle_chat(message: str, client, store, *, decision: dict | None = None,
                history: list | None = None, scheduler=None, approvals=None,
                bucket: str | None = None, skills=None, file_library=None,
                artifacts=None, image_data_uri: str | None = None, goals=None,
                avatar_store=None, browse=None, user_settings=None,
                voice_mode: bool = False,
                document_context: str | None = None) -> dict:
    """Full chat path: route, then agent loop or no-tools call.

    Any turn that may depend on household facts (memory_query intent, or
    a known person/place name, or a BM25 hit in memory) is upgraded to the
    full tool path even when the router said no tools — the no-tools prompt
    cannot look anything up. The no-tools path uses LITE_SYSTEM (which
    forbids announcing a lookup) and, as a safety net, retries once through
    the full path if the tool-less answer is only a pending-action
    announcement.
    """
    from .router import route

    decision = decision or route(message, client, skills=skills)
    needs_tools = bool(
        voice_mode  # voice turns always get the full tool path
        or decision["needs_tools"]
        or decision["intent"] in {"remember", "memory_query"}
        or is_household_query(message, store, decision)
    )
    if needs_tools:
        result = run_turn(
            message, client, store, decision=decision, history=history,
            scheduler=scheduler, approvals=approvals, bucket=bucket,
            skills=skills, file_library=file_library, artifacts=artifacts,
            image_data_uri=image_data_uri, goals=goals, avatar_store=avatar_store,
            browse=browse, user_settings=user_settings, voice_mode=voice_mode,
            document_context=document_context,
        )
        result["intent"] = decision["intent"]
        return result
    messages = _base_messages(
        store, message, history, skills=skills, decision=decision,
        image_data_uri=image_data_uri, no_tools=True,
        document_context=document_context,
    )
    with client.turn_scope():
        res = client.chat(
            "chat", messages, effort=decision.get("effort", "low"),
            max_output_tokens=1024, bucket=bucket,
        )
    if is_announcement(res.text):
        # Safety net: the tool-less step only announced a lookup it could
        # not perform. Retry once through the full tool path and report
        # the combined cost/usage so the turn is never a dead end.
        full = run_turn(
            message, client, store,
            decision={**decision, "needs_tools": True, "intent": decision["intent"]},
            history=history, scheduler=scheduler, approvals=approvals,
            bucket=bucket, skills=skills, file_library=file_library,
            artifacts=artifacts, image_data_uri=image_data_uri,
            goals=goals, avatar_store=avatar_store,
            browse=browse, user_settings=user_settings,
            document_context=document_context,
        )
        usage = dict(full.get("usage") or {})
        for key in ("input_tokens", "cached_tokens", "output_tokens", "reasoning_tokens"):
            usage[key] = int(usage.get(key, 0)) + int((res.usage or {}).get(key, 0))
        inp = usage.get("input_tokens", 0)
        result = {
            "content": full["content"],
            "cost_usd": res.cost_usd + full["cost_usd"],
            "usage": usage,
            "cache_hit_pct": (100.0 * usage.get("cached_tokens", 0) / inp) if inp else 0.0,
            "steps": full["steps"],
            "tools_used": full["tools_used"],
            "tools_detail": full["tools_detail"],
            "mode": full["mode"],
            "intent": decision["intent"],
            "retried": True,
        }
        return result
    return {
        "content": res.text,
        "cost_usd": res.cost_usd,
        "usage": res.usage,
        "cache_hit_pct": res.cache_hit_pct,
        "steps": 0,
        "tools_used": [],
        "tools_detail": [],
        "mode": res.mode,
        "intent": decision["intent"],
        "retried": False,
    }
