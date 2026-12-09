# System test cases

Build: dev `main` at `6a1d38d`. Version 1.0, 8 Dec 2026. Executed 3 Dec 2026 (Run 1, dev `6a1d38d`), 7 Dec 2026 (Run 2, GPU worker: QA-ML-01 to 05) and 8 Dec 2026 (Run 3, QA `main` `7f0a41a` = dev `571bc34`, with the defect fixes). The Result column shows the latest result; full results in [test-execution-log.md](test-execution-log.md).
Environment: local QA environment (see [test-plan.md](test-plan.md), section 7).
The web app runs at `http://localhost:3000`.

**Priority:** H = must pass for go, M = should pass, L = nice to have.

**Notes from execution (3 Dec):** the code differs from three assumptions in these cases.
- **QA-PRF-01 to 03:** the measurements form is hidden in this build (`src/app/profile/page.tsx:80`). PRF-01 and PRF-02 were run against `PUT /api/measurements` instead of the form; PRF-03 is not applicable.
- **QA-TRY-01 to 04:** the browser try-on pages need a body built by the GPU worker; preset avatars cannot be chosen in the browser. The try-on engine was tested through the app's `/api/tryon/fit` proxy with the three preset avatars. The browser view is to be re-tested with the GPU worker.
- **QA-AV-05:** the actual message is "Please upload a JPG, PNG or WebP image".

**Notes from execution (8 Dec, Run 3):**
- **QA-PRF-01 to 03:** the measurements form is back on `/profile` (fix for DEF-15), so all three were run through the form; PRF-03 is now applicable.
- **QA-CRT-02:** Checkout changed in dev PR #57: it is now a link that opens the shop selling the item, in a new tab. Expected result extended below.

**To record a result:** fill in *Actual*, *Result* (Pass / Fail / Blocked / Not run),
*Date* and *Tester*. On a failure, add the defect ID (`DEF-nn`) and save a screenshot
in `docs/qa/evidence/`.

**API checks** use the browser's developer tools (Console tab), signed in as the
user named in the step. For example:

```js
await fetch("/api/avatar-photos/front").then(r => r.status)
```

## Summary

