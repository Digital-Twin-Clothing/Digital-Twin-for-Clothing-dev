#!/usr/bin/env python3
"""
Builds public/models/human-body.json: a realistic, reshapeable human body for the
3D try-on, from MakeHuman's base mesh and shape targets.

Source: https://github.com/makehumancommunity/makehuman (pinned below). MakeHuman
releases its assets (base mesh, targets, skeleton weights) under CC0 1.0, and states
it makes no claim over anything built from them (see makehuman/license.txt there).

What goes in the file (all little-endian, base64-encoded typed arrays):
  positions  Float32, every vertex of the base mesh, in decimetres (MakeHuman units)
  meshes     triangle indices (Uint16) for: body, eyes, tights (a smooth body-suit
             shell used for garments) and skirt (a skirt shell used for dresses)
  parts      Uint8 per vertex: which body part it belongs to (from the skeleton weights)
  armWeights Uint8 per vertex and side (0-255): how much the vertex follows the arm,
             so the arms can be lowered from MakeHuman's A-pose without creasing
  targets    sparse shape deltas (Uint16 indices + Int16 deltas with a scale)
  joints     vertex lists whose centre is a joint (shoulder, elbow, knee...)
  measures   MakeHuman's own tape-measure vertex loops (bust, waist, hips...)

Run from the repository root:  python3 scripts/build_body_asset.py
Needs only the Python standard library and an internet connection.
"""

from __future__ import annotations

import base64
import json
import math
import os
import re
import struct
import sys
import urllib.request

SHA = "a8bc2d54ff0ac92e78ff71431b1023eda42bf482"
RAW = f"https://raw.githubusercontent.com/makehumancommunity/makehuman/{SHA}/makehuman"
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "models", "human-body.json")

# Shape targets we use. MakeHuman puts the female/male difference in its ethnicity
# targets; like MakeHuman's default we blend all three equally. The "universal"
# targets change build (min/max weight); the average-weight ones are empty by design.
# Measure targets fine-tune girths.
MACRO = [
    f"macrodetails/{ethnicity}-{sex}-young.target"
    for ethnicity in ("african", "asian", "caucasian")
    for sex in ("female", "male")
] + [
    f"macrodetails/universal-{sex}-young-averagemuscle-{weight}.target"
    for sex in ("female", "male")
    for weight in ("minweight", "maxweight")
]
MEASURE = [
    f"measure/measure-{m}-circ-{d}.target"
    for m in ("bust", "underbust", "waist", "hips", "thigh", "upperarm")
    for d in ("decr", "incr")
]

JOINTS = [
    "neck", "head", "pelvis", "spine-1", "spine-2", "spine-3", "spine-4",
    "l-clavicle", "r-clavicle", "l-shoulder", "r-shoulder", "l-elbow", "r-elbow", "l-hand", "r-hand",
    "l-upper-leg", "r-upper-leg", "l-knee", "r-knee", "l-ankle", "r-ankle", "ground",
]
MEASURES = ["bust", "underbust", "waist", "hips", "thigh", "upperarm"]

# Body parts, from skeleton bone names. Order matters: first match wins.
PART_NAMES = [
    "unknown", "torso", "neck", "head",
    "upperarm-l", "upperarm-r", "lowerarm-l", "lowerarm-r", "hand-l", "hand-r",
    "upperleg-l", "upperleg-r", "lowerleg-l", "lowerleg-r", "foot-l", "foot-r",
]
PART_RULES = [
    (r"^neck", "neck"),
    (r"^(head|jaw|eye|tongue|levator|oris|orbicularis|temporalis|risorius|special|nose|cheek|ear)", "head"),
    (r"^upperarm", "upperarm"),
    (r"^lowerarm", "lowerarm"),
    (r"^(wrist|metacarpal|finger|thumb)", "hand"),
    (r"^upperleg", "upperleg"),
    (r"^lowerleg", "lowerleg"),
    (r"^(foot|toe)", "foot"),
    (r"^(root|spine|clavicle|shoulder|breast|pelvis)", "torso"),
]


def fetch(path: str) -> str:
    with urllib.request.urlopen(f"{RAW}/{path}", timeout=60) as r:
        return r.read().decode("utf-8")


def b64(fmt: str, values) -> str:
    return base64.b64encode(struct.pack(f"<{len(values)}{fmt}", *values)).decode("ascii")


def part_of_bone(bone: str) -> str | None:
    side = "-l" if bone.endswith(".L") else "-r" if bone.endswith(".R") else ""
    for pattern, part in PART_RULES:
        if re.search(pattern, bone):
            return part + side if part not in ("torso", "neck", "head") else part
    return None


