"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

interface GlbViewportProps {
  avatarGlbUrl: string | null;
  garmentGlbUrl?: string | null;
  useVertexColors?: boolean;
  garmentTintHex?: string | null;
  autoFocusGarment?: boolean;
  loading?: boolean;
  className?: string;
}

function disposeObject3D(root: THREE.Object3D | null) {
  if (!root) return;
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

function applyMaterialFlags(
  root: THREE.Object3D,
  vertexColors: boolean,
  tintHex: string | null,
  isGarment: boolean,
) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (!mesh.material) return;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (isGarment && std.userData.originalColorHex === undefined) {
        std.userData.originalColorHex = `#${std.color.getHexString()}`;
      }
      if (isGarment && std.userData.originalMap === undefined) {
        std.userData.originalMap = std.map ?? null;
      }

      std.vertexColors = vertexColors;
      if (isGarment) {
        if (vertexColors) {
          std.map = null;
          std.color.setHex(0xffffff);
        } else {
          std.map = (std.userData.originalMap as THREE.Texture | null) ?? null;
          if (tintHex) {
            std.color.set(tintHex);
          } else if (std.userData.originalColorHex) {
            std.color.set(std.userData.originalColorHex as string);
          }
        }
      }
      std.side = THREE.DoubleSide;
      std.needsUpdate = true;
    }
  });
}

