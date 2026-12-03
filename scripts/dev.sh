#!/usr/bin/env bash
# Starts the try-on service (port 8000) and the web app (port 3000). Ctrl+C stops both.
# Without the worker (see README) everything runs except building a new 3D body from photos.
# Run from the repository root: bash scripts/dev.sh
set -euo pipefail
cd "$(dirname "$0")/.."

[ -d .venv-tryon ] || { echo "Run scripts/setup-local.sh first." >&2; exit 1; }

# The worker that turns photos into a 3D body (optional). Same token on both sides.
export ML1_API_URL="${ML1_API_URL:-http://127.0.0.1:8001}"
export ML1_API_TOKEN="${ML1_API_TOKEN:-local-test-token}"

.venv-tryon/bin/python -m uvicorn --app-dir tryon-service server:app --port 8000 &
tryon=$!
trap 'kill $tryon 2>/dev/null || true' EXIT INT TERM
npm run dev
