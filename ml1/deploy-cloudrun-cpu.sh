#!/usr/bin/env bash
# Deploys the ML1 twin worker (CameraHMR + SMPL-X, CPU only) to Cloud Run.
#
# What it sets up, all in the existing project:
#   - a private bucket with the licensed model files (the CameraHMR "data" folder)
#   - a secret API key, so only the try-on service can call the worker
#   - the container image, built on Cloud Build
#   - the Cloud Run service "ml1-twin": 8 CPUs, 32 GiB, ONE instance, scales to zero
#
# Run it in steps (each step can be repeated safely):
#   ./ml1/deploy-cloudrun-cpu.sh bucket   # create the private model bucket
#   ./ml1/deploy-cloudrun-cpu.sh upload /path/to/CameraHMR/data   # Niya: upload the model files
#   ./ml1/deploy-cloudrun-cpu.sh secret   # create the API key (printed once, give it to the try-on service)
#   ./ml1/deploy-cloudrun-cpu.sh build    # build the image (~30-60 min, detectron2 compiles)
#   ./ml1/deploy-cloudrun-cpu.sh deploy   # create or update the Cloud Run service
#
# Then point the try-on service at it:
#   ML1_API_URL=<service url printed by deploy>  ML1_API_TOKEN=<the key>
#
# Why these settings:
#   - ONE instance: jobs are kept on the instance's own disk, and the website asks the same
#     instance for the result. Two instances could answer "job not found".
#   - CPU always allocated (--no-cpu-throttling): the twin is built in the background after
#     POST /twins returns; without this Cloud Run would pause the CPU between requests.
#   - Scale to zero: no cost while nobody is building. The website checks every few seconds
#     during a build, which keeps the instance alive until it finishes.
#   - Cost: billed for the instance's lifetime (about 8 vCPU + 32 GiB while it runs, plus up
#     to ~15 minutes idle afterwards). Check the Cloud Run pricing page for current rates.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-digital-twin-clothing}"
REGION="${REGION:-us-east4}"
SERVICE="${SERVICE:-ml1-twin}"
BUCKET="${BUCKET:-${PROJECT_ID}-ml1-models}"
SECRET="${SECRET:-ml1-api-token}"
IMAGE="${IMAGE:-${REGION}-docker.pkg.dev/${PROJECT_ID}/digital-twin-dev/ml1-twin-cpu}"
RUNTIME_SA="${RUNTIME_SA:-ml1-twin@${PROJECT_ID}.iam.gserviceaccount.com}"

here="$(cd "$(dirname "$0")" && pwd)"
g() { gcloud --project "$PROJECT_ID" "$@"; }

case "${1:-}" in
  bucket)
    g storage buckets create "gs://${BUCKET}" --location "$REGION" --uniform-bucket-level-access \
      --public-access-prevention || echo "(bucket may already exist)"
    ;;

  upload)
    src="${2:?usage: $0 upload /path/to/CameraHMR/data}"
    # The licensed files stay private: only the worker's own service account can read them.
    g storage rsync --recursive "$src" "gs://${BUCKET}"
    ;;

  secret)
    if g secrets describe "$SECRET" >/dev/null 2>&1; then
      echo "Secret ${SECRET} already exists; not changing it."
    else
      token="$(openssl rand -hex 32)"
      printf '%s' "$token" | g secrets create "$SECRET" --replication-policy automatic --data-file=-
      echo "API key (set it as ML1_API_TOKEN on the try-on service; it is not shown again):"
      echo "$token"
    fi
    ;;

  build)
    g builds submit "$here" --config "$here/cloudbuild-cpu.yaml" --substitutions "_IMAGE=${IMAGE}"
    ;;

  deploy)
    # A service account that can read only the model bucket and the API key.
    g iam service-accounts describe "$RUNTIME_SA" >/dev/null 2>&1 \
      || g iam service-accounts create "${RUNTIME_SA%%@*}" --display-name "ML1 twin worker"
    g storage buckets add-iam-policy-binding "gs://${BUCKET}" \
      --member "serviceAccount:${RUNTIME_SA}" --role roles/storage.objectViewer >/dev/null
    g secrets add-iam-policy-binding "$SECRET" \
      --member "serviceAccount:${RUNTIME_SA}" --role roles/secretmanager.secretAccessor >/dev/null

    g run deploy "$SERVICE" \
      --region "$REGION" \
      --image "$IMAGE" \
      --service-account "$RUNTIME_SA" \
      --execution-environment gen2 \
      --cpu 8 --memory 32Gi \
      --no-cpu-throttling \
      --min-instances 0 --max-instances 1 \
      --concurrency 20 \
      --timeout 300 \
      --port 8000 \
      --add-volume "name=models,type=cloud-storage,bucket=${BUCKET},readonly=true" \
      --add-volume-mount "volume=models,mount-path=/app/CameraHMR/data" \
      --set-env-vars "ML1_NUM_WORKERS=2,ML1_DETECTOR_DEVICE=cpu" \
      --set-secrets "ML1_API_TOKEN=${SECRET}:latest" \
      --allow-unauthenticated   # anyone can reach it, but every /twins call needs the API key
    echo "Service URL (set as ML1_API_URL on the try-on service):"
    g run services describe "$SERVICE" --region "$REGION" --format 'value(status.url)'
    ;;

  *)
    sed -n '2,30p' "$0"
    exit 1
    ;;
esac
