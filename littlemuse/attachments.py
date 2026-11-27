"""Chat attachments: extract text from documents (no network, no model).

Supported: PDF, DOCX, XLSX, CSV, TXT/MD. Caps extracted text at 20k chars;
longer documents are summarized with Ember (effort "low") when a client is
provided, otherwise truncated. Audio files are transcribed elsewhere
(Whisper connector); this module only classifies them.
"""
from __future__ import annotations

import base64
import io
import os

TEXT_CAP = 20000

DOCUMENT_EXTS = {".pdf", ".docx", ".xlsx", ".csv", ".txt", ".md"}
AUDIO_EXTS = {".m4a", ".mp3", ".wav", ".webm"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}

AUDIO_CONTENT_TYPES = {
    ".m4a": "audio/mp4", ".mp3": "audio/mpeg",
    ".wav": "audio/wav", ".webm": "audio/webm",
}


def ext_of(name: str) -> str:
    return os.path.splitext((name or "").strip().lower())[1]


def is_document(name: str) -> bool:
    return ext_of(name) in DOCUMENT_EXTS


def is_audio(name: str) -> bool:
    return ext_of(name) in AUDIO_EXTS


def is_image(name: str) -> bool:
    return ext_of(name) in IMAGE_EXTS


def audio_content_type(name: str, fallback: str = "audio/webm") -> str:
    return AUDIO_CONTENT_TYPES.get(ext_of(name), fallback)


def decode_data_uri(value: str) -> tuple[bytes, str]:
    """Decode a data URI (or bare base64) into (bytes, media type)."""
    s = (value or "").strip()
    if s.startswith("data:"):
        header, _, payload = s.partition(",")
        media = header[5:].split(";", 1)[0].strip() or "application/octet-stream"
        return base64.b64decode(payload, validate=False), media
    return base64.b64decode(s, validate=False), "application/octet-stream"


def extract_text(name: str, data: bytes) -> str:
    """Extract plain text from a document's bytes. Raises ValueError."""
    ext = ext_of(name)
    if ext in {".txt", ".md", ".csv"}:
        return data.decode("utf-8", errors="replace")
    if ext == ".pdf":
        try:
            from pypdf import PdfReader
        except Exception as exc:
            raise ValueError("PDF reading is unavailable on the server.") from exc
        reader = PdfReader(io.BytesIO(data))
        return "\n".join((p.extract_text() or "") for p in reader.pages)
    if ext == ".docx":
        try:
            import docx
        except Exception as exc:
            raise ValueError("DOCX reading is unavailable on the server.") from exc
        doc = docx.Document(io.BytesIO(data))
        parts = [p.text for p in doc.paragraphs]
        for table in doc.tables:
            for row in table.rows:
                parts.append(" | ".join(c.text for c in row.cells))
        return "\n".join(parts)
    if ext == ".xlsx":
        try:
            import openpyxl
        except Exception as exc:
            raise ValueError("XLSX reading is unavailable on the server.") from exc
        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        lines: list[str] = []
        for ws in wb.worksheets:
            for row in ws.iter_rows(values_only=True):
                cells = ["" if c is None else str(c) for c in row]
                if any(cells):
                    lines.append(" | ".join(cells))
        return "\n".join(lines)
    raise ValueError(f"Unsupported attachment type: {ext or name}")


def summarize_long(text: str, client, feature: str = "document_summarize") -> str:
    """Summarize with Ember at effort 'low'; raises on failure (caller falls back)."""
    res = client.chat(
        feature,
        [
            {"role": "system", "content": "Summarize this document faithfully and concisely for a chat assistant. Keep key facts, names, numbers and dates."},
            {"role": "user", "content": text},
        ],
        effort="low",
        max_output_tokens=512,
    )
    return (res.text or "").strip()


def document_context(name: str, data: bytes, client=None) -> str:
    """Full pipeline: extract, cap at 20k (summarize longer with Ember low first)."""
    text = extract_text(name, data).strip()
    if not text:
        raise ValueError("No readable text found in that file.")
    if len(text) <= TEXT_CAP:
        return text
    if client is not None:
        try:
            summary = summarize_long(text, client)
        except Exception:
            summary = ""
        if summary:
            return f"[Summary of {name} by Little Muse]\n{summary}"
    return text[:TEXT_CAP]
