"""Artifacts (M3): DOCX / PDF / XLSX / PPTX / HTML Pages.

The model writes the CONTENT, never the files: ``generate_outline``
asks Ember for a structured JSON outline (one call, feature "artifact",
json_schema) and a local renderer turns the outline into the file.
DOCX (python-docx), PDF (reportlab), XLSX (openpyxl), PPTX
(python-pptx), and HTML Pages are all generated locally. HTML Pages are
private by default; making one public needs an approval (kind
``page_share``).
"""
from __future__ import annotations

import html
import json
import re
import sqlite3
import threading
import time
from pathlib import Path

ARTIFACT_KINDS = ("docx", "pdf", "xlsx", "pptx", "html")

OUTLINE_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "heading": {"type": "string"},
                    "paragraphs": {"type": "array", "items": {"type": "string"}},
                    "bullets": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["heading", "paragraphs", "bullets"],
                "additionalProperties": False,
            },
        },
        "tables": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "heading": {"type": "string"},
                    "headers": {"type": "array", "items": {"type": "string"}},
                    "rows": {
                        "type": "array",
                        "items": {"type": "array", "items": {"type": "string"}},
                    },
                },
                "required": ["heading", "headers", "rows"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["title", "sections", "tables"],
    "additionalProperties": False,
}

