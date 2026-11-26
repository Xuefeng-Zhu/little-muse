"""Image attachments for chat (M3): browser-side-friendly downscaling.

`downscale_data_uri` takes a user-pasted/uploaded data URI (PNG/JPEG/GIF/
WebP), decodes it with Pillow, shrinks the longest side to 768px, and
re-encodes as JPEG (max quality) so the Ember call stays token-cheap.
Returns a new data URI. Pure local work — no network, no cost.
"""
from __future__ import annotations

import base64
import io

MAX_SIDE = 768
JPEG_QUALITY = int(__import__("os").environ.get("LITTLEMUSE_IMAGE_QUALITY", "75"))


def downscale_data_uri(data_uri: str, max_side: int = MAX_SIDE) -> str:
    header, _, payload = (data_uri or "").partition(",")
    if not data_uri.startswith("data:image/") or not payload:
        raise ValueError("expected an image data URI (data:image/...)")
    raw = base64.b64decode(payload, validate=False)
    if len(raw) > 8 * 1024 * 1024:
        raise ValueError("image is over the 8 MB attachment limit")
    from PIL import Image

    img = Image.open(io.BytesIO(raw))
    img.load()
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    width, height = img.size
    longest = max(width, height)
    if longest > max_side:
        scale = max_side / longest
        img = img.resize(
            (max(1, int(width * scale)), max(1, int(height * scale))),
            Image.LANCZOS,
        )
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=JPEG_QUALITY)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{encoded}"


def image_message(image_data_uri: str, caption: str) -> dict:
    """One Responses API user message with an input_image part."""
    return {
        "role": "user",
        "content": [
            {"type": "input_text", "text": caption or "Describe this image."},
            {"type": "input_image", "image_url": image_data_uri},
        ],
    }
