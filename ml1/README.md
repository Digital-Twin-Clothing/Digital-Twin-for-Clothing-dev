# ML1 avatar worker

The worker turns four user photos into a personalized SMPL-X body. The web app stores the photos in its private bucket, submits a job to this service, and polls until the generated GLB is ready.

## Pipeline

`create_twin.py` accepts a job directory containing `front`, `back`, `left`, and `right` photos plus `user_input.json` with `height_cm`. It runs CameraHMR, averages the four 16-value shape estimates, scales the SMPL-X mesh to the entered height, and writes `body.glb` and `body.json`.

The API in `api.py` accepts the photos and height, returns a stable job ID, and exposes job status and the resulting GLB. Set `ML1_API_TOKEN`; all job endpoints require it as a bearer token. Jobs and status files are stored under `ML1_JOBS_DIR` so the worker can resume queued or interrupted jobs after restart.

## Licensed model files

CameraHMR and SMPL-X weights are not included. They are large and subject to their own licenses. Download them using your own authorized account; do not commit them or bake them into the container image. Mount the resulting CameraHMR `data/` directory at `/app/CameraHMR/data` when running the worker.

## Build and run locally

Use a Linux host with an NVIDIA GPU and compatible NVIDIA Container Toolkit:

```sh
docker build -f ml1/Dockerfile -t avatar-worker:local ml1
docker run --rm --gpus all -p 8000:8000 \
  -e ML1_API_TOKEN='replace-with-a-random-token' \
  -v "$HOME/CameraHMR/data:/app/CameraHMR/data:ro" \
  -v avatar-jobs:/var/lib/twin/jobs \
  avatar-worker:local
```

The worker container build installs a pinned CameraHMR revision and applies `cameraHMR_ml1_changes.patch`. For a temporary private Tesla V100 worker in `us-central1-a`, use the CUDA 12.9 / NVIDIA 580 Deep Learning VM image and `worker-startup.sh`. The private worker subnet needs Cloud NAT for outbound package and container downloads; the startup script forces IPv4 because the subnet has no IPv6 route. The script installs the proprietary NVIDIA 580 server driver when needed, downloads licensed model files from the private staging bucket to the VM boot disk, runs a PyTorch CUDA smoke test inside a fresh GPU-enabled container, checks `/health`, and schedules an automatic shutdown after 90 minutes. CameraHMR model initialization and a full four-photo avatar generation have both been validated on the V100.

The CameraHMR checkpoint exceeds the V100's available VRAM in full precision. The worker loads it onto CPU, converts it to FP16 before transferring it to CUDA, and uses FP16 autocast for inference. The Detectron2 person detector also uses CUDA by default; set `ML1_DETECTOR_DEVICE=cpu` to fall back to CPU. The temporary V100 VM therefore uses a high-memory N1 shape to hold the checkpoint during CPU loading.

At worker startup, the API loads CameraHMR and SMPL-X once before becoming ready. Reusing these models avoids loading them for each avatar; the single-job executor remains intentionally serial to limit GPU memory pressure. CameraHMR writes per-view shape coefficients only—the final fused mesh is built once, so redundant per-view mesh generation and OBJ export are skipped. The app reads the four private photo objects concurrently before submitting the job.

Worker logs include queue wait, model lookup, per-call detector inference, CameraHMR inference, SMPL-X build/export, and total job processing durations. They include job IDs, device, and timings only, not photos or shape coefficients. Startup health checks now include model-loading time; benchmark GPU memory, output consistency, and end-to-end latency on the deployed worker.

After the `data/` objects and `avatar-worker:latest` image are ready, create the temporary VM from the repository root:

```sh
gcloud compute instances create avatar-worker-v100-dev \
  --project=digital-twin-clothing \
  --zone=us-central1-a \
  --machine-type=n1-highmem-8 \
  --accelerator=type=nvidia-tesla-v100,count=1 \
  --maintenance-policy=TERMINATE \
  --image=common-cu129-ubuntu-2204-nvidia-580-v20261125 \
  --image-project=deeplearning-platform-release \
  --boot-disk-size=100GB \
  --boot-disk-type=pd-balanced \
  --network=digital-twin-dev-vpc \
  --subnet=digital-twin-worker-us-central1 \
  --no-address \
  --service-account=avatar-worker-dev@digital-twin-clothing.iam.gserviceaccount.com \
  --scopes=cloud-platform \
  --tags=avatar-worker \
  --metadata-from-file=startup-script=ml1/worker-startup.sh
```

