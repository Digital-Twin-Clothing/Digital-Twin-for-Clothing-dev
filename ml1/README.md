# ML1: Body Reconstruction (CameraHMR + SMPL-X)

Owner: Niya Traynham

This folder holds the ML1 code for the Twin Worker: four photos (front, back, left, right) go in, and one SMPL-X body comes out as OBJ and GLB files, with its shape parameters (betas) saved as JSON.

## Status

| Step | Status |
|---|---|
| Photo to CameraHMR to 16 SMPL-X betas, largest person selected | Working |
| Photos normalised before CameraHMR: EXIF rotation applied, JPEG/PNG/WebP decoded to RGB, longest side capped at 2048 px | Working |
| Four views in one job folder, each checked for exactly 16 finite betas, then averaged | Working |
| Body scaled to the user's height; waist and hips measured as a tape would (convex hull of the cross-section) | Working |
| `create_twin.py`: job folder in, `body.glb` + `body.json` out | Working |
| Clear errors for missing/unreadable photos, bad height, no person found, invalid betas | Working |
| FastAPI worker (`api.py`): Bearer token, Idempotency-Key, 202 + job id, polling, GLB download | Working (tested locally) |
| `validate_twin.py`: checks a finished job's GLB and measurements | Working |
| Linux GPU Dockerfile | Written, not yet built or run (needs Linux + Docker + NVIDIA GPU) |
| Rigged body (skeleton + skin weights) for garment deformation | Not done; `body.glb` is a static mesh |

## Files

| File | What it does |
|---|---|
| `create_twin.py` | The twin worker: prepares the photos, runs CameraHMR, fuses the views, scales to height, measures, writes `body.glb` and `body.json` |
| `api.py` | FastAPI worker around `create_twin` (the contract below) |
| `fuse_views.py` | Shared functions (load/fuse betas, measure height, scale, waist/hip girths); can also be run on its own |
| `validate_twin.py` | Checks a finished job: GLB structure, finite vertices, Y-up, meters, height, and re-measures waist/hips independently (numpy only) |
| `tests/` | Pytest: tape-measure geometry on shapes with known girths, and the worker contract with the model stubbed |
| `requirements-test.txt` | Extra packages for the tests (pytest, httpx) |
| `test_api_contract.py` | End-to-end test of a running worker with real photos (auth, idempotency, 202, polling, GLB download) |
| `load_body_data.py` | Early test script: rebuilds one body from saved betas |
| `cameraHMR_ml1_changes.patch` | Our changes to CameraHMR (largest-person selection, per-view JSON output, device/worker settings, renderer fixes) |
| `requirements-ml1.txt` | Python package pins and install order; full installation still needs validation |
| `environment-windows-freeze.txt` | Snapshot of the earlier Windows environment, not the current package pins |
| `Dockerfile` | Linux/AMD64 GPU image (untested) |

## Job folder (the contract between `api.py` and `create_twin.py`)

```
jobs/<job_id>/
  front.jpg  back.jpg  left.jpg  right.jpg     (.jpg, .jpeg, .png or .webp)
  user_input.json   {"height_cm": 175.3}        (older folders with "height_m" still work)
```

`create_twin(job_dir)` writes into the same folder:

```
_prepared/<view>.jpg   upright RGB copies that CameraHMR actually reads
<view>_body_data.json  CameraHMR output per view; "Beta_list" holds exactly 16 floats
body.glb               the twin
body.json              see below
```

`body.glb`: glTF 2.0 binary, one mesh, 10,475 vertices / 20,908 triangles (SMPL-X topology), meters, +Y up, feet at the bottom, facing +Z, neutral SMPL-X rest pose (T-pose, arms out). **Static: no skeleton, skin weights or animations.**

`body.json` (on success):

```
status "done", error null, warnings [...],
mesh_file "body.glb", units "meters", up_axis "y", pose "T-pose", body_model "SMPL-X neutral (locked head)",
height_cm, height_m {value, type}, mesh_height_before_scaling_m, scale_factor,
estimated {waist_cm, hips_cm},
measurement_method {waist, hips, waist_height_above_floor_m, hips_height_above_floor_m},
rigged false, skeleton {joint_names[22], parents[22], positions_m[22][3]},
fused_betas [16], views [...], runtime_s, peak_gpu_memory_mb
```

On failure: `{"status": "failed", "error": "<message safe to show the user>"}`.

## Worker API

