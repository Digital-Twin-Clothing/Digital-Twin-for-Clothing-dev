"""
ML1 Twin API: the front end sends 4 photos + height, gets back a job id,
checks the job's status, then downloads body.glb and body.json.

Run (from the CameraHMR folder, camerahmr environment):
    uvicorn api:app --host 0.0.0.0 --port 8000
Then open http://localhost:8000/docs to try it in the browser.
"""
import json
import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from create_twin import VIEWS, create_twin

HERE = os.path.dirname(os.path.abspath(__file__))
JOBS_DIR = os.environ.get("ML1_JOBS_DIR", os.path.join(HERE, "jobs"))
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png"}
MAX_PHOTO_BYTES = 10 * 1024 * 1024  # 10 MB, same limit as the upload page

app = FastAPI(title="Digital Twin ML1 API")

# Let the website (running on another address) call this API from the browser
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("ML1_ALLOWED_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

# One twin at a time: CameraHMR needs most of the laptop's memory
executor = ThreadPoolExecutor(max_workers=1)
status_lock = threading.Lock()


def job_path(job_id, *parts):
    # Only accept ids we generated (uuid hex), so nobody can read other folders
    if len(job_id) != 32 or not all(c in "0123456789abcdef" for c in job_id):
        raise HTTPException(status_code=404, detail="job not found")
    path = os.path.join(JOBS_DIR, job_id, *parts)
    if not os.path.exists(os.path.join(JOBS_DIR, job_id)):
        raise HTTPException(status_code=404, detail="job not found")
    return path


def write_status(job_dir, status, error=None):
    with status_lock:
        with open(os.path.join(job_dir, "status.json"), "w") as file:
            json.dump({"status": status, "error": error}, file)


def run_job(job_dir):
    write_status(job_dir, "processing")
    result = create_twin(job_dir)
    write_status(job_dir, result["status"], result.get("error"))


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/twins")
async def create_twin_job(
    front: UploadFile = File(...),
    back: UploadFile = File(...),
    left: UploadFile = File(...),
    right: UploadFile = File(...),
    height_m: float = Form(...),
    waist_cm: Optional[float] = Form(None),
    hips_cm: Optional[float] = Form(None),
):
    # A form can send 0 for an empty number field; nobody's waist is 0 cm, so treat it as "not given"
    waist_cm = waist_cm if waist_cm and waist_cm > 0 else None
    hips_cm = hips_cm if hips_cm and hips_cm > 0 else None

    if not 0.5 <= height_m <= 2.5:
        raise HTTPException(status_code=422, detail="height_m must be between 0.5 and 2.5 meters")

    # Check all 4 photos before creating anything on disk
    uploads = {"front": front, "back": back, "left": left, "right": right}
    photos = {}
    for view in VIEWS:
        upload = uploads[view]
        ext = os.path.splitext(upload.filename or "")[1].lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(status_code=422, detail=f"{view} photo must be .jpg, .jpeg or .png")
        data = await upload.read()
        if len(data) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=413, detail=f"{view} photo is larger than 10 MB")
        photos[view] = (ext, data)

    job_id = uuid.uuid4().hex
    job_dir = os.path.join(JOBS_DIR, job_id)
    os.makedirs(job_dir)

    # Save the 4 photos as front.jpg, back.png, ... (keeping each file's own extension)
    for view, (ext, data) in photos.items():
        with open(os.path.join(job_dir, view + ext), "wb") as file:
            file.write(data)

    # Empty form fields can arrive as 0; treat "0 or less" as "not entered"
    waist_cm = waist_cm if waist_cm and waist_cm > 0 else None
    hips_cm = hips_cm if hips_cm and hips_cm > 0 else None

    with open(os.path.join(job_dir, "user_input.json"), "w") as file:
        json.dump({"height_m": height_m, "waist_cm": waist_cm, "hips_cm": hips_cm}, file)

    write_status(job_dir, "queued")
    executor.submit(run_job, job_dir)
    return {"job_id": job_id, "status": "queued"}


@app.get("/twins/{job_id}")
def get_twin(job_id: str):
    status_file = job_path(job_id, "status.json")
    with status_lock:
        with open(status_file, "r") as file:
            status = json.load(file)
    response = {"job_id": job_id, **status}
    if status["status"] in ("done", "failed"):
        with open(job_path(job_id, "body.json"), "r") as file:
            response["body"] = json.load(file)
    if status["status"] == "done":
        response["mesh_url"] = f"/twins/{job_id}/body.glb"
    return response


@app.get("/twins/{job_id}/body.glb")
def get_twin_mesh(job_id: str):
    path = job_path(job_id, "body.glb")
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="mesh not ready")
    return FileResponse(path, media_type="model/gltf-binary", filename="body.glb")
