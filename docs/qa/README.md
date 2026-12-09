# QA documentation: Digital Twin for Clothing

This folder holds the test documentation for the QA stage. The documents follow
the structure in ISO/IEC/IEEE 29119-3 (Test Documentation).

| Document | Purpose | Status |
|---|---|---|
| [test-plan.md](test-plan.md) | Scope, approach, environment, entry and exit criteria, risks | 1.0 (as executed) |
| [traceability-matrix.md](traceability-matrix.md) | Every feature, mapped to the dev team's requirement and test IDs and to the QA system tests, with results | 1.0 |
| [test-cases.md](test-cases.md) | System test cases (`QA-` IDs) with steps, expected results and results | 1.0 |
| [test-execution-log.md](test-execution-log.md) | Result and actual outcome of every test case and automated check (Run 1 on 3 Dec, Run 2 on 7 Dec: GPU worker, Run 3 on 8 Dec: fixed build) | 1.0 |
| [defect-log.md](defect-log.md) | Defects found, with links to their issues on the dev repository (#39 to #54), with final outcomes | 1.0 |
| [test-summary-report.md](test-summary-report.md) | Results and the go/no-go recommendation for production | 1.0 final: **Go with conditions** |
| `evidence/` | Screenshots, tool logs, `results.json`, and the browser scripts used | |

## Build under test

| Item | Value |
|---|---|
| Released build | QA `main` at `7f0a41a`: app code identical to dev `main` `571bc34` (8 Dec 2026) |
| Promoted to QA by | QA PR #5, QA checks green, approved by the team lead |
| Earlier build tested | dev `main` at `6a1d38d` (Runs 1 and 2) |

## ID scheme

- `F-nn`: a feature of the product, defined in the traceability matrix.
- `S1-UT-nn`, `S1-SEC-nn`, `S2-HT-nn`, `S2-GO-nn`, `S2-RT-nn`: the dev team's own unit test IDs (sprint 1 and 2). Kept unchanged.
- `FR-15` to `FR-22`: the dev team's functional requirement IDs found in `tryon-service/`.
- `QA-<area>-nn`: system test cases written by QA.
- `DEF-nn`: defects raised by QA.
