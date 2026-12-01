"""
Drop-in FastAPI Router for the 3D Virtual Try-On Backend (FR-15 to FR-22).

Supports uploading any user's real 3D body mesh (.obj from Niya's pipeline)
via POST /api/v1/avatars/upload, automatically normalizing it, extracting body
measurements, converting to .glb for the viewer, and fitting all catalog garments.
"""

from __future__ import annotations

import base64
import binascii
import json
import re
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, Optional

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


# ── Niya's ML1 pipeline (ml1/create_twin.py) ─────────────────────────────────
# It needs CameraHMR, PyTorch and the licensed SMPL-X files, usually in their own
# Python environment, so it runs as a separate program:
#   CAMERAHMR_DIR       CameraHMR checkout (its mesh_estimator.py is imported)
#   ML1_PYTHON          Python with CameraHMR's packages (default: this Python)
#   SMPLX_MODEL_FOLDER  SMPL-X model files (read by ml1/fuse_views.py)
#   ML1_TIMEOUT_S       seconds before giving up (default 600)
# Without CAMERAHMR_DIR the service builds a labelled stand-in body instead.
ML1_DIR = REPO_ROOT / "ml1"
TEMPLATE_OBJ = ROOT / "catalog" / "templates" / "user_base_body.obj"
VIEWS = ("front", "back", "left", "right")
PHOTO_EXTS = ("jpg", "jpeg", "png", "webp")


def ml1_available() -> bool:
    camerahmr = os.environ.get("CAMERAHMR_DIR")
    return bool(camerahmr) and (Path(camerahmr) / "mesh_estimator.py").exists()


def prepare_job_folder(job_dir: Path, height_cm: float, photos: Dict[str, str]) -> None:
    """Writes the job folder in the layout create_twin.py expects: <view>.<ext> + user_input.json."""
    job_dir.mkdir(parents=True, exist_ok=True)
    for slot in VIEWS:
        raw_b64 = photos.get(slot)
        if not raw_b64:
            continue
        img_bytes, ext = _decode_image_payload(raw_b64)
        # Remove this view's photo from an earlier upload; create_twin picks the first extension it finds.
        for old_ext in PHOTO_EXTS:
            (job_dir / f"{slot}.{old_ext}").unlink(missing_ok=True)
        (job_dir / f"{slot}.{ext}").write_bytes(img_bytes)
    (job_dir / "user_input.json").write_text(
        json.dumps({"height_m": round(height_cm / 100.0, 4)}, indent=2), encoding="utf-8"
    )


def run_create_twin(job_dir: Path) -> Dict[str, Any]:
    """Runs ml1/create_twin.py on the job folder and returns its body.json."""
    camerahmr = os.environ["CAMERAHMR_DIR"]
    body_json = job_dir / "body.json"
    body_json.unlink(missing_ok=True)
    env = dict(os.environ)
    env["PYTHONPATH"] = os.pathsep.join(p for p in (camerahmr, str(ML1_DIR), env.get("PYTHONPATH")) if p)
    try:
        subprocess.run(
            [os.environ.get("ML1_PYTHON", sys.executable), str(ML1_DIR / "create_twin.py"), str(job_dir.resolve())],
            cwd=camerahmr,
            env=env,
            check=False,
            timeout=float(os.environ.get("ML1_TIMEOUT_S", "600")),
        )
    except subprocess.TimeoutExpired:
        return {"status": "failed", "error": "internal error: 3D reconstruction took too long"}
    if not body_json.exists():
        return {"status": "failed", "error": "internal error: create_twin.py did not write body.json"}
    return json.loads(body_json.read_text(encoding="utf-8"))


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


def reconstruct_user_avatar(req: ReconstructAvatarRequest) -> Dict[str, Any]:
    """Builds the user's 3D body with Niya's ML1 pipeline (or a labelled stand-in) and registers it."""
    resolved_id = _safe_avatar_id(req.avatar_id)
    job_dir = JOBS_DIR / resolved_id
    prepare_job_folder(job_dir, req.height_cm, req.photos or {})

    extra: Dict[str, Any]
    if ml1_available():
        body = run_create_twin(job_dir)
        if body.get("status") != "done":
            error = str(body.get("error") or "unknown error")
            # Photo or input problems go back to the user as they are; internal ones get a generic message.
            if error.startswith("internal error"):
                raise HTTPException(status_code=500, detail="We couldn't build your 3D model right now. Please try again later.")
            raise HTTPException(status_code=422, detail=error)
        obj_path = job_dir / "body.obj"
        save_obj(load_glb(job_dir / str(body.get("mesh_file") or "body.glb")), obj_path)
        obj_bytes = obj_path.read_bytes()
        extra = {
            "reconstruction_mode": "camerahmr_smplx",
            "warnings": body.get("warnings") or [],
            "estimated_cm": body.get("estimated") or {},
        }
    else:
        template = TEMPLATE_OBJ if TEMPLATE_OBJ.exists() else AVATARS_DIR / "avatar_athletic.obj"
        obj_bytes = scale_obj_to_height(template, req.height_cm)
        extra = {"reconstruction_mode": "smplx_template_fallback", "warnings": [], "estimated_cm": {}}

    params = ingest_user_obj_bytes(obj_bytes, avatar_id=resolved_id, height_cm=req.height_cm)
    params.update(extra)
    params["input_height_cm"] = round(req.height_cm, 1)
    (USER_AVATARS_DIR / f"{resolved_id}.json").write_text(json.dumps(params, indent=2), encoding="utf-8")
    return params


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
    return avatars[avatar_id]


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
    """Reconstruct a user's 3D body mesh from 4 uploaded photos + height."""
    return reconstruct_user_avatar(req)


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
