import json
import logging
import math
import os
import sys
import time

import torch
import smplx
import trimesh
from smplx.joint_names import JOINT_NAMES
from PIL import Image, ImageOps

from mesh_estimator import HumanMeshEstimator
from fuse_views import (
    SMPLX_MODEL_FOLDER,
    load_betas,
    fuse_betas,
    measure_height,
    scale_to_height,
    measure_waist_hips,
    measure_extra,
)

# This will be the views that the image names should have
VIEWS = ["front", "back", "left", "right"]
PHOTO_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"]
MIN_HEIGHT_CM, MAX_HEIGHT_CM = 100, 250
NUM_BETAS = 16
NUM_BODY_JOINTS = 22  # SMPL-X body joints: pelvis ... right_wrist (hands and face excluded)
# Phone photos are often 3000-4000 px tall. CameraHMR only needs a 256 px crop of the person and
# the detector resizes to 1024 px, so larger images just use memory (they crashed an 8 GB laptop).
MAX_PHOTO_SIDE = 2048

# A view whose betas differ from the fused betas by more than this (average absolute
# difference per beta) gets a warning: the photos may not show the same person.
# Chosen from our test subject, whose views differed from the fused betas by about 0.2-0.26.
VIEW_DISAGREEMENT_LIMIT = 1.0


class TwinError(Exception):
    """A problem with the user's input that we can explain to them."""


# The worker API (api.py) calls it TwinInputError
TwinInputError = TwinError


LOGGER = logging.getLogger("ml1.create_twin")


def limit_cpu_threads():
    """Leave a few CPU cores free so the website stays responsive while a build runs.
    ML1_TORCH_THREADS sets the number of threads PyTorch may use (default: all cores but two)."""
    if torch.cuda.is_available() and not os.environ.get("ML1_TORCH_THREADS"):
        return
    wanted = os.environ.get("ML1_TORCH_THREADS")
    threads = int(wanted) if wanted else max(1, (os.cpu_count() or 4) - 2)
    torch.set_num_threads(threads)
    LOGGER.info("PyTorch uses %d CPU threads", threads)

# The CameraHMR model and the SMPL-X model are slow to load, so they are loaded once and kept for
# the next job. Set ML1_KEEP_MODELS=0 to load them for every job and free them afterwards
# (slower, but uses much less memory when the worker is idle, for example on a small laptop).
_models = {}


def _keep_models():
    return os.environ.get("ML1_KEEP_MODELS", "1") != "0"


def _get_estimator():
    if "estimator" in _models:
        return _models["estimator"]
    estimator = HumanMeshEstimator(model_type="smplx")
    if _keep_models():
        _models["estimator"] = estimator
    return estimator


def _get_smplx_model():
    if "smplx" in _models:
        return _models["smplx"]
    model = smplx.create(SMPLX_MODEL_FOLDER, model_type="smplx", gender="neutral", num_betas=16, ext="npz")
    if _keep_models():
        _models["smplx"] = model
    return model


def warm_models():
    """Load both models now, so the first job does not pay for it."""
    limit_cpu_threads()
    started = time.perf_counter()
    _get_estimator()
    camera_hmr_ms = round((time.perf_counter() - started) * 1000)
    started = time.perf_counter()
    _get_smplx_model()
    smplx_ms = round((time.perf_counter() - started) * 1000)
    LOGGER.info("Avatar models warmed camera_hmr_ms=%d smplx_ms=%d", camera_hmr_ms, smplx_ms)


def find_photo(job_dir, view):
    # Return the path of front.jpg / .jpeg / .png / .webp, or None if it is missing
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

    # The website sends height_cm (100-250). Older job folders used height_m, which we still accept.
    if "height_cm" in user_input:
        height_cm = user_input["height_cm"]
    elif isinstance(user_input.get("height_m"), (int, float)):
        height_cm = user_input["height_m"] * 100
    else:
        height_cm = None
    if not isinstance(height_cm, (int, float)) or not math.isfinite(height_cm) \
            or not (MIN_HEIGHT_CM <= height_cm <= MAX_HEIGHT_CM):
        raise TwinError(f"height_cm must be a number between {MIN_HEIGHT_CM} and {MAX_HEIGHT_CM}")
    user_input["height_cm"] = float(height_cm)

    # 1b. all four photos must be there
    missing = [view for view in VIEWS if find_photo(job_dir, view) is None]
    if missing:
        raise TwinError("missing photo(s): " + ", ".join(missing))

    return user_input


