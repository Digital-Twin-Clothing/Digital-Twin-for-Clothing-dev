# Evidence for Run 3 (8 Dec 2026)

Build: QA `main` at `7f0a41a` (app code identical to dev `main` `571bc34`).

- `logs/`: automated checks (typecheck, unit tests with coverage, worker and try-on tests, production build, fit verification) and `results-run3.json`, the browser scripts' raw verdicts. Cases whose verdict was reviewed by hand are explained in the execution log.
- `screens/`: screenshots of the system test cases. Test accounts only (`@example.test`), drawn test figures, no real people.
- `scripts/`: the browser scripts used (Node 22, Playwright). `r3extra.js` holds the checks written for the fixed build: sign-up answers (DEF-09), the restored measurements form (DEF-15), the new Checkout link and the smoke tests.
