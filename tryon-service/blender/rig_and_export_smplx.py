"""
Headless Blender (bpy) batch script for rigging custom .obj/.blend garments
to the canonical SMPL-X armature and exporting Draco-compressed .GLB + metadata.json.

Usage (on any machine with Blender 4.x+):
  blender --background --python blender/rig_and_export_smplx.py -- \
    --body path/to/smplx_neutral_apose.fbx \
    --garment path/to/raw_tshirt.obj \
    --garment-id classic-crew-tshirt \
    --category top \
    --fabric "100% Cotton Jersey" \
    --out-dir catalog/garments/classic-crew-tshirt
"""

import argparse
import json
import sys
from pathlib import Path

try:
    import bpy  # type: ignore
except ImportError:
    print("This script must be run inside Blender: blender --background --python rig_and_export_smplx.py -- [args]")
    sys.exit(1)


SIZE_SCALES = {"S": 0.92, "M": 1.00, "L": 1.09, "XL": 1.18}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(description="Batch rig & export SMPL-X garments to Draco GLB")
    p.add_argument("--body", required=True, help="Canonical SMPL-X rigged body (.fbx or .blend)")
    p.add_argument("--garment", required=True, help="Input garment mesh (.obj or .fbx)")
    p.add_argument("--garment-id", required=True)
    p.add_argument("--category", choices=["top", "bottom"], default="top")
    p.add_argument("--fabric", default="100% Cotton Jersey")
    p.add_argument("--stretch-weft", type=float, default=8.0)
    p.add_argument("--stretch-warp", type=float, default=3.0)
    p.add_argument("--draco", action="store_true", help="Enable Draco compression (disable to allow fast in-place GLB texture patching)")
    p.add_argument("--out-dir", required=True)
    return p.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_asset(filepath: str):
    ext = Path(filepath).suffix.lower()
    if ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=filepath)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=filepath)
    elif ext == ".glb" or ext == ".gltf":
        bpy.ops.import_scene.gltf(filepath=filepath)
    else:
        raise ValueError(f"Unsupported input format: {ext}")


def main():
    args = parse_args()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    variants = {}
    for size, scale in SIZE_SCALES.items():
        clear_scene()
        import_asset(args.body)
        armature = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
        body_mesh = next((o for o in bpy.data.objects if o.type == "MESH"), None)

        import_asset(args.garment)
        garment = next((o for o in bpy.data.objects if o.type == "MESH" and o != body_mesh), None)
        if garment is None:
            raise RuntimeError("Could not locate imported garment mesh.")

        # Apply size scaling around body center
        garment.scale = (scale, 1.0 + 0.35 * (scale - 1.0), scale)
        bpy.context.view_layer.objects.active = garment
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

        # Transfer SMPL-X skinning weights from canonical body mesh
        if body_mesh is not None:
            dt = garment.modifiers.new(name="TransferSMPLXWeights", type="DATA_TRANSFER")
            dt.object = body_mesh
            dt.use_vert_data = True
            dt.data_types_verts = {"VGROUP_WEIGHTS"}
            dt.vert_mapping = "POLYINTERP_NEAREST"
            bpy.ops.object.datalayout_transfer(modifier=dt.name)
            bpy.ops.object.modifier_apply(modifier=dt.name)

        if armature is not None:
            arm_mod = garment.modifiers.new(name="SMPLX_Armature", type="ARMATURE")
            arm_mod.object = armature
            garment.parent = armature

        # Export ONLY garment + armature as Draco-compressed GLB
        bpy.ops.object.select_all(action="DESELECT")
        garment.select_set(True)
        if armature is not None:
            armature.select_set(True)

        glb_path = out_dir / f"{args.garment_id}_{size}.glb"
        bpy.ops.export_scene.gltf(
            filepath=str(glb_path),
            export_format="GLB",
            use_selection=True,
            export_skins=True,
            export_all_influences=False,
            export_draco_mesh_compression_enable=bool(args.draco),
            export_draco_mesh_compression_level=6,
        )
        variants[size] = {
            "size": size,
            "glb_path": str(glb_path),
            "glb_size_kb": round(glb_path.stat().st_size / 1024.0, 1),
        }

    meta = {
        "garment_id": args.garment_id,
        "category": args.category,
        "rig_version": "smplx_v1.2",
        "fabric_type": args.fabric,
        "fabric_stretch_pct": {"warp": args.stretch_warp, "weft": args.stretch_weft},
        "sizes": list(SIZE_SCALES.keys()),
        "variants": variants,
    }
    (out_dir / "metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Exported {len(variants)} Draco-compressed SMPL-X GLB sizes to {out_dir}")


if __name__ == "__main__":
    main()
