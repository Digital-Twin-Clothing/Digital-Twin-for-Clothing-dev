"""
Garment Fit Assessment & Per-Vertex Heat-Map Generator (FR-20, FR-21, FR-22).

Compares avatar body measurements against garment size measurements, fabric
stretch %, and intended ease to output:
- Per-region fit verdict: "tight" | "good" | "loose"
- Required stretch % and delta cm per region
- Overall fit score (0..100) and recommended size across all catalog sizes
- Per-vertex RGBA heat-map colors baked into COLOR_0 for Three.js / R3F rendering
"""

from __future__ import annotations

from typing import Any, Dict, Tuple

import numpy as np

from backend_tryon.mesh_io import MeshData

# Region Y-bands (normalized to 1.74m reference height)
REGION_Y_CENTERS = {
    "chest": 1.28,
    "shoulders": 1.39,
    "waist": 1.06,
    "hips": 0.91,
}


def _score_region(
    body_cm: float,
    garment_cm: float,
    ease_cm: float,
    max_stretch_pct: float,
) -> Dict[str, Any]:
    """
    Evaluate fit for one anatomical circumference/width region.
    Positive delta = garment is larger than body (ease).
    Negative delta = body is larger than unstretched garment (requires fabric stretch).
    """
    delta_cm = round(garment_cm - body_cm, 1)
    required_stretch_pct = round(max(0.0, (-delta_cm / max(garment_cm, 1.0)) * 100.0), 1)

    if delta_cm < -0.5:
        if required_stretch_pct > max_stretch_pct:
            status = "too_tight"
            penalty = min(45.0, 25.0 + (required_stretch_pct - max_stretch_pct) * 2.0)
        else:
            status = "tight"
            penalty = min(22.0, 8.0 + required_stretch_pct * 1.1)
    elif delta_cm > ease_cm + 6.5:
        status = "loose"
        penalty = min(25.0, (delta_cm - (ease_cm + 6.5)) * 1.8)
    else:
        status = "good"
        penalty = abs(delta_cm - ease_cm) * 0.8

    return {
        "fit": status,
        "body_cm": round(body_cm, 1),
        "garment_cm": round(garment_cm, 1),
        "delta_cm": delta_cm,
        "required_stretch_pct": required_stretch_pct,
        "max_stretch_pct": round(max_stretch_pct, 1),
        "penalty": round(penalty, 1),
    }