```
POST /twins                    multipart: front, back, left, right (JPEG/PNG/WebP, <= 10 MB each), height_cm (100-250)
                               headers:   Authorization: Bearer <token>, Idempotency-Key: <UUID>
                               -> 202 {"job_id": "<32 lowercase hex>", "status": "queued"}
GET  /twins/{job_id}           -> {"job_id", "status": queued|processing|done|failed, "error", "body"?, "mesh_url"?}
GET  /twins/{job_id}/body.glb  -> model/gltf-binary once status is done
GET  /health                   -> {"ok": true}  (no token)
```

- Photo type is decided by decoding the file (Pillow), not by its name. Oversize -> 413; not an image, wrong format, bad height or bad Idempotency-Key -> 422.
- Wrong or missing token -> 401. If `ML1_API_TOKEN` is not set the worker answers 503 instead of running unprotected. The token is only read from the environment and is never logged or written to disk.
- Same Idempotency-Key + same photos and height -> the same job_id (202). Same key with different content -> 409.
- Jobs run one at a time; the website polls `GET /twins/{job_id}`.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `ML1_API_TOKEN` | (none; required) | Shared Bearer token for the worker API |
| `SMPLX_MODEL_FOLDER` | `data/models/smplx_neutral_head/models_lockedhead` next to the scripts | SMPL-X model folder |
| `ML1_DETECTOR_DEVICE` | `cpu` | Person detector device; `cuda` on a GPU with enough memory (Dockerfile uses `cuda`) |
| `ML1_NUM_WORKERS` | `0` | DataLoader workers (keep 0 on Windows) |
| `ML1_JOBS_DIR` | `jobs/` next to the scripts | Where job folders are created |
| `ML1_ALLOWED_ORIGINS` | unset (CORS disabled) | Comma-separated browser origins, only if browser clients need direct worker access |

## Setup

1. Clone CameraHMR at the commit our patch was made for, next to this repository (not inside it):
   ```
   git clone https://github.com/pixelite1201/CameraHMR.git
   cd CameraHMR
   git checkout 65d11a0640d23c60f55ec82ae54298e9e7e549e0
   git apply ../Digital-Twin-for-Clothing-dev/ml1/cameraHMR_ml1_changes.patch
   ```
2. Create a Python 3.10 environment and install `requirements-ml1.txt` in the order at the top of that file (PyTorch 2.0.0 + CUDA 11.8 first, then Detectron2 without build isolation). The current dependency pins have not yet been validated as a complete install.
3. Copy `create_twin.py`, `fuse_views.py`, `api.py`, `validate_twin.py` and `test_api_contract.py` into the CameraHMR folder. Always run from that folder: CameraHMR's paths are relative (`data/...`).
4. Download the licensed model files (next section).

## Licensed model files (never commit these)

All three sources are free for **non-commercial research** only, for the registered user only, and **forbid redistribution**. That is why they are not in this (public) repository, not in the Docker image, and must not be uploaded to shared storage. Each team member registers and downloads them; commercial use needs a separate license (SMPL-X: Meshcapade). Sign in with the account you registered when the script asks.

