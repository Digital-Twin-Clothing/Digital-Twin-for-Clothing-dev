# Requirements traceability matrix

Build: dev `main` at `6a1d38d`. Version 1.0, 8 Dec 2026 (latest results: Run 1 on 3 Dec, Run 2 on 7 Dec and Run 3 on 8 Dec on QA `main` `7f0a41a`, see [test-execution-log.md](test-execution-log.md)).

**How to read this matrix:**
- **Feature:** each `F-nn` is one user-visible feature, found in the code.
- **Dev IDs:** the dev team's existing requirement or test IDs found in the code. "None" means the code has no ID for that feature.
- **Unit tests (dev):** the automated tests that already cover the feature.
- **QA system tests:** the end-to-end tests in [test-cases.md](test-cases.md).
- **Result:** filled in after execution: Pass, Fail (with `DEF-nn`), Blocked, or Not run.

## Forward traceability (feature → tests)

| Feature | Description | Dev IDs | Unit tests (dev) | QA system tests | Result |
|---|---|---|---|---|---|
| F-01 | Sign up with name, email and password; verification email; account usable only after verifying | S1-UT-01 to 05, S2-RT-01 | `signup-route.test.ts`, `users.test.ts` (tokens hashed, single-use, 24 h expiry) | QA-ACC-01 to 06 | Pass (QA-ACC-01 to 06) |
| F-02 | Sign in and sign out with email and password; sessions | S1-UT-06 to 08 | `auth.test.ts` | QA-ACC-07 to 10 | Pass (QA-ACC-07 to 10) |
| F-03 | Sign in with Google | S2-GO-01 to 05 | `auth.test.ts` | Not run locally (see test plan, section 5) | Not run (needs Google OAuth for the QA address) |
| F-04 | Protected pages (`/dashboard`, `/profile`, `/create-avatar`) need sign-in; signed-in users skip `/login` and `/signup` | S1-UT-09, S1-SEC-01 | `middleware.test.ts` | QA-SEC-01, QA-SEC-02 | Pass (QA-SEC-01 fixed, DEF-14 verified 8 Dec; QA-SEC-02 Pass) |
| F-05 | Height entry in cm or feet and inches, 100 to 250 cm | S2-HT-01 to 03 | `create-avatar.test.tsx`, `height.test.ts` | QA-AV-01 to 03 | Pass |
| F-06 | Upload four photos (front, back, left, right): JPG, PNG or WebP, up to 10 MB each | S1-UT-10 to 12, S2-HT-04 | `create-avatar.test.tsx`, `avatar-photos-route.test.ts` | QA-AV-04 to 08 | Pass |
| F-07 | Build the 3D body (digital twin) from the photos and height on the GPU worker | None | `ml1/tests/test_api.py`, `ml1/tests/test_measurement_geometry.py`, `tryon-service/tests/test_reconstruct_restart.py` | QA-ML-01 to 05 | Pass (QA-ML-01 to 05, Run 2 on a Colab T4 GPU, 7 Dec) |
| F-08 | Show avatar build progress and elapsed time; show errors | None | `avatar-build.test.ts` | QA-AV-09, QA-AV-10 | Pass (with stand-in body) |
| F-09 | Save body measurements (chest, waist, hips, body type) on the profile | None | `measurements.test.ts` | QA-PRF-01 to 03 | Pass (form restored, DEF-15 verified 8 Dec; QA-PRF-01 to 03) |
| F-10 | Shop: product list and product pages | None | `shop-replicas.test.ts`, `tryon-integration.test.ts` | QA-SHP-01, QA-SHP-02 | Pass |
| F-11 | Size recommendation from body measurements and the garment size chart | None | `fit.test.ts`, `garment-chart.test.ts`, `classify.test.ts` | QA-SHP-03, QA-SHP-04 | Pass (DEF-15 fixed) |
| F-12 | 3D try-on of catalog garments on a preset or personal avatar | FR-15 to FR-19 | `tryon-integration.test.ts`, `garment.test.ts`, `human.test.ts`, `replicas.test.ts`, `try-on-export.test.ts`, `mannequin.test.ts` | QA-TRY-01 to 03 | Partial: engine passes, browser view blocked (needs GPU-built body) |
| F-13 | Fit assessment and fit heat map for a garment on an avatar | FR-20, FR-21, FR-22 | `tryon-service/tests/run_verification.py` (not run in CI) | QA-TRY-04 | Partial: engine passes, browser view blocked; fit verification now runs in CI (DEF-11) |
| F-14 | Shopping bag: add, change quantity, remove, subtotal | None | `cart.test.ts` | QA-CRT-01, QA-CRT-02 | Pass (including the new Checkout link, 8 Dec) |
| F-15 | Delete my photos and 3D avatar | None | `avatar-photos-route.test.ts` (DELETE) | QA-PRV-01 | Pass |
| F-16 | Delete my account and all my data | None | `account-route.test.ts` (added with the DEF-01 fix) | QA-PRV-02, QA-PRV-03 | Pass (QA-PRV-03 fixed, DEF-01 verified 8 Dec; QA-PRV-02 Pass) |
| F-17 | Privacy of personal data: photos, avatar and fits visible only to their owner | S1-SEC-01 (partly) | `tryon-integration.test.ts` (proxy), `avatar-model.test.ts` | QA-SEC-03 to 07 | Pass (QA-SEC-03 to 07) |
| F-18 | Health endpoint reports status, commit and environment | None | `health-route.test.ts`, `hello-world-banner.test.tsx` | QA-SMK-01 | Pass |
| F-19 | Landing page and navigation | None | None | QA-SMK-02, QA-SMK-03 | Pass |

