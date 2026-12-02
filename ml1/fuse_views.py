import json
import math
import numpy as np
import torch
import smplx
import trimesh
from smplx.joint_names import JOINT_NAMES
import os

# Where the SMPL-X model files live. Defaults to this folder's data/ directory;
# a server can point somewhere else with the SMPLX_MODEL_FOLDER environment variable.
HERE = os.path.dirname(os.path.abspath(__file__))
SMPLX_MODEL_FOLDER = os.environ.get(
    "SMPLX_MODEL_FOLDER",
    os.path.join(HERE, "data", "models", "smplx_neutral_head", "models_lockedhead"),
)

#Function to load beta values from a JSON file. 
def load_betas(fname):
    with open(fname, "r") as file:
        loaded_data = json.load(file)
        saved_betas = loaded_data.get("Beta_list")

    return saved_betas


def fuse_betas(front_betas, back_betas, left_betas, right_betas):
    fused_betas = []

    for i in range(len(front_betas)):
        beta_avg = (front_betas[i] + back_betas[i] + left_betas[i] + right_betas[i]) / 4
        fused_betas.append(beta_avg)

    return fused_betas


#function to measure the height of the mesh based on the y-coordinates of the vertices
def measure_height(vertices):
    y_values = vertices[0][:, 1]
    y_max = y_values.max()
    y_min = y_values.min()
    height = (y_max - y_min).item()
    return height

#Function to scale the vertices to a target height. 
def scale_to_height(vertices, target_height):
    current_height = measure_height(vertices)
    scale_factor = target_height / current_height

    return vertices * scale_factor, scale_factor


#Function to measure circumference of mesh for the waist
def measure_circumference(mesh, y):
    #cut the 3D mesh horizontally at the y height
    cross_section = mesh.section(
        plane_origin=[0, y, 0],
        plane_normal=[0, 1, 0]
    )

    if cross_section is None:
        return None # No intersection found at the specified y-coordinate

    circumference_cm = cross_section.length * 100
    return circumference_cm



# --- Tape-measure style girths (added Dec 1 after validating the measurement heights) ---
# A single slice at one joint height turned out to be the wrong place: the pelvis joint sits
# about 10 cm above the widest part of the hips, and spine1 a few cm below the narrowest waist.
# So we scan a band of heights between joints and take the smallest (waist) or largest (hips)
# girth. "Girth" is the convex hull of the slice, like a tape measure that bridges hollows.

SMPLX_JOINT = {"pelvis": 0, "left_hip": 1, "right_hip": 2, "spine1": 3, "spine2": 6}


def _convex_hull_perimeter(points_2d):
    # Andrew's monotone chain; points_2d is an (N, 2) array of x/z coordinates
    pts = sorted(map(tuple, points_2d))
    if len(pts) < 3:
        return 0.0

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
    hull = lower[:-1] + upper[:-1]
    total = 0.0
    for i in range(len(hull)):
        (x1, z1), (x2, z2) = hull[i], hull[(i + 1) % len(hull)]
        total += ((x2 - x1) ** 2 + (z2 - z1) ** 2) ** 0.5
    return total


def tape_girth(mesh, y):
    """Tape-measure girth (cm) of the horizontal slice at height y, and how many separate loops the slice has."""
    cross_section = mesh.section(plane_origin=[0, y, 0], plane_normal=[0, 1, 0])
    if cross_section is None:
        return None, 0
    loops = cross_section.discrete  # list of (N, 3) closed polylines
    if len(loops) == 0:
        return None, 0
    biggest = max(loops, key=lambda loop: np.linalg.norm(np.diff(loop, axis=0), axis=1).sum())
    return _convex_hull_perimeter(biggest[:, [0, 2]]) * 100.0, len(loops)


