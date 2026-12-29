"""Run from avatar-server: pip install -r requirements.txt gradio pytest httpx && pytest

The Space is replaced by a real local Gradio server with the same interface as
zerogpu/app.py, so the upload and download go through the real gradio_client.
"""
import io
import os
import sys
from pathlib import Path

import gradio as gr
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import app as avatar_app  # noqa: E402

AUTH = {"Authorization": "Bearer secret"}
STYLE = avatar_app.STYLES[1]


def png(color=(255, 0, 0)):
    out = io.BytesIO()
    Image.new("RGB", (640, 480), color).save(out, format="PNG")
    return out.getvalue()


@pytest.fixture(scope="module")
def space():
    def generate(photo, style, consent):
        if not consent or style not in avatar_app.STYLES:
            raise gr.Error("bad input")
        if photo.getpixel((5, 5))[1] > 200:
            raise gr.Error("Image rejected")
        return ImageOps.invert(photo.convert("RGB"))

    demo = gr.Interface(
        generate,
        [gr.Image(type="pil"), gr.Dropdown(avatar_app.STYLES), gr.Checkbox()],
        gr.Image(type="pil"),
        api_name="predict",
    )
    _, url, _ = demo.launch(prevent_thread_lock=True, quiet=True)
    yield url
    demo.close()


@pytest.fixture
def client(space, monkeypatch):
    monkeypatch.setenv("AVATAR_API_KEY", "secret")
    monkeypatch.setenv("HF_SPACE_ID", space)
    monkeypatch.setenv("HF_TOKEN", "hf_dummy")
    avatar_app.reset_client()
    yield TestClient(avatar_app.app)
    avatar_app.reset_client()


def post(client, photo=None, headers=AUTH, **data):
    return client.post(
        "/api/avatar",
        headers=headers,
        files={"photo": ("me.png", photo or png(), "image/png")},
        data={"style": STYLE, "consent": "true", **data},
    )


def test_generates_avatar_through_gradio(client):
    response = post(client)
    assert response.status_code == 200, response.text
    image = Image.open(io.BytesIO(response.content))
    assert image.format == "PNG" and image.size == (512, 512)
    r, g, b = image.getpixel((256, 256))
    assert r < 20 and g > 235 and b > 235


def test_photos_are_removed_from_disk(client, monkeypatch):
    removed = []
    unlink = os.unlink
    monkeypatch.setattr(avatar_app.os, "unlink", lambda path: (removed.append(path), unlink(path)))
    assert post(client).status_code == 200
    # The uploaded copy and the downloaded result.
    assert len(set(removed)) >= 2
    assert not [path for path in removed if os.path.exists(path)]


def test_space_error_then_recovery(client):
    assert post(client, png((0, 255, 0))).status_code == 502
    assert post(client).status_code == 200


def test_rejects_bad_requests(client):
    assert post(client, headers={}).status_code == 401
    assert post(client, headers={"Authorization": "Bearer é".encode("latin-1")}).status_code == 401
    assert post(client, consent="false").status_code == 400
    assert post(client, style="other").status_code == 400
    assert post(client, b"not an image").status_code == 400


def test_missing_space(client, monkeypatch):
    monkeypatch.delenv("HF_SPACE_ID")
    avatar_app.reset_client()
    assert post(client).status_code == 503
