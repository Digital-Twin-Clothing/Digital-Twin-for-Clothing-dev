// Loads product photos for a replica in the browser and prepares them as textures.

import * as THREE from "three";
import type { ReplicaLook } from "@/lib/replicas";
import type { GarmentPhotos } from "./clothes";

/** Longest side of a prepared photo, in pixels. */
const MAX_SIZE = 768;
/** Snapped coordinates land at least this many pixels inside the garment, away from its edge. */
const EDGE_MARGIN = 4;

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous"; // the store's image server allows this, so the pixels can be used
  img.src = url;
  await img.decode();
  return img;
}

/** Moves a photo coordinate (fractions of width and height) onto the garment if it lands on background. */
export type Snap = (u: number, v: number) => [number, number];

/**
 * Product photos have a plain background around the garment. Wherever the 3D garment's
 * photo coordinates land on that background (for example the shoulder above a sloping
 * seam), it would show as a white patch. This:
 *   1. finds the background (the corners' colour),
 *   2. finds the garment's "core": garment pixels a few pixels away from its edge,
 *   3. for every other pixel, finds the nearest core pixel (one breadth-first pass),
 *   4. paints the background (and the garment's thin edge band) with that nearest garment colour, and
 *   5. returns a snap() that moves background coordinates onto that nearest core pixel.
 */
export function fillBackground(data: Uint8ClampedArray, w: number, h: number): Snap {
  const n = w * h;
  const corner = (x0: number, y0: number) => {
    const c = [0, 0, 0];
    for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) for (let k = 0; k < 3; k++) c[k] += data[(y * w + x) * 4 + k] / 36;
    return c;
  };
  const corners = [corner(0, 0), corner(w - 6, 0), corner(0, h - 6), corner(w - 6, h - 6)];
  const bg = [0, 1, 2].map((k) => corners.reduce((t, c) => t + c[k], 0) / 4);
  const isBg = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.abs(data[i * 4] - bg[0]) + Math.abs(data[i * 4 + 1] - bg[1]) + Math.abs(data[i * 4 + 2] - bg[2]);
    if (d < 16) isBg[i] = 1;
  }

  const neighbours = (i: number, visit: (j: number) => void) => {
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < n - w) visit(i + w);
  };

  // Distance (in steps) from the background, for garment pixels.
  const depth = new Int32Array(n).fill(-1);
  let queue = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = 0; i < n; i++) if (isBg[i]) (depth[i] = 0), (queue[tail++] = i);
  if (tail === n) return (u, v) => [u, v]; // no garment found: leave the photo as it is
  while (head < tail) {
    const i = queue[head++];
    neighbours(i, (j) => {
      if (depth[j] === -1) (depth[j] = depth[i] + 1), (queue[tail++] = j);
    });
  }

  // Nearest core pixel for every pixel.
  const nearest = new Int32Array(n).fill(-1);
  const away = new Int32Array(n); // steps from the nearest core pixel
  queue = new Int32Array(n);
  head = tail = 0;
  for (let i = 0; i < n; i++) if (depth[i] > EDGE_MARGIN || (depth[i] === -1 && !isBg[i])) (nearest[i] = i), (queue[tail++] = i);
  if (!tail) for (let i = 0; i < n; i++) if (!isBg[i]) (nearest[i] = i), (queue[tail++] = i); // garment thinner than the margin
  while (head < tail) {
    const i = queue[head++];
    neighbours(i, (j) => {
      if (nearest[j] === -1) (nearest[j] = nearest[i]), (away[j] = away[i] + 1), (queue[tail++] = j);
    });
  }

  // Everything that is not core (the background, and the thin bright halo that anti-aliasing and
  // JPEG compression leave around the garment) is painted with the nearest garment colour. Left alone,
  // the halo would be stretched into white streaks wherever the 3D garment is wider than the photo.
  for (let i = 0; i < n; i++) {
    if (nearest[i] === i) continue;
    const s = nearest[i] * 4;
    data[i * 4] = data[s];
    data[i * 4 + 1] = data[s + 1];
    data[i * 4 + 2] = data[s + 2];
  }

  // Smooth the painted area. Painted straight from the nearest garment pixel, every row would carry that
  // row's stitching and fading outwards as horizontal streaks on the sides of the 3D garment.
  const radius = Math.max(8, Math.round(w * 0.03));
  const blurred = boxBlur(data, w, h, radius);
  // Far from the garment the fill fades to the garment's average colour, so the parts of the 3D garment
  // the photo does not show (the sides) read as plain cloth of the same colour, not as a stretched edge.
  const mean = [0, 0, 0];
  let cores = 0;
  for (let i = 0; i < n; i++) {
    if (nearest[i] !== i) continue;
    for (let k = 0; k < 3; k++) mean[k] += data[i * 4 + k];
    cores++;
  }
  for (let k = 0; k < 3; k++) mean[k] /= Math.max(1, cores);
  const fade = Math.max(1, Math.round(w * 0.06));
  for (let i = 0; i < n; i++) {
    if (nearest[i] === i) continue;
    const t = Math.min(1, away[i] / fade);
    for (let k = 0; k < 3; k++) data[i * 4 + k] = blurred[i * 4 + k] * (1 - t) + mean[k] * t;
  }

  // The painted area is smooth, so coordinates outside the garment can simply read it (clamped to the photo).
  return (u, v) => [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))];
}

