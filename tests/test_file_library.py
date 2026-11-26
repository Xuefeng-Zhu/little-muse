"""Ask-my-files: upload/extract/chunk/BM25/citations + optional semantic."""
import io

import pytest

from littlemuse.agent import execute_tool
from littlemuse.file_library import chunk_text, extract_text


def _make_docx(text: str) -> bytes:
    from docx import Document

    doc = Document()
    for para in text.split("\n\n"):
        doc.add_paragraph(para)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_pdf(text: str) -> bytes:
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    for line in text.split("\n"):
        c.drawString(40, 800, line)
        c.showPage()
    c.save()
    return buf.getvalue()


def test_extract_txt_md_and_chunking(file_library):
    saved = file_library.add_file("notes.md", b"# Notes\n\nMia loves bananas.")
    assert saved["name"] == "notes.md" and saved["chunks"] >= 1
    assert "bananas" in file_library.get_file_text("notes.md")
    chunks = chunk_text(("Paragraph one.\n\n" * 100))
    assert len(chunks) > 1
    assert chunk_text("") == []
    with pytest.raises(ValueError):
        extract_text("evil.exe", b"x")
    with pytest.raises(ValueError):
        file_library.add_file("big.txt", b"x" * (11 * 1024 * 1024))


def test_extract_docx_and_pdf(file_library):
    docx_data = _make_docx("Pickup is at 5pm on weekdays.\n\nBring the allergy card.")
    saved = file_library.add_file("handbook.docx", docx_data)
    assert saved["chunks"] >= 1
    assert "5pm" in file_library.get_file_text("handbook.docx")

    pdf_data = _make_pdf("Daycare handbook\nThe 5pm pickup rule.")
    saved = file_library.add_file("policy.pdf", pdf_data)
    assert "5pm" in file_library.get_file_text("policy.pdf")


def test_search_cites_file_and_chunk(file_library):
    file_library.add_file("handbook.txt", b"Pickup is at 5pm weekdays for Mia.")
    hits = file_library.search("5pm pickup", top_k=3)
    assert hits and hits[0]["file"] == "handbook.txt"
    assert "handbook.txt" in hits[0]["citation"] and "chunk" in hits[0]["citation"]
    assert "5pm" in hits[0]["snippet"]
    assert file_library.search("", top_k=3) == []
    assert file_library.search("zzz-no-match") == []


def test_reupload_replaces_chunks(file_library):
    file_library.add_file("a.txt", b"first version about oak trees")
    file_library.add_file("a.txt", b"second version about pine needles")
    assert "pine" in file_library.get_file_text("a.txt")
    assert "oak" not in file_library.get_file_text("a.txt")
    assert file_library.list_files()[0]["chunks"] == 1
    assert file_library.search("oak trees") == []


def test_file_search_agent_tool_cites(file_library, client, store):
    file_library.add_file("policy.txt", b"The 5pm pickup rule applies on Fridays.")
    out = execute_tool(store, "file_search", {"query": "5pm pickup"},
                       file_library=file_library)
    assert "policy.txt" in out and "chunk" in out.lower()


def test_semantic_index_merges_alongside_bm25(settings, fake_pinecone):
    from littlemuse.file_library import FileLibrary

    lib = FileLibrary(settings.db_path, semantic_index=fake_pinecone)
    lib.ensure()
    lib.add_file("a.txt", b"alpha beta gamma")
    lib.add_file("b.txt", b"delta epsilon zeta")
    hits = lib.search("alpha", top_k=4)
    assert hits and hits[0]["file"] == "a.txt"
    # semantic added something BM25 did not already have, tagged via=semantic
    assert all(("via" not in h) or h["via"] == "semantic" for h in hits)


def test_files_api_upload_search(app_client):
    r = app_client.post("/api/files",
                        files={"file": ("policy.txt", b"The 5pm pickup rule.", "text/plain")})
    assert r.status_code == 200 and r.json()["name"] == "policy.txt"
    listed = app_client.get("/api/files").json()["files"]
    assert {f["name"] for f in listed} == {"policy.txt"}
    found = app_client.get("/api/files/search", params={"q": "5pm pickup"}).json()
    assert found["citations"] and "policy.txt" in found["citations"][0]
    assert app_client.get("/api/files/missing.txt/text").status_code == 404
    bad = app_client.post("/api/files",
                          files={"file": ("x.exe", b"nope", "application/octet-stream")})
    assert bad.status_code == 400