| ID | Title | Feature | Priority | Result |
|---|---|---|---|---|
| QA-SMK-01 | Health endpoint reports ok, commit and environment | F-18 | H | Pass |
| QA-SMK-02 | Landing page loads without errors | F-19 | H | Pass |
| QA-SMK-03 | Navigation links work on desktop and a phone-sized window | F-19 | M | Pass |
| QA-ACC-01 | Sign up with valid details | F-01 | H | Pass |
| QA-ACC-02 | Sign-up validation: missing fields, bad email, mismatched passwords | F-01 | H | Pass |
| QA-ACC-03 | Password length boundary: 7 and 8 characters | F-01 | H | Pass |
| QA-ACC-04 | Verify email with the link; the link works only once | F-01 | H | Pass |
| QA-ACC-05 | Invalid or tampered verification link is rejected | F-01 | M | Pass |
| QA-ACC-06 | Sign up again with an existing email | F-01 | M | Pass |
| QA-ACC-07 | Sign-in blocked until the email is verified | F-02 | H | Pass |
| QA-ACC-08 | Sign in with correct details, then sign out | F-02 | H | Pass |
| QA-ACC-09 | Wrong password and unknown email give the same message | F-02 | H | Pass |
| QA-ACC-10 | Email is matched regardless of letter case and spaces | F-02 | M | Pass |
| QA-SEC-01 | Protected pages redirect to sign-in when signed out | F-04 | H | Pass (Run 3; failed in Run 1, DEF-14) |
| QA-SEC-02 | Signed-in users are sent away from /login and /signup | F-04 | L | Pass |
| QA-SEC-03 | Personal APIs refuse signed-out requests | F-17 | H | Pass |
| QA-SEC-04 | One user cannot see another user's avatar | F-17 | H | Pass |
| QA-SEC-05 | One user cannot see another user's fitted garments | F-17 | H | Pass |
| QA-SEC-06 | Try-on proxy rejects path traversal and unknown paths | F-17 | H | Pass |
| QA-SEC-07 | Passwords and verification tokens are not stored in plain text | F-17 | H | Pass |
| QA-AV-01 | Height in cm: boundaries 99.9, 100, 250, 250.1 | F-05 | H | Pass |
| QA-AV-02 | Height in feet and inches: conversion and limits | F-05 | H | Pass |
| QA-AV-03 | Server rejects a bad height sent directly | F-05 | M | Pass |
| QA-AV-04 | Upload four valid photos (JPG, PNG, WebP) | F-06 | H | Pass |
| QA-AV-05 | Wrong file type is refused | F-06 | H | Pass |
| QA-AV-06 | File size boundary: exactly 10 MB and 10 MB + 1 byte | F-06 | H | Pass |
| QA-AV-07 | Submit stays disabled until all four photos and the height are given | F-06 | H | Pass |
| QA-AV-08 | Replace a photo before submitting | F-06 | M | Pass |
| QA-AV-09 | Build status is shown after submitting | F-08 | M | Pass |
| QA-AV-10 | Build status survives a page refresh | F-08 | L | Pass |
| QA-ML-01 | Worker health check and token check | F-07 | H | Pass |
| QA-ML-02 | Worker builds a body from four photos | F-07 | H | Pass |
| QA-ML-03 | Built body matches the given height | F-07 | H | Pass |
| QA-ML-04 | Worker input validation: height, file type, size, idempotency key | F-07 | M | Pass |
| QA-ML-05 | Build time on the test GPU | F-07 | L | Pass |
| QA-PRF-01 | Save body measurements | F-09 | H | Pass |
| QA-PRF-02 | Measurement boundaries | F-09 | M | Pass |
| QA-PRF-03 | Unlikely measurements show a warning | F-09 | L | Pass (Run 3; not applicable in Run 1) |
| QA-SHP-01 | Shop list loads with products | F-10 | H | Pass |
| QA-SHP-02 | Product page shows details and sizes | F-10 | H | Pass |
| QA-SHP-03 | Size recommendation from saved measurements | F-11 | H | Pass |
| QA-SHP-04 | Size recommendation without measurements asks for them | F-11 | M | Pass |
| QA-TRY-01 | Try on a garment on each preset avatar | F-12 | H | Partial |
| QA-TRY-02 | Change garment size in the try-on view | F-12 | M | Partial |
| QA-TRY-03 | Try-on works for a top and for a bottom | F-12 | M | Partial |
| QA-TRY-04 | Fit heat map and fit result shown | F-13 | M | Partial |
| QA-CRT-01 | Add to bag, change quantity, remove | F-14 | M | Pass |
| QA-CRT-02 | Bag subtotal and persistence after refresh | F-14 | L | Pass |
| QA-PRV-01 | Delete photos and 3D avatar | F-15 | H | Pass |
| QA-PRV-02 | Delete account: user can no longer sign in | F-16 | H | Pass |
| QA-PRV-03 | Delete account: no personal data is left behind | F-16 | H | Pass (Run 3; failed in Run 1, DEF-01) |

**Total:** 51 test cases (32 High, 14 Medium, 5 Low).

---

## Smoke tests

### QA-SMK-01: Health endpoint reports ok, commit and environment
- **Feature:** F-18. **Priority:** H.
- **Steps:** Open `http://localhost:3000/api/health`.
- **Expected:** JSON with `"status":"ok"`, `commit` and `environment`. Locally, with no `COMMIT_SHA` set, both show `local`. The response has the header `Cache-Control: no-store`.

### QA-SMK-02: Landing page loads without errors
- **Feature:** F-19. **Priority:** H.
- **Steps:** Open `/`. Open the developer tools Console.
- **Expected:** The page renders fully. No red errors in the console.

### QA-SMK-03: Navigation links work on desktop and a phone-sized window
- **Feature:** F-19. **Priority:** M.
- **Steps:** Click every link in the top navigation and the footer. Repeat with the developer tools device toolbar set to a phone (for example 390 × 844).
- **Expected:** Every link opens the right page with no 404. The layout is usable at phone size: no overlapping text, nothing cut off.

## Accounts (F-01, F-02)

### QA-ACC-01: Sign up with valid details
- **Priority:** H. **Precondition:** signed out; the email is not registered yet.
- **Steps:**
  1. Open `/signup`.
  2. Enter name `QA Tester 1`, an email you control, and a password of at least 8 characters, typed twice.
  3. Submit.
- **Expected:** A "Check your email" screen. In local mode the page notes that no email key is configured, and the terminal running `npm run dev` prints the verification link.