The dev setup expects the `avatar-worker-dev` service account to have read access to the staging bucket and Artifact Registry, plus access to `avatar-worker-token-dev` in Secret Manager. The Cloud Run service account needs access to the same token secret. Allow TCP port 8000 only from `digital-twin-dev-subnet`, and set `TWIN_WORKER_URL` to the worker's private IP and `TWIN_WORKER_TOKEN` from that secret. Do not assign a public IP or expose the worker API to the internet.

For administration, use IAP for SSH. Delete the temporary GPU VM after testing; the startup-script timeout is a fallback, not a substitute for cleanup.

The `Avatar worker (dev)` workflow builds and publishes the image after changes to `ml1/`. Publish it before creating the worker VM. The VM pulls the `latest` tag at startup and stages model objects from `gs://digital-twin-clothing-dev-ml-assets/data/` under `/var/lib/avatar-models/data`. No GCP resources are created by the workflow itself.

## API contract

```text
POST /twins
  multipart: front, back, left, right, height_cm
  header: Idempotency-Key: <UUID>
  -> 202 {"job_id": "<32 hex chars>", "status": "queued"}

GET /twins/{job_id}
  -> {"job_id": "...", "status": "queued|processing|done|failed", ...}

GET /twins/{job_id}/body.glb
  -> model/gltf-binary when the job is done

GET /health
  -> {"ok": true}
```

The model files and GPU host are prerequisites for running real jobs; syntax and web-app tests do not verify CameraHMR inference or model accuracy.

## Body output (what the try-on needs)

`body.json` is the contract with the try-on service. Besides the mesh details it carries:

- `skeleton`: the 22 SMPL-X body joints (`joint_names`, `parents`, `positions_m`) in `body.glb`'s frame (metres, Y up). The 3D try-on cannot dress a body without it.
- `estimated`: tape-style girths in cm read off the height-scaled mesh with a convex-hull slice: `waist_cm`, `hips_cm`, `chest_cm`, `neck_cm`, `thigh_cm`, `calf_cm`, plus `shoulder_width_cm`, `arm_length_cm` and `inseam_cm`. Size recommendations use these.
- `warnings`, `runtime_s`, `peak_gpu_memory_mb`.

A worker that returns a body without `skeleton` produces a profile whose try-on page says "Your 3D body comes first".

## Speed and memory settings

| Variable | Default | Meaning |
|---|---|---|
| `ML1_WARM_MODELS` | `1` | Load CameraHMR and SMPL-X at start-up so the first job does not wait. `0` loads on first use. |
| `ML1_KEEP_MODELS` | `1` | Keep both models loaded between jobs. `0` frees them after each job (slower, far less idle memory on a small laptop). |
| `ML1_TORCH_THREADS` | all cores but two (CPU only) | Threads PyTorch may use, so the machine stays responsive during a build. Ignored on a GPU unless set. |
| `ML1_DETECTOR_DEVICE` | `cpu` | Person detector device; the deployed worker sets `cuda`. |

## Keeping the deployed worker up to date

The GPU VM's startup script (`worker-startup.sh`) runs the worker from the `avatar-worker:latest` image that CI publishes when `ml1/` changes on `main`. It also installs a systemd timer (`avatar-worker-update.timer`) that, every 5 minutes, pulls `:latest` and, if the image changed and no job is queued or running, re-runs the startup script to restart the worker on it. After a merge to `main` the worker therefore updates itself within about 15 minutes (image build, then the next timer tick). Look at `journalctl -t avatar-worker-update` on the VM to see what it did.

To change the script on an existing VM, update its `startup-script` metadata, then run `sudo google_metadata_script_runner startup` on the VM.
