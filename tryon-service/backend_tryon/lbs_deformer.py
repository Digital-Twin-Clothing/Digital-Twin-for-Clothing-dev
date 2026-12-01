"""
Linear Blend Skinning (LBS) + SMPL-X Shape-Corrective Garment Deformer.

Supports two input modes without waiting on upstream ML milestones:
1. SMPL-X parametric mode: uses avatar `betas`, `pose` (66-dim axis-angle), and
   anthropometric scale factors to deform rigged garments via 22-joint LBS.
2. Raw .OBJ body mode: automatically estimates per-band body scale ratios from
   any normalized .obj body mesh so unregistered scans still fit cleanly.
"""

from __future__ import annotations

from typing import Any, Dict, Optional, Tuple

import numpy as np

from backend_tryon.mesh_io import (
    MeshData,
    SMPLX_PARENTS,
    SMPLX_REST_JOINTS,
    SMPLX_TPOSE_JOINTS,
    compute_smplx_skin_weights,
    compute_vertex_normals,
)


def _rodrigues(rotvec: np.ndarray) -> np.ndarray:
    """Convert a 3D axis-angle vector to a 3x3 rotation matrix."""
    theta = float(np.linalg.norm(rotvec))
    if theta < 1e-8:
        return np.eye(3, dtype=np.float32)
    k = rotvec / theta
    kx, ky, kz = float(k[0]), float(k[1]), float(k[2])
    K = np.array([[0.0, -kz, ky], [kz, 0.0, -kx], [-ky, kx, 0.0]], dtype=np.float32)
    return (np.eye(3, dtype=np.float32) + np.sin(theta) * K + (1.0 - np.cos(theta)) * (K @ K)).astype(np.float32)


