"""
Drop-in FastAPI Router for the 3D Virtual Try-On Backend (FR-15 to FR-22).

Supports uploading any user's real 3D body mesh (.obj from Niya's pipeline)
via POST /api/v1/avatars/upload, automatically normalizing it, extracting body
measurements, converting to .glb for the viewer, and fitting all catalog garments.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import re
import os
import shutil
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, Optional

import numpy as np
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from backend_tryon.body_analyzer import normalize_and_analyze_obj
from backend_tryon.collision import resolve_collisions
from backend_tryon.fit_scorer import apply_fit_heatmap_colors, evaluate_fit
from backend_tryon.lbs_deformer import deform_garment_lbs
from backend_tryon.mesh_io import load_glb, patch_glb_geometry, save_glb, save_obj

ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = ROOT.parent
CATALOG_PATH = ROOT / "catalog" / "catalog.json"
AVATARS_DIR = ROOT / "catalog" / "avatars"
AVATARS_INDEX_PATH = AVATARS_DIR / "avatars_index.json"
USER_AVATARS_DIR = ROOT / "fitted_outputs" / "user_avatars"
JOBS_DIR = ROOT / "fitted_outputs" / "jobs"
FITTED_CACHE_DIR = ROOT / "fitted_outputs"

router = APIRouter(prefix="/api/v1", tags=["3D Virtual Try-On"])


class ReconstructAvatarRequest(BaseModel):
    avatar_id: str = Field(..., example="user_123")
    height_cm: float = Field(..., ge=100.0, le=250.0, example=175.0)
    photos: Optional[Dict[str, str]] = Field(
        None,
        description="Optional base64/data-URI images keyed by front/back/left/right",
    )
    retry: bool = Field(False, description="Start again even if the last build failed (the user asked to)")


class TryOnFitRequest(BaseModel):
    avatar_id: str = Field(..., example="user_base_body")
    garment_id: str = Field(..., example="classic-crew-tshirt")
    size: str = Field(..., example="M")
    heatmap: bool = Field(False, description="Bake RGB fit heat-map into COLOR_0")
    force_recompute: bool = Field(False)
    custom_body_obj_path: Optional[str] = Field(
        None,
        description="Optional direct path to a raw .obj body mesh",
    )


def _load_catalog() -> Dict[str, Any]:
    return json.loads(CATALOG_PATH.read_text(encoding="utf-8"))


def _load_avatars() -> Dict[str, Dict[str, Any]]:
    avatars: Dict[str, Dict[str, Any]] = {}
    if AVATARS_INDEX_PATH.exists():
        for a in json.loads(AVATARS_INDEX_PATH.read_text(encoding="utf-8")):
            avatars[a["avatar_id"]] = a
    if USER_AVATARS_DIR.exists():
        for jf in USER_AVATARS_DIR.glob("*.json"):
            a = json.loads(jf.read_text(encoding="utf-8"))
            avatars[a["avatar_id"]] = a
    return avatars


def _safe_identifier(raw_id: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", raw_id).strip("_")
    if not cleaned:
        raise HTTPException(status_code=400, detail="Invalid identifier")
    return cleaned


def _safe_avatar_id(raw_id: str) -> str:
    cleaned = _safe_identifier(raw_id)
    return cleaned if cleaned.startswith("user_") else f"user_{cleaned}"


_MAX_PHOTO_BYTES = 10 * 1024 * 1024


def _decode_image_payload(raw_b64: str) -> tuple[bytes, str]:
    ext = "jpg"
    payload = raw_b64
    if raw_b64.startswith("data:") and "," in raw_b64:
        header, payload = raw_b64.split(",", 1)
        if "png" in header:
            ext = "png"
        elif "webp" in header:
            ext = "webp"
    try:
        data = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="Invalid base64 image payload")
    if not data or len(data) > _MAX_PHOTO_BYTES:
        raise HTTPException(status_code=400, detail="Uploaded photo exceeds 10MB limit or is empty")
    is_jpg = data.startswith(b"\xff\xd8\xff")
    is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if not (is_jpg or is_png or is_webp):
        raise HTTPException(status_code=400, detail="Photo must be a valid JPG, PNG, or WebP image")
    return data, ("png" if is_png else "webp" if is_webp else "jpg" if is_jpg else ext)


def ingest_user_obj_bytes(
    raw_bytes: bytes,
    filename: str = "base_body.obj",
    avatar_id: Optional[str] = None,
    height_cm: Optional[float] = None,
) -> Dict[str, Any]:
    """Save, normalize, analyze, and convert a user's uploaded .obj body mesh to .glb."""
    USER_AVATARS_DIR.mkdir(parents=True, exist_ok=True)
    if avatar_id:
        resolved_id = _safe_avatar_id(avatar_id)
    else:
        stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(filename).stem).strip("_") or "body"
        resolved_id = stem if stem.startswith("user_") else f"user_{stem}"

    obj_path = USER_AVATARS_DIR / f"{resolved_id}.obj"
    glb_path = USER_AVATARS_DIR / f"{resolved_id}.glb"
    json_path = USER_AVATARS_DIR / f"{resolved_id}.json"

    obj_path.write_bytes(raw_bytes)
    mesh, params = normalize_and_analyze_obj(obj_path, avatar_id=resolved_id, target_height_cm=height_cm)
    glb_bytes = save_glb(mesh, glb_path, include_skeleton=False)

    params["files"] = {
        "obj": f"fitted_outputs/user_avatars/{obj_path.name}",
        "glb": f"fitted_outputs/user_avatars/{glb_path.name}",
        "glb_size_kb": round(glb_bytes / 1024.0, 1),
    }
    json_path.write_text(json.dumps(params, indent=2), encoding="utf-8")

    # Clear previously cached garment fits for this avatar_id so new mesh is used
    for old_fit in FITTED_CACHE_DIR.glob(f"fit_{resolved_id}_*.glb"):
        old_fit.unlink(missing_ok=True)

    return params


