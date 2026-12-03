"""
Zero-dependency (NumPy-only) .OBJ and binary glTF 2.0 (.GLB) I/O utilities.

Supports:
- Wavefront .obj loading, normalization (meters, Y-up, floor y=0), and export
- Binary glTF 2.0 (.glb) export with POSITION, NORMAL, TEXCOORD_0, JOINTS_0,
  WEIGHTS_0, optional COLOR_0 (fit heat-map), embedded PNG textures, PBR materials,
  and a 22-joint SMPL-X-compatible skeleton skin.
- Multi-primitive & interleaved-stride .GLB loading and in-place geometry patching
  while preserving all original PBR materials, textures, and samplers.
"""

from __future__ import annotations

import json
import struct
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

# Canonical 22-joint SMPL-X body skeleton (meters, Y-up, floor at y=0, 1.72m neutral A-pose)
SMPLX_JOINT_NAMES: List[str] = [
    "pelvis",         # 0
    "left_hip",       # 1
    "right_hip",      # 2
    "spine1",         # 3
    "left_knee",      # 4
    "right_knee",     # 5
    "spine2",         # 6
    "left_ankle",     # 7
    "right_ankle",    # 8
    "spine3",         # 9
    "left_foot",      # 10
    "right_foot",     # 11
    "neck",           # 12
    "left_collar",    # 13
    "right_collar",   # 14
    "head",           # 15
    "left_shoulder",  # 16
    "right_shoulder", # 17
    "left_elbow",     # 18
    "right_elbow",    # 19
    "left_wrist",     # 20
    "right_wrist",    # 21
]

SMPLX_PARENTS: List[int] = [
    -1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19
]

SMPLX_REST_JOINTS: np.ndarray = np.array([
    [ 0.00, 0.94, 0.00],  # 0  pelvis
    [ 0.09, 0.87, 0.00],  # 1  left_hip
    [-0.09, 0.87, 0.00],  # 2  right_hip
    [ 0.00, 1.05, 0.00],  # 3  spine1
    [ 0.09, 0.49, 0.00],  # 4  left_knee
    [-0.09, 0.49, 0.00],  # 5  right_knee
    [ 0.00, 1.20, 0.00],  # 6  spine2
    [ 0.09, 0.08, 0.00],  # 7  left_ankle
    [-0.09, 0.08, 0.00],  # 8  right_ankle
    [ 0.00, 1.35, 0.00],  # 9  spine3
    [ 0.09, 0.02, 0.08],  # 10 left_foot
    [-0.09, 0.02, 0.08],  # 11 right_foot
    [ 0.00, 1.48, 0.00],  # 12 neck
    [ 0.08, 1.41, 0.00],  # 13 left_collar
    [-0.08, 1.41, 0.00],  # 14 right_collar
    [ 0.00, 1.60, 0.00],  # 15 head
    [ 0.19, 1.41, 0.00],  # 16 left_shoulder
    [-0.19, 1.41, 0.00],  # 17 right_shoulder
    [ 0.36, 1.24, 0.00],  # 18 left_elbow (A-pose)
    [-0.36, 1.24, 0.00],  # 19 right_elbow (A-pose)
    [ 0.50, 1.06, 0.00],  # 20 left_wrist (A-pose)
    [-0.50, 1.06, 0.00],  # 21 right_wrist (A-pose)
], dtype=np.float32)

SMPLX_TPOSE_JOINTS: np.ndarray = SMPLX_REST_JOINTS.copy()
SMPLX_TPOSE_JOINTS[16] = [0.18, 1.41, 0.00]
SMPLX_TPOSE_JOINTS[17] = [-0.18, 1.41, 0.00]
SMPLX_TPOSE_JOINTS[18] = [0.43, 1.41, 0.00]
SMPLX_TPOSE_JOINTS[19] = [-0.43, 1.41, 0.00]
SMPLX_TPOSE_JOINTS[20] = [0.68, 1.41, 0.00]
SMPLX_TPOSE_JOINTS[21] = [-0.68, 1.41, 0.00]


@dataclass
class MeshData:
    vertices: np.ndarray                         # (V, 3) float32
    faces: np.ndarray                            # (F, 3) uint32
    normals: Optional[np.ndarray] = None         # (V, 3) float32
    uvs: Optional[np.ndarray] = None             # (V, 2) float32
    joints: Optional[np.ndarray] = None          # (V, 4) uint16
    weights: Optional[np.ndarray] = None         # (V, 4) float32
    colors: Optional[np.ndarray] = None          # (V, 4) float32 RGBA
    texture_png: Optional[bytes] = None          # Embedded PNG albedo texture
    base_color: Tuple[float, float, float, float] = (0.75, 0.75, 0.78, 1.0)
    metallic: float = 0.0
    roughness: float = 0.85
    name: str = "mesh"
    extras: Dict[str, Any] = field(default_factory=dict)


