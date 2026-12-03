FROM nvidia/cuda:11.8.0-cudnn8-devel-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PYOPENGL_PLATFORM=egl \
    ML1_DETECTOR_DEVICE=cuda \
    ML1_NUM_WORKERS=0 \
    ML1_JOBS_DIR=/var/lib/twin/jobs

RUN apt-get update && apt-get install -y --no-install-recommends \
        python3.10 python3.10-dev python3-pip git build-essential \
        libgl1 libglib2.0-0 libegl1 libxrender1 libturbojpeg \
    && ln -sf /usr/bin/python3.10 /usr/bin/python \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN git clone https://github.com/pixelite1201/CameraHMR.git \
    && cd CameraHMR \
    && git checkout 65d11a0640d23c60f55ec82ae54298e9e7e549e0

COPY requirements-ml1.txt cameraHMR_ml1_changes.patch /tmp/ml1/
RUN pip install --no-cache-dir torch==2.0.0 torchvision==0.15.1 torchaudio==2.0.1 \
        --index-url https://download.pytorch.org/whl/cu118 \
    && pip install --no-cache-dir setuptools==80.9.0 numpy==1.23.5 \
    && pip install --no-cache-dir --no-build-isolation \
        "git+https://github.com/facebookresearch/detectron2.git@247691a1c292654867deb35cabb27f18d75a1363" \
    && pip install --no-cache-dir --no-build-isolation chumpy==0.70 \
    && pip install --no-cache-dir -r /tmp/ml1/requirements-ml1.txt

WORKDIR /app/CameraHMR
RUN git apply /tmp/ml1/cameraHMR_ml1_changes.patch
COPY create_twin.py fuse_views.py api.py ./

EXPOSE 8000
CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8000"]
