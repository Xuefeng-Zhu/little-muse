"""Avatar profile: persisted choice for the flat illustrated avatar.

Stores one row: kind (svg|photo), character, display name,
and the uploaded photo path under data/profile/. Pure local, no model cost.

Every built-in character renders from illustrated frames in
littlemuse/static/avatars/{character}-{frame}-{128,384}.webp with fixed
colors, so there is no color parameter (accepted and ignored for compat).
"""
from __future__ import annotations

import io
import sqlite3
from pathlib import Path

CHARACTERS = ("boone", "cactus", "dino", "cat", "bot", "cloud")
AVATAR_FRAMES = ("idle", "thinking", "working", "happy", "talk")
# Deprecated hood/accent colors, kept only so the stored column and any
# pending `color` argument keep parsing. Illustrated frames have fixed colors.
COLORS = ("#FFF3D6", "#FFC4D6", "#A8E6CF", "#A8D8EA", "#D5B8E8", "#FFD9B3")
# Ordered longest-first so "cactus" wins over "cat" and "dinosaur" over "dino".
CHARACTER_ALIASES = (
    ("dinosaur", "dino"),
    ("robot", "bot"),
    ("kitty", "cat"),
    ("cactus", "cactus"),
    ("plant", "cactus"),
    ("cloud", "cloud"),
    ("boone", "boone"),
    ("dino", "dino"),
    ("cat", "cat"),
    ("bot", "bot"),
)


def map_character_phrase(value: str | None) -> str | None:
    """Map free text like 'teal dinosaur' or 'kitty' to a character id."""
    if value is None:
        return None
    low = str(value).strip().lower()
    if not low:
        return None
    if low in CHARACTERS:
        return low
    for alias, candidate in CHARACTER_ALIASES:
        if alias in low:
            return candidate
    return None


def normalize_character(value: str | None) -> str:
    """Nearest illustrated id for a stored/legacy value (boone fallback)."""
    return map_character_phrase(value) or "boone"
DEFAULT_NAME = "Little Muse"
MAX_NAME = 40
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
UPLOAD_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
PHOTO_MAX_SIDE = 256


def _downscale_to_256(data: bytes, ext: str) -> bytes:
    from PIL import Image

    img = Image.open(io.BytesIO(data))
    img.load()
    fmt = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".webp": "WEBP"}[ext]
    if fmt == "JPEG" and img.mode != "RGB":
        img = img.convert("RGB")
    longest = max(img.size)
    if longest > PHOTO_MAX_SIDE:
        scale = PHOTO_MAX_SIDE / longest
        img = img.resize(
            (max(1, int(img.width * scale)), max(1, int(img.height * scale))),
            Image.LANCZOS,
        )
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


