# ML1: Body Reconstruction (CameraHMR + SMPL-X)

Owner: Niya Traynham

This folder holds the ML1 code for the Twin Worker: four photos (front, back, left, right) go in, and one SMPL-X body comes out as OBJ and GLB files, with its shape parameters (betas) saved as JSON.

## Status

| Step | Status |
|---|---|
| Photo to CameraHMR to 16 SMPL-X betas, largest person selected | Working |
| Four views in one job folder, betas averaged into one body | Working |
| Body scaled to the user's height, waist and hips measured from the mesh | Working |
| `create_twin.py`: job folder in, `body.glb` + `body.json` out | Working |
| Clear errors for missing photos, bad height, no person found | Working |
| FastAPI endpoint (`api.py`): upload photos, poll status, download the twin | Working (tested locally) |
| Linux GPU Dockerfile | Written, not yet tested on a GPU server |

## Files

| File | What it does |
|---|---|
| `create_twin.py` | The twin worker: runs CameraHMR on a job folder, fuses the views, scales to height, measures, writes `body.glb` and `body.json` |
| `api.py` | FastAPI wrapper around `create_twin` for the website |
| `fuse_views.py` | Shared functions (load betas, fuse, measure height, scale, measure circumference); can also be run on its own |
| `load_body_data.py` | Early test script: rebuilds one body from saved betas |
| `cameraHMR_ml1_changes.patch` | Our changes to CameraHMR (largest-person selection, per-job JSON output, settings, Windows fixes) |
| `requirements-ml1.txt` | Python packages, with the install order that works |
| `environment-windows-freeze.txt` | Exact working Windows environment (`pip freeze`) |
| `Dockerfile` | Linux GPU image for a server (untested) |

## Job folder (the contract with the API)

```
jobs/<job_id>/
  front.jpg  back.jpg  left.jpg  right.jpg     (also .jpeg or .png)
  user_input.json   {"height_m": 1.75, "waist_cm": null, "hips_cm": null}
```

`create_twin(job_dir)` writes into the same folder:

```
body.glb    the twin (meters, y up, T-pose, SMPL-X topology)
body.json   {"status": "done" | "failed", "error": ..., "warnings": [...],
             "height_m": {...}, "estimated": {"waist_cm", "hips_cm"},
             "user_entered": {...}, "fused_betas": [...16 values], ...}
```

## API

```
POST /twins                      multipart: front, back, left, right (files), height_m, waist_cm?, hips_cm?
                                 -> {"job_id": "...", "status": "queued"}
GET  /twins/{job_id}             -> status: queued | processing | done | failed, plus body.json when finished
GET  /twins/{job_id}/body.glb    -> the twin mesh
GET  /health
```

A twin takes a few minutes on a laptop GPU, so the website should poll `GET /twins/{job_id}` rather than wait on one request. Jobs run one at a time.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `SMPLX_MODEL_FOLDER` | `data/models/smplx_neutral_head/models_lockedhead` next to the scripts | SMPL-X model files |
| `ML1_DETECTOR_DEVICE` | `cpu` | Person detector device; `cuda` on a GPU with enough memory |
| `ML1_NUM_WORKERS` | `0` | DataLoader workers (keep 0 on Windows) |
| `ML1_JOBS_DIR` | `jobs/` next to the scripts | Where job folders are created |
| `ML1_ALLOWED_ORIGINS` | `*` | Website addresses allowed to call the API |

## Setup

1. Clone CameraHMR next to this repository (not inside it) and follow its own install steps, including downloading the model files from the official sites under your own license:
   ```
   git clone https://github.com/pixelite1201/CameraHMR.git
   ```
2. Apply our changes from inside the CameraHMR folder:
   ```
   git apply ../Digital-Twin-for-Clothing-dev/ml1/cameraHMR_ml1_changes.patch
   ```
3. Copy `create_twin.py`, `fuse_views.py` and `api.py` into the CameraHMR folder, and install the packages in `requirements-ml1.txt` (follow the order at the top of that file).

## Model files (not in GitHub)

CameraHMR needs about 12 GB of model files in its `data/` folder. They are not in this repository: GitHub refuses files over 100 MB, and the SMPL-X and CameraHMR licenses do not allow us to redistribute them. Each person downloads them under their own free account:

1. Register at https://camerahmr.is.tue.mpg.de/ and https://smpl-x.is.tue.mpg.de/
2. From the CameraHMR folder, run `bash scripts/fetch_demo_data.sh` and `bash scripts/fetch_demo_data_bedlam2.sh` (Git Bash on Windows; we use the BEDLAM2 checkpoint `bedlam_v1_v2.ckpt`) and sign in when asked.
3. The BEDLAM2 script also downloads `data/models/smplx_lockedhead_20230207.zip`. Unzip it so this file exists:
   `data/models/smplx_neutral_head/models_lockedhead/smplx/SMPLX_NEUTRAL.npz`

Expected layout:

```
data/
  smpl_mean_params.npz
  pretrained-models/  (CameraHMR checkpoints and the Detectron2 model, about 11 GB)
  models/smplx_neutral_head/models_lockedhead/smplx/SMPLX_NEUTRAL.npz
```

## Run

From the CameraHMR folder (after setup):

```
python create_twin.py jobs/<job_id>          # one twin from the command line
uvicorn api:app --host 0.0.0.0 --port 8000   # the API; try it at http://localhost:8000/docs
```

## Windows changes in the patch

- Detectron2 runs on the CPU (the 8 GB laptop GPU ran out of memory).
- The forced EGL setting is commented out in both renderer files.
- DataLoader `num_workers=0` (more workers exhausted the paging file).
- The overlay renderer is commented out: it crashed the process after the first image, so only one photo was ever processed.

## Not in this repository

Model files (`.ckpt`, `.pkl`, `.npz`) are licensed and too large for GitHub. Photos of people and the body data made from them stay on the local machine. Test only with consented photos or synthetic data.