export function GlbViewport({
  avatarGlbUrl,
  garmentGlbUrl = null,
  useVertexColors = false,
  garmentTintHex = null,
  autoFocusGarment = false,
  loading = false,
  className = "min-h-[540px]",
}: GlbViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const avatarGroupRef = useRef<THREE.Object3D | null>(null);
  const garmentGroupRef = useRef<THREE.Object3D | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const loaderRef = useRef<GLTFLoader | null>(null);
  const defaultFocusRef = useRef<{ pos: [number, number, number]; target: [number, number, number] }>({
    pos: [0, 1.12, 2.52],
    target: [0, 0.92, 0],
  });
  const flagsRef = useRef({ useVertexColors, garmentTintHex, autoFocusGarment, avatarGlbUrl });
  flagsRef.current = { useVertexColors, garmentTintHex, autoFocusGarment, avatarGlbUrl };

  const [meshLoading, setMeshLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Initialize Three.js studio scene once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const width = el.clientWidth || 640;
    const height = el.clientHeight || 540;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3efe8);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.05, 50);
    camera.position.set(0, 1.12, 2.52);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;
    roomEnv.dispose();

    const hemi = new THREE.HemisphereLight(0xfffdf9, 0xcbc3b6, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.45);
    keyLight.position.set(2.2, 4.0, 3.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 10;
    keyLight.shadow.camera.left = -1.5;
    keyLight.shadow.camera.right = 1.5;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -0.5;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xebf2ff, 0.65);
    rimLight.position.set(-2.5, 2.3, -2.4);
    scene.add(rimLight);

    const floorGeo = new THREE.CircleGeometry(1.15, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xe6e0d5,
      roughness: 0.95,
      metalness: 0.0,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.002;
    floor.receiveShadow = true;
    scene.add(floor);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 1.05;
    controls.maxDistance = 4.2;
    controls.maxPolarAngle = Math.PI * 0.53;
    controls.target.set(0, 0.92, 0);
    controls.update();
    controlsRef.current = controls;

    loaderRef.current = new GLTFLoader();

    const ro = new ResizeObserver(() => {
      if (!el) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(el);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      disposeObject3D(avatarGroupRef.current);
      disposeObject3D(garmentGroupRef.current);
      floorGeo.dispose();
      floorMat.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
      avatarGroupRef.current = null;
      garmentGroupRef.current = null;
    };
  }, []);

  // Load / swap avatar GLB
  useEffect(() => {
    const scene = sceneRef.current;
    const loader = loaderRef.current;
    if (!scene || !loader) return;

    if (!avatarGlbUrl) {
      if (avatarGroupRef.current) {
        scene.remove(avatarGroupRef.current);
        disposeObject3D(avatarGroupRef.current);
        avatarGroupRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setMeshLoading(true);
    setLoadError(null);

    loader.load(
      avatarGlbUrl,
      (gltf) => {
        if (cancelled) {
          disposeObject3D(gltf.scene);
          return;
        }
        if (avatarGroupRef.current) {
          scene.remove(avatarGroupRef.current);
          disposeObject3D(avatarGroupRef.current);
        }
        applyMaterialFlags(gltf.scene, false, null, false);
        avatarGroupRef.current = gltf.scene;
        scene.add(gltf.scene);
        setMeshLoading(false);
      },
      undefined,
      () => {
        if (!cancelled) {
          setLoadError("Could not load 3D body mesh.");
          setMeshLoading(false);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [avatarGlbUrl]);

  // Load / swap garment GLB
  useEffect(() => {
    const scene = sceneRef.current;
    const loader = loaderRef.current;
    if (!scene || !loader) return;

    if (!garmentGlbUrl) {
      if (garmentGroupRef.current) {
        scene.remove(garmentGroupRef.current);
        disposeObject3D(garmentGroupRef.current);
        garmentGroupRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setMeshLoading(true);
    setLoadError(null);

    loader.load(
      garmentGlbUrl,
      (gltf) => {
        if (cancelled) {
          disposeObject3D(gltf.scene);
          return;
        }
        if (garmentGroupRef.current) {
          scene.remove(garmentGroupRef.current);
          disposeObject3D(garmentGroupRef.current);
        }
        const { useVertexColors: vc, garmentTintHex: tint, autoFocusGarment: focus, avatarGlbUrl: avUrl } =
          flagsRef.current;
        applyMaterialFlags(gltf.scene, vc, tint, true);
        garmentGroupRef.current = gltf.scene;
        scene.add(gltf.scene);

        if (focus && !avUrl && cameraRef.current && controlsRef.current) {
          const box = new THREE.Box3().setFromObject(gltf.scene);
          const center = box.getCenter(new THREE.Vector3());
          const size = box.getSize(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 0.6);
          const dist = maxDim * 1.45;
          defaultFocusRef.current = {
            pos: [0, center.y + maxDim * 0.08, dist],
            target: [center.x, center.y, center.z],
          };
          cameraRef.current.position.set(...defaultFocusRef.current.pos);
          controlsRef.current.target.set(...defaultFocusRef.current.target);
          controlsRef.current.update();
        }
        setMeshLoading(false);
      },
      undefined,
      () => {
        if (!cancelled) {
          setLoadError("Could not load 3D garment mesh.");
          setMeshLoading(false);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [garmentGlbUrl]);

  // Update heatmap / tint flags live
  useEffect(() => {
    if (garmentGroupRef.current) {
      applyMaterialFlags(garmentGroupRef.current, useVertexColors, garmentTintHex, true);
    }
  }, [useVertexColors, garmentTintHex]);

  const handleResetView = () => {
    cameraRef.current?.position.set(...defaultFocusRef.current.pos);
    controlsRef.current?.target.set(...defaultFocusRef.current.target);
    controlsRef.current?.update();
  };

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl border border-line bg-[#f3efe8] ${className}`}>
      <div ref={containerRef} className="h-full w-full min-h-[inherit]" />
      {(loading || meshLoading) && (
        <div className="pointer-events-none absolute right-4 top-4 rounded-full bg-ink px-3.5 py-1.5 text-xs font-medium text-bg shadow-sm">
          Fitting 3D mesh...
        </div>
      )}
      {loadError && (
        <div className="absolute left-4 right-4 top-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
          {loadError}
        </div>
      )}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
        <span className="rounded-lg bg-bg/85 px-3 py-1.5 text-xs text-ink backdrop-blur">
          Drag to rotate 360° • Scroll / Pinch to zoom
        </span>
        <button
          type="button"
          onClick={handleResetView}
          className="rounded-lg border border-line bg-bg/90 px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink"
        >
          Reset view
        </button>
      </div>
    </div>
  );
}