| File (inside CameraHMR's `data/`) | Size | Source (register first) | License |
|---|---|---|---|
| `pretrained-models/bedlam_v1_v2.ckpt` | 8.43 GB | https://bedlam2.is.tue.mpg.de/ | BEDLAM2 non-commercial license |
| `pretrained-models/cam_model_cleaned.ckpt` | 805 MB | https://camerahmr.is.tue.mpg.de/ | CameraHMR license (research only) |
| `pretrained-models/model_final_f05665.pkl` (Detectron2 ViTDet person detector) | 2.77 GB | https://camerahmr.is.tue.mpg.de/ | CameraHMR download |
| `smpl_mean_params.npz` | 1.3 KB | https://camerahmr.is.tue.mpg.de/ | CameraHMR download |
| `models/smplx_lockedhead_20230207.zip` -> unzip | 411 MB | https://smpl-x.is.tue.mpg.de/ | SMPL-X Model License (non-commercial, no distribution) |

One script fetches all of them (Git Bash on Windows, bash on Linux), from the CameraHMR folder:

```
bash scripts/fetch_demo_data_bedlam2.sh
```

It asks for each site's login in turn and unzips the SMPL-X zip itself. Resulting layout:

```
data/
  smpl_mean_params.npz
  pretrained-models/
    bedlam_v1_v2.ckpt
    cam_model_cleaned.ckpt
    model_final_f05665.pkl
  models/smplx_neutral_head/models_lockedhead/smplx/
    SMPLX_NEUTRAL.npz   (md5 1cc41d3cfaf5657f0560b320d473a194, see md5sums.txt)
    SMPLX_FEMALE.npz  SMPLX_MALE.npz  md5sums.txt
```

Only `SMPLX_NEUTRAL.npz` is used. In Docker the whole `data/` folder is mounted read-only at `/app/CameraHMR/data`.

## Run and test

From the CameraHMR folder (after setup):

```
python create_twin.py jobs/<job_id>                 # one twin from the command line
python fuse_views.py --height-m 1.753               # legacy per-view JSON workflow; height required
python validate_twin.py jobs/<job_id>               # check the GLB and measurements; prints RESULT
set ML1_API_TOKEN=<secret>                          # Windows (export on Linux)
uvicorn api:app --host 0.0.0.0 --port 8000          # the worker; docs at http://localhost:8000/docs
python test_api_contract.py <photo_folder> <height_cm>   # in a second terminal with the same ML1_API_TOKEN
```

Watch GPU memory during a run with `nvidia-smi -l 1`; `body.json` also records `runtime_s` and PyTorch's `peak_gpu_memory_mb`.

Automated tests (no model files or GPU needed; the API tests stub out the model):

```
pip install -r requirements-test.txt
python -m pytest tests            # from ml1/
```

## Docker (Linux/AMD64, NVIDIA GPU)

```
docker build --platform linux/amd64 -t ml1-twin .
docker run --gpus all -p 8000:8000 -e ML1_API_TOKEN -v /path/to/CameraHMR/data:/app/CameraHMR/data:ro ml1-twin
```

PyTorch 2.0.0+cu118 has kernels for the L4 (Ada, sm_89; same architecture as the RTX 4060 we tested on). The CUDA 11.8 runtime needs an NVIDIA host driver >= 520; newer drivers also work. Detectron2 is compiled for sm_86 and sm_89 (`TORCH_CUDA_ARCH_LIST`) because no GPU is visible during `docker build`. **This image has not been built or run yet.**

## Measurements

Both are measured on the height-scaled mesh with a horizontal slice; the girth is the perimeter of the slice's convex hull (what a tape around the body reads, not following skin folds):

- **Waist**: the smallest girth between the SMPL-X `spine1` joint and halfway up to `spine2` (about 61-65% of height). Searching higher picks up the under-bust narrowing on some bodies.
- **Hips**: the largest girth between the hip joints (`left_hip`/`right_hip`, about 48% of height) and the `pelvis` joint (about 54%).

The earlier version measured exactly at `spine1` and `pelvis`; on our test subject that read the hips about 6 cm low.

## Virtual try-on and rigging

`body.glb` is **not rigged**: it has no skeleton, skin weights or animations (checked by `validate_twin.py`: `skins: 0, animations: 0`). It cannot be posed or drive garment deformation by itself.

What try-on would need, and what exists today:

- `main` has no try-on code. The open try-on branch (`feat/3d-tryon-integration`) computes its own approximate 22-joint skin weights from body vertices and joint positions (`tryon-service/backend_tryon/mesh_io.py`), so it does not need weights from us, but it does need the body's joint positions.
- `body.json` now includes `skeleton`: the 22 SMPL-X body joint names, parents and rest-pose positions in the GLB's frame (meters, Y-up). This is additive; `body.glb` is unchanged.
- A true SMPL-X rig (55 joints, the model's own `lbs_weights` 10,475 x 55, inverse bind matrices, exported as a skinned glTF) is **not delivered**. It changes the output contract, so it needs agreement with the try-on owner first: a separate `body_rigged.glb` next to the static `body.glb` is the proposed non-breaking option. Note the SMPL-X license also covers its skinning weights.

## Integration status with the web app

Checked against `main` at `5396aeb`:

- The upload page posts each photo to the web app's own `/api/avatar-photos`, which stores it in Cloud Storage and marks a Datastore `AvatarPhotos` entity `status: "uploaded"` with `heightCm` ("the 3D model service picks up uploaded").
- Nothing in `main` calls `POST /twins`, holds a worker URL or token, polls job status, or shows `body.glb`.
- The `twin-worker` container on the `infrastructure` branch is a placeholder (`python:3.12-alpine` sleeping); there is no GPU in dev.

So this worker (`api.py`) is ready to be called, but the hand-off from the web app (HTTP call to `POST /twins`, or a job that reads `uploaded` entities and downloads the photos from Cloud Storage) and the GPU worker deployment are still owned by the app and infrastructure owners.

## Windows changes in the patch

- Detectron2 runs on the CPU (the 8 GB laptop GPU ran out of memory).
- The forced EGL setting is commented out in both renderer files.
- DataLoader `num_workers=0` (more workers exhausted the paging file).
- The overlay renderer is commented out: it crashed the process after the first image, so only one photo was ever processed.

## Not in this repository

Model files (`.ckpt`, `.pkl`, `.npz`) are licensed and too large for GitHub. Photos of people and the body data made from them stay on the local machine. Test only with consented photos or synthetic data.
