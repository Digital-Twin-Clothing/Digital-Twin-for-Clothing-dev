# Test execution log

Version 1.0, 8 Dec 2026. Run 1 (3 Dec, dev `6a1d38d`) covers every case except the GPU worker; Run 2 (7 Dec) covers the GPU worker, QA-ML-01 to 05; Run 3 (8 Dec, QA `main` `7f0a41a` = dev `571bc34`) re-tests every case on the fixed build. The final result of each case is the Run 3 table at the end; earlier runs are kept unchanged above it.

| Field | Value |
|---|---|
| Build | dev `main` at `6a1d38d` (exact copy made with `git archive`) |
| Runs | Run 1: 3 Dec 2026. Run 2: 7 Dec 2026 (GPU worker, see [Run 2](#run-2-7-dec-2026-gpu-worker-on-google-colab)). Run 3: 8 Dec 2026 (fixed build, see [Run 3](#run-3-8-dec-2026-re-test-of-the-fixed-build)) |
| Tester | Basanta (QA), with scripted browser checks |
| Environment (Run 1) | Isolated Linux test machine: Node 22.23, Python 3.11.18, Chromium (Playwright). Web app `npm run dev` on port 3000; try-on service `uvicorn` on port 8000; local stand-ins for the database, file storage and email (see [test-plan.md](test-plan.md), section 7). No GPU worker. |
| Test data (Run 1) | Generated accounts `qa.<name>.<time>@example.test`; synthetic test photos (drawn figures, no real people) |
| Evidence | `evidence/screens/` (screenshots), `evidence/logs/` (tool output, `results.json`), `evidence/scripts/` (browser scripts used) |

**Result values:**
- **Pass:** behaves as expected.
- **Fail:** does not behave as expected; a defect is raised.
- **Partial:** the part that can run here passes, the rest is blocked.
- **Not run:** blocked by the environment.
- **Not applicable:** the feature is switched off in this build.

## Automated checks on the build

| Check | Result | Details |
|---|---|---|
| Typecheck (`npm run typecheck`) | Pass | No errors (`evidence/logs/01-typecheck.log`) |
| Unit tests (`npm test`) | Pass | 25 files, 185 tests passed; coverage 95.27% lines (of the listed files only, see DEF-05) (`02-vitest.log`) |
| ML1 worker tests (`pytest ml1/tests`), Python 3.11 | Pass | 20 passed, 1 skipped (geometry check needs the GPU libraries) (`03-pytest-ml1.log`) |
| Try-on service tests (`pytest tryon-service/tests`), Python 3.11 | Pass | 4 passed (`04-pytest-tryon.log`) |
| Production build (`npm run build`) | Pass, 2 warnings | Build succeeds; warning about whole-project file tracing from `src/lib/storage.ts` (DEF-16) (`05-next-build.log`) |
| Docker image builds | Not run | The test machine was refused by Docker Hub (429 Too Many Requests) and npm could not reach its registry from inside the build. This is an environment limit, not an app defect; dev's pipeline builds both images on every deploy (`06-docker-web.log`, `07-docker-tryon.log`) |

## Totals (final, after Run 3)

| Priority | Pass | Partial | Fail | Not run | Not applicable | Total |
|---|---|---|---|---|---|---|
| High | 31 | 1 | 0 | 0 | 0 | 32 |
| Medium | 11 | 3 | 0 | 0 | 0 | 14 |
| Low | 5 | 0 | 0 | 0 | 0 | 5 |
| **All** | **47** | **4** | **0** | **0** | **0** | **51** |

After Run 1: 39 Pass, 4 Partial, 2 Fail, 5 Not run, 1 Not applicable. After Run 2: 44 Pass, 4 Partial, 2 Fail, 0 Not run, 1 Not applicable.

## Results by test case (Run 1, with Run 2 for QA-ML)

| ID | Title | Pri | Result | Actual result |
|---|---|---|---|---|
| QA-SMK-01 | Health endpoint reports ok, commit and environment | H | **Pass** | GET /api/health → 200 {"status":"ok","commit":"local","environment":"local"}, header cache-control: no-store. Try-on service health through the app (/api/tryon/health) → {"status":"ok"}. |
| QA-SMK-02 | Landing page loads without errors | H | **Pass** | landing page rendered (1842 characters of text); console errors: 0 |
| QA-SMK-03 | Navigation links work on desktop and a phone-sized window | M | **Pass** | links on the landing page: / 200, /try-on 200, /shop 200, /cart 200, /login 200, /signup 200, /create-avatar 200, /try-on?item=softwear-smartshirttop&size=M 200, /try-on?item=softwear-soccertee 200, /try-on?item=softwear-woolvesttop 200, /try-on?item=softwear-regenttrenchcoat 200, /try-on?item=softwear-atldress 200, /profile 200; phone width 390 px: horizontal overflow 0px, visible links / /login /signup /create-avatar /try-on /try-on?item=softwear-smartshirttop&size=M /shop /try-on?item=softwear-soccertee /try-on?item=softwear-woolvesttop /try-on?item=softwear-regenttrenchcoat /try-on?item=softwear-atldress /profile. Layout checked by screenshot QA-SMK-03-phone.jpg |
| QA-ACC-01 | Sign up with valid details | H | **Pass** | Page: "Check your email" shown; link printed in terminal: true |
| QA-ACC-02 | Sign-up validation: missing fields, bad email, mismatched passwords | H | **Pass** | empty name → 400 {"error":"Missing required fields"}; "abc@" → 400 {"error":"Invalid email format"}; browser also flags "abc@" invalid: true; mismatch → "Passwords do not match" shown: true; no account created: true |
| QA-ACC-03 | Password length boundary: 7 and 8 characters | H | **Pass** | 7 chars → 400 {"error":"Password must be at least 8 characters long"}; 8 chars → 201, link printed: true. (Browser minLength=8 also blocks 7 in the form.) |
| QA-ACC-04 | Verify email with the link; the link works only once | H | **Pass** | 1st open → /login?verified=1 "Email verified. You can sign in now."; 2nd open → /login?verify_error=1 "That verification link is invalid or expired. Sign up again to get a new one." |
| QA-ACC-05 | Invalid or tampered verification link is rejected | M | **Pass** | token=abc → /login?verify_error=1; tampered link → /login?verify_error=1; account still unverified (sign-in still asks to verify): true |
| QA-ACC-06 | Sign up again with an existing email | M | **Pass** | verified email → 400 {"error":"User already exists"} (reveals the email is registered: see DEF-09); unverified email → 201, new link printed: true; occurrences of that email in the database: 4 |
| QA-ACC-07 | Sign-in blocked until the email is verified | H | **Pass** | Message: "Please verify your email first. Check your inbox for the link."; /dashboard then goes to /login?callbackUrl=%2Fdashboard |
| QA-ACC-08 | Sign in with correct details, then sign out | H | **Pass** | signed in → /dashboard, name shown: true; "Sign out" (top navigation) then /dashboard → /login?callbackUrl=%2Fdashboard |
| QA-ACC-09 | Wrong password and unknown email give the same message | H | **Pass** | wrong password → "Invalid email or password"; unknown email → "Invalid email or password" |
| QA-ACC-10 | Email is matched regardless of letter case and spaces | M | **Pass** | "  QA.TESTER1B.1796341251276@EXAMPLE.TEST  " → /dashboard |
| QA-SEC-01 | Protected pages redirect to sign-in when signed out | H | **Fail** | Redirect works: signed out, /dashboard, /profile and /create-avatar each go to /login?callbackUrl=<page>. But after signing in, the user lands on / instead of the page they asked for (/profile). Cause: src/app/login/page.tsx:51 always calls router.push("/") and ignores callbackUrl. DEF-14. |
| QA-SEC-02 | Signed-in users are sent away from /login and /signup | L | **Pass** | signed in: /login → /; /signup → / |
| QA-SEC-03 | Personal APIs refuse signed-out requests | H | **Pass** | GET /api/avatar-photos/front → 401; POST /api/avatar-photos → 401; DELETE /api/avatar-photos → 401; GET /api/avatar-reconstruct → 401; PUT /api/measurements → 401; DELETE /api/account → 401 |
| QA-SEC-04 | One user cannot see another user's avatar | H | **Pass** | A reads own avatar user_86361ee2… → 200; B reads A's avatar → 403 {"error":"Forbidden"}; signed out → 401 {"error":"Not signed in"}; B's avatar list contains A's: false |
| QA-SEC-05 | One user cannot see another user's fitted garments | H | **Pass** | A's fit file fitted_outputs/fit_user_86361ee2-f086-468b-bb2f-e413b668de8e_classic-pique-polo_M.glb → A 200; B 403; signed out 401. B runs a fit on A's avatar → 403 {"error":"Forbidden"} |
| QA-SEC-06 | Try-on proxy rejects path traversal and unknown paths | H | **Pass** | /api/tryon/static/catalog/../../server.py → 404 {"error":"Not found"}; /api/tryon/static/%2e%2e/server.py → 404 {"error":"Not found"}; /api/tryon/static/catalog/%2e%2e/%2e%2e/server.py → 404 {"error":"Not found"}; /api/tryon/static/secrets.txt → 400 {"error":"Invalid try-on path"}; /api/tryon/unknown → 404 {"error":"Not found"} |
| QA-SEC-07 | Passwords and verification tokens are not stored in plain text | H | **Pass** | plain password found in database: false; plain tokens found: 0 of 9 printed; bcrypt hashes present: true |
| QA-AV-01 | Height in cm: boundaries 99.9, 100, 250, 250.1 | H | **Pass** | 100 cm → submit enabled; 250 cm → submit enabled; 99.9 cm → submit disabled; 250.1 cm → submit disabled |
| QA-AV-02 | Height in feet and inches: conversion and limits | H | **Pass** | 5 ft 9 in → submit enabled; 5 ft 12 in → submit disabled; 3 ft 3 in → submit disabled; 8 ft 3 in → submit disabled; 5 ft (empty) in → submit enabled; inputs found: Height, feet / Height, inches |
| QA-AV-03 | Server rejects a bad height sent directly | M | **Pass** | heightCm=300 sent directly → 400 {"error":"Enter your height between 100 and 250 cm"} |
| QA-AV-04 | Upload four valid photos (JPG, PNG, WebP) | H | **Pass** | 4 uploads → statuses 200,200,200,200; files stored: [["back.jpg","front.jpg","left.webp","right.jpg"]]; record status "uploaded": true; page after submit: /create-avatar |
| QA-AV-05 | Wrong file type is refused | H | **Pass** | file picker accepts: image/jpeg,image/png,image/webp; PDF forced in → message "Please upload a JPG, PNG or WebP image" |
| QA-AV-06 | File size boundary: exactly 10 MB and 10 MB + 1 byte | H | **Pass** | page: 10,485,760 bytes → accepted ("1 of 4 added", no error); 10,485,761 bytes → refused, "Image size must be less than 10MB", still "1 of 4 added". Server: 10,485,760 bytes → 200 {"message":"Photo uploaded","avatar":null}; 10,485,761 bytes → 400 {"error":"front: image must be under 10MB"}. Screenshot QA-AV-06.jpg |
| QA-AV-07 | Submit stays disabled until all four photos and the height are given | H | **Pass** | 0 photos, no height: disabled; 1 photos: disabled; 2 photos: disabled; 3 photos: disabled; 4 photos: disabled; 4 photos, no height: disabled; 4 photos + 175 cm: enabled |
| QA-AV-08 | Replace a photo before submitting | M | **Pass** | photo added → "1 of 4"; × (Remove photo) → "0 of 4"; new photo chosen → "1 of 4" |
| QA-AV-09 | Build status is shown after submitting | M | **Pass** | After submitting, the build status is returned every 4 s and the profile shows it in plain words. Locally (no GPU worker) the status is "ready" with the note "A stand-in body scaled to your height, not built from your photos." Height 175 cm and estimated girths are shown. Screenshot QA-AV-09-profile.jpg |
| QA-AV-10 | Build status survives a page refresh | L | **Pass** | after refresh: 200 {"avatarId":"user_86361ee2-f086-468b-bb2f-e413b668de8e","avatarStatus":"ready","measurementsCm":{"height":175,"chest":103.5,"waist":88.7,"hi |
| QA-ML-01 | Worker health check and token check | H | **Pass** | Run 2 (7 Dec): GET /health → 200 {"ok":true}; POST /twins with no token → 401; with a wrong token → 401 |
| QA-ML-02 | Worker builds a body from four photos | H | **Pass** | Run 2 (7 Dec): POST /twins → 202 with a job ID; job status "done"; body.glb → 200 model/gltf-binary, 368 KB, GLB signature ok; body.json has a 22-joint skeleton starting at pelvis (22 names, parents, positions) and all 9 measurements |
| QA-ML-03 | Built body matches the given height | H | **Pass** | Run 2 (7 Dec): mesh height equals the height sent (off by +0.00 cm). The worker scales the body to the given height, so this confirms the scaling, not a height estimate. All 9 measurements are within wide adult ranges. Accuracy against a tape measure is not part of this case. |
| QA-ML-04 | Worker input validation: height, file type, size, idempotency key | M | **Pass** | Run 2 (7 Dec): height 99 → 422 and 251 → 422 "height_cm must be between 100 and 250"; a PDF → 422 and a PDF named .jpg → 422 "front photo must be JPEG, PNG or WebP"; 11 MB photo → 413 "front photo exceeds 10 MB"; no Idempotency-Key → 400 "Idempotency-Key is required"; key "abc" → 400 "Idempotency-Key must be a UUID"; same key and request → 202 with the same job ID; same key, different height → 409 |
| QA-ML-05 | Build time on the test GPU | L | **Pass** | Run 2 (7 Dec), observation on a Tesla T4 (15 GB): submit to done 18.3 s, 16.4 s, 15.3 s (worker time 17.8 s, 15.6 s, 15.1 s); peak GPU memory 7,215 MB |
| QA-PRF-01 | Save body measurements | H | **Pass** | Form is hidden in the UI on purpose (src/app/profile/page.tsx:80), so tested through the API: PUT chest 100 / waist 85 / hips 98 / male → 200 {"message":"Saved","measurements":{"chestCm":100,"waistCm":85,"hipCm":98,"bodyType":"male"}}; stored in BodyProfile: true |
| QA-PRF-02 | Measurement boundaries | M | **Pass** | API: chestCm=59.9 → 400 Chest must be between 60 and 180 cm; chestCm=60 → 200; chestCm=180 → 200; chestCm=180.1 → 400 Chest must be between 60 and 180 cm; waistCm=44.9 → 400 Waist must be between 45 and 170 cm; waistCm=45 → 200; waistCm=170 → 200; waistCm=170.1 → 400 Waist must be between 45 and 170 cm; hipCm=59.9 → 400 Hips must be between 60 and 180 cm; hipCm=60 → 200; hipCm=180 → 200; hipCm=180.1 → 400 Hips must be between 60 and 180 cm; chestCm=abc → 400 Chest must be between 60 and 180 cm; bodyType=other → 400 |
| QA-PRF-03 | Unlikely measurements show a warning | L | **Not applicable** | The warning is shown only in the measurements form, which is hidden in this build. The warning logic itself passes its dev unit tests (measurements.test.ts, measurementWarnings). |
| QA-SHP-01 | Shop list loads with products | H | **Pass** | "21 items" shown, 21 prices; images loaded 21/21; console errors: 0. Products come live from aimeleondore.com (run 2026-12-03T23:48Z) |
| QA-SHP-02 | Product page shows details and sizes | H | **Pass** | ALD / New Balance SONNY NY Logo Hoodie: price $190.00, images 5, description true, size buttons [XS S M L XL XXL], in stock: XS, S, M, L, XL, XXL / ALD / Porsche Performance Fleece Sweatpant: price $300.00, images 5, description true, size buttons [S M L XL], in stock: S, M, L, XL / ALD / Porsche Long-Sleeve Apex Tee: price $150.00, images 5, description true, size buttons [XL], in stock: XL |
| QA-SHP-03 | Size recommendation from saved measurements | H | **Pass** | Hoodie: chest 100 cm → M ("Based on your chest 39.4″ (100 cm)"), chest 120 cm → XXL. Sweatpant: waist 85/hips 98 → L; waist 100/hips 112 → no size, with the note "Your size is not available. Our largest is XL, and it will fit tight." Larger measurements gave equal or larger sizes. Observation: the "Edit" link next to the basis goes to /profile#measurements, which does not exist (DEF-15). |
| QA-SHP-04 | Size recommendation without measurements asks for them | M | **Pass** | User with no measurements: no size is invented; the page says "Add your measurements to see which size should fit you." Observation: the user has no way to add them, because the form is hidden (DEF-15). |
| QA-TRY-01 | Try on a garment on each preset avatar | H | **Partial** | Try-on engine (through the app's /api/tryon proxy) works on all three preset avatars: avatar_slim: fit 200, fitted 3D file 200 <model/gltf-binary, 430340 bytes>, garment points left inside body: 0; avatar_athletic: fit 200, fitted 3D file 200 <model/gltf-binary, 430340 bytes>, garment points left inside body: 0; avatar_plus: fit 200, fitted 3D file 200 <model/gltf-binary, 430340 bytes>, garment points left inside body: 0. Browser view not testable here: the try-on pages require a body built by the GPU worker and show "Your 3D body comes first" (screenshot tryon-page.jpg). Re-test the view after the GPU test. |
| QA-TRY-02 | Change garment size in the try-on view | M | **Partial** | Engine: shirt chest size grows with size: S 85.7 cm (too_tight), M 93.2 cm (too_tight), L 101.6 cm (too_tight), XL 110 cm (good). Browser view blocked as in QA-TRY-01. |
| QA-TRY-03 | Try-on works for a top and for a bottom | M | **Partial** | Engine: blazer → 200, scored regions chest/waist/shoulders; jeans → 200, scored regions waist/hips; points left inside body: 0/0. Placement on the body is visual and needs the browser view (blocked). |
| QA-TRY-04 | Fit heat map and fit result shown | M | **Partial** | Engine: plus avatar, polo S → score 0, chest too_tight, recommended XL; XL → score 79, chest loose; heat-map 3D file fitted_outputs/fit_avatar_plus_classic-pique-polo_S_heatmap.glb → 200 <model/gltf-binary, 479364 bytes>. Colours on screen need the browser view (blocked). |
| QA-CRT-01 | Add to bag, change quantity, remove | M | **Pass** | M added twice + L once → ["Size M $380.00 − 2","Size L $190.00 − 1"] (3 items, header 3); M quantity 2→0 with "−" → ["Size L $190.00 − 1"] (1 item, header 1); "Remove" on L → 0 lines |
| QA-CRT-02 | Bag subtotal and persistence after refresh | L | **Pass** | hoodie $190 + sweatpant $300 + tee $150 → subtotal $640.00 (3 items); after refresh → $640.00, same lines: true. Checkout is a placeholder ("Checkout is not connected yet"). |
| QA-PRV-01 | Delete photos and 3D avatar | H | **Pass** | "Delete photos & 3D avatar" removed the 4 photos, the AvatarPhotos record, the 3D avatar (.obj/.glb/.json) and the fitted garment file; the account still works. Only an empty local folder named with the user id is left (local storage only; Cloud Storage has no empty folders). Screenshot QA-PRV-01.jpg |
| QA-PRV-02 | Delete account: user can no longer sign in | H | **Pass** | after "Delete my account & all data": page /, /dashboard → /login?callbackUrl=%2Fdashboard; signing in again → "Invalid email or password" |
| QA-PRV-03 | Delete account: no personal data is left behind | H | **Fail** | DEF-01 confirmed. Before deletion the user had User, AvatarPhotos and BodyProfile records plus 15 files. After "Delete my account & all data", all files and the User and AvatarPhotos records are gone, but the BodyProfile record (chest 100, waist 85, hips 98, body type male) is still in the database. Evidence: QA-PRV-03-leftovers.txt |

## Run 2: 7 Dec 2026, GPU worker on Google Colab

| Field | Value |
|---|---|
| Build | Avatar worker (`ml1/`) from dev `main` at `6a1d38d`, on CameraHMR `65d11a0` with the team's patch `cameraHMR_ml1_changes.patch` |
| Date | 7 Dec 2026, 01:47 UTC |
| Tester | Basanta (QA) |
| Environment | Google Colab, Tesla T4 GPU (15 GB). Python 3.10, PyTorch 2.0.0 (CUDA 11.8) and detectron2 as pinned by `ml1/`, in a separate environment. Model files read from the team's dev bucket `digital-twin-clothing-dev-ml-assets` (read only). Worker started with `uvicorn api:app` and a token made for this session only. |
| Test data | Four full-body photos (front, back, left, right) and a height. The photos, the built bodies and the measured values were deleted with the runtime and are not kept in the evidence. |
| Tools | Notebook `evidence/scripts/qa-gpu-tests.ipynb`; test script `evidence/scripts/qa_ml_tests.py` (black-box HTTP tests against the worker) |
| Evidence | `evidence/logs/QA-ML-run2-2026-12-07.md` (the script's shareable summary: status codes, pass or fail, timings; no photos and no measurements) |

**Deviation:** on the first start the worker stopped with `ValueError: Key backend: 'module://matplotlib_inline.backend_inline' is not a valid value for backend`. Colab sets the `MPLBACKEND` variable for its own notebooks, and the worker inherited it. The worker was restarted with `MPLBACKEND=Agg`, and the notebook now sets it. This is a test-environment issue, not a product defect: the worker's own deployment does not set that variable.

| Case | Check | Expected | Actual | Result |
|---|---|---|---|---|
| QA-ML-01 | GET /health | 200 {"ok": true} | 200 {"ok":true} | Pass |
| QA-ML-01 | POST /twins with no token | 401 | 401 | Pass |
| QA-ML-01 | POST /twins with a wrong token | 401 | 401 | Pass |
| QA-ML-04 | Height 99 | 422 | 422 height_cm must be between 100 and 250 | Pass |
| QA-ML-04 | Height 251 | 422 | 422 height_cm must be between 100 and 250 | Pass |
| QA-ML-04 | A PDF instead of a photo | 422 | 422 front photo must be JPEG, PNG or WebP | Pass |
| QA-ML-04 | A PDF named .jpg (declared as JPEG) | 422 | 422 front photo must be JPEG, PNG or WebP | Pass |
| QA-ML-04 | An 11 MB photo | 413 | 413 front photo exceeds 10 MB | Pass |
| QA-ML-04 | No Idempotency-Key | 400 | 400 Idempotency-Key is required | Pass |
| QA-ML-04 | Idempotency-Key "abc" | 400 | 400 Idempotency-Key must be a UUID | Pass |
| QA-ML-02 | POST /twins with four photos | 202 with a job ID | 202 with a job ID | Pass |
| QA-ML-02 | Job finishes | Status done | Status done | Pass |
| QA-ML-02 | body.glb is served | 200 model/gltf-binary | 200 model/gltf-binary, 368 KB, GLB signature ok | Pass |
| QA-ML-02 | body.json has a 22-joint skeleton | 22 joints, starting at pelvis | 22 names, 22 parents, 22 positions | Pass |
| QA-ML-02 | body.json has the 9 measurements | 9 numbers | All present | Pass |
| QA-ML-04 | Same Idempotency-Key, same request | 202, same job ID | 202, same job ID | Pass |
| QA-ML-04 | Same Idempotency-Key, different height | 409 | 409 | Pass |
| QA-ML-03 | Mesh height matches the height sent | Within 1 cm | Off by +0.00 cm | Pass |
| QA-ML-03 | Measurements in plausible adult ranges | All within wide adult ranges | All plausible | Pass |
| QA-ML-05 | Build time on a Tesla T4 | Observation only | 18.3 s, 16.4 s, 15.3 s submit to done (worker 17.8 s, 15.6 s, 15.1 s); peak GPU memory 7,215 MB | Observed |

Not covered by Run 2: the browser view of 3D try-on (QA-TRY-01 to 04) needs the website connected to a running GPU worker, so those cases stay Partial.

## Run 3: 8 Dec 2026, re-test of the fixed build

| Field | Value |
|---|---|
| Build | QA `main` at `7f0a41a` (merge of QA PR #5), whose app code is identical to dev `main` `571bc34`. Checked with `git diff --stat` against dev, leaving out `README.md`, `.github` and `docs/qa`: no differences. |
| What changed since Run 1 | The developers' fixes for DEF-01 and DEF-04 to DEF-16, part of DEF-02 and DEF-10, and a new Checkout link (dev PR #57) |
| Date | 8 Dec 2026 |
| Tester | Basanta (QA), with scripted browser checks |
| Environment | As in Run 1: isolated Linux test machine, Node 22, Python 3.11, Chromium (Playwright), local stand-ins for the database, file storage and email. No GPU worker. |
| Scope | Regression rule of the test plan: the full automated suite, every system test case again (each fixed defect with its original case), and the smoke set |
| Evidence | `evidence/2026-12-08/` (logs, `results-run3.json`, screenshots, the scripts used) |

**Automated checks on `571bc34`**

| Check | Result | Details |
|---|---|---|
| QA checks pipeline on QA PR #5 | Pass | 3 of 3 jobs: web app (typecheck, unit tests, build), Python tests, container images built (not pushed). The image builds were "Not run" in Run 1. |
| Typecheck | Pass | `logs/01-typecheck.log` |
| Unit tests with coverage | Pass | 23 files, 174 tests passed. Coverage 90.37% of lines, now including the try-on proxy, account deletion, photo download and route guard (DEF-05). Tests for the removed unused routes were removed with them (DEF-10). `logs/02-vitest.log` |
| Avatar worker tests | Pass | 20 passed, 1 skipped (`logs/03-pytest-ml1.log`) |
| Try-on service tests | Pass | 6 passed, including the new idempotency key test (DEF-04) (`logs/04-pytest-tryon.log`) |
| Production build | Pass, **0 warnings** | DEF-16 resolved (`logs/05-next-build.log`) |
| Fit verification | Pass | `run_verification.py`: status PASS, 120 combinations; now also run by the dev pipeline (DEF-11) (`logs/08-fit-verification.log`) |

**How results were reviewed:** the browser scripts record their own verdict. Where a script still expected Run 1 behaviour (for example the old sign-up error) or could not read a value, the case was checked by hand and the reason is written in its row. `results-run3.json` keeps the scripts' raw output.

| ID | Title | Pri | Result | Actual result |
|---|---|---|---|---|
| QA-SMK-01 | Health endpoint reports ok, commit and environment | H | **Pass** | GET /api/health → 200 {"status":"ok","commit":"local","environment":"local"}, cache-control: no-store; /api/tryon/health → 200 {"status":"ok","service":"digital-twin-3d-tryon"} |
| QA-SMK-02 | Landing page loads without errors | H | **Pass** | landing page rendered (1850 characters of text); console errors: 0 |
| QA-SMK-03 | Navigation links work on desktop and a phone-sized window | M | **Pass** | links on the landing page: / 200, /try-on 200, /shop 200, /cart 200, /login 200, /signup 200, /create-avatar 307, /try-on?item=softwear-smartshirttop&size=M 200, /try-on?item=softwear-soccertee 200, /try-on?item=softwear-woolvesttop 200, /try-on?item=softwear-regenttrenchcoat 200, /try-on?item=softwear-atldress 200, /profile 307; phone width 390 px: horizontal overflow 0px |
| QA-ACC-01 | Sign up with valid details | H | **Pass** | Page: "Check your email" shown; link printed in terminal: true |
| QA-ACC-02 | Sign-up validation: missing fields, bad email, mismatched passwords | H | **Pass** | empty name → 400 {"error":"Missing required fields"}; "abc@" → 400 {"error":"Invalid email format"}; browser also flags "abc@" invalid: true; mismatch → "Passwords do not match" shown: true; no account created: true |
| QA-ACC-03 | Password length boundary: 7 and 8 characters | H | **Pass** | 7 chars → 400 {"error":"Password must be at least 8 characters long"}; 8 chars → 201, link printed: true. (Browser minLength=8 also blocks 7 in the form.) |
| QA-ACC-04 | Verify email with the link; the link works only once | H | **Pass** | 1st open → /login?verified=1 "Email verified. You can sign in now."; 2nd open → /login?verify_error=1 "That verification link is invalid or expired. Sign up again to get a new one." |
| QA-ACC-05 | Invalid or tampered verification link is rejected | M | **Pass** | token=abc → /login?verify_error=1; tampered link → /login?verify_error=1; account still unverified (sign-in still asks to verify): true |
| QA-ACC-06 | Sign up again with an existing email | M | **Pass** | Reviewed: the script expected the old error. Real sign-up answers are identical for an existing and a new email; the only difference is `devVerificationUrl`, which the app adds only on a local machine with no email service (`src/lib/email.ts`), never on a deployed site. Screen QA-ACC-06-existing.png. DEF-09 verified. |
| QA-ACC-07 | Sign-in blocked until the email is verified | H | **Pass** | Message: "Please verify your email first. Check your inbox for the link."; /dashboard then goes to /login?callbackUrl=%2Fdashboard |
| QA-ACC-08 | Sign in with correct details, then sign out | H | **Pass** | signed in → /dashboard, name shown: true; "Sign out" (top navigation) then /dashboard → /login?callbackUrl=%2Fdashboard |
| QA-ACC-09 | Wrong password and unknown email give the same message | H | **Pass** | wrong password → "Invalid email or password"; unknown email → "Invalid email or password" |
| QA-ACC-10 | Email is matched regardless of letter case and spaces | M | **Pass** | "  QA.TESTER1B.1796769848226@EXAMPLE.TEST  " → /dashboard |
| QA-SEC-01 | Protected pages redirect to sign-in when signed out | H | **Pass** | /dashboard → /login?callbackUrl=%2Fdashboard; /profile → /login?callbackUrl=%2Fprofile; /create-avatar → /login?callbackUrl=%2Fcreate-avatar; after sign-in from /login?callbackUrl=/profile → /profile |
| QA-SEC-02 | Signed-in users are sent away from /login and /signup | L | **Pass** | signed in: /login → /; /signup → / |
| QA-SEC-03 | Personal APIs refuse signed-out requests | H | **Pass** | GET /api/avatar-photos/front → 401; POST /api/avatar-photos → 401; DELETE /api/avatar-photos → 401; GET /api/avatar-reconstruct → 401; PUT /api/measurements → 401; DELETE /api/account → 401 |
| QA-SEC-04 | One user cannot see another user's avatar | H | **Pass** | A reads own avatar user_e493df77… → 200; B reads A's avatar → 403 {"error":"Forbidden"}; signed out → 401 {"error":"Not signed in"}; B's avatar list contains A's: false |
| QA-SEC-05 | One user cannot see another user's fitted garments | H | **Pass** | A's fit file fitted_outputs/fit_user_e493df77-3456-4ba7-85b0-fdc4037a0805_classic-pique-polo_M.glb → A 200; B 403; signed out 401. B runs a fit on A's avatar → 403 {"error":"Forbidden"} |
| QA-SEC-06 | Try-on proxy rejects path traversal and unknown paths | H | **Pass** | /api/tryon/static/catalog/../../server.py → 404 {"error":"Not found"}; /api/tryon/static/%2e%2e/server.py → 404 {"error":"Not found"}; /api/tryon/static/catalog/%2e%2e/%2e%2e/server.py → 404 {"error":"Not found"}; /api/tryon/static/secrets.txt → 400 {"error":"Invalid try-on path"}; /api/tryon/unknown → 404 {"error":"Not found"} |
| QA-SEC-07 | Passwords and verification tokens are not stored in plain text | H | **Pass** | plain password found in database: false; plain tokens found: 0 of 9 printed; bcrypt hashes present: true |
| QA-AV-01 | Height in cm: boundaries 99.9, 100, 250, 250.1 | H | **Pass** | 100 cm → submit enabled; 250 cm → submit enabled; 99.9 cm → submit disabled; 250.1 cm → submit disabled |
| QA-AV-02 | Height in feet and inches: conversion and limits | H | **Pass** | 5 ft 9 in → submit enabled; 5 ft 12 in → submit disabled; 3 ft 3 in → submit disabled; 8 ft 3 in → submit disabled; 5 ft (empty) in → submit enabled; inputs found: Height, feet / Height, inches |
| QA-AV-03 | Server rejects a bad height sent directly | M | **Pass** | heightCm=300 sent directly → 400 {"error":"Enter your height between 100 and 250 cm"} |
| QA-AV-04 | Upload four valid photos (JPG, PNG, WebP) | H | **Pass** | 4 uploads → statuses 200,200,200,200; files stored: [["back.png","front.jpg","left.webp","right.jpg"]]; record status "uploaded": true; page after submit: /create-avatar |
| QA-AV-05 | Wrong file type is refused | H | **Pass** | file picker accepts: image/jpeg,image/png,image/webp; PDF forced in → message "Please upload a JPG, PNG or WebP image" |
| QA-AV-06 | File size boundary: exactly 10 MB and 10 MB + 1 byte | H | **Pass** | page: 10,485,760 bytes → accepted ("1 of 4 added", no error); 10,485,761 bytes → refused, "Image size must be less than 10MB", still "1 of 4 added". Server: 10,485,760 bytes → 200 {"message":"Photo uploaded","avatar":null}; 10,485,761 bytes → 400 {"error":"front: image must be under 10MB"}. Screenshot QA-AV-06.png |
| QA-AV-07 | Submit stays disabled until all four photos and the height are given | H | **Pass** | 0 photos, no height: disabled; 1 photos: disabled; 2 photos: disabled; 3 photos: disabled; 4 photos: disabled; 4 photos, no height: disabled; 4 photos + 175 cm: enabled |
| QA-AV-08 | Replace a photo before submitting | M | **Pass** | photo added → "1 of 4"; × (Remove photo) → "0 of 4"; new photo chosen → "1 of 4" |
| QA-AV-09 | Build status is shown after submitting | M | **Pass** | Build status returned every 4 s; profile shows the status in plain words with the stand-in body (no GPU worker locally), as in Run 1. Screen QA-AV-09-profile.png |
| QA-AV-10 | Build status survives a page refresh | L | **Pass** | after refresh: 200 {"avatarId":"user_e493df77-3456-4ba7-85b0-fdc4037a0805","avatarStatus":"ready","measurementsCm":{"height":175,"chest":103.5,"waist":88.7,"hi |
| QA-ML-01 | Worker health check and token check | H | **Pass (Run 2)** | Not re-run on the GPU (see Run 2). The worker change in this build (photos deleted after failed builds too; `ML1_WARM_MODELS` read) is covered by the worker unit tests: 20 passed, 1 skipped. |
| QA-ML-02 | Worker builds a body from four photos | H | **Pass (Run 2)** | Not re-run on the GPU (see Run 2). The worker change in this build (photos deleted after failed builds too; `ML1_WARM_MODELS` read) is covered by the worker unit tests: 20 passed, 1 skipped. |
| QA-ML-03 | Built body matches the given height | H | **Pass (Run 2)** | Not re-run on the GPU (see Run 2). The worker change in this build (photos deleted after failed builds too; `ML1_WARM_MODELS` read) is covered by the worker unit tests: 20 passed, 1 skipped. |
| QA-ML-04 | Worker input validation: height, file type, size, idempotency key | M | **Pass (Run 2)** | Not re-run on the GPU (see Run 2). The worker change in this build (photos deleted after failed builds too; `ML1_WARM_MODELS` read) is covered by the worker unit tests: 20 passed, 1 skipped. |
| QA-ML-05 | Build time on the test GPU | L | **Pass (Run 2)** | Not re-run on the GPU (see Run 2). The worker change in this build (photos deleted after failed builds too; `ML1_WARM_MODELS` read) is covered by the worker unit tests: 20 passed, 1 skipped. |
| QA-PRF-01 | Save body measurements | H | **Pass** | "Add your measurements" link on a product page: /profile#measurements → /profile#measurements; form shown: true; saved 100/85/98 cm in the form → "Saved": true; BodyProfile: {"chestCm":100,"waistCm":85,"hipCm":98,"bodyType":null,"updatedAt":{"__isoDate":"2026-12-08T22:49:43.193Z"}}; after reload the chest field shows 39.4. DEF-15 re-test. |
| QA-PRF-02 | Measurement boundaries | M | **Pass** | chestCm=59.9 → 400 Chest must be between 60 and 180 cm; chestCm=60 → 200; chestCm=180 → 200; chestCm=180.1 → 400 Chest must be between 60 and 180 cm; waistCm=44.9 → 400 Waist must be between 45 and 170 cm; waistCm=45 → 200; waistCm=170 → 200; waistCm=170.1 → 400 Waist must be between 45 and 170 cm; hipCm=59.9 → 400 Hips must be between 60 and 180 cm; hipCm=60 → 200; hipCm=180 → 200; hipCm=180.1 → 400 Hips must be between 60 and 180 cm; chestCm=abc → 400 Chest must be between 60 and 180 cm; bodyType=other → 400 |
| QA-PRF-03 | Unlikely measurements show a warning | L | **Pass** | chest 70 / waist 100 / hips 98 cm → warning: "Your chest is much smaller than your waist. Measure around the fullest part of your chest." (saving still allowed) |
| QA-SHP-01 | Shop list loads with products | H | **Pass** | "20 items" shown, 20 prices; images loaded 20/20; console errors: 0. Products come live from aimeleondore.com (run 2026-12-08T22:45Z) |
| QA-SHP-02 | Product page shows details and sizes | H | **Pass** | Hoodie: $190.00, 5 images, description, sizes XS to XXL; sweatpant: $300.00, 5 images, description, sizes S to XL. The third product used in Run 1 (a tee) is no longer sold by the live store, so it could not be opened (risk R-01, not an app defect). |
| QA-SHP-03 | Size recommendation from saved measurements | H | **Pass** | Hoodie: chest 100 cm → M, 120 cm → XXL; sweatpant: waist 85 / hips 98 → L; waist 100 / hips 112 → no size, with the note "Your size is not available. Our largest is XL, and it will fit tight." (the script could not read that size label, so it printed undefined). |
| QA-SHP-04 | Size recommendation without measurements asks for them | M | **Pass** | user with no measurements: "Add your measurements to see which size should fit you. / XS / S / M" |
| QA-TRY-01 | Try on a garment on each preset avatar | H | **Partial** | Try-on engine (through the app's /api/tryon proxy) works on all three preset avatars: avatar_slim: fit 200, fitted 3D file 200 <model/gltf-binary, 430340 bytes>, garment points left inside body: 0; avatar_athletic: fit 200, fitted 3D file 200 <model/gltf-binary, 430340 bytes>, garment points left inside body: 0; avatar_plus: fit 200, fitted 3D file 200 <model/gltf-binary, 430340 bytes>, garment points left inside body: 0. Browser view not testable here: the try-on pages require a body built by the GPU worker and show "Your 3D body comes first" (screenshot tryon-page.png). Re-test the view after the GPU test. |
| QA-TRY-02 | Change garment size in the try-on view | M | **Partial** | Engine: shirt chest size grows with size: S 85.7 cm (too_tight), M 93.2 cm (too_tight), L 101.6 cm (too_tight), XL 110 cm (good). Browser view blocked as in QA-TRY-01. |
| QA-TRY-03 | Try-on works for a top and for a bottom | M | **Partial** | Engine: blazer → 200, scored regions chest/waist/shoulders; jeans → 200, scored regions waist/hips; points left inside body: 0/0. Placement on the body is visual and needs the browser view (blocked). |
| QA-TRY-04 | Fit heat map and fit result shown | M | **Partial** | Engine: plus avatar, polo S → score 0, chest too_tight, recommended XL; XL → score 79, chest loose; heat-map 3D file fitted_outputs/fit_avatar_plus_classic-pique-polo_S_heatmap.glb → 200 <model/gltf-binary, 479364 bytes>. Colours on screen need the browser view (blocked). |
| QA-CRT-01 | Add to bag, change quantity, remove | M | **Pass** | M added twice + L once → ["Size M $380.00 − 2","Size L $190.00 − 1"] (3 items, header 3); M quantity 2→0 with "−" → ["Size L $190.00 − 1"] (1 item, header 1); "Remove" on L → 0 lines |
| QA-CRT-02 | Bag subtotal and persistence after refresh | L | **Pass** | 2 products in the bag (/shop/ald-9531735212129, /shop/ald-9581530873953): Subtotal $1790.00; after refresh: Subtotal $1790.00. Checkout (new in dev PR #57): [{"text":"Checkout","href":"https://aimeleondore.com/products/ald-timberland-canvas-leather-barn-jacket","target":"_blank","rel":"noopener noreferrer"}]. It opens the selling shop in a new tab; this app charges nothing. |
| QA-PRV-01 | Delete photos and 3D avatar | H | **Pass** | Reviewed: the script counted the user's own `User` record, which must stay because the account is kept. After "Delete photos & 3D avatar": photos, `AvatarPhotos` record, 3D avatar and fitted garment deleted; only the `User` record and an empty local folder remain; account still works. |
| QA-PRV-02 | Delete account: user can no longer sign in | H | **Pass** | after "Delete my account & all data": page /, /dashboard → /login?callbackUrl=%2Fdashboard; signing in again → "Invalid email or password" |
| QA-PRV-03 | Delete account: no personal data is left behind | H | **Pass** | before deletion: records User User::qa.av.1796769874328@example.test, AvatarPhotos AvatarPhotos::e493df77-3456-4ba7-85b0-fdc4037a0805, BodyProfile BodyProfile::e493df77-3456-4ba7-85b0-fdc4037a0805; files 16. After deletion: records left none; files left .local-data/storage/avatars/e493df77-3456-4ba7-85b0-fdc4037a0805. Evidence: QA-PRV-03-leftovers.txt |
