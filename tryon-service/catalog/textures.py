"""
Procedural PBR-ready PNG fabric texture generator (256x256) for catalog garments.
Generates cotton jersey, ribbed knit, fleece, oxford weave, athletic mesh,
chino twill, and indigo denim textures with realistic hem/collar/seam details.
"""

from __future__ import annotations

import io
from typing import Tuple

import numpy as np
from PIL import Image


def generate_fabric_texture_png(
    base_rgb: Tuple[int, int, int],
    style: str = "jersey",
    size: int = 256,
) -> bytes:
    """Return PNG bytes for a 256x256 garment albedo texture with weave + seam details."""
    rng = np.random.default_rng(abs(hash((base_rgb, style))) % (2**32))
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / size
    v = yy / size  # v=0 bottom in GLTF? Note GLTF v=0 is top of image; uv v=0 is bottom hem

    img = np.zeros((size, size, 3), dtype=np.float32)
    img[:, :] = np.array(base_rgb, dtype=np.float32)

    if style == "jersey":
        weave = np.sin(xx * 1.8) * 3.0 + np.sin(yy * 2.4) * 2.5
        grain = rng.normal(0.0, 3.0, (size, size))
        img += (weave + grain)[:, :, None]
    elif style == "ribbed":
        rib = np.sin(xx * 2.6) * 10.0
        grain = rng.normal(0.0, 2.2, (size, size))
        img += (rib + grain)[:, :, None]
    elif style == "fleece":
        grain = rng.normal(0.0, 5.5, (size, size))
        soft = np.sin(xx * 0.9 + yy * 0.7) * 3.0
        img += (grain + soft)[:, :, None]
    elif style == "oxford":
        check = (np.sin(xx * 2.2) * np.sin(yy * 2.2)) * 6.0
        grain = rng.normal(0.0, 2.5, (size, size))
        img += (check + grain)[:, :, None]
        # Center front button placket line near u ~ 0.25 or 0.75 (front is theta=pi/2 -> u=0.25)
        placket = np.exp(-(((u - 0.25) / 0.015) ** 2))
        img -= placket[:, :, None] * 14.0
    elif style == "denim":
        twill = np.sin((xx + yy * 1.4) * 1.9) * 8.5
        slub = rng.normal(0.0, 5.0, (size, size))
        # Subtle thigh fade highlight around front/back
        fade = np.exp(-(((v - 0.45) / 0.22) ** 2)) * 12.0
        img += (twill + slub + fade)[:, :, None]
        # Contrast gold-tan side seam / waistband stitching near top & bottom
        stitch_mask = (np.abs(v - 0.06) < 0.008) | (np.abs(v - 0.94) < 0.008)
        stitch_dash = (np.sin(xx * 1.6) > 0.2) & stitch_mask
        img[stitch_dash] = np.array([196.0, 152.0, 88.0], dtype=np.float32)
    elif style == "twill":
        twill = np.sin((xx + yy) * 2.1) * 4.5
        grain = rng.normal(0.0, 2.8, (size, size))
        img += (twill + grain)[:, :, None]
    elif style == "mesh":
        dots = (np.sin(xx * 3.2) * np.sin(yy * 3.2)) * 7.0
        img += dots[:, :, None]

    # Subtle top/bottom hem seam shading
    hem_top = np.exp(-(((v - 0.05) / 0.014) ** 2)) * 14.0
    hem_bot = np.exp(-(((v - 0.95) / 0.014) ** 2)) * 14.0
    img -= (hem_top + hem_bot)[:, :, None]

    arr = np.clip(img, 8, 248).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG", optimize=True)
    return buf.getvalue()
