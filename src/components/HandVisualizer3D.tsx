import { useEffect, useRef, useImperativeHandle, forwardRef } from "react";
import * as THREE from "three";
import type { HandLandmarkerResult } from "@mediapipe/tasks-vision";
import { LandmarkFilterBank } from "../utils/OneEuroFilter";

export interface HandVisualizerRef {
  updateHandData: (result: HandLandmarkerResult) => void;
}

// Bone connection indices matching MediaPipe's 21-joint skeleton
const BONE_CONNECTIONS: [number, number][] = [
  // Thumb
  [0, 1], [1, 2], [2, 3], [3, 4],
  // Index
  [0, 5], [5, 6], [6, 7], [7, 8],
  // Middle
  [0, 9], [9, 10], [10, 11], [11, 12],
  // Ring
  [0, 13], [13, 14], [14, 15], [15, 16],
  // Pinky
  [0, 17], [17, 18], [18, 19], [19, 20]
];

const NUM_JOINTS = 21;
const NUM_BONES = BONE_CONNECTIONS.length; // 20
const MAX_HANDS = 2;

// Coordinate scaling: maps normalized [0,1] MediaPipe coords into Three.js world units
const SCALE_X = 14;
const SCALE_Y = 10;
const SCALE_Z = 8;

// Pre-allocated reusable math objects to avoid GC pressure in the hot loop
const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _UP = new THREE.Vector3(0, 1, 0);

