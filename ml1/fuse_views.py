"""
Fuse 4-view CameraHMR SMPL-X betas (front, back, left, right) into a single
height-scaled SMPL-X body mesh (.obj + .glb), joints JSON, and metadata JSON.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


DEFAULT_SMPLX_MODEL_DIR = os.environ.get("SMPLX_MODEL_DIR", "")


def load_betas(fname: str | Path) -> List[float]:
    with open(fname, "r", encoding="utf-8") as file:
        loaded_data = json.load(file)
    return [float(x) for x in loaded_data["Beta_list"]]


def measure_height(vertices) -> float:
    y_values = vertices[0][:, 1]
    y_max = y_values.max()
    y_min = y_values.min()
    return float((y_max - y_min).item())


def scale_to_height(vertices, target_height: float):
    current_height = measure_height(vertices)
    scale_factor = target_height / max(current_height, 1e-6)
    return vertices * scale_factor, float(scale_factor)


def measure_circumference(mesh, y: float) -> Optional[float]:
    """Cut the 3D mesh horizontally at the y height and return circumference in cm."""
    cross_section = mesh.section(plane_origin=[0, y, 0], plane_normal=[0, 1, 0])
    if cross_section is None:
        return None
    return float(cross_section.length * 100.0)


def fuse_job_folder(
    input_dir: str | Path,
    output_dir: str | Path,
    user_height_m: float = 1.753,
    model_folder: str | Path = DEFAULT_SMPLX_MODEL_DIR,
    user_waist_cm: Optional[float] = None,
    user_hips_cm: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Average 4 views' CameraHMR betas, build one SMPL-X neutral body, scale to
    user_height_m, and export OBJ, GLB, joints JSON, and metadata JSON.
    """
    import torch
    import smplx
    import trimesh
    from smplx.joint_names import JOINT_NAMES

    in_dir = Path(input_dir)
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    views = ["front", "back", "left", "right"]
    view_betas = [load_betas(in_dir / f"{v}_body_data.json") for v in views]
    n_betas = len(view_betas[0])
    fused_betas = [sum(vb[i] for vb in view_betas) / len(views) for i in range(n_betas)]

    fused_body_data = {
        "fused_betas": fused_betas,
        "num_betas": len(fused_betas),
        "views": views,
        "method": "mean of the four views' CameraHMR betas",
        "body_model": "SMPL-X neutral (locked head)",
    }
    (out_dir / "fused_body_data.json").write_text(
        json.dumps(fused_body_data, indent=2),
        encoding="utf-8",
    )

    betas_tensor = torch.tensor(fused_betas, dtype=torch.float32).reshape(1, len(fused_betas))
    model = smplx.create(
        str(model_folder),
        model_type="smplx",
        gender="neutral",
        num_betas=len(fused_betas),
        ext="npz",
    )
    model_output = model(betas=betas_tensor)
    vertices = model_output.vertices
    body_height = measure_height(vertices)
    scaled_vertices, scale_factor = scale_to_height(vertices, user_height_m)
    faces = model.faces

    obj_path = out_dir / "fused_body_tester.obj"
    with open(obj_path, "w", encoding="utf-8") as file:
        for vertex in scaled_vertices[0]:
            file.write(f"v {vertex[0].item()} {vertex[1].item()} {vertex[2].item()}\n")
        for f in faces:
            file.write(f"f {f[0] + 1} {f[1] + 1} {f[2] + 1}\n")

    verts_np = scaled_vertices[0].detach().cpu().numpy()
    mesh = trimesh.Trimesh(verts_np, faces, process=False)
    glb_path = out_dir / "fused_betas_body.glb"
    mesh.export(str(glb_path))

    joints = (model_output.joints[0] * scale_factor).detach().cpu().numpy()
    joint_data = {JOINT_NAMES[i]: joints[i].tolist() for i in range(22)}
    (out_dir / "fused_body_joints.json").write_text(
        json.dumps({"units": "meters", "up_axis": "y", "joints": joint_data}, indent=2),
        encoding="utf-8",
    )

    waist_cm = measure_circumference(mesh, float(joints[3, 1]))
    hips_cm = measure_circumference(mesh, float(joints[0, 1]))

    metadata = {
        "mesh_file": glb_path.name,
        "obj_file": obj_path.name,
        "personalized": True,
        "source": "4 photos (front, back, left, right); CameraHMR betas averaged",
        "height_scaled": True,
        "units": "meters",
        "up_axis": "y",
        "pose": "T-pose (SMPL-X rest pose, arms out)",
        "body_model": f"SMPL-X neutral, {len(fused_betas)} betas",
        "height_m": {"value": user_height_m, "type": "user-entered"},
        "mesh_height_before_scaling_m": body_height,
        "scale_factor": scale_factor,
        "waist_cm": {"value": user_waist_cm, "type": "user-entered"} if user_waist_cm else None,
        "hips_cm": {"value": user_hips_cm, "type": "user-entered"} if user_hips_cm else None,
        "chest_cm": None,
        "estimated_from_mesh": {
            "waist_cm": waist_cm,
            "hips_cm": hips_cm,
            "method": "horizontal slice of the scaled mesh at the spine1 (waist) and pelvis (hips) joint heights",
        },
        "other_files": {
            "fused_body_data.json": "fused_betas: SMPL-X shape values; num_betas; views used; method",
            "fused_body_joints.json": "22 body joint positions [x, y, z] in meters, same frame as the mesh",
        },
    }
    (out_dir / "fused_body_metadata.json").write_text(
        json.dumps(metadata, indent=2),
        encoding="utf-8",
    )
    return metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Fuse 4 CameraHMR views into a height-scaled SMPL-X body.")
    parser.add_argument("--input-dir", default=".", help="Directory containing *_body_data.json files")
    parser.add_argument("--output-dir", default=".", help="Directory for output meshes and metadata")
    parser.add_argument("--height-m", type=float, default=1.753, help="Target user height in meters")
    parser.add_argument("--model-folder", default=DEFAULT_SMPLX_MODEL_DIR, help="Path to SMPL-X models_lockedhead")
    args = parser.parse_args()

    result = fuse_job_folder(
        input_dir=args.input_dir,
        output_dir=args.output_dir,
        user_height_m=args.height_m,
        model_folder=args.model_folder,
    )
    print(json.dumps(result, indent=2))
