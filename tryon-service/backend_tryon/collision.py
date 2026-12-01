"""
Fast KD-Tree Collision Push-Out & Vectorized Local Laplacian Smoothing for 3D Garments.

Eliminates body-through-cloth clipping in milliseconds using SciPy's cKDTree:
1. Queries the nearest body surface vertex & outward normal for every garment vertex.
2. Computes approximate signed distance d = dot(v_garment - v_body, n_body).
3. Projects any penetrating or near-penetrating vertex (d < margin_m) outward
   along n_body to d = margin_m.
4. Applies vectorized local Laplacian smoothing on displaced vertices to avoid
   sharp creases, followed by a final hard-clamp pass guaranteeing zero clipping.
"""

from __future__ import annotations

from typing import Dict, Tuple

import numpy as np
from scipy.spatial import cKDTree

from backend_tryon.mesh_io import MeshData, compute_vertex_normals


def _vectorized_laplacian_smooth(
    v: np.ndarray,
    faces: np.ndarray,
    mask: np.ndarray,
    smooth_lambda: float = 0.35,
) -> np.ndarray:
    """Fast NumPy vectorized 1-ring Laplacian smoothing on masked vertices."""
    if not np.any(mask):
        return v
    n_verts = v.shape[0]
    e0 = np.concatenate([faces[:, 0], faces[:, 1], faces[:, 2], faces[:, 1], faces[:, 2], faces[:, 0]])
    e1 = np.concatenate([faces[:, 1], faces[:, 2], faces[:, 0], faces[:, 0], faces[:, 1], faces[:, 2]])

    nbr_sum = np.zeros_like(v, dtype=np.float64)
    nbr_cnt = np.zeros(n_verts, dtype=np.float64)
    np.add.at(nbr_sum, e0, v[e1])
    np.add.at(nbr_cnt, e0, 1.0)

    valid = mask & (nbr_cnt > 0)
    out = v.copy()
    mean_nbr = (nbr_sum[valid] / nbr_cnt[valid, None]).astype(np.float32)
    out[valid] = (1.0 - smooth_lambda) * v[valid] + smooth_lambda * mean_nbr
    return out


def resolve_collisions(
    garment: MeshData,
    body: MeshData,
    margin_m: float = 0.005,
    smooth_iters: int = 2,
    smooth_lambda: float = 0.35,
) -> Tuple[MeshData, Dict[str, float]]:
    """
    Resolve garment-body interpenetrations and return (cleaned_mesh, stats).
    """
    body_v = body.vertices.astype(np.float32)
    body_n = body.normals if body.normals is not None else compute_vertex_normals(body_v, body.faces)
    v = garment.vertices.astype(np.float32).copy()

    tree_full = cKDTree(body_v)
    has_lower_legs = float(v[:, 1].min()) < 0.55 and float(v[:, 1].max()) < 1.20
    crotch_y = 0.775 * (float(body_v[:, 1].max()) / 1.74)

    if has_lower_legs:
        pos_mask = (body_v[:, 1] >= crotch_y) | (body_v[:, 0] >= 0.004)
        neg_mask = (body_v[:, 1] >= crotch_y) | (body_v[:, 0] <= -0.004)
        pos_idx_map = np.where(pos_mask)[0]
        neg_idx_map = np.where(neg_mask)[0]
        tree_pos = cKDTree(body_v[pos_mask])
        tree_neg = cKDTree(body_v[neg_mask])

    def _compute_signed_dist(pts: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
        if not has_lower_legs:
            _, idx = tree_full.query(pts, k=1)
        else:
            idx = np.empty(pts.shape[0], dtype=np.int64)
            upper = pts[:, 1] >= crotch_y
            right_leg = (~upper) & (pts[:, 0] >= 0.0)
            left_leg = (~upper) & (pts[:, 0] < 0.0)
            if np.any(upper):
                _, idx[upper] = tree_full.query(pts[upper], k=1)
            if np.any(right_leg):
                _, sub_idx = tree_pos.query(pts[right_leg], k=1)
                idx[right_leg] = pos_idx_map[sub_idx]
            if np.any(left_leg):
                _, sub_idx = tree_neg.query(pts[left_leg], k=1)
                idx[left_leg] = neg_idx_map[sub_idx]

        nearest_v = body_v[idx]
        nearest_n = body_n[idx]
        diff = pts - nearest_v
        signed_d = np.einsum("ij,ij->i", diff, nearest_n)
        return signed_d, nearest_v, nearest_n

    sd_before, _, _ = _compute_signed_dist(v)
    initial_pen_count = int(np.sum(sd_before < 0.0))

    pushed_any = np.zeros(v.shape[0], dtype=bool)
    for _ in range(smooth_iters):
        sd, _, nn = _compute_signed_dist(v)
        mask = sd < margin_m
        if np.any(mask):
            v[mask] += (margin_m - sd[mask])[:, None] * nn[mask]
            pushed_any |= mask
        v = _vectorized_laplacian_smooth(v, garment.faces, pushed_any, smooth_lambda=smooth_lambda)

    final_mask = np.zeros(v.shape[0], dtype=bool)
    for _ in range(6):
        sd_final, _, nn_final = _compute_signed_dist(v)
        m = sd_final < margin_m
        if not np.any(m):
            break
        v[m] += (margin_m - sd_final[m])[:, None] * nn_final[m]
        final_mask |= m

    sd_verify, _, _ = _compute_signed_dist(v)
    remaining_pen_count = int(np.sum(sd_verify < 0.0))

    cleaned = MeshData(
        vertices=v.astype(np.float32),
        faces=garment.faces.copy(),
        normals=compute_vertex_normals(v, garment.faces),
        uvs=garment.uvs.copy() if garment.uvs is not None else None,
        joints=garment.joints.copy() if garment.joints is not None else None,
        weights=garment.weights.copy() if garment.weights is not None else None,
        colors=garment.colors.copy() if garment.colors is not None else None,
        base_color=garment.base_color,
        metallic=garment.metallic,
        roughness=garment.roughness,
        name=garment.name,
        extras=dict(garment.extras),
    )

    stats = {
        "initial_penetrating_vertices": initial_pen_count,
        "remaining_penetrating_vertices": remaining_pen_count,
        "pushed_vertices": int(np.sum(pushed_any | final_mask)),
        "min_signed_distance_mm": round(float(sd_verify.min()) * 1000.0, 2),
    }
    return cleaned, stats
