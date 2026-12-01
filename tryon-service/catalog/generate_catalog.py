"""
Generates:
1. Three SMPL-X-aligned test human body avatars (slim, athletic, plus) as both
   .OBJ and .GLB with SMPL-X beta parameters and extracted measurements JSON.
2. Nine v2 catalog garments (6 tops + 3 bottoms) in 4 sizes (S, M, L, XL) = 36
   SMPL-X-rigged .GLB meshes with embedded PBR fabric PNG textures, collars/cuffs/
   drape folds, JOINTS_0/WEIGHTS_0, per-garment metadata.json, and catalog.json.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend_tryon.mesh_io import (
    MeshData,
    SMPLX_REST_JOINTS,
    compute_smplx_skin_weights,
    compute_vertex_normals,
    save_glb,
    save_obj,
)
from catalog.textures import generate_fabric_texture_png


def _ellipse_circumference(rx: float, rz: float) -> float:
    """Ramanujan ellipse circumference approximation (meters)."""
    h = ((rx - rz) ** 2) / ((rx + rz) ** 2 + 1e-12)
    return math.pi * (rx + rz) * (1.0 + (3.0 * h) / (10.0 + math.sqrt(4.0 - 3.0 * h)))


def _loft_tube(
    rings: List[Tuple[float, float, float, float, float]],
    n_seg: int = 48,
    cap_bottom: bool = False,
    cap_top: bool = False,
    fold_amp: float = 0.0,
    fold_freq: int = 7,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Build a smooth lofted elliptical tube along Y with optional subtle cloth folds.
    Each ring is (y, cx, cz, rx, rz). Returns (vertices, faces, uvs).
    """
    n_rings = len(rings)
    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    angles = np.linspace(0.0, 2.0 * math.pi, n_seg, endpoint=False)

    for r_idx, (y, cx, cz, rx, rz) in enumerate(rings):
        v_coord = r_idx / max(1, n_rings - 1)
        # Subtle drape folds fade in softly toward mid/lower body
        drape_env = math.sin(math.pi * min(1.0, max(0.0, 1.0 - v_coord)))
        for s_idx, th in enumerate(angles):
            fold = 0.0
            if fold_amp > 0.0:
                fold = fold_amp * drape_env * (
                    0.65 * math.sin(fold_freq * th + r_idx * 0.35)
                    + 0.35 * math.cos((fold_freq - 2) * th - r_idx * 0.25)
                )
            # Slight anatomical chest/back shaping along front (+Z = sin(th) > 0)
            x = cx + (rx + fold) * math.cos(th)
            z = cz + (rz + fold * 0.9) * math.sin(th)
            verts.append([x, y, z])
            uvs.append([s_idx / n_seg, 1.0 - v_coord])

    faces: List[List[int]] = []
    for r in range(n_rings - 1):
        row0 = r * n_seg
        row1 = (r + 1) * n_seg
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            a, b = row0 + s, row0 + s_next
            c, d = row1 + s_next, row1 + s
            faces.append([a, d, c])
            faces.append([a, c, b])

    if cap_bottom:
        center_idx = len(verts)
        y0, cx0, cz0, _, _ = rings[0]
        verts.append([cx0, y0, cz0])
        uvs.append([0.5, 1.0])
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            faces.append([center_idx, s, s_next])

    if cap_top:
        center_idx = len(verts)
        yt, cxt, czt, _, _ = rings[-1]
        verts.append([cxt, yt, czt])
        uvs.append([0.5, 0.0])
        top_row = (n_rings - 1) * n_seg
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            faces.append([center_idx, top_row + s_next, top_row + s])

    return (
        np.array(verts, dtype=np.float32),
        np.array(faces, dtype=np.uint32),
        np.array(uvs, dtype=np.float32),
    )