def compute_vertex_normals(vertices: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """Compute area-weighted smooth vertex normals."""
    v = vertices.astype(np.float64)
    v0 = v[faces[:, 0]]
    v1 = v[faces[:, 1]]
    v2 = v[faces[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(v)
    np.add.at(vn, faces[:, 0], fn)
    np.add.at(vn, faces[:, 1], fn)
    np.add.at(vn, faces[:, 2], fn)
    norms = np.linalg.norm(vn, axis=1, keepdims=True)
    norms = np.where(norms < 1e-12, 1.0, norms)
    return (vn / norms).astype(np.float32)


def compute_smplx_skin_weights(
    vertices: np.ndarray,
    joint_positions: np.ndarray = SMPLX_REST_JOINTS,
    k: int = 4,
    sigma: float = 0.14,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Compute smooth inverse-distance Gaussian skinning weights to the 22 SMPL-X
    joints, returning (JOINTS_0 uint16[V, 4], WEIGHTS_0 float32[V, 4]).
    """
    diff = vertices[:, None, :] - joint_positions[None, :, :]
    dists = np.linalg.norm(diff, axis=2)

    idx = np.argpartition(dists, k, axis=1)[:, :k]
    rows = np.arange(vertices.shape[0])[:, None]
    d_k = dists[rows, idx]

    order = np.argsort(d_k, axis=1)
    idx = idx[rows, order]
    d_k = d_k[rows, order]

    w = np.exp(-((d_k / sigma) ** 2))
    w_sum = np.sum(w, axis=1, keepdims=True)
    w = np.where(w_sum > 1e-12, w / w_sum, 1.0 / k)

    return idx.astype(np.uint16), w.astype(np.float32)


def normalize_body_mesh(vertices: np.ndarray, faces: np.ndarray) -> Tuple[np.ndarray, Dict[str, Any]]:
    """
    Normalize a raw .obj body mesh to pipeline canonical conventions:
    - Meters (auto-detects cm/mm if height > 5.0)
    - Y-up, centered X/Z around pelvis/bbox center
    - Floor aligned at y = 0.0
    """
    v = vertices.astype(np.float32).copy()
    bbox_min = v.min(axis=0)
    bbox_max = v.max(axis=0)
    extents = bbox_max - bbox_min
    scale = 1.0
    if extents[1] > 500.0:
        scale = 0.001
    elif extents[1] > 5.0:
        scale = 0.01
    v *= scale

    cx = 0.5 * (v[:, 0].min() + v[:, 0].max())
    cz = 0.5 * (v[:, 2].min() + v[:, 2].max())
    min_y = float(v[:, 1].min())
    v[:, 0] -= cx
    v[:, 1] -= min_y
    v[:, 2] -= cz

    report = {
        "applied_scale": scale,
        "translation": [-float(cx), -min_y, -float(cz)],
        "normalized_height_m": float(v[:, 1].max() - v[:, 1].min()),
        "vertex_count": int(v.shape[0]),
        "face_count": int(faces.shape[0]),
    }
    return v, report


def load_obj(path: str | Path, normalize: bool = False) -> Tuple[MeshData, Optional[Dict[str, Any]]]:
    """Load a Wavefront .obj file into MeshData."""
    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    faces: List[List[int]] = []

    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split()
            if parts[0] == "v" and len(parts) >= 4:
                verts.append([float(parts[1]), float(parts[2]), float(parts[3])])
            elif parts[0] == "vt" and len(parts) >= 3:
                uvs.append([float(parts[1]), float(parts[2])])
            elif parts[0] == "f" and len(parts) >= 4:
                idxs = [int(tok.split("/")[0]) - 1 for tok in parts[1:]]
                for i in range(1, len(idxs) - 1):
                    faces.append([idxs[0], idxs[i], idxs[i + 1]])

    v_arr = np.array(verts, dtype=np.float32)
    f_arr = np.array(faces, dtype=np.uint32)
    report = None
    if normalize:
        v_arr, report = normalize_body_mesh(v_arr, f_arr)
    n_arr = compute_vertex_normals(v_arr, f_arr)
    uv_arr = np.array(uvs, dtype=np.float32) if len(uvs) == len(verts) else None
    return MeshData(vertices=v_arr, faces=f_arr, normals=n_arr, uvs=uv_arr, name=Path(path).stem), report


def save_obj(mesh: MeshData, path: str | Path) -> None:
    """Export MeshData to Wavefront .obj format."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(f"# Digital Twin Clothing OBJ export: {mesh.name}\n")
        for v in mesh.vertices:
            f.write(f"v {v[0]:.6f} {v[1]:.6f} {v[2]:.6f}\n")
        if mesh.uvs is not None:
            for uv in mesh.uvs:
                f.write(f"vt {uv[0]:.6f} {uv[1]:.6f}\n")
        for tri in mesh.faces:
            a, b, c = int(tri[0]) + 1, int(tri[1]) + 1, int(tri[2]) + 1
            if mesh.uvs is not None:
                f.write(f"f {a}/{a} {b}/{b} {c}/{c}\n")
            else:
                f.write(f"f {a} {b} {c}\n")


def _pad4(data: bytes, pad_byte: bytes = b"\x00") -> bytes:
    rem = len(data) % 4
    return data if rem == 0 else data + pad_byte * (4 - rem)


def save_glb(
    mesh: MeshData,
    path: str | Path,
    include_skeleton: bool = True,
    joint_positions: np.ndarray = SMPLX_REST_JOINTS,
) -> int:
    """
    Export MeshData to a spec-compliant binary glTF 2.0 (.glb) file.
    Returns file size in bytes.
    """
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    vertices = np.ascontiguousarray(mesh.vertices, dtype=np.float32)
    faces = np.ascontiguousarray(mesh.faces, dtype=np.uint32)
    normals = (
        np.ascontiguousarray(mesh.normals, dtype=np.float32)
        if mesh.normals is not None
        else compute_vertex_normals(vertices, faces)
    )

    bin_chunks: List[bytes] = []
    buffer_views: List[Dict[str, Any]] = []
    accessors: List[Dict[str, Any]] = []

    def add_buffer(arr: np.ndarray, comp_type: int, acc_type: str, target: Optional[int] = None, with_minmax: bool = False) -> int:
        raw = _pad4(arr.tobytes())
        offset = sum(len(c) for c in bin_chunks)
        bin_chunks.append(raw)
        bv: Dict[str, Any] = {
            "buffer": 0,
            "byteOffset": offset,
            "byteLength": arr.nbytes,
        }
        if target is not None:
            bv["target"] = target
        bv_idx = len(buffer_views)
        buffer_views.append(bv)

        acc: Dict[str, Any] = {
            "bufferView": bv_idx,
            "componentType": comp_type,
            "count": int(arr.shape[0]),
            "type": acc_type,
        }
        if with_minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        acc_idx = len(accessors)
        accessors.append(acc)
        return acc_idx

    pos_acc = add_buffer(vertices, 5126, "VEC3", target=34962, with_minmax=True)
    nrm_acc = add_buffer(normals, 5126, "VEC3", target=34962)
    idx_acc = add_buffer(faces.reshape(-1), 5125, "SCALAR", target=34963)

    attributes: Dict[str, int] = {
        "POSITION": pos_acc,
        "NORMAL": nrm_acc,
    }

    if mesh.uvs is not None:
        uvs = np.ascontiguousarray(mesh.uvs, dtype=np.float32)
        attributes["TEXCOORD_0"] = add_buffer(uvs, 5126, "VEC2", target=34962)

    if mesh.colors is not None:
        cols = np.ascontiguousarray(mesh.colors, dtype=np.float32)
        attributes["COLOR_0"] = add_buffer(cols, 5126, "VEC4", target=34962)

    if include_skeleton:
        if mesh.joints is None or mesh.weights is None:
            joints, weights = compute_smplx_skin_weights(vertices, joint_positions)
        else:
            joints = np.ascontiguousarray(mesh.joints, dtype=np.uint16)
            weights = np.ascontiguousarray(mesh.weights, dtype=np.float32)
        attributes["JOINTS_0"] = add_buffer(joints, 5123, "VEC4", target=34962)
        attributes["WEIGHTS_0"] = add_buffer(weights, 5126, "VEC4", target=34962)

    nodes: List[Dict[str, Any]] = []
    mesh_node: Dict[str, Any] = {"name": mesh.name, "mesh": 0}
    if include_skeleton:
        mesh_node["skin"] = 0
    nodes.append(mesh_node)

    skins: List[Dict[str, Any]] = []
    scene_nodes = [0]

    if include_skeleton:
        base_node_idx = 1
        children_map: Dict[int, List[int]] = {i: [] for i in range(len(SMPLX_JOINT_NAMES))}
        for j_idx, parent in enumerate(SMPLX_PARENTS):
            if parent >= 0:
                children_map[parent].append(base_node_idx + j_idx)

        inv_bind = np.zeros((len(SMPLX_JOINT_NAMES), 4, 4), dtype=np.float32)
        for j_idx, j_name in enumerate(SMPLX_JOINT_NAMES):
            parent = SMPLX_PARENTS[j_idx]
            pos = joint_positions[j_idx]
            rel = pos if parent < 0 else (pos - joint_positions[parent])
            node_dict: Dict[str, Any] = {
                "name": j_name,
                "translation": [float(rel[0]), float(rel[1]), float(rel[2])],
            }
            if children_map[j_idx]:
                node_dict["children"] = children_map[j_idx]
            nodes.append(node_dict)

            m = np.eye(4, dtype=np.float32)
            m[3, 0] = -float(pos[0])
            m[3, 1] = -float(pos[1])
            m[3, 2] = -float(pos[2])
            inv_bind[j_idx] = m

        ibm_acc = add_buffer(inv_bind, 5126, "MAT4")
        skins.append({
            "name": "SMPLX_Body_Rig",
            "inverseBindMatrices": ibm_acc,
            "skeleton": base_node_idx,
            "joints": [base_node_idx + i for i in range(len(SMPLX_JOINT_NAMES))],
        })
        scene_nodes.append(base_node_idx)

    pbr_mr: Dict[str, Any] = {
        "baseColorFactor": [float(c) for c in mesh.base_color],
        "metallicFactor": float(mesh.metallic),
        "roughnessFactor": float(mesh.roughness),
    }

    images_list: List[Dict[str, Any]] = []
    textures_list: List[Dict[str, Any]] = []
    samplers_list: List[Dict[str, Any]] = []
    if mesh.texture_png is not None:
        tex_raw = _pad4(mesh.texture_png)
        tex_offset = sum(len(c) for c in bin_chunks)
        bin_chunks.append(tex_raw)
        tex_bv_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": tex_offset,
            "byteLength": len(mesh.texture_png),
        })
        images_list.append({"bufferView": tex_bv_idx, "mimeType": "image/png"})
        samplers_list.append({"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497})
        textures_list.append({"sampler": 0, "source": 0})
        pbr_mr["baseColorTexture"] = {"index": 0}
        pbr_mr["baseColorFactor"] = [1.0, 1.0, 1.0, 1.0]

    bin_blob = _pad4(b"".join(bin_chunks), b"\x00")

    gltf: Dict[str, Any] = {
        "asset": {
            "version": "2.0",
            "generator": "Digital-Twin-Clothing-3D-Pipeline/1.0",
            "extras": mesh.extras or {},
        },
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": scene_nodes}],
        "nodes": nodes,
        "materials": [{
            "name": f"{mesh.name}_material",
            "doubleSided": True,
            "pbrMetallicRoughness": pbr_mr,
        }],
        "meshes": [{
            "name": mesh.name,
            "primitives": [{
                "attributes": attributes,
                "indices": idx_acc,
                "material": 0,
                "mode": 4,
            }],
        }],
        "buffers": [{"byteLength": len(bin_blob)}],
        "bufferViews": buffer_views,
        "accessors": accessors,
    }
    if images_list:
        gltf["images"] = images_list
        gltf["textures"] = textures_list
        gltf["samplers"] = samplers_list
    if skins:
        gltf["skins"] = skins

    json_bytes = _pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)

    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_blob), 0x004E4942))
        f.write(bin_blob)

    return total_len