SAMPLE_OUTLINE = {
    "title": "Little Muse sample",
    "sections": [
        {"heading": "What this is",
         "paragraphs": ["A sample outline produced by the mock model."],
         "bullets": ["One bullet point from the mock"]},
    ],
    "tables": [
        {"heading": "Demo table",
         "headers": ["Item", "Note"],
         "rows": [["Oat milk", "for the Lin family"]]},
    ],
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS artifacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    path TEXT NOT NULL,
    outline TEXT NOT NULL DEFAULT '',
    public INTEGER NOT NULL DEFAULT 0,
    created REAL NOT NULL
);
"""


def normalize_outline(outline: dict) -> dict:
    outline = outline or {}
    sections = []
    for s in outline.get("sections") or []:
        sections.append({
            "heading": str(s.get("heading") or ""),
            "paragraphs": [str(p) for p in (s.get("paragraphs") or [])],
            "bullets": [str(b) for b in (s.get("bullets") or [])],
        })
    tables = []
    for t in outline.get("tables") or []:
        tables.append({
            "heading": str(t.get("heading") or ""),
            "headers": [str(h) for h in (t.get("headers") or [])],
            "rows": [[str(c) for c in r] for r in (t.get("rows") or [])],
        })
    return {"title": str(outline.get("title") or "Untitled"),
            "sections": sections, "tables": tables}


# --- renderers ------------------------------------------------------------------
# Each returns bytes. Lazy imports: a missing optional renderer only fails
# when that artifact kind is actually requested.

def render_docx(outline: dict) -> bytes:
    from docx import Document
    from io import BytesIO

    doc = Document()
    doc.add_heading(normalize_outline(outline)["title"], level=0)
    o = normalize_outline(outline)
    for section in o["sections"]:
        if section["heading"]:
            doc.add_heading(section["heading"], level=1)
        for paragraph in section["paragraphs"]:
            doc.add_paragraph(paragraph)
        for bullet in section["bullets"]:
            doc.add_paragraph(bullet, style="List Bullet")
    for table in o["tables"]:
        if table["heading"]:
            doc.add_heading(table["heading"], level=1)
        cols = max(len(table["headers"]), 1)
        doc_table = doc.add_table(rows=1, cols=cols)
        for i, header in enumerate(table["headers"]):
            doc_table.rows[0].cells[i].text = header
        for row in table["rows"]:
            cells = doc_table.add_row().cells
            for i, value in enumerate(row[:cols]):
                cells[i].text = value
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def render_pdf(outline: dict) -> bytes:
    from io import BytesIO

    from reportlab.lib.pagesizes import LETTER
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table

    o = normalize_outline(outline)
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=LETTER)
    styles = getSampleStyleSheet()
    story = [Paragraph(html.escape(o["title"]), styles["Title"])]
    for section in o["sections"]:
        story.append(Spacer(1, 12))
        if section["heading"]:
            story.append(Paragraph(html.escape(section["heading"]), styles["Heading1"]))
        for paragraph in section["paragraphs"]:
            story.append(Paragraph(html.escape(paragraph), styles["Normal"]))
        for bullet in section["bullets"]:
            story.append(Paragraph(html.escape(bullet), styles["Bullet"]))
    for table in o["tables"]:
        story.append(Spacer(1, 12))
        if table["heading"]:
            story.append(Paragraph(html.escape(table["heading"]), styles["Heading1"]))
        data = [table["headers"]] + [
            [str(c) for c in row] for row in table["rows"]
        ]
        story.append(Table(data, repeatRows=1))
    doc.build(story)
    return buf.getvalue()


def render_xlsx(outline: dict) -> bytes:
    from io import BytesIO

    from openpyxl import Workbook

    o = normalize_outline(outline)
    wb = Workbook()
    ws = wb.active
    ws.append([o["title"]])
    for section in o["sections"]:
        if section["heading"]:
            ws.append([section["heading"]])
        for paragraph in section["paragraphs"]:
            ws.append([paragraph])
        for bullet in section["bullets"]:
            ws.append([f"- {bullet}"])
    for table in o["tables"]:
        if table["heading"]:
            ws.append([table["heading"]])
        if table["headers"]:
            ws.append(table["headers"])
        for row in table["rows"]:
            ws.append(row)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def render_pptx(outline: dict) -> bytes:
    from io import BytesIO

    from pptx import Presentation

    o = normalize_outline(outline)
    prs = Presentation()
    title_slide = prs.slides.add_slide(prs.slide_layouts[0])
    title_slide.shapes.title.text = o["title"]
    if o["sections"]:
        title_slide.placeholders[1].text = o["sections"][0]["heading"]
    for section in o["sections"][1:]:
        slide = prs.slides.add_slide(prs.slide_layouts[1])
        slide.shapes.title.text = section["heading"]
        body = slide.shapes.placeholders[1].text_frame
        first = True
        for text in section["paragraphs"] + section["bullets"]:
            if first:
                body.text = text
                first = False
            else:
                body.add_paragraph().text = text
    for table in o["tables"]:
        slide = prs.slides.add_slide(prs.slide_layouts[5])
        slide.shapes.title.text = table["heading"] or "Table"
        cols = max(len(table["headers"]), 1)
        rows = 1 + len(table["rows"])
        graphic = slide.shapes.add_table(rows, cols,
                                         _inch(1), _inch(1), _inch(6), _inch(3))
        t = graphic.table
        for i, header in enumerate(table["headers"]):
            t.cell(0, i).text = header
        for r, row in enumerate(table["rows"], start=1):
            for i, value in enumerate(row[:cols]):
                t.cell(r, i).text = value
    buf = BytesIO()
    prs.save(buf)
    return buf.getvalue()


def _inch(n: float) -> int:
    from pptx.util import Inches

    return Inches(n)


def render_html(outline: dict) -> bytes:
    o = normalize_outline(outline)
    parts = [
        "<!doctype html>", '<html lang="en"><head><meta charset="utf-8">',
        f"<title>{html.escape(o['title'])}</title>",
        "<style>body{font:16px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;"
        "max-width:760px;margin:2rem auto;padding:0 1rem;color:#241f1a}"
        "table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}"
        "</style></head><body>",
        f"<h1>{html.escape(o['title'])}</h1>",
    ]
    for section in o["sections"]:
        if section["heading"]:
            parts.append(f"<h2>{html.escape(section['heading'])}</h2>")
        for paragraph in section["paragraphs"]:
            parts.append(f"<p>{html.escape(paragraph)}</p>")
        if section["bullets"]:
            parts.append("<ul>")
            for bullet in section["bullets"]:
                parts.append(f"<li>{html.escape(bullet)}</li>")
            parts.append("</ul>")
    for table in o["tables"]:
        if table["heading"]:
            parts.append(f"<h2>{html.escape(table['heading'])}</h2>")
        parts.append("<table>")
        if table["headers"]:
            parts.append("<tr>" + "".join(
                f"<th>{html.escape(h)}</th>" for h in table["headers"]) + "</tr>")
        for row in table["rows"]:
            parts.append("<tr>" + "".join(
                f"<td>{html.escape(str(c))}</td>" for c in row) + "</tr>")
        parts.append("</table>")
    parts.append("</body></html>")
    return "\n".join(parts).encode("utf-8")


RENDERERS = {
    "docx": render_docx, "pdf": render_pdf, "xlsx": render_xlsx,
    "pptx": render_pptx, "html": render_html,
}


def generate_outline(client, prompt: str, *, bucket: str | None = None) -> dict:
    """One Ember call (feature "artifact", effort low) for a JSON outline."""
    res = client.chat(
        "artifact",
        [
            {"role": "system",
             "content": "You build household documents. Return ONLY a JSON "
                        "outline with keys title, sections (heading, "
                        "paragraphs, bullets) and tables (heading, headers, "
                        "rows)."},
            {"role": "user", "content": prompt},
        ],
        effort="low", max_output_tokens=2048, json_schema=OUTLINE_SCHEMA,
        bucket=bucket,
    )
    try:
        parsed = json.loads(res.text or "{}")
    except (ValueError, TypeError):
        parsed = {}
    outline = normalize_outline(parsed)
    outline["cost_usd"] = res.cost_usd
    outline["usage"] = res.usage
    return outline


# --- store ----------------------------------------------------------------------

class ArtifactStore:
    """Artifacts on disk + metadata in SQLite. Pages private by default."""

    def __init__(self, db_path, root):
        self.db_path = Path(db_path)
        self.root = Path(root)
        self._lock = threading.RLock()
        self._ensured = False

    def ensure(self) -> None:
        if self._ensured:
            return
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.root.mkdir(parents=True, exist_ok=True)
        with self._lock:
            if self._ensured:
                return
            con = sqlite3.connect(str(self.db_path))
            try:
                con.executescript(SCHEMA)
                con.commit()
            finally:
                con.close()
            self._ensured = True

    def _connect(self):
        self.ensure()
        return sqlite3.connect(str(self.db_path))

    def create(self, title: str, kind: str, outline: dict) -> dict:
        if kind not in ARTIFACT_KINDS:
            raise ValueError(f"kind must be one of {ARTIFACT_KINDS}; got {kind!r}")
        outline = normalize_outline(outline)
        data = RENDERERS[kind](outline)
        slug = re.sub(r"[^a-z0-9]+", "-", (title or "artifact").lower()).strip("-") or "artifact"
        filename = f"{slug}.{kind}"
        target = self.root / filename
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO artifacts (title, kind, path, outline, public, created) "
                    "VALUES (?, ?, ?, ?, 0, ?)",
                    (title or outline["title"], kind, filename,
                     json.dumps(outline), time.time()),
                )
                con.commit()
                row_id = cur.lastrowid
            finally:
                con.close()
            target.write_bytes(data)
            return self.get(row_id)

    @staticmethod
    def _row(r) -> dict:
        return {"id": r[0], "title": r[1], "kind": r[2], "path": r[3],
                "outline": json.loads(r[4]), "public": bool(r[5]),
                "created": r[6]}

    def get(self, artifact_id: int) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, title, kind, path, outline, public, created "
                    "FROM artifacts WHERE id=?", (artifact_id,),
                ).fetchone()
            finally:
                con.close()
        return self._row(row) if row else None

    def list_artifacts(self) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, title, kind, path, outline, public, created "
                    "FROM artifacts ORDER BY id DESC"
                ).fetchall()
            finally:
                con.close()
        return [self._row(r) for r in rows]

    def set_public(self, artifact_id: int, public: bool) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                con.execute("UPDATE artifacts SET public=? WHERE id=?",
                            (1 if public else 0, artifact_id))
                con.commit()
            finally:
                con.close()
        return self.get(artifact_id)

    def file_path(self, artifact: dict):
        return self.root / artifact["path"]
