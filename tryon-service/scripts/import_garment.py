"""
Standalone Importer for Real 3D Garment Meshes (.OBJ or .GLB -> SMPL-X Catalog).

Converts any external 3D garment mesh (exported from Blender, CLO 3D, Marvelous
Designer, Cloth3D, GarmentCode, or Sketchfab) into S/M/L/XL SMPL-X-rigged .GLB
variants and registers it in tryon-service/catalog/catalog.json.

If the input is a .GLB with embedded PBR textures/materials, all textures and
materials are preserved intact across all 4 size variants.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any, Dict, Tuple

import numpy as np

TRYON_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TRYON_ROOT))

from backend_tryon.mesh_io import (
    SMPLX_REST_JOINTS,
    compute_smplx_skin_weights,
    compute_vertex_normals,
    load_glb,
    load_obj,
    patch_glb_geometry,
    save_glb,
)

SIZE_SCALES: Dict[str, float] = {"S": 0.92, "M": 1.00, "L": 1.09, "XL": 1.18}


def _ellipse_circ_cm(rx: float, rz: float) -> float:
    h = ((rx - rz) ** 2) / ((rx + rz) ** 2 + 1e-12)
    return round(math.pi * (rx + rz) * (1.0 + (3.0 * h) / (10.0 + math.sqrt(4.0 - 3.0 * h))) * 100.0, 1)


def _measure_band_cm(vertices: np.ndarray, y_m: float, x_limit: float = 0.25) -> float:
    pts = vertices[(np.abs(vertices[:, 1] - y_m) <= 0.03) & (np.abs(vertices[:, 0]) <= x_limit)]
    if pts.shape[0] < 6:
        pts = vertices[np.abs(vertices[:, 1] - y_m) <= 0.08]
    if pts.shape[0] < 4:
        return 96.0
    rx = float(np.percentile(np.abs(pts[:, 0]), 96))
    rz = float(0.5 * (np.percentile(pts[:, 2], 96) - np.percentile(pts[:, 2], 4)))
    return _ellipse_circ_cm(max(rx, 0.10), max(rz, 0.07))


def _auto_normalize_garment(v: np.ndarray, category: str) -> np.ndarray:
    out = v.astype(np.float32).copy()
    ext = out.max(axis=0) - out.min(axis=0)
    if ext[2] > ext[1] * 1.25:
        out = np.column_stack([out[:, 0], out[:, 2], -out[:, 1]]).astype(np.float32)
        ext = out.max(axis=0) - out.min(axis=0)

    scale = 1.0
    if ext[1] > 500.0:
        scale = 0.001
    elif ext[1] > 5.0:
        scale = 0.01
    out *= scale

    cx = 0.5 * (float(out[:, 0].min()) + float(out[:, 0].max()))
    cz = 0.5 * (float(out[:, 2].min()) + float(out[:, 2].max()))
    out[:, 0] -= cx
    out[:, 2] -= cz

    # Align top/waist height to canonical 1.74m SMPL-X garment frame if needed
    max_y = float(out[:, 1].max())
    if category == "top" and (max_y < 1.15 or max_y > 1.60):
        out[:, 1] += 1.43 - max_y
    elif category == "bottom" and (max_y < 0.85 or max_y > 1.20):
        out[:, 1] += 1.06 - max_y
    return out


def import_garment(
    input_path: str | Path,
    garment_id: str,
    name: str,
    category: str = "top",
    brand_style: str = "Custom Studio",
    fabric_type: str = "100% Cotton",
    stretch_warp: float = 3.0,
    stretch_weft: float = 8.0,
    color_hex: str = "#374151",
) -> Dict[str, Any]:
    src = Path(input_path)
    ext = src.suffix.lower()
    if ext == ".glb":
        mesh = load_glb(src)
    elif ext == ".obj":
        mesh, _ = load_obj(src, normalize=False)
    else:
        raise ValueError(f"Unsupported input file format '{ext}'. Use .obj or .glb")

    base_v = _auto_normalize_garment(mesh.vertices, category)
    g_dir = TRYON_ROOT / "catalog" / "garments" / garment_id
    g_dir.mkdir(parents=True, exist_ok=True)

    variants: Dict[str, Any] = {}
    for sz, scale in SIZE_SCALES.items():
        y_center = 1.18 if category == "top" else 0.95
        v_sz = base_v.copy()
        v_sz[:, 0] *= scale
        v_sz[:, 2] *= scale
        v_sz[:, 1] = y_center + (v_sz[:, 1] - y_center) * (1.0 + 0.25 * (scale - 1.0))
        n_sz = compute_vertex_normals(v_sz, mesh.faces)

        glb_path = g_dir / f"{garment_id}_{sz}.glb"
        if ext == ".glb":
            glb_bytes = patch_glb_geometry(src, glb_path, vertices=v_sz, normals=n_sz)
        else:
            joints, weights = compute_smplx_skin_weights(v_sz, SMPLX_REST_JOINTS)
            mesh.vertices = v_sz
            mesh.normals = n_sz
            mesh.joints = joints
            mesh.weights = weights
            mesh.name = f"{garment_id}_{sz}"
            glb_bytes = save_glb(mesh, glb_path, include_skeleton=True)

        if category == "top":
            dims = {
                "chest_cm": _measure_band_cm(v_sz, 1.28),
                "waist_cm": _measure_band_cm(v_sz, 1.06),
                "shoulder_cm": round(float(np.percentile(np.abs(v_sz[np.abs(v_sz[:, 1] - 1.38) <= 0.04][:, 0]), 96)) * 200.0, 1),
                "body_length_cm": round(float(v_sz[:, 1].max() - v_sz[:, 1].min()) * 100.0, 1),
            }
        else:
            dims = {
                "waist_cm": _measure_band_cm(v_sz, 1.03),
                "hips_cm": _measure_band_cm(v_sz, 0.92),
                "inseam_cm": round(max(65.0, (0.86 - float(v_sz[:, 1].min())) * 100.0), 1),
            }

        variants[sz] = {
            "size": sz,
            "glb_path": f"catalog/garments/{garment_id}/{glb_path.name}",
            "glb_size_kb": round(glb_bytes / 1024.0, 1),
            "vertex_count": int(v_sz.shape[0]),
            "face_count": int(mesh.faces.shape[0]),
            "measurements_cm": dims,
        }

    meta = {
        "garment_id": garment_id,
        "name": name,
        "brand_style": brand_style,
        "category": category,
        "rig_version": "smplx_v1.2",
        "skeleton_joints": 22,
        "fabric_type": fabric_type,
        "fabric_stretch_pct": {"warp": stretch_warp, "weft": stretch_weft},
        "thickness_mm": 1.6,
        "ease_cm": {"chest": 4.0, "waist": 5.0} if category == "top" else {"waist": 2.5, "hips": 4.0},
        "color_hex": color_hex,
        "sizes": list(SIZE_SCALES.keys()),
        "variants": variants,
    }
    (g_dir / "metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    cat_path = TRYON_ROOT / "catalog" / "catalog.json"
    catalog = json.loads(cat_path.read_text(encoding="utf-8"))
    catalog["garments"] = [g for g in catalog["garments"] if g["garment_id"] != garment_id]
    catalog["garments"].append(meta)
    catalog["garment_count"] = len(catalog["garments"])
    catalog["total_size_variants"] = sum(len(g["variants"]) for g in catalog["garments"])
    cat_path.write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    return meta


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Import an external .obj/.glb garment into the 3D try-on catalog.")
    p.add_argument("--input", required=True, help="Path to source .obj or .glb garment")
    p.add_argument("--garment-id", required=True, help="Slug ID, e.g. denim-trucker-jacket")
    p.add_argument("--name", required=True, help="Display name")
    p.add_argument("--category", choices=["top", "bottom"], default="top")
    p.add_argument("--brand-style", default="Custom Studio")
    p.add_argument("--fabric", default="100% Cotton")
    p.add_argument("--stretch-warp", type=float, default=3.0)
    p.add_argument("--stretch-weft", type=float, default=8.0)
    p.add_argument("--color-hex", default="#374151")
    args = p.parse_args()

    out = import_garment(
        input_path=args.input,
        garment_id=args.garment_id,
        name=args.name,
        category=args.category,
        brand_style=args.brand_style,
        fabric_type=args.fabric,
        stretch_warp=args.stretch_warp,
        stretch_weft=args.stretch_weft,
        color_hex=args.color_hex,
    )
    print(f"Imported '{out['name']}' ({out['garment_id']}) with {len(out['variants'])} sizes into catalog.json")
