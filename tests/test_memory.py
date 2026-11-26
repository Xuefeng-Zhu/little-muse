"""Memory: seed data, write/recall, fact recall, path safety, token budget."""
import pytest

from littlemuse.memory import MAX_SNIPPET_TOKENS, MemoryStore, ensure_seed


def test_seed_creates_demo_household(store):
    files = set(store.list_files())
    assert {"USER.md", "people/mia.md", "places/daycare.md", "topics/week.md"} <= files
    assert "peanut" in store.read("people/mia.md").lower()


def test_seed_idempotent(store):
    ensure_seed(store)
    store.write("USER.md", "custom")
    ensure_seed(store)
    assert store.read("USER.md") == "custom"


def test_write_and_recall(store):
    store.write("topics/probe.md", "# Probe\n\nThe xylophone stays in the hallway closet.\n")
    hits = store.search("xylophone", top_k=3)
    assert hits and hits[0]["path"] == "topics/probe.md"


def test_remember_fact_and_recall(store):
    store.remember("The family drinks oat milk")
    assert "oat milk" in store.read("USER.md")
    hits = store.search("oat milk")
    assert any(h["path"] == "USER.md" for h in hits)


def test_peanut_query_hits_mia(store):
    hits = store.search("peanut allergy Mia", top_k=3)
    assert hits and hits[0]["path"] == "people/mia.md"


def test_traversal_rejected(store):
    with pytest.raises(ValueError):
        store.read("../secret.txt")
    with pytest.raises(ValueError):
        store.write("../evil.md", "x")
    with pytest.raises(ValueError):
        store.read("/etc/passwd")


def test_snippet_token_budget(store):
    store.write("topics/huge.md", "# Huge\n\n" + ("filler word " * 5000))
    hits = store.search("filler word", top_k=5)
    total = sum(h["tokens"] for h in hits)
    assert total <= MAX_SNIPPET_TOKENS
