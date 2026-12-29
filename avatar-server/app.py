import hmac
import io
import logging
import os
import tempfile
import threading
from concurrent.futures import TimeoutError as FutureTimeoutError
from typing import Any

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from PIL import Image, ImageOps

app = FastAPI(title="XXXTRA Avatar API", version="2.3.0")
logger = logging.getLogger("xxxtra.avatar")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
EDITOR_FILE = os.path.join(BASE_DIR, "static", "xxxtra-avatar.html")
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_IMAGE_PIXELS = 25_000_000
OUTPUT_SIZE = (512, 512)
REMOTE_TIMEOUT_SECONDS = 180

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


@app.get("/", include_in_schema=False)
@app.get("/editor", include_in_schema=False)
def avatar_editor():
    """Serve the browser-local editor; no external avatar service is needed."""
    if not os.path.isfile(EDITOR_FILE):
        raise HTTPException(status_code=503, detail="Local editor asset is missing from deployment.")
    return FileResponse(
        EDITOR_FILE,
        media_type="text/html",
        headers={"Cache-Control": "no-store"},
    )


def get_client():
    """Create the optional remote Gradio client only when requested."""
    global _client
    space_id = os.getenv("HF_SPACE_ID", "").strip()
    if not space_id:
        raise HTTPException(status_code=503, detail="Remote generation is not configured.")

    if _client is None:
        with _client_lock:
            if _client is None:
                try:
                    from gradio_client import Client
                    token = os.getenv("HF_TOKEN", "").strip()
                    _client = Client(space_id, token=token or None, verbose=False)
                except Exception as exc:
                    logger.exception("Unable to connect to the Space")
                    raise HTTPException(status_code=502, detail="Unable to connect to remote generation.") from exc
    return _client


def reset_client() -> None:
    """Forget the cached client so the next request reconnects to the Space."""
    global _client
    with _client_lock:
        _client = None


def generate_remote_avatar(image: Image.Image, style: str) -> bytes:
    from gradio_client import handle_file

    client = get_client()
    source_path = None
    result_path = None
    try:
        # Gradio sends files by path: a PIL image cannot be serialized to JSON.
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as source:
            source_path = source.name
            image.save(source, format="PNG")

        job = client.submit(handle_file(source_path), style, True, api_name="/predict")
        try:
            result = job.result(timeout=REMOTE_TIMEOUT_SECONDS)
        except FutureTimeoutError as exc:
            job.cancel()
            raise HTTPException(status_code=504, detail="Remote avatar generation timed out.") from exc

        if isinstance(result, (tuple, list)):
            result = result[0]
        if isinstance(result, dict):
            result = result.get("path")
        if not isinstance(result, (str, os.PathLike)):
            raise ValueError("Unexpected image response")
        result_path = result
        with Image.open(result_path) as generated:
            output = io.BytesIO()
            generated.convert("RGB").save(output, format="PNG")
            return output.getvalue()
    except HTTPException:
        reset_client()
        raise
    except Exception as exc:
        logger.exception("Remote avatar generation failed")
        reset_client()
        raise HTTPException(status_code=502, detail="Remote avatar generation failed.") from exc
    finally:
        # Member photos must not stay on disk.
        for path in (source_path, result_path):
            if path:
                try:
                    os.unlink(path)
                except OSError:
                    pass


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "xxxtra-avatar",
        "local_editor": os.path.isfile(EDITOR_FILE),
        "remote_generation_configured": bool(os.getenv("HF_SPACE_ID", "").strip()),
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
    if not key or not hmac.compare_digest(authorization.encode(), ("Bearer " + key).encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")
    if style not in STYLES:
        raise HTTPException(status_code=400, detail="Invalid avatar style")
    if not consent:
        raise HTTPException(status_code=400, detail="Explicit consent is required.")

    data = await photo.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="No image provided.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image too large.")

    try:
        with Image.open(io.BytesIO(data)) as source:
            if source.width * source.height > MAX_IMAGE_PIXELS:
                raise ValueError("Image dimensions too large")
            normalized = ImageOps.fit(
                ImageOps.exif_transpose(source).convert("RGB"),
                OUTPUT_SIZE,
            )
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid image.") from exc

    image_bytes = await run_in_threadpool(generate_remote_avatar, normalized, style)
    return Response(
        content=image_bytes,
        media_type="image/png",
        headers={"Cache-Control": "no-store"},
    )
