"""Avatar profile: GET/PUT validation, photo upload, agent tool (MockEmber)."""
import io

from PIL import Image

from littlemuse.agent import handle_chat, run_turn
from littlemuse.avatar import AvatarStore


def _img_bytes(fmt="PNG", size=(480, 480)):
    buf = io.BytesIO()
    Image.new("RGB", size, (200, 120, 80)).save(buf, format=fmt)
    return buf.getvalue()


def test_get_default(app_client):
    r = app_client.get("/api/profile/avatar")
    assert r.status_code == 200
    d = r.json()
    assert d["kind"] == "svg"
    assert d["character"] == "boone"
    assert d["name"] == "Little Muse"
    assert d["photo"] is None


def test_put_validates(app_client):
    bad_char = app_client.put("/api/profile/avatar", json={"character": "dragon"})
    assert bad_char.status_code == 400
    # color is accepted and ignored for compatibility (illustrated frames).
    ignored = app_client.put("/api/profile/avatar", json={"color": "#123456"})
    assert ignored.status_code == 200
    bad_name = app_client.put("/api/profile/avatar", json={"name": "   "})
    assert bad_name.status_code == 400
    long_name = app_client.put("/api/profile/avatar", json={"name": "x" * 41})
    assert long_name.status_code == 400
    bad_kind = app_client.put("/api/profile/avatar", json={"kind": "weird"})
    assert bad_kind.status_code == 400

    ok = app_client.put(
        "/api/profile/avatar",
        json={"character": "dino", "color": "#A8E6CF", "name": "Rex"},
    )
    assert ok.status_code == 200
    d = ok.json()
    assert d["character"] == "dino"
    assert d["name"] == "Rex"
    # persists across GET
    assert app_client.get("/api/profile/avatar").json()["name"] == "Rex"


def test_photo_upload_type_size_and_downscale(app_client):
    # wrong type
    bad_type = app_client.post(
        "/api/profile/avatar/photo",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_type.status_code == 400
    # oversize (>2MB)
    big = app_client.post(
        "/api/profile/avatar/photo",
        files={"file": ("big.png", b"x" * (2 * 1024 * 1024 + 1), "image/png")},
    )
    assert big.status_code == 400
    # not an image
    not_img = app_client.post(
        "/api/profile/avatar/photo",
        files={"file": ("fake.png", b"\x89PNG not really", "image/png")},
    )
    assert not_img.status_code == 400
    # valid upload is downscaled to <=256 on the longest side
    raw = _img_bytes(size=(1024, 1024))
    ok = app_client.post(
        "/api/profile/avatar/photo",
        files={"file": ("me.png", raw, "image/png")},
    )
    assert ok.status_code == 200
    assert ok.json()["kind"] == "photo"
    got = app_client.get("/api/profile/avatar/photo")
    assert got.status_code == 200
    img = Image.open(io.BytesIO(got.content))
    assert max(img.size) <= 256
    assert app_client.get("/api/profile/avatar").json()["photo"] == "/api/profile/avatar/photo"


def test_agent_tool_updates_avatar(client, settings, store):
    avatar_store = AvatarStore(settings.db_path, settings.data_dir)
    result = run_turn(
        "Change your avatar to a dino named Rex", client, store,
        avatar_store=avatar_store,
    )
    assert "avatar_update" in result["tools_used"]
    current = avatar_store.get()
    assert current["character"] == "dino"
    assert current["name"] == "Rex"


def test_agent_tool_via_handle_chat(app_client, settings):
    # End-to-end through the mock app path.
    store = app_client.app.state.store
    avatar_store = app_client.app.state.avatar_store
    result = handle_chat(
        "change your avatar to a teal dinosaur named Rex",
        app_client.app.state.client, store, avatar_store=avatar_store,
    )
    assert "avatar_update" in result["tools_used"]
    assert avatar_store.get()["character"] == "dino"


def test_put_survives_new_store_instance(settings):
    s1 = AvatarStore(settings.db_path, settings.data_dir)
    s1.ensure()
    s1.update(character="cat", name="Mia-helper")
    s2 = AvatarStore(settings.db_path, settings.data_dir)
    assert s2.get()["character"] == "cat"


def test_phrase_mapping(settings):
    store = AvatarStore(settings.db_path, settings.data_dir)
    store.ensure()
    for phrase, expected in [
        ("teal dinosaur", "dino"),
        ("robot", "bot"),
        ("kitty", "cat"),
        ("plant", "cactus"),
        ("cactus", "cactus"),
        ("cloud", "cloud"),
        ("boone", "boone"),
    ]:
        store.update(character=phrase)
        assert store.get()["character"] == expected


def test_migration_of_legacy_values(settings):
    import sqlite3

    store = AvatarStore(settings.db_path, settings.data_dir)
    store.ensure()
    store.update(character="boone")
    conn = sqlite3.connect(str(settings.db_path))
    conn.execute(
        "UPDATE avatar_profile SET character = ? WHERE id = 1", ("dinosaur",)
    )
    conn.commit()
    conn.close()
    # get() migrates legacy alias values to the nearest illustrated id.
    assert store.get()["character"] == "dino"
    conn = sqlite3.connect(str(settings.db_path))
    conn.execute(
        "UPDATE avatar_profile SET character = ? WHERE id = 1", ("something-old",)
    )
    conn.commit()
    conn.close()
    assert store.get()["character"] == "boone"