# ── Niya's ML1 twin API (ml1/api.py) ─────────────────────────────────────────
# Niya's service turns 4 photos + height into the person's 3D body. It needs
# CameraHMR, PyTorch and the licensed SMPL-X files (and later a GPU), so it runs
# as its own service; this one talks to it over HTTP:
#   POST {ML1_API_URL}/twins             -> 202 {"job_id", "status": "queued"} (multipart: 4 photos + height_cm; header Idempotency-Key)
#   GET  {ML1_API_URL}/twins/{id}         -> status queued|processing|done|failed (+ body.json)
#   GET  {ML1_API_URL}/twins/{id}/body.glb
# Set ML1_API_URL (for example http://127.0.0.1:8001) and, for a deployed worker,
# ML1_API_TOKEN (its API key, see ml1/deploy-cloudrun-cpu.sh). Without ML1_API_URL, this service
# builds a labelled stand-in body (a template scaled to the person's height).
TEMPLATE_OBJ = ROOT / "catalog" / "templates" / "user_base_body.obj"
VIEWS = ("front", "back", "left", "right")
ML1_TIMEOUT_S = 30.0
GENERIC_BUILD_ERROR = "We couldn't build your 3D model right now. Please try again later."


def ml1_api_url() -> Optional[str]:
    url = os.environ.get("ML1_API_URL", "").strip().rstrip("/")
    return url or None


def _build_state_path(avatar_id: str) -> Path:
    return JOBS_DIR / avatar_id / "ml1_job.json"


def _read_build_state(avatar_id: str) -> Optional[Dict[str, Any]]:
    path = _build_state_path(avatar_id)
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def _write_build_state(avatar_id: str, state: Dict[str, Any]) -> None:
    path = _build_state_path(avatar_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, indent=2), encoding="utf-8")


def _ml1_request(
    method: str,
    path: str,
    body: Optional[bytes] = None,
    content_type: Optional[str] = None,
    headers: Optional[Dict[str, str]] = None,
) -> tuple[int, bytes]:
    req = urllib.request.Request(f"{ml1_api_url()}{path}", data=body, method=method)
    for name, value in (headers or {}).items():
        req.add_header(name, value)
    token = os.environ.get("ML1_API_TOKEN")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    if content_type:
        req.add_header("Content-Type", content_type)
    try:
        with urllib.request.urlopen(req, timeout=ML1_TIMEOUT_S) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as err:
        return err.code, err.read()
    except (urllib.error.URLError, TimeoutError, OSError) as err:
        raise HTTPException(status_code=503, detail="The photo-to-3D service is not reachable right now.") from err