class AvatarStore:
    """Single-row profile stored in the app SQLite DB."""

    def __init__(self, db_path: Path, data_dir: Path):
        self.db_path = Path(db_path)
        self.data_dir = Path(data_dir)
        self.profile_dir = self.data_dir / "profile"

    def _conn(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        conn.execute(
            "CREATE TABLE IF NOT EXISTS avatar_profile ("
            " id INTEGER PRIMARY KEY CHECK (id = 1),"
            " kind TEXT NOT NULL DEFAULT 'svg',"
            " character TEXT NOT NULL DEFAULT 'boone',"
            " color TEXT NOT NULL DEFAULT '#FFF3D6',"
            " name TEXT NOT NULL DEFAULT 'Little Muse',"
            " photo TEXT)"
        )
        conn.commit()
        return conn

    def ensure(self) -> None:
        self.profile_dir.mkdir(parents=True, exist_ok=True)
        with self._conn() as conn:
            row = conn.execute(
                "SELECT character FROM avatar_profile WHERE id = 1"
            ).fetchone()
            if row is not None:
                migrated = normalize_character(row["character"])
                if migrated != row["character"]:
                    conn.execute(
                        "UPDATE avatar_profile SET character = ? WHERE id = 1",
                        (migrated,),
                    )
            conn.commit()

    def get(self) -> dict:
        with self._conn() as conn:
            row = conn.execute(
                "SELECT kind, character, color, name, photo FROM avatar_profile WHERE id = 1"
            ).fetchone()
            if row is None:
                return {
                    "kind": "svg", "character": "boone", "color": COLORS[0],
                    "name": DEFAULT_NAME, "photo": None,
                }
            data = {k: row[k] for k in row.keys()}
            migrated = normalize_character(data.get("character"))
            if migrated != data.get("character"):
                data["character"] = migrated
                conn.execute(
                    "UPDATE avatar_profile SET character = ? WHERE id = 1",
                    (migrated,),
                )
                conn.commit()
            if data.get("photo") or (data.get("kind") == "photo" and self.photo_path() is not None):
                data["photo"] = "/api/profile/avatar/photo"
            return data

    def update(self, character=None, color=None, name=None, kind=None, **_ignored) -> dict:
        # `color` is accepted and ignored — illustrated frames have fixed colors.
        del color, _ignored
        current = self.get()
        if character is not None:
            mapped = map_character_phrase(character)
            if mapped is None:
                raise ValueError(
                    f"unknown character {character!r}; must be one of {', '.join(CHARACTERS)}"
                )
            current["character"] = mapped
        if name is not None:
            name = str(name).strip()
            if not name:
                raise ValueError("name must not be empty")
            if len(name) > MAX_NAME:
                raise ValueError(f"name must be at most {MAX_NAME} characters")
            current["name"] = name
        if kind is not None:
            kind = str(kind).strip().lower()
            if kind not in ("svg", "photo"):
                raise ValueError("kind must be 'svg' or 'photo'")
            current["kind"] = kind
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO avatar_profile (id, kind, character, color, name, photo)"
                " VALUES (1, ?, ?, ?, ?, ?)"
                " ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,"
                " character=excluded.character, color=excluded.color,"
                " name=excluded.name, photo=excluded.photo",
                (
                    current["kind"], current["character"], current["color"],
                    current["name"],
                    # photo stored as filename only; get() rewrites to a URL.
                    self._photo_filename(current.get("photo")),
                ),
            )
            conn.commit()
        return self.get()

    def _photo_filename(self, value) -> str | None:
        if not value:
            return None
        if value == "/api/profile/avatar/photo":
            return (self.profile_dir / "photo.png").name if (self.profile_dir / "photo.png").is_file() else \
                (self.profile_dir / "photo.jpg").name if (self.profile_dir / "photo.jpg").is_file() else "photo.png"
        return Path(str(value)).name

    def save_photo(self, data: bytes, filename: str) -> dict:
        ext = Path(filename or "").suffix.lower()
        if ext not in UPLOAD_EXTS:
            raise ValueError(
                "unsupported image type; use .png, .jpg, .jpeg, or .webp"
            )
        if len(data) > MAX_UPLOAD_BYTES:
            raise ValueError("image must be at most 2 MB")
        if not data:
            raise ValueError("image is empty")
        try:
            from PIL import Image

            Image.open(io.BytesIO(data)).load()
        except Exception as exc:
            raise ValueError(f"could not read image: {exc}") from exc
        self.profile_dir.mkdir(parents=True, exist_ok=True)
        stored = _downscale_to_256(data, ext)
        # Normalise JPEG/WebP extensions for the saved file.
        save_ext = ".jpg" if ext in (".jpg", ".jpeg") else ext
        path = self.profile_dir / f"photo{save_ext}"
        path.write_bytes(stored)
        for old in self.profile_dir.glob("photo.*"):
            if old != path:
                try:
                    old.unlink()
                except OSError:
                    pass
        return self.update(kind="photo")

    def photo_path(self) -> Path | None:
        self.ensure()
        for ext in (".png", ".jpg", ".webp"):
            p = self.profile_dir / f"photo{ext}"
            if p.is_file():
                return p
        return None