def compute_joint_transforms(
    pose_axis_angle: Optional[np.ndarray] = None,
    rest_joints: np.ndarray = SMPLX_REST_JOINTS,
    target_joints: Optional[np.ndarray] = None,
) -> np.ndarray:
    """
    Compute 22 global 4x4 LBS skinning matrices G_j * inv(G_j_rest) along the
    SMPL-X kinematic tree.
    """
    n_joints = rest_joints.shape[0]
    if target_joints is None:
        target_joints = rest_joints

    pose = np.zeros((n_joints, 3), dtype=np.float32)
    if pose_axis_angle is not None:
        arr = np.asarray(pose_axis_angle, dtype=np.float32).reshape(-1)
        count = min(n_joints, arr.size // 3)
        pose[:count] = arr[: count * 3].reshape((count, 3))

    global_mats = np.zeros((n_joints, 4, 4), dtype=np.float32)
    for j in range(n_joints):
        R = _rodrigues(pose[j])
        parent = SMPLX_PARENTS[j]
        local = np.eye(4, dtype=np.float32)
        local[:3, :3] = R
        if parent < 0:
            local[:3, 3] = target_joints[j]
            global_mats[j] = local
        else:
            local[:3, 3] = target_joints[j] - target_joints[parent]
            global_mats[j] = global_mats[parent] @ local

    # Skinning matrix = G_j * T(-rest_joint_j)
    skin_mats = np.zeros_like(global_mats)
    for j in range(n_joints):
        inv_bind = np.eye(4, dtype=np.float32)
        inv_bind[:3, 3] = -rest_joints[j]
        skin_mats[j] = global_mats[j] @ inv_bind
    return skin_mats


def _apply_shape_correctives(
    vertices: np.ndarray,
    avatar_params: Optional[Dict[str, Any]],
    body_vertices: Optional[np.ndarray] = None,
    rest_joints: np.ndarray = SMPLX_REST_JOINTS,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Apply smooth SMPL-X beta/anthropometric shape-corrective vertex offsets to
    the garment before LBS skinning. Returns (shaped_vertices, target_joints).
    """
    v = vertices.astype(np.float32).copy()

    if avatar_params and "scale_factors" in avatar_params:
        sf = avatar_params["scale_factors"]
        hs = float(sf.get("height_scale", 1.0))
        ws = float(sf.get("width_scale", 1.0))
        ds = float(sf.get("depth_scale", 1.0))
        chest_b = float(sf.get("chest_boost", 1.0))
        waist_b = float(sf.get("waist_boost", 1.0))
        hip_b = float(sf.get("hip_boost", 1.0))
    elif avatar_params and "betas" in avatar_params:
        betas = np.asarray(avatar_params["betas"], dtype=np.float32)
        b0 = float(betas[0]) if betas.size > 0 else 0.0
        b1 = float(betas[1]) if betas.size > 1 else 0.0
        hs = 1.0 + 0.025 * b0
        ws = 1.0 + 0.075 * b1
        ds = 1.0 + 0.080 * b1
        chest_b = 1.0 + 0.04 * b1
        waist_b = 1.0 + 0.06 * b1
        hip_b = 1.0 + 0.05 * b1
    elif body_vertices is not None:
        # Raw .obj fallback: infer height/width/depth ratios relative to 1.74m neutral body
        b_ext = body_vertices.max(axis=0) - body_vertices.min(axis=0)
        hs = float(np.clip(b_ext[1] / 1.74, 0.80, 1.25))
        ws = float(np.clip(b_ext[0] / 1.00, 0.80, 1.30))
        ds = float(np.clip(b_ext[2] / 0.26, 0.80, 1.35))
        chest_b = waist_b = hip_b = 1.0
    else:
        return v, rest_joints.copy()

    # Smooth regional blending along Y (hip ~0.92, waist ~1.08, chest ~1.30)
    y = v[:, 1]
    w_hip = np.exp(-(((y - 0.90) / 0.16) ** 2))
    w_waist = np.exp(-(((y - 1.08) / 0.12) ** 2))
    w_chest = np.exp(-(((y - 1.30) / 0.16) ** 2))
    w_tot = w_hip + w_waist + w_chest + 1e-6

    regional_boost = (w_hip * hip_b + w_waist * waist_b + w_chest * chest_b) / w_tot
    # Garments adapt partially to body shape while preserving their tailored size ease
    adapt_strength = 0.65
    eff_x = 1.0 + adapt_strength * (ws * regional_boost - 1.0)
    eff_z = 1.0 + adapt_strength * (ds * regional_boost - 1.0)

    v[:, 0] *= eff_x
    v[:, 1] *= hs
    v[:, 2] *= eff_z

    target_joints = rest_joints * np.array([ws, hs, ds], dtype=np.float32)
    return v, target_joints


def deform_garment_lbs(
    garment: MeshData,
    avatar_params: Optional[Dict[str, Any]] = None,
    body_vertices: Optional[np.ndarray] = None,
    size_scale: float = 1.0,
    garment_rest_pose: str = "a_pose",
) -> MeshData:
    """
    Deform a rigged garment MeshData to match an avatar using:
      1. Optional size grading scale (S/M/L/XL)
      2. SMPL-X shape-corrective offsets (betas / scale_factors / raw .obj bbox)
      3. 22-joint Linear Blend Skinning (LBS) with JOINTS_0 & WEIGHTS_0
    """
    rest_ref = SMPLX_TPOSE_JOINTS if garment_rest_pose == "t_pose" else SMPLX_REST_JOINTS
    v_in = garment.vertices.astype(np.float32).copy()

    if abs(size_scale - 1.0) > 1e-4:
        y_mid = 0.5 * (float(v_in[:, 1].min()) + float(v_in[:, 1].max()))
        v_in[:, 0] *= size_scale
        v_in[:, 2] *= size_scale
        v_in[:, 1] = y_mid + (v_in[:, 1] - y_mid) * (1.0 + 0.25 * (size_scale - 1.0))

    joints = garment.joints
    weights = garment.weights
    if joints is None or weights is None or int(joints.max()) >= len(SMPLX_PARENTS):
        joints, weights = compute_smplx_skin_weights(v_in, rest_ref)

    shaped_v, target_joints = _apply_shape_correctives(v_in, avatar_params, body_vertices, rest_joints=rest_ref)

    avatar_pose_type = (avatar_params or {}).get("normalization", {}).get("detected_pose", "a_pose")
    if garment_rest_pose == "t_pose":
        pose_aa = np.zeros(len(SMPLX_PARENTS) * 3, dtype=np.float32)
        if avatar_pose_type == "a_pose":
            pose_aa[16 * 3 + 2] = -0.72  # Lower left T-pose sleeve to A-pose
            pose_aa[17 * 3 + 2] = 0.72   # Lower right T-pose sleeve to A-pose
    else:
        pose_aa = (
            np.asarray(avatar_params["pose"], dtype=np.float32)
            if avatar_params and "pose" in avatar_params
            else None
        )

    # Apply LBS pose transforms if non-zero pose is provided
    if pose_aa is not None and float(np.max(np.abs(pose_aa))) > 1e-6:
        skin_mats = compute_joint_transforms(pose_aa, rest_joints=target_joints, target_joints=target_joints)
        v_hom = np.concatenate([shaped_v, np.ones((shaped_v.shape[0], 1), dtype=np.float32)], axis=1)
        out_v = np.zeros_like(shaped_v)
        for k in range(4):
            M_k = skin_mats[joints[:, k]]
            transformed = np.einsum("vij,vj->vi", M_k, v_hom)[:, :3]
            out_v += weights[:, k:k + 1] * transformed
    else:
        out_v = shaped_v

    # Align lower-body leg centers (y < 0.76 * hs) to the user's actual leg pose (calves/ankles Z & X)
    if body_vertices is not None and float(out_v[:, 1].min()) < 0.55:
        hs = float((avatar_params or {}).get("scale_factors", {}).get("height_scale", 1.0))
        crotch_y = 0.77 * hs
        below_crotch = out_v[:, 1] < crotch_y
        if np.any(below_crotch):
            y_bins = np.linspace(float(out_v[below_crotch, 1].min()), crotch_y, 8)
            for side in (+1.0, -1.0):
                g_side = below_crotch & ((out_v[:, 0] > 0.0) if side > 0 else (out_v[:, 0] < 0.0))
                b_side = (body_vertices[:, 1] < crotch_y) & (
                    (body_vertices[:, 0] > 0.008) if side > 0 else (body_vertices[:, 0] < -0.008)
                )
                if not np.any(g_side) or np.sum(b_side) < 20:
                    continue
                ys_sample, dx_sample, dz_sample = [], [], []
                for yb in y_bins:
                    bm = b_side & (np.abs(body_vertices[:, 1] - yb) <= 0.045)
                    gm = g_side & (np.abs(out_v[:, 1] - yb) <= 0.045)
                    if np.sum(bm) >= 4 and np.sum(gm) >= 4:
                        b_cx = float(np.mean(body_vertices[bm, 0]))
                        b_cz = float(np.mean(body_vertices[bm, 2]))
                        g_cx = float(np.mean(out_v[gm, 0]))
                        g_cz = float(np.mean(out_v[gm, 2]))
                        ys_sample.append(yb)
                        dx_sample.append(b_cx - g_cx)
                        dz_sample.append(b_cz - g_cz)
                if len(ys_sample) >= 2:
                    # Smoothly fade leg offset to 0 at crotch_y so hip seam stays continuous
                    dx_interp = np.interp(out_v[g_side, 1], ys_sample, dx_sample)
                    dz_interp = np.interp(out_v[g_side, 1], ys_sample, dz_sample)
                    fade = np.clip((crotch_y - out_v[g_side, 1]) / 0.14, 0.0, 1.0)
                    out_v[g_side, 0] += dx_interp * fade
                    out_v[g_side, 2] += dz_interp * fade

    return MeshData(
        vertices=out_v.astype(np.float32),
        faces=garment.faces.copy(),
        normals=compute_vertex_normals(out_v, garment.faces),
        uvs=garment.uvs.copy() if garment.uvs is not None else None,
        joints=joints.copy(),
        weights=weights.copy(),
        colors=garment.colors.copy() if garment.colors is not None else None,
        base_color=garment.base_color,
        metallic=garment.metallic,
        roughness=garment.roughness,
        name=garment.name,
        extras=dict(garment.extras),
    )
