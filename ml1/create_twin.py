"""
Unified ML1 Twin Reconstruction Runner (API & CLI entrypoint).

Given a job folder containing 4 user photos (front, back, left, right) and a
target height (cm), runs the fullest available reconstruction pipeline:
  1. Live CameraHMR + SMPL-X (`CAMERAHMR_DIR` and `SMPLX_MODEL_DIR` available)
  2. Precomputed `*_body_data.json` + SMPL-X (`SMPLX_MODEL_DIR` available)
  3. Height-scaled SMPL-X template fallback (10,475-vertex SMPL-X mesh scaled to
     the user's exact height when licensed CameraHMR/SMPL-X weights are absent)
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
TRYON_ROOT = REPO_ROOT / "tryon-service"
DEFAULT_TEMPLATE_OBJ = TRYON_ROOT / "catalog" / "templates" / "user_base_body.obj"


def _has_view_betas(job_dir: Path) -> bool:
    return all((job_dir / f"{v}_body_data.json").exists() for v in ("front", "back", "left", "right"))


def _scale_obj_to_height(src_obj: Path, dst_obj: Path, height_cm: float) -> None:
    """Scale a canonical SMPL-X .obj mesh to the exact user height (cm)."""
    verts = []
    other_lines = []
    with open(src_obj, "r", encoding="utf-8") as f:
        for line in f:
            if line.startswith("v "):
                parts = line.strip().split()
                verts.append([float(parts[1]), float(parts[2]), float(parts[3])])
            else:
                other_lines.append(line)

    ys = [v[1] for v in verts]
    cur_h = max(ys) - min(ys)
    target_m = height_cm / 100.0
    scale = target_m / max(cur_h, 1e-6)
    min_y = min(ys)

    dst_obj.parent.mkdir(parents=True, exist_ok=True)
    with open(dst_obj, "w", encoding="utf-8") as out:
        for vx, vy, vz in verts:
            out.write(f"v {vx * scale:.6f} {(vy - min_y) * scale:.6f} {vz * scale:.6f}\n")
        for line in other_lines:
            out.write(line)


def create_twin(
    job_dir: str | Path,
    height_cm: float,
    avatar_id: str = "user_twin",
    output_dir: Optional[str | Path] = None,
) -> Dict[str, Any]:
    """Create a 3D avatar .obj + .glb + avatar_params.json for a user job folder."""
    job_path = Path(job_dir)
    out_path = Path(output_dir) if output_dir else job_path
    out_path.mkdir(parents=True, exist_ok=True)

    camerahmr_dir = os.environ.get("CAMERAHMR_DIR")
    smplx_dir = os.environ.get("SMPLX_MODEL_DIR")
    obj_out = out_path / f"{avatar_id}.obj"
    mode = "smplx_template_fallback"

    # Mode 1: Run CameraHMR on the 4 photos if configured locally
    if camerahmr_dir and Path(camerahmr_dir).exists() and not _has_view_betas(job_path):
        demo_py = Path(camerahmr_dir) / "demo.py"
        if demo_py.exists():
            subprocess.run(
                [
                    sys.executable,
                    str(demo_py),
                    "--image_folder",
                    str(job_path),
                    "--output_folder",
                    str(out_path),
                    "--model_type",
                    "smplx",
                ],
                cwd=camerahmr_dir,
                check=True,
            )

    # Mode 2: Fuse 4-view betas with SMPL-X if betas + SMPL-X model weights exist
    if _has_view_betas(job_path) and smplx_dir and Path(smplx_dir).exists():
        from ml1.fuse_views import fuse_job_folder

        fuse_job_folder(
            input_dir=job_path,
            output_dir=out_path,
            user_height_m=height_cm / 100.0,
            model_folder=smplx_dir,
        )
        generated_obj = out_path / "fused_body_tester.obj"
        if generated_obj.exists():
            obj_out.write_bytes(generated_obj.read_bytes())
            mode = "camerahmr_smplx" if camerahmr_dir else "smplx_betas"

    # Mode 3: Height-scaled real SMPL-X mesh fallback when 12 GB weights are absent
    if not obj_out.exists():
        template = DEFAULT_TEMPLATE_OBJ
        if not template.exists():
            template = TRYON_ROOT / "catalog" / "avatars" / "avatar_athletic.obj"
        _scale_obj_to_height(template, obj_out, height_cm)
        mode = "smplx_template_fallback"

    if str(TRYON_ROOT) not in sys.path:
        sys.path.insert(0, str(TRYON_ROOT))
    from backend_tryon.body_analyzer import normalize_and_analyze_obj
    from backend_tryon.mesh_io import save_glb

    mesh, params = normalize_and_analyze_obj(obj_out, avatar_id=avatar_id)
    glb_out = out_path / f"{avatar_id}.glb"
    glb_bytes = save_glb(mesh, glb_out, include_skeleton=False)
    params["reconstruction_mode"] = mode
    params["input_height_cm"] = round(height_cm, 1)
    params["files"] = {
        "obj": str(obj_out),
        "glb": str(glb_out),
        "glb_size_kb": round(glb_bytes / 1024.0, 1),
    }
    (out_path / f"{avatar_id}.json").write_text(json.dumps(params, indent=2), encoding="utf-8")
    return params


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create a 3D digital twin from 4 user photos + height.")
    parser.add_argument("--job-dir", required=True, help="Folder containing front/back/left/right photos")
    parser.add_argument("--height-cm", type=float, required=True, help="User height in centimetres")
    parser.add_argument("--avatar-id", default="user_twin", help="Output avatar identifier")
    parser.add_argument("--output-dir", default=None, help="Output folder (defaults to job-dir)")
    args = parser.parse_args()

    res = create_twin(
        job_dir=args.job_dir,
        height_cm=args.height_cm,
        avatar_id=args.avatar_id,
        output_dir=args.output_dir,
    )
    print(json.dumps(res, indent=2))