def evaluate_fit(
    avatar_measurements_cm: Dict[str, float],
    garment_metadata: Dict[str, Any],
    size: str,
) -> Dict[str, Any]:
    """Compute fit report for (avatar, garment, size) + recommended best size."""
    variant = garment_metadata["variants"][size]
    g_meas = variant["measurements_cm"]
    stretch_weft = float(garment_metadata.get("fabric_stretch_pct", {}).get("weft", 6.0))
    ease_map = garment_metadata.get("ease_cm", {})
    category = garment_metadata.get("category", "top")

    region_scores: Dict[str, Dict[str, Any]] = {}
    if category == "top":
        region_scores["chest"] = _score_region(
            avatar_measurements_cm["chest"],
            g_meas["chest_cm"],
            float(ease_map.get("chest", 4.0)),
            stretch_weft,
        )
        region_scores["waist"] = _score_region(
            avatar_measurements_cm["waist"],
            g_meas["waist_cm"],
            float(ease_map.get("waist", 5.0)),
            stretch_weft,
        )
        region_scores["shoulders"] = _score_region(
            avatar_measurements_cm["shoulder_width"],
            g_meas["shoulder_cm"],
            2.0,
            stretch_weft * 0.5,
        )
    else:
        region_scores["waist"] = _score_region(
            avatar_measurements_cm["waist"],
            g_meas["waist_cm"],
            float(ease_map.get("waist", 2.5)),
            stretch_weft,
        )
        region_scores["hips"] = _score_region(
            avatar_measurements_cm["hips"],
            g_meas["hips_cm"],
            float(ease_map.get("hips", 4.0)),
            stretch_weft,
        )

    total_penalty = sum(r["penalty"] for r in region_scores.values())
    overall_score = int(max(0, min(100, round(100.0 - total_penalty))))

    # Determine primary issue & best recommended size across all sizes
    worst_region, worst_data = max(region_scores.items(), key=lambda kv: kv[1]["penalty"])
    primary_issue = "none" if worst_data["fit"] == "good" else f"{worst_data['fit']}_{worst_region}"

    best_size = size
    best_score = -1
    for cand_sz in garment_metadata["sizes"]:
        cand_meas = garment_metadata["variants"][cand_sz]["measurements_cm"]
        cand_pen = 0.0
        if category == "top":
            cand_pen += _score_region(avatar_measurements_cm["chest"], cand_meas["chest_cm"], float(ease_map.get("chest", 4.0)), stretch_weft)["penalty"]
            cand_pen += _score_region(avatar_measurements_cm["waist"], cand_meas["waist_cm"], float(ease_map.get("waist", 5.0)), stretch_weft)["penalty"]
            cand_pen += _score_region(avatar_measurements_cm["shoulder_width"], cand_meas["shoulder_cm"], 2.0, stretch_weft * 0.5)["penalty"]
        else:
            cand_pen += _score_region(avatar_measurements_cm["waist"], cand_meas["waist_cm"], float(ease_map.get("waist", 2.5)), stretch_weft)["penalty"]
            cand_pen += _score_region(avatar_measurements_cm["hips"], cand_meas["hips_cm"], float(ease_map.get("hips", 4.0)), stretch_weft)["penalty"]
        cand_score = int(max(0, min(100, round(100.0 - cand_pen))))
        if cand_score > best_score:
            best_score = cand_score
            best_size = cand_sz

    # Strip internal penalty field from public response
    public_regions = {
        k: {rk: rv for rk, rv in v.items() if rk != "penalty"}
        for k, v in region_scores.items()
    }

    return {
        "size": size,
        "overall_score": overall_score,
        "recommended_size": best_size,
        "primary_issue": primary_issue,
        "region_scores": public_regions,
    }


def apply_fit_heatmap_colors(
    garment: MeshData,
    fit_report: Dict[str, Any],
    height_scale: float = 1.0,
) -> MeshData:
    """
    Bake per-vertex RGBA fit heat-map into COLOR_0:
      - too_tight -> Red    (0.92, 0.22, 0.20)
      - tight     -> Orange (0.95, 0.58, 0.16)
      - good      -> Green  (0.20, 0.78, 0.42)
      - loose     -> Blue   (0.24, 0.55, 0.92)
    """
    palette = {
        "too_tight": np.array([0.92, 0.22, 0.20, 1.0], dtype=np.float32),
        "tight":     np.array([0.95, 0.58, 0.16, 1.0], dtype=np.float32),
        "good":      np.array([0.20, 0.78, 0.42, 1.0], dtype=np.float32),
        "loose":     np.array([0.24, 0.55, 0.92, 1.0], dtype=np.float32),
    }

    y = garment.vertices[:, 1]
    colors = np.zeros((garment.vertices.shape[0], 4), dtype=np.float32)
    weight_sum = np.zeros((garment.vertices.shape[0], 1), dtype=np.float32)

    for region_name, r_data in fit_report["region_scores"].items():
        y_center = REGION_Y_CENTERS.get(region_name, 1.10) * height_scale
        w = np.exp(-(((y - y_center) / 0.18) ** 2))[:, None].astype(np.float32)
        col = palette.get(r_data["fit"], palette["good"])
        colors += w * col[None, :]
        weight_sum += w

    colors = np.where(weight_sum > 1e-6, colors / weight_sum, palette["good"])
    colors[:, 3] = 1.0

    return MeshData(
        vertices=garment.vertices,
        faces=garment.faces,
        normals=garment.normals,
        uvs=garment.uvs,
        joints=garment.joints,
        weights=garment.weights,
        colors=colors.astype(np.float32),
        base_color=(1.0, 1.0, 1.0, 1.0),  # White base so COLOR_0 renders accurately
        metallic=0.0,
        roughness=0.85,
        name=f"{garment.name}_heatmap",
        extras={**garment.extras, "heatmap_enabled": True},
    )