def _read_glb_accessor(gltf: Dict[str, Any], bin_blob: bytes, acc_idx: int) -> np.ndarray:
    """Read a glTF accessor handling both packed and interleaved (byteStride) bufferViews."""
    comp_dtype = {
        5120: np.int8,
        5121: np.uint8,
        5122: np.int16,
        5123: np.uint16,
        5125: np.uint32,
        5126: np.float32,
    }
    type_width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}

    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    dt = np.dtype(comp_dtype[acc["componentType"]])
    w = type_width[acc["type"]]
    count = int(acc["count"])
    stride = bv.get("byteStride")
    elem_bytes = dt.itemsize * w

    if stride is None or stride == elem_bytes:
        arr = np.frombuffer(bin_blob, dtype=dt, count=count * w, offset=start).copy()
        return arr.reshape((count, w)) if w > 1 else arr

    # Strided interleaved view
    arr = np.ndarray(
        shape=(count, w),
        dtype=dt,
        buffer=bin_blob,
        offset=start,
        strides=(stride, dt.itemsize),
    ).copy()
    return arr.reshape(-1) if w == 1 else arr


def load_glb(path: str | Path) -> MeshData:
    """
    Load all mesh primitives from a binary glTF 2.0 (.glb) file into a unified
    MeshData, preserving primitive layout metadata for multi-primitive patching.
    """
    raw = Path(path).read_bytes()
    magic, version, _ = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError(f"Invalid GLB header in {path}")

    offset = 12
    json_len, _ = struct.unpack_from("<II", raw, offset)
    offset += 8
    gltf = json.loads(raw[offset:offset + json_len].decode("utf-8"))
    offset += json_len

    bin_len, _ = struct.unpack_from("<II", raw, offset)
    offset += 8
    bin_blob = raw[offset:offset + bin_len]

    v_parts: List[np.ndarray] = []
    f_parts: List[np.ndarray] = []
    n_parts: List[np.ndarray] = []
    uv_parts: List[np.ndarray] = []
    j_parts: List[np.ndarray] = []
    w_parts: List[np.ndarray] = []
    c_parts: List[np.ndarray] = []
    prim_layout: List[Dict[str, int]] = []

    v_offset = 0
    has_uv = True
    has_joints = True
    has_colors = True

    for m_idx, mesh_obj in enumerate(gltf.get("meshes", [])):
        for p_idx, prim in enumerate(mesh_obj.get("primitives", [])):
            attrs = prim["attributes"]
            pv = _read_glb_accessor(gltf, bin_blob, attrs["POSITION"]).astype(np.float32)
            v_count = int(pv.shape[0])

            if "indices" in prim:
                pf = _read_glb_accessor(gltf, bin_blob, prim["indices"]).reshape((-1, 3)).astype(np.uint32)
            else:
                pf = np.arange(v_count, dtype=np.uint32).reshape((-1, 3))

            pn = (
                _read_glb_accessor(gltf, bin_blob, attrs["NORMAL"]).astype(np.float32)
                if "NORMAL" in attrs
                else compute_vertex_normals(pv, pf)
            )
            v_parts.append(pv)
            f_parts.append(pf + v_offset)
            n_parts.append(pn)
            prim_layout.append({"mesh_idx": m_idx, "prim_idx": p_idx, "start": v_offset, "end": v_offset + v_count})
            v_offset += v_count

            if "TEXCOORD_0" in attrs and has_uv:
                uv_parts.append(_read_glb_accessor(gltf, bin_blob, attrs["TEXCOORD_0"]).astype(np.float32))
            else:
                has_uv = False

            if "JOINTS_0" in attrs and "WEIGHTS_0" in attrs and has_joints:
                j_parts.append(_read_glb_accessor(gltf, bin_blob, attrs["JOINTS_0"]).astype(np.uint16))
                w_parts.append(_read_glb_accessor(gltf, bin_blob, attrs["WEIGHTS_0"]).astype(np.float32))
            else:
                has_joints = False

            if "COLOR_0" in attrs and has_colors:
                c_parts.append(_read_glb_accessor(gltf, bin_blob, attrs["COLOR_0"]).astype(np.float32))
            else:
                has_colors = False

    vertices = np.vstack(v_parts)
    faces = np.vstack(f_parts)
    normals = np.vstack(n_parts)
    uvs = np.vstack(uv_parts) if has_uv and uv_parts else None
    joints = np.vstack(j_parts) if has_joints and j_parts else None
    weights = np.vstack(w_parts) if has_joints and w_parts else None
    colors = np.vstack(c_parts) if has_colors and c_parts else None

    base_color = (0.75, 0.75, 0.78, 1.0)
    if gltf.get("materials"):
        pbr = gltf["materials"][0].get("pbrMetallicRoughness", {})
        if "baseColorFactor" in pbr:
            base_color = tuple(pbr["baseColorFactor"])

    extras = dict(gltf.get("asset", {}).get("extras", {}))
    extras["_prim_layout"] = prim_layout

    return MeshData(
        vertices=vertices,
        faces=faces,
        normals=normals,
        uvs=uvs,
        joints=joints,
        weights=weights,
        colors=colors,
        base_color=base_color,
        name=gltf["meshes"][0].get("name", Path(path).stem),
        extras=extras,
    )


