# Avatar pipeline readiness

> **Status notice:** This is a historical snapshot from before the successful V100 test and the consolidated worker implementation in PR #30. Its claims about the worker, inference, and open PR scope may be outdated. Use the [avatar worker handoff](./AVATAR_WORKER_HANDOFF.md) for the current design, verification, integration coordination, and next steps; recheck live cloud status before relying on any deployment details below.

## Executive summary

The project now has a proposed end-to-end path:

1. The website collects four consented photos (front, back, left, right) and height.
2. The app submits the photos to an authenticated worker and tracks the job.
3. CameraHMR estimates SMPL-X body shape; the worker creates a height-scaled `body.glb` and metadata.
4. The app stores the result privately and displays the avatar.

The code is split across three open draft PRs: app integration (#30), GPU-worker infrastructure (#31), and the ML1 pipeline (#32). None has been merged or deployed. The current model code has passed its focused tests, but a real inference, Linux GPU container, cloud deployment, and app-to-worker run are still unverified. This is therefore **prepared for validation, not production-ready**.

## Blockers, impact, and resolution

| Blocker | Why it mattered | Resolution or current state |
|---|---|---|
| The website uploaded photos but did not call a model worker or display a generated body. | Users could submit photos but could not receive an avatar. | App-side submission, polling, private GLB storage, retry handling, and a 3D viewer are proposed in draft PR #30. The deployed flow still needs end-to-end validation. |
| The cloud worker was a placeholder with no GPU runtime. | CameraHMR/SMPL-X inference needs a compatible GPU and a reachable worker endpoint. | Private GPU-worker infrastructure is proposed in draft PR #31. Its Terraform plan was reviewed, but no infrastructure was applied and no GPU resources exist yet. |
| The model prototype did not provide a complete, validated worker contract. | The app needs predictable inputs, job status, and a downloadable model; bad inputs must fail clearly. | Draft PR #32 provides the four-photo/height pipeline, input and shape checks, authenticated API, idempotency, job status, GLB and metadata output, and validation utilities. The changes from commit `72c6363` remove beta-value debug logging and subject-specific measurement defaults. |
| Some exact API dependency pins were unavailable from the checked package index. | An unavailable pin prevents building the worker image or installing the API. | The API dependency pins were updated in PR #32. The focused tests passed with those API packages installed, but the complete CameraHMR environment and Docker image have not been built. `environment-windows-freeze.txt` remains a snapshot of the earlier environment, not the current install manifest. |
| The worker allowed wildcard CORS by default. | Broad browser access was unnecessary for the app's server-to-server worker requests. | CORS is disabled unless explicit origins are configured; allowed methods and headers are limited. A regression test covers the default. |
| Shape coefficients were printed to logs and the standalone fusion script contained subject-specific values. | Shape coefficients and measurements are sensitive body data, and hard-coded values do not generalize to other users. | Beta-value logging and hard-coded subject measurements were removed. The pipeline still writes the coefficients needed to build the model into job files; keep those files private and do not add them to logs or source control. |
| The API contract test could generate an out-of-range height while testing an idempotency conflict. | A boundary-height request could fail validation instead of reaching the expected conflict response. | The test now chooses a different height that remains within the accepted range. Boundary cases were checked. |

## Verification completed

- ML1 focused tests: **21 passed, 1 skipped**. The skipped case requires the full Torch/SMPL-X/trimesh model environment.
- Python syntax checks passed for the changed worker files.
- The CameraHMR patch passed `git apply --check` against its pinned upstream commit, `65d11a0640d23c60f55ec82ae54298e9e7e549e0`.
- The existing infrastructure PR's Terraform plan reported 10 additions, 2 in-place changes, and 0 destroys. This is a plan only; it did not create resources.
- The GitHub “Build and test” check passed on PR #32 commit `72c6363`. Its image-publish/deploy job was skipped, so no worker image or cloud service was deployed.

These checks do **not** prove real inference, model accuracy, container compatibility, deployment, or the complete app workflow.

## Remaining blockers and why they remain

1. **Authorized model files and a real GPU run**
   - The CameraHMR and SMPL-X weights are licensed and are not in GitHub. Non-commercial research does not permit redistribution under the reported licenses.
   - A registered, authorized user must install the files on the worker's private model disk. Do not put weights, photos, generated body files, or API tokens in Git, a public image, or shared storage.
   - Build the Linux/AMD64 image, run a consented test job on the target NVIDIA GPU, and record the result from `validate_twin.py`, runtime, peak GPU memory, and the worker API contract test. None of these real-model/GPU checks has been completed.

2. **Cost and deployment approval**
   - PR #31's current configuration keeps a `g2-standard-4` (L4) running and creates two 100-GiB balanced persistent disks. Google's published on-demand price list shows about $0.7068/hour for this VM type and $0.000136986 per GiB-hour for balanced disks. At 730 hours/month, that is approximately **$516/month for compute plus $20/month for disks ($536/month total)**, before networking and other charges. Exact regional prices and discounts can vary. Sources: [G2 pricing](https://cloud.google.com/products/compute/pricing/accelerator-optimized) and [disk pricing](https://cloud.google.com/compute/disks-image-pricing#persistent-disk-and-hyperdisk-pricing).
   - A three-hour run would be about $2.20 for those resources only if the VM and both disks are destroyed promptly; disks continue to incur charges while the VM is stopped. Cloud Billing budgets send alerts and are not hard spending caps ([budget documentation](https://cloud.google.com/billing/docs/how-to/budgets)).
   - **Do not merge or apply PR #31 as currently configured under the $20 cap.** A time-bounded test deployment with explicit teardown and a refreshed regional cost estimate is required first. No cloud resources have been provisioned.
   - This session has no `terraform`, `gcloud`, or `docker` executable, so I cannot apply, inspect cloud quotas, or run the GPU deployment here. The shared `ml1_release` Drive listing did not show licensed model-weight files; I did not download or transfer any.

3. **End-to-end integration**
   - After the app, model, and infrastructure changes are reviewed and merged in dependency order, deploy the worker privately and test from the website: upload four consented photos, observe processing and failure states, then confirm the completed model is private and renders in the viewer.
   - Confirm that the app's worker URL and token are configured through the intended secret-management path and that the worker is not publicly exposed.

4. **Job recovery**
   - Job files persist on the worker disk, but a worker restart can leave a job recorded as `queued` or `processing` without resuming it. Decide whether to implement recovery/reconciliation before relying on the service for real users.

5. **Measurement accuracy**
   - The waist and hip values are mesh estimates, not validated measurements. Clothing labels are not a ground-truth substitute.
   - With consent, compare results against standardized tape measurements on a representative set of participants, report error metrics, and document the intended-use limits before presenting the measurements as accurate.

6. **Virtual try-on rigging**
   - `body.glb` is a static mesh without a skeleton or skin weights. It can be displayed but cannot itself drive garment deformation.
   - Agree on a rigged-avatar/output contract with the try-on owner before implementing a rig. Keep any SMPL-X weights or derived restricted assets private and confirm the license permits the intended use.

## Recommended completion sequence

1. Review the scope and checks for draft PRs #30, #31, and #32. Keep them separate; do not merge the broad, unrelated try-on PR as a substitute for this pipeline.
2. Build the model image on Linux/AMD64 and run the worker on an authorized GPU with privately installed weights. Fix compatibility issues and keep the real-photo test consented and private.
3. Review the refreshed Terraform plan, costs, quota, private networking, and secret configuration. Apply only after explicit approval.
4. Deploy the worker privately, configure the app's worker endpoint/token, and complete a browser-to-model end-to-end test.
5. Complete restart recovery and measurement-accuracy validation before treating the service as production-ready.
6. Coordinate the rigged-body contract separately if the goal includes garment deformation rather than static avatar display.

See [`../ml1/README.md`](../ml1/README.md) for the model setup, API contract, licensed-file rules, and local test commands.