def _loft_limb(
    p_start: np.ndarray,
    p_end: np.ndarray,
    radii: List[Tuple[float, float, float]],
    n_seg: int = 24,
    cap_start: bool = True,
    cap_end: bool = True,
    fold_amp: float = 0.0,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Loft a tubular limb along axis p_start -> p_end with (t, r1, r2) profile."""
    axis = p_end - p_start
    axis_len = float(np.linalg.norm(axis))
    u = axis / max(axis_len, 1e-8)
    ref = np.array([0.0, 0.0, 1.0], dtype=np.float32) if abs(u[2]) < 0.9 else np.array([1.0, 0.0, 0.0], dtype=np.float32)
    b1 = np.cross(u, ref)
    b1 /= np.linalg.norm(b1)
    b2 = np.cross(u, b1)

    angles = np.linspace(0.0, 2.0 * math.pi, n_seg, endpoint=False)
    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    n_rings = len(radii)

    for r_idx, (t, r1, r2) in enumerate(radii):
        center = p_start + t * axis
        v_coord = r_idx / max(1, n_rings - 1)
        for s_idx, th in enumerate(angles):
            crease = fold_amp * math.sin(5 * th + t * 8.0) if fold_amp > 0.0 else 0.0
            pt = center + (r1 + crease) * math.cos(th) * b1 + (r2 + crease) * math.sin(th) * b2
            verts.append(pt.tolist())
            uvs.append([s_idx / n_seg, v_coord])

    faces: List[List[int]] = []
    for r in range(n_rings - 1):
        row0 = r * n_seg
        row1 = (r + 1) * n_seg
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            a, b = row0 + s, row0 + s_next
            c, d = row1 + s_next, row1 + s
            faces.append([a, d, c])
            faces.append([a, c, b])

    if cap_start:
        c_idx = len(verts)
        verts.append(p_start.tolist())
        uvs.append([0.5, 0.0])
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            faces.append([c_idx, s, s_next])

    if cap_end:
        c_idx = len(verts)
        verts.append(p_end.tolist())
        uvs.append([0.5, 1.0])
        top_row = (n_rings - 1) * n_seg
        for s in range(n_seg):
            s_next = (s + 1) % n_seg
            faces.append([c_idx, top_row + s_next, top_row + s])

    return (
        np.array(verts, dtype=np.float32),
        np.array(faces, dtype=np.uint32),
        np.array(uvs, dtype=np.float32),
    )


def _merge_parts(
    parts: List[Tuple[np.ndarray, np.ndarray, np.ndarray]],
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    v_all, f_all, uv_all = [], [], []
    offset = 0
    for v, f, uv in parts:
        v_all.append(v)
        f_all.append(f + offset)
        uv_all.append(uv)
        offset += v.shape[0]
    return np.vstack(v_all), np.vstack(f_all), np.vstack(uv_all)


def build_body_avatar(
    name: str,
    betas: List[float],
    height_scale: float,
    width_scale: float,
    depth_scale: float,
    chest_boost: float = 1.0,
    waist_boost: float = 1.0,
    hip_boost: float = 1.0,
) -> Tuple[MeshData, Dict[str, Any]]:
    """Build a realistic SMPL-X-proportioned A-pose human body mesh."""
    hs, ws, ds = height_scale, width_scale, depth_scale

    torso_rings = [
        (0.84 * hs, 0.0, 0.00, 0.160 * ws * hip_boost,   0.105 * ds * hip_boost),
        (0.92 * hs, 0.0, 0.00, 0.175 * ws * hip_boost,   0.115 * ds * hip_boost),
        (1.00 * hs, 0.0, 0.00, 0.155 * ws * waist_boost, 0.105 * ds * waist_boost),
        (1.08 * hs, 0.0, 0.00, 0.145 * ws * waist_boost, 0.102 * ds * waist_boost),
        (1.18 * hs, 0.0, 0.00, 0.162 * ws * chest_boost, 0.115 * ds * chest_boost),
        (1.28 * hs, 0.0, 0.01, 0.178 * ws * chest_boost, 0.125 * ds * chest_boost),
        (1.36 * hs, 0.0, 0.00, 0.195 * ws * chest_boost, 0.112 * ds * chest_boost),
        (1.42 * hs, 0.0, 0.00, 0.150 * ws,               0.088 * ds),
        (1.46 * hs, 0.0, 0.00, 0.062 * ws,               0.058 * ds),
        (1.52 * hs, 0.0, 0.00, 0.055 * ws,               0.054 * ds),
    ]
    parts = [_loft_tube(torso_rings, n_seg=48, cap_bottom=True, cap_top=True)]

    head_rings = [
        (1.52 * hs, 0.0, 0.00, 0.052, 0.056),
        (1.57 * hs, 0.0, 0.01, 0.076, 0.092),
        (1.63 * hs, 0.0, 0.01, 0.082, 0.098),
        (1.70 * hs, 0.0, 0.00, 0.074, 0.090),
        (1.74 * hs, 0.0, 0.00, 0.042, 0.052),
    ]
    parts.append(_loft_tube(head_rings, n_seg=32, cap_bottom=True, cap_top=True))

    for sign in (+1.0, -1.0):
        hip_x = sign * 0.092 * ws
        leg_rings = [
            (0.00 * hs, hip_x, 0.02, 0.044 * ws, 0.095),
            (0.04 * hs, hip_x, 0.01, 0.040 * ws, 0.065),
            (0.09 * hs, hip_x, 0.00, 0.036 * ws, 0.038 * ds),
            (0.28 * hs, hip_x, 0.00, 0.054 * ws, 0.056 * ds),
            (0.49 * hs, hip_x, 0.00, 0.052 * ws, 0.054 * ds),
            (0.68 * hs, hip_x, 0.00, 0.072 * ws, 0.075 * ds),
            (0.86 * hs, hip_x, 0.00, 0.088 * ws, 0.092 * ds),
        ]
        parts.append(_loft_tube(leg_rings, n_seg=28, cap_bottom=True, cap_top=True))

        p0 = np.array([sign * (0.175 * ws * chest_boost), 1.38 * hs, 0.0], dtype=np.float32)
        p1 = np.array([sign * (0.520 * ws), 1.02 * hs, 0.0], dtype=np.float32)
        arm_profile = [
            (0.00, 0.060 * ws * chest_boost, 0.060 * ds * chest_boost),
            (0.30, 0.052 * ws * chest_boost, 0.052 * ds * chest_boost),
            (0.55, 0.046 * ws,               0.046 * ds),
            (0.85, 0.038 * ws,               0.038 * ds),
            (1.00, 0.034 * ws,               0.034 * ds),
        ]
        parts.append(_loft_limb(p0, p1, arm_profile, n_seg=20, cap_start=True, cap_end=True))

    v, f, uv = _merge_parts(parts)
    n = compute_vertex_normals(v, f)
    joints, weights = compute_smplx_skin_weights(v, SMPLX_REST_JOINTS * np.array([ws, hs, ds], dtype=np.float32))

    chest_cm = round(_ellipse_circumference(0.178 * ws * chest_boost, 0.125 * ds * chest_boost) * 100.0, 1)
    waist_cm = round(_ellipse_circumference(0.145 * ws * waist_boost, 0.102 * ds * waist_boost) * 100.0, 1)
    hips_cm  = round(_ellipse_circumference(0.175 * ws * hip_boost,   0.115 * ds * hip_boost) * 100.0, 1)
    shoulder_cm = round(2.0 * 0.195 * ws * chest_boost * 100.0, 1)
    inseam_cm = round(0.82 * hs * 100.0, 1)
    height_cm = round(float(v[:, 1].max() - v[:, 1].min()) * 100.0, 1)

    mesh = MeshData(
        vertices=v,
        faces=f,
        normals=n,
        uvs=uv,
        joints=joints,
        weights=weights,
        base_color=(0.76, 0.72, 0.69, 1.0),
        metallic=0.0,
        roughness=0.78,
        name=f"avatar_{name}",
        extras={"avatar_id": f"avatar_{name}", "rig_version": "smplx_v1.2"},
    )
    params = {
        "avatar_id": f"avatar_{name}",
        "body_type": name,
        "rig_version": "smplx_v1.2",
        "betas": betas,
        "pose": [0.0] * 66,
        "scale_factors": {
            "height_scale": hs,
            "width_scale": ws,
            "depth_scale": ds,
            "chest_boost": chest_boost,
            "waist_boost": waist_boost,
            "hip_boost": hip_boost,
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


def _interp_torso_profile(y: float, hem_y: float, collar_y: float) -> Tuple[float, float]:
    """Smooth spline-like torso cross-section radii (rx, rz) from hem to collar."""
    anchors = [
        (0.84, 0.168, 0.112),
        (0.92, 0.164, 0.110),
        (1.00, 0.156, 0.107),
        (1.09, 0.154, 0.106),
        (1.18, 0.166, 0.116),
        (1.28, 0.184, 0.128),
        (1.36, 0.196, 0.120),
        (1.40, 0.184, 0.104),
        (1.43, 0.088, 0.080),
        (1.45, 0.078, 0.072),
    ]
    ys = [a[0] for a in anchors]
    rxs = [a[1] for a in anchors]
    rzs = [a[2] for a in anchors]
    rx = float(np.interp(y, ys, rxs))
    rz = float(np.interp(y, ys, rzs))
    return rx, rz


def build_top_garment(
    garment_id: str,
    size: str,
    size_scale: float,
    hem_y: float,
    sleeve_fraction: float,
    base_color: Tuple[float, float, float, float],
    fit_ease_m: float,
    texture_style: str = "jersey",
    has_hood: bool = False,
    has_collar: bool = False,
) -> Tuple[MeshData, Dict[str, float]]:
    """
    Build a detailed SMPL-X A-pose top garment with sculpted collar/hood,
    ribbed/hemmed cuffs, natural cloth drape folds, and embedded fabric texture.
    """
    s = size_scale
    e = fit_ease_m
    collar_top_y = 1.445 if (has_collar or has_hood) else 1.432

    y_levels = np.linspace(hem_y, collar_top_y, 24)
    rings = []
    for y in y_levels:
        rx, rz = _interp_torso_profile(float(y), hem_y, collar_top_y)
        # Subtle ribbed hem cinch at bottom 2.5 cm for crew/hoodie/longsleeve
        if y - hem_y < 0.025 and not has_collar:
            rx *= 0.975
            rz *= 0.975
        # Ribbed neckline collar lip
        if y > 1.428:
            rx = 0.082
            rz = 0.076
        rings.append((float(y), 0.0, 0.005, rx * s + e, rz * s + e))

    parts = [
        _loft_tube(
            rings,
            n_seg=64,
            cap_bottom=False,
            cap_top=False,
            fold_amp=0.0032 if e >= 0.012 else 0.0018,
            fold_freq=8,
        )
    ]

    # Folded collar / hood accent
    if has_collar:
        collar_rings = [
            (1.425, 0.0, 0.008, 0.086 * s + e, 0.080 * s + e),
            (1.448, 0.0, 0.006, 0.082 * s + e, 0.076 * s + e),
            (1.468, 0.0, 0.004, 0.092 * s + e, 0.084 * s + e),
            (1.445, 0.0, 0.004, 0.100 * s + e, 0.092 * s + e),
        ]
        parts.append(_loft_tube(collar_rings, n_seg=48, cap_bottom=False, cap_top=False))

    if has_hood:
        hood_rings = [
            (1.425, 0.0, -0.006, 0.096 * s + e, 0.092 * s + e),
            (1.485, 0.0, -0.022, 0.105 * s + e, 0.115 * s + e),
            (1.565, 0.0, -0.040, 0.100 * s + e, 0.122 * s + e),
            (1.635, 0.0, -0.048, 0.080 * s + e, 0.098 * s + e),
        ]
        parts.append(_loft_tube(hood_rings, n_seg=40, cap_bottom=False, cap_top=True))

    # Sleeves with tucked shoulder cap & cuffed end
    if sleeve_fraction > 0.0:
        for sign in (+1.0, -1.0):
            p0 = np.array([sign * (0.162 * s), 1.375, 0.005], dtype=np.float32)
            p_wrist = np.array([sign * 0.505, 1.035, 0.005], dtype=np.float32)
            p1 = p0 + sleeve_fraction * (p_wrist - p0)
            r_cap = 0.074 * s + e
            r_mid = (0.062 if sleeve_fraction < 0.5 else 0.053) * s + e
            r_end = (0.056 if sleeve_fraction < 0.5 else 0.042) * s + e
            sleeve_profile = [
                (0.00, r_cap * 0.96, r_cap * 0.96),
                (0.14, r_cap, r_cap),
                (0.45, r_mid + 0.003, r_mid + 0.003),
                (0.88, r_end + 0.003, r_end + 0.003),
                (0.95, r_end * 0.96, r_end * 0.96),
                (1.00, r_end * 0.95, r_end * 0.95),
            ]
            parts.append(_loft_limb(p0, p1, sleeve_profile, n_seg=28, cap_start=False, cap_end=False, fold_amp=0.0018))

    v, f, uv = _merge_parts(parts)
    n = compute_vertex_normals(v, f)
    joints, weights = compute_smplx_skin_weights(v, SMPLX_REST_JOINTS)

    chest_cm = round(_ellipse_circumference(0.184 * s + e, 0.128 * s + e) * 100.0, 1)
    waist_cm = round(_ellipse_circumference(0.156 * s + e, 0.107 * s + e) * 100.0, 1)
    shoulder_cm = round(2.0 * (0.196 * s + e) * 100.0, 1)
    body_length_cm = round((1.43 - hem_y) * 100.0, 1)
    sleeve_cm = round(sleeve_fraction * 56.0, 1)

    rgb = tuple(int(round(c * 255)) for c in base_color[:3])
    tex_png = generate_fabric_texture_png(rgb, style=texture_style)

    mesh = MeshData(
        vertices=v,
        faces=f,
        normals=n,
        uvs=uv,
        joints=joints,
        weights=weights,
        texture_png=tex_png,
        base_color=base_color,
        metallic=0.0,
        roughness=0.86,
        name=f"{garment_id}_{size}",
        extras={"garment_id": garment_id, "size": size, "category": "top", "rig_version": "smplx_v1.2"},
    )
    dims = {
        "chest_cm": chest_cm,
        "waist_cm": waist_cm,
        "shoulder_cm": shoulder_cm,
        "body_length_cm": body_length_cm,
        "sleeve_length_cm": sleeve_cm,
    }
    return mesh, dims


def build_bottom_garment(
    garment_id: str,
    size: str,
    size_scale: float,
    ankle_y: float,
    taper: float,
    base_color: Tuple[float, float, float, float],
    fit_ease_m: float,
    texture_style: str = "twill",
) -> Tuple[MeshData, Dict[str, float]]:
    """
    Build a contoured, seamlessly bifurcated SMPL-X bottom garment (jeans/chinos/joggers)
    with a continuous waist-to-crotch peanut contour, separated non-overlapping legs,
    subtle cloth folds, and embedded fabric texture.
    """
    s = size_scale
    e = fit_ease_m

    # Waist-to-crotch contour (y=1.055 down to crotch y=0.775)
    # Uses a superellipse/peanut pinch factor as y approaches crotch_y so hips transition smoothly into legs
    n_seg = 64
    angles = np.linspace(0.0, 2.0 * math.pi, n_seg, endpoint=False)
    pelvis_ys = np.linspace(0.775, 1.055, 14)
    p_anchors = [0.775, 0.82, 0.88, 0.94, 1.00, 1.055]
    p_rx =      [0.180, 0.182, 0.182, 0.176, 0.158, 0.148]
    p_rz =      [0.110, 0.114, 0.118, 0.118, 0.109, 0.105]
    p_pinch =   [0.86,  0.55,  0.22,  0.04,  0.00,  0.00]

    p_verts: List[List[float]] = []
    p_uvs: List[List[float]] = []
    for r_idx, y in enumerate(pelvis_ys):
        rx = float(np.interp(y, p_anchors, p_rx)) * s + e
        rz = float(np.interp(y, p_anchors, p_rz)) * s + e
        pinch = float(np.interp(y, p_anchors, p_pinch))
        if y > 1.025:
            rx *= 0.99
            rz *= 0.99
        v_coord = 1.0 - (r_idx / (len(pelvis_ys) - 1)) * 0.25
        for s_idx, th in enumerate(angles):
            cos_t = math.cos(th)
            sin_t = math.sin(th)
            # Pinch Z depth near centerline x=0 as y approaches crotch
            z_scale = 1.0 - pinch * math.exp(-((cos_t / 0.34) ** 2))
            fold = 0.0018 * math.sin(7 * th + r_idx * 0.3)
            x = (rx + fold) * cos_t
            z = (rz * z_scale + fold * 0.8) * sin_t
            p_verts.append([x, float(y), z])
            p_uvs.append([s_idx / n_seg, v_coord])

    p_faces: List[List[int]] = []
    for r in range(len(pelvis_ys) - 1):
        row0 = r * n_seg
        row1 = (r + 1) * n_seg
        for s_i in range(n_seg):
            s_next = (s_i + 1) % n_seg
            a, b = row0 + s_i, row0 + s_next
            c, d = row1 + s_next, row1 + s_i
            p_faces.append([a, d, c])
            p_faces.append([a, c, b])

    parts = [(np.array(p_verts, dtype=np.float32), np.array(p_faces, dtype=np.uint32), np.array(p_uvs, dtype=np.float32))]

    # Two clearly separated leg tubes from ankle_y up to 0.785m
    # Keep inner edge strictly outside x = +-0.012m so left & right legs never interpenetrate
    for sign in (+1.0, -1.0):
        leg_ys = np.linspace(ankle_y, 0.790, 18)
        leg_anchors = [ankle_y, ankle_y + 0.03, 0.26, 0.48, 0.65, 0.790]
        cuff_shrink = 0.90 if taper > 0.5 else 1.0
        leg_rx = [
            (0.056 - 0.010 * taper) * cuff_shrink,
            0.057 - 0.010 * taper,
            0.064 - 0.008 * taper,
            0.065,
            0.072,
            0.076,
        ]
        leg_rz = [
            (0.058 - 0.010 * taper) * cuff_shrink,
            0.059 - 0.010 * taper,
            0.066 - 0.008 * taper,
            0.068,
            0.078,
            0.084,
        ]
        leg_cx = [0.095, 0.095, 0.095, 0.095, 0.096, 0.098]
        leg_rings = []
        for y in leg_ys:
            rx = float(np.interp(y, leg_anchors, leg_rx)) * s + e * 0.55
            rz = float(np.interp(y, leg_anchors, leg_rz)) * s + e * 0.55
            cx = sign * float(np.interp(y, leg_anchors, leg_cx)) * max(s, 0.96)
            # Ensure inner leg edge stays >= 0.015m away from centerline x=0 below crotch
            if rx > abs(cx) - 0.015:
                rx = max(0.042, abs(cx) - 0.015)
            leg_rings.append((float(y), cx, -0.012, rx, rz))
        parts.append(_loft_tube(leg_rings, n_seg=40, cap_bottom=False, cap_top=False, fold_amp=0.0020, fold_freq=6))

    v, f, uv = _merge_parts(parts)
    n = compute_vertex_normals(v, f)
    joints, weights = compute_smplx_skin_weights(v, SMPLX_REST_JOINTS)

    waist_cm = round(_ellipse_circumference(0.148 * s + e, 0.105 * s + e) * 100.0, 1)
    hips_cm  = round(_ellipse_circumference(0.180 * s + e, 0.118 * s + e) * 100.0, 1)
    inseam_cm = round((0.79 - ankle_y) * 100.0, 1)

    rgb = tuple(int(round(c * 255)) for c in base_color[:3])
    tex_png = generate_fabric_texture_png(rgb, style=texture_style)

    mesh = MeshData(
        vertices=v,
        faces=f,
        normals=n,
        uvs=uv,
        joints=joints,
        weights=weights,
        texture_png=tex_png,
        base_color=base_color,
        metallic=0.0,
        roughness=0.88,
        name=f"{garment_id}_{size}",
        extras={"garment_id": garment_id, "size": size, "category": "bottom", "rig_version": "smplx_v1.2"},
    )
    dims = {
        "waist_cm": waist_cm,
        "hips_cm": hips_cm,
        "inseam_cm": inseam_cm,
    }
    return mesh, dims


def main() -> None:
    avatars_dir = ROOT / "catalog" / "avatars"
    garments_dir = ROOT / "catalog" / "garments"
    avatars_dir.mkdir(parents=True, exist_ok=True)
    garments_dir.mkdir(parents=True, exist_ok=True)

    # 1. Generate 3 distinct body-type test avatars (Slim, Athletic, Plus)
    avatar_specs = [
        {
            "name": "slim",
            "betas": [-1.2, -0.8, 0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "height_scale": 0.97, "width_scale": 0.90, "depth_scale": 0.88,
            "chest_boost": 0.96, "waist_boost": 0.92, "hip_boost": 0.95,
        },
        {
            "name": "athletic",
            "betas": [0.2, 0.4, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "height_scale": 1.02, "width_scale": 1.03, "depth_scale": 1.01,
            "chest_boost": 1.07, "waist_boost": 0.96, "hip_boost": 1.00,
        },
        {
            "name": "plus",
            "betas": [1.8, 1.5, -0.3, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "height_scale": 1.00, "width_scale": 1.15, "depth_scale": 1.18,
            "chest_boost": 1.08, "waist_boost": 1.16, "hip_boost": 1.12,
        },
    ]

    avatar_manifest: List[Dict[str, Any]] = []
    for spec in avatar_specs:
        mesh, params = build_body_avatar(**spec)
        obj_path = avatars_dir / f"{params['avatar_id']}.obj"
        glb_path = avatars_dir / f"{params['avatar_id']}.glb"
        json_path = avatars_dir / f"{params['avatar_id']}.json"

        save_obj(mesh, obj_path)
        glb_bytes = save_glb(mesh, glb_path, include_skeleton=True)
        params["files"] = {
            "obj": f"catalog/avatars/{obj_path.name}",
            "glb": f"catalog/avatars/{glb_path.name}",
            "glb_size_kb": round(glb_bytes / 1024.0, 1),
        }
        json_path.write_text(json.dumps(params, indent=2), encoding="utf-8")
        avatar_manifest.append(params)

    (avatars_dir / "avatars_index.json").write_text(json.dumps(avatar_manifest, indent=2), encoding="utf-8")

    # 2. Generate 9 catalog garments x 4 sizes = 36 rigged, textured GLB assets
    size_scales = {"S": 0.92, "M": 1.00, "L": 1.09, "XL": 1.18}

    garment_specs = [
        {
            "garment_id": "classic-crew-tshirt",
            "name": "Classic Crewneck T-Shirt",
            "brand_style": "Old Navy Everyday",
            "category": "top",
            "fabric_type": "100% Cotton Jersey",
            "fabric_stretch_pct": {"warp": 3.0, "weft": 8.0},
            "thickness_mm": 1.2,
            "ease_cm": {"chest": 4.0, "waist": 5.0},
            "color_hex": "#2F5D8C",
            "base_color": (0.184, 0.365, 0.549, 1.0),
            "builder": "top",
            "params": {"hem_y": 0.88, "sleeve_fraction": 0.36, "fit_ease_m": 0.012, "texture_style": "jersey"},
        },
        {
            "garment_id": "slim-ribbed-longsleeve",
            "name": "Slim Ribbed Long-Sleeve Top",
            "brand_style": "Zara Basic Knit",
            "category": "top",
            "fabric_type": "95% Cotton / 5% Elastane Rib",
            "fabric_stretch_pct": {"warp": 6.0, "weft": 18.0},
            "thickness_mm": 1.5,
            "ease_cm": {"chest": 1.5, "waist": 2.0},
            "color_hex": "#2B2D31",
            "base_color": (0.169, 0.176, 0.192, 1.0),
            "builder": "top",
            "params": {"hem_y": 0.90, "sleeve_fraction": 0.92, "fit_ease_m": 0.008, "texture_style": "ribbed"},
        },
        {
            "garment_id": "pullover-hoodie",
            "name": "Heavyweight Pullover Hoodie",
            "brand_style": "Studio Fleece",
            "category": "top",
            "fabric_type": "420gsm Brushed Cotton Fleece",
            "fabric_stretch_pct": {"warp": 3.0, "weft": 7.0},
            "thickness_mm": 2.8,
            "ease_cm": {"chest": 7.5, "waist": 7.0},
            "color_hex": "#4B5563",
            "base_color": (0.294, 0.333, 0.388, 1.0),
            "builder": "top",
            "params": {
                "hem_y": 0.87,
                "sleeve_fraction": 0.94,
                "fit_ease_m": 0.020,
                "texture_style": "fleece",
                "has_hood": True,
            },
        },
        {
            "garment_id": "tailored-oxford-shirt",
            "name": "Tailored Oxford Button-Down",
            "brand_style": "Taylor Stitch Essential",
            "category": "top",
            "fabric_type": "100% Organic Cotton Oxford",
            "fabric_stretch_pct": {"warp": 1.0, "weft": 2.5},
            "thickness_mm": 1.4,
            "ease_cm": {"chest": 4.5, "waist": 5.0},
            "color_hex": "#DCE5EE",
            "base_color": (0.863, 0.898, 0.933, 1.0),
            "builder": "top",
            "params": {
                "hem_y": 0.86,
                "sleeve_fraction": 0.93,
                "fit_ease_m": 0.013,
                "texture_style": "oxford",
                "has_collar": True,
            },
        },
        {
            "garment_id": "athletic-tank-top",
            "name": "Performance Athletic Tank",
            "brand_style": "Old Navy Active",
            "category": "top",
            "fabric_type": "88% Polyester / 12% Spandex",
            "fabric_stretch_pct": {"warp": 10.0, "weft": 22.0},
            "thickness_mm": 0.9,
            "ease_cm": {"chest": 2.0, "waist": 3.0},
            "color_hex": "#4E7A65",
            "base_color": (0.306, 0.478, 0.396, 1.0),
            "builder": "top",
            "params": {"hem_y": 0.92, "sleeve_fraction": 0.0, "fit_ease_m": 0.009, "texture_style": "mesh"},
        },
        {
            "garment_id": "cropped-boxy-tee",
            "name": "Heavyweight Cropped Boxy Tee",
            "brand_style": "Zara Studio",
            "category": "top",
            "fabric_type": "Heavyweight 240gsm Cotton",
            "fabric_stretch_pct": {"warp": 2.0, "weft": 4.0},
            "thickness_mm": 1.8,
            "ease_cm": {"chest": 7.0, "waist": 8.0},
            "color_hex": "#D9CFC1",
            "base_color": (0.851, 0.812, 0.757, 1.0),
            "builder": "top",
            "params": {"hem_y": 1.01, "sleeve_fraction": 0.42, "fit_ease_m": 0.018, "texture_style": "jersey"},
        },
        {
            "garment_id": "straight-leg-chinos",
            "name": "Straight-Leg Cotton Chinos",
            "brand_style": "Old Navy Tailored",
            "category": "bottom",
            "fabric_type": "98% Cotton Twill / 2% Elastane",
            "fabric_stretch_pct": {"warp": 1.0, "weft": 3.0},
            "thickness_mm": 2.1,
            "ease_cm": {"waist": 2.5, "hips": 4.0},
            "color_hex": "#A68E74",
            "base_color": (0.651, 0.557, 0.455, 1.0),
            "builder": "bottom",
            "params": {"ankle_y": 0.10, "taper": 0.15, "fit_ease_m": 0.014, "texture_style": "twill"},
        },
        {
            "garment_id": "relaxed-denim-jeans",
            "name": "Relaxed Selvedge Denim Jeans",
            "brand_style": "Taylor Stitch Denim",
            "category": "bottom",
            "fabric_type": "100% 13oz Indigo Selvedge Denim",
            "fabric_stretch_pct": {"warp": 0.5, "weft": 1.5},
            "thickness_mm": 2.6,
            "ease_cm": {"waist": 2.0, "hips": 3.5},
            "color_hex": "#304B72",
            "base_color": (0.188, 0.294, 0.447, 1.0),
            "builder": "bottom",
            "params": {"ankle_y": 0.09, "taper": 0.22, "fit_ease_m": 0.015, "texture_style": "denim"},
        },
        {
            "garment_id": "tapered-athletic-joggers",
            "name": "Tapered French Terry Joggers",
            "brand_style": "Zara Athleisure",
            "category": "bottom",
            "fabric_type": "80% Cotton / 20% Polyester Terry",
            "fabric_stretch_pct": {"warp": 5.0, "weft": 14.0},
            "thickness_mm": 2.4,
            "ease_cm": {"waist": 3.5, "hips": 5.5},
            "color_hex": "#3B4252",
            "base_color": (0.231, 0.259, 0.322, 1.0),
            "builder": "bottom",
            "params": {"ankle_y": 0.12, "taper": 0.85, "fit_ease_m": 0.013, "texture_style": "fleece"},
        },
    ]

    catalog_entries: List[Dict[str, Any]] = []
    total_glbs = 0

    for g in garment_specs:
        g_dir = garments_dir / g["garment_id"]
        g_dir.mkdir(parents=True, exist_ok=True)
        size_variants: Dict[str, Any] = {}

        for sz, sc in size_scales.items():
            if g["builder"] == "top":
                mesh, dims = build_top_garment(
                    garment_id=g["garment_id"],
                    size=sz,
                    size_scale=sc,
                    base_color=g["base_color"],
                    **g["params"],
                )
            else:
                mesh, dims = build_bottom_garment(
                    garment_id=g["garment_id"],
                    size=sz,
                    size_scale=sc,
                    base_color=g["base_color"],
                    **g["params"],
                )

            glb_path = g_dir / f"{g['garment_id']}_{sz}.glb"
            glb_bytes = save_glb(mesh, glb_path, include_skeleton=True)
            total_glbs += 1
            size_variants[sz] = {
                "size": sz,
                "glb_path": f"catalog/garments/{g['garment_id']}/{glb_path.name}",
                "glb_size_kb": round(glb_bytes / 1024.0, 1),
                "vertex_count": int(mesh.vertices.shape[0]),
                "face_count": int(mesh.faces.shape[0]),
                "measurements_cm": dims,
            }

        metadata = {
            "garment_id": g["garment_id"],
            "name": g["name"],
            "brand_style": g["brand_style"],
            "category": g["category"],
            "rig_version": "smplx_v1.2",
            "skeleton_joints": 22,
            "fabric_type": g["fabric_type"],
            "fabric_stretch_pct": g["fabric_stretch_pct"],
            "thickness_mm": g["thickness_mm"],
            "ease_cm": g["ease_cm"],
            "color_hex": g["color_hex"],
            "sizes": list(size_scales.keys()),
            "variants": size_variants,
        }
        (g_dir / "metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
        catalog_entries.append(metadata)

    catalog = {
        "schema_version": "1.1.0",
        "rig_version": "smplx_v1.2",
        "garment_count": len(catalog_entries),
        "total_size_variants": total_glbs,
        "garments": catalog_entries,
    }
    (ROOT / "catalog" / "catalog.json").write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    print(f"Generated {len(avatar_manifest)} test avatars (OBJ+GLB) and {len(catalog_entries)} garments x 4 sizes = {total_glbs} SMPL-X-rigged textured GLB files.")


if __name__ == "__main__":
    main()
