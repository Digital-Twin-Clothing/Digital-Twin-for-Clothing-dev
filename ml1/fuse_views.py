import json
import math
import os
from pathlib import Path
from typing import Sequence

import torch
import trimesh

HERE = Path(__file__).resolve().parent
SMPLX_MODEL_FOLDER = Path(
    os.environ.get(
        "SMPLX_MODEL_FOLDER",
        str(HERE / "data" / "models" / "smplx_neutral_head" / "models_lockedhead"),
    )
)


def load_betas(path: str | Path) -> list[float]:
    with open(path, encoding="utf-8") as file:
        values = json.load(file).get("Beta_list")
    if not isinstance(values, list) or len(values) != 16:
        raise ValueError(f"{path} must contain exactly 16 shape coefficients")
    if any(not isinstance(value, (int, float)) or not math.isfinite(value) for value in values):
        raise ValueError(f"{path} contains invalid shape coefficients")
    return [float(value) for value in values]


def fuse_betas(
    front_betas: Sequence[float],
    back_betas: Sequence[float],
    left_betas: Sequence[float],
    right_betas: Sequence[float],
) -> list[float]:
    views = (front_betas, back_betas, left_betas, right_betas)
    if any(len(values) != 16 for values in views):
        raise ValueError("Each view must contain exactly 16 shape coefficients")
    return [sum(view[index] for view in views) / len(views) for index in range(16)]


def measure_height(vertices: torch.Tensor) -> float:
    y_values = vertices[0][:, 1]
    return float((y_values.max() - y_values.min()).item())


def scale_to_height(vertices: torch.Tensor, target_height_m: float) -> tuple[torch.Tensor, float]:
    current_height = measure_height(vertices)
    if current_height <= 0:
        raise ValueError("The reconstructed body has no measurable height")
    scale_factor = target_height_m / current_height
    return vertices * scale_factor, scale_factor


def measure_circumference(mesh: trimesh.Trimesh, height_m: float) -> float | None:
    cross_section = mesh.section(
        plane_origin=[0, height_m, 0],
        plane_normal=[0, 1, 0],
    )
    if cross_section is None:
        return None
    return float(cross_section.length * 100)
