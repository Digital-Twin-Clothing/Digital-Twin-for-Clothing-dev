# Browser test scripts

Scripts used to run the system test cases on 3 Dec 2026 (Node 22 and Playwright with Chromium).

**Setup:** set `QA_WORK` to a folder that contains:
- `qa-run/`: a checkout of the commit under test, running `npm run dev` (port 3000) and the try-on service (port 8000), with its server output saved to `qa-evidence/web-server.log`;
- `qa-testdata/`: the test photos;
- `qa-evidence/`: where screenshots and `results.json` are written.

**Order:** `acc.js`, `acc2.js`, `av.js`, `av2.js`, `prf.js`, `shp.js`, `try2.js`, `sec.js`, `crt2.js`, `prv.js`.

## GPU worker tests (Run 2, 7 Dec 2026)

- `qa-gpu-tests.ipynb`: the Google Colab notebook used for QA-ML-01 to 05. It sets up the avatar worker from dev `main` `6a1d38d` (files embedded in cell 2), copies the model files from the team's dev bucket (read only), starts the worker and runs the tests. Open it in Colab with a T4 GPU and run the cells in order.
- `qa_ml_tests.py`: the black-box HTTP tests the notebook runs against the worker. Its shareable summary has no photos and no body measurements.
- `setup_env.sh`: installs the worker's pinned Python 3.10 environment (PyTorch 2.0.0 with CUDA 11.8, detectron2, chumpy).