def _multipart(fields: Dict[str, str], files: Dict[str, tuple[str, bytes, str]]) -> tuple[bytes, str]:
    boundary = uuid.uuid4().hex
    parts: list[bytes] = []
    for name, value in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    for name, (filename, data, mime) in files.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
            f"Content-Type: {mime}\r\n\r\n".encode() + data + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def _user_error(body: Dict[str, Any]) -> str:
    """Niya's body.json errors: input problems are shown as they are, internal ones get a generic message."""
    error = str(body.get("error") or "")
    return GENERIC_BUILD_ERROR if not error or error.startswith("internal error") else error


def submit_ml1_build(avatar_id: str, height_cm: float, photos: Dict[str, str], fresh: bool = False) -> Dict[str, Any]:
    files = {}
    for view in VIEWS:
        if not photos.get(view):
            raise HTTPException(status_code=422, detail=f"missing photo(s): {view}")
        data, ext = _decode_image_payload(photos[view])
        files[view] = (f"{view}.{ext}", data, "image/jpeg" if ext == "jpg" else f"image/{ext}")
    body, content_type = _multipart({"height_cm": f"{height_cm:.2f}"}, files)
    # The worker requires an Idempotency-Key (a UUID): sending the same one again returns the same job.
    # The key comes from the avatar and its photos, so a repeated request (for example after a
    # timeout) does not start a second GPU job. A deliberate retry gets a new key.
    digest = hashlib.sha256(f"{height_cm:.2f}".encode() + b"".join(files[v][1] for v in VIEWS)).hexdigest()
    key = uuid.uuid4() if fresh else uuid.uuid5(uuid.NAMESPACE_URL, f"{avatar_id}:{digest}")
    status, raw = _ml1_request("POST", "/twins", body, content_type, {"Idempotency-Key": str(key)})
    if status not in (200, 202):
        detail = json.loads(raw or b"{}").get("detail") if raw.startswith(b"{") else None
        if status in (413, 422) and isinstance(detail, str):
            raise HTTPException(status_code=422, detail=detail)
        raise HTTPException(status_code=502, detail=GENERIC_BUILD_ERROR)
    job = json.loads(raw)
    state = {"avatar_id": avatar_id, "job_id": job["job_id"], "build_status": "queued", "height_cm": height_cm}
    _write_build_state(avatar_id, state)
    return state


def check_ml1_build(avatar_id: str) -> Dict[str, Any]:
    """Asks Niya's service how the person's build is going; registers the body once it's done."""
    state = _read_build_state(avatar_id)
    if not state:
        return {"avatar_id": avatar_id, "build_status": "ready" if avatar_id in _load_avatars() else "none"}
    if state["build_status"] in ("ready", "failed"):
        return state
    status, raw = _ml1_request("GET", f"/twins/{state['job_id']}")
    if status == 404:
        state.update(build_status="failed", error=GENERIC_BUILD_ERROR)  # the service lost the job (e.g. restarted)
    elif status != 200:
        raise HTTPException(status_code=502, detail=GENERIC_BUILD_ERROR)
    else:
        job = json.loads(raw)
        if job["status"] == "failed":
            state.update(build_status="failed", error=_user_error(job.get("body") or job))
        elif job["status"] == "done":
            glb_status, glb = _ml1_request("GET", f"/twins/{state['job_id']}/body.glb")
            if glb_status != 200:
                raise HTTPException(status_code=502, detail=GENERIC_BUILD_ERROR)
            job_dir = JOBS_DIR / avatar_id
            (job_dir / "body.glb").write_bytes(glb)
            save_obj(load_glb(job_dir / "body.glb"), job_dir / "body.obj")
            body = job.get("body") or {}
            _register_avatar(
                avatar_id,
                (job_dir / "body.obj").read_bytes(),
                state["height_cm"],
                {
                    "reconstruction_mode": "camerahmr_smplx",
                    "warnings": body.get("warnings") or [],
                    "estimated_cm": body.get("estimated") or {},
                },
            )
            if body.get("skeleton"):
                _attach_skeleton(avatar_id, job_dir / "body.glb", body["skeleton"])
            state.update(build_status="ready", warnings=body.get("warnings") or [], estimated_cm=body.get("estimated") or {})
        else:
            state["build_status"] = job["status"]  # queued or processing
    _write_build_state(avatar_id, state)
    return state