export const HandVisualizer3D = forwardRef<HandVisualizerRef>((_, ref) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Three.js core objects
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

  // Per-hand mesh arrays
  const handGroupsRef = useRef<THREE.Group[]>([]);
  const jointMeshesRef = useRef<THREE.Mesh[][]>([]);
  const boneMeshesRef = useRef<THREE.Mesh[][]>([]);

  // Materials stored in refs so they survive re-renders and are created once
  const materialsRef = useRef<{
    left: THREE.MeshPhongMaterial;
    right: THREE.MeshPhongMaterial;
    bone: THREE.MeshPhongMaterial;
  } | null>(null);

  // Per-hand joint position cache to avoid per-frame allocation
  const jointPosCache = useRef<THREE.Vector3[][]>([]);

  // One Euro Filter bank for adaptive landmark smoothing
  // minCutoff=0.8 → strong smoothing when still, beta=0.4 → fast response to movement
  const filterBankRef = useRef<LandmarkFilterBank>(
    new LandmarkFilterBank(MAX_HANDS, NUM_JOINTS, 0.8, 0.4, 1.0)
  );

  // Track which hands were visible last frame to reset filters on re-detection
  const prevVisibleRef = useRef<boolean[]>([false, false]);

  // Expose imperative update method to parent
  useImperativeHandle(ref, () => ({
    updateHandData: (result: HandLandmarkerResult) => {
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      const renderer = rendererRef.current;
      const mats = materialsRef.current;

      if (!scene || !camera || !renderer || !mats) return;

      const landmarksList = result?.landmarks || [];
      const handednessList = result?.handedness || [];

      const now = performance.now();
      const filterBank = filterBankRef.current;

      // Determine which hands are visible this frame
      const currentVisible = [false, false];

      // Hide all hands first
      for (let h = 0; h < MAX_HANDS; h++) {
        handGroupsRef.current[h].visible = false;
      }

      // Update detected hands
      const numHands = Math.min(landmarksList.length, MAX_HANDS);
      for (let handIdx = 0; handIdx < numHands; handIdx++) {
        const landmarks = landmarksList[handIdx];
        const group = handGroupsRef.current[handIdx];
        const joints = jointMeshesRef.current[handIdx];
        const bones = boneMeshesRef.current[handIdx];
        const positions = jointPosCache.current[handIdx];

        group.visible = true;
        currentVisible[handIdx] = true;

        // Reset filters if hand was lost and just re-appeared
        if (!prevVisibleRef.current[handIdx]) {
          filterBank.resetHand(handIdx);
        }

        // Pick material based on handedness
        const isLeft = handednessList[handIdx]?.[0]?.categoryName === "Left";
        const jointMat = isLeft ? mats.left : mats.right;

        // 1. Update joint positions with One Euro filtering
        const numLandmarks = Math.min(landmarks.length, NUM_JOINTS);
        for (let j = 0; j < numLandmarks; j++) {
          const lm = landmarks[j];
          const pos = positions[j];

          // Apply adaptive smoothing per axis
          const fx = filterBank.apply(handIdx, j, 0, (0.5 - lm.x) * SCALE_X, now);
          const fy = filterBank.apply(handIdx, j, 1, (0.5 - lm.y) * SCALE_Y, now);
          const fz = filterBank.apply(handIdx, j, 2, -lm.z * SCALE_Z, now);

          pos.set(fx, fy, fz);
          joints[j].position.copy(pos);
          joints[j].material = jointMat;
        }

        // 2. Update bone transforms (no allocation — reuse temp vectors)
        for (let b = 0; b < NUM_BONES; b++) {
          const [startIdx, endIdx] = BONE_CONNECTIONS[b];
          const startPos = positions[startIdx];
          const endPos = positions[endIdx];
          const boneMesh = bones[b];

          _tmpMid.addVectors(startPos, endPos).multiplyScalar(0.5);
          _tmpDir.subVectors(endPos, startPos);
          const length = _tmpDir.length();

          boneMesh.position.copy(_tmpMid);

          _tmpDir.normalize();
          _tmpQuat.setFromUnitVectors(_UP, _tmpDir);
          boneMesh.quaternion.copy(_tmpQuat);

          boneMesh.scale.set(1, length, 1);
        }
      }

      // Update visibility tracking for next frame
      prevVisibleRef.current = currentVisible;

      // Single render call per frame
      renderer.render(scene, camera);
    }
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // === Scene ===
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xffffff);
    sceneRef.current = scene;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // === Camera ===
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 0, 12);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    // === Renderer ===
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // === Lights ===
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight1.position.set(5, 10, 7);
    scene.add(dirLight1);
    const dirLight2 = new THREE.DirectionalLight(0xffffff, 0.3);
    dirLight2.position.set(-5, -5, 2);
    scene.add(dirLight2);

    // === Materials (created once) ===
    const leftMat = new THREE.MeshPhongMaterial({ color: 0x0d9488, shininess: 80, specular: 0x111111 });
    const rightMat = new THREE.MeshPhongMaterial({ color: 0x4f46e5, shininess: 80, specular: 0x111111 });
    const boneMat = new THREE.MeshPhongMaterial({ color: 0x64748b, shininess: 30, opacity: 0.85, transparent: true });
    materialsRef.current = { left: leftMat, right: rightMat, bone: boneMat };

    // === Shared Geometries ===
    const jointGeo = new THREE.SphereGeometry(0.12, 16, 16);
    const boneGeo = new THREE.CylinderGeometry(0.04, 0.04, 1, 8);

    // === Build Meshes for 2 Hands ===
    const handGroups: THREE.Group[] = [];
    const jointMeshes: THREE.Mesh[][] = [];
    const boneMeshes: THREE.Mesh[][] = [];
    const posCache: THREE.Vector3[][] = [];

    for (let h = 0; h < MAX_HANDS; h++) {
      const group = new THREE.Group();
      group.visible = false;
      scene.add(group);
      handGroups.push(group);

      // 21 joint spheres
      const joints: THREE.Mesh[] = [];
      for (let j = 0; j < NUM_JOINTS; j++) {
        const mesh = new THREE.Mesh(jointGeo, rightMat);
        group.add(mesh);
        joints.push(mesh);
      }
      jointMeshes.push(joints);

      // 20 bone cylinders
      const bones: THREE.Mesh[] = [];
      for (let b = 0; b < NUM_BONES; b++) {
        const mesh = new THREE.Mesh(boneGeo, boneMat);
        group.add(mesh);
        bones.push(mesh);
      }
      boneMeshes.push(bones);

      // Pre-allocate position cache
      const positions: THREE.Vector3[] = [];
      for (let j = 0; j < NUM_JOINTS; j++) {
        positions.push(new THREE.Vector3());
      }
      posCache.push(positions);
    }

    handGroupsRef.current = handGroups;
    jointMeshesRef.current = jointMeshes;
    boneMeshesRef.current = boneMeshes;
    jointPosCache.current = posCache;

    // Initial render (empty white canvas)
    renderer.render(scene, camera);

    // === Resize Handler ===
    const handleResize = () => {
      if (!container || !cameraRef.current || !rendererRef.current) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
      rendererRef.current.render(scene, cameraRef.current);
    };
    window.addEventListener("resize", handleResize);

    // === Cleanup ===
    return () => {
      window.removeEventListener("resize", handleResize);
      jointGeo.dispose();
      boneGeo.dispose();
      leftMat.dispose();
      rightMat.dispose();
      boneMat.dispose();
      if (rendererRef.current) {
        rendererRef.current.dispose();
        if (rendererRef.current.domElement && container.contains(rendererRef.current.domElement)) {
          container.removeChild(rendererRef.current.domElement);
        }
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{
        width: "100vw",
        height: "100vh",
        position: "fixed",
        top: 0,
        left: 0,
        zIndex: 1,
        background: "#ffffff"
      }}
    />
  );
});

HandVisualizer3D.displayName = "HandVisualizer3D";
