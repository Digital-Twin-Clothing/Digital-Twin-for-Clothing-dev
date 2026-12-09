#!/usr/bin/env bash
# The worker's pinned stack (ml1/Dockerfile): Python 3.10, PyTorch 2.0.0 for CUDA 11.8, detectron2 at a fixed commit.
set -euxo pipefail
ENV_DIR="${ENV_DIR:-/content/py310}"
uv python install 3.10
uv venv --clear --python 3.10 --seed "$ENV_DIR"
PY="$ENV_DIR/bin/python"
uv pip install --python "$PY" torch==2.0.0 torchvision==0.15.1 torchaudio==2.0.1 --index-url https://download.pytorch.org/whl/cu118
uv pip install --python "$PY" setuptools==80.9.0 numpy==1.23.5 wheel ninja
# Build detectron2 without its own CUDA kernels: the person detector only needs ops that PyTorch and
# torchvision already run on the GPU (RoIAlign, NMS). Hiding the GPU during the build avoids a CUDA 11.8 vs 12 compiler clash.
CUDA_VISIBLE_DEVICES="" FORCE_CUDA=0 "$PY" -m pip install --no-build-isolation \
  "git+https://github.com/facebookresearch/detectron2.git@247691a1c292654867deb35cabb27f18d75a1363"
"$PY" -m pip install --no-build-isolation chumpy==0.70
uv pip install --python "$PY" -r "$REQS" requests
"$PY" -c "import torch, detectron2, smplx, pyrender, fastapi; print('env ok', torch.__version__, detectron2.__version__)"