def scale_obj_to_height(src_obj: Path, height_cm: float) -> bytes:
    """A template body .obj scaled to the user's height (the stand-in when ML1 is not set up)."""
    verts, other = [], []
    for line in src_obj.read_text(encoding="utf-8").splitlines(keepends=True):
        if line.startswith("v "):
            verts.append([float(x) for x in line.split()[1:4]])
        else:
            other.append(line)
    ys = [v[1] for v in verts]
    scale = (height_cm / 100.0) / max(max(ys) - min(ys), 1e-6)
    out = [f"v {x * scale:.6f} {(y - min(ys)) * scale:.6f} {z * scale:.6f}\n" for x, y, z in verts]
    return "".join(out + other).encode("utf-8")


def _register_avatar(avatar_id: str, obj_bytes: bytes, height_cm: float, extra: Dict[str, Any]) -> Dict[str, Any]:
    params = ingest_user_obj_bytes(obj_bytes, avatar_id=avatar_id, height_cm=height_cm)
    params.update(extra)
    params["input_height_cm"] = round(height_cm, 1)
    (USER_AVATARS_DIR / f"{avatar_id}.json").write_text(json.dumps(params, indent=2), encoding="utf-8")
    return params


def _attach_skeleton(avatar_id: str, original_glb: Path, skeleton: Dict[str, Any]) -> None:
    """
    Stores the body's joint positions with the avatar (the website needs them to dress the body).
    Niya's joints are in body.glb's coordinates, but the registered avatar is re-centred and
    scaled to the person's height, so the joints are moved the same way. The move is found from
    the two meshes (same vertices, same order); if they don't match up exactly, nothing is stored.
    """
    try:
        before = load_glb(original_glb).vertices.astype(np.float64)
        after = load_glb(USER_AVATARS_DIR / f"{avatar_id}.glb").vertices.astype(np.float64)
        if before.shape != after.shape:
            return
        c0, c1 = before.mean(axis=0), after.mean(axis=0)
        scale = float(((after - c1) * (before - c0)).sum() / max(((before - c0) ** 2).sum(), 1e-12))
        if float(np.abs((before - c0) * scale + c1 - after).max()) > 0.01:
            return
        joints = (np.asarray(skeleton["positions_m"], dtype=np.float64) - c0) * scale + c1
        path = USER_AVATARS_DIR / f"{avatar_id}.json"
        params = json.loads(path.read_text(encoding="utf-8"))
        params["skeleton"] = {
            "joint_names": skeleton["joint_names"],
            "parents": skeleton.get("parents"),
            "positions_m": np.round(joints, 5).tolist(),
        }
        path.write_text(json.dumps(params, indent=2), encoding="utf-8")
    except Exception as err:  # the body still works without it; only dressing it needs the joints
        print(f"could not store the skeleton for {avatar_id}: {err}", file=sys.stderr)


def _backfill_skeleton(avatar_id: str) -> bool:
    """Gets the joints of an already-built body from the worker's finished job (best effort)."""
    try:
        state = _read_build_state(avatar_id)
        if not state or not ml1_api_url() or not (JOBS_DIR / avatar_id / "body.glb").exists():
            return False
        status, raw = _ml1_request("GET", f"/twins/{state['job_id']}")
        skeleton = (json.loads(raw).get("body") or {}).get("skeleton") if status == 200 else None
        if not skeleton:
            return False
        _attach_skeleton(avatar_id, JOBS_DIR / avatar_id / "body.glb", skeleton)
        return True
    except Exception as err:
        print(f"could not backfill the skeleton for {avatar_id}: {err}", file=sys.stderr)
        return False


def reconstruct_user_avatar(req: ReconstructAvatarRequest) -> Dict[str, Any]:
    """
    Starts building the person's 3D body. With Niya's service this returns straight
    away ("queued"); poll GET /avatars/{id}/build. Without retry, a build already running
    is followed, not restarted, and a failed one stays failed. With retry (the person
    uploaded new photos or pressed Rebuild) a new build always starts from the photos
    sent now: a running one is dropped, so its result (made from the old photos) is never
    registered as the person's body. (The worker runs one build at a time, so the new
    one starts when the old one ends.)
    Without Niya's service, a labelled stand-in body is built immediately ("ready").
    """
    resolved_id = _safe_avatar_id(req.avatar_id)
    if ml1_api_url():
        current = _read_build_state(resolved_id)
        if current and current["build_status"] in ("queued", "processing") and not req.retry:
            return check_ml1_build(resolved_id)
        if current and current["build_status"] == "failed" and not req.retry:
            return current
        return submit_ml1_build(resolved_id, req.height_cm, req.photos or {}, bool(req.retry))

    template = TEMPLATE_OBJ if TEMPLATE_OBJ.exists() else AVATARS_DIR / "avatar_athletic.obj"
    params = _register_avatar(
        resolved_id,
        scale_obj_to_height(template, req.height_cm),
        req.height_cm,
        {"reconstruction_mode": "smplx_template_fallback", "warnings": [], "estimated_cm": {}},
    )
    return {"avatar_id": resolved_id, "build_status": "ready", **params}