def prepare_photos(job_dir):
    """
    Make a clean copy of each photo for CameraHMR in job_dir/_prepared/<view>.jpg:
    - apply the EXIF orientation tag (phones store photos sideways plus a "rotate" tag),
    - decode JPEG/PNG/WebP the same way and convert to RGB (drops transparency),
    - shrink very large photos so detection fits in memory.
    Returns the folder CameraHMR should read.
    """
    prepared = os.path.join(job_dir, "_prepared")
    os.makedirs(prepared, exist_ok=True)
    for name in os.listdir(prepared):
        os.remove(os.path.join(prepared, name))
    for view in VIEWS:
        try:
            with Image.open(find_photo(job_dir, view)) as img:
                img = ImageOps.exif_transpose(img).convert("RGB")
                img.thumbnail((MAX_PHOTO_SIDE, MAX_PHOTO_SIDE))
                img.save(os.path.join(prepared, view + ".jpg"), quality=95)
        except Exception:
            raise TwinError(f"the {view} photo could not be read as an image")
    return prepared


def check_betas(view, betas):
    # CameraHMR must give exactly 16 finite shape values per view
    if len(betas) != NUM_BETAS or not all(isinstance(b, (int, float)) and math.isfinite(b) for b in betas):
        raise TwinError(f"the {view} photo gave invalid body-shape values")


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
    path = os.path.join(job_dir, "body.json")
    with open(path + ".tmp", "w") as file:
        json.dump(body_data, file, indent=2, allow_nan=False)
    os.replace(path + ".tmp", path)


def create_twin(job_dir):
    """Builds body.glb and body.json in job_dir and returns the record. Raises TwinError for a problem
    the person can fix (missing photo, bad height, no person found); the worker API records the failure."""
    return _create_twin(job_dir)


def create_twin_record(job_dir):
    """Like create_twin, but never raises: a failure comes back (and is written to body.json) as a record."""
    try:
        return create_twin(job_dir)
    except TwinError as e:
        # Problems the user can fix (missing photo, bad height, no person found)
        body_data = {"status": "failed", "error": str(e)}
    except Exception as e:
        # Anything unexpected: still report it instead of crashing
        body_data = {"status": "failed", "error": f"internal error: {type(e).__name__}: {e}"}
    write_body_json(job_dir, body_data)
    return body_data


