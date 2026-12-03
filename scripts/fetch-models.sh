#!/usr/bin/env bash
# Downloads the CameraHMR and SMPL-X model files (about 12 GB) from the team's PRIVATE bucket
# into CameraHMR's data/ folder. Only needed to run the photo-to-3D worker (ml1/).
#
#   bash scripts/fetch-models.sh [path/to/CameraHMR/data]      (default: ../CameraHMR/data)
#
# The bucket is gs://digital-twin-clothing-dev-ml-assets (private, managed by Terraform); override with MODEL_BUCKET.
#
# You need `gcloud auth login` with an account that has been given read access to the bucket.
# The files are licensed for non-commercial research only: do not share them or put them in an image.
set -euo pipefail

MODEL_BUCKET="${MODEL_BUCKET:-gs://digital-twin-clothing-dev-ml-assets}"
dest="${1:-../CameraHMR/data}"

command -v gcloud >/dev/null 2>&1 || { echo "Install the Google Cloud CLI first (https://cloud.google.com/sdk)." >&2; exit 1; }
mkdir -p "$dest"
gcloud storage rsync --recursive "${MODEL_BUCKET%/}/data" "$dest"

neutral="$dest/models/smplx_neutral_head/models_lockedhead/smplx/SMPLX_NEUTRAL.npz"
want="1cc41d3cfaf5657f0560b320d473a194"
[ -f "$neutral" ] || { echo "SMPLX_NEUTRAL.npz is missing after the download." >&2; exit 1; }
if command -v md5 >/dev/null 2>&1; then got="$(md5 -q "$neutral")"; else got="$(md5sum "$neutral" | cut -d' ' -f1)"; fi
[ "$got" = "$want" ] || { echo "SMPLX_NEUTRAL.npz checksum is $got, expected $want." >&2; exit 1; }
echo "Model files are in $dest and the checksum matches."
