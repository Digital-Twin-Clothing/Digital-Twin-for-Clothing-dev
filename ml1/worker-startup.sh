#!/usr/bin/env bash
set -euo pipefail

exec > >(tee -a /var/log/avatar-worker-startup.log) 2>&1

PROJECT_ID="digital-twin-clothing"
BUCKET="digital-twin-clothing-dev-ml-assets"
IMAGE="us-east4-docker.pkg.dev/digital-twin-clothing/digital-twin-dev/avatar-worker:latest"
TOKEN_SECRET="avatar-worker-token-dev"
MODEL_DIR="/var/lib/avatar-models/data"
JOBS_DIR="/var/lib/twin/jobs"

shutdown -h +90 "Temporary avatar worker auto-shutdown"

printf '%s\n' 'Acquire::ForceIPv4 "true";' > /etc/apt/apt.conf.d/99force-ipv4
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl gnupg

DRIVER_REBOOT_MARKER="/var/lib/avatar-worker-driver-rebooted"
if nvidia-smi >/dev/null 2>&1; then
  rm -f "$DRIVER_REBOOT_MARKER"
elif [ -e "$DRIVER_REBOOT_MARKER" ]; then
  echo "NVIDIA driver is still unavailable after its initialization reboot"
else
  apt-get install -y --no-install-recommends nvidia-driver-580-server

  kernel_version="$(uname -r)"
  for open_module in \
    linux-modules-nvidia-580-server-open-gcp \
    "linux-modules-nvidia-580-server-open-${kernel_version}"; do
    if dpkg-query -W -f='${db:Status-Status}' "$open_module" 2>/dev/null |
      grep -q '^installed$'; then
      apt-get remove -y "$open_module"
    fi
  done

  driver_version="$(dpkg-query -W -f='${Version}' nvidia-dkms-580-server | cut -d- -f1)"
  if dkms status | grep -Fq "nvidia-srv/${driver_version}, ${kernel_version},"; then
    dkms remove -m nvidia-srv -v "$driver_version" -k "$kernel_version"
  fi
  dkms install -m nvidia-srv -v "$driver_version" -k "$kernel_version"
  depmod -a "$kernel_version"
  modprobe nvidia

  if ! nvidia-smi >/dev/null 2>&1; then
    touch "$DRIVER_REBOOT_MARKER"
    echo "Rebooting once to initialize the proprietary NVIDIA driver"
    reboot
    exit 0
  fi
fi

if ! command -v gcloud >/dev/null 2>&1; then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://packages.cloud.google.com/apt/doc/apt-key.gpg |
    gpg --dearmor --yes -o /etc/apt/keyrings/cloud.google.gpg
  printf '%s\n' \
    "deb [signed-by=/etc/apt/keyrings/cloud.google.gpg] https://packages.cloud.google.com/apt cloud-sdk main" \
    > /etc/apt/sources.list.d/google-cloud-sdk.list
  apt-get update
  apt-get install -y --no-install-recommends google-cloud-cli
fi

if ! command -v docker >/dev/null 2>&1; then
  apt-get install -y --no-install-recommends docker.io
fi
systemctl enable --now docker

for attempt in $(seq 1 60); do
  if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi; then
    break
  fi
  if [ "$attempt" -eq 60 ]; then
    echo "NVIDIA driver did not become ready"
    exit 1
  fi
  sleep 10
done

if ! command -v nvidia-ctk >/dev/null 2>&1; then
  install -d -m 0755 /usr/share/keyrings
  curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey |
    gpg --dearmor --yes -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
  curl -fsSL https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list |
    sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
      > /etc/apt/sources.list.d/nvidia-container-toolkit.list
  apt-get update
  apt-get install -y --no-install-recommends nvidia-container-toolkit
fi

nvidia-ctk runtime configure --runtime=docker
systemctl restart docker

gcloud config set project "$PROJECT_ID"
gcloud auth configure-docker us-east4-docker.pkg.dev --quiet

mkdir -p "$MODEL_DIR" "$JOBS_DIR"
gcloud storage rsync --recursive "gs://${BUCKET}/data" "$MODEL_DIR"

