# 4. Garment loading, rigging, and rendering

[Previous](3-track-pose-and-project-landmarks.md)

## Three.js dependencies

**Code** - [package.json excerpt](../frontend/package.json#L34)

```json
    "three": "^0.185.1",
```

**Code** - [package.json excerpt](../frontend/package.json#L43)

```json
    "@types/three": "^0.185.4",
```

## GLB loader and rig binding

### Load the GLB and attach its rig

`GLTFLoader` loads the outfit URL, keeps the authored model scale, and stores the bound rig in the scene. If alignment diagnostics are enabled, the loader can also attach a skeleton overlay.

**Code** - [useGarmentModel.ts](../frontend/features/user-dashboard/AR/hooks/useGarmentModel.ts#L1)

```ts
import {useEffect} from "react";
import {Color, Points, PointsMaterial, SkeletonHelper} from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {BONE_DEBUG_COLOR, SHOW_ALIGNMENT_DEBUG} from "../config";
import {bindModelRig, createEmptyRig} from "../lib/modelRig";
import type {ARRuntime} from "../types";

/**
 * Loads the garment GLB, resolves its rig and exposes it through the runtime.
 * The render loop keeps running while it loads and simply skips the model until
 * `runtime.rig.shirt` is set.
 */
export function useGarmentModel(
  runtime: ARRuntime,
  modelUrl: string,
  setStatus: (message: string) => void,
): void {
  useEffect(() => {
    let cancelled = false;
    let jointMaterial: PointsMaterial | null = null;
    const loader = new GLTFLoader();

    loader.load(
      modelUrl,
      (gltf) => {
        if (cancelled) return;
        const shirt = gltf.scene;
        if (!shirt) {
          console.error("Failed to load shirt model");
          return;
        }

        shirt.position.set(0, 0, 0);
        // A root scale of 1 preserves the garment's exported dimensions.
        shirt.scale.set(1, 1, 1);
        shirt.rotation.set(0, 0, 0);

        const rig = bindModelRig(shirt, modelUrl);
        shirt.visible = false;
        runtime.rig = rig;
        runtime.scene.add(shirt);

```

### Add optional skeleton and joint markers

The optional helper draws the model's bones and joint endpoints so alignment can be inspected. The cleanup below removes both the helper and the model.

**Code** - [useGarmentModel.ts](../frontend/features/user-dashboard/AR/hooks/useGarmentModel.ts#L42)

```ts
        if (SHOW_ALIGNMENT_DEBUG) {
          const skeleton = new SkeletonHelper(shirt);
          if (skeleton.geometry.getAttribute("position").count === 0) {
            skeleton.dispose();
            return;
          }

          const color = new Color(BONE_DEBUG_COLOR);
          skeleton.setColors(color, color);
          skeleton.visible = false;
          skeleton.frustumCulled = false;
          skeleton.renderOrder = 1;

          // The helper updates these endpoints whenever the garment rig moves.
          jointMaterial = new PointsMaterial({
            color,
            size: 5,
            sizeAttenuation: false,
            depthTest: false,
            depthWrite: false,
            transparent: true,
            toneMapped: false,
          });
          const joints = new Points(skeleton.geometry, jointMaterial);
          joints.frustumCulled = false;
          joints.renderOrder = 2;
          skeleton.add(joints);
          rig.boneDebug = skeleton;
          runtime.scene.add(skeleton);
        }
      },
      undefined,
```

### Report load errors and remove the model on cleanup

Load errors update the try-on status, and cleanup detaches the model and disposes of the debug resources. The runtime then returns to the empty rig defined below.

**Code** - [useGarmentModel.ts](../frontend/features/user-dashboard/AR/hooks/useGarmentModel.ts#L74)

```ts
      (error) => {
        console.error("Failed to load outfit model", modelUrl, error);
        if (!cancelled) setStatus("Failed to load the 3D model. Please try again.");
      },
    );

    return () => {
      cancelled = true;
      const {shirt, boneDebug} = runtime.rig;
      if (shirt) runtime.scene.remove(shirt);
      boneDebug?.removeFromParent();
      boneDebug?.dispose();
      jointMaterial?.dispose();
      runtime.rig = createEmptyRig();
    };
  }, [runtime, modelUrl, setStatus]);
}
```

### Initialize an empty garment rig

The empty rig starts with no mesh or resolved bones. `bindModelRig` fills those slots by walking the loaded GLB.

**Code** - [modelRig.ts](../frontend/features/user-dashboard/AR/lib/modelRig.ts#L1)

```ts
import * as THREE from "three";
import type {ARRig} from "../types";
import {captureSleeveRig} from "./poseMath";

/** A rig with every bone unresolved, used before the model loads. */
export function createEmptyRig(): ARRig {
  return {
    shirt: null,
    boneDebug: null,
    viewMaterials: [],
    rightArm: null,
    leftArm: null,
    rightElbow: null,
    leftElbow: null,
    rootJoint: null,
    leftShoulderBone: null,
    rightShoulderBone: null,
    sleeves: null,
  };
}

```

### Find materials and match armature bones

The binder reads view-dependent materials and matches normalized armature names to runtime bone slots. The resolved bones then provide shoulder anchors and sleeve joints.

**Code** - [modelRig.ts](../frontend/features/user-dashboard/AR/lib/modelRig.ts#L22)

```ts
/**
 * Resolves the bones a garment rig exposes. Bone names are normalised
 * because three.js strips reserved characters
 * ('.', '/', ':', '[]') from glTF node names, so "arm.l" arrives as "arml".
 * Static meshes simply end up with no bones and are rendered as an overlay.
 */
export function bindModelRig(root: THREE.Object3D, modelUrl: string): ARRig {
  const rig = createEmptyRig();
  rig.shirt = root;

  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        const side = material.userData.arSide === 1 ? 1 : material.userData.arSide === -1 ? -1 : 0;
        const rearCollar = material.userData.arRearCollar === true || material.name === "BarongRearCollar";
        if ((!side && !rearCollar) || rig.viewMaterials.some((entry) => entry.material === material)) continue;
        rig.viewMaterials.push({material, side, rearCollar, baseOpacity: material.opacity});
        material.transparent = true;
        material.visible = !rearCollar;
      }
    }
    if (!(child instanceof THREE.Bone)) return;
    const key = child.name.toLowerCase().replace(/[^a-z0-9]/g, "");

    // The mirrored view maps the authored left arm to the tracked right arm.
    if (!rig.rightArm && (key === "arml" || key.startsWith("upperarml"))) rig.rightArm = child;
    if (!rig.leftArm && (key === "armr" || key.startsWith("upperarmr"))) rig.leftArm = child;
    if (!rig.rightElbow && (key === "forearml" || key.startsWith("lowerarml"))) {
      rig.rightElbow = child;
    }
    if (!rig.leftElbow && (key === "forearmr" || key.startsWith("lowerarmr"))) {
      rig.leftElbow = child;
    }
    if (!rig.rightShoulderBone && key === "shoulderl") rig.rightShoulderBone = child;
    if (!rig.leftShoulderBone && key === "shoulderr") rig.leftShoulderBone = child;
    if (
      !rig.rootJoint &&
      (key.includes("rootjoint") || key.endsWith("spine3") || key === "neutralbone")
    ) {
      rig.rootJoint = child;
    }
  });

```

### Set shoulder anchors and bind sleeve deformation

The upper-arm bones serve as shoulder anchors when dedicated joints are unavailable. If all four arm bones are present, the binder captures sleeve rigs and any elbow-fold morph targets before rendering.

**Code** - [modelRig.ts](../frontend/features/user-dashboard/AR/lib/modelRig.ts#L65)

```ts
  // Rigs without dedicated shoulder bones fall back to the upper-arm joints.
  if (!rig.rightShoulderBone) rig.rightShoulderBone = rig.rightArm;
  if (!rig.leftShoulderBone) rig.leftShoulderBone = rig.leftArm;

  if (rig.rightArm && rig.rightElbow && rig.leftArm && rig.leftElbow) {
    rig.sleeves = {
      right: captureSleeveRig(rig.rightArm, rig.rightElbow),
      left: captureSleeveRig(rig.leftArm, rig.leftElbow),
    };
    const sleeves = rig.sleeves;
    root.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || !mesh.morphTargetInfluences) return;
      const weights = mesh.morphTargetInfluences;
      const left = mesh.morphTargetDictionary?.ElbowFoldLeft;
      const right = mesh.morphTargetDictionary?.ElbowFoldRight;
      if (left !== undefined) sleeves.left.elbowFolds.push({weights, index: left});
      if (right !== undefined) sleeves.right.elbowFolds.push({weights, index: right});
    });
  }

  if (!rig.rootJoint && !rig.sleeves) {
    console.warn(`"${modelUrl}" has no compatible rig; using a static overlay.`);
  }

  return rig;
}

```

### Update material visibility and add scene lights

Yaw controls the visibility of marked side and collar materials, and scene lights illuminate the garment. The sleeve helpers below handle how the mesh moves while those materials are rendered.

**Code** - [modelRig.ts](../frontend/features/user-dashboard/AR/lib/modelRig.ts#L92)

```ts
/** Positive yaw turns the model's positive X side away from the camera. */
export function updateGarmentVisibility(materials: ARRig["viewMaterials"], yaw: number): void {
  if (!materials.length) return;
  const turn = Math.sin(yaw);
  const facing = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw)));
  const collarOpacity = THREE.MathUtils.smoothstep(facing, Math.PI / 4, Math.PI / 2);
  for (const {material, side, rearCollar, baseOpacity} of materials) {
    // Fade the far side from 45° to 75°, then restore it on the way to the back.
    const sideOpacity = 1 - THREE.MathUtils.smoothstep(side * turn, Math.SQRT1_2, Math.sin(75 * Math.PI / 180));
    const opacity = baseOpacity * sideOpacity * (rearCollar ? collarOpacity : 1);
    material.visible = opacity > 0;
    material.opacity = opacity;
  }
}

/** Adds the lights the garment is rendered under. */
export function addSceneLights(scene: THREE.Scene): void {
  scene.add(new THREE.AmbientLight(0xffffff, 2));
  const dir = new THREE.DirectionalLight(0xffffff, 2);
  dir.position.set(5, 5, 5);
  scene.add(dir);
}
```

## Sleeve motion

### Record the authored sleeve rest pose

The rig records the sleeve bones' original orientation and elbow offset. These rest values give the tracked arm directions a baseline to rotate from.

**Code** - [poseMath.ts](../frontend/features/user-dashboard/AR/lib/poseMath.ts#L1)

```ts
import {Quaternion, Vector3, type Bone} from "three";
import {LIMB_VIS_MIN} from "../config";
import type {SleeveBone, SleeveRig, SleeveTarget} from "../types";

export type Landmark = {x: number; y: number; z: number; visibility?: number};

export function captureSleeveRig(arm: Bone, forearm: Bone): SleeveRig {
  // The upper-arm axis runs from the shoulder to the elbow. Blender bones point along local Y.
  const armAxis = arm.worldToLocal(forearm.getWorldPosition(new Vector3())).normalize();
  return {
    restLength: arm.getWorldPosition(new Vector3()).distanceTo(forearm.getWorldPosition(new Vector3())),
    restElbowOffset: forearm.position.clone(),
    upperArm: captureRestPose(arm, armAxis),
    forearm: captureRestPose(forearm, new Vector3(0, 1, 0)),
    elbowFolds: [],
  };
}

function captureRestPose(bone: Bone, axis: Vector3): SleeveBone {
  const restRotation = bone.quaternion.clone();
  return {bone, restRotation, restDirection: axis.applyQuaternion(restRotation)};
}

```

### Calculate sleeve targets from tracked joints

The shoulder, elbow, and wrist landmarks produce arm directions when the joints are visible. The resulting targets tell the sleeve animator which bones it can update.

**Code** - [poseMath.ts](../frontend/features/user-dashboard/AR/lib/poseMath.ts#L24)

```ts
export function trackSleeve(
  target: SleeveTarget,
  shoulder: Landmark | undefined,
  elbow: Landmark | undefined,
  wrist: Landmark | undefined,
  calibrationFactor: number,
): void {
  target.tracked = false;
  target.forearmTracked = false;
  if (
    !shoulder || !elbow ||
    (shoulder.visibility ?? 0) < LIMB_VIS_MIN ||
    (elbow.visibility ?? 0) < LIMB_VIS_MIN
  ) return;

  // Mirrored video flips X; Three.js uses up and toward the camera for +Y and +Z.
  const upperX = shoulder.x - elbow.x;
  const upperY = shoulder.y - elbow.y;
  const upperZ = shoulder.z - elbow.z;
  const length = Math.hypot(upperX, upperY, upperZ) * calibrationFactor;
  if (!Number.isFinite(length) || length <= 0.01) return;
  target.upperLength = length;
  target.upperArm.set(upperX, upperY, upperZ).normalize();
  target.tracked = true;

  if (!wrist || (wrist.visibility ?? 0) < LIMB_VIS_MIN) return;
  const forearmX = elbow.x - wrist.x;
  const forearmY = elbow.y - wrist.y;
  const forearmZ = elbow.z - wrist.z;

  const forearmLength = Math.hypot(forearmX, forearmY, forearmZ);
  if (!Number.isFinite(forearmLength) || forearmLength <= 0.01) return;
  target.forearm.set(forearmX, forearmY, forearmZ).normalize();
  target.forearmTracked = true;
}

```

### Apply sleeve movement and elbow folds

The animator aims the upper arm, limits elbow movement, and adjusts cloth folds when the forearm is tracked. `aimBone` handles the rotation math for each bone.

**Code** - [poseMath.ts](../frontend/features/user-dashboard/AR/lib/poseMath.ts#L60)

```ts
export function createSleevePoseScratch() {
  return {parentRotation: new Quaternion(), rotation: new Quaternion(), direction: new Vector3()};
}

export function poseSleeve(
  sleeve: SleeveRig,
  target: SleeveTarget,
  weight: number,
  scratch: ReturnType<typeof createSleevePoseScratch>,
): void {
  if (!target.tracked) return;

  aimBone(sleeve.upperArm, target.upperArm, weight, scratch);
  const elbow = sleeve.forearm.bone;
  if (elbow.parent === sleeve.upperArm.bone && sleeve.restLength > 0) {
    // Bound travel relative to the rig's rest pose to limit distortion from depth noise.
    const ratio = Math.max(0.85, Math.min(1.15, target.upperLength / sleeve.restLength));
    scratch.direction.copy(sleeve.restElbowOffset).multiplyScalar(ratio);
    elbow.position.lerp(scratch.direction, weight);
  }

  // With the wrist out of view, keep the last forearm rotation.
  if (!target.forearmTracked) return;
  aimBone(sleeve.forearm, target.forearm, weight, scratch);
  // Straight arms relax the cloth. A right-angle bend fully gathers the sleeve.
  const fold = Math.min(1, Math.max(0, 1 - target.upperArm.dot(target.forearm)));
  for (const {weights, index} of sleeve.elbowFolds) {
    weights[index] += (fold - weights[index]) * weight;
  }
}

```

### Rotate each bone in its parent's coordinate space

`aimBone` converts a world direction into the bone parent's space and blends toward the new rotation. The render loop calls this logic as fresh pose targets arrive.

**Code** - [poseMath.ts](../frontend/features/user-dashboard/AR/lib/poseMath.ts#L90)

```ts
function aimBone(
  sleeveBone: SleeveBone,
  worldDirection: Vector3,
  weight: number,
  {parentRotation, rotation, direction}: ReturnType<typeof createSleevePoseScratch>,
): void {
  const {bone, restDirection, restRotation} = sleeveBone;
  if (!bone.parent || restDirection.lengthSq() === 0) return;

  // Convert to parent space, then rotate from the authored direction toward the tracked one.
  bone.parent.getWorldQuaternion(parentRotation).invert();
  direction.copy(worldDirection).applyQuaternion(parentRotation).normalize();
  rotation.setFromUnitVectors(restDirection, direction).multiply(restRotation);
  bone.quaternion.slerp(rotation, weight);
}
```

## Three.js render loop

### Create the WebGL renderer

The hook creates a transparent WebGL renderer so the garment can be drawn over the camera. It then needs to align the Three.js projection with the displayed video.

**Code** - [useRenderer.ts](../frontend/features/user-dashboard/AR/hooks/useRenderer.ts#L1)

```ts
/* eslint-disable react-hooks/immutability */
import {useEffect} from "react";
import type {RefObject} from "react";
import * as THREE from "three";
import {
  ARM_TAU_MS,
  ENABLE_IDLE_TEST,
  POSITION_TAU_MS,
  ROLL_TAU_MS,
  SHOW_GARMENT,
  YAW_TAU_MS,
} from "../config";
import {computeVideoFit} from "../lib/objectFit";
import {updateGarmentVisibility} from "../lib/modelRig";
import {createSleevePoseScratch, poseSleeve} from "../lib/poseMath";
import type {ARRuntime} from "../types";
import {shortestAngle, smoothAlpha} from "../utils/math";
import type {WebcamHandle} from "../components/WebCam";

/**
 * Owns the Three.js scene, renderer, resize/DPR handling and the render loop.
 * The loop only eases toward the targets the pose tracker writes, so it can run
 * at display refresh rate independently of the (throttled) inference.
 */
export function useRenderer(
  runtime: ARRuntime,
  containerRef: RefObject<HTMLDivElement | null>,
  webcamRef: RefObject<WebcamHandle | null>,
): void {
  useEffect(() => {
    const container = containerRef.current;
    const {scene, camera, clock} = runtime;
    const sleeveScratch = createSleevePoseScratch();

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      powerPreference: "high-performance",
    });

```

### Update camera projection and video bounds

The resize code updates the camera aspect ratio, video rectangle, and renderer size together. The canvas setup below keeps that alignment when the display or pixel ratio changes.

**Code** - [useRenderer.ts](../frontend/features/user-dashboard/AR/hooks/useRenderer.ts#L40)

```ts
    // Recompute the video's on-screen rect (object-fit aware) and keep the
    // video element's CSS fit in lockstep with the landmark mapping.
    const updateVideoRect = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      const video = webcamRef.current?.video;
      const vw = video?.videoWidth ?? 0;
      const vh = video?.videoHeight ?? 0;
      const fit = computeVideoFit(w, h, vw, vh);
      if (!fit) {
        runtime.videoRect = null;
        return;
      }
      runtime.videoRect = {...fit, w, h};
      if (video) video.style.objectFit = fit.fit;
    };
    runtime.updateVideoRect = updateVideoRect;

    const resize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      updateVideoRect();
      // Snap (rather than ease) the garment onto the new framing.
      runtime.seeds.position = false;
    };

```

### Mount the canvas and observe size and pixel ratio

The canvas fills its container in CSS pixels while its drawing buffer uses the device pixel ratio. Once the canvas is attached and resize observers are in place, rendering can begin.

**Code** - [useRenderer.ts](../frontend/features/user-dashboard/AR/hooks/useRenderer.ts#L73)

```ts
    // The canvas is a replaced element: without an explicit CSS box it keeps
    // its drawing-buffer size, so at devicePixelRatio != 1 the overlay drifts
    // from the webcam. Pin its CSS box to the container (the buffer stays
    // w*dpr for sharpness).
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.inset = "0";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.zIndex = "25";
    renderer.domElement.style.pointerEvents = "none";
    container?.appendChild(renderer.domElement);

    resize();

    const resizeObserver = new ResizeObserver(resize);
    if (container) resizeObserver.observe(container);
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);
    window.visualViewport?.addEventListener("resize", resize);

    // A pixel-ratio change (monitor switch, browser zoom) may not fire a resize.
    let dprMedia: MediaQueryList | null = null;
    const handleDprChange = () => {
      resize();
      watchDpr();
    };
    function watchDpr() {
      dprMedia?.removeEventListener("change", handleDprChange);
      dprMedia = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      dprMedia.addEventListener("change", handleDprChange);
    }
    watchDpr();

    renderer.render(scene, camera);

```

### Start the render loop and set garment visibility

Each animation frame checks whether the garment has a valid anchor and can be shown. For a visible garment, the following logic applies tracked rotation and sleeve movement.

**Code** - [useRenderer.ts](../frontend/features/user-dashboard/AR/hooks/useRenderer.ts#L109)

```ts
    let animationFrameId = 0;
    let lastFrameAt = 0;

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);

      const now = performance.now();
      const dt = lastFrameAt ? now - lastFrameAt : 1000 / 60;
      lastFrameAt = now;

      const {rig, targets, applied, seeds, scratch} = runtime;
      const shirt = rig.shirt;
      if (shirt) shirt.visible = SHOW_GARMENT && (ENABLE_IDLE_TEST || targets.hasShoulderAnchor);
      if (rig.boneDebug) rig.boneDebug.visible = Boolean(shirt?.visible);

      // Diagnostic idle animation, independent of the pose tracker.
      if (ENABLE_IDLE_TEST && shirt) {
        const t = clock.getElapsedTime();
        const swing = Math.sin(t * 2);
        const bend = Math.max(0, Math.sin(t * 3));

        if (rig.rightArm) rig.rightArm.rotation.z = swing * 0.6;
        if (rig.leftArm) rig.leftArm.rotation.z = -swing * 0.6;
        if (rig.rightElbow) rig.rightElbow.rotation.z = bend * 1.1;
        if (rig.leftElbow) rig.leftElbow.rotation.z = -bend * 1.1;
        if (rig.rootJoint) rig.rootJoint.rotation.z = Math.sin(t) * 0.3;
      }

```

### Smooth garment rotation and sleeve movement

The renderer eases rotation and sleeve poses toward their latest targets and adjusts material visibility. It then aligns the garment's shoulders after those rotations have been applied.

**Code** - [useRenderer.ts](../frontend/features/user-dashboard/AR/hooks/useRenderer.ts#L137)

```ts
      if (shirt?.visible && !ENABLE_IDLE_TEST) {
        if (!seeds.orientation) {
          applied.yaw = targets.yaw;
          applied.roll = targets.roll;
          seeds.orientation = true;
        } else {
          applied.yaw += shortestAngle(targets.yaw - applied.yaw) * smoothAlpha(dt, YAW_TAU_MS);
          applied.roll += (targets.roll - applied.roll) * smoothAlpha(dt, ROLL_TAU_MS);
        }
        shirt.rotation.set(0, applied.yaw, applied.roll);
        updateGarmentVisibility(rig.viewMaterials, applied.yaw);

        if (rig.sleeves && (targets.leftSleeve.tracked || targets.rightSleeve.tracked)) {
          // Snap to the first sleeve pose, then ease toward later targets.
          const weight = seeds.arms ? smoothAlpha(dt, ARM_TAU_MS) : 1;
          poseSleeve(rig.sleeves.left, targets.leftSleeve, weight, sleeveScratch);
          poseSleeve(rig.sleeves.right, targets.rightSleeve, weight, sleeveScratch);
          seeds.arms = true;
        }
      }

```

### Align the shoulders and render the frame

The garment is shifted so its shoulder midpoint lands on the tracked anchor. The renderer then draws the scene, and cleanup stops the loop when the dialog closes.

**Code** - [useRenderer.ts](../frontend/features/user-dashboard/AR/hooks/useRenderer.ts#L157)

```ts
      if (shirt && targets.hasShoulderAnchor) {
        if (!seeds.position) {
          applied.shoulderAnchor.copy(targets.shoulderAnchor);
          seeds.position = true;
        } else {
          applied.shoulderAnchor.lerp(targets.shoulderAnchor, smoothAlpha(dt, POSITION_TAU_MS));
        }

        // Align after posing so turning cannot move the shoulder anchor.
        if (rig.leftShoulderBone && rig.rightShoulderBone) {
          rig.leftShoulderBone.getWorldPosition(scratch.anchorA);
          rig.rightShoulderBone.getWorldPosition(scratch.anchorB);
          scratch.anchorMid.addVectors(scratch.anchorA, scratch.anchorB).multiplyScalar(0.5);
          shirt.position.add(scratch.anchorA.subVectors(applied.shoulderAnchor, scratch.anchorMid));
        } else {
          shirt.position.copy(applied.shoulderAnchor);
        }
      }

      renderer.render(scene, camera);
    };

    animate();

```

### Release the renderer and its listeners

The cleanup cancels animation, stops watching for layout changes, and disposes of the WebGL renderer. Step 5 follows the measurement capture that determines when the preview is revealed.

**Code** - [useRenderer.ts](../frontend/features/user-dashboard/AR/hooks/useRenderer.ts#L181)

```ts
    return () => {
      cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
      window.visualViewport?.removeEventListener("resize", resize);
      dprMedia?.removeEventListener("change", handleDprChange);

      if (container && container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
      renderer.dispose();
    };
  }, [runtime, containerRef, webcamRef]);
}
```

[Next](5-capture-body-measurements.md)
