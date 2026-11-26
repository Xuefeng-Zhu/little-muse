"""Markdown memory store with local BM25 retrieval (M1).

The household memory lives as Markdown under data/memory/ (USER.md, people/,
places/, topics/, daily/). Retrieval is pure-Python BM25 over paragraph
chunks: no embeddings API, no network, top-k snippets within a token
budget (default 3K tokens). Sorted for demo use only; fictional data.
"""
from __future__ import annotations

import math
import re
import threading
from collections import Counter
from pathlib import Path

TOKEN_RE = re.compile(r"[a-z0-9']+")
STOPWORDS = frozenset(
    "a an the and or of to in is it you that for on with as by at from this "
    "i we my our me us he she her his it its there here what when who where "
    "how do does did will would can could should".split()
)
MAX_SNIPPET_TOKENS = 3000


def _stem(token: str) -> str:
    # crude plural handling so "peanuts" matches a "peanut" query
    return token[:-1] if len(token) > 3 and token.endswith("s") else token


def _tokens(text: str) -> list:
    return [
        _stem(t)
        for t in TOKEN_RE.findall(text.lower())
        if t not in STOPWORDS
    ]


def _est_tokens(text: str) -> int:
    return max(1, (len(text) + 3) // 4)


class MemoryStore:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self._lock = threading.Lock()

    # -- safe paths -------------------------------------------------------------
    def _resolve(self, rel: str) -> Path:
        rel = str(rel or "").strip()
        if not rel or rel.startswith(("/", "\\")) or ".." in Path(rel).parts:
            raise ValueError(f"unsafe memory path: {rel!r}")
        target = (self.root / rel).resolve()
        if not (self.root.resolve() in target.parents or target == self.root.resolve()):
            raise ValueError(f"unsafe memory path: {rel!r}")
        return target

    # -- files ------------------------------------------------------------------
    def list_files(self) -> list:
        if not self.root.exists():
            return []
        return sorted(
            str(p.relative_to(self.root))
            for p in self.root.rglob("*.md")
            if p.is_file()
        )

    def read(self, rel: str) -> str:
        target = self._resolve(rel)
        if not target.is_file():
            raise FileNotFoundError(rel)
        return target.read_text(encoding="utf-8")

    def write(self, rel: str, content: str) -> str:
        target = self._resolve(rel)
        with self._lock:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
        return str(target.relative_to(self.root))

    def remember(self, fact: str) -> str:
        fact = (fact or "").strip().rstrip(".")
        if not fact:
            raise ValueError("fact is empty")
        path = Path("USER.md")
        try:
            text = self.read(str(path))
        except FileNotFoundError:
            text = "# USER\n\n## Facts\n"
        line = f"- {fact}"
        if "## Facts" in text:
            before, after = text.split("## Facts", 1)
            text = before + "## Facts" + after.rstrip() + "\n" + line + "\n"
        else:
            text = text.rstrip() + "\n\n## Facts\n" + line + "\n"
        return self.write(str(path), text)

    # -- BM25 search --------------------------------------------------------------
    def search(self, query: str, top_k: int = 5, max_tokens: int = MAX_SNIPPET_TOKENS) -> list:
        if not (query or "").strip() or not self.root.exists():
            return []
        qtokens = _tokens(query)
        if not qtokens:
            return []
        docs = []  # (rel, chunk_text, tokens)
        for rel in self.list_files():
            try:
                text = self.read(rel)
            except (FileNotFoundError, ValueError, OSError):
                continue
            for chunk in re.split(r"\n\s*\n", text):
                chunk = chunk.strip()
                if chunk:
                    docs.append((rel, chunk, _tokens(chunk)))
        if not docs:
            return []
        n_docs = len(docs)
        avgdl = sum(len(t) for _, _, t in docs) / n_docs or 1.0
        df = Counter()
        for _, _, toks in docs:
            for tok in set(toks):
                df[tok] += 1
        k1, b = 1.5, 0.75
        scored = []
        for rel, chunk, toks in docs:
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
                scored.append((score, rel, chunk))
        scored.sort(key=lambda x: -x[0])
        results, used = [], 0
        for score, rel, chunk in scored[: max(1, top_k)]:
            size = _est_tokens(chunk)
            budget = max_tokens - used
            if size > budget:
                chunk = chunk[: max(0, budget * 4)]
                size = _est_tokens(chunk)
            if size <= 0:
                continue
            used += size
            results.append(
                {"path": rel, "score": round(score, 4), "snippet": chunk, "tokens": size}
            )
            if used >= max_tokens:
                break
        return results


# --- Fictional demo seed (the Lin household) -----------------------------------

SEED_FILES = {
    "USER.md": (
        "# USER\n\nFictional demo household — not real people.\n\n"
        "- The Lins: Alex Lin and Jordan Lin, plus toddler Mia (age 2).\n"
        "- Mia is allergic to peanuts.\n"
        "- Prefers short, practical answers.\n\n## Facts\n"
    ),
    "people/mia.md": (
        "# Mia Lin (fictional)\n\nToddler, age 2. Mia has a peanut allergy — "
        "never suggest peanut snacks for Mia. Loves bananas and books.\n"
        "Daycare pickup is usually 5pm.\n"
    ),
    "people/alex.md": (
        "# Alex Lin (fictional)\n\nParent of Mia. Commutes by bus on "
        "Tuesdays and Thursdays. Pays school fees monthly.\n"
    ),
    "people/jordan.md": (
        "# Jordan Lin (fictional)\n\nParent of Mia. Cooks most weeknight "
        "dinners. Shops for groceries on Sunday mornings.\n"
    ),
    "places/daycare.md": (
        "# Little Lanterns Daycare (fictional)\n\nMia attends Little Lanterns "
        "daycare, weekdays 8am–5pm. Daycare handbook covers allergy policy, "
        "illness exclusion, and the 5pm pickup rule.\n"
    ),
    "places/market.md": (
        "# Corner Market (fictional)\n\nNeighborhood grocery. Sunday shop: "
        "rice, eggs, vegetables, fruit, oat milk. Open 9am–9pm daily.\n"
    ),
    "topics/week.md": (
        "# This week (fictional)\n\nMonday: Mia's vaccinations. Wednesday: "
        "parents' early finish. Friday: daycare early pickup.\n"
    ),
    "topics/budget-notes.md": (
        "# Budget notes (fictional)\n\nHousehold product budget: $10 total, "
        "hard stop $8. At 80% the assistant goes terse; at 100% read-only.\n"
    ),
    "daily/2026-11-26.md": (
        "# 2026-11-26 (fictional)\n\nDemo day. Alex asked about Mia's allergy; "
        "saved to people/mia.md and recalled correctly.\n"
    ),
}


def ensure_seed(store: MemoryStore) -> None:
    """Fill in any missing fictional demo memory files. Idempotent, and
    heals a partial seed without clobbering existing content."""
    store.root.mkdir(parents=True, exist_ok=True)
    for rel, content in SEED_FILES.items():
        try:
            store.read(rel)
        except FileNotFoundError:
            store.write(rel, content)