### QA-ACC-02: Sign-up validation: missing fields, bad email, mismatched passwords
- **Priority:** H.
- **Steps:** On `/signup`, submit each of these in turn:
  - (a) an empty name;
  - (b) the email `abc@`;
  - (c) two different passwords.
- **Expected:**
  - (a) The form or the server refuses ("Missing required fields").
  - (b) "Invalid email format".
  - (c) "Passwords do not match".
  - No account is created in any case: check that no new entry appears in `.local-data/datastore.json`.

### QA-ACC-03: Password length boundary: 7 and 8 characters
- **Priority:** H.
- **Steps:**
  1. Sign up with a 7-character password.
  2. Sign up with an 8-character password, using a new email.
- **Expected:**
  1. "Password must be at least 8 characters long". No account is created.
  2. The account is created and a verification link is printed.

### QA-ACC-04: Verify email with the link; the link works only once
- **Priority:** H. **Precondition:** QA-ACC-01 done.
- **Steps:**
  1. Open the printed verification link.
  2. Open the same link a second time.
- **Expected:**
  1. Redirect to `/login?verified=1` with the message "Email verified. You can sign in now."
  2. Redirect to `/login?verify_error=1` with an error message, because a link can be used only once.

### QA-ACC-05: Invalid or tampered verification link is rejected
- **Priority:** M.
- **Steps:** Open `/api/auth/verify?token=abc`, then the real link with its last character changed.
- **Expected:** Both redirect to `/login?verify_error=1`. The account stays unverified.

### QA-ACC-06: Sign up again with an existing email
- **Priority:** M.
- **Steps:**
  1. Sign up with the verified email from QA-ACC-04.
  2. Sign up with an email that was registered but never verified.
- **Expected:**
  1. "User already exists". No email is sent.
  2. A new verification link is printed, and no second account is created.
- **Note:** (1) shows that the email is registered. Record this as an observation (see `DEF-09`).

### QA-ACC-07: Sign-in blocked until the email is verified
- **Priority:** H. **Precondition:** an account that is registered but not verified.
- **Steps:** Sign in with the correct email and password.
- **Expected:** Sign-in is refused with a message asking you to verify your email. No session is created: `/dashboard` still redirects to `/login`.

### QA-ACC-08: Sign in with correct details, then sign out
- **Priority:** H. **Precondition:** a verified account.
- **Steps:**
  1. Sign in.
  2. Open `/dashboard`.
  3. Sign out.
  4. Open `/dashboard` again.
- **Expected:**
  - (1, 2) Signed in; the dashboard shows the user's name.
  - (4) Redirected to `/login?callbackUrl=/dashboard`.

### QA-ACC-09: Wrong password and unknown email give the same message
- **Priority:** H.
- **Steps:**
  1. Sign in with a wrong password.
  2. Sign in with an email that is not registered.
- **Expected:** Both show the same message, "Invalid email or password", so an attacker cannot tell which emails have accounts.

### QA-ACC-10: Email is matched regardless of letter case and spaces
- **Priority:** M.
- **Steps:** Sign in using the verified email in upper case, with a space before and after it.
- **Expected:** Sign-in succeeds into the same account.

## Access control and privacy (F-04, F-17)

### QA-SEC-01: Protected pages redirect to sign-in when signed out
- **Priority:** H. **Precondition:** signed out.
- **Steps:** Open `/dashboard`, `/profile` and `/create-avatar`.
- **Expected:** Each one redirects to `/login?callbackUrl=<that page>`. After signing in, the user lands on the page they asked for.

### QA-SEC-02: Signed-in users are sent away from /login and /signup
- **Priority:** L. **Precondition:** signed in.
- **Steps:** Open `/login`, then `/signup`.
- **Expected:** Both redirect to `/`.

### QA-SEC-03: Personal APIs refuse signed-out requests
- **Priority:** H. **Precondition:** signed out, Console open on `http://localhost:3000`.
- **Steps:** Send each request and note the status:
  - `GET /api/avatar-photos/front`
  - `POST /api/avatar-photos` (empty `FormData`)
  - `DELETE /api/avatar-photos`
  - `GET /api/avatar-reconstruct`
  - `PUT /api/measurements` (body `{}`)
  - `DELETE /api/account`
- **Expected:** Every request returns `401` and changes nothing.

