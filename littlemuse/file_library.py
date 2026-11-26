"""Ask-my-files (M3): local upload -> extract -> chunk -> BM25 index.

Supported uploads: PDF, DOCX, TXT, MD. Text is extracted locally, split
into overlapping chunks, and indexed in SQLite; ``search`` runs pure-Python
BM25 over the chunks (no embeddings API, no network) and returns citations
(file + chunk number). When a Pinecone semantic index is configured it
runs alongside BM25 and results merge (BM25 first, semantic fills in).
"""
from __future__ import annotations

import math
import re
import sqlite3
import threading
import time
from collections import Counter
from pathlib import Path

from .memory import MAX_SNIPPET_TOKENS, _est_tokens, _tokens

ALLOWED_EXTENSIONS = (".pdf", ".docx", ".txt", ".md")
CHUNK_CHARS = 1200
CHUNK_OVERLAP = 200
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB

SCHEMA = """
CREATE TABLE IF NOT EXISTS library_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    ext TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL DEFAULT '',
    created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS library_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_id INTEGER NOT NULL REFERENCES library_files(id),
    idx INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_chunks_file ON library_chunks(file_id, idx);
"""


def extract_text(name: str, data: bytes) -> str:
    """Extract plain text from uploaded bytes. Raises ValueError."""
    ext = Path(name or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(f"unsupported file type {ext or '(none)'}; "
                         "upload PDF, DOCX, TXT, or MD")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError("file is over the 10 MB upload limit")
    if ext in (".txt", ".md"):
        return data.decode("utf-8", errors="replace")
    if ext == ".pdf":
        from pypdf import PdfReader
        from io import BytesIO

        reader = PdfReader(BytesIO(data))
        return "\n".join((p.extract_text() or "") for p in reader.pages)
    # .docx
    from docx import Document
    from io import BytesIO

    doc = Document(BytesIO(data))
    parts = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            parts.append(" | ".join(c.text for c in row.cells))
    return "\n".join(parts)


def chunk_text(text: str, size: int = CHUNK_CHARS, overlap: int = CHUNK_OVERLAP) -> list:
    """Sliding-window chunks over paragraph boundaries where possible."""
    text = (text or "").strip()
    if not text:
        return []
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end >= len(text):
            break
        start = max(start + 1, end - overlap)
    return chunks


class FileLibrary:
    """Uploads + BM25 search over chunked file text. SQLite-backed."""

    def __init__(self, db_path, semantic_index=None):
        self.db_path = Path(db_path)
        self.semantic_index = semantic_index
        self._lock = threading.RLock()
        self._ensured = False

    def ensure(self) -> None:
        if self._ensured:
            return
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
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

    def add_file(self, name: str, data: bytes) -> dict:
        name = Path(str(name or "")).name.strip()
        if not name:
            raise ValueError("file name is empty")
        text = extract_text(name, data)
        chunks = chunk_text(text)
        ext = Path(name).suffix.lower()
        with self._lock:
            con = self._connect()
            try:
                # Re-upload replaces the old file + chunks (FKs are off, so
                # drop the old chunks explicitly before the REPLACE).
                con.execute(
                    "DELETE FROM library_chunks WHERE file_id IN "
                    "(SELECT id FROM library_files WHERE name=?)",
                    (name,),
                )
                cur = con.execute(
                    "INSERT OR REPLACE INTO library_files (name, ext, size, text, created) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (name, ext, len(data), text, time.time()),
                )
                file_id = cur.lastrowid
                con.executemany(
                    "INSERT INTO library_chunks (file_id, idx, text) VALUES (?, ?, ?)",
                    [(file_id, i, c) for i, c in enumerate(chunks)],
                )
                con.commit()
            finally:
                con.close()
        if self.semantic_index is not None:
            for i, chunk in enumerate(chunks):
                self.semantic_index.upsert(f"{name}#{i}", chunk)
        return {"name": name, "ext": ext, "size": len(data), "chunks": len(chunks)}

    def list_files(self) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT name, ext, size, created FROM library_files ORDER BY id DESC"
                ).fetchall()
                counts = con.execute(
                    "SELECT f.name, COUNT(c.id) FROM library_files f "
                    "LEFT JOIN library_chunks c ON c.file_id=f.id GROUP BY f.id"
                ).fetchall()
            finally:
                con.close()
        counts_by_name = {r[0]: int(r[1]) for r in counts}
        return [
            {"name": r[0], "ext": r[1], "size": r[2], "created": r[3],
             "chunks": counts_by_name.get(r[0], 0)}
            for r in rows
        ]

    def get_file_text(self, name: str) -> str | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute("SELECT text FROM library_files WHERE name=?",
                                  (name,)).fetchone()
            finally:
                con.close()
        return row[0] if row else None

    def search(self, query: str, top_k: int = 5,
               max_tokens: int = MAX_SNIPPET_TOKENS) -> list:
        """BM25 over file chunks (+ optional semantic merge).

        Each hit: {file, chunk (0-based index), score, snippet,
        citation: "name, chunk 3"}."""
        qtokens = _tokens(query or "")
        if not qtokens:
            return []
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT f.name, c.idx, c.text FROM library_chunks c "
                    "JOIN library_files f ON f.id=c.file_id"
                ).fetchall()
            finally:
                con.close()
        docs = [(name, idx, text, _tokens(text)) for name, idx, text in rows]
        if not docs:
            return []
        n_docs = len(docs)
        avgdl = sum(len(t) for _, _, _, t in docs) / n_docs or 1.0
        df = Counter()
        for _, _, _, toks in docs:
            for tok in set(toks):
                df[tok] += 1
        k1, b = 1.5, 0.75
        scored = []
        for name, idx, text, toks in docs:
            tf = Counter(toks)
            dl = len(toks) or 1
            score = 0.0
            for tok in qtokens:
                if tok not in tf:
                    continue
                idf = math.log(1 + (n_docs - df[tok] + 0.5) / (df[tok] + 0.5))
                denom = tf[tok] + k1 * (1 - b + b * dl / avgdl)
                score += idf * (tf[tok] * (k1 + 1)) / denom
            if score > 0:
                scored.append((score, name, idx, text))
        scored.sort(key=lambda x: -x[0])
        results, used = [], 0
        for score, name, idx, text in scored[: max(1, top_k)]:
            snippet = text
            size = _est_tokens(snippet)
            budget = max_tokens - used
            if size > budget:
                snippet = snippet[: max(0, budget * 4)]
                size = _est_tokens(snippet)
            if size <= 0:
                continue
            used += size
            results.append({
                "file": name, "chunk": idx, "score": round(score, 4),
                "snippet": snippet,
                "citation": f"{name}, chunk {idx + 1}",
            })
            if used >= max_tokens:
                break
        if self.semantic_index is not None:
            seen = {(r["file"], r["chunk"]) for r in results}
            try:
                hits = self.semantic_index.query(query or "", top_k=top_k)
            except Exception:
                hits = []
            chunk_map = {(name, idx): text for name, idx, text in
                         [(n, i, t) for n, i, t in rows]}
            for hit in hits:
                cid = hit.get("chunk_id", "")
                if "#" not in cid:
                    continue
                fname, _, idx_str = cid.partition("#")
                try:
                    idx = int(idx_str)
                except ValueError:
                    continue
                if (fname, idx) in seen or (fname, idx) not in chunk_map:
                    continue
                text = chunk_map[(fname, idx)]
                used += _est_tokens(text)
                results.append({
                    "file": fname, "chunk": idx, "score": hit.get("score", 0.0),
                    "snippet": text, "citation": f"{fname}, chunk {idx + 1}",
                    "via": "semantic",
                })
                seen.add((fname, idx))
        return results