/** Box blur of the RGB channels (a copy; the alpha channel is left out). Two passes of a running sum. */
function boxBlur(data: Uint8ClampedArray, w: number, h: number, r: number): Uint8ClampedArray {
  const pass = (src: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(src.length);
    const [len, lines, step, lineStep] = horizontal ? [w, h, 1, w] : [h, w, w, 1];
    for (let l = 0; l < lines; l++) {
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        let count = 0;
        const at = (i: number) => (l * lineStep + i * step) * 4 + k;
        for (let i = 0; i <= Math.min(r, len - 1); i++) (sum += src[at(i)]), count++;
        for (let i = 0; i < len; i++) {
          out[at(i)] = sum / count;
          const add = i + r + 1;
          const drop = i - r;
          if (add < len) (sum += src[at(add)]), count++;
          if (drop >= 0) (sum -= src[at(drop)]), count--;
        }
      }
    }
    return out;
  };
  const start = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) start[i] = data[i];
  const result = pass(pass(start, true), false);
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i++) out[i] = result[i];
  return out;
}

async function photoTexture(url: string, fill: boolean): Promise<{ texture: THREE.Texture; snap?: Snap }> {
  const img = await loadImage(url);
  const scale = Math.min(1, MAX_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  let snap: Snap | undefined;
  if (fill) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    snap = fillBackground(pixels.data, canvas.width, canvas.height);
    ctx.putImageData(pixels, 0, 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.userData.mimeType = "image/jpeg"; // keeps the exported 3D file small
  return { texture, snap };
}

/** Loads all of a replica's photos as textures ready for buildOutfit. */
export async function loadReplicaPhotos(look: ReplicaLook): Promise<GarmentPhotos> {
  const [front, back, fabric] = await Promise.all([
    photoTexture(look.front.url, true),
    look.back ? photoTexture(look.back.url, true) : Promise.resolve(undefined),
    look.fabric ? photoTexture(look.fabric.url, false) : Promise.resolve(undefined),
  ]);
  return {
    front: { texture: front.texture, map: look.front.map, snap: front.snap },
    back: back && look.back ? { texture: back.texture, map: look.back.map, snap: back.snap } : undefined,
    fabric: fabric && look.fabric ? { texture: fabric.texture, repeatCm: look.fabric.repeatCm } : undefined,
    hood: look.hood,
    collar: look.collar,
  };
}
