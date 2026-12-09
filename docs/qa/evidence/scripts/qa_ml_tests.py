"""QA-ML-01 to QA-ML-05: black-box tests of the avatar worker API (ml1/api.py).

Run against a worker that is already started, for example:
    python qa_ml_tests.py --url http://127.0.0.1:8000 --token "$ML1_API_TOKEN" \
        --photos /content/photos --height 175 --gpu "Tesla T4"

The shareable summary has no photos and no body measurements: only status codes, pass or fail,
timings and the height error. Measurements are printed separately, for the tester's eyes only.
"""
import argparse
import io
import json
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import requests
import trimesh
from PIL import Image

VIEWS = ["front", "back", "left", "right"]
MIME = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
GIRTH_KEYS = ["waist_cm", "hips_cm", "chest_cm", "neck_cm", "thigh_cm", "calf_cm",
              "shoulder_width_cm", "arm_length_cm", "inseam_cm"]
# Wide adult ranges: a value outside them means the body is clearly wrong, not that the person is unusual.
PLAUSIBLE_CM = {"waist_cm": (45, 170), "hips_cm": (60, 180), "chest_cm": (60, 180), "neck_cm": (25, 65),
                "thigh_cm": (30, 100), "calf_cm": (20, 65), "shoulder_width_cm": (25, 65),
                "arm_length_cm": (35, 95), "inseam_cm": (45, 110)}

results = []


def record(test_id, name, ok, expected, actual):
    status = ok if isinstance(ok, str) else ("Pass" if ok else "Fail")
    results.append({"id": test_id, "check": name, "result": status, "expected": expected, "actual": actual})
    print(f"[{status:7}] {test_id} {name}: {actual}")


def load_photos(folder):
    photos = {}
    for view in VIEWS:
        matches = [p for p in Path(folder).iterdir() if p.stem.lower() == view and p.suffix.lower() in MIME]
        if len(matches) != 1:
            raise SystemExit(f"Put exactly one photo named {view}.jpg / .png / .webp in {folder}")
        photos[view] = (matches[0].name, matches[0].read_bytes(), MIME[matches[0].suffix.lower()])
    return photos


def tiny_jpeg():
    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), (128, 128, 128)).save(buffer, "JPEG")
    return buffer.getvalue()


def files_for(photos, replace=None):
    files = {view: photos[view] for view in VIEWS}
    if replace:
        files.update(replace)
    return files


def post(url, token, photos, height, key="new", replace=None, timeout=120):
    headers = {}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    if key == "new":
        key = str(uuid.uuid4())
    if key is not None:
        headers["Idempotency-Key"] = key
    return requests.post(f"{url}/twins", headers=headers, data={"height_cm": str(height)},
                         files=files_for(photos, replace), timeout=timeout)


def wait_for(url, token, job_id, limit_s):
    start = time.perf_counter()
    while time.perf_counter() - start < limit_s:
        job = requests.get(f"{url}/twins/{job_id}", headers={"Authorization": f"Bearer {token}"}, timeout=30).json()
        if job.get("status") in {"done", "failed"}:
            return job, time.perf_counter() - start
        time.sleep(1)
    return {"status": "timeout"}, time.perf_counter() - start


