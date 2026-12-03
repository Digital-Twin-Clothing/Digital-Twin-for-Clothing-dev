import type { HumanAsset } from "./asset";
import type { HumanShape } from "./shape";
import type { BodyMesh, Skeleton } from "./smplx-body";

export type Dressable = { mesh: BodyMesh; asset: HumanAsset; shape: HumanShape };
const bodies = new Map<string, Promise<Dressable>>();

/** Reads the avatar's mesh from its .glb and works out the parts and levels the garment code needs. */
export function loadDressable(url: string, skeleton: Skeleton): Promise<Dressable> {
  const key = url;
  let cached = bodies.get(key);
  if (!cached) {
    cached = (async () => {
      const [{ GLTFLoader }, { dressableBody }] = await Promise.all([
        import("three/examples/jsm/loaders/GLTFLoader.js"),
        import("@/lib/human/smplx-body"),
      ]);
      const gltf = await new GLTFLoader().loadAsync(url);
      let geometry: import("three").BufferGeometry | null = null;
      gltf.scene.traverse((o) => {
        const m = o as import("three").Mesh;
        if (!geometry && m.isMesh) geometry = m.geometry;
      });
      if (!geometry) throw new Error("The 3D body has no surface");
      const g = geometry as import("three").BufferGeometry;
      const positions = Float32Array.from(g.getAttribute("position").array as ArrayLike<number>);
      const tris = Uint16Array.from(g.getIndex()!.array as ArrayLike<number>);
      return { mesh: { positions, tris }, ...dressableBody({ positions, tris }, skeleton) };
    })();
    bodies.set(key, cached);
    cached.catch(() => bodies.delete(key));
  }
  return cached;
}


/** 1 for the vertices that belong to the torso (not arms, legs or head), 0 elsewhere. */
export function torsoMask(body: Dressable): Uint8Array {
  const torso = body.asset.partNames.indexOf("torso");
  const mask = new Uint8Array(body.asset.parts.length);
  for (let v = 0; v < mask.length; v++) mask[v] = body.asset.parts[v] === torso ? 1 : 0;
  return mask;
}