#Niys code -- I wrote this section
def _create_twin(job_dir):
    # 1. Check and read the user's inputs: height is required, waist and hips are optional
    start_time = time.time()
    if torch.cuda.is_available():
        torch.cuda.reset_peak_memory_stats()
    user_input = check_inputs(job_dir)
    user_height_m = user_input["height_cm"] / 100.0
    user_waist_cm = user_input.get("waist_cm")
    user_hips_cm = user_input.get("hips_cm")

    # Remove results from an earlier run so we never fuse stale betas
    for view in VIEWS:
        old = os.path.join(job_dir, f"{view}_body_data.json")
        if os.path.exists(old):
            os.remove(old)

    # 2. Run CameraHMR on cleaned-up copies of the photos; it writes <view>_body_data.json into job_dir
    prepared_dir = prepare_photos(job_dir)
    started = time.perf_counter()
    estimator = _get_estimator()
    LOGGER.info("Avatar job %s CameraHMR model lookup_ms=%d", os.path.basename(job_dir), round((time.perf_counter() - started) * 1000))
    started = time.perf_counter()
    estimator.run_on_images(prepared_dir, job_dir)
    LOGGER.info("Avatar job %s CameraHMR inference_ms=%d", os.path.basename(job_dir), round((time.perf_counter() - started) * 1000))

    # 3. Load each view's betas (a missing file means CameraHMR found no usable person) and average them
    view_betas = {}
    for view in VIEWS:
        path = os.path.join(job_dir, f"{view}_body_data.json")
        if not os.path.exists(path):
            raise TwinError(f"no person found in the {view} photo")
        view_betas[view] = load_betas(path)
        check_betas(view, view_betas[view])
    fused_betas = fuse_betas(view_betas["front"], view_betas["back"], view_betas["left"], view_betas["right"])
    warnings = view_warnings(view_betas, fused_betas)

    # 4. Build the SMPL-X body from the fused betas
    model = _get_smplx_model()
    betas_tensor = torch.tensor(fused_betas).reshape(1, len(fused_betas))
    model_output = model(betas=betas_tensor)
    vertices = model_output.vertices
    mesh_height_before_scaling = measure_height(vertices)

    # 5. Scale the body (and its joints) to the user's height
    scaled_vertices, scale_factor = scale_to_height(vertices, user_height_m)
    joints = (model_output.joints[0] * scale_factor).detach().cpu().numpy()

    # 6. Measure waist (narrowest girth just above spine1) and hips (widest girth between hip joints and pelvis)
    mesh = trimesh.Trimesh(scaled_vertices[0].detach().cpu().numpy(), model.faces, process=False)
    if not math.isfinite(float(mesh.vertices.sum())):
        raise TwinError("the body model produced invalid geometry")
    girths = measure_waist_hips(mesh, joints)
    waist_cm, hips_cm = girths["waist_cm"], girths["hips_cm"]
    for name, value in (("waist", waist_cm), ("hips", hips_cm)):
        if value is None:
            warnings.append(f"could not measure {name}: no clean torso slice found")
    extra = measure_extra(mesh, joints)
    for name, value in extra.items():
        if value is None:
            warnings.append(f"could not measure {name.replace('_cm', '').replace('_', ' ')}")
    floor_y = float(mesh.vertices[:, 1].min())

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
        "height_cm": user_input["height_cm"],
        "estimated": {"waist_cm": waist_cm, "hips_cm": hips_cm, **extra},
        "measurement_method": {
            "waist": "smallest tape (convex-hull) girth between SMPL-X joints spine1 and halfway to spine2",
            "hips": "largest tape (convex-hull) girth between the SMPL-X hip joints and the pelvis joint",
            "waist_height_above_floor_m": None if girths["waist_height_m"] is None else girths["waist_height_m"] - floor_y,
            "hips_height_above_floor_m": None if girths["hips_height_m"] is None else girths["hips_height_m"] - floor_y,
        },
        "rigged": False,
        "note": "static mesh in the SMPL-X rest pose; no skeleton or skin weights in body.glb",
        # Rest-pose joint centres of the 22 SMPL-X body joints, in body.glb's coordinates (meters, Y up).
        # Not a rig: there are no skin weights. A try-on service can use these to place a skeleton.
        "skeleton": {
            "joint_names": list(JOINT_NAMES[:NUM_BODY_JOINTS]),
            "parents": [int(p) for p in model.parents[:NUM_BODY_JOINTS]],
            "positions_m": [[round(float(c), 5) for c in joint] for joint in joints[:NUM_BODY_JOINTS]],
        },
        "user_entered": {"waist_cm": user_waist_cm, "hips_cm": user_hips_cm},
        "mesh_height_before_scaling_m": mesh_height_before_scaling,
        "scale_factor": scale_factor,
        "fused_betas": fused_betas,
        "views": VIEWS,
        "runtime_s": round(time.time() - start_time, 1),
        "peak_gpu_memory_mb": round(torch.cuda.max_memory_allocated() / 2**20) if torch.cuda.is_available() else None,
    }
    write_body_json(job_dir, body_data)
    return body_data


# If this script is run directly, create a twin from the job directory given on the command line
if __name__ == "__main__":
    # Usage: python create_twin.py jobs/test_job
    import argparse
    parser = argparse.ArgumentParser(description="Create body.glb and body.json from a job folder "
                                     "(front/back/left/right photos + user_input.json with height_cm).")
    parser.add_argument("job_dir", help="job folder, e.g. jobs/test_job")
    args = parser.parse_args()
    result = create_twin_record(args.job_dir)
    print("Status:", result["status"])
    if result["status"] == "done":
        print("Estimated waist (cm):", result["estimated"]["waist_cm"])
        print("Estimated hips (cm):", result["estimated"]["hips_cm"])
        for w in result["warnings"]:
            print("Warning:", w)
    else:
        print("Error:", result["error"])
