"""
End-to-end check of the ML1 worker contract against a RUNNING server, with real inference.

    set ML1_API_TOKEN=<same token the server uses>
    python test_api_contract.py <photo_folder> <height_cm> [http://localhost:8000]

<photo_folder> must contain front/back/left/right (.jpg/.jpeg/.png/.webp).
The token is read from the environment and never printed.
"""
import glob
import os
import sys
import time
import uuid

import requests

folder, height = sys.argv[1], sys.argv[2]
base = sys.argv[3] if len(sys.argv) > 3 else "http://localhost:8000"
token = os.environ["ML1_API_TOKEN"]
auth = {"Authorization": f"Bearer {token}"}
failures = 0


def check(cond, msg):
    global failures
    print(("PASS " if cond else "FAIL ") + msg)
    failures += 0 if cond else 1


def files():
    out = {}
    for view in ("front", "back", "left", "right"):
        path = next(p for p in glob.glob(os.path.join(folder, view + ".*")) if not p.endswith(".json"))
        out[view] = (os.path.basename(path), open(path, "rb").read())
    return out


r = requests.get(f"{base}/health")
check(r.status_code == 200 and r.json().get("ok") is True, "GET /health -> 200 {ok: true} without a token")

key = str(uuid.uuid4())
r = requests.post(f"{base}/twins", files=files(), data={"height_cm": height}, headers={"Idempotency-Key": key})
check(r.status_code == 401, f"POST without token -> 401 (got {r.status_code})")
r = requests.post(f"{base}/twins", files=files(), data={"height_cm": height},
                  headers={"Authorization": "Bearer wrong", "Idempotency-Key": key})
check(r.status_code == 401, f"POST with wrong token -> 401 (got {r.status_code})")
r = requests.post(f"{base}/twins", files=files(), data={"height_cm": height}, headers={**auth, "Idempotency-Key": "not-a-uuid"})
check(r.status_code == 422, f"bad Idempotency-Key -> 422 (got {r.status_code})")
r = requests.post(f"{base}/twins", files=files(), data={"height_cm": "90"}, headers={**auth, "Idempotency-Key": str(uuid.uuid4())})
check(r.status_code == 422, f"height_cm 90 -> 422 (got {r.status_code})")
bad = files(); bad["front"] = ("front.jpg", b"this is not an image")
r = requests.post(f"{base}/twins", files=bad, data={"height_cm": height}, headers={**auth, "Idempotency-Key": str(uuid.uuid4())})
check(r.status_code == 422, f"non-image upload -> 422 (got {r.status_code})")
r = requests.get(f"{base}/twins/{'0' * 32}", headers=auth)
check(r.status_code == 404, f"unknown job -> 404 (got {r.status_code})")

r = requests.post(f"{base}/twins", files=files(), data={"height_cm": height}, headers={**auth, "Idempotency-Key": key})
body = r.json()
job_id = body.get("job_id", "")
check(r.status_code == 202, f"POST -> 202 (got {r.status_code})")
check(len(job_id) == 32 and all(c in "0123456789abcdef" for c in job_id), "job_id is 32 lowercase hex")
check(body.get("status") == "queued", "status is queued")
r2 = requests.post(f"{base}/twins", files=files(), data={"height_cm": height}, headers={**auth, "Idempotency-Key": key})
check(r2.status_code == 202 and r2.json().get("job_id") == job_id, "same Idempotency-Key -> same job_id")
height_value = float(height)
different_height = height_value - 0.1 if height_value >= 175 else height_value + 0.1
r3 = requests.post(f"{base}/twins", files=files(), data={"height_cm": str(different_height)}, headers={**auth, "Idempotency-Key": key})
check(r3.status_code == 409, f"same key, different request -> 409 (got {r3.status_code})")

t0, seen = time.time(), set()
while True:
    s = requests.get(f"{base}/twins/{job_id}", headers=auth).json()
    seen.add(s["status"])
    if s["status"] in ("done", "failed") or time.time() - t0 > 1800:
        break
    time.sleep(5)
print(f"INFO statuses seen: {sorted(seen)}; wall time {time.time() - t0:.0f} s")
check(s["status"] == "done", f"job finished with status {s['status']} {s.get('error') or ''}")
if s["status"] == "done":
    b = s["body"]
    print(f"INFO waist {b['estimated']['waist_cm']:.1f} cm, hips {b['estimated']['hips_cm']:.1f} cm, "
          f"runtime {b.get('runtime_s')} s, peak GPU (PyTorch) {b.get('peak_gpu_memory_mb')} MB, warnings {b.get('warnings')}")
    g = requests.get(f"{base}{s['mesh_url']}", headers=auth)
    check(g.status_code == 200 and g.content[:4] == b"glTF", f"GET body.glb -> 200 glTF ({len(g.content)} bytes)")
    check(g.headers.get("content-type", "").startswith("model/gltf-binary"), "content-type model/gltf-binary")
    out = os.path.join(folder, "api_body.glb")
    open(out, "wb").write(g.content)
    print(f"INFO saved {out}")
r = requests.get(f"{base}/twins/{job_id}/body.glb")
check(r.status_code == 401, f"GET body.glb without token -> 401 (got {r.status_code})")
print("RESULT", "ALL PASSED" if failures == 0 else f"{failures} FAILED")
