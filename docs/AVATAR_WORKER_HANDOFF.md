# Avatar generation worker handoff

> **Update (QA DEF-10):** the Next.js process/status/model routes and `src/lib/twin-worker.ts` described below were removed. The try-on service (`tryon-service/`) now sends the photos to the worker and tracks the job; see `ml1/README.md` for the current flow.

This is the working handoff for the four-photo avatar pipeline: how the web app, worker, model, and Google Cloud deployment fit together; what has been verified; and what the next teammate should check before changing or merging it.

## Current snapshot

- The implementation and this handoff are on `feat/avatar-generation-app`, in [draft PR #30](https://github.com/Digital-Twin-Clothing/Digital-Twin-for-Clothing-dev/pull/30).
- The user confirmed that a complete four-photo avatar run works on the private V100 worker. The worker VM is temporary and its startup script schedules shutdown after 90 minutes; **do not assume it is running or that its IP is current**. Verify the VM and Cloud Run configuration before a new test.
- Higher-tier A100 quota was unavailable and L4 attempts encountered capacity/configuration problems. The working test path uses a V100 with FP16 inference.
- This is a generated static T-pose mesh, not a rigged avatar. Waist/hip values are geometry estimates, not validated measurements.

## Architecture at a glance

```text
Browser
  -> Next.js photo upload API
  -> private object storage + per-user AvatarPhotos record
  -> Next.js process API reads the private photos
  -> authenticated request to private FastAPI worker
  -> CameraHMR estimates four views -> mean SMPL-X betas
  -> SMPL-X creates and height-scales body.glb + body.json
  -> browser polls the Next.js status API
  -> Next.js copies completed GLB into private object storage
  -> authenticated model API streams the user's GLB to the viewer
```

The app and worker communicate server-to-server. The browser never receives the worker token or calls the worker directly.

## Request and status flow

1. The create-avatar page uploads each view separately to `POST /api/avatar-photos`, using one batch UUID and the entered height for all four requests. Accepted images are JPEG, PNG, or WebP, up to 10 MiB each. Height validation is shared with the app's height helper.
2. The upload route stores each image at `avatars/{userId}/{slot}.{extension}` in private object storage. It stores the photo paths, `batch`, and `heightCm` in the user's `AvatarPhotos` database record. The record changes from `uploading` to `uploaded` only when all four slots for that batch exist.
3. The page calls `POST /api/avatar-photos/process`. That route authenticates the user, checks that the current batch is complete, and writes a request UUID and `submitting` state transactionally before calling the worker. The UUID is reused for a retry of the same in-flight submission; the worker's idempotency key prevents duplicate jobs.
4. `src/lib/twin-worker.ts` reads the four private objects and sends them, `height_cm`, and the `Idempotency-Key` header as multipart form data to `POST /twins`.
5. The app polls `GET /api/avatar-photos/status` while the job is active (normally every 3 seconds, with a longer retry delay after a request error). If the page reloads after upload, it checks status first and resumes submission for a completed upload that was never submitted.
6. The status route maps worker states (`queued`, `processing`, `done`, `failed`) to app states. When the worker reports `done`, the app downloads `body.glb`, saves it to `avatars/{userId}/body.glb`, and marks the record `ready`.
7. The authenticated `GET /api/avatar/model` route streams only the signed-in user's GLB. The page displays the viewer when status is `ready`; failed jobs show the error and allow a retry.

App-side states include `uploading`, `uploaded`, `submitting`, `queued`, `processing`, `ready`, and `failed`. The worker itself uses `queued`, `processing`, `done`, and `failed`.

## Worker and model behavior

- Worker implementation: [`ml1/api.py`](../ml1/api.py), [`ml1/create_twin.py`](../ml1/create_twin.py), and [`ml1/fuse_views.py`](../ml1/fuse_views.py).
- `POST /twins` requires bearer authentication and a UUID idempotency key. It validates image MIME types, non-empty uploads, a 10 MiB per-photo limit, and height from 100 to 250 cm. The deterministic job ID is a 32-character UUID derived from the request UUID.
- Job files and status are kept under `ML1_JOBS_DIR` (the VM mounts `/var/lib/twin/jobs`). A single-thread executor runs one GPU job at a time. At startup, queued or interrupted `processing` jobs are reset to `queued` and rescheduled. This is local-disk recovery, not a distributed queue.
- `GET /twins/{job_id}` returns status and metadata; `GET /twins/{job_id}/body.glb` returns the binary model; `/health` is a simple health check. Keep all worker endpoints private even though `/health` does not require the bearer token.
- `create_twin.py` runs CameraHMR on `front`, `back`, `left`, and `right`, loads the 16 shape coefficients from each view, averages the four coefficient vectors, and builds a neutral SMPL-X model. It scales the rest-pose mesh to the entered height and writes `body.glb` plus `body.json`.
- The CameraHMR patch pins the upstream repository revision and writes each view's beta JSON into the job directory. It loads the checkpoint on CPU, converts the model to FP16 before moving it to CUDA, and uses FP16 autocast on the V100 to fit within available GPU memory.
- The Detectron2 person detector uses CUDA by default on the dev worker; set `ML1_DETECTOR_DEVICE=cpu` to fall back. Detector inference timings are logged per call, alongside the full CameraHMR duration.
- CameraHMR and SMPL-X are cached per worker process and loaded during API startup, so the first health response waits for model initialization but avatar jobs avoid repeated model loading. CameraHMR's per-view mesh/OBJ generation is skipped because the worker consumes only the beta JSON and builds the fused mesh once. The app reads the four private photo objects concurrently before submitting a job.
- Timing logs report queue wait, CameraHMR/SMPL-X model lookup, CameraHMR inference, SMPL-X build/export, and total processing time. They include job IDs and durations only, not photos, user IDs, beta values, or other body data. Benchmark on the live GPU before asserting an end-to-end speed improvement.
- Waist and hip circumferences are estimated by slicing the generated mesh near selected joints. They are not ground-truth body measurements. The GLB is a static T-pose without a skeleton or skin weights, so it does not by itself support garment deformation.

## Storage, privacy, and retention

- App photos and generated GLBs are stored in the private application bucket. Authenticated API routes scope reads to the current user.
- The worker receives a private copy of the four photos. On successful inference it removes those photo files from the worker job directory.
- The worker job directory still retains status, `body.json`, per-view beta JSON, and `body.glb`; the app-side uploaded photo objects are not deleted by the processing route. These files and the SMPL-X coefficients are sensitive body data.
- There is no automated retention or cleanup policy in this implementation. Agree on retention, deletion, and access controls before using real users' data beyond testing. Use consented photos only.
- CameraHMR and SMPL-X weights are licensed and intentionally absent from Git and the worker image. Confirm the applicable license allows the chosen private bucket/VM staging workflow; never commit weights, photos, generated body files, or secret values.

## Configuration and deployment

| Setting | Where it is used | Notes |
|---|---|---|
| `TWIN_WORKER_URL` | Next.js / Cloud Run | Private worker base URL, normally ending in `:8000`; the last known dev endpoint was `http://10.12.0.5:8000`, which must be rechecked. |
| `TWIN_WORKER_TOKEN` | Next.js / Cloud Run | Read from Secret Manager at runtime. Never put the value in Git or this document. |
| `ML1_API_TOKEN` | Worker container | Must be the same secret value as `TWIN_WORKER_TOKEN`. |
| `ML1_JOBS_DIR` | Worker container | Persistent job directory; the VM mounts `/var/lib/twin/jobs`. |
| `SMPLX_MODEL_FOLDER` | Worker process | Optional override; defaults to the pinned CameraHMR data tree. |

Known dev resource names from the worker deployment docs:

- Project: `digital-twin-clothing`; app URL: <https://digitaltwinforclothing-878155745446.us-east4.run.app>.
- Worker VM used for the successful test: `avatar-worker-v100-dev`, zone `us-central1-a`, private subnet `digital-twin-worker-us-central1`, no public IP.
- Worker image: `us-east4-docker.pkg.dev/digital-twin-clothing/digital-twin-dev/avatar-worker`; model staging bucket: `gs://digital-twin-clothing-dev-ml-assets/data`; shared secret name: `avatar-worker-token-dev`. These are identifiers, not secret values.
- `ml1/worker-startup.sh` installs/configures the GPU container runtime, stages model assets, reads the token from Secret Manager, starts the worker, checks `/health`, and schedules an automatic shutdown after 90 minutes. Manual cleanup is still required to avoid ongoing VM/disk charges.
- The private worker subnet needs outbound Cloud NAT for setup and image/model downloads. Firewall ingress for TCP 8000 should be restricted to the Cloud Run/app subnet. Administer the VM through IAP; do not add a public IP.
- `.github/workflows/worker.yml` builds a Linux/AMD64 image and publishes both commit-SHA and `latest` tags when changes under `ml1/` are merged to `main`, or when manually dispatched on `main`. The workflow publishes an image; it does not provision or restart a VM.

See [`ml1/README.md`](../ml1/README.md) for the worker build/run commands, model file layout, API contract, and VM startup details. Check the live VM state, private IP, firewall, NAT, Cloud Run environment, and shared secret before testing; this document intentionally does not claim that the temporary VM is currently running.

## Pull requests and integration coordination

At handoff, the repository had several open PRs that overlap the avatar implementation. Do not merge them as independent copies without comparing their file changes and agreeing on one canonical worker:

| PR | Current purpose / caution |
|---|---|
| [#30](https://github.com/Digital-Twin-Clothing/Digital-Twin-for-Clothing-dev/pull/30) | This branch: app integration plus the V100-oriented authenticated worker and refresh recovery. It is a draft and is the branch this handoff accompanies. |
| [#31](https://github.com/Digital-Twin-Clothing/Digital-Twin-for-Clothing-dev/pull/31) | Separate infrastructure PR targeting `infrastructure`; proposes a continuously running G2/L4 VM and disks. Its description says merge triggers Terraform apply. Review cost, quota, and configuration before marking ready or merging; it is not the temporary V100 setup. |
| [#32](https://github.com/Digital-Twin-Clothing/Digital-Twin-for-Clothing-dev/pull/32) | Separate ML1 worker/pipeline PR with overlapping `ml1/` files. Compare it against #30 and decide whether to close, rebase, or cherry-pick any unique fixes. |
| [#29](https://github.com/Digital-Twin-Clothing/Digital-Twin-for-Clothing-dev/pull/29) | Older ML1 worker PR; #32's description says it is intended to supersede #29. |
| [#33](https://github.com/Digital-Twin-Clothing/Digital-Twin-for-Clothing-dev/pull/33) | Broader web/try-on/ML1 integration PR. It describes a different local/worker setup and overlaps this pipeline; coordinate with its author before combining or choosing a merge path. |

The try-on integration needs a rigged-avatar contract; the current `body.glb` is only a static mesh. Keep garment deformation and measurement-accuracy claims out of scope until the format, licensing, and validation are agreed with the try-on owner.

## Verification already completed

- `npm run build` passed.
- `npm test` passed: 66 tests across 9 files.
- Python syntax checks passed for the changed worker modules; `bash -n ml1/worker-startup.sh` passed.
- A complete four-photo run was confirmed on the V100 in the dev environment, and the user confirmed successful testing.

Web tests do not exercise licensed model inference. A successful prior run does not prove that the temporary VM is still running, that the latest image is deployed, or that body measurements are accurate.

## Recommended next steps

1. Coordinate with the owners of #31, #32, and #33. Pick one source of truth for the worker and avoid merging duplicate `ml1/` implementations.
2. Before spending credits, confirm the GPU VM is stopped/running as intended, check current quota and price, and review the cost impact of any Terraform change. The V100 path was the one validated; A100/L4 attempts were blocked by quota or capacity.
3. Verify authorized model files are present on the private worker disk, confirm license terms for cloud staging, and start the worker only for the test window. Confirm `/health` over the private network.
4. Verify Cloud Run has the private worker URL and shared secret configured, then run one consented browser-to-worker test. Check upload, polling, refresh recovery, failure/retry behavior, private GLB delivery, and viewer rendering.
5. Record latency, GPU memory, and worker/app logs without logging photos or beta values. Stop/delete temporary compute resources after testing.
6. Before production use, define data retention/deletion, add cleanup for persisted worker outputs and stored source photos, validate estimated measurements against standardized ground truth, and decide whether a rigged mesh is required.

## Where to start in the code

- UI, upload, resume, polling: [`src/app/create-avatar/page.tsx`](../src/app/create-avatar/page.tsx), [`src/app/api/avatar-photos/route.ts`](../src/app/api/avatar-photos/route.ts), and [`src/app/api/avatar-photos/process/route.ts`](../src/app/api/avatar-photos/process/route.ts).
- Worker client and private model serving: [`src/lib/twin-worker.ts`](../src/lib/twin-worker.ts), [`src/app/api/avatar-photos/status/route.ts`](../src/app/api/avatar-photos/status/route.ts), and [`src/app/api/avatar/model/route.ts`](../src/app/api/avatar/model/route.ts).
- Worker and model: [`ml1/api.py`](../ml1/api.py), [`ml1/create_twin.py`](../ml1/create_twin.py), [`ml1/fuse_views.py`](../ml1/fuse_views.py), and [`ml1/cameraHMR_ml1_changes.patch`](../ml1/cameraHMR_ml1_changes.patch).
- Deployment: [`ml1/Dockerfile`](../ml1/Dockerfile), [`ml1/worker-startup.sh`](../ml1/worker-startup.sh), and [`.github/workflows/worker.yml`](../.github/workflows/worker.yml).
