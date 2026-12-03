"use client";

import { useEffect, useRef, useState } from "react";
import type { ReplicaLook } from "@/lib/replicas";
import type { OutfitGarment } from "@/lib/human/clothes";
import type { Skeleton } from "@/lib/human/smplx-body";
import { loadDressable, torsoMask } from "@/lib/human/dressable";
import type { SizeName } from "@/lib/human/rigged-fit";
import { ModelViewer } from "@/components/profile/ModelViewer";

/**
 * One piece of clothing to put on. Either a shop item whose shape and photos we build here
 * (what the garment code needs, plus the product photos to wrap on it), or a garment the 3D
 * service has already fitted to this body (just the .glb file to show).
 */
export type Wearable =
  | (Omit<OutfitGarment, "photos"> & { look?: ReplicaLook | null; glbUrl?: undefined; riggedUrl?: undefined })
  | { glbUrl: string }
  | { riggedUrl: string; mirror?: boolean; size?: SizeName };

type Fitted = { glbUrl: string };
type Rigged = { riggedUrl: string; mirror?: boolean; size?: SizeName };
const isRigged = (w: Wearable): w is Rigged => "riggedUrl" in w;
const isFitted = (w: Wearable): w is Fitted => !isRigged(w) && typeof w.glbUrl === "string";

/**
 * The person's own 3D body (built from their photos), wearing the given clothes. Built in the
 * browser, exported as a GLB in memory and shown in the same viewer as the profile page.
 */
export function DressedAvatar({
  avatarGlbUrl,
  skeleton,
  bodyHeightM,
  wearing,
}: {
  avatarGlbUrl: string;
  skeleton: Skeleton;
  bodyHeightM: number;
  wearing: Wearable[];
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const current = useRef<string | null>(null);
  // Rebuild only when the inputs really change (the Wearable objects are new on every render).
  const key = JSON.stringify([avatarGlbUrl, wearing.map((w) => (isRigged(w) ? [w.riggedUrl, w.mirror, w.size] : isFitted(w) ? [w.glbUrl] : [w.type, w.color, w.spec, w.actual, w.look]))]);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setFailed(false);
    (async () => {
      try {
        const THREE = await import("three");
        const [{ GLTFExporter }, { GLTFLoader }, { buildGarmentMesh }, { loadReplicaPhotos }, body] = await Promise.all([
          import("three/examples/jsm/exporters/GLTFExporter.js"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("@/lib/human/clothes"),
          import("@/lib/human/photos"),
          loadDressable(avatarGlbUrl, skeleton),
        ]);
        const scene = new THREE.Group();

        const skin = new THREE.BufferGeometry();
        skin.setAttribute("position", new THREE.BufferAttribute(body.mesh.positions, 3));
        skin.setIndex(new THREE.BufferAttribute(body.mesh.tris, 1));
        skin.computeVertexNormals();
        const bodyMesh = new THREE.Mesh(skin, new THREE.MeshStandardMaterial({ color: "#d8cfc5", roughness: 0.85, metalness: 0 }));
        bodyMesh.name = "body";
        scene.add(bodyMesh);

        for (const w of wearing) {
          if (isRigged(w)) {
            // A rigged garment made for the standard body: moved and scaled onto this person's body.
            const [{ fitRiggedGarment }, { loadGarment }] = await Promise.all([import("@/lib/human/rigged-fit"), import("@/lib/human/gltf-loader")]);
            const loaded = await loadGarment(w.riggedUrl);
            const piece = new THREE.Group();
            piece.name = "garment-rigged";
            const normals = skin.getAttribute("normal").array as Float32Array;
            for (const mesh of fitRiggedGarment(loaded.scene, skeleton, { positions: body.mesh.positions, normals, torso: torsoMask(body) }, { mirror: w.mirror, size: w.size })) piece.add(mesh);
            scene.add(piece);
            continue;
          }
          if (isFitted(w)) {
            // A garment the 3D service fitted to this body: keep its surface and material, drop the skeleton.
            const fitted = await new GLTFLoader().loadAsync(w.glbUrl);
            const piece = new THREE.Group();
            piece.name = "garment-fitted";
            fitted.scene.traverse((o) => {
              const m = o as import("three").Mesh;
              if (!m.isMesh) return;
              const geometry = m.geometry.clone();
              geometry.deleteAttribute("skinIndex");
              geometry.deleteAttribute("skinWeight");
              piece.add(new THREE.Mesh(geometry, m.material));
            });
            scene.add(piece);
            continue;
          }
          const photos = w.look
            ? await loadReplicaPhotos(w.look).catch((error) => {
                console.error("Product photos unavailable, using the plain colour:", error);
                return undefined;
              })
            : undefined;
          scene.add(buildGarmentMesh(body.asset, body.shape, { ...w, photos }));
        }

        const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
        if (cancelled) return;
        const next = URL.createObjectURL(new Blob([glb as ArrayBuffer], { type: "model/gltf-binary" }));
        const previous = current.current;
        current.current = next;
        setUrl(next);
        setBusy(false);
        if (previous) setTimeout(() => URL.revokeObjectURL(previous), 2000);
      } catch (error) {
        console.error("Could not dress the 3D body:", error);
        if (!cancelled) {
          setFailed(true);
          setBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current);
    },
    [],
  );

  if (failed && !url) return <p className="p-8 text-center text-sm text-mute">The 3D preview could not be shown in this browser.</p>;
  return (
    <div className="relative h-full w-full">
      {url && <ModelViewer src={url} alt="Your 3D body wearing the selected clothes" bodyHeightM={bodyHeightM} />}
      {busy && (
        <div
          className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-line bg-card/90 px-4 py-1.5 text-xs text-mute shadow-sm"
          role="status"
          aria-live="polite"
        >
          {url ? "Changing outfit…" : "Dressing your 3D body…"}
        </div>
      )}
    </div>
  );
}
