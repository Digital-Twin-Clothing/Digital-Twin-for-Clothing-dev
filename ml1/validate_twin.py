"""
Validate a twin produced by create_twin.py (needs only numpy).

    python validate_twin.py <job_dir> [--joints <joints.json>]

<job_dir> must contain body.glb and body.json from create_twin.py. Joint heights are
printed from body.json's "skeleton" when present; --joints is only for older jobs
(a JSON file of the form {"joints": {"pelvis": [x, y, z], ...}}).

Checks body.glb (glTF 2.0 container, finite vertices, SMPL-X topology, Y-up,
meters, height = user height) and body.json (schema, 16 finite betas), and
re-measures waist and hips from the mesh itself.
"""
import argparse
import json
import math
import struct
import sys

import numpy as np

N_VERTS, N_FACES = 10475, 20908
COMPONENT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
N_COMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_glb(path):
    data = open(path, "rb").read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF", "not a GLB file"
    assert version == 2, f"glTF version {version}, expected 2"
    assert length == len(data), "GLB length header does not match file size"
    off, chunks = 12, {}
    while off < len(data):
        clen, ctype = struct.unpack_from("<I4s", data, off)
        chunks[ctype] = data[off + 8: off + 8 + clen]
        off += 8 + clen
    gltf = json.loads(chunks[b"JSON"].decode("utf-8"))
    binary = chunks.get(b"BIN\x00", b"")

    def accessor(i):
        acc = gltf["accessors"][i]
        view = gltf["bufferViews"][acc["bufferView"]]
        dtype = COMPONENT[acc["componentType"]]
        n = N_COMP[acc["type"]]
        start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        arr = np.frombuffer(binary, dtype=dtype, count=acc["count"] * n, offset=start)
        return arr.reshape(acc["count"], n) if n > 1 else arr, acc

    prim = gltf["meshes"][0]["primitives"][0]
    verts, pos_acc = accessor(prim["attributes"]["POSITION"])
    faces, _ = accessor(prim["indices"])
    # apply the node transform if there is a simple matrix (trimesh writes none or identity)
    node = next((n for n in gltf.get("nodes", []) if n.get("mesh") == 0), {})
    if "matrix" in node:
        m = np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
        verts = (np.c_[verts, np.ones(len(verts))] @ m.T)[:, :3]
    return gltf, np.asarray(verts, dtype=np.float64), np.asarray(faces).reshape(-1, 3), pos_acc, node


def slice_loops(verts, faces, y):
    """Intersect the mesh with the plane Y=y; return a list of closed loops (arrays of XZ points)."""
    v = verts[faces]                      # (F, 3, 3)
    d = v[:, :, 1] - y
    segs = []
    for tri, dist in zip(v, d):
        pts = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            if (dist[a] > 0) != (dist[b] > 0):
                t = dist[a] / (dist[a] - dist[b])
                p = tri[a] + t * (tri[b] - tri[a])
                pts.append((round(p[0], 9), round(p[2], 9)))
        if len(pts) == 2:
            segs.append(pts)
    # chain segments into loops
    nbrs = {}
    for a, b in segs:
        nbrs.setdefault(a, []).append(b)
        nbrs.setdefault(b, []).append(a)
    seen, loops = set(), []
    for start in nbrs:
        if start in seen:
            continue
        loop, prev, cur = [start], None, start
        seen.add(start)
        while True:
            nxt = [p for p in nbrs[cur] if p != prev and (p not in seen or (p == start and len(loop) > 2))]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            if cur == start:
                break
            seen.add(cur)
            loop.append(cur)
        loops.append(np.array(loop))
    return loops


def perimeter(points):
    closed = np.vstack([points, points[:1]])
    return float(np.linalg.norm(np.diff(closed, axis=0), axis=1).sum())


def convex_hull(points):
    pts = sorted(map(tuple, points))
    if len(pts) <= 2:
        return np.array(pts)

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return np.array(lower[:-1] + upper[:-1])


