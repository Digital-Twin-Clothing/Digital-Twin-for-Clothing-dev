"use client";

import { useEffect, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const thumbCache = new Map<string, string>();

type QueueJob = {
  glbUrl: string;
  resolve: (dataUrl: string) => void;
  reject: () => void;
};

const queue: QueueJob[] = [];
let processing = false;

let sharedRenderer: THREE.WebGLRenderer | null = null;
let sharedScene: THREE.Scene | null = null;
let sharedEnvRT: THREE.WebGLRenderTarget | null = null;
let sharedCamera: THREE.PerspectiveCamera | null = null;
let sharedLoader: GLTFLoader | null = null;

function resetStudio() {
  sharedEnvRT?.dispose();
  sharedRenderer?.dispose();
  sharedRenderer = null;
  sharedScene = null;
  sharedEnvRT = null;
  sharedCamera = null;
  sharedLoader = null;
}

function ensureStudio() {
  if (sharedRenderer && sharedScene && sharedCamera && sharedLoader) {
    if (!sharedRenderer.getContext().isContextLost()) return;
    resetStudio();
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(480, 640);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.domElement.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    resetStudio();
  });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf6f3ed);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRT = pmrem.fromScene(roomEnv, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.72;
  roomEnv.dispose();
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xfffdf9, 0xcbc3b6, 0.95));
  const key = new THREE.DirectionalLight(0xfffaf2, 1.5);
  key.position.set(2.2, 3.8, 3.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xebf2ff, 0.7);
  rim.position.set(-2.4, 2.0, -2.2);
  scene.add(rim);

  sharedRenderer = renderer;
  sharedScene = scene;
  sharedEnvRT = envRT;
  sharedCamera = new THREE.PerspectiveCamera(34, 480 / 640, 0.05, 50);
  sharedLoader = new GLTFLoader();
}

function disposeGroup(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.dispose();
      }
    }
  });
}

async function drainQueue() {
  if (processing) return;
  processing = true;
  try {
    ensureStudio();
    while (queue.length > 0) {
      const job = queue.shift()!;
      const cached = thumbCache.get(job.glbUrl);
      if (cached) {
        job.resolve(cached);
        continue;
      }
      try {
        const gltf = await new Promise<{ scene: THREE.Group }>((res, rej) => {
          sharedLoader!.load(job.glbUrl, res, undefined, rej);
        });
        gltf.scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh && mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
            }
          }
        });

        sharedScene!.add(gltf.scene);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x * 0.9, size.y * 1.15, size.z, 0.55);
        const dist = maxDim * 1.55;

        sharedCamera!.position.set(center.x + dist * 0.22, center.y + size.y * 0.05, center.z + dist * 0.97);
        sharedCamera!.lookAt(center);
        sharedRenderer!.render(sharedScene!, sharedCamera!);

        const dataUrl = sharedRenderer!.domElement.toDataURL("image/png");
        sharedScene!.remove(gltf.scene);
        disposeGroup(gltf.scene);

        thumbCache.set(job.glbUrl, dataUrl);
        job.resolve(dataUrl);
      } catch {
        if (sharedRenderer?.getContext().isContextLost()) resetStudio();
        job.reject();
      }
    }
  } finally {
    processing = false;
  }
}

function renderThumbnail(glbUrl: string): Promise<string> {
  const cached = thumbCache.get(glbUrl);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    queue.push({ glbUrl, resolve, reject });
    void drainQueue();
  });
}

interface GlbThumbnailProps {
  glbUrl: string;
  alt: string;
  fallbackColor?: string;
  label?: string;
}

export function GlbThumbnail({ glbUrl, alt, fallbackColor = "#2f333a", label }: GlbThumbnailProps) {
  const [src, setSrc] = useState<string | null>(() => thumbCache.get(glbUrl) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (thumbCache.has(glbUrl)) {
      setSrc(thumbCache.get(glbUrl)!);
      return;
    }
    let cancelled = false;
    renderThumbnail(glbUrl)
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [glbUrl]);

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
      />
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-card p-5 text-center">
      <div
        className={`h-16 w-16 rounded-2xl border border-line ${failed ? "" : "animate-pulse"}`}
        style={{ backgroundColor: fallbackColor }}
      />
      <span className="text-xs text-mute">{failed ? (label ?? "3D Preview") : "Rendering 3D preview..."}</span>
    </div>
  );
}
