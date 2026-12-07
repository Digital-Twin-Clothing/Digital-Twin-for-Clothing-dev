import asyncio
import hashlib
import hmac
import io
import json
import logging
import os
import re
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from PIL import Image, UnidentifiedImageError
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse

from create_twin import TwinInputError, VIEWS, create_twin, warm_models

logging.basicConfig(level=logging.INFO)
LOGGER = logging.getLogger("ml1.api")
HERE = Path(__file__).resolve().parent
JOBS_DIR = Path(os.environ.get("ML1_JOBS_DIR", str(HERE / "jobs"))).resolve()
MAX_PHOTO_BYTES = 10 * 1024 * 1024
PHOTO_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}

executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="avatar")
jobs_lock = threading.Lock()
active_jobs: set[str] = set()
enqueued_at: dict[str, float] = {}


def _write_json(path: Path, data: dict) -> None:
    temporary_path = path.with_suffix(path.suffix + ".tmp")
    with temporary_path.open("w", encoding="utf-8") as file:
        json.dump(data, file, indent=2)
    temporary_path.replace(path)


def _write_status(job_dir: Path, status: str, error: str | None = None) -> None:
    _write_json(job_dir / "status.json", {"status": status, "error": error})


def _run_job(job_dir: Path) -> None:
    job_id = job_dir.name
    started = time.perf_counter()
    with jobs_lock:
        queued_at = enqueued_at.pop(job_id, None)
    if queued_at is not None:
        LOGGER.info(
            "Avatar job %s queue_wait_ms=%d",
            job_id,
            round((started - queued_at) * 1000),
        )
    status = "failed"
    try:
        _write_status(job_dir, "processing")
        result = create_twin(job_dir)
        _write_status(job_dir, "done")
        status = "done"
    except TwinInputError as error:
        _write_json(job_dir / "body.json", {"status": "failed", "error": str(error)})
        _write_status(job_dir, "failed", str(error))
    except Exception:
        LOGGER.exception("Avatar job %s failed", job_id)
        message = "Avatar processing failed. Please try again."
        _write_json(job_dir / "body.json", {"status": "failed", "error": message})
        _write_status(job_dir, "failed", message)
    finally:
        # The photos are never needed after the build, whether it worked or not.
        for view in VIEWS:
            for extension in PHOTO_TYPES.values():
                (job_dir / f"{view}{extension}").unlink(missing_ok=True)
        LOGGER.info(
            "Avatar job %s finished status=%s processing_ms=%d",
            job_id,
            status,
            round((time.perf_counter() - started) * 1000),
        )
        with jobs_lock:
            active_jobs.discard(job_id)


def _schedule_job(job_dir: Path) -> None:
    with jobs_lock:
        if job_dir.name in active_jobs:
            return
        active_jobs.add(job_dir.name)
        enqueued_at[job_dir.name] = time.perf_counter()
    executor.submit(_run_job, job_dir)


def _authorize(authorization: str | None) -> None:
    expected = os.environ.get("ML1_API_TOKEN")
    if not expected:
        raise HTTPException(status_code=503, detail="Avatar worker authentication is not configured")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authorized")
    supplied = authorization.removeprefix("Bearer ")
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="Not authorized")


def _job_dir(job_id: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}", job_id):
        raise HTTPException(status_code=404, detail="Job not found")
    job_dir = JOBS_DIR / job_id
    if not job_dir.is_dir():
        raise HTTPException(status_code=404, detail="Job not found")
    return job_dir


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    JOBS_DIR.mkdir(parents=True, exist_ok=True)
    if os.environ.get("ML1_WARM_MODELS", "1") != "0":
        warm_models()
    for job_dir in JOBS_DIR.iterdir():
        status_path = job_dir / "status.json"
        if not job_dir.is_dir() or not status_path.is_file():
            continue
        try:
            status = json.loads(status_path.read_text(encoding="utf-8")).get("status")
        except (OSError, json.JSONDecodeError):
            LOGGER.exception("Could not read status for avatar job %s", job_dir.name)
            continue
        if status in {"queued", "processing"}:
            _write_status(job_dir, "queued")
            _schedule_job(job_dir)
    yield
    await asyncio.to_thread(executor.shutdown, wait=True, cancel_futures=False)