def run_tryon_fit(req: TryOnFitRequest) -> Dict[str, Any]:
    """Core try-on execution callable both from FastAPI and batch scripts."""
    t0 = time.perf_counter()
    catalog = _load_catalog()
    garment_meta = next((g for g in catalog["garments"] if g["garment_id"] == req.garment_id), None)
    if garment_meta is None:
        raise HTTPException(status_code=404, detail=f"Garment '{req.garment_id}' not found")
    if req.size not in garment_meta["variants"]:
        raise HTTPException(status_code=400, detail=f"Size '{req.size}' not available for '{req.garment_id}'")

    safe_avatar_id = _safe_identifier(req.avatar_id)
    safe_garment_id = _safe_identifier(req.garment_id)
    safe_size = _safe_identifier(req.size)

    avatars = _load_avatars()
    if req.custom_body_obj_path:
        custom_path = Path(req.custom_body_obj_path).resolve()
        if not custom_path.is_relative_to(ROOT.resolve()):
            raise HTTPException(status_code=400, detail="Invalid custom_body_obj_path")
        body_mesh, avatar_params = normalize_and_analyze_obj(custom_path, avatar_id=safe_avatar_id)
    else:
        if safe_avatar_id not in avatars:
            raise HTTPException(status_code=404, detail=f"Avatar '{req.avatar_id}' not found")
        avatar_params = avatars[safe_avatar_id]
        body_mesh = None

    suffix = "_heatmap" if req.heatmap else ""
    out_name = f"fit_{safe_avatar_id}_{safe_garment_id}_{safe_size}{suffix}.glb"
    out_path = FITTED_CACHE_DIR / out_name
    out_path.parent.mkdir(parents=True, exist_ok=True)

    fit_report = evaluate_fit(avatar_params["measurements_cm"], garment_meta, req.size)

    if out_path.exists() and not req.force_recompute and not req.custom_body_obj_path:
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "fit_job_id": f"fit_{safe_avatar_id}_{safe_garment_id}_{safe_size}",
            "cached": True,
            "latency_ms": latency_ms,
            "fitted_glb_path": f"fitted_outputs/{out_name}",
            "glb_size_kb": round(out_path.stat().st_size / 1024.0, 1),
            "fit_summary": {
                "overall_score": fit_report["overall_score"],
                "recommended_size": fit_report["recommended_size"],
                "primary_issue": fit_report["primary_issue"],
            },
            "region_scores": fit_report["region_scores"],
        }

    if body_mesh is None:
        body_mesh = load_glb(ROOT / avatar_params["files"]["glb"])

    garment_variant = garment_meta["variants"][req.size]
    garment_glb_path = ROOT / garment_variant["glb_path"]
    garment_mesh = load_glb(garment_glb_path)

    # 1. LBS + SMPL-X / .obj shape-adaptive deformation
    deformed = deform_garment_lbs(
        garment_mesh,
        avatar_params=avatar_params,
        body_vertices=body_mesh.vertices,
        size_scale=float(garment_variant.get("size_scale", 1.0)),
        garment_rest_pose=str(garment_meta.get("rest_pose", garment_mesh.extras.get("rest_pose", "a_pose"))),
    )

    # 2. Collision push-out + local Laplacian smoothing (guarantees 0 clipping)
    cleaned, collision_stats = resolve_collisions(deformed, body_mesh, margin_m=0.005)

    # 3. Optional per-vertex fit heat-map baking
    final_mesh = (
        apply_fit_heatmap_colors(
            cleaned,
            fit_report,
            height_scale=float(avatar_params.get("scale_factors", {}).get("height_scale", 1.0)),
        )
        if req.heatmap
        else cleaned
    )

    glb_bytes = patch_glb_geometry(
        garment_glb_path,
        out_path,
        vertices=final_mesh.vertices,
        normals=final_mesh.normals if final_mesh.normals is not None else cleaned.normals,
        colors=final_mesh.colors if req.heatmap else None,
        flatten_root_transform=bool(garment_meta.get("flatten_root_transform", False)),
    )
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "fit_job_id": f"fit_{safe_avatar_id}_{safe_garment_id}_{safe_size}",
        "cached": False,
        "latency_ms": latency_ms,
        "fitted_glb_path": f"fitted_outputs/{out_name}",
        "glb_size_kb": round(glb_bytes / 1024.0, 1),
        "collision_stats": collision_stats,
        "fit_summary": {
            "overall_score": fit_report["overall_score"],
            "recommended_size": fit_report["recommended_size"],
            "primary_issue": fit_report["primary_issue"],
        },
        "region_scores": fit_report["region_scores"],
    }