## Backward traceability (dev IDs → feature)

Every dev ID found in the repository is linked to a feature, so none is left untested.

| Dev ID | Where it appears | Feature |
|---|---|---|
| S1-UT-01 to S1-UT-05 | `tests/unit/signup-route.test.ts` | F-01 |
| S1-UT-06 to S1-UT-08 | `tests/unit/auth.test.ts` | F-02 |
| S1-UT-09, S1-SEC-01 | `tests/unit/middleware.test.ts` | F-04 |
| S1-UT-10 to S1-UT-12 | `tests/unit/create-avatar.test.tsx` | F-06 |
| S2-HT-01, S2-HT-02 | `tests/unit/create-avatar.test.tsx` | F-05 |
| S2-HT-03 | `tests/unit/height.test.ts` | F-05 |
| S2-HT-04 | `tests/unit/avatar-photos-route.test.ts` | F-06 |
| S2-GO-01 to S2-GO-05 | `tests/unit/auth.test.ts` | F-03 |
| S2-RT-01 | `tests/unit/users.test.ts` | F-01 |
| FR-15 to FR-22 | `tryon-service/backend_tryon/api_router.py` | F-12, F-13 |
| FR-20 to FR-22 | `tryon-service/backend_tryon/fit_scorer.py` | F-13 |

## Gaps found while building the matrix

1. **F-16 (delete account) has no unit test**, and it leaves the user's body measurements behind (`DEF-01`, confirmed by QA-PRV-03).
2. **The 95% coverage figure covers only a hand-picked list of files** in `vitest.config.ts`. The try-on proxy (privacy checks), account deletion, photo download and the route guard (`src/proxy.ts`; the list still names the old `src/middleware.ts`) are not counted (see `DEF-05`).
3. **`tryon-service/tests/run_verification.py`** (fit scoring, F-13) is not run by the dev pipeline, which runs only `pytest`.

**Status of these gaps on 8 Dec (dev `571bc34`):** 1 resolved (account route unit test added, DEF-01 fixed); 2 resolved (the coverage list now includes the proxy, account, photo and try-on files; 90.4% lines); 3 resolved (the dev pipeline runs `run_verification.py`).