app = FastAPI(title="Digital Twin Avatar Worker", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


@app.post("/twins", status_code=202)
async def create_twin_job(
    front: UploadFile = File(...),
    back: UploadFile = File(...),
    left: UploadFile = File(...),
    right: UploadFile = File(...),
    height_cm: float = Form(...),
    authorization: str | None = Header(default=None),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, str]:
    _authorize(authorization)
    if not idempotency_key:
        raise HTTPException(status_code=400, detail="Idempotency-Key is required")
    try:
        request_id = uuid.UUID(idempotency_key)
    except ValueError as error:
        raise HTTPException(status_code=400, detail="Idempotency-Key must be a UUID") from error
    if not 100 <= height_cm <= 250:
        raise HTTPException(status_code=422, detail="height_cm must be between 100 and 250")

    job_id = uuid.uuid5(uuid.NAMESPACE_URL, str(request_id)).hex
    job_dir = JOBS_DIR / job_id
    uploads = {"front": front, "back": back, "left": left, "right": right}
    contents: dict[str, tuple[str, bytes]] = {}
    for view in VIEWS:
        upload = uploads[view]
        extension = PHOTO_TYPES.get(upload.content_type or "")
        if extension is None:
            raise HTTPException(status_code=422, detail=f"{view} photo must be JPEG, PNG or WebP")
        data = await upload.read(MAX_PHOTO_BYTES + 1)
        if not data:
            raise HTTPException(status_code=422, detail=f"{view} photo is empty")
        if len(data) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=413, detail=f"{view} photo exceeds 10 MB")
        # The declared type is not enough: the file itself must be a real JPEG, PNG or WebP image.
        try:
            with Image.open(io.BytesIO(data)) as image:
                image.verify()
                real_format = image.format
        except (UnidentifiedImageError, OSError, SyntaxError):
            raise HTTPException(status_code=422, detail=f"{view} photo must be JPEG, PNG or WebP") from None
        if real_format not in {"JPEG", "PNG", "WEBP"}:
            raise HTTPException(status_code=422, detail=f"{view} photo must be JPEG, PNG or WebP")
        contents[view] = (extension, data)

    # What this request contains: the same Idempotency-Key with other photos or height is a mistake.
    fingerprint = hashlib.sha256()
    fingerprint.update(f"{height_cm:.2f}".encode())
    for view in VIEWS:
        fingerprint.update(contents[view][1])
    request_digest = fingerprint.hexdigest()

    existing_status: str | None = None
    with jobs_lock:
        if job_dir.exists():
            status_path = job_dir / "status.json"
            if not status_path.is_file():
                raise HTTPException(status_code=503, detail="Existing avatar job is incomplete")
            existing_status = json.loads(status_path.read_text(encoding="utf-8")).get("status", "queued")
            digest_path = job_dir / "request.sha256"
            if digest_path.is_file() and digest_path.read_text(encoding="utf-8").strip() != request_digest:
                raise HTTPException(status_code=409, detail="This Idempotency-Key was already used with different photos or height")
        else:
            job_dir.mkdir(mode=0o700, parents=True)
            for view, (extension, data) in contents.items():
                (job_dir / f"{view}{extension}").write_bytes(data)
            _write_json(job_dir / "user_input.json", {"height_cm": height_cm})
            (job_dir / "request.sha256").write_text(request_digest, encoding="utf-8")
            _write_status(job_dir, "queued")

    if existing_status is not None:
        if existing_status == "queued":
            _schedule_job(job_dir)
        return {"job_id": job_id, "status": existing_status}

    _schedule_job(job_dir)
    return {"job_id": job_id, "status": "queued"}


@app.get("/twins/{job_id}")
def get_twin_job(
    job_id: str,
    authorization: str | None = Header(default=None),
) -> dict:
    _authorize(authorization)
    job_dir = _job_dir(job_id)
    status_path = job_dir / "status.json"
    if not status_path.is_file():
        raise HTTPException(status_code=503, detail="Avatar job status is unavailable")
    status = json.loads(status_path.read_text(encoding="utf-8"))
    response = {"job_id": job_id, **status}
    body_path = job_dir / "body.json"
    if body_path.is_file():
        response["body"] = json.loads(body_path.read_text(encoding="utf-8"))
    if status.get("status") == "done":
        response["mesh_url"] = f"/twins/{job_id}/body.glb"
    return response


@app.get("/twins/{job_id}/body.glb")
def get_twin_mesh(
    job_id: str,
    authorization: str | None = Header(default=None),
) -> FileResponse:
    _authorize(authorization)
    mesh_path = _job_dir(job_id) / "body.glb"
    if not mesh_path.is_file():
        raise HTTPException(status_code=404, detail="Avatar mesh is not ready")
    return FileResponse(mesh_path, media_type="model/gltf-binary", filename="body.glb")
