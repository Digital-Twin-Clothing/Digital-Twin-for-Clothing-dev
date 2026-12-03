#!/usr/bin/env bash
# One-time local setup: .env.local, web dependencies, and the Python environment for the try-on service.
# Safe to run again. Run from the repository root: bash scripts/setup-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing $1. $2" >&2; exit 1; }; }
need node "Install Node 20.9 or newer (https://nodejs.org)."
need npm "Comes with Node."
need python3 "Install Python 3.9 or newer."

if [ ! -f .env.local ]; then
  cp .env.example .env.local
  secret="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  python3 - "$secret" <<'PY'
import re, sys
p = ".env.local"
s = open(p).read()
s = re.sub(r"^AUTH_SECRET=.*$", "AUTH_SECRET=" + sys.argv[1], s, flags=re.M)
open(p, "w").write(s)
PY
  echo "Created .env.local with a new AUTH_SECRET."
else
  echo ".env.local already exists, leaving it alone."
fi

npm ci

if [ ! -d .venv-tryon ]; then python3 -m venv .venv-tryon; fi
.venv-tryon/bin/python -m pip install --quiet --upgrade pip
.venv-tryon/bin/python -m pip install --quiet -r tryon-service/requirements.txt pytest httpx
echo
echo "Setup done. Start everything with: bash scripts/dev.sh"
