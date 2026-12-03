"""
Automatic .OBJ Body Mesh Normalizer & Anthropometric Measurement Extractor.

Takes any user-generated 3D human body mesh (.obj) from Niya's pipeline
(SMPL-X, PIFuHD, or scanned mesh), normalizes orientation & scale, and extracts:
- Canonical normalized MeshData (meters, Y-up, centered X/Z, floor y=0)
- Real cross-section circumferences (chest, waist, hips) & widths (shoulder_width, height, inseam)
- Regional scale_factors so LBS garment deformation adapts directly to this exact mesh
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict, Tuple

import numpy as np

from backend_tryon.mesh_io import MeshData, compute_vertex_normals, load_obj


def _ellipse_circ(rx: float, rz: float) -> float:
    h = ((rx - rz) ** 2) / ((rx + rz) ** 2 + 1e-12)
    return math.pi * (rx + rz) * (1.0 + (3.0 * h) / (10.0 + math.sqrt(4.0 - 3.0 * h)))


def _slice_radii(
    vertices: np.ndarray,
    y_norm: float,
    band: float = 0.025,
    torso_x_limit: float = 0.28,
    split_arms: bool = False,
) -> Tuple[float, float]:
    """
    Estimate half-width (rx) and half-depth (rz) at normalized height fraction y_norm in [0, 1].
    Filters out outstretched arms using torso_x_limit (meters) and optional armpit gap splitting.
    """
    h = float(vertices[:, 1].max() - vertices[:, 1].min())
    y_target = float(vertices[:, 1].min()) + y_norm * h
    mask = (np.abs(vertices[:, 1] - y_target) <= band * h) & (np.abs(vertices[:, 0]) <= torso_x_limit)
    pts = vertices[mask]
    if pts.shape[0] < 8:
        mask = np.abs(vertices[:, 1] - y_target) <= (band * 2.5) * h
        pts = vertices[mask]
    if pts.shape[0] < 4:
        return 0.16, 0.11

    if split_arms and pts.shape[0] >= 16:
        ax = np.sort(np.abs(pts[:, 0]))
        for i in range(len(ax) - 1):
            if ax[i] > 0.13 and (ax[i + 1] - ax[i]) > 0.035:
                pts = pts[np.abs(pts[:, 0]) <= ax[i] + 0.005]
                break

    # Use robust 95th percentile half-extents to ignore isolated scan noise
    rx = float(np.percentile(np.abs(pts[:, 0]), 96))
    rz = float(0.5 * (np.percentile(pts[:, 2], 96) - np.percentile(pts[:, 2], 4)))
    return max(rx, 0.08), max(rz, 0.06)


def normalize_and_analyze_obj(
    obj_path: str | Path,
    avatar_id: str = "user_avatar",
    target_height_cm: float | None = None,
) -> Tuple[MeshData, Dict[str, Any]]:
    """
    Load any raw .obj body mesh, auto-fix Z-up & units, verify outward normals,
    and return (normalized_mesh, avatar_params_dict).
    """
    raw_mesh, _ = load_obj(obj_path, normalize=False)
    v = raw_mesh.vertices.astype(np.float32).copy()
    f = raw_mesh.faces.copy()

    # 1. Auto-detect Z-up (common in Blender/CAD exports) and rotate -90 deg around X -> Y-up
    ext = v.max(axis=0) - v.min(axis=0)
    rotated_z_up = False
    if ext[2] > ext[1] * 1.25:
        v = np.column_stack([v[:, 0], v[:, 2], -v[:, 1]]).astype(np.float32)
        ext = v.max(axis=0) - v.min(axis=0)
        rotated_z_up = True

    # 2. Auto-detect units (mm or cm -> meters)
    scale = 1.0
    if ext[1] > 500.0:
        scale = 0.001
    elif ext[1] > 5.0:
        scale = 0.01
    v *= scale

    if target_height_cm and target_height_cm > 0:
        cur_h = float(v[:, 1].max() - v[:, 1].min())
        if cur_h > 1e-6:
            h_scale = (target_height_cm / 100.0) / cur_h
            v *= h_scale
            scale *= h_scale

    # 3. Center X/Z and place lowest point at y = 0
    cx = 0.5 * (float(v[:, 0].min()) + float(v[:, 0].max()))
    cz = 0.5 * (float(v[:, 2].min()) + float(v[:, 2].max()))
    min_y = float(v[:, 1].min())
    v[:, 0] -= cx
    v[:, 1] -= min_y
    v[:, 2] -= cz

    # 4. Compute normals and ensure outward orientation relative to mesh centroid
    n = compute_vertex_normals(v, f)
    centroid = v.mean(axis=0)
    radial = v - centroid[None, :]
    if float(np.mean(np.einsum("ij,ij->i", radial, n))) < 0.0:
        f = f[:, [0, 2, 1]]
        n = -n

    height_m = float(v[:, 1].max() - v[:, 1].min())
    arm_span_m = float(v[:, 0].max() - v[:, 0].min())
    is_t_pose = (arm_span_m / max(height_m, 1e-6)) > 0.80

    # Dense SMPL-X meshes in T-pose / A-pose need tighter torso limits so arms are excluded
    dense = v.shape[0] > 3000
    chest_lim = 0.22 if dense else 0.30
    waist_lim = 0.22 if dense else 0.28
    hip_lim = 0.23 if dense else 0.28
    shoulder_lim = 0.235 if dense else 0.35

    # Anatomical height fractions (standard human proportions)
    hip_rx, hip_rz = _slice_radii(v, 0.52, torso_x_limit=hip_lim)
    waist_rx, waist_rz = _slice_radii(v, 0.62, torso_x_limit=waist_lim)
    chest_rx, chest_rz = _slice_radii(v, 0.73, torso_x_limit=chest_lim, split_arms=True)
    shoulder_rx, _ = _slice_radii(v, 0.81 if dense else 0.80, torso_x_limit=shoulder_lim)

    chest_cm = round(_ellipse_circ(chest_rx, chest_rz) * 100.0, 1)
    waist_cm = round(_ellipse_circ(waist_rx, waist_rz) * 100.0, 1)
    hips_cm = round(_ellipse_circ(hip_rx, hip_rz) * 100.0, 1)
    shoulder_cm = round(2.0 * shoulder_rx * 100.0, 1)
    inseam_cm = round(0.47 * height_m * 100.0, 1)
    height_cm = round(height_m * 100.0, 1)

    # Scale factors relative to canonical 1.74m neutral SMPL-X garment rest template
    hs = float(np.clip(height_m / 1.74, 0.78, 1.25))
    ws = float(np.clip(((chest_rx / 0.178) + (hip_rx / 0.175)) * 0.5, 0.75, 1.35))
    ds = float(np.clip(((chest_rz / 0.125) + (hip_rz / 0.115)) * 0.5, 0.75, 1.40))

    chest_boost = float(np.clip((chest_rx / 0.178) / max(ws, 0.1), 0.85, 1.25))
    waist_boost = float(np.clip((waist_rx / 0.145) / max(ws, 0.1), 0.82, 1.30))
    hip_boost = float(np.clip((hip_rx / 0.175) / max(ws, 0.1), 0.85, 1.25))

    # Catalog garments are rigged in A-pose; lift shoulders when the user mesh is in T-pose
    pose = [0.0] * 66
    if is_t_pose:
        pose[16 * 3 + 2] = 0.72   # left_shoulder (+Z raises left arm to T-pose)
        pose[17 * 3 + 2] = -0.72  # right_shoulder (-Z raises right arm to T-pose)

    mesh = MeshData(
        vertices=v,
        faces=f,
        normals=n,
        uvs=raw_mesh.uvs,
        base_color=(0.76, 0.72, 0.69, 1.0),
        metallic=0.0,
        roughness=0.78,
        name=avatar_id,
        extras={
            "avatar_id": avatar_id,
            "source_file": Path(obj_path).name,
            "rotated_z_up": rotated_z_up,
            "detected_pose": "t_pose" if is_t_pose else "a_pose",
        },
    )

    params = {
        "avatar_id": avatar_id,
        "body_type": "custom_user_mesh",
        "source_filename": Path(obj_path).name,
        "rig_version": "smplx_v1.2",
        "betas": [0.0] * 10,
        "pose": pose,
        "normalization": {
            "applied_scale": round(scale, 6),
            "rotated_z_up_to_y_up": rotated_z_up,
            "detected_pose": "t_pose" if is_t_pose else "a_pose",
            "vertex_count": int(v.shape[0]),
            "face_count": int(f.shape[0]),
        },
        "scale_factors": {
            "height_scale": round(hs, 4),
            "width_scale": round(ws, 4),
            "depth_scale": round(ds, 4),
            "chest_boost": round(chest_boost, 4),
            "waist_boost": round(waist_boost, 4),
            "hip_boost": round(hip_boost, 4),
        },
        "measurements_cm": {
            "height": height_cm,
            "chest": chest_cm,
            "waist": waist_cm,
            "hips": hips_cm,
            "shoulder_width": shoulder_cm,
            "inseam": inseam_cm,
        },
    }
    return mesh, params
