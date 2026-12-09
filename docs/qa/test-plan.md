# Test plan

| Field | Value |
|---|---|
| Plan ID | TP-QA-01 |
| Version | 0.1 (draft) |
| Date | 3 Dec 2026 |
| Prepared by | Basanta (QA) |
| Build under test | dev `main` at commit `6a1d38d` |

## 1. Introduction

Digital Twin for Clothing lets a user create an account, upload four photos and
their height, get a 3D body model ("digital twin") built from the photos, and try
clothes on that model with a size recommendation and a fit heat map.

This plan covers the QA stage: checking that the build promoted from dev meets
its requirements before anything is promoted to production. Production is out of
scope for this plan.

## 2. References

- Dev repository: `Digital-Twin-Clothing/Digital-Twin-for-Clothing-dev`
- QA repository: `Digital-Twin-Clothing/Digital-Twin-for-Clothing-qa`
- Dev unit tests: `tests/unit/*.test.ts(x)`, `ml1/tests/`, `tryon-service/tests/`
- [traceability-matrix.md](traceability-matrix.md), [test-cases.md](test-cases.md), [defect-log.md](defect-log.md)
- ISO/IEC/IEEE 29119-3, Test Documentation

The features under test are the ones the code implements, as listed in the
traceability matrix. Requirement and test IDs are those found in the code
(`FR-15` to `FR-22` and the dev unit test IDs).

## 3. Test items

| Item | Location | Technology |
|---|---|---|
| Web application | `src/` | Next.js 16, React 19, NextAuth 5 |
| Try-on service | `tryon-service/` | Python 3.11, FastAPI |
| Avatar build worker (ML1) | `ml1/` | Python, FastAPI, CameraHMR / SMPL-X, GPU |
| Container images | `Dockerfile`, `tryon-service/Dockerfile`, `ml1/Dockerfile` | Docker |

## 4. Features to be tested

All features `F-01` to `F-19` in the [traceability matrix](traceability-matrix.md),
with the exceptions in section 5.

## 5. Features not tested, or tested with limits

| Feature | Reason | Mitigation |
|---|---|---|
| F-03 Sign in with Google | Needs a Google OAuth client registered for the QA address | Covered by dev unit tests `S2-GO-01` to `05`; re-test if a QA cloud environment is set up |
| Real email delivery (Resend) | No email API key in the local QA environment; the app prints the verification link to the terminal instead | Verification logic is tested end to end with the printed link; delivery is out of scope |
| Cloud wiring (Cloud Run, Firestore, Cloud Storage, Secret Manager) | The QA cloud project has no billing account | The app's local stand-ins are used. Dev's deploy pipeline already checks `/api/health` and `/api/tryon/health` on every deploy |
| Personal-avatar try-on, end to end | Needs the ML1 GPU worker connected to the try-on service | ML1 is tested on its own on a free GPU (Colab or Kaggle); preset avatars are used for try-on tests |
| Infrastructure (Terraform) | Not part of the application build being promoted | Static checks only (`terraform fmt` and `validate`) if time allows |
| Performance and load | No production-like environment | Avatar build time is recorded as an observation only |

## 6. Approach

### 6.1 Test levels

| Level | What | Who / how |
|---|---|---|
| Unit | Existing dev unit tests, re-run on the promoted commit | Automated: Vitest and pytest |
| Static | Typecheck, production build, container image build | Automated |
| Integration | Web app with the try-on service, both running locally | Manual and scripted API checks |
| System | End-to-end user flows in a browser | Manual, following [test-cases.md](test-cases.md) |
| Component (ML1) | Worker API and avatar output on a GPU | Manual in Colab or Kaggle |

### 6.2 Test design techniques

- **Equivalence partitioning and boundary value analysis:** height (99.9 / 100 / 250 / 250.1 cm), inches (0 to 11.x, 12 rejected), password length (7 / 8), photo size (10 MB / 10 MB + 1 byte), measurements (for example chest 59.9 / 60 / 180 / 180.1 cm).
- **State transitions:** account (unverified → verified → deleted), avatar build (not started → uploading → uploaded → building → ready or failed).
- **Negative and security testing:** requests while signed out, one user requesting another user's data, path traversal on the try-on proxy, wrong file types.
- **Error guessing:** double submit, browser refresh during upload, an expired session.

