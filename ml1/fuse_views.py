import json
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

# User inputs (later these come from the front end via user_input.json)
USER_HEIGHT_M = 1.753
USER_WAIST_CM = 86.4 # from pants size 34 (label, not a tape measurement)
USER_HIPS_CM = 92.0 # from pants size 36 (label, not a tape measurement)

#Function to load beta values from a JSON file. 
def load_betas(fname):
    with open(fname, "r") as file:
        loaded_data = json.load(file)
        print(f"Beta list {fname}: ", loaded_data["Beta_list"])

        saved_betas = loaded_data.get("Beta_list")
        print(f"Data type of saved_betas {fname}: ", type(saved_betas))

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


# --- More measurements (chest, neck, thigh, calf, shoulders, arm, inseam) ---
# Same idea as waist/hips: read them off the height-scaled SMPL-X mesh (T-pose, Y up, meters).
# Joint numbers: 0 pelvis, 1/2 hips, 4/5 knees, 7/8 ankles, 9 spine3, 12 neck, 15 head,
# 16/17 shoulders, 18/19 elbows, 20/21 wrists.
SMPLX_JOINT.update({"spine3": 9, "neck": 12, "head": 15, "left_knee": 4, "right_knee": 5,
                    "left_ankle": 7, "right_ankle": 8, "left_shoulder": 16, "right_shoulder": 17,
                    "left_elbow": 18, "right_elbow": 19, "left_wrist": 20, "right_wrist": 21})


def _loop_girths(mesh, y):
    """Tape girth (cm) of every separate loop in the slice at height y, with the loop's centre x."""
    section = mesh.section(plane_origin=[0, y, 0], plane_normal=[0, 1, 0])
    if section is None:
        return []
    out = []
    for loop in section.discrete:
        out.append((_convex_hull_perimeter(loop[:, [0, 2]]) * 100.0, float(loop[:, 0].mean())))
    return out


def measure_extra(mesh, joints, steps=20):
    """Extra body measurements in cm. A value is None when it could not be measured cleanly."""
    J = lambda name: joints[SMPLX_JOINT[name]]
    out = {}

    def single_loop_scan(y_low, y_high):
        found = []
        for i in range(steps + 1):
            y = y_low + (y_high - y_low) * i / steps
            girth, n = tape_girth(mesh, y)
            if girth is not None and n == 1:
                found.append((girth, y))
        return found

    # Chest: largest torso girth from spine2 up towards spine3, still below the armpits (one loop)
    y2, y3 = float(J("spine2")[1]), float(J("spine3")[1])
    scan = single_loop_scan(y2, y2 + 0.6 * (y3 - y2))
    out["chest_cm"] = max(scan)[0] if scan else None

    # Neck: smallest girth between a quarter and 3/4 of the way from the neck joint to the head joint
    yn, yh = float(J("neck")[1]), float(J("head")[1])
    scan = single_loop_scan(yn + 0.25 * (yh - yn), yn + 0.75 * (yh - yn))
    out["neck_cm"] = min(scan)[0] if scan else None

    # Shoulder width: distance between the two shoulder joints (a joint-to-joint width, not skin to skin)
    out["shoulder_width_cm"] = float(abs(J("left_shoulder")[0] - J("right_shoulder")[0])) * 100.0

    # Arm length: shoulder -> elbow -> wrist along the bones, averaged over both arms
    def arm(side):
        s, e, w = J(side + "_shoulder"), J(side + "_elbow"), J(side + "_wrist")
        return float(np.linalg.norm(e - s) + np.linalg.norm(w - e)) * 100.0
    out["arm_length_cm"] = (arm("left") + arm("right")) / 2

    # Crotch height: going down from the pelvis, the first height where the body splits into two legs
    floor_y = float(mesh.vertices[:, 1].min())
    y_pelvis = float(J("pelvis")[1])
    crotch_y = None
    for i in range(0, 80):
        y = y_pelvis - i * 0.005
        _, n = tape_girth(mesh, y)
        if n >= 2:
            crotch_y = y
            break
    out["inseam_cm"] = (crotch_y - floor_y) * 100.0 if crotch_y is not None else None

    # Thigh: girth of each leg just below the crotch, averaged
    if crotch_y is not None:
        legs = sorted(_loop_girths(mesh, crotch_y - 0.06), key=lambda g: g[1])
        out["thigh_cm"] = sum(g for g, _ in legs[:2]) / 2 if len(legs) >= 2 else None
    else:
        out["thigh_cm"] = None

    # Calf: largest leg girth between the ankle and the knee, averaged over both legs
    calves = []
    for side in ("left", "right"):
        k, a = float(J(side + "_knee")[1]), float(J(side + "_ankle")[1])
        best = 0.0
        for i in range(steps + 1):
            y = a + 0.15 * (k - a) + (k - a) * 0.7 * i / steps
            legs = _loop_girths(mesh, y)
            if len(legs) >= 2:
                x_leg = float(J(side + "_ankle")[0])
                nearest = min(legs, key=lambda g: abs(g[1] - x_leg))
                best = max(best, nearest[0])
        calves.append(best or None)
    out["calf_cm"] = sum(calves) / 2 if all(calves) else None
    return out


if __name__ == "__main__":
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
    print(fused_betas[0])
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
    scaled_vertices, scale_factor = scale_to_height(vertices, USER_HEIGHT_M)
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

    # Waist and hips: slice the scaled mesh at joint heights
    waist_y = joints[3, 1]
    waist_cm = measure_circumference(mesh, waist_y)

    hips_y = joints[0, 1]
    hips_cm = measure_circumference(mesh, hips_y)

    print("Estimated waist (cm):", waist_cm)
    print("Estimated hips (cm):", hips_cm)

    #metadata. Fill in waist/hips on your laptop only (cord estimates, in cm)
    metadata = {
        "mesh_file": "fused_betas_body.glb",
        "personalized": True,
        "source": "4 photos (front, back, left, right); CameraHMR betas averaged",
        "height_scaled": True,
        "units": "meters",
        "up_axis": "y",
        "pose": "T-pose (SMPL-X rest pose, arms out)",
        "body_model": "SMPL-X neutral, 16 betas",
        "height_m": {"value": USER_HEIGHT_M, "type": "user-entered", "note": "5'9\" self-reported"},
        "mesh_height_before_scaling_m": body_height,
        "scale_factor": scale_factor,
        "waist_cm": {"value": USER_WAIST_CM, "type": "estimated", "note": "from pants size 34; labels often run 1-2 in small"},
        "hips_cm": {"value": USER_HIPS_CM, "type": "estimated", "note": "from pants size 36 (label, not a tape measurement)"},
        "chest_cm": None,
        "estimated_from_mesh": {
            "waist_cm": waist_cm,
            "hips_cm": hips_cm,
            "method": "horizontal slice of the scaled mesh at the spine1 (waist) and pelvis (hips) joint heights"
        },
        "other_files": {
            "fused_body_data.json": "fused_betas: 16 SMPL-X shape values; num_betas; views used; method",
            "fused_body_joints.json": "22 body joint positions [x, y, z] in meters, same frame as the mesh"
        }
    }

    with open("fused_body_metadata.json", "w") as file:
        json.dump(metadata, file, indent=2)