### QA-SEC-04: One user cannot see another user's avatar
- **Priority:** H. **Precondition:** two verified accounts, A and B. A has completed QA-AV-04.
- **Steps:**
  1. Find A's user `id` in `.local-data/datastore.json`. A's avatar ID is `user_<id>`.
  2. Signed in as B, request `GET /api/tryon/avatars/user_<A's id>`.
  3. Sign out and repeat.
  4. As B, request `GET /api/tryon/avatars`.
- **Expected:**
  - (2) `403` "Forbidden".
  - (3) `401` "Not signed in".
  - (4) The list contains only the three preset avatars, plus B's own avatar if B has one. A's avatar never appears.

### QA-SEC-05: One user cannot see another user's fitted garments
- **Priority:** H. **Precondition:** as in QA-SEC-04, and A has a try-on result.
- **Steps:**
  1. As A, run a try-on. Note the `fitted_outputs/fit_user_<A's id>_...` file path in the Network tab.
  2. As B, request `GET /api/tryon/static/<that path>`.
  3. As B, send `POST /api/tryon/fit` with `avatar_id` set to `user_<A's id>`.
- **Expected:** (2) and (3) return `403`. A's data is not returned.

### QA-SEC-06: Try-on proxy rejects path traversal and unknown paths
- **Priority:** H.
- **Steps:** Request each of these:
  - `/api/tryon/static/catalog/../../server.py`
  - `/api/tryon/static/%2e%2e/server.py`
  - `/api/tryon/static/secrets.txt`
  - `/api/tryon/unknown`
- **Expected:**
  - `secrets.txt` returns `400` "Invalid try-on path".
  - The two `..` paths return `400` or `404`. The browser may resolve `..` before sending, so the request can reach a different path.
  - `/api/tryon/unknown` returns `404`.
  - No file content is returned for any of them.

### QA-SEC-07: Passwords and verification tokens are not stored in plain text
- **Priority:** H.
- **Steps:** After QA-ACC-01, open `.local-data/datastore.json`. Search for the password you typed and for the token from the printed link.
- **Expected:** Neither appears. The password is stored as a bcrypt hash (starts with `$2`). The token is stored as a 64-character SHA-256 hash.

## Avatar creation (F-05, F-06, F-08)

### QA-AV-01: Height in cm: boundaries 99.9, 100, 250, 250.1
- **Priority:** H. **Precondition:** signed in, on `/create-avatar`, four photos chosen.
- **Steps:** Enter 99.9, 100, 250 and 250.1 cm in turn.
- **Expected:** 100 and 250 are accepted, and the submit button becomes enabled. 99.9 and 250.1 keep submit disabled.

### QA-AV-02: Height in feet and inches: conversion and limits
- **Priority:** H.
- **Steps:** Switch the unit to feet and inches, and enter each of these:
  - 5 ft 9 in
  - 5 ft 12 in
  - 3 ft 3 in
  - 8 ft 3 in
  - 5 ft with the inches left empty
- **Expected:**
  - 5 ft 9 in = 175.3 cm, accepted.
  - 12 inches is rejected.
  - 3 ft 3 in = 99.1 cm, rejected.
  - 8 ft 3 in = 251.5 cm, rejected.
  - 5 ft with empty inches = 152.4 cm, accepted.

### QA-AV-03: Server rejects a bad height sent directly
- **Priority:** M. **Precondition:** signed in.
- **Steps:** From the Console, send `POST /api/avatar-photos` with a valid photo, `slot=front`, a valid UUID `batch` and `heightCm=300`.
- **Expected:** `400` "Enter your height between 100 and 250 cm". Nothing is saved.

### QA-AV-04: Upload four valid photos (JPG, PNG, WebP)
- **Priority:** H. **Precondition:** signed in; the try-on service is running.
- **Steps:**
  1. Choose a front, back, left and right photo, using at least one JPG, one PNG and one WebP.
  2. Enter a valid height.
  3. Submit.
- **Expected:**
  - Four uploads succeed.
  - The four files appear under `.local-data/storage/avatars/<user id>/`.
  - The record status becomes `uploaded`.
  - The avatar build starts. Locally, without the ML1 worker, the try-on service uses its template stand-in body (see QA-AV-09).

### QA-AV-05: Wrong file type is refused
- **Priority:** H.
- **Steps:** Try to choose a PDF and a HEIC file for a slot.
- **Expected:** The file picker offers only JPG, PNG and WebP. If a file is forced through (for example by choosing "All files"), the page shows an error message and the slot stays empty.

