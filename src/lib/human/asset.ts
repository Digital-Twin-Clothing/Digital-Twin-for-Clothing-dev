// Reads public/models/human-body.json (built by scripts/build_body_asset.py from
// MakeHuman's CC0 base mesh and targets) into typed arrays.

export type RawHumanAsset = {
  source: string;
  unitsPerMetre: number;
  vertexCount: number;
  positions: string;
  meshes: Record<"body" | "eyes" | "tights" | "skirt", string>;
  partNames: string[];
  parts: string;
  armWeights: Record<"L" | "R", string>;
  joints: Record<string, number[]>;
  measures: Record<string, number[]>;
  targets: Record<string, { idx: string; delta: string; scale: number }>;
};

export type Target = { idx: Uint16Array; delta: Float32Array };

export type HumanAsset = {
  unitsPerMetre: number;
  vertexCount: number;
  /** Base mesh vertex positions (MakeHuman units: decimetres). */
  base: Float32Array;
  meshes: Record<"body" | "eyes" | "tights" | "skirt", Uint16Array>;
  partNames: string[];
  /** Part index per vertex, into partNames. */
  parts: Uint8Array;
  /** How much each vertex follows the left (L) / right (R) arm, 0-255. */
  armWeights: Record<"L" | "R", Uint8Array>;
  joints: Record<string, number[]>;
  measures: Record<string, number[]>;
  targets: Record<string, Target>;
};

function bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Copies into a fresh, aligned buffer and reads little-endian values. */
function typed<T extends Float32Array | Uint16Array | Int16Array>(
  b64: string,
  Kind: { new (buffer: ArrayBuffer): T; BYTES_PER_ELEMENT: number },
): T {
  const raw = bytes(b64);
  return new Kind(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
}

export function decodeHumanAsset(raw: RawHumanAsset): HumanAsset {
  const targets: Record<string, Target> = {};
  for (const [name, t] of Object.entries(raw.targets)) {
    const q = typed(t.delta, Int16Array);
    const delta = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) delta[i] = q[i] * t.scale;
    targets[name] = { idx: typed(t.idx, Uint16Array), delta };
  }
  return {
    unitsPerMetre: raw.unitsPerMetre,
    vertexCount: raw.vertexCount,
    base: typed(raw.positions, Float32Array),
    meshes: {
      body: typed(raw.meshes.body, Uint16Array),
      eyes: typed(raw.meshes.eyes, Uint16Array),
      tights: typed(raw.meshes.tights, Uint16Array),
      skirt: typed(raw.meshes.skirt, Uint16Array),
    },
    partNames: raw.partNames,
    parts: bytes(raw.parts),
    armWeights: { L: bytes(raw.armWeights.L), R: bytes(raw.armWeights.R) },
    joints: raw.joints,
    measures: raw.measures,
    targets,
  };
}

let loading: Promise<HumanAsset> | null = null;

/** Loads the body model once per page (browser only). */
export function loadHumanAsset(url = "/models/human-body.json"): Promise<HumanAsset> {
  loading ??= fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`Body model failed to load (${r.status})`);
      return r.json() as Promise<RawHumanAsset>;
    })
    .then(decodeHumanAsset)
    .catch((e) => {
      loading = null; // allow a retry later
      throw e;
    });
  return loading;
}
