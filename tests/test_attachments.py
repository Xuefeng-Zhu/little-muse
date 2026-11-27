"""Attachments + Whisper tests — fakes only, no network, no live calls."""
from __future__ import annotations

import base64
import io

import pytest

from littlemuse import attachments as att
from littlemuse import connectors


def _make_txt(text: str) -> bytes:
    return text.encode()


def _make_pdf(text: str) -> bytes:
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.drawString(30, 800, text)
    c.save()
    return buf.getvalue()


def _make_docx(text: str) -> bytes:
    import docx

    doc = docx.Document()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_xlsx(cell: str) -> bytes:
    import openpyxl

    wb = openpyxl.Workbook()
    ws = wb.active
    ws["A1"] = cell
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_extract_txt_md_csv():
    assert att.extract_text("a.txt", b"hello") == "hello"
    assert att.extract_text("a.md", b"# Hi") == "# Hi"
    assert att.extract_text("a.csv", b"a,b\n1,2") == "a,b\n1,2"


def test_extract_pdf_docx_xlsx():
    assert "hello pdf" in att.extract_text("a.pdf", _make_pdf("hello pdf"))
    assert "hello docx" in att.extract_text("a.docx", _make_docx("hello docx"))
    assert "cell-val" in att.extract_text("a.xlsx", _make_xlsx("cell-val"))


def test_extract_rejects_unknown():
    with pytest.raises(ValueError):
        att.extract_text("a.exe", b"x")


def test_document_context_caps_at_20k():
    text = "x" * 25000
    out = att.document_context("a.txt", text.encode(), client=None)
    assert len(out) == att.TEXT_CAP


def test_long_doc_summarized_with_ember_low():
    seen = {}

    class FakeEmber:
        def chat(self, feature, messages, *, effort, max_output_tokens):
            seen["effort"] = effort
            seen["feature"] = feature

            class R:
                text = "short summary"
            return R()

    text = "y" * 30000
    out = att.document_context("a.txt", text.encode(), client=FakeEmber())
    assert out == "[Summary of a.txt by Little Muse]\nshort summary"
    assert seen["effort"] == "low"


def test_decode_data_uri():
    raw = b"hi"
    uri = "data:text/plain;base64," + base64.b64encode(raw).decode()
    data, media = att.decode_data_uri(uri)
    assert data == raw and media == "text/plain"


def test_classification():
    assert att.is_document("x.pdf") and att.is_document("x.DOCX")
    assert att.is_audio("x.mp3") and att.is_audio("x.webm")
    assert att.audio_content_type("x.m4a") == "audio/mp4"


# --- Whisper connector (fake transport only) ----------------------------------

class _Resp:
    def __init__(self, status=200, payload=None):
        self.status_code = status
        self._payload = payload or {}

    def json(self):
        return self._payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


def test_whisper_primary_route(monkeypatch):
    calls = []

    def fake_post(url, audio, content_type):
        calls.append((url, audio, content_type))
        return _Resp(200, {"text": "hi there"})

    monkeypatch.setattr(connectors.HuggingFaceWhisper, "_post", staticmethod(fake_post))
    w = connectors.HuggingFaceWhisper(base_url="https://api.sprites.dev/v1/gateway/huggingface/conn1")
    assert w.transcribe(b"audio-bytes", "audio/webm") == "hi there"
    assert calls[0][0].endswith("/models/openai/whisper-large-v3-turbo")
    assert calls[0][1] == b"audio-bytes" and calls[0][2] == "audio/webm"


def test_whisper_router_fallback_on_403(monkeypatch):
    urls = []

    def fake_post(url, audio, content_type):
        urls.append(url)
        if "/hf-inference/" not in url:
            return _Resp(403)
        return _Resp(200, {"text": "router text"})

    monkeypatch.setattr(connectors.HuggingFaceWhisper, "_post", staticmethod(fake_post))
    w = connectors.HuggingFaceWhisper(base_url="https://gw/hf")
    assert w.transcribe(b"a") == "router text"
    assert len(urls) == 2


def test_whisper_factory_requires_gateway():
    assert connectors.huggingface_whisper_from_env(gateway_map={}) is None
    w = connectors.huggingface_whisper_from_env(
        gateway_map={"huggingface": "https://gw/hf"})
    assert w is not None and w.base_url == "https://gw/hf"


def test_whisper_empty_audio_rejected():
    w = connectors.HuggingFaceWhisper(base_url="https://gw/hf")
    with pytest.raises(ValueError):
        w.transcribe(b"")


def test_fake_whisper_records_calls():
    fake = connectors.FakeWhisper("yo")
    assert fake.transcribe(b"x", "audio/wav") == "yo"
    assert fake.calls == [(b"x", "audio/wav")]


# --- API endpoints (TestClient, mock provider, no network) --------------------

def test_document_endpoint_extracts_text(app_client):
    import base64

    uri = "data:text/plain;base64," + base64.b64encode(b"hello attached doc").decode()
    r = app_client.post("/api/chat/attachments/document", json={"name": "notes.txt", "data": uri})
    assert r.status_code == 200, r.text
    assert r.json()["text"] == "hello attached doc"


def test_document_endpoint_rejects_exe(app_client):
    import base64

    uri = "data:application/octet-stream;base64," + base64.b64encode(b"x").decode()
    r = app_client.post("/api/chat/attachments/document", json={"name": "a.exe", "data": uri})
    assert r.status_code == 400


def test_dictation_unavailable_without_gateway(app_client):
    r = app_client.post("/api/dictation/transcribe", files={"file": ("a.mp3", b"fake-audio", "audio/mpeg")})
    assert r.status_code == 503
    assert r.json()["available"] is False


def test_dictation_engine_setting_roundtrip(app_client):
    r = app_client.get("/api/user-settings")
    assert r.json()["dictation_engine"] == "auto"
    r = app_client.put("/api/user-settings", json={"dictation_engine": "whisper"})
    assert r.json()["dictation_engine"] == "whisper"
    r = app_client.put("/api/user-settings", json={"dictation_engine": "bogus"})
    assert r.json()["dictation_engine"] == "whisper"  # invalid ignored