def patch_glb_geometry(
    src_path: str | Path,
    dst_path: str | Path,
    vertices: np.ndarray,
    normals: np.ndarray,
    colors: Optional[np.ndarray] = None,
    flatten_root_transform: bool = False,
) -> int:
    """
    Update POSITION, NORMAL, and optional COLOR_0 across all primitives in an
    existing .GLB while preserving all embedded textures, PBR materials, samplers,
    and UVs.
    """
    raw = Path(src_path).read_bytes()
    magic, version, _ = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError(f"Invalid GLB header in {src_path}")

    offset = 12
    json_len, _ = struct.unpack_from("<II", raw, offset)
    offset += 8
    gltf = json.loads(raw[offset:offset + json_len].decode("utf-8"))
    offset += json_len

    bin_len, _ = struct.unpack_from("<II", raw, offset)
    offset += 8
    bin_buf = bytearray(raw[offset:offset + bin_len])

    buffer_views = gltf["bufferViews"]
    accessors = gltf["accessors"]
    v_all = np.ascontiguousarray(vertices, dtype=np.float32)
    n_all = np.ascontiguousarray(normals, dtype=np.float32)
    c_all = np.ascontiguousarray(colors, dtype=np.float32) if colors is not None else None

    def _write_attr(attrs: Dict[str, int], acc_key: str, arr: np.ndarray, acc_type: str, with_minmax: bool = False) -> None:
        raw_bytes = arr.tobytes()
        if acc_key in attrs:
            acc = accessors[attrs[acc_key]]
            bv = buffer_views[acc["bufferView"]]
            start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
            stride = bv.get("byteStride")
            elem_bytes = 12 if acc_type == "VEC3" else 16
            if stride is None and len(raw_bytes) == acc["count"] * elem_bytes:
                bin_buf[start:start + len(raw_bytes)] = raw_bytes
                if with_minmax:
                    acc["min"] = [float(x) for x in arr.min(axis=0)]
                    acc["max"] = [float(x) for x in arr.max(axis=0)]
                return

        pad_len = (-len(bin_buf)) % 4
        if pad_len:
            bin_buf.extend(b"\x00" * pad_len)
        new_offset = len(bin_buf)
        bin_buf.extend(_pad4(raw_bytes))
        bv_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": new_offset,
            "byteLength": len(raw_bytes),
            "target": 34962,
        })
        acc_obj: Dict[str, Any] = {
            "bufferView": bv_idx,
            "componentType": 5126,
            "count": int(arr.shape[0]),
            "type": acc_type,
        }
        if with_minmax:
            acc_obj["min"] = [float(x) for x in arr.min(axis=0)]
            acc_obj["max"] = [float(x) for x in arr.max(axis=0)]
        acc_idx = len(accessors)
        accessors.append(acc_obj)
        attrs[acc_key] = acc_idx

    cursor = 0
    for mesh_obj in gltf.get("meshes", []):
        for prim in mesh_obj.get("primitives", []):
            attrs = prim["attributes"]
            v_count = int(accessors[attrs["POSITION"]]["count"])
            end = cursor + v_count
            _write_attr(attrs, "POSITION", v_all[cursor:end], "VEC3", with_minmax=True)
            _write_attr(attrs, "NORMAL", n_all[cursor:end], "VEC3")
            if c_all is not None:
                _write_attr(attrs, "COLOR_0", c_all[cursor:end], "VEC4")
            cursor = end

    if flatten_root_transform or gltf.get("asset", {}).get("extras", {}).get("flatten_root_transform"):
        gltf.pop("skins", None)
        for node in gltf.get("nodes", []):
            node.pop("skin", None)
            if "mesh" in node or "children" in node:
                node.pop("translation", None)
                node.pop("rotation", None)
                node.pop("scale", None)
                node.pop("matrix", None)

    if c_all is not None:
        for mat in gltf.get("materials", []):
            pbr = mat.setdefault("pbrMetallicRoughness", {})
            pbr["baseColorFactor"] = [1.0, 1.0, 1.0, 1.0]
            pbr.pop("baseColorTexture", None)
            mat["doubleSided"] = True
    else:
        for mat in gltf.get("materials", []):
            mat["doubleSided"] = True

    bin_blob = _pad4(bytes(bin_buf), b"\x00")
    gltf["buffers"][0]["byteLength"] = len(bin_blob)
    json_bytes = _pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)

    dst = Path(dst_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_blob), 0x004E4942))
        f.write(bin_blob)
    return total_len
