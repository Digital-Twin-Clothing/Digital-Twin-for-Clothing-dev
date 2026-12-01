import json
import os
import sys

import torch
import smplx
import trimesh

from mesh_estimator import HumanMeshEstimator
from fuse_views import (
    SMPLX_MODEL_FOLDER,
    load_betas,
    fuse_betas,
    measure_height,
    scale_to_height,
    measure_circumference,
)

VIEWS = ["front", "back", "left", "right"]
PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"]

# A view whose betas differ from the fused betas by more than this (average absolute
# difference per beta) gets a warning: the photos may not show the same person.
# Chosen from our test subject, whose views differed from the fused betas by about 0.2-0.26.
VIEW_DISAGREEMENT_LIMIT = 1.0


class TwinError(Exception):
    """A problem with the user's input that we can explain to them."""


def find_photo(job_dir, view):
    # Return the path of front.jpg / front.jpeg / front.png / front.webp, or None if it is missing
    for ext in PHOTO_EXTENSIONS:
        path = os.path.join(job_dir, view + ext)
        if os.path.exists(path):
            return path
    return None


def check_inputs(job_dir):
    # 1a. user_input.json must exist and contain a sensible height
    input_path = os.path.join(job_dir, "user_input.json")
    if not os.path.exists(input_path):
        raise TwinError("user_input.json is missing")
    with open(input_path, "r") as file:
        user_input = json.load(file)

    height_m = user_input.get("height_m")
    if not isinstance(height_m, (int, float)) or not (0.5 <= height_m <= 2.5):
        raise TwinError("height_m must be a number between 0.5 and 2.5 (meters)")

    # 1b. all four photos must be there
    missing = [view for view in VIEWS if find_photo(job_dir, view) is None]
    if missing:
        raise TwinError("missing photo(s): " + ", ".join(missing))

    return user_input


def view_warnings(view_betas, fused_betas):
    # Compare each view with the fused result; a big difference suggests a different person or a bad photo
    warnings = []
    for view in VIEWS:
        diffs = [abs(view_betas[view][i] - fused_betas[i]) for i in range(len(fused_betas))]
        avg_diff = sum(diffs) / len(diffs)
        if avg_diff > VIEW_DISAGREEMENT_LIMIT:
            warnings.append(f"{view} photo disagrees with the other views (avg beta difference {avg_diff:.2f}); "
                            "check that all four photos show the same person")
    return warnings


def write_body_json(job_dir, body_data):
    with open(os.path.join(job_dir, "body.json"), "w") as file:
        json.dump(body_data, file, indent=2)


def create_twin(job_dir):
    try:
        return _create_twin(job_dir)
    except TwinError as e:
        # Problems the user can fix (missing photo, bad height, no person found)
        body_data = {"status": "failed", "error": str(e)}
    except Exception as e:
        # Anything unexpected: still report it instead of crashing the API
        body_data = {"status": "failed", "error": f"internal error: {type(e).__name__}: {e}"}
    write_body_json(job_dir, body_data)
    return body_data


def _create_twin(job_dir):
    # 1. Check and read the user's inputs: height is required, waist and hips are optional
    user_input = check_inputs(job_dir)
    user_height_m = user_input["height_m"]
    user_waist_cm = user_input.get("waist_cm")
    user_hips_cm = user_input.get("hips_cm")

    # Remove results from an earlier run so we never fuse stale betas
    for view in VIEWS:
        old = os.path.join(job_dir, f"{view}_body_data.json")
        if os.path.exists(old):
            os.remove(old)

    # 2. Run CameraHMR on the photos in job_dir; it writes <view>_body_data.json into job_dir
    estimator = HumanMeshEstimator(model_type="smplx")
    estimator.run_on_images(job_dir, job_dir)

    # 3. Load each view's betas (a missing file means CameraHMR found no usable person) and average them
    view_betas = {}
    for view in VIEWS:
        path = os.path.join(job_dir, f"{view}_body_data.json")
        if not os.path.exists(path):
            raise TwinError(f"no person found in the {view} photo")
        view_betas[view] = load_betas(path)
    fused_betas = fuse_betas(view_betas["front"], view_betas["back"], view_betas["left"], view_betas["right"])
    warnings = view_warnings(view_betas, fused_betas)

    # 4. Build the SMPL-X body from the fused betas
    model = smplx.create(SMPLX_MODEL_FOLDER, model_type="smplx", gender="neutral", num_betas=16, ext="npz")
    betas_tensor = torch.tensor(fused_betas).reshape(1, len(fused_betas))
    model_output = model(betas=betas_tensor)
    vertices = model_output.vertices
    mesh_height_before_scaling = measure_height(vertices)

    # 5. Scale the body (and its joints) to the user's height
    scaled_vertices, scale_factor = scale_to_height(vertices, user_height_m)
    joints = (model_output.joints[0] * scale_factor).detach().cpu().numpy()

    # 6. Measure waist (spine1 joint height) and hips (pelvis joint height)
    mesh = trimesh.Trimesh(scaled_vertices[0].detach().cpu().numpy(), model.faces, process=False)
    waist_cm = measure_circumference(mesh, joints[3, 1])
    hips_cm = measure_circumference(mesh, joints[0, 1])

    # 7. Save the mesh and the record, and return the record
    mesh.export(os.path.join(job_dir, "body.glb"))

    body_data = {
        "status": "done",
        "error": None,
        "warnings": warnings,
        "mesh_file": "body.glb",
        "units": {"height": "m", "circumference": "cm", "mesh": "m"},
        "up_axis": "y",
        "pose": "T-pose (SMPL-X rest pose)",
        "body_model": "SMPL-X neutral, 16 betas",
        "height_m": {"value": user_height_m, "type": "user-entered"},
        "estimated": {"waist_cm": waist_cm, "hips_cm": hips_cm},
        "user_entered": {"waist_cm": user_waist_cm, "hips_cm": user_hips_cm},
        "mesh_height_before_scaling_m": mesh_height_before_scaling,
        "scale_factor": scale_factor,
        "fused_betas": fused_betas,
        "views": VIEWS,
    }
    write_body_json(job_dir, body_data)
    return body_data


if __name__ == "__main__":
    # Usage: python create_twin.py jobs/test_job
    result = create_twin(sys.argv[1])
    print("Status:", result["status"])
    if result["status"] == "done":
        print("Estimated waist (cm):", result["estimated"]["waist_cm"])
        print("Estimated hips (cm):", result["estimated"]["hips_cm"])
        for w in result["warnings"]:
            print("Warning:", w)
    else:
        print("Error:", result["error"])
