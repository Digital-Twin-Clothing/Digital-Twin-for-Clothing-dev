"""
ML1 Twin API: the website sends 4 photos + height_cm, gets back a job id,
polls the job's status, then downloads body.glb.

Contract (agreed with the web app):
    POST /twins                    multipart: front, back, left, right (JPEG/PNG/WebP, <= 10 MB each), height_cm (100-250)
                                   headers:   Authorization: Bearer <token>, Idempotency-Key: <UUID>
                                   -> 202 {"job_id": <32 lowercase hex>, "status": "queued"}
    GET  /twins/{job_id}           -> {"job_id", "status": queued|processing|done|failed, "error", "body"?, "mesh_url"?}
    GET  /twins/{job_id}/body.glb  -> the twin (model/gltf-binary)
    GET  /health                   -> {"ok": true}   (no token needed)

Run (from the CameraHMR folder, camerahmr environment):
    set ML1_API_TOKEN=<shared secret>          (Windows; use export on Linux)
    uvicorn api:app --host 0.0.0.0 --port 8000
The token is read from the environment only; it is never written to disk or logs.
"""
import hashlib
import hmac
import io
import json
import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from PIL import Image

from create_twin import MAX_HEIGHT_CM, MIN_HEIGHT_CM, VIEWS, create_twin

HERE = os.path.dirname(os.path.abspath(__file__))
JOBS_DIR = os.environ.get("ML1_JOBS_DIR", os.path.join(HERE, "jobs"))
IDEMPOTENCY_DIR = os.path.join(JOBS_DIR, "_idempotency")
MAX_PHOTO_BYTES = 10 * 1024 * 1024  # 10 MB, same limit as the upload page
FORMATS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}  # decided by the file's content, not its name

app = FastAPI(title="Digital Twin ML1 API")
allowed_origins = [
    origin.strip()
    for origin in os.environ.get("ML1_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)

# One twin at a time: CameraHMR needs most of a laptop GPU's memory
executor = ThreadPoolExecutor(max_workers=1)
lock = threading.Lock()
bearer = HTTPBearer(auto_error=False)


def require_token(credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer)):
    expected = os.environ.get("ML1_API_TOKEN", "")
    if not expected:
        # Refuse to run unprotected rather than silently accepting everyone
        raise HTTPException(status_code=503, detail="ML1_API_TOKEN is not configured on the worker")
    given = credentials.credentials if credentials and credentials.scheme.lower() == "bearer" else ""
    if not hmac.compare_digest(given.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="invalid or missing bearer token",
                            headers={"WWW-Authenticate": "Bearer"})


def job_path(job_id, *parts):
    # Only accept ids we generated (32 lowercase hex), so nobody can reach other folders
    if len(job_id) != 32 or any(c not in "0123456789abcdef" for c in job_id):
        raise HTTPException(status_code=404, detail="job not found")
    if not os.path.isdir(os.path.join(JOBS_DIR, job_id)):
        raise HTTPException(status_code=404, detail="job not found")
    return os.path.join(JOBS_DIR, job_id, *parts)


def write_status(job_dir, status, error=None):
    with lock:
        with open(os.path.join(job_dir, "status.json"), "w") as file:
            json.dump({"status": status, "error": error}, file)


def read_status(job_dir):
    with lock:
        with open(os.path.join(job_dir, "status.json"), "r") as file:
            return json.load(file)


def run_job(job_dir):
    write_status(job_dir, "processing")
    try:
        result = create_twin(job_dir)
        write_status(job_dir, result["status"], result.get("error"))
    except Exception as e:  # create_twin already catches errors; this is a last resort
        write_status(job_dir, "failed", f"internal error: {type(e).__name__}")


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/twins", status_code=202, dependencies=[Depends(require_token)])
async def create_twin_job(
    front: UploadFile = File(...),
    back: UploadFile = File(...),
    left: UploadFile = File(...),
    right: UploadFile = File(...),
    height_cm: float = Form(...),
    idempotency_key: str = Header(..., alias="Idempotency-Key"),
):
    try:
        key = str(uuid.UUID(idempotency_key))
    except ValueError:
        raise HTTPException(status_code=422, detail="Idempotency-Key must be a UUID")
    if not MIN_HEIGHT_CM <= height_cm <= MAX_HEIGHT_CM:
        raise HTTPException(status_code=422, detail=f"height_cm must be between {MIN_HEIGHT_CM} and {MAX_HEIGHT_CM}")

    # Read and check all 4 photos before creating anything on disk
    uploads = {"front": front, "back": back, "left": left, "right": right}
    photos, digest = {}, hashlib.sha256(f"{height_cm:.3f}".encode())
    for view in VIEWS:
        data = await uploads[view].read(MAX_PHOTO_BYTES + 1)
        if len(data) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=413, detail=f"{view} photo is larger than 10 MB")
        try:
            with Image.open(io.BytesIO(data)) as img:
                fmt = img.format
                img.verify()
        except Exception:
            raise HTTPException(status_code=422, detail=f"{view} photo is not a readable image")
        if fmt not in FORMATS:
            raise HTTPException(status_code=422, detail=f"{view} photo must be JPEG, PNG or WebP")
        photos[view] = (FORMATS[fmt], data)
        digest.update(view.encode() + data)
    request_hash = digest.hexdigest()

    with lock:
        # Same Idempotency-Key again: return the job we already made instead of a duplicate
        os.makedirs(IDEMPOTENCY_DIR, exist_ok=True)
        record_path = os.path.join(IDEMPOTENCY_DIR, key + ".json")
        if os.path.exists(record_path):
            with open(record_path) as file:
                record = json.load(file)
            if record["request_hash"] != request_hash:
                raise HTTPException(status_code=409, detail="Idempotency-Key was already used for a different request")
            with open(os.path.join(JOBS_DIR, record["job_id"], "status.json")) as file:
                status = json.load(file)["status"]
            return JSONResponse(status_code=202, content={"job_id": record["job_id"], "status": status})

        job_id = uuid.uuid4().hex
        job_dir = os.path.join(JOBS_DIR, job_id)
        os.makedirs(job_dir)
        for view, (ext, data) in photos.items():
            with open(os.path.join(job_dir, view + ext), "wb") as file:
                file.write(data)
        with open(os.path.join(job_dir, "user_input.json"), "w") as file:
            json.dump({"height_cm": height_cm}, file)
        with open(os.path.join(job_dir, "status.json"), "w") as file:
            json.dump({"status": "queued", "error": None}, file)
        with open(record_path, "w") as file:
            json.dump({"job_id": job_id, "request_hash": request_hash}, file)

    executor.submit(run_job, job_dir)
    return {"job_id": job_id, "status": "queued"}


@app.get("/twins/{job_id}", dependencies=[Depends(require_token)])
def get_twin(job_id: str):
    job_dir = job_path(job_id)
    status = read_status(job_dir)
    response = {"job_id": job_id, **status}
    body_path = os.path.join(job_dir, "body.json")
    if status["status"] in ("done", "failed") and os.path.exists(body_path):
        with open(body_path) as file:
            response["body"] = json.load(file)
    if status["status"] == "done":
        response["mesh_url"] = f"/twins/{job_id}/body.glb"
    return response


@app.get("/twins/{job_id}/body.glb", dependencies=[Depends(require_token)])
def get_twin_mesh(job_id: str):
    path = job_path(job_id, "body.glb")
    if read_status(job_path(job_id))["status"] != "done" or not os.path.exists(path):
        raise HTTPException(status_code=404, detail="mesh not ready")
    return FileResponse(path, media_type="model/gltf-binary", filename="body.glb")
