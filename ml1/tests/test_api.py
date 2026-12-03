"""
Worker contract tests for api.py with the model stubbed out (no CameraHMR, weights or GPU).
Run in the ML1 environment:  pip install -r requirements-test.txt  then  pytest ml1/tests
"""
import io
import json
import os
import re
import sys
import time
import types
import uuid

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("httpx")  # needed by FastAPI's TestClient
from PIL import Image  # noqa: E402

TOKEN = "test-token-not-a-secret"


def fake_create_twin(job_dir):
    # Stands in for the real pipeline: writes the two outputs the worker serves
    with open(os.path.join(job_dir, "body.glb"), "wb") as f:
        f.write(b"glTF" + b"\0" * 16)
    body = {"status": "done", "error": None, "units": {"mesh": "m"}, "up_axis": "y", "rigged": False}
    with open(os.path.join(job_dir, "body.json"), "w") as f:
        json.dump(body, f)
    return body


@pytest.fixture()
def client(tmp_path, monkeypatch):
    stub = types.ModuleType("create_twin")
    stub.MIN_HEIGHT_CM, stub.MAX_HEIGHT_CM = 100, 250
    stub.VIEWS = ["front", "back", "left", "right"]
    stub.create_twin = fake_create_twin
    stub.TwinInputError = ValueError  # the worker API reports these to the person as they are
    stub.warm_models = lambda: None  # the real one loads the models at start-up
    monkeypatch.setitem(sys.modules, "create_twin", stub)
    monkeypatch.setenv("ML1_JOBS_DIR", str(tmp_path / "jobs"))
    monkeypatch.setenv("ML1_API_TOKEN", TOKEN)
    sys.modules.pop("api", None)
    import api
    from fastapi.testclient import TestClient

    return TestClient(api.app)


def image_bytes(fmt):
    buf = io.BytesIO()
    Image.new("RGB", (64, 128), (120, 100, 90)).save(buf, format=fmt)
    return buf.getvalue()


def photos(fmt="JPEG", ext="jpg", **override):
    data = image_bytes(fmt)
    mime = "image/jpeg" if ext in ("jpg", "jpeg") else f"image/{ext}"  # the worker trusts the declared type
    files = {v: (f"{v}.{ext}", data, mime) for v in ("front", "back", "left", "right")}
    files.update(override)
    return files


def post(client, files=None, height="175", key=None, token=TOKEN):
    headers = {"Idempotency-Key": key or str(uuid.uuid4())}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    return client.post("/twins", files=files or photos(), data={"height_cm": height}, headers=headers)


def wait_done(client, job_id):
    for _ in range(100):
        body = client.get(f"/twins/{job_id}", headers={"Authorization": f"Bearer {TOKEN}"}).json()
        if body["status"] in ("done", "failed"):
            return body
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_health_needs_no_token(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json() == {"ok": True}


def test_create_returns_202_and_hex_job_id(client):
    r = post(client)
    assert r.status_code == 202
    assert re.fullmatch(r"[0-9a-f]{32}", r.json()["job_id"])
    assert r.json()["status"] == "queued"


@pytest.mark.parametrize("fmt,ext", [("JPEG", "jpg"), ("PNG", "png"), ("WEBP", "webp")])
def test_accepts_jpeg_png_webp(client, fmt, ext):
    assert post(client, files=photos(fmt, ext)).status_code == 202


def test_full_job_lifecycle_and_glb_download(client):
    job_id = post(client).json()["job_id"]
    body = wait_done(client, job_id)
    assert body["status"] == "done" and body["mesh_url"] == f"/twins/{job_id}/body.glb"
    r = client.get(body["mesh_url"], headers={"Authorization": f"Bearer {TOKEN}"})
    assert r.status_code == 200 and r.content[:4] == b"glTF"
    assert r.headers["content-type"].startswith("model/gltf-binary")


@pytest.mark.parametrize("token", [None, "wrong"])
def test_rejects_missing_or_wrong_token(client, token):
    assert post(client, token=token).status_code == 401
    assert client.get(f"/twins/{'0' * 32}").status_code == 401


def test_refuses_to_run_without_configured_token(client, monkeypatch):
    monkeypatch.delenv("ML1_API_TOKEN")
    assert post(client).status_code == 503


@pytest.mark.parametrize("height", ["99.9", "250.1", "abc"])
def test_rejects_bad_height(client, height):
    assert post(client, height=height).status_code == 422


def test_rejects_non_image_and_gif(client):
    assert post(client, files=photos(front=("front.jpg", b"not an image", "image/jpeg"))).status_code == 422
    assert post(client, files=photos(front=("front.gif", image_bytes("GIF"), "image/gif"))).status_code == 422


def test_rejects_photo_over_10_mb(client):
    big = image_bytes("JPEG") + b"\0" * (10 * 1024 * 1024)
    assert post(client, files=photos(front=("front.jpg", big, "image/jpeg"))).status_code == 413


def test_rejects_missing_photo(client):
    files = photos()
    del files["right"]
    assert post(client, files=files).status_code == 422


def test_idempotency_key(client):
    key = str(uuid.uuid4())
    first = post(client, key=key)
    again = post(client, key=key)
    assert again.status_code == 202 and again.json()["job_id"] == first.json()["job_id"]
    assert post(client, key=key, height="180").status_code == 409
    assert post(client, key="not-a-uuid").status_code == 400  # the key must be a UUID


def test_unknown_or_malformed_job_id(client):
    auth = {"Authorization": f"Bearer {TOKEN}"}
    assert client.get(f"/twins/{'a' * 32}", headers=auth).status_code == 404
    assert client.get("/twins/..%2F..%2Fetc", headers=auth).status_code == 404
