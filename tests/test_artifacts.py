"""Artifacts: outline generation + all five renderers + sharing gate."""
import io

import pytest

from littlemuse.agent import execute_tool
from littlemuse.artifacts import (
    OUTLINE_SCHEMA, ArtifactStore, generate_outline, normalize_outline,
    render_docx, render_html, render_pdf, render_pptx, render_xlsx,
)
from littlemuse.ember_client import BudgetRefused

OUTLINE = {
    "title": "Weekend trip",
    "sections": [
        {"heading": "Packing", "paragraphs": ["Pack light for Mia."],
         "bullets": ["Diapers", "Snacks (peanut-free)"]},
    ],
    "tables": [
        {"heading": "Budget", "headers": ["Item", "Cost"],
         "rows": [["Oat milk", "$3"]]},
    ],
}


def test_normalize_outline_fills_defaults():
    o = normalize_outline({"title": "T"})
    assert o == {"title": "T", "sections": [], "tables": []}
    o = normalize_outline(None)
    assert o["title"] == "Untitled"


def test_render_docx_is_a_real_zip_document():
    data = render_docx(OUTLINE)
    assert data[:2] == b"PK"  # docx is a zip
    from docx import Document

    doc = Document(io.BytesIO(data))
    text = "\n".join(p.text for p in doc.paragraphs)
    assert "Weekend trip" in text and "Packing" in text
    assert doc.tables and doc.tables[0].cell(1, 1).text == "$3"


def test_render_pdf_has_text_and_pages():
    data = render_pdf(OUTLINE)
    assert data.startswith(b"%PDF")
    from pypdf import PdfReader

    text = "\n".join((p.extract_text() or "") for p in PdfReader(io.BytesIO(data)).pages)
    assert "Weekend trip" in text and "Packing" in text


def test_render_xlsx_cells():
    data = render_xlsx(OUTLINE)
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(data))
    values = [str(c.value) for row in wb.active.iter_rows() for c in row if c.value]
    assert "Weekend trip" in values and "Oat milk" in values and "$3" in values


def test_render_pptx_slides():
    data = render_pptx(OUTLINE)
    from pptx import Presentation

    prs = Presentation(io.BytesIO(data))
    assert len(prs.slides) >= 2
    texts = [sh.text for s in prs.slides for sh in s.shapes if hasattr(sh, "text")]
    assert any("Weekend trip" in t for t in texts)


def test_render_html_page_escapes():
    data = render_html({"title": "<script>x()</script>", "sections": [
        {"heading": "H & M", "paragraphs": ["a < b"], "bullets": ["one"]}],
        "tables": []})
    text = data.decode("utf-8")
    assert "<script>" not in text.replace("&lt;script&gt;", "")
    assert "&lt;script&gt;" in text and "a &lt; b" in text


def test_store_create_list_get_and_private_default(artifacts):
    item = artifacts.create("Trip PDF", "pdf", OUTLINE)
    assert item["public"] is False  # private by default
    assert artifacts.file_path(item).is_file()
    assert artifacts.get(item["id"])["title"] == "Trip PDF"
    assert len(artifacts.list_artifacts()) == 1
    with pytest.raises(ValueError):
        artifacts.create("Bad", "txt", OUTLINE)


def test_generate_outline_uses_artifact_schema_and_feature(client):
    outline = generate_outline(client, "A meal plan for the week")
    assert outline["title"] == "Little Muse sample"
    assert client.provider.last["json_schema"] is not None
    assert client.provider.last["json_schema"] == OUTLINE_SCHEMA
    assert client.provider.last["effort"] == "low"
    assert client.provider.last["prompt_cache_key"] == "littlemuse-artifact-v1"


def test_generate_outline_garbage_falls_back(client, mock):
    mock.garbage = True
    outline = generate_outline(client, "x")
    assert outline["title"] == "Untitled"


def test_artifact_tool_end_to_end(client, store, artifacts):
    out = execute_tool(
        store, "artifact_create", {"kind": "pdf", "title": "T", "prompt": "Plan"},
        client=client, artifacts=artifacts,
    )
    assert "Created artifact" in out
    assert artifacts.list_artifacts()[0]["title"] == "T"


def test_artifacts_api_and_share_approval(app_client):
    created = app_client.post("/api/artifacts", json={
        "title": "Trip page", "kind": "html", "prompt": "Trip plan"})
    assert created.status_code == 200
    item = created.json()
    assert item["public"] is False  # private page
    aid = item["id"]
    download = app_client.get(f"/api/artifacts/{aid}/download")
    assert download.status_code == 200 and b"<h1>" in download.content
    assert "Oat milk" in download.text  # rendered from the outline
    # sharing publicly needs an approval — it stays private until approved
    share = app_client.post(f"/api/artifacts/{aid}/share", json={"public": True}).json()
    assert share["shared"] is False
    approval = share["approval"]
    assert approval["kind"] == "page_share"
    assert app_client.get(f"/api/artifacts/{aid}").json()["public"] is False
    ok = app_client.post(f"/api/approvals/{approval['id']}/approve")
    assert ok.status_code == 200
    assert app_client.get(f"/api/artifacts/{aid}").json()["public"] is True


def test_artifacts_api_bad_kind_and_missing(app_client):
    r = app_client.post("/api/artifacts", json={"title": "x", "kind": "txt", "prompt": "p"})
    # generate_outline runs (mock), then create() refuses the kind
    assert r.status_code == 400
    assert app_client.get("/api/artifacts/9999").status_code == 404
