// Loads product photos for a replica in the browser and prepares them as textures.

import * as THREE from "three";
import type { ReplicaLook } from "@/lib/replicas";
import type { GarmentPhotos } from "./clothes";

/** Longest side of a prepared photo, in pixels. */
const MAX_SIZE = 768;
/** How far (in pixels) garment colour is spread over the photo's background. */
const FILL_PASSES = 28;

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous"; // the store's image server allows this, so the pixels can be used
  img.src = url;
  await img.decode();
  return img;
}

/**
 * Product photos have a plain background around the garment. Where the 3D garment
 * maps slightly past the garment's edge, that background would show as grey patches,
 * so it is replaced by the nearest garment colour.
 */
export function fillBackground(data: Uint8ClampedArray, w: number, h: number) {
  const corner = (x0: number, y0: number) => {
    const c = [0, 0, 0];
    for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) for (let k = 0; k < 3; k++) c[k] += data[(y * w + x) * 4 + k] / 36;
    return c;
  };
  const corners = [corner(0, 0), corner(w - 6, 0), corner(0, h - 6), corner(w - 6, h - 6)];
  const bg = [0, 1, 2].map((k) => corners.reduce((t, c) => t + c[k], 0) / 4);
  const isBg = new Uint8Array(w * h);
  let sum = [0, 0, 0], count = 0;
  for (let i = 0; i < w * h; i++) {
    const d = Math.abs(data[i * 4] - bg[0]) + Math.abs(data[i * 4 + 1] - bg[1]) + Math.abs(data[i * 4 + 2] - bg[2]);
    if (d < 16) isBg[i] = 1;
    else {
      for (let k = 0; k < 3; k++) sum[k] += data[i * 4 + k];
      count++;
    }
  }
  for (let pass = 0; pass < FILL_PASSES; pass++) {
    const filled: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!isBg[i]) continue;
        const c = [0, 0, 0];
        let n = 0;
        for (const j of [i - 1, i + 1, i - w, i + w]) {
          if (j < 0 || j >= w * h || isBg[j] || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
          for (let k = 0; k < 3; k++) c[k] += data[j * 4 + k];
          n++;
        }
        if (n) {
          for (let k = 0; k < 3; k++) data[i * 4 + k] = c[k] / n;
          filled.push(i);
        }
      }
    }
    if (!filled.length) break;
    for (const i of filled) isBg[i] = 0;
  }
  if (count) sum = sum.map((v) => v / count);
  for (let i = 0; i < w * h; i++) if (isBg[i]) for (let k = 0; k < 3; k++) data[i * 4 + k] = sum[k];
}

async function photoTexture(url: string, fill: boolean): Promise<THREE.Texture> {
  const img = await loadImage(url);
  const scale = Math.min(1, MAX_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  if (fill) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    fillBackground(pixels.data, canvas.width, canvas.height);
    ctx.putImageData(pixels, 0, 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.userData.mimeType = "image/jpeg"; // keeps the exported 3D file small
  return texture;
}

/** Loads all of a replica's photos as textures ready for buildOutfit. */
export async function loadReplicaPhotos(look: ReplicaLook): Promise<GarmentPhotos> {
  const [front, back, fabric] = await Promise.all([
    photoTexture(look.front.url, true),
    look.back ? photoTexture(look.back.url, true) : Promise.resolve(undefined),
    look.fabric ? photoTexture(look.fabric.url, false) : Promise.resolve(undefined),
  ]);
  return {
    front: { texture: front, map: look.front.map },
    back: back && look.back ? { texture: back, map: look.back.map } : undefined,
    fabric: fabric && look.fabric ? { texture: fabric, repeatCm: look.fabric.repeatCm } : undefined,
    hood: look.hood,
    collar: look.collar,
  };
}
