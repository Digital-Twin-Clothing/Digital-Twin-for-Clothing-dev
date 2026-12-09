# Defect log

Found in: dev `main` at `6a1d38d`. Version 1.0, 8 Dec 2026 (final outcomes after the re-test on QA `main` `7f0a41a` = dev `571bc34`).

DEF-01 to DEF-13 were found by **static review** (reading the code and documents)
before test execution. DEF-14 to DEF-16 were found during execution.

Outcome values (8 Dec): **Verified fixed** (re-tested or reviewed on the fixed build; issue closed with a comment), **Partly fixed, rest deferred**, **Not fixed, deferred** (issue kept open with the `deferred` label; deferral agreed through the approval of the QA results pull request).

Status values when found:
- **Confirmed (test):** a test case reproduced it.
- **Confirmed (code):** it is visible directly in the code or documents.
- **Suspected:** not yet reproduced.

All 16 were filed as issues on the dev repository on 7 Dec 2026, labelled `qa` and by severity. The **Issue** column links each one. Each defect is closed on its issue, with a comment, only after QA has re-tested it.

| ID | Issue | Title | Severity | Type | Found (status) | Confirmed by | Outcome (8 Dec) | Re-test evidence |
|---|---|---|---|---|---|---|---|---|
| DEF-01 | [dev#39](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/39) | Deleting an account leaves the user's body measurements behind | High | Privacy | **Confirmed (test)** | QA-PRV-03 | **Verified fixed** | QA-PRV-03 Pass (Run 3) |
| DEF-02 | [dev#40](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/40) | The avatar worker keeps photos of failed builds, and account deletion never reaches the worker | Medium | Privacy | Suspected | QA-ML-02 plus inspection | **Partly fixed, rest deferred** | Code review: photos are now deleted after failed builds too; `body.glb`/`body.json` still kept, and account deletion still does not reach the worker |
| DEF-03 | [dev#41](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/41) | The avatar worker logs body-shape values and contains one person's hard-coded measurements | Medium | Privacy | Confirmed (code) | Code review | **Not fixed, deferred** | Code review: `ml1/fuse_views.py` still has the hard-coded values and prints `Beta_list` |
| DEF-04 | [dev#42](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/42) | Every avatar build request uses a new idempotency key, so retries can start duplicate GPU jobs | Medium | Reliability, cost | Suspected | Integration test with ML1 | **Verified fixed** | Code review and new unit test `test_idempotency_key.py` (pass); key now derived from the avatar and photos |
| DEF-05 | [dev#43](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/43) | The reported 95% test coverage leaves out security-critical files | Low | Test process | Confirmed (code) | Code review | **Verified fixed** | Coverage list now includes the security files; 90.37% lines (Run 3) |
| DEF-06 | [dev#44](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/44) | README describes infrastructure that is not on `main` | Low | Documentation | Confirmed (code) | Code review | **Verified fixed** | README review (Run 3) |
| DEF-07 | [dev#45](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/45) | README says Node 20.9; the project requires Node 22 | Low | Documentation | Confirmed (code) | Code review | **Verified fixed** | README now says Node 22 |
| DEF-08 | [dev#46](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/46) | README links a missing image and describes a banner that is hidden | Low | Documentation | Confirmed (code) | Code review | **Verified fixed** | README review: missing image removed, banner text corrected |
| DEF-09 | [dev#47](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/47) | Sign-up reveals whether an email already has an account | Low | Security | **Confirmed (test)** | QA-ACC-06 | **Verified fixed** | QA-ACC-06 Pass (Run 3) |
| DEF-10 | [dev#48](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/48) | Unused code paths and an unused, billed data VM | Low | Maintainability, cost | Confirmed (code) | Code review | **Partly fixed, rest deferred** | Unused routes and `twin-worker.ts` removed; the data VM is infrastructure, not visible in code: shutdown not confirmed |
| DEF-11 | [dev#49](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/49) | Fit verification script is not run by the pipeline | Low | Test process | Confirmed (code) | Code review | **Verified fixed** | `app.yml` runs `run_verification.py`; QA ran it: PASS |
| DEF-12 | [dev#50](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/50) | Worker settings that are documented or set but ignored | Low | Configuration | Confirmed (code) | Code review | **Verified fixed** | Code review: `ML1_WARM_MODELS` is read; `ML1_NUM_WORKERS` removed |
| DEF-13 | [dev#51](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/51) | Greeting text has a double space | Low | Cosmetic | Confirmed (code) | Code review | **Verified fixed** | `GREETING = "Hello again, World"` |
| DEF-14 | [dev#52](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/52) | After sign-in, the user is not returned to the page they asked for | Low | Usability | **Confirmed (test)** | QA-SEC-01 | **Verified fixed** | QA-SEC-01 Pass (Run 3) |
| DEF-15 | [dev#53](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/53) | Users are told to add their measurements, but the form to do so is hidden | Medium | Functional | **Confirmed (test)** | QA-SHP-03, QA-SHP-04 | **Verified fixed** | QA-PRF-01 and QA-PRF-03 Pass, through the form (Run 3) |
| DEF-16 | [dev#54](https://github.com/Digital-Twin-Clothing/digital-twin-for-clothing-dev/issues/54) | Production build warns that the whole project is packed into the server | Low | Build | **Confirmed (test)** | Build log | **Verified fixed** | Production build: 0 warnings (Run 3) |
**Progress:** DEF-01 was sent to the developers for a fix on 7 Dec 2026. The developers merged fixes in dev commits `8110afc` and `b8c907e` (7 Dec) and dev PR #56 (8 Dec). QA promoted dev `571bc34` to QA on 8 Dec (QA PR #5) and re-tested it (Run 3). Result: 13 verified fixed, 2 partly fixed, 1 not fixed; no High or Critical defect is open.

One more risk is not a defect, but is recorded for the team:
- **R-01:** The shop loads product data and photos live from a real brand's online store (`aimeleondore.com`, `src/lib/shop.ts`). The shop breaks if that store changes or blocks requests. Using a real brand's products and photos may also need permission before any public or production release.

---

## DEF-01: Deleting an account leaves the user's body measurements behind
- **Severity:** High. Personal data stays after the user asked for it to be deleted, and the confirmation dialog promises "all data".
- **Where:**
  - `src/app/api/account/route.ts` deletes the `AvatarPhotos` record, the photos, the avatar mesh and the `User` record.
  - It does not delete the `BodyProfile` record (chest, waist, hips, body type) that `src/app/api/measurements/route.ts:22` saves under the user's id.
- **Steps to reproduce:**
  1. Sign in and save measurements on `/profile`.
  2. Click "Delete my account & all data" and confirm.
  3. Look in the database (locally, `.local-data/datastore.json`) for kind `BodyProfile` with the user's id.
- **Expected:** No `BodyProfile` record for that user.
- **Actual (QA-PRV-03, 3 Dec):** The `User` and `AvatarPhotos` records, the photos, the 3D avatar and the fitted garments were deleted. The `BodyProfile` record stayed:
  `BodyProfile::86361ee2-…  {"chestCm": 100, "waistCm": 85, "hipCm": 98, "bodyType": "male"}`.
  Evidence: `evidence/logs/QA-PRV-03-leftovers.txt`.
- **Note:** In this build the measurements form is hidden (DEF-15), so new users can only create a `BodyProfile` through the API. Records saved while the form was visible are still affected, and so is any future build that shows the form again.
- **Suggested fix:** Delete `db.key(["BodyProfile", userId])` in the account `DELETE` handler, and add a unit test for the account route.

## DEF-02: The avatar worker keeps photos of failed builds, and account deletion never reaches the worker
- **Severity:** Medium.
- **Where:**
  - `ml1/api.py` (around line 68) deletes the four photos from the job folder only when a build **succeeds**. When a build fails, the photos stay on the worker's disk with no time limit.
  - `body.glb` and `body.json` are never deleted.
  - Neither `/api/account` nor `/api/avatar-photos` `DELETE` tells the worker to delete a user's jobs, and the worker has no delete endpoint.
- **Expected:** A user's photos and body model are removed from every system when they delete their data.
- **Suggested fix:** Delete the photos in a `finally` block, add a retention period or a `DELETE /twins/{job_id}` endpoint, and call it on deletion.

## DEF-03: The avatar worker logs body-shape values and contains one person's hard-coded measurements
- **Severity:** Medium.
- **Where:** `ml1/fuse_views.py` on `main`:
  - It prints `Beta_list` (a numeric description of the person's body shape) to the worker logs.
  - It still contains hard-coded values `USER_HEIGHT_M = 1.753`, `USER_WAIST_CM = 86.4` and `USER_HIPS_CM = 92.0`.
- **Note:** Already fixed on the unmerged branch `ml1-avatar-pipeline` (commit `72c6363`, dev PR 32). Merging PR 32 should close this.

## DEF-04: Every avatar build request uses a new idempotency key, so retries can start duplicate GPU jobs
- **Severity:** Medium.
- **Where:** `tryon-service/backend_tryon/api_router.py`, `submit_ml1_build`.
  - The code sends `Idempotency-Key: uuid.uuid4()`, a new key every time. The comment above it says sending the same key again returns the same job, but the same key is never sent.
  - A timeout (30 s) followed by a retry therefore queues a second GPU job.
- **Suggested fix:** Use a stable key per avatar and photo batch, for example a `uuid5` of the avatar id and the batch id.

## DEF-05: The reported 95% test coverage leaves out security-critical files
- **Severity:** Low (test process).
- **Where:** `vitest.config.ts` measures coverage only for a hand-picked list of files.
  - The list still names `src/middleware.ts`, which no longer exists (renamed to `src/proxy.ts`), so the route guard is not measured.
  - The try-on proxy (`src/app/api/tryon/[...path]/route.ts`), account deletion (`src/app/api/account/route.ts`), photo download (`src/app/api/avatar-photos/[slot]/route.ts`) and `src/lib/tryon.ts` are not in the list.
- **Suggested fix:** Measure all of `src/**` and exclude only what is deliberately untested, then report the real figure.

## DEF-06: README describes infrastructure that is not on `main`
- **Severity:** Low.
- **Where:** `README.md`:
  - It describes an `infra/modules/twin_worker` Terraform module (an L4 GPU, `g2-standard-4`) and three firewall rules.
  - The module exists only in open PR 31, the network module has two firewall rules, and the worker VM in use was created by hand (a V100, per `ml1/README.md`).
  - The README says the worker must be restarted by hand, while `ml1/README.md` describes a self-update timer.

## DEF-07: README says Node 20.9; the project requires Node 22
- **Severity:** Low.
- **Where:** `README.md` ("Node 20.9 or newer") against `package.json`, which declares `"engines": { "node": ">=22" }`. CI uses Node 22.

## DEF-08: README links a missing image and describes a banner that is hidden
- **Severity:** Low.
- **Where:**
  - `README.md` shows `docs/evidence/iam-prod.png`, which is not in the repository on any branch.
  - The README describes the "Hello World" banner on the live page, but `src/app/page.tsx` has had it commented out since commit `a5f783f`.

## DEF-09: Sign-up reveals whether an email already has an account
- **Severity:** Low.
- **Where:** `src/app/api/auth/signup/route.ts` returns "User already exists" for a verified email. Sign-in deliberately hides this ("Invalid email or password"), so the two pages are inconsistent.
- **Actual (QA-ACC-06):** `POST /api/auth/signup` with a verified email → `400 {"error":"User already exists"}`.
- **Suggested fix:** Show the same "Check your email" screen in both cases, and email the existing user instead. Or record this as an accepted risk.

## DEF-10: Unused code paths and an unused, billed data VM
- **Severity:** Low.
- **Where:**
  - `/api/avatar-photos/process`, `/api/avatar-photos/status`, `/api/avatar/model`, `/api/avatar-model` and `src/lib/twin-worker.ts` are not called by any page. The handoff document still describes them as the current flow.
  - The data VM (Postgres, RabbitMQ, Redis) is not used by the app, which uses Firestore, but it runs and costs money.
- **Suggested fix:** Remove them, or document them as planned work.

## DEF-11: Fit verification script is not run by the pipeline
- **Severity:** Low.
- **Where:** `tryon-service/tests/run_verification.py` (fit scoring, FR-20 to FR-22) is not named `test_*.py`, so the pipeline's `pytest` run skips it. Its `verification_report.json` is committed, not generated.

## DEF-12: Worker settings that are documented or set but ignored
- **Severity:** Low.
- **Where:**
  - `ML1_WARM_MODELS` is documented in `ml1/README.md` but never read by the code.
  - `ML1_NUM_WORKERS` is set, but the CameraHMR patch hard-codes `num_workers=0`.

## DEF-13: Greeting text has a double space
- **Severity:** Low (cosmetic; the banner is currently hidden).
- **Where:** `src/lib/build-info.ts`: `GREETING = "Hello again,  World"`.

## DEF-14: After sign-in, the user is not returned to the page they asked for
- **Severity:** Low (usability).
- **Where:** The route guard (`src/proxy.ts`) sends a signed-out user to `/login?callbackUrl=<page>`, but `src/app/login/page.tsx:51` always calls `router.push("/")` and ignores `callbackUrl`.
- **Steps to reproduce:**
  1. Sign out.
  2. Open `/profile`. You are sent to `/login?callbackUrl=%2Fprofile`.
  3. Sign in.
- **Expected:** You land on `/profile`.
- **Actual (QA-SEC-01):** You land on `/`.
- **Suggested fix:** Read `callbackUrl` from the query string. Only allow paths on the same site that start with `/`, to avoid an open redirect. Push to it after sign-in.

## DEF-15: Users are told to add their measurements, but the form to do so is hidden
- **Severity:** Medium (functional).
- **Where:**
  - The measurements form on `/profile` is commented out ("hidden for now", `src/app/profile/page.tsx:80`).
  - Two places still send users there:
    - the "Add your measurements" link on product pages (`src/app/shop/[id]/ProductDetail.tsx:41`);
    - the "Edit" link next to "Based on your chest …", which goes to `/profile#measurements`.
  - The try-on wardrobe also says "Add your measurements to see how this size fits" (`src/components/tryon/Wardrobe.tsx:172`).
- **Steps to reproduce:**
  1. Sign in as a user without a GPU-built avatar.
  2. Open any product.
  3. Click "Add your measurements".
- **Expected:** A place to enter chest, waist and hips.
- **Actual (QA-SHP-04):** The profile page has no measurements section (`#measurements` does not exist). The user cannot get a size recommendation unless their avatar was built by the GPU worker.
- **Suggested fix:** Show the form again, or remove these prompts and links until it returns.

## DEF-16: Production build warns that the whole project is packed into the server
- **Severity:** Low (build and deploy).
- **Where:** `npm run build` warns twice: "Dynamic filesystem access causes tracing of the whole project". The cause is the local-storage fallback in `src/lib/storage.ts:39`, which reads a path built at run time. Next.js then copies all source files, including `public/`, into the server bundle, making the image larger.
- **Evidence:** `evidence/logs/05-next-build.log`.
- **Suggested fix:** Keep the local fallback out of the production bundle, for example with `outputFileTracingExcludes` in `next.config.ts`, or by moving the local-storage code behind a check the bundler can see.