def main(job_dir, joints_path=None):
    ok = True

    def check(cond, msg):
        nonlocal ok
        print(("PASS " if cond else "FAIL ") + msg)
        ok &= bool(cond)

    body = json.load(open(f"{job_dir}/body.json"))
    gltf, verts, faces, pos_acc, node = read_glb(f"{job_dir}/body.glb")

    # --- body.json schema
    check(body.get("status") == "done", f"body.json status = {body.get('status')}")
    betas = body.get("fused_betas", [])
    check(len(betas) == 16 and all(math.isfinite(b) for b in betas), "16 finite fused betas")
    for key in ("height_m", "estimated", "units", "up_axis", "mesh_file", "scale_factor"):
        check(key in body, f"body.json has '{key}'")

    # --- GLB container and geometry
    check(gltf["asset"]["version"] == "2.0", "glTF asset version 2.0")
    check("min" in pos_acc and "max" in pos_acc, "POSITION accessor has min/max (required by glTF spec)")
    check(verts.shape == (N_VERTS, 3), f"{verts.shape[0]} vertices (SMPL-X has {N_VERTS})")
    check(faces.shape == (N_FACES, 3), f"{faces.shape[0]} triangles (SMPL-X has {N_FACES})")
    check(np.isfinite(verts).all(), "all vertex coordinates finite")
    check(int(faces.max()) < len(verts) and int(faces.min()) >= 0, "face indices in range")
    has_skin = bool(gltf.get("skins"))
    print(f"INFO skins in GLB: {len(gltf.get('skins', []))}, animations: {len(gltf.get('animations', []))}, "
          f"node transform: {'matrix' if 'matrix' in node else 'none'}")

    ext = verts.max(0) - verts.min(0)
    print(f"INFO extent x={ext[0]:.3f} y={ext[1]:.3f} z={ext[2]:.3f} m")
    check(ext[1] == ext.max(), "Y is the tallest axis (Y-up)")
    head_y = verts[:, 1].max()
    check(verts[verts[:, 1] > head_y - 0.15, 1].mean() > verts[:, 1].mean(), "head at +Y (not upside down)")
    target = body["height_m"]["value"]
    check(abs(ext[1] - target) < 0.005, f"mesh height {ext[1]:.4f} m vs entered {target} m (diff {abs(ext[1]-target)*1000:.1f} mm)")
    check(0.5 < ext[1] < 2.6, "units are meters (height in human range)")
    arm_span = ext[0]
    check(arm_span > 0.8 * ext[1], f"T-pose: arm span {arm_span:.3f} m >= 0.8 x height")

    # --- measurements re-derived from the mesh at the heights create_twin reports
    method = body.get("measurement_method", {})
    floor = verts[:, 1].min()
    for name in ("waist", "hips"):
        h = method.get(f"{name}_height_above_floor_m")
        reported = body["estimated"].get(f"{name}_cm")
        if h is None or reported is None:
            check(False, f"{name}: body.json reports a value and the height it was measured at")
            continue
        loops = slice_loops(verts, faces, floor + h)
        girth = perimeter(convex_hull(max(loops, key=perimeter))) * 100
        print(f"INFO {name}: reported {reported:.1f} cm at {h:.3f} m ({h / ext[1] * 100:.1f}% of height); "
              f"independent re-measurement {girth:.1f} cm; slice loops {len(loops)}")
        check(len(loops) == 1, f"{name} slice is one closed loop (no arms/legs cut)")
        check(abs(girth - reported) < 0.5, f"{name}: reported value matches independent re-measurement")
    joints = None
    if joints_path:
        joints = json.load(open(joints_path))["joints"]
    elif "skeleton" in body:
        joints = dict(zip(body["skeleton"]["joint_names"], body["skeleton"]["positions_m"]))
    if joints:
        for jn in ("pelvis", "left_hip", "spine1", "spine2"):
            print(f"INFO joint {jn}: {joints[jn][1] - floor:.3f} m above floor")
    # girth profile, so a reviewer can see where the narrowest/widest torso slices are
    prof = []
    for frac in np.arange(0.40, 0.72, 0.02):
        loops = slice_loops(verts, faces, floor + frac * ext[1])
        if loops:
            prof.append(f"{frac*100:.0f}%:{perimeter(convex_hull(max(loops, key=perimeter)))*100:.1f}" + ("" if len(loops) == 1 else f"({len(loops)} loops)"))
    print("INFO girth profile (height %: cm) " + "  ".join(prof))
    print("RESULT", "ALL CHECKS PASSED" if ok else "SOME CHECKS FAILED")
    return ok


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Validate body.glb and body.json in a create_twin.py job folder (needs only numpy).")
    parser.add_argument("job_dir", help="job folder containing body.glb and body.json")
    parser.add_argument("--joints", metavar="JOINTS_JSON",
                        help='optional {"joints": {name: [x, y, z]}} file for jobs made before body.json had "skeleton"')
    args = parser.parse_args()
    sys.exit(0 if main(args.job_dir, args.joints) else 1)