def main() -> None:
    print("downloading base mesh…", file=sys.stderr)
    obj = fetch("data/3dobjs/base.obj")
    positions: list[tuple[float, float, float]] = []
    faces: dict[str, list[int]] = {"body": [], "eyes": [], "tights": [], "skirt": []}
    group_verts: dict[str, set[int]] = {}
    group = None
    wanted = {"body": "body", "helper-l-eye": "eyes", "helper-r-eye": "eyes", "helper-tights": "tights", "helper-skirt": "skirt"}
    for line in obj.splitlines():
        if line.startswith("v "):
            positions.append(tuple(float(x) for x in line.split()[1:4]))
        elif line.startswith("g "):
            group = line.split()[1]
        elif line.startswith("f ") and group:
            idx = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            group_verts.setdefault(group, set()).update(idx)
            if group in wanted:
                for k in range(1, len(idx) - 1):  # fan-triangulate quads
                    faces[wanted[group]] += [idx[0], idx[k], idx[k + 1]]
    print(f"  {len(positions)} vertices", file=sys.stderr)

    joints = {j: sorted(group_verts[f"joint-{j}"]) for j in JOINTS}
    keep = set().union(*(set(f) for f in faces.values()), *(set(v) for v in joints.values()))

    print("downloading skeleton weights…", file=sys.stderr)
    weights = json.loads(fetch("data/rigs/default_weights.mhw"))["weights"]
    score: dict[int, dict[str, float]] = {}
    for bone, pairs in weights.items():
        part = part_of_bone(bone)
        if not part:
            continue
        for v, w in pairs:
            score.setdefault(v, {}).setdefault(part, 0.0)
            score[v][part] += w
    parts = [0] * len(positions)
    for v, s in score.items():
        parts[v] = PART_NAMES.index(max(s, key=s.get))

    # How much each vertex moves with the left/right arm (half of the shoulder bone too).
    arm = {"L": [0.0] * len(positions), "R": [0.0] * len(positions)}
    for bone, pairs in weights.items():
        side = bone[-1] if bone[-2:] in (".L", ".R") else None
        if not side:
            continue
        if re.match(r"^(upperarm|lowerarm|wrist|metacarpal|finger|thumb)", bone):
            factor = 1.0
        elif re.match(r"^shoulder", bone):
            factor = 0.5
        else:
            continue
        for v, w in pairs:
            arm[side][v] += w * factor

    # Shells (tights, skirt, eyes) get the part of the nearest labelled body vertex.
    body = sorted(set(faces["body"]))
    cell = 0.5
    grid: dict[tuple[int, int, int], list[int]] = {}
    for v in body:
        if parts[v]:
            x, y, z = positions[v]
            grid.setdefault((int(x // cell), int(y // cell), int(z // cell)), []).append(v)
    for v in sorted(keep - set(body)):
        x, y, z = positions[v]
        cx, cy, cz = int(x // cell), int(y // cell), int(z // cell)
        best, best_d = None, math.inf
        for r in range(1, 6):
            for dx in range(-r, r + 1):
                for dy in range(-r, r + 1):
                    for dz in range(-r, r + 1):
                        for b in grid.get((cx + dx, cy + dy, cz + dz), ()):
                            d = math.dist(positions[b], positions[v])
                            if d < best_d:
                                best, best_d = b, d
            if best is not None:
                break
        parts[v] = parts[best] if best is not None else 0
        for side in ("L", "R"):
            arm[side][v] = arm[side][best] if best is not None else 0.0

    print("downloading measurement loops…", file=sys.stderr)
    ruler = fetch("plugins/0_modeling_a_measurement.py")
    measures = {}
    for name in MEASURES:
        m = re.search(rf"Measures\['measure/measure-{name}-circ-decr\|incr'\]\s*=\s*\[([0-9,\s]+)\]", ruler)
        loop = [int(x) for x in m.group(1).replace(" ", "").split(",") if x]
        if loop[0] != loop[-1]:
            loop.append(loop[0])  # close the tape
        measures[name] = loop

    targets = {}
    for path in MACRO + MEASURE:
        print(f"downloading {path}…", file=sys.stderr)
        idx, deltas = [], []
        for line in fetch(f"data/targets/{path}").splitlines():
            if not line.strip() or line.startswith("#"):
                continue
            i, dx, dy, dz = line.split()
            if int(i) in keep:
                idx.append(int(i))
                deltas += [float(dx), float(dy), float(dz)]
        if not idx:
            print(f"  (empty, skipped)", file=sys.stderr)
            continue
        scale = max(max(abs(d) for d in deltas), 1e-9) / 32767
        name = path.split("/")[-1][: -len(".target")]
        targets[name] = {
            "idx": b64("H", idx),
            "delta": b64("h", [round(d / scale) for d in deltas]),
            "scale": scale,
        }

    asset = {
        "source": f"MakeHuman base mesh, targets and skeleton weights, CC0 1.0, github.com/makehumancommunity/makehuman@{SHA}",
        "unitsPerMetre": 10,
        "vertexCount": len(positions),
        "positions": b64("f", [c for p in positions for c in p]),
        "meshes": {k: b64("H", v) for k, v in faces.items()},
        "partNames": PART_NAMES,
        "parts": base64.b64encode(bytes(parts)).decode("ascii"),
        "armWeights": {
            side: base64.b64encode(bytes(min(255, round(w * 255)) for w in arm[side])).decode("ascii")
            for side in ("L", "R")
        },
        "joints": joints,
        "measures": measures,
        "targets": targets,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(asset, f, separators=(",", ":"))
    print(f"wrote {os.path.relpath(OUT)} ({os.path.getsize(OUT) // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