def mesh_height_cm(glb_bytes):
    scene = trimesh.load(io.BytesIO(glb_bytes), file_type="glb", force="scene")
    low, high = scene.bounds
    return (high[1] - low[1]) * 100.0  # body.json says up_axis is y, units metres


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--token", required=True)
    parser.add_argument("--photos", required=True)
    parser.add_argument("--height", type=float, required=True)
    parser.add_argument("--gpu", default="unknown")
    parser.add_argument("--runs", type=int, default=3, help="builds to time for QA-ML-05")
    parser.add_argument("--limit", type=int, default=900, help="seconds to wait for one build")
    parser.add_argument("--out", default="qa-ml-results.json")
    args = parser.parse_args()
    url, token = args.url.rstrip("/"), args.token
    photos = load_photos(args.photos)
    small = {view: (f"{view}.jpg", tiny_jpeg(), "image/jpeg") for view in VIEWS}

    # QA-ML-01: health and token
    r = requests.get(f"{url}/health", timeout=30)
    record("QA-ML-01", "GET /health", r.status_code == 200 and r.json() == {"ok": True},
           "200 {\"ok\": true}", f"{r.status_code} {r.text.strip()}")
    r = post(url, None, small, 175)
    record("QA-ML-01", "POST /twins with no token", r.status_code == 401, "401", str(r.status_code))
    r = post(url, "wrong-" + uuid.uuid4().hex, small, 175)
    record("QA-ML-01", "POST /twins with a wrong token", r.status_code == 401, "401", str(r.status_code))

    # QA-ML-04: input validation (checked before any GPU work starts)
    pdf = ("front.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n", "application/pdf")
    disguised = ("front.jpg", pdf[1], "image/jpeg")
    big = ("front.jpg", b"\xff\xd8\xff\xe0" + b"\0" * (11 * 1024 * 1024), "image/jpeg")
    cases = [
        ("height 99", dict(height=99), 422),
        ("height 251", dict(height=251), 422),
        ("a PDF instead of a photo", dict(replace={"front": pdf}), 422),
        ("a PDF named .jpg (declared as JPEG)", dict(replace={"front": disguised}), 422),
        ("an 11 MB photo", dict(replace={"front": big}), 413),
        ("no Idempotency-Key", dict(key=None), 400),
        ("Idempotency-Key 'abc'", dict(key="abc"), 400),
    ]
    for name, kwargs, expected in cases:
        r = post(url, token, small, kwargs.pop("height", 175), **kwargs)
        record("QA-ML-04", name, r.status_code == expected, str(expected), f"{r.status_code} {r.json().get('detail', '')}")

    # QA-ML-02: a real build from the four photos
    key = str(uuid.uuid4())
    submitted = time.perf_counter()
    r = post(url, token, photos, args.height, key=key)
    job_id = r.json().get("job_id") if r.status_code == 202 else None
    record("QA-ML-02", "POST /twins with four photos", r.status_code == 202 and bool(job_id),
           "202 with a job ID", f"{r.status_code} job_id={'yes' if job_id else 'no'}")
    timings = []
    body, glb = {}, b""
    if job_id:
        job, _ = wait_for(url, token, job_id, args.limit)
        wall = time.perf_counter() - submitted
        body = job.get("body") or {}
        record("QA-ML-02", "job finishes", job.get("status") == "done", "status done",
               f"status {job.get('status')}" + (f", error: {job.get('error')}" if job.get("error") else ""))
        if job.get("status") == "done":
            timings.append({"wall_s": round(wall, 1), "runtime_s": body.get("runtime_s"),
                            "peak_gpu_memory_mb": body.get("peak_gpu_memory_mb")})
            g = requests.get(f"{url}/twins/{job_id}/body.glb", headers={"Authorization": f"Bearer {token}"}, timeout=60)
            glb = g.content
            record("QA-ML-02", "body.glb is served", g.status_code == 200 and g.headers.get("content-type", "").startswith("model/gltf-binary") and glb[:4] == b"glTF",
                   "200 model/gltf-binary", f"{g.status_code} {g.headers.get('content-type')}, {len(glb) // 1024} KB, GLB signature {'ok' if glb[:4] == b'glTF' else 'missing'}")
            skeleton = body.get("skeleton") or {}
            names, parents, positions = (skeleton.get(k) or [] for k in ("joint_names", "parents", "positions_m"))
            record("QA-ML-02", "body.json has a 22-joint skeleton",
                   len(names) == len(parents) == len(positions) == 22 and names[:1] == ["pelvis"],
                   "22 joints, starting at pelvis", f"{len(names)} names, {len(parents)} parents, {len(positions)} positions")
            estimated = body.get("estimated") or {}
            missing = [k for k in GIRTH_KEYS if not isinstance(estimated.get(k), (int, float))]
            record("QA-ML-02", "body.json has the 9 measurements", not missing, "9 numbers",
                   "all present" if not missing else f"missing: {', '.join(missing)}")
            if body.get("warnings"):
                print("  warnings from the worker:", *body["warnings"], sep="\n   - ")

        # Idempotency: same key and same request gives the same job; same key, other height gives 409
        r = post(url, token, photos, args.height, key=key)
        record("QA-ML-04", "same Idempotency-Key, same request", r.status_code == 202 and r.json().get("job_id") == job_id,
               "202, same job ID", f"{r.status_code} same job: {r.json().get('job_id') == job_id}")
        r = post(url, token, photos, args.height + 1, key=key)
        record("QA-ML-04", "same Idempotency-Key, different height", r.status_code == 409, "409", str(r.status_code))

    # QA-ML-03: height of the built mesh and plausible girths
    private = {}
    if glb:
        measured = mesh_height_cm(glb)
        error = measured - args.height
        record("QA-ML-03", "mesh height matches the height sent", abs(error) <= 1.0, "within 1 cm",
               f"off by {error:+.2f} cm")
        estimated = body.get("estimated") or {}
        odd = [k for k, (low, high) in PLAUSIBLE_CM.items()
               if isinstance(estimated.get(k), (int, float)) and not low <= estimated[k] <= high]
        record("QA-ML-03", "measurements are in plausible adult ranges", not odd, "all within wide adult ranges",
               "all plausible" if not odd else f"outside range: {', '.join(odd)}")
        private = {"mesh_height_cm": round(measured, 1), **{k: estimated.get(k) for k in GIRTH_KEYS}}
    else:
        record("QA-ML-03", "mesh height matches the height sent", False, "within 1 cm", "no body was built")

    # QA-ML-05: build time, repeated
    for run in range(2, args.runs + 1) if job_id and glb else []:
        start = time.perf_counter()
        r = post(url, token, photos, args.height)
        if r.status_code != 202:
            break
        job, _ = wait_for(url, token, r.json()["job_id"], args.limit)
        if job.get("status") != "done":
            break
        b = job.get("body") or {}
        timings.append({"wall_s": round(time.perf_counter() - start, 1), "runtime_s": b.get("runtime_s"),
                        "peak_gpu_memory_mb": b.get("peak_gpu_memory_mb")})
    if timings:
        record("QA-ML-05", f"build time on {args.gpu}", "Observed", "observation only",
               "; ".join(f"run {i + 1}: {t['wall_s']} s submit to done (worker {t['runtime_s']} s, peak GPU {t['peak_gpu_memory_mb']} MB)"
                         for i, t in enumerate(timings)))
    else:
        record("QA-ML-05", f"build time on {args.gpu}", "Not run", "observation only", "no successful build")

    summary = {"run_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "gpu": args.gpu,
               "worker_commit": "dev main 6a1d38d (ml1/ unchanged since)", "results": results, "timings": timings}
    Path(args.out).write_text(json.dumps(summary, indent=2))

    print("\n=== Shareable summary (no photos, no measurements): copy everything below ===\n")
    print(f"GPU: {args.gpu}. Run at {summary['run_at']}. Worker code: {summary['worker_commit']}.\n")
    print("| Test | Check | Result | Expected | Actual |\n|---|---|---|---|---|")
    for item in results:
        print(f"| {item['id']} | {item['check']} | {item['result']} | {item['expected']} | {item['actual'].replace('|', '/')} |")
    if private:
        print("\n=== For your eyes only (do not share): the measured body ===")
        for k, v in private.items():
            print(f"  {k}: {v}")


if __name__ == "__main__":
    main()
