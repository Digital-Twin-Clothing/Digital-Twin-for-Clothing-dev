# Test summary report

| Field | Value |
|---|---|
| Report ID | TSR-QA-01, version 1.0 (final) |
| Test plan | TP-QA-01 |
| Build released by this report | QA `main` at `7f0a41a`, whose app code is identical to dev `main` `571bc34` |
| Builds tested | dev `6a1d38d` (Run 1, 3 Dec; Run 2, 7 Dec: GPU worker) and dev `571bc34` through QA `7f0a41a` (Run 3, 8 Dec) |
| Test period | 3 to 8 Dec 2026 |
| Prepared by | Basanta (QA) |
| Decision | **Go with conditions** (section 6) |

## 1. Summary

QA tested the Digital Twin for Clothing app in three runs:
- **Run 1 (3 Dec):** all automated checks and 45 system test cases on an isolated test machine with the app's local stand-ins. 16 defects were found, one of them High (DEF-01: deleting an account left the user's body measurements behind).
- **Run 2 (7 Dec):** the GPU avatar worker on a Google Colab T4 GPU. All 5 worker cases passed; a body was built from four photos in 15 to 18 seconds.
- **Run 3 (8 Dec):** after the developers fixed the defects, QA promoted dev `571bc34` to QA through a pull request (QA PR #5, checks green, approved by the team lead) and re-ran every test on it.

On the released build, **47 of 51 cases pass, 4 are Partial and none fail**. The High defect DEF-01 is verified fixed. 13 of the 16 defects are verified fixed; 3 Medium or Low defects are deferred with a recorded decision.

## 2. Results (final, latest result of each case)

| Priority | Planned | Pass | Partial | Fail | Not run | Not applicable |
|---|---|---|---|---|---|---|
| High | 32 | 31 | 1 | 0 | 0 | 0 |
| Medium | 14 | 11 | 3 | 0 | 0 | 0 |
| Low | 5 | 5 | 0 | 0 | 0 | 0 |
| **Total** | **51** | **47** | **4** | **0** | **0** | **0** |

How the results moved: after Run 1, 39 Pass, 4 Partial, 2 Fail, 5 Not run, 1 Not applicable; after Run 2, 44 Pass; after Run 3, 47 Pass. The 4 Partial cases are QA-TRY-01 to 04 (section 5). Details: [test-execution-log.md](test-execution-log.md).

**Automated checks on the released build (Run 3):**

| Check | Result |
|---|---|
| QA checks pipeline on QA PR #5 and on the merge into QA `main` | Pass: web app, Python tests, container image builds |
| Typecheck | Pass |
| Unit tests | Pass: 174 of 174; coverage 90.37% of lines, now including the security-critical files |
| Avatar worker tests | Pass: 20 passed, 1 skipped |
| Try-on service tests | Pass: 6 of 6 |
| Production build | Pass, 0 warnings |
| Fit verification (120 body, garment and size combinations) | Pass |

## 3. Defects

| Severity | Found | Verified fixed | Partly fixed, rest deferred | Not fixed, deferred |
|---|---|---|---|---|
| Critical | 0 | 0 | 0 | 0 |
| High | 1 | 1 (DEF-01) | 0 | 0 |
| Medium | 4 | 2 (DEF-04, DEF-15) | 1 (DEF-02) | 1 (DEF-03) |
| Low | 11 | 10 | 1 (DEF-10) | 0 |
| **Total** | **16** | **13** | **2** | **1** |

All 16 are filed as issues #39 to #54 on the dev repository and described in [defect-log.md](defect-log.md), with their outcomes.

**Deferred, with the risk they leave:**
- **DEF-02 (dev#40), Medium, privacy:** the worker now deletes photos after every build, but keeps each built body (`body.glb`, `body.json`), and deleting an account does not reach the worker. Risk: a deleted user's 3D body can stay on the worker's disk.
- **DEF-03 (dev#41), Medium, privacy:** `ml1/fuse_views.py` still contains one person's hard-coded measurements and prints body-shape values to the worker logs. The released web app does not use this file for builds, but it is shipped in the repository.
- **DEF-10 (dev#48), Low, cost:** the unused routes were removed; whether the unused data VM has been shut down cannot be seen in the code and is left to the team.

## 4. Deviations from the test plan

1. **Environment:** Runs 1 and 3 used an isolated Linux test machine with a scripted Chromium browser and the app's local stand-ins, instead of a laptop or Cloud Shell.
2. **GPU worker:** Run 2 used a free Google Colab T4 GPU instead of the team's cloud GPU, with the same code, pinned libraries and model files. Colab's `MPLBACKEND` setting stopped the worker at its first start; it was restarted with `MPLBACKEND=Agg` (a test-environment issue, not a defect). The worker was not run on a GPU again in Run 3: its changes since Run 2 (photo deletion after failed builds, the `ML1_WARM_MODELS` setting) are covered by its unit tests, which pass.
3. **Try-on view:** the browser pages need a GPU-built body, so QA-TRY-01 to 04 tested the try-on engine through the app's API with the preset avatars (Partial).
4. **Not tested:** Google sign-in (F-03) needs Google OAuth set up for a QA address.
5. **Test data:** synthetic photos (drawn figures) in Runs 1 and 3. Run 2 used four photos and a height; the photos, bodies and measurements were deleted with the Colab runtime and are not in the evidence.
6. **How the fixes reached dev:** the first two fix commits (`8110afc`, `b8c907e`) were merged into dev `main` without a pull request or review, and the fix commits do not name their issues. QA reviewed the code changes itself and re-tested every case. Recommendation for the team: every change to `main` through a reviewed pull request that names its issue.
7. **Scope change during testing:** dev PR #57 (Checkout opens the selling shop) was merged with the fixes. QA-CRT-02 was extended to cover it, and it passes.

## 5. Exit criteria

| Criterion | Met? | Evidence |
|---|---|---|
| All High priority cases executed, and at least 90% of all cases | **Yes** | 32 of 32 High and 51 of 51 cases executed; 47 Pass, 4 Partial |
| No open Critical or High defects without an agreed decision | **Yes** | DEF-01, the only High defect, verified fixed (QA-PRV-03 Pass in Run 3) |
| Traceability matrix complete | **Yes** | All 19 features with results, [traceability-matrix.md](traceability-matrix.md) |
| Report reviewed by the team | **Yes, on approval** | The team lead's approval of the QA results pull request that adds this report |

## 6. Recommendation

**Go with conditions** for promoting QA `main` `7f0a41a` to prod.

The conditions, accepted by approving this report:
1. **DEF-02, DEF-03 and DEF-10 are deferred** to after v1.0.0 and stay open on the dev repository with the `deferred` label.
2. **The 3D try-on view in the browser (QA-TRY-01 to 04) is released as Partial:** its engine passes; the page itself was not seen with a GPU-built body. Check it on prod once the GPU worker serves it.
3. **The prod smoke tests (QA-SMK-01 to 03) must pass after the prod deployment**, before the release is tagged `v1.0.0`.

## 7. Approvals

| Name | Role | Decision | Date |
|---|---|---|---|
| Basanta Baral | QA | Go with conditions | 8 Dec 2026 |
| Kritika Pant | Team lead (Scrum Master) | Recorded as the approval of the QA results pull request | 8 Dec 2026 |
