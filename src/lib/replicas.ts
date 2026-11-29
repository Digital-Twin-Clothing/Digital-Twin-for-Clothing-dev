// Hand-calibrated 3D replicas of a few shop items. Each one's product photos
// (flat shots on a plain background) are wrapped onto its 3D garment, so the
// colour, fabric, prints and logos are the real ones; the shape already comes
// from the store's garment measurements.
//
// Photo coordinates are fractions of the photo's width (x) and height (y), from
// the top-left corner, measured on the store's own product photos.

/** Where the garment's parts are in one product photo. */
export type PhotoMap = {
  /** The torso: left/right side seams at the chest, and top (collar) to hem. For bottoms, the whole garment. */
  torso: { x0: number; x1: number; y0: number; y1: number };
  /**
   * Each sleeve as it lies in the photo: shoulder seam (sx, sy) to cuff centre (ex, ey),
   * and half the sleeve's width. Index 0 is the sleeve on the photo's left.
   */
  sleeves?: [Sleeve, Sleeve];
};
export type Sleeve = { sx: number; sy: number; ex: number; ey: number; half: number };

export type ReplicaSpec = {
  /** Which product photo (index in the store's image list) shows the front, and how it maps. */
  front: { image: number; map: PhotoMap };
  /** The back, if the store has a back photo. */
  back?: { image: number; map: PhotoMap };
  /** A close-up of the fabric, tiled wherever there is no photo (for example the back). */
  fabric?: { image: number; repeatCm: number };
  /** Extra shape details. */
  hood?: boolean;
  collar?: boolean;
};

/** A replica with its photos resolved to URLs: what the 3D viewer needs. */
export type ReplicaLook = {
  front: { url: string; map: PhotoMap };
  back?: { url: string; map: PhotoMap };
  fabric?: { url: string; repeatCm: number };
  hood?: boolean;
  collar?: boolean;
};

const s = (sx: number, sy: number, ex: number, ey: number, half: number): Sleeve => ({ sx, sy, ex, ey, half });

const TEE: PhotoMap = {
  torso: { x0: 0.28, x1: 0.715, y0: 0.175, y1: 0.8 },
  sleeves: [s(0.29, 0.22, 0.13, 0.4, 0.07), s(0.705, 0.22, 0.87, 0.4, 0.07)],
};
const JACKET: PhotoMap = {
  torso: { x0: 0.26, x1: 0.735, y0: 0.165, y1: 0.8 },
  sleeves: [s(0.275, 0.27, 0.205, 0.7, 0.045), s(0.72, 0.27, 0.79, 0.7, 0.045)],
};
const SWEATPANT: PhotoMap = { torso: { x0: 0.225, x1: 0.775, y0: 0.165, y1: 0.86 } };

/** Keyed by the product's handle on aimeleondore.com. */
export const REPLICAS: Record<string, ReplicaSpec> = {
  // ALD / Porsche Fleet Tee: small crest on the front, car print on the back.
  "ald-porsche-fleet-tee-2": { front: { image: 2, map: TEE }, back: { image: 1, map: TEE } },
  // ALD / New Balance SONNY NY Logo Hoodie: no back photo, so the back uses the fabric close-up.
  "ald-new-balance-sonny-ny-logo-hoodie-1": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.31, x1: 0.69, y0: 0.33, y1: 0.8 },
        sleeves: [s(0.31, 0.37, 0.23, 0.79, 0.045), s(0.69, 0.37, 0.765, 0.79, 0.045)],
      },
    },
    fabric: { image: 4, repeatCm: 12 },
    hood: true,
  },
  // ALD / Timberland Leather Barn Jacket: suede with a brown collar.
  "ald-timberland-canvas-leather-barn-jacket": {
    front: { image: 1, map: JACKET },
    back: { image: 2, map: JACKET },
    collar: true,
  },
  // ALD / Porsche Performance Fleece Sweatpant.
  "ald-porsche-performance-fleece-sweatpant-1": {
    front: { image: 1, map: SWEATPANT },
    back: { image: 2, map: SWEATPANT },
  },
  // ALD / New Balance SONNY NY Gym Short: mesh; the back uses the mesh close-up.
  "ald-new-balance-sonny-ny-gym-short-6": {
    front: { image: 1, map: { torso: { x0: 0.135, x1: 0.86, y0: 0.27, y1: 0.74 } } },
    fabric: { image: 4, repeatCm: 6 },
  },
};

/** The product's handle, from its store URL (…/products/<handle>). */
export function handleOf(url: string): string | null {
  return /\/products\/([^/?#]+)/.exec(url)?.[1] ?? null;
}

/** The replica for a product, with photo URLs, or null if it has none. */
export function replicaFor(product: { url: string; images: string[] }): ReplicaLook | null {
  const handle = handleOf(product.url);
  const spec = handle ? REPLICAS[handle] : undefined;
  if (!spec) return null;
  const url = (i: number) => product.images[i];
  if (!url(spec.front.image)) return null;
  return {
    front: { url: url(spec.front.image), map: spec.front.map },
    back: spec.back && url(spec.back.image) ? { url: url(spec.back.image), map: spec.back.map } : undefined,
    fabric: spec.fabric && url(spec.fabric.image) ? { url: url(spec.fabric.image), repeatCm: spec.fabric.repeatCm } : undefined,
    hood: spec.hood,
    collar: spec.collar,
  };
}