### 6.3 Regression

The full automated unit suite is re-run on every commit promoted to QA. Any defect
fix is re-tested with its original test case, plus the smoke set (`QA-SMK-*`).

## 7. Test environment

No cloud billing is available for QA, so testing uses a free local environment.

| Part | QA environment | Production-like difference |
|---|---|---|
| Machine | Tester's laptop, or Google Cloud Shell with Web Preview | Cloud Run |
| Web app | `npm run dev` on port 3000, Node 22 | Production build in a container |
| Try-on service | `npm run dev:tryon` on port 8000, Python 3.11 | Sidecar container on Cloud Run |
| Database | `.local-data/datastore.json` (built-in local stand-in) | Firestore in Datastore mode |
| File storage | `.local-data/storage/` (built-in local stand-in) | Private Cloud Storage bucket |
| Email | Verification link printed in the terminal | Resend |
| ML1 avatar worker | Not connected; tested separately on a Colab or Kaggle T4 GPU | Private V100 GPU VM |
| Browsers | Chrome (latest); Firefox and a phone-sized window for the smoke set | Any |
| Automation | GitHub Actions in the QA repository (planned) | Same as dev's `app.yml` test jobs |

Test data: test accounts named `qa.tester1`, `qa.tester2`, and so on, using email
addresses the tester controls (for example plus-addressing). The photos used are
of a consenting team member or a public-domain sample. No real customer data is used.

## 8. Entry, exit and suspension criteria

**Entry criteria (testing can start when):**
1. The commit to test is identified and promoted to the QA repository by pull request.
2. The unit test suites, typecheck and build pass on that commit.
3. The local QA environment starts, and `/api/health` returns `"status":"ok"`.
4. The test cases are reviewed.

**Exit criteria (testing is finished when):**
1. All High priority test cases are executed, and at least 90% of all test cases.
2. No open Critical or High defects, or each one has an agreed decision recorded.
3. All executed requirements show a result in the traceability matrix.
4. The test summary report is written and reviewed by the team.

**Suspension:** testing stops if the build does not start, sign-up or sign-in is
broken (this blocks most other tests), or a smoke test fails. It resumes after a fixed
commit is promoted.

## 9. Defect management

- Severity: **Critical** (data loss, security breach, app unusable), **High** (main feature broken, no workaround), **Medium** (feature partly broken, or a workaround exists), **Low** (cosmetic, documentation).
- Defects are recorded in [defect-log.md](defect-log.md) and filed as issues on the dev repository, labelled `qa`, with steps to reproduce, expected and actual results, the commit, and evidence.
- Fixes are made in dev, then promoted to QA again and re-tested.

## 10. Deliverables

Test plan, traceability matrix, test cases with results, defect log and issues,
automated test run logs (GitHub Actions), test summary report.

## 11. Schedule

| When | Activity |
|---|---|
| 3 Dec | Test plan, traceability matrix, test cases (documents only) |
| 4 Dec | Team demo. **No QA activity touches dev or the demo.** |
| After the demo | Promote `6a1d38d` to QA, set up the local environment and CI, run the tests |
| After execution | File defects, re-test fixes, write the summary report |

## 12. Roles

| Role | Person |
|---|---|
| QA lead and tester | Basanta |
| Developers (defect fixes) | Dev team, assigned per feature owner |
| Approval of go/no-go | Whole team |

## 13. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| No cloud billing for QA | Cloud-specific defects go unnoticed | Documented limits (section 5); dev pipeline health checks; optional cloud QA later |
| Shop data comes live from an external store | Shop tests can change from day to day or fail if that site is down | Record the date and products seen; treat external outages as environment problems, not defects |
| Some expected results are taken from the code, not yet seen in the running app | A test case may expect slightly different wording or behaviour | Dry run of the test cases at the start of execution; correct the cases before recording results |
| GPU access for the ML1 test | The avatar build cannot be tested | Free Colab or Kaggle GPU; otherwise record as not tested |
| The demo is tomorrow | Testing the live dev site could disturb it | All QA testing runs on local copies, never on the dev site |

## 14. Approvals

| Name | Role | Date | Signature |
|---|---|---|---|
| | QA lead | | |
| | Team lead | | |
