"""Skills: Markdown playbooks the agent can load and follow (M3).

A skill is a Markdown file with front matter:

    ---
    name: weekly-meal-plan
    description: Plan the week's dinners with an allergy check.
    triggers: [meal plan, dinners, what should we eat]
    ---

    # Weekly meal plan
    ...playbook body...

Built-ins ship in ``littlemuse/skill_builtins/`` and are seeded into the
user skills dir (default ``data/skills/``, ``LITTLEMUSE_SKILLS_DIR``) on
first run; users can read, create, and edit skills there. The router can
pick a skill by matching triggers against the message; the agent loads
skills with the ``skill_list`` / ``skill_load`` tools.
"""
from __future__ import annotations

import re
import threading
from pathlib import Path

BUILTINS_DIR = Path(__file__).parent / "skill_builtins"
_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9\-]{0,63}$")


def parse_skill(text: str) -> dict:
    """Parse front matter + body. Raises ValueError on bad front matter."""
    text = text or ""
    if not text.startswith("---"):
        raise ValueError("skill must start with --- YAML front matter ---")
    parts = text.split("---", 2)
    if len(parts) < 3:
        raise ValueError("skill front matter is not closed with ---")
    front, body = parts[1], parts[2]
    name = description = ""
    triggers: list[str] = []
    for line in front.strip().splitlines():
        if ":" not in line:
            continue
        key, _, value = line.partition(":")
        key, value = key.strip(), value.strip()
        if key == "name":
            name = value
        elif key == "description":
            description = value
        elif key == "triggers":
            value = value.strip()
            if value.startswith("[") and value.endswith("]"):
                triggers = [
                    t.strip().strip("\"'") for t in value[1:-1].split(",") if t.strip()
                ]
            elif value:
                triggers = [value]
    if not _NAME_RE.match(name or ""):
        raise ValueError(f"bad skill name {name!r} (use lowercase letters, digits, -)")
    if not description:
        raise ValueError("skill needs a description in front matter")
    return {"name": name, "description": description, "triggers": triggers,
            "body": body.strip()}


def format_skill(skill: dict) -> str:
    triggers = ", ".join(skill.get("triggers") or [])
    return (
        f"---\nname: {skill['name']}\ndescription: {skill['description']}\n"
        f"triggers: [{triggers}]\n---\n\n{skill.get('body', '')}\n"
    )


class SkillStore:
    """Filesystem-backed skills. One <name>.md per skill."""

    def __init__(self, root):
        self.root = Path(root).resolve()
        self._lock = threading.Lock()

    # -- seeding ---------------------------------------------------------------
    def ensure_seed(self) -> None:
        """Copy shipped built-ins into the user dir (never overwriting)."""
        if not BUILTINS_DIR.is_dir():
            return
        self.root.mkdir(parents=True, exist_ok=True)
        for src in sorted(BUILTINS_DIR.glob("*.md")):
            dest = self.root / src.name
            if not dest.exists():
                dest.write_text(src.read_text(encoding="utf-8"), encoding="utf-8")

    # -- CRUD --------------------------------------------------------------------
    def _path(self, name: str) -> Path:
        if not _NAME_RE.match(name or ""):
            raise ValueError(f"invalid skill name {name!r}")
        return self.root / f"{name}.md"

    def list_skills(self) -> list:
        self.ensure_seed()
        if not self.root.is_dir():
            return []
        out = []
        for path in sorted(self.root.glob("*.md")):
            try:
                parsed = parse_skill(path.read_text(encoding="utf-8"))
            except (ValueError, OSError):
                continue  # skip malformed skills; never fail the listing
            parsed["path"] = f"skills/{path.name}"
            out.append(parsed)
        return out

    def get(self, name: str) -> dict | None:
        self.ensure_seed()
        try:
            path = self._path(name)
        except ValueError:
            return None
        if not path.is_file():
            return None
        parsed = parse_skill(path.read_text(encoding="utf-8"))
        parsed["path"] = f"skills/{path.name}"
        return parsed

    def create_or_update(self, content: str) -> dict:
        """Save a skill from full Markdown text (front matter included)."""
        parsed = parse_skill(content)
        try:
            path = self._path(parsed["name"])
        except ValueError as exc:
            raise ValueError(str(exc)) from exc
        with self._lock:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(format_skill(parsed), encoding="utf-8")
        parsed["path"] = f"skills/{path.name}"
        return parsed

    def delete(self, name: str) -> bool:
        try:
            path = self._path(name)
        except ValueError:
            return False
        if not path.is_file():
            return False
        path.unlink()
        return True

    def pick(self, message: str) -> dict | None:
        """Best skill whose trigger appears in the message, else None."""
        low = (message or "").lower()
        if not low.strip():
            return None
        best, best_len = None, 0
        for skill in self.list_skills():
            for trigger in skill.get("triggers") or []:
                t = trigger.strip().lower()
                if t and t in low and len(t) > best_len:
                    best, best_len = skill, len(t)
        return best