def measure_waist_hips(mesh, joints, steps=25):
    """
    Waist: smallest girth between spine1 and halfway to spine2 (the abdomen, around the navel).
    Hips:  largest girth between the hip joints and the pelvis joint (the seat).
    joints is the (J, 3) array of SMPL-X joints, scaled like the mesh.
    Returns a dict with values in cm and the heights (m) where they were found.
    """
    y_pelvis = float(joints[SMPLX_JOINT["pelvis"], 1])
    y_hip = float((joints[SMPLX_JOINT["left_hip"], 1] + joints[SMPLX_JOINT["right_hip"], 1]) / 2)
    y_spine1 = float(joints[SMPLX_JOINT["spine1"], 1])
    y_spine2 = float(joints[SMPLX_JOINT["spine2"], 1])

    def scan(y_low, y_high):
        results = []
        for i in range(steps + 1):
            y = y_low + (y_high - y_low) * i / steps
            girth, n_loops = tape_girth(mesh, y)
            if girth is not None and n_loops == 1:  # one loop = torso only, no legs or arms cut
                results.append((girth, y))
        return results

    waist_scan = scan(y_spine1, (y_spine1 + y_spine2) / 2)
    hips_scan = scan(y_hip, y_pelvis)
    waist = min(waist_scan) if waist_scan else (None, None)
    hips = max(hips_scan) if hips_scan else (None, None)
    return {
        "waist_cm": waist[0], "waist_height_m": waist[1],
        "hips_cm": hips[0], "hips_height_m": hips[1],
    }

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Fuse four CameraHMR body-shape JSON files.")
    parser.add_argument("--height-m", type=float, required=True, help="measured subject height in meters")
    parser.add_argument("--waist-cm", type=float, help="optional user-provided waist measurement in centimeters")
    parser.add_argument("--hips-cm", type=float, help="optional user-provided hip measurement in centimeters")
    args = parser.parse_args()
    if not math.isfinite(args.height_m) or args.height_m <= 0:
        parser.error("--height-m must be a positive finite number")

    front_betas = load_betas("front_body_data.json")
    left_betas = load_betas("left_body_data.json")
    right_betas = load_betas("right_body_data.json")
    back_betas = load_betas("back_body_data.json")

    fused_betas = fuse_betas(front_betas, back_betas, left_betas, right_betas)

    # Item 3: save the fused shape parameters for the garment team
    fused_body_data = {
        "fused_betas": fused_betas,            # 16 SMPL-X shape values (plain list)
        "num_betas": len(fused_betas),
        "views": ["front", "back", "left", "right"],
        "method": "mean of the four views' CameraHMR betas",
        "body_model": "SMPL-X neutral (locked head)"
    }

    with open("fused_body_data.json", "w") as file:
        json.dump(fused_body_data, file, indent=2)

    print(len(fused_betas))
    fused_betas = torch.tensor(fused_betas)
    fused_betas = fused_betas.reshape(1, fused_betas.shape[0])
    print("Reshaped saved_betas shape:", fused_betas.shape)

    model_folder = SMPLX_MODEL_FOLDER
    model = smplx.create(model_folder, model_type="smplx", gender="neutral", num_betas=16, ext="npz")

    model_output = model(betas=fused_betas)
    vertices = model_output.vertices
    print('Vertices shape =', vertices.shape)
    print(type(vertices))

    body_height = measure_height(vertices)
    print("Mesh height (m):", body_height)


    #Because I am returning two values, the call has to unpack both:
    scaled_vertices, scale_factor = scale_to_height(vertices, args.height_m)
    print(type(scaled_vertices), scaled_vertices.shape)
    print("Scaled height (m):", measure_height(scaled_vertices))
    print("Scale factor:", scale_factor)

    faces = model.faces 
    print('Faces shape =', faces.shape) 
    print(type(faces))

    with open("fused_body_tester.obj", "w") as file:
        for vertex in scaled_vertices[0]:
            file.write(f"v {vertex[0].item()} {vertex[1].item()} {vertex[2].item()}\n")
        for f in faces:
            file.write(f"f {f[0] + 1} {f[1] + 1} {f[2] + 1}\n")

    mesh = trimesh.Trimesh(scaled_vertices[0].detach().cpu().numpy(), faces, process=False)
    mesh.export("fused_betas_body.glb")

    #joints, scaled the same way as the mesh so they line up with it
    joints = model_output.joints[0] * scale_factor      # shape [127, 3]
    joints = joints.detach().cpu().numpy()

    joint_data = {}
    for i in range(22):                                  # the 22 main body joints
        joint_data[JOINT_NAMES[i]] = joints[i].tolist()  # [x, y, z] in meters

    with open("fused_body_joints.json", "w") as file:
        json.dump({"units": "meters", "up_axis": "y", "joints": joint_data}, file, indent=2)

    girths = measure_waist_hips(mesh, joints)
    waist_cm = girths["waist_cm"]
    hips_cm = girths["hips_cm"]

    print("Estimated waist (cm):", waist_cm)
    print("Estimated hips (cm):", hips_cm)

    metadata = {
        "mesh_file": "fused_betas_body.glb",
        "personalized": True,
        "source": "4 photos (front, back, left, right); CameraHMR betas averaged",
        "height_scaled": True,
        "units": "meters",
        "up_axis": "y",
        "pose": "T-pose (SMPL-X rest pose, arms out)",
        "body_model": "SMPL-X neutral, 16 betas",
        "height_m": {"value": args.height_m, "type": "user-entered"},
        "mesh_height_before_scaling_m": body_height,
        "scale_factor": scale_factor,
        "waist_cm": None if args.waist_cm is None else {"value": args.waist_cm, "type": "user-entered"},
        "hips_cm": None if args.hips_cm is None else {"value": args.hips_cm, "type": "user-entered"},
        "chest_cm": None,
        "estimated_from_mesh": {
            "waist_cm": waist_cm,
            "hips_cm": hips_cm,
            "method": "convex-hull girths scanned between torso joints",
            "waist_height_m": girths["waist_height_m"],
            "hips_height_m": girths["hips_height_m"],
        },
        "other_files": {
            "fused_body_data.json": "fused_betas: 16 SMPL-X shape values; num_betas; views used; method",
            "fused_body_joints.json": "22 body joint positions [x, y, z] in meters, same frame as the mesh"
        }
    }

    with open("fused_body_metadata.json", "w") as file:
        json.dump(metadata, file, indent=2)