@router.get("/catalog")
def get_catalog() -> Dict[str, Any]:
    return _load_catalog()


@router.get("/avatars")
def get_avatars() -> Dict[str, Any]:
    return {"avatars": list(_load_avatars().values())}


@router.get("/avatars/{avatar_id}")
def get_avatar(avatar_id: str) -> Dict[str, Any]:
    avatars = _load_avatars()
    if avatar_id not in avatars:
        raise HTTPException(status_code=404, detail=f"Avatar '{avatar_id}' not found")
    profile = avatars[avatar_id]
    if profile.get("reconstruction_mode") == "camerahmr_smplx" and "skeleton" not in profile:
        # Built before joints were stored: fetch them from the finished job once.
        if _backfill_skeleton(avatar_id):
            profile = _load_avatars().get(avatar_id, profile)
    return profile


@router.post("/avatars/upload")
async def upload_user_avatar(
    request: Request,
    filename: str = Query("base_body.obj"),
    avatar_id: Optional[str] = Query(None),
    height_cm: Optional[float] = Query(None),
) -> Dict[str, Any]:
    """Accept raw .obj bytes from Niya's pipeline or the user's computer (no python-multipart needed)."""
    raw = await request.body()
    if not raw or len(raw) < 32:
        raise HTTPException(status_code=400, detail="Empty or invalid .obj body upload")
    return ingest_user_obj_bytes(raw, filename=filename, avatar_id=avatar_id, height_cm=height_cm)


@router.post("/avatars/reconstruct")
def post_reconstruct_avatar(req: ReconstructAvatarRequest) -> Dict[str, Any]:
    """Start building a user's 3D body from 4 uploaded photos + height."""
    return reconstruct_user_avatar(req)


@router.get("/avatars/{avatar_id}/build")
def get_avatar_build(avatar_id: str) -> Dict[str, Any]:
    """How the user's 3D body build is going: none | queued | processing | ready | failed (+ error)."""
    resolved_id = _safe_avatar_id(avatar_id)
    if not ml1_api_url():
        return {"avatar_id": resolved_id, "build_status": "ready" if resolved_id in _load_avatars() else "none"}
    return check_ml1_build(resolved_id)


@router.delete("/avatars/{avatar_id}")
def delete_user_avatar(avatar_id: str) -> Dict[str, Any]:
    """Delete a user's generated avatar mesh, job photos, and cached garment fits."""
    safe_id = _safe_identifier(avatar_id)
    if safe_id in {"avatar_slim", "avatar_athletic", "avatar_plus"}:
        raise HTTPException(status_code=400, detail="Preset avatars cannot be deleted")
    resolved_id = _safe_avatar_id(safe_id)
    removed = False
    for ext in ("obj", "glb", "json"):
        p = USER_AVATARS_DIR / f"{resolved_id}.{ext}"
        if p.exists():
            p.unlink(missing_ok=True)
            removed = True
    for old_fit in FITTED_CACHE_DIR.glob(f"fit_{resolved_id}_*.glb"):
        old_fit.unlink(missing_ok=True)
        removed = True
    job_dir = JOBS_DIR / resolved_id
    if job_dir.exists():
        shutil.rmtree(job_dir, ignore_errors=True)
        removed = True
    return {"deleted": True, "avatar_id": resolved_id, "removed_files": removed}


@router.post("/tryon/fit")
def post_tryon_fit(req: TryOnFitRequest) -> Dict[str, Any]:
    if req.custom_body_obj_path is not None:
        raise HTTPException(status_code=400, detail="custom_body_obj_path is not allowed over HTTP")
    return run_tryon_fit(req)