for model in \
  models/SMPL/SMPL_NEUTRAL.pkl \
  models/smplx_neutral_head/models_lockedhead/smplx/SMPLX_NEUTRAL.npz \
  pretrained-models/cam_model_cleaned.ckpt \
  pretrained-models/camerahmr_checkpoint_cleaned.ckpt \
  pretrained-models/model_final_f05665.pkl \
  pretrained-models/bedlam_v1_v2.ckpt \
  smpl_mean_params.npz; do
  if [ ! -s "$MODEL_DIR/$model" ]; then
    echo "Required model file is missing: $model"
    exit 1
  fi
done

cleanup_secret_files() {
  rm -f /run/avatar-worker-token /run/avatar-worker.env
}
trap cleanup_secret_files EXIT

gcloud secrets versions access latest --secret="$TOKEN_SECRET" > /run/avatar-worker-token
chmod 600 /run/avatar-worker-token
printf 'ML1_API_TOKEN=%s\n' "$(cat /run/avatar-worker-token)" > /run/avatar-worker.env
chmod 600 /run/avatar-worker.env
rm -f /run/avatar-worker-token

# --- Keep the worker up to date: every 5 minutes, if a newer :latest image was published, restart the
# --- worker on it (by re-running this script). Never while a build is queued or running.
cat >/usr/local/bin/avatar-worker-update <<'UPDATER'
#!/usr/bin/env bash
exec 9>/run/avatar-worker-update.lock
flock -n 9 || exit 0
IMAGE="__IMAGE__"
running="$(docker inspect --format '{{.Image}}' avatar-worker 2>/dev/null || true)"
docker pull -q "$IMAGE" >/dev/null 2>&1 || exit 0
newest="$(docker image inspect --format '{{.Id}}' "$IMAGE")"
if [ -n "$running" ] && [ "$running" = "$newest" ]; then exit 0; fi
for status in /var/lib/twin/jobs/*/status.json; do
  [ -f "$status" ] || continue
  if grep -qE '"status": *"(queued|processing)"' "$status"; then
    logger -t avatar-worker-update "new image available, worker busy: will try again later"
    exit 0
  fi
done
logger -t avatar-worker-update "restarting the worker on $newest"
google_metadata_script_runner startup
UPDATER
sed -i "s|__IMAGE__|$IMAGE|" /usr/local/bin/avatar-worker-update
chmod 0755 /usr/local/bin/avatar-worker-update
cat >/etc/systemd/system/avatar-worker-update.service <<'UNIT'
[Unit]
Description=Update the avatar worker when a newer image is published
[Service]
Type=oneshot
ExecStart=/usr/local/bin/avatar-worker-update
UNIT
cat >/etc/systemd/system/avatar-worker-update.timer <<'UNIT'
[Unit]
Description=Check for a newer avatar worker image every 5 minutes
[Timer]
OnBootSec=10min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now avatar-worker-update.timer


docker pull "$IMAGE"
docker run --rm --gpus all --entrypoint python "$IMAGE" -c \
  'import torch; assert torch.cuda.is_available(), "CUDA is unavailable inside the worker container"; print(torch.cuda.get_device_name(0))'
if docker inspect avatar-worker >/dev/null 2>&1; then
  docker rm -f avatar-worker
fi
docker run -d \
  --name avatar-worker \
  --restart unless-stopped \
  --gpus all \
  --publish 8000:8000 \
  --env-file /run/avatar-worker.env \
  --env ML1_JOBS_DIR=/var/lib/twin/jobs \
  --volume "$MODEL_DIR:/app/CameraHMR/data:ro" \
  --volume "$JOBS_DIR:/var/lib/twin/jobs" \
  "$IMAGE"
rm -f /run/avatar-worker.env

for attempt in $(seq 1 60); do
  if curl --fail --silent http://127.0.0.1:8000/health >/dev/null; then
    echo "Avatar worker health check passed"
    exit 0
  fi
  sleep 5
done

echo "Avatar worker did not pass its health check"
docker logs avatar-worker || true
exit 1