### QA-AV-06: File size boundary: exactly 10 MB and 10 MB + 1 byte
- **Priority:** H.
- **Steps:** Make two test images, of exactly 10,485,760 bytes and of 10,485,761 bytes. Choose each one for a slot.
- **Expected:** The 10,485,760-byte image is accepted. The 10,485,761-byte image is refused with a size message.

### QA-AV-07: Submit stays disabled until all four photos and the height are given
- **Priority:** H.
- **Steps:** Fill in the slots one at a time, then the height.
- **Expected:** Submit is disabled with 0 to 3 photos or no valid height, and enabled only when all are present.

### QA-AV-08: Replace a photo before submitting
- **Priority:** M.
- **Steps:** Choose a photo, click "Remove photo", then choose a different one.
- **Expected:** The slot empties, and the new photo is shown and later uploaded.

### QA-AV-09: Build status is shown after submitting
- **Priority:** M.
- **Steps:** After QA-AV-04, watch the build status on the page and on `/profile` for 2 minutes.
- **Expected:** The status and the elapsed time are shown and update about every 4 seconds. Any error is explained in plain words.
- **Note:** Without the ML1 worker, record exactly what the page shows. A personal avatar is not expected locally.

### QA-AV-10: Build status survives a page refresh
- **Priority:** L.
- **Steps:** During QA-AV-09, refresh the page.
- **Expected:** The same status comes back, and the build does not start again.

## Avatar build worker, ML1 (F-07), on a free Colab or Kaggle GPU

The worker runs on its own, outside the web app. Record the GPU type (for example
T4) and the commit.

### QA-ML-01: Worker health check and token check
- **Priority:** H.
- **Steps:**
  1. Request `GET /health`.
  2. Send `POST /twins` with no token.
  3. Send `POST /twins` with a wrong token.
- **Expected:**
  1. A healthy response.
  2. `401`.
  3. `401`.

### QA-ML-02: Worker builds a body from four photos
- **Priority:** H.
- **Steps:**
  1. Send `POST /twins` with the right token, a new UUID as `Idempotency-Key`, a height, and four photos.
  2. Poll `GET /twins/{job_id}` until the job is done.
- **Expected:**
  - The POST returns `202` with a job ID.
  - The job finishes with a ready status.
  - `body.glb` and `body.json` are produced. `body.json` contains a 22-joint skeleton and girth measurements.

### QA-ML-03: Built body matches the given height
- **Priority:** H.
- **Steps:** Compare the body height in `body.json` with the height you sent.
- **Expected:** They match within 1 cm. The girths are plausible for the photographed person.

### QA-ML-04: Worker input validation: height, file type, size, idempotency key
- **Priority:** M.
- **Steps:** Send `POST /twins` with each of these:
  - height 99;
  - height 251;
  - a PDF instead of a photo;
  - an 11 MB photo;
  - no `Idempotency-Key`;
  - `Idempotency-Key` set to `abc`;
  - the same key again with a different height.
- **Expected:**
  - Height 99 or 251: `422`.
  - PDF: `422`.
  - 11 MB photo: `413`.
  - Missing key or key `abc`: `400`.
  - Reused key with a different height: `409`.

### QA-ML-05: Build time on the test GPU
- **Priority:** L.
- **Steps:** Time QA-ML-02 from submit to ready, three times.
- **Expected:** Observation only. Record the times and the GPU type.

## Profile and measurements (F-09)

### QA-PRF-01: Save body measurements
- **Priority:** H. **Precondition:** signed in.
- **Steps:** On `/profile`, enter chest 100, waist 85, hips 98, body type male. Save, then refresh the page.
- **Expected:** A "Saved" confirmation. After the refresh, the values are still shown.

### QA-PRF-02: Measurement boundaries
- **Priority:** M.
- **Steps:** Save each value in turn:
  - chest 59.9, 60, 180, 180.1;
  - waist 44.9, 45, 170, 170.1;
  - hips 59.9, 60, 180, 180.1;
  - the text `abc` in any field.
- **Expected:**
  - Values at the limits are saved.
  - Values just outside the limits are refused with "<field> must be between <min> and <max> cm". The previous values are kept.
  - `abc` is refused.

### QA-PRF-03: Unlikely measurements show a warning
- **Priority:** L.
- **Steps:** Enter waist 60 and hips 150.
- **Expected:** A warning asks the user to check the unit and the numbers.

