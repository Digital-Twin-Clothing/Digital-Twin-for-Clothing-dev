// @vitest-environment jsdom
// The browser exports the body + garment as a GLB for the viewer (components/profile/Mannequin.tsx).
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { bodyLayout, buildMannequin } from "@/lib/mannequin";
import { buildGarment } from "@/lib/garment";

describe("GLB export", () => {
  it("produces a valid GLB containing the body and a double-sided garment", async () => {
    const body = { heightCm: 165, chestCm: 90, waistCm: 72, hipCm: 98 };
    const scene = new THREE.Group();
    scene.add(buildMannequin(body));
    scene.add(buildGarment(bodyLayout(body), { type: "Dresses", color: "#8e2a2f", spec: { chest: 36, waist: 29, hip: 39 } }));

    const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
    const view = new DataView(glb);
    expect(new TextDecoder().decode(new Uint8Array(glb, 0, 4))).toBe("glTF");
    expect(view.getUint32(4, true)).toBe(2); // glTF 2.0
    expect(view.getUint32(8, true)).toBe(glb.byteLength);

    const jsonLength = view.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)));
    const names: string[] = json.nodes.map((n: { name?: string }) => n.name);
    expect(names).toEqual(expect.arrayContaining(["torso", "head", "garment-torso", "garment-skirt"]));
    expect(json.materials.some((m: { doubleSided?: boolean }) => m.doubleSided)).toBe(true);
    expect(glb.byteLength).toBeLessThan(3_000_000); // small enough to build instantly in the browser
  });
});
