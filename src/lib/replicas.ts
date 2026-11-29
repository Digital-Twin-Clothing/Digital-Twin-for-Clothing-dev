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
export type Sleeve = {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  half: number;
};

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

const s = (
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  half: number,
): Sleeve => ({ sx, sy, ex, ey, half });

const TEE: PhotoMap = {
  torso: { x0: 0.28, x1: 0.715, y0: 0.175, y1: 0.8 },
  sleeves: [s(0.29, 0.22, 0.13, 0.4, 0.07), s(0.705, 0.22, 0.87, 0.4, 0.07)],
};
const JACKET: PhotoMap = {
  torso: { x0: 0.26, x1: 0.735, y0: 0.165, y1: 0.8 },
  sleeves: [s(0.275, 0.27, 0.205, 0.7, 0.045), s(0.72, 0.27, 0.79, 0.7, 0.045)],
};
const SWEATPANT: PhotoMap = {
  torso: { x0: 0.225, x1: 0.775, y0: 0.165, y1: 0.86 },
};

/** Keyed by the product's handle on aimeleondore.com. */
export const REPLICAS: Record<string, ReplicaSpec> = {
  // ALD / Porsche Fleet Tee: small crest on the front, car print on the back.
  "ald-porsche-fleet-tee-2": {
    front: { image: 2, map: TEE },
    back: { image: 1, map: TEE },
  },
  // ALD / New Balance SONNY NY Logo Hoodie: no back photo, so the back uses the fabric close-up.
  "ald-new-balance-sonny-ny-logo-hoodie-1": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.31, x1: 0.69, y0: 0.33, y1: 0.8 },
        sleeves: [
          s(0.31, 0.37, 0.23, 0.79, 0.045),
          s(0.69, 0.37, 0.765, 0.79, 0.045),
        ],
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
    front: {
      image: 1,
      map: { torso: { x0: 0.135, x1: 0.86, y0: 0.27, y1: 0.74 } },
    },
    fabric: { image: 4, repeatCm: 6 },
  },
  // ---- Calibrated from the product photos (outline detection, checked by eye) ----
  // ALD / Porsche Long-Sleeve Apex Tee
  "ald-porsche-long-sleeve-apex-tee": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.282, x1: 0.715, y0: 0.176, y1: 0.816 },
        sleeves: [
          s(0.292, 0.234, 0.187, 0.796, 0.049),
          s(0.705, 0.232, 0.811, 0.798, 0.048),
        ],
      },
    },
    fabric: { image: 4, repeatCm: 10 },
  },
  // ALD / New Balance SONNY NY IFTB Tee
  "ald-new-balance-sonny-ny-iftb-tee-3": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.28, x1: 0.718, y0: 0.166, y1: 0.82 },
        sleeves: [
          s(0.29, 0.228, 0.227, 0.478, 0.063),
          s(0.708, 0.228, 0.768, 0.48, 0.062),
        ],
      },
    },
    back: {
      image: 3,
      map: {
        torso: { x0: 0.28, x1: 0.718, y0: 0.166, y1: 0.82 },
        sleeves: [
          s(0.29, 0.228, 0.231, 0.482, 0.062),
          s(0.708, 0.228, 0.778, 0.472, 0.064),
        ],
      },
    },
  },
  // ALD / New Balance SONNY NY Sportswear Crewneck Sweatshirt
  "ald-new-balance-sonny-ny-sportswear-crewneck-sweatshirt-1": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.282, x1: 0.71, y0: 0.172, y1: 0.774 },
        sleeves: [
          s(0.292, 0.234, 0.197, 0.786, 0.05),
          s(0.7, 0.23, 0.796, 0.786, 0.05),
        ],
      },
    },
    fabric: { image: 4, repeatCm: 10 },
  },
  // ALD / New Balance SONNY NY Full Zip Performance Hoodie
  "ald-new-balance-sonny-ny-full-zip-performance-hoodie": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.32, x1: 0.678, y0: 0.35, y1: 0.815 },
        sleeves: [
          s(0.33, 0.39, 0.256, 0.812, 0.05),
          s(0.668, 0.39, 0.736, 0.812, 0.05),
        ],
      },
    },
    back: {
      image: 3,
      map: {
        torso: { x0: 0.32, x1: 0.678, y0: 0.35, y1: 0.815 },
        sleeves: [
          s(0.33, 0.39, 0.256, 0.812, 0.05),
          s(0.668, 0.39, 0.736, 0.812, 0.05),
        ],
      },
    },
    hood: true,
  },
  // ALD / New Balance SONNY NY Logo Hoodie
  "ald-new-balance-sonny-ny-logo-hoodie": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.31, x1: 0.69, y0: 0.33, y1: 0.8 },
        sleeves: [
          s(0.31, 0.37, 0.23, 0.79, 0.045),
          s(0.69, 0.37, 0.765, 0.79, 0.045),
        ],
      },
    },
    fabric: { image: 3, repeatCm: 10 },
    hood: true,
  },
  // Cashmere Embroidered Logo Crewneck Sweatshirt
  "cashmere-embroidered-logo-crewneck-sweatshirt-2": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.279, x1: 0.718, y0: 0.182, y1: 0.788 },
        sleeves: [
          s(0.289, 0.244, 0.188, 0.795, 0.052),
          s(0.708, 0.244, 0.808, 0.794, 0.05),
        ],
      },
    },
    fabric: { image: 4, repeatCm: 10 },
  },
  // ALD / Porsche Racing Polo
  "ald-porsche-racing-polo": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.273, x1: 0.725, y0: 0.174, y1: 0.832 },
        sleeves: [
          s(0.282, 0.268, 0.181, 0.486, 0.069),
          s(0.715, 0.268, 0.82, 0.483, 0.069),
        ],
      },
    },
    back: {
      image: 4,
      map: {
        torso: { x0: 0.273, x1: 0.725, y0: 0.174, y1: 0.832 },
        sleeves: [
          s(0.282, 0.268, 0.183, 0.488, 0.069),
          s(0.715, 0.268, 0.817, 0.485, 0.068),
        ],
      },
    },
    collar: true,
  },
  // ALD / New Balance SONNY NY Long-Sleeve Practice Tee
  "ald-new-balance-sonny-ny-long-sleeve-practice-tee-1": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.268, x1: 0.73, y0: 0.166, y1: 0.796 },
        sleeves: [
          s(0.278, 0.268, 0.204, 0.789, 0.043),
          s(0.72, 0.266, 0.792, 0.785, 0.042),
        ],
      },
    },
    back: {
      image: 2,
      map: {
        torso: { x0: 0.268, x1: 0.733, y0: 0.166, y1: 0.794 },
        sleeves: [
          s(0.278, 0.268, 0.204, 0.789, 0.043),
          s(0.723, 0.26, 0.795, 0.785, 0.042),
        ],
      },
    },
  },
  // Cashmere Plaid Shirt
  "cashmere-plaid-shirt": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.285, x1: 0.706, y0: 0.16, y1: 0.82 },
        sleeves: [
          s(0.295, 0.266, 0.195, 0.813, 0.05),
          s(0.696, 0.266, 0.796, 0.813, 0.051),
        ],
      },
    },
    fabric: { image: 3, repeatCm: 16 },
    collar: true,
  },
  // ALD / Porsche GORE-TEX Cabrio Jacket
  "ald-porsche-gore-tex-cabrio-jacket-1": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.274, x1: 0.723, y0: 0.188, y1: 0.82 },
        sleeves: [
          s(0.284, 0.302, 0.194, 0.721, 0.051),
          s(0.713, 0.3, 0.803, 0.722, 0.05),
        ],
      },
    },
    back: {
      image: 4,
      map: {
        torso: { x0: 0.275, x1: 0.723, y0: 0.188, y1: 0.818 },
        sleeves: [
          s(0.285, 0.302, 0.195, 0.722, 0.05),
          s(0.713, 0.294, 0.802, 0.721, 0.049),
        ],
      },
    },
    collar: true,
  },
  // ALD / Vanson Paneled Leather Moto Jacket
  "ald-vanson-paneled-leather-moto-jacket": {
    front: {
      image: 1,
      map: {
        torso: { x0: 0.25, x1: 0.745, y0: 0.17, y1: 0.775 },
        sleeves: [
          s(0.26, 0.25, 0.168, 0.8, 0.055),
          s(0.735, 0.25, 0.81, 0.8, 0.055),
        ],
      },
    },
    back: {
      image: 2,
      map: {
        torso: { x0: 0.25, x1: 0.745, y0: 0.17, y1: 0.775 },
        sleeves: [
          s(0.26, 0.25, 0.168, 0.8, 0.055),
          s(0.735, 0.25, 0.81, 0.8, 0.055),
        ],
      },
    },
    collar: true,
  },
  // ALD / Porsche Performance Fleece Sweatpant
  "ald-porsche-performance-fleece-sweatpant": {
    front: {
      image: 1,
      map: { torso: { x0: 0.217, x1: 0.777, y0: 0.134, y1: 0.86 } },
    },
    back: {
      image: 2,
      map: { torso: { x0: 0.217, x1: 0.775, y0: 0.134, y1: 0.862 } },
    },
  },
  // ALD / Porsche Nylon Track Pant
  "ald-porsche-nylon-track-pant-1": {
    front: {
      image: 1,
      map: { torso: { x0: 0.237, x1: 0.757, y0: 0.136, y1: 0.854 } },
    },
    back: {
      image: 3,
      map: { torso: { x0: 0.237, x1: 0.76, y0: 0.136, y1: 0.854 } },
    },
  },
  // ALD Relaxed Fit Denim
  "ald-relaxed-fit-denim-1": {
    front: {
      image: 1,
      map: { torso: { x0: 0.273, x1: 0.723, y0: 0.138, y1: 0.862 } },
    },
    back: {
      image: 3,
      map: { torso: { x0: 0.273, x1: 0.723, y0: 0.138, y1: 0.864 } },
    },
  },
  // Cashmere Embroidered Logo Sweatpant
  "cashmere-embroidered-logo-sweatpant-2": {
    front: {
      image: 1,
      map: { torso: { x0: 0.26, x1: 0.735, y0: 0.14, y1: 0.858 } },
    },
    fabric: { image: 5, repeatCm: 10 },
  },
  // ALD / New Balance SONNY NY Gym Short
  "ald-new-balance-sonny-ny-gym-short-5": {
    front: {
      image: 1,
      map: { torso: { x0: 0.133, x1: 0.863, y0: 0.256, y1: 0.732 } },
    },
    fabric: { image: 5, repeatCm: 6 },
  },
  // ALD / New Balance SONNY NY Performance Short
  "ald-new-balance-sonny-ny-performance-short-3": {
    front: {
      image: 1,
      map: { torso: { x0: 0.13, x1: 0.863, y0: 0.256, y1: 0.732 } },
    },
    back: {
      image: 3,
      map: { torso: { x0: 0.133, x1: 0.86, y0: 0.256, y1: 0.732 } },
    },
  },
};

/** The product's handle, from its store URL (…/products/<handle>). */
export function handleOf(url: string): string | null {
  return /\/products\/([^/?#]+)/.exec(url)?.[1] ?? null;
}

/** The replica for a product, with photo URLs, or null if it has none. */
export function replicaFor(product: {
  url: string;
  images: string[];
}): ReplicaLook | null {
  const handle = handleOf(product.url);
  const spec = handle ? REPLICAS[handle] : undefined;
  if (!spec) return null;
  const url = (i: number) => product.images[i];
  if (!url(spec.front.image)) return null;
  return {
    front: { url: url(spec.front.image), map: spec.front.map },
    back:
      spec.back && url(spec.back.image)
        ? { url: url(spec.back.image), map: spec.back.map }
        : undefined,
    fabric:
      spec.fabric && url(spec.fabric.image)
        ? { url: url(spec.fabric.image), repeatCm: spec.fabric.repeatCm }
        : undefined,
    hood: spec.hood,
    collar: spec.collar,
  };
}