## Shop and size recommendation (F-10, F-11)

The shop loads products live from an external store. Record the date and time of
each run.

### QA-SHP-01: Shop list loads with products
- **Priority:** H.
- **Steps:** Open `/shop`.
- **Expected:** Products show with an image, a name and a price. No broken images. No console errors.

### QA-SHP-02: Product page shows details and sizes
- **Priority:** H.
- **Steps:** Open two different products.
- **Expected:** Each page shows its images, price, description and available sizes. Sizes that are out of stock cannot be chosen.

### QA-SHP-03: Size recommendation from saved measurements
- **Priority:** H. **Precondition:** QA-PRF-01 done.
- **Steps:** Open a top and a pair of trousers.
- **Expected:** A recommended size is shown, with the measurements it is based on, and a note when the fit will be snug or roomy. Larger measurements give an equal or larger size.

### QA-SHP-04: Size recommendation without measurements asks for them
- **Priority:** M. **Precondition:** a signed-in user with no saved measurements.
- **Steps:** Open a product.
- **Expected:** No made-up size. The page asks for the measurements it needs (for example chest for a top).

## Try-on (F-12, F-13)

### QA-TRY-01: Try on a garment on each preset avatar
- **Priority:** H.
- **Steps:** Open a product's try-on page. Select the slim, athletic and plus avatars in turn.
- **Expected:** The garment appears on each avatar in 3D. The model can be rotated. No pieces of the garment go inside the body.

### QA-TRY-02: Change garment size in the try-on view
- **Priority:** M.
- **Steps:** Switch from the smallest to the largest size.
- **Expected:** The garment visibly loosens as the size goes up.

### QA-TRY-03: Try-on works for a top and for a bottom
- **Priority:** M.
- **Steps:** Try a jacket or shirt, then jeans or chinos.
- **Expected:** Each garment sits in the right place on the body: tops on the torso and arms, bottoms on the legs.

### QA-TRY-04: Fit heat map and fit result shown
- **Priority:** M.
- **Steps:** Run a fit on a preset avatar.
- **Expected:** A fit result (for example tight, good or loose per body area) and a coloured heat map are shown, and they change when the size changes.

## Bag (F-14)

### QA-CRT-01: Add to bag, change quantity, remove
- **Priority:** M.
- **Steps:**
  1. Add product X in size M.
  2. Add X in size M again.
  3. Add X in size L.
  4. Set the size-M quantity to 0.
- **Expected:**
  - (2) One line, quantity 2.
  - (3) A separate size-L line.
  - (4) The size-M line is removed.
  - The bag count in the header matches throughout.

### QA-CRT-02: Bag subtotal and persistence after refresh
- **Priority:** L.
- **Steps:** Add three items, check the subtotal, then refresh the page.
- **Expected:** The subtotal is correct to the cent, and the bag is unchanged after the refresh. From 8 Dec (dev PR #57): **Checkout** is a link to the selling shop's product page (`https://`), opening in a new tab (`noopener`); this app charges nothing.

## Data deletion (F-15, F-16)

### QA-PRV-01: Delete photos and 3D avatar
- **Priority:** H. **Precondition:** QA-AV-04 done.
- **Steps:** On `/profile`, click "Delete photos & 3D avatar" and confirm.
- **Expected:**
  - The photos are removed from `.local-data/storage/avatars/<id>/`.
  - The `AvatarPhotos` record is removed.
  - The user's avatar and fits are removed from the try-on service's `fitted_outputs`.
  - The account still works.

### QA-PRV-02: Delete account: user can no longer sign in
- **Priority:** H.
- **Steps:** On `/profile`, click "Delete my account & all data", confirm, then try to sign in again.
- **Expected:** Signed out. Sign-in fails with "Invalid email or password".

### QA-PRV-03: Delete account: no personal data is left behind
- **Priority:** H. **Precondition:** the account had photos, an avatar **and saved measurements** (QA-PRF-01) before QA-PRV-02.
- **Steps:** After QA-PRV-02, search `.local-data/datastore.json`, `.local-data/storage/` and the try-on service's `fitted_outputs/` for the user's id and email.
- **Expected:** Nothing that belongs to the user remains: no `User`, `AvatarPhotos` or `BodyProfile` record, no photos, no avatar, no fits.
- **Note:** a code review predicts this test fails, because `BodyProfile` is not deleted (`DEF-01`).
