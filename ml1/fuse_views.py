import json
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
