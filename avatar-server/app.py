import hmac
import io
import os
import threading
from typing import Any

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from PIL import Image, ImageOps

app = FastAPI(title="XXXTRA Avatar API", version="2.1.0")\n\nEDITOR_FILE = os.path.join(os.path.dirname(__file__), "static", "xxxtra-avatar.html")\n\n\n@app.get("/", include_in_schema=False)\n@app.get("/editor", include_in_schema=False)\ndef avatar_editor():\n    """Serve the no-account, browser-local photo editor."""\n    return FileResponse(EDITOR_FILE, media_type="text/html")

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_IMAGE_PIXELS = 25_000_000
OUTPUT_SIZE = (512, 512)

STYLES = [
    "cinematic studio portrait",
    "cyberpunk neon portrait",
    "luxury gold fashion portrait",
    "streetwear editorial portrait",
    "blue holographic portrait",
    "retro fashion portrait",
]

_client: Any = None
_client_lock = threading.Lock()


def get_client():
    """Create the lightweight Gradio client only when the first request arrives."""
    global _client

    space_id = os.getenv("HF_SPACE_ID", "").strip()
    if not space_id:
        raise HTTPException(
            status_code=503,
            detail="Avatar generation is not configured: HF_SPACE_ID is missing.",
        )

    if _client is None:
        with _client_lock:
            if _client is None:
                try:
                    from gradio_client import Client

                    token = os.getenv("HF_TOKEN", "").strip()
                    if token:
                        _client = Client(space_id, hf_token=token)
                    else:
                        _client = Client(space_id)
                except Exception as exc:
                    raise HTTPException(
                        status_code=502,
                        detail="Unable to connect to the avatar generation service.",
                    ) from exc

    return _client


def generate_remote_avatar(image: Image.Image, style: str) -> bytes:
    """Send the normalized image to the remote ZeroGPU Space and return PNG bytes."""
    client = get_client()

    try:
        result = client.predict(
            image,
            style,
            True,
            api_name="/predict",
        )

        # Gradio image outputs are normally returned as a local file path.
        if isinstance(result, (tuple, list)):
            result = result[0]

        if isinstance(result, dict):
            result = result.get("path") or result.get("name") or result.get("url")

        if isinstance(result, Image.Image):
            generated = result.convert("RGB")
            output = io.BytesIO()
            generated.save(output, format="PNG")
            return output.getvalue()

        if not isinstance(result, (str, os.PathLike)):
            raise ValueError("Unexpected image response from the remote service")

        with Image.open(result) as generated:
            output = io.BytesIO()
            generated.convert("RGB").save(output, format="PNG")
            return output.getvalue()

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail="Avatar generation failed on the remote GPU service.",
        ) from exc


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "vercel-zerogpu-bridge",
        "space_configured": bool(os.getenv("HF_SPACE_ID", "").strip()),
        "api_key_configured": bool(os.getenv("AVATAR_API_KEY", "").strip()),
    }


@app.post("/api/avatar")
async def avatar(
    photo: UploadFile = File(...),
    style: str = Form(...),
    consent: bool = Form(False),
    authorization: str = Header(default=""),
):
    key = os.getenv("AVATAR_API_KEY", "").strip()
    if not key or not hmac.compare_digest(authorization, "Bearer " + key):
        raise HTTPException(status_code=401, detail="Unauthorized")

    if style not in STYLES:
        raise HTTPException(status_code=400, detail="Invalid avatar style")

    if not consent:
        raise HTTPException(
            status_code=400,
            detail="Explicit consent is required to process this photo.",
        )

    data = await photo.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="No image was provided")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image too large")

    try:
        with Image.open(io.BytesIO(data)) as source:
            if source.width * source.height > MAX_IMAGE_PIXELS:
                raise ValueError("Image dimensions are too large")
            normalized = ImageOps.fit(
                ImageOps.exif_transpose(source).convert("RGB"),
                OUTPUT_SIZE,
            )
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid image") from exc

    image_bytes = await run_in_threadpool(generate_remote_avatar, normalized, style)

    return Response(
        content=image_bytes,
        media_type="image/png",
        headers={"Cache-Control": "no-store"},
    )
