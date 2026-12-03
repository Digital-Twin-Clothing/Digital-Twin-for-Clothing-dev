import argparse
import json
import logging
import math
import time
from functools import lru_cache
from pathlib import Path
from typing import Any

import smplx
import torch
import trimesh

from fuse_views import (
    SMPLX_MODEL_FOLDER,
    fuse_betas,
    load_betas,
    measure_circumference,
    measure_height,
    scale_to_height,
)
from mesh_estimator import HumanMeshEstimator

VIEWS = ("front", "back", "left", "right")
PHOTO_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp")
LOGGER = logging.getLogger("ml1.create_twin")


class TwinInputError(ValueError):
    pass


@lru_cache(maxsize=1)
def _get_estimator() -> HumanMeshEstimator:
    return HumanMeshEstimator(model_type="smplx")


@lru_cache(maxsize=1)
def _get_smplx_model() -> Any:
    return smplx.create(
        str(SMPLX_MODEL_FOLDER),
        model_type="smplx",
        gender="neutral",
        num_betas=16,
        ext="npz",
    )


def warm_models() -> None:
    started = time.perf_counter()
    _get_estimator()
    camera_hmr_ms = round((time.perf_counter() - started) * 1000)
    started = time.perf_counter()
    _get_smplx_model()
    smplx_ms = round((time.perf_counter() - started) * 1000)
    LOGGER.info(
        "Avatar models warmed camera_hmr_ms=%d smplx_ms=%d",
        camera_hmr_ms,
        smplx_ms,
    )


def _read_inputs(job_dir: Path) -> tuple[float, dict[str, Any]]:
    input_path = job_dir / "user_input.json"
    if not input_path.is_file():
        raise TwinInputError("user_input.json is missing")

    with input_path.open(encoding="utf-8") as file:
        user_input = json.load(file)
    height_cm = user_input.get("height_cm")
    if (
        isinstance(height_cm, bool)
        or not isinstance(height_cm, (int, float))
        or not math.isfinite(height_cm)
        or not 100 <= height_cm <= 250
    ):
        raise TwinInputError("height_cm must be between 100 and 250")

    missing = [view for view in VIEWS if not any((job_dir / f"{view}{ext}").is_file() for ext in PHOTO_EXTENSIONS)]
    if missing:
        raise TwinInputError("Missing photo(s): " + ", ".join(missing))

    return float(height_cm) / 100, user_input


def _write_json(path: Path, data: dict[str, Any]) -> None:
    temporary_path = path.with_suffix(path.suffix + ".tmp")
    with temporary_path.open("w", encoding="utf-8") as file:
        json.dump(data, file, indent=2, allow_nan=False)
    temporary_path.replace(path)


def create_twin(job_dir: str | Path) -> dict[str, Any]:
    work_dir = Path(job_dir).resolve()
    if not work_dir.is_dir():
        raise TwinInputError(f"Job directory does not exist: {work_dir}")

    job_id = work_dir.name
    target_height_m, user_input = _read_inputs(work_dir)
    if not SMPLX_MODEL_FOLDER.is_dir():
        raise RuntimeError(f"SMPL-X model folder not found: {SMPLX_MODEL_FOLDER}")

    for view in VIEWS:
        (work_dir / f"{view}_body_data.json").unlink(missing_ok=True)

    started = time.perf_counter()
    estimator = _get_estimator()
    LOGGER.info(
        "Avatar job %s CameraHMR model lookup_ms=%d",
        job_id,
        round((time.perf_counter() - started) * 1000),
    )
    started = time.perf_counter()
    estimator.run_on_images(str(work_dir), str(work_dir))
    LOGGER.info(
        "Avatar job %s CameraHMR inference_ms=%d",
        job_id,
        round((time.perf_counter() - started) * 1000),
    )

    view_betas = {
        view: load_betas(work_dir / f"{view}_body_data.json")
        for view in VIEWS
    }
    fused_betas = fuse_betas(*(view_betas[view] for view in VIEWS))

    started = time.perf_counter()
    model = _get_smplx_model()
    LOGGER.info(
        "Avatar job %s SMPL-X model lookup_ms=%d",
        job_id,
        round((time.perf_counter() - started) * 1000),
    )
    started = time.perf_counter()
    model_output = model(betas=torch.tensor(fused_betas, dtype=torch.float32).reshape(1, 16))
    vertices = model_output.vertices
    mesh_height_before_scaling_m = measure_height(vertices)
    scaled_vertices, scale_factor = scale_to_height(vertices, target_height_m)
    joints = (model_output.joints[0] * scale_factor).detach().cpu().numpy()

    mesh = trimesh.Trimesh(
        scaled_vertices[0].detach().cpu().numpy(),
        model.faces,
        process=False,
    )
    mesh_path = work_dir / "body.glb"
    mesh.export(mesh_path)

    body = {
        "status": "done",
        "mesh_file": mesh_path.name,
        "units": {"height": "m", "circumference": "cm", "mesh": "m"},
        "up_axis": "y",
        "pose": "T-pose (SMPL-X rest pose)",
        "body_model": "SMPL-X neutral, 16 betas",
        "height_m": target_height_m,
        "mesh_height_before_scaling_m": mesh_height_before_scaling_m,
        "scale_factor": scale_factor,
        "estimated": {
            "waist_cm": measure_circumference(mesh, float(joints[3, 1])),
            "hips_cm": measure_circumference(mesh, float(joints[0, 1])),
        },
        "fused_betas": fused_betas,
        "views": list(VIEWS),
        "warnings": [],
    }
    if user_input.get("waist_cm") is not None:
        body["user_entered_waist_cm"] = user_input["waist_cm"]
    if user_input.get("hips_cm") is not None:
        body["user_entered_hips_cm"] = user_input["hips_cm"]
    _write_json(work_dir / "body.json", body)
    LOGGER.info(
        "Avatar job %s SMPL-X build_export_ms=%d",
        job_id,
        round((time.perf_counter() - started) * 1000),
    )
    return body


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate an SMPL-X avatar from four view photos.")
    parser.add_argument("job_dir", type=Path, help="Directory containing four photos and user_input.json")
    args = parser.parse_args()
    try:
        result = create_twin(args.job_dir)
    except (TwinInputError, OSError, ValueError, RuntimeError) as error:
        print(f"Avatar generation failed: {error}")
        return 1
    print(f"Avatar generated: {args.job_dir / result['mesh_file']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
