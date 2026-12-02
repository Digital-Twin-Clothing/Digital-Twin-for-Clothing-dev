import type { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** A GLTFLoader that can also open Draco-compressed files (the decoder is served from /draco). */
export async function newGltfLoader(): Promise<GLTFLoader> {
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
    import("three/examples/jsm/loaders/GLTFLoader.js"),
    import("three/examples/jsm/loaders/DRACOLoader.js"),
  ]);
  const draco = new DRACOLoader();
  draco.setDecoderPath("/draco/");
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  return loader;
}

const garments = new Map<string, Promise<import("three/examples/jsm/loaders/GLTFLoader.js").GLTF>>();

/** A garment file, loaded once and kept (fitting reads it but never changes it). */
export function loadGarment(url: string) {
  let cached = garments.get(url);
  if (!cached) {
    cached = newGltfLoader().then((loader) => loader.loadAsync(url));
    garments.set(url, cached);
    cached.catch(() => garments.delete(url));
  }
  return cached;
}
