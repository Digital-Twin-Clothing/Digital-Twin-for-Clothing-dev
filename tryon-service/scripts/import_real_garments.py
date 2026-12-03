"""
Import & normalize curated MIT-licensed real 3D garments (from TechAngelX/softwear)
into tryon-service/catalog/garments/ and register them in catalog.json.

Each imported garment:
- Aligns from softwear's SMPL-X T-pose baseModelM (1.886m) into our canonical
  1.74m SMPL-X T-pose frame so it fits Niya's SMPL-X body 1:1 (and auto-poses
  for A-pose avatars via lbs_deformer.py).
- Preserves all multi-primitive PBR materials, normal maps, roughness maps, and UVs.
- Stores one master optimized .glb (< 1.5 MB) with S/M/L/XL size grading metadata.
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

import numpy as np

TRYON_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TRYON_ROOT))

from backend_tryon.mesh_io import compute_vertex_normals, load_glb, patch_glb_geometry

SIZE_SCALES = {"S": 0.92, "M": 1.00, "L": 1.09, "XL": 1.18}

# Transform from softwear's baseModelM (1.886m, chest z=-0.015) -> canonical 1.74m SMPL-X T-pose
SX = 0.895
SY = 0.9224
SZ = 0.920
DZ = 0.015

REAL_GARMENTS: List[Dict[str, Any]] = [
    {
        "garment_id": "classic-leather-jacket",
        "name": "Moto Leather Jacket",
        "brand_style": "AllSaints Studio",
        "shop_type": "Outerwear",
        "price": 248.00,
        "description": "Structured full-grain leather moto jacket with metal zip hardware, notched lapels, and tailored shoulder seams.",
        "category": "top",
        "fabric_type": "100% Full-Grain Lambskin Leather",
        "fabric_stretch_pct": {"warp": 1.0, "weft": 2.0},
        "thickness_mm": 2.2,
        "ease_cm": {"chest": 5.5, "waist": 5.0},
        "color_hex": "#232528",
        "url_path": "men/jacketsm/leatherjacket/leatherjacket_mob.glb",
        "simplify_ratio": 0.45,
    },
    {
        "garment_id": "tailored-suit-blazer",
        "name": "Tailored Wool Suit Blazer",
        "brand_style": "Theory Menswear",
        "shop_type": "Outerwear",
        "price": 295.00,
        "description": "Single-breasted two-button wool suit jacket with structured shoulders, notched lapel, and welt pockets.",
        "category": "top",
        "fabric_type": "100% Virgin Wool Gabardine",
        "fabric_stretch_pct": {"warp": 1.0, "weft": 2.5},
        "thickness_mm": 2.0,
        "ease_cm": {"chest": 5.0, "waist": 4.5},
        "color_hex": "#2D333D",
        "url_path": "men/jacketsm/suitjacket/suitjacket_mob.glb",
        "simplify_ratio": None,
    },
    {
        "garment_id": "suede-biker-jacket",
        "name": "Suede Biker Jacket",
        "brand_style": "Reiss Outerwear",
        "shop_type": "Outerwear",
        "price": 265.00,
        "description": "Brushed suede biker jacket with asymmetric zip closure, snap-down lapels, and belted hem.",
        "category": "top",
        "fabric_type": "100% Brushed Calf Suede",
        "fabric_stretch_pct": {"warp": 1.0, "weft": 2.0},
        "thickness_mm": 2.1,
        "ease_cm": {"chest": 4.5, "waist": 4.0},
        "color_hex": "#7D5B46",
        "url_path": "women/jacketsf/suedebikerjacket/suedebikerjacket.glb",
        "simplify_ratio": 0.35,
    },
    {
        "garment_id": "smart-button-shirt",
        "name": "Smart Poplin Button-Down",
        "brand_style": "Taylor Stitch Essential",
        "shop_type": "Shirts",
        "price": 118.00,
        "description": "Crisp long-sleeve button-down dress shirt with classic point collar, barrel cuffs, and curved shirttail hem.",
        "category": "top",
        "fabric_type": "100% Organic Cotton Poplin",
        "fabric_stretch_pct": {"warp": 1.5, "weft": 3.0},
        "thickness_mm": 1.1,
        "ease_cm": {"chest": 4.5, "waist": 4.5},
        "color_hex": "#DCE3EC",
        "url_path": "men/upper/smartshirttop/smartshirttop.glb",
        "simplify_ratio": 0.35,
    },
    {
        "garment_id": "classic-pique-polo",
        "name": "Classic Pique Polo Shirt",
        "brand_style": "Lacoste Heritage",
        "shop_type": "Shirts",
        "price": 78.00,
        "description": "Breathable cotton pique polo with ribbed knit collar, two-button placket, and short cuffed sleeves.",
        "category": "top",
        "fabric_type": "100% Cotton Pique Knit",
        "fabric_stretch_pct": {"warp": 3.0, "weft": 7.0},
        "thickness_mm": 1.4,
        "ease_cm": {"chest": 4.0, "waist": 4.5},
        "color_hex": "#2B4C7E",
        "url_path": "men/tshirts/polotee/polotee_mob.glb",
        "simplify_ratio": None,
    },
    {
        "garment_id": "knit-button-cardigan",
        "name": "Fine-Knit Button Cardigan",
        "brand_style": "COS Knitwear",
        "shop_type": "Sweaters & Hoodies",
        "price": 135.00,
        "description": "Relaxed V-neck knit cardigan with front horn buttons, ribbed trim, and soft draped sleeves.",
        "category": "top",
        "fabric_type": "85% Merino Wool / 15% Cashmere",
        "fabric_stretch_pct": {"warp": 5.0, "weft": 14.0},
        "thickness_mm": 2.0,
        "ease_cm": {"chest": 5.0, "waist": 5.0},
        "color_hex": "#5E636B",
        "url_path": "men/upper/nycardigantop/nycardigantop.glb",
        "simplify_ratio": 0.40,
    },
    {
        "garment_id": "athletic-active-set",
        "name": "Performance Active Tank & Shorts",
        "brand_style": "Gymshark Seamless",
        "shop_type": "Sets & Jumpsuits",
        "price": 68.00,
        "description": "Form-fitting athletic crop tank and matching training shorts built from four-way stretch performance knit.",
        "category": "top",
        "fabric_type": "88% Nylon / 12% Elastane",
        "fabric_stretch_pct": {"warp": 12.0, "weft": 24.0},
        "thickness_mm": 1.0,
        "ease_cm": {"chest": 1.5, "waist": 2.0},
        "color_hex": "#3B4A59",
        "url_path": "women/outfits/sportie/sportsoutfit.glb",
        "simplify_ratio": 0.35,
    },
]


def _ellipse_circ_cm(rx: float, rz: float) -> float:
    h = ((rx - rz) ** 2) / ((rx + rz) ** 2 + 1e-12)
    return round(math.pi * (rx + rz) * (1.0 + (3.0 * h) / (10.0 + math.sqrt(4.0 - 3.0 * h))) * 100.0, 1)


def _measure_band_cm(vertices: np.ndarray, y_m: float, x_limit: float = 0.24) -> float:
    pts = vertices[(np.abs(vertices[:, 1] - y_m) <= 0.035) & (np.abs(vertices[:, 0]) <= x_limit)]
    if pts.shape[0] < 6:
        pts = vertices[np.abs(vertices[:, 1] - y_m) <= 0.08]
    if pts.shape[0] < 4:
        return 98.0
    rx = float(np.percentile(np.abs(pts[:, 0]), 96))
    rz = float(0.5 * (np.percentile(pts[:, 2], 96) - np.percentile(pts[:, 2], 4)))
    return _ellipse_circ_cm(max(rx, 0.12), max(rz, 0.08))


def _ensure_optimized_source(spec: Dict[str, Any], tmp_dir: Path) -> Path:
    gid = spec["garment_id"]
    final_tmp = tmp_dir / f"{gid}_opt.glb"
    if final_tmp.exists():
        return final_tmp

    raw_dl = tmp_dir / f"{gid}_dl.glb"
    if not raw_dl.exists():
        url = f"https://raw.githubusercontent.com/TechAngelX/softwear/main/public/3dmodels/{spec['url_path']}"
        subprocess.run(["curl", "-sL", url, "-o", str(raw_dl)], check=True)

    cur = tmp_dir / f"{gid}_dec.glb"
    subprocess.run(["npx", "--yes", "@gltf-transform/cli", "copy", str(raw_dl), str(cur)], check=True)

    resized = tmp_dir / f"{gid}_res.glb"
    subprocess.run(
        ["npx", "--yes", "@gltf-transform/cli", "resize", str(cur), str(resized), "--width", "512", "--height", "512"],
        check=True,
    )
    cur = resized

    if spec["simplify_ratio"] is not None:
        welded = tmp_dir / f"{gid}_weld.glb"
        simp = tmp_dir / f"{gid}_simp.glb"
        subprocess.run(["npx", "--yes", "@gltf-transform/cli", "weld", str(cur), str(welded)], check=True)
        subprocess.run(
            [
                "npx",
                "--yes",
                "@gltf-transform/cli",
                "simplify",
                str(welded),
                str(simp),
                "--ratio",
                str(spec["simplify_ratio"]),
                "--error",
                "0.01",
            ],
            check=True,
        )
        cur = simp

    cur.rename(final_tmp)
    return final_tmp


def main() -> None:
    tmp_dir = Path("/tmp/softwear_import")
    tmp_dir.mkdir(parents=True, exist_ok=True)

    garments_dir = TRYON_ROOT / "catalog" / "garments"
    cat_path = TRYON_ROOT / "catalog" / "catalog.json"
    existing_cat = json.loads(cat_path.read_text(encoding="utf-8"))

    # Keep the 3 bottoms from existing catalog
    bottoms = [g for g in existing_cat["garments"] if g["category"] == "bottom"]
    for b in bottoms:
        if b["garment_id"] == "relaxed-denim-jeans":
            b.setdefault("shop_type", "Jeans")
            b.setdefault("price", 128.0)
            b.setdefault("description", "13oz indigo selvedge denim jeans with relaxed straight leg and contrast stitching.")
        elif b["garment_id"] == "straight-leg-chinos":
            b.setdefault("shop_type", "Pants")
            b.setdefault("price", 88.0)
            b.setdefault("description", "Tailored stretch cotton twill chinos with clean straight leg.")
        else:
            b.setdefault("shop_type", "Pants")
            b.setdefault("price", 74.0)
            b.setdefault("description", "Tapered French terry athletic joggers with ribbed ankle cuffs.")

    imported_tops: List[Dict[str, Any]] = []
    for spec in REAL_GARMENTS:
        gid = spec["garment_id"]
        src_glb = _ensure_optimized_source(spec, tmp_dir)
        mesh = load_glb(src_glb)

        # Normalize from softwear's T-pose (men's 1.886m vs women's ~1.72m) into canonical 1.74m SMPL-X T-pose
        is_women = spec["url_path"].startswith("women/")
        if gid in ("suede-biker-jacket", "athletic-active-set"):
            sx, sy, sz, dz = (1.16, 1.005, 1.24, 0.022)
        elif gid == "tailored-suit-blazer":
            sx, sy, sz, dz = (0.98, 0.9224, 1.04, 0.015)
        elif is_women:
            sx, sy, sz, dz = (0.975, 1.005, 1.015, 0.022)
        else:
            sx, sy, sz, dz = (SX, SY, SZ, DZ)
        v = mesh.vertices.astype(np.float32).copy()
        v[:, 0] *= sx
        v[:, 1] *= sy
        v[:, 2] = v[:, 2] * sz + dz
        n = compute_vertex_normals(v, mesh.faces)

        g_dir = garments_dir / gid
        g_dir.mkdir(parents=True, exist_ok=True)
        master_glb = g_dir / f"{gid}_M.glb"
        glb_bytes = patch_glb_geometry(src_glb, master_glb, vertices=v, normals=n, flatten_root_transform=True)

        base_chest = _measure_band_cm(v, 1.28)
        base_waist = _measure_band_cm(v, 1.06)
        sh_pts = v[np.abs(v[:, 1] - 1.38) <= 0.04]
        base_shoulder = round(float(np.percentile(np.abs(sh_pts[:, 0]), 92)) * 200.0, 1) if len(sh_pts) > 4 else 44.0
        base_shoulder = min(max(base_shoulder, 38.0), 50.0)
        base_len = round(float(v[:, 1].max() - v[:, 1].min()) * 100.0, 1)

        variants: Dict[str, Any] = {}
        for sz, sc in SIZE_SCALES.items():
            variants[sz] = {
                "size": sz,
                "size_scale": sc,
                "glb_path": f"catalog/garments/{gid}/{master_glb.name}",
                "glb_size_kb": round(glb_bytes / 1024.0, 1),
                "vertex_count": int(v.shape[0]),
                "face_count": int(mesh.faces.shape[0]),
                "measurements_cm": {
                    "chest_cm": round(base_chest * sc, 1),
                    "waist_cm": round(base_waist * sc, 1),
                    "shoulder_cm": round(base_shoulder * sc, 1),
                    "body_length_cm": round(base_len * (1.0 + 0.25 * (sc - 1.0)), 1),
                },
            }

        meta = {
            "garment_id": gid,
            "name": spec["name"],
            "brand_style": spec["brand_style"],
            "shop_type": spec["shop_type"],
            "price": spec["price"],
            "description": spec["description"],
            "category": spec["category"],
            "rest_pose": "t_pose",
            "flatten_root_transform": True,
            "source_license": "MIT (TechAngelX/softwear)",
            "rig_version": "smplx_v1.2",
            "skeleton_joints": 22,
            "fabric_type": spec["fabric_type"],
            "fabric_stretch_pct": spec["fabric_stretch_pct"],
            "thickness_mm": spec["thickness_mm"],
            "ease_cm": spec["ease_cm"],
            "color_hex": spec["color_hex"],
            "sizes": list(SIZE_SCALES.keys()),
            "variants": variants,
        }
        (g_dir / "metadata.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
        imported_tops.append(meta)
        print(f"Imported {gid}: V={v.shape[0]}, size={glb_bytes / 1024:.1f} KB, chest={base_chest} cm")

    all_garments = imported_tops + bottoms
    catalog = {
        "schema_version": "1.2.0",
        "rig_version": "smplx_v1.2",
        "garment_count": len(all_garments),
        "total_size_variants": sum(len(g["variants"]) for g in all_garments),
        "garments": all_garments,
    }
    cat_path.write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    print(f"Updated catalog.json with {len(imported_tops)} real 3D tops/jackets + {len(bottoms)} bottoms.")


if __name__ == "__main__":
    main()
