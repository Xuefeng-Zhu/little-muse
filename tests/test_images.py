"""Image understanding: downscale + input_image through ember_client."""
import base64
import io

import pytest

from littlemuse.agent import run_turn
from littlemuse.images import downscale_data_uri, image_message


def _png(w: int, h: int) -> str:
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (w, h), "red").save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def test_downscale_shrinks_long_side():
    small = downscale_data_uri(_png(2000, 1000))
    assert small.startswith("data:image/jpeg;base64,")
    raw = base64.b64decode(small.split(",", 1)[1])
    from PIL import Image

    img = Image.open(io.BytesIO(raw))
    assert max(img.size) <= 768


def test_downscale_small_image_unchanged_size():
    out = downscale_data_uri(_png(100, 80))
    raw = base64.b64decode(out.split(",", 1)[1])
    from PIL import Image

    img = Image.open(io.BytesIO(raw))
    assert img.size == (100, 80)


def test_downscale_rejects_non_images():
    with pytest.raises(ValueError):
        downscale_data_uri("data:text/plain;base64,aGk=")
    with pytest.raises(ValueError):
        downscale_data_uri("")


def test_image_message_shape():
    msg = image_message("data:image/jpeg;base64,xyz", "What is this?")
    parts = msg["content"]
    assert parts[0]["type"] == "input_text"
    assert parts[1] == {"type": "input_image", "image_url": "data:image/jpeg;base64,xyz"}


def test_image_goes_through_ember_client_with_receipt(client, store, mock):
    out = run_turn(
        "What is in this photo?", client, store,
        image_data_uri=_png(400, 300),
    )
    assert "photo" in out["content"].lower()
    assert out["cost_usd"] > 0  # the image call is priced in the receipt
    assert mock.last["prompt_cache_key"] == "littlemuse-chat-v1"
    flat = str(mock.last["messages"]).lower()
    assert "input_image" in flat


def test_chat_api_accepts_image(app_client):
    r = app_client.post("/api/chat", json={
        "message": "What is in this photo?", "image": _png(120, 90)})
    assert r.status_code == 200
    assert "photo" in r.json()["content"].lower()
    bad = app_client.post("/api/chat", json={
        "message": "hi", "image": "data:text/csv;base64,aGk="})
    assert bad.status_code == 400
