# 3. Render the garment

[Previous](2-open-try-on-and-start-camera.md)

Map landmarks through the mirrored camera rectangle. The renderer uses an independent frame loop to smooth garment rotation, shoulder position, and sleeves. Positioning on the canvas is required to align it with the video.

### runtime.js — Creates the scene and shared tracking state

**Code** - `features/try-on/runtime.js`

```js
import * as THREE from "three";
import { addSceneLights, createEmptyRig } from "./lib/modelRig";
function createSleeveTarget() {
    return { upperLength: 0, forearmTracked: false, upperArm: new THREE.Vector3(), forearm: new THREE.Vector3(), tracked: false };
}
/**
 * Builds the shared mutable state for the AR loop. Created once per mount; the
 * hooks read and write it by reference, which keeps the render loop free of
 * React re-renders.
 */
export function createRuntime(calibrationFactor, calibrationSample) {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(0, 1.2, 4.5);
    camera.lookAt(0, 1.2, 0);
    const scene = new THREE.Scene();
    addSceneLights(scene);
    return {
        scene,
        camera,
        clock: new THREE.Clock(),
        rig: createEmptyRig(),
        videoRect: null,
        lastVideoW: 0,
        lastVideoH: 0,
        targets: {
            shoulderAnchor: new THREE.Vector3(),
            yaw: 0,
            roll: 0,
            rightSleeve: createSleeveTarget(),
            leftSleeve: createSleeveTarget(),
            hasShoulderAnchor: false,
            lastOrientationAt: null,
            lastAnchorAt: null,
        },
        applied: {
            shoulderAnchor: new THREE.Vector3(),
            yaw: 0,
            roll: 0,
        },
        seeds: { position: false, orientation: false, arms: false },
        body: { shoulder: null, torso: null, sleeve: null },
        windows: { shoulder: [], torso: [], sleeve: [] },
        lastMeasuredAt: { shoulder: 0, torso: 0, sleeve: 0 },
        refs: {
            calibrationFactor,
            calibrationSample,
        },
        scratch: {
            anchorA: new THREE.Vector3(),
            anchorB: new THREE.Vector3(),
            anchorMid: new THREE.Vector3(),
            leftShoulderWorld: new THREE.Vector3(),
            rightShoulderWorld: new THREE.Vector3(),
            leftHipWorld: new THREE.Vector3(),
            rightHipWorld: new THREE.Vector3(),
            shoulderOffset: new THREE.Vector3(),
        },
        updateVideoRect: () => { },
    };
}
```

### lib/objectFit.js — Finds the displayed video bounds

**Code** - `features/try-on/lib/objectFit.js`

```js
/**
 * Object-fit aware mapping between the camera stream's intrinsic pixels and the
 * on-screen container box. Shared by the AR render loop (which maps MediaPipe
 * landmarks onto the canvas) and the calibration guides (which map dragged
 * container pixels back to the video frame), so the two can never drift apart.
 */
/**
 * Letterbox fit: always show the whole camera frame (contain) so the entire
 * body stays visible in both the full-screen mobile view and the desktop modal,
 * regardless of the container's shape. Returns null until the container and the
 * stream both have real dimensions.
 */
export function computeVideoFit(containerW, containerH, videoW, videoH) {
    if (!containerW || !containerH || !videoW || !videoH)
        return null;
    const fit = "contain";
    const scale = Math.min(containerW / videoW, containerH / videoH);
    const drawW = videoW * scale;
    const drawH = videoH * scale;
    return {
        offsetX: (containerW - drawW) / 2,
        offsetY: (containerH - drawH) / 2,
        drawW,
        drawH,
        fit,
    };
}
```

### utils/anchors.js — Projects image landmarks into the 3D scene

**Code** - `features/try-on/utils/anchors.js`

```js
/**
 * Maps a MediaPipe landmark (x, y in 0-1 of the camera stream) onto the anchor
 * plane, writing into `out` so no vectors are allocated per frame. The landmark
 * is placed through the video's on-screen (object-fit) rect, then flipped to
 * match the mirrored x and MediaPipe's downward y.
 */
export function landmarkToWorld(landmark, camera, depth, videoRect, out) {
    let nx = landmark.x;
    let ny = landmark.y;
    if (videoRect) {
        nx = (videoRect.offsetX + landmark.x * videoRect.drawW) / videoRect.w;
        ny = (videoRect.offsetY + landmark.y * videoRect.drawH) / videoRect.h;
    }
    out.set(-(nx * 2 - 1), -(ny * 2 - 1), 0.5);
    out.unproject(camera);
    out.sub(camera.position).normalize();
    out.multiplyScalar((depth - camera.position.z) / out.z);
    return out.add(camera.position);
}
```

### lib/poseMath.js — Converts tracked arm motion into sleeve rotations

**Code** - `features/try-on/lib/poseMath.js`

```js
import { Quaternion, Vector3 } from "three";
import { LIMB_VIS_MIN } from "../config";
export function captureSleeveRig(arm, forearm) {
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
function captureRestPose(bone, axis) {
    const restRotation = bone.quaternion.clone();
    return { bone, restRotation, restDirection: axis.applyQuaternion(restRotation) };
}
export function trackSleeve(target, shoulder, elbow, wrist, calibrationFactor) {
    target.tracked = false;
    target.forearmTracked = false;
    if (!shoulder || !elbow ||
        (shoulder.visibility ?? 0) < LIMB_VIS_MIN ||
        (elbow.visibility ?? 0) < LIMB_VIS_MIN)
        return;
    // Mirrored video flips X; Three.js uses up and toward the camera for +Y and +Z.
    const upperX = shoulder.x - elbow.x;
    const upperY = shoulder.y - elbow.y;
    const upperZ = shoulder.z - elbow.z;
    const length = Math.hypot(upperX, upperY, upperZ) * calibrationFactor;
    if (!Number.isFinite(length) || length <= 0.01)
        return;
    target.upperLength = length;
    target.upperArm.set(upperX, upperY, upperZ).normalize();
    target.tracked = true;
    if (!wrist || (wrist.visibility ?? 0) < LIMB_VIS_MIN)
        return;
    const forearmX = elbow.x - wrist.x;
    const forearmY = elbow.y - wrist.y;
    const forearmZ = elbow.z - wrist.z;
    const forearmLength = Math.hypot(forearmX, forearmY, forearmZ);
    if (!Number.isFinite(forearmLength) || forearmLength <= 0.01)
        return;
    target.forearm.set(forearmX, forearmY, forearmZ).normalize();
    target.forearmTracked = true;
}
export function createSleevePoseScratch() {
    return { parentRotation: new Quaternion(), rotation: new Quaternion(), direction: new Vector3() };
}
export function poseSleeve(sleeve, target, weight, scratch) {
    if (!target.tracked)
        return;
    aimBone(sleeve.upperArm, target.upperArm, weight, scratch);
    const elbow = sleeve.forearm.bone;
    if (elbow.parent === sleeve.upperArm.bone && sleeve.restLength > 0) {
        // Bound travel relative to the rig's rest pose to limit distortion from depth noise.
        const ratio = Math.max(0.85, Math.min(1.15, target.upperLength / sleeve.restLength));
        scratch.direction.copy(sleeve.restElbowOffset).multiplyScalar(ratio);
        elbow.position.lerp(scratch.direction, weight);
    }
    if (!target.forearmTracked)
        return;
    aimBone(sleeve.forearm, target.forearm, weight, scratch);
    // Straight arms relax the cloth. A right-angle bend fully gathers the sleeve.
    const fold = Math.min(1, Math.max(0, 1 - target.upperArm.dot(target.forearm)));
    for (const { weights, index } of sleeve.elbowFolds) {
        weights[index] += (fold - weights[index]) * weight;
    }
}
function aimBone(sleeveBone, worldDirection, weight, { parentRotation, rotation, direction }) {
    const { bone, restDirection, restRotation } = sleeveBone;
    if (!bone.parent || restDirection.lengthSq() === 0)
        return;
    // Convert to parent space, then rotate from the authored direction toward the tracked one.
    bone.parent.getWorldQuaternion(parentRotation).invert();
    direction.copy(worldDirection).applyQuaternion(parentRotation).normalize();
    rotation.setFromUnitVectors(restDirection, direction).multiply(restRotation);
    bone.quaternion.slerp(rotation, weight);
}
```

### lib/modelRig.js — Connects garment bones to tracking targets

**Code** - `features/try-on/lib/modelRig.js`

```js
import * as THREE from "three";
import { captureSleeveRig } from "./poseMath";
/** A rig with every bone unresolved, used before the model loads. */
export function createEmptyRig() {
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
/**
 * Resolves the bones a garment rig exposes. Bone names are normalised
 * because three.js strips reserved characters
 * ('.', '/', ':', '[]') from glTF node names, so "arm.l" arrives as "arml".
 * Static meshes simply end up with no bones and are rendered as an overlay.
 */
export function bindModelRig(root, modelUrl) {
    const rig = createEmptyRig();
    rig.shirt = root;
    root.traverse((child) => {
        if (child instanceof THREE.Mesh) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const material of materials) {
                const side = material.userData.arSide === 1 ? 1 : material.userData.arSide === -1 ? -1 : 0;
                const rearCollar = material.userData.arRearCollar === true || material.name === "BarongRearCollar";
                if ((!side && !rearCollar) || rig.viewMaterials.some((entry) => entry.material === material))
                    continue;
                rig.viewMaterials.push({ material, side, rearCollar, baseOpacity: material.opacity });
                material.transparent = true;
                material.visible = !rearCollar;
            }
        }
        if (!(child instanceof THREE.Bone))
            return;
        const key = child.name.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!rig.rightArm && (key === "arml" || key.startsWith("upperarml")))
            rig.rightArm = child;
        if (!rig.leftArm && (key === "armr" || key.startsWith("upperarmr")))
            rig.leftArm = child;
        if (!rig.rightElbow && (key === "forearml" || key.startsWith("lowerarml"))) {
            rig.rightElbow = child;
        }
        if (!rig.leftElbow && (key === "forearmr" || key.startsWith("lowerarmr"))) {
            rig.leftElbow = child;
        }
        if (!rig.rightShoulderBone && key === "shoulderl")
            rig.rightShoulderBone = child;
        if (!rig.leftShoulderBone && key === "shoulderr")
            rig.leftShoulderBone = child;
        if (!rig.rootJoint &&
            (key.includes("rootjoint") || key.endsWith("spine3") || key === "neutralbone")) {
            rig.rootJoint = child;
        }
    });
    // Rigs without dedicated shoulder bones fall back to the upper-arm joints.
    if (!rig.rightShoulderBone)
        rig.rightShoulderBone = rig.rightArm;
    if (!rig.leftShoulderBone)
        rig.leftShoulderBone = rig.leftArm;
    if (rig.rightArm && rig.rightElbow && rig.leftArm && rig.leftElbow) {
        rig.sleeves = {
            right: captureSleeveRig(rig.rightArm, rig.rightElbow),
            left: captureSleeveRig(rig.leftArm, rig.leftElbow),
        };
        const sleeves = rig.sleeves;
        root.traverse((mesh) => {
            if (!(mesh instanceof THREE.Mesh) || !mesh.morphTargetInfluences)
                return;
            const weights = mesh.morphTargetInfluences;
            const left = mesh.morphTargetDictionary?.ElbowFoldLeft;
            const right = mesh.morphTargetDictionary?.ElbowFoldRight;
            if (left !== undefined)
                sleeves.left.elbowFolds.push({ weights, index: left });
            if (right !== undefined)
                sleeves.right.elbowFolds.push({ weights, index: right });
        });
    }
    if (!rig.rootJoint && !rig.sleeves) {
        console.warn(`"${modelUrl}" has no compatible rig; using a static overlay.`);
    }
    return rig;
}
/** Positive yaw turns the model's positive X side away from the camera. */
export function updateGarmentVisibility(materials, yaw) {
    if (!materials.length)
        return;
    const turn = Math.sin(yaw);
    const facing = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw)));
    const collarOpacity = THREE.MathUtils.smoothstep(facing, Math.PI / 4, Math.PI / 2);
    for (const { material, side, rearCollar, baseOpacity } of materials) {
        // Fade the far side from 45° to 75°, then restore it on the way to the back.
        const sideOpacity = 1 - THREE.MathUtils.smoothstep(side * turn, Math.SQRT1_2, Math.sin(75 * Math.PI / 180));
        const opacity = baseOpacity * sideOpacity * (rearCollar ? collarOpacity : 1);
        material.visible = opacity > 0;
        material.opacity = opacity;
    }
}
/** Adds the lights the garment is rendered under. */
export function addSceneLights(scene) {
    scene.add(new THREE.AmbientLight(0xffffff, 2));
    const dir = new THREE.DirectionalLight(0xffffff, 2);
    dir.position.set(5, 5, 5);
    scene.add(dir);
}
```

### lib/overlayTargets.js — Updates garment position, depth, and orientation

**Code** - `features/try-on/lib/overlayTargets.js`

```js
import { ANCHOR_DEPTH, GARMENT_Y_OFFSET, HIP_VIS_MIN, MAX_GARMENT_DISTANCE_M, MIN_GARMENT_DISTANCE_M, POSE_HOLD_MS, PROFILE_VIS_MIN, SHOULDER_VIS_MIN, YAW_SIGN, } from "../config";
import { landmarkToWorld } from "../utils/anchors";
import { shortestAngle } from "../utils/math";
import { trackSleeve } from "./poseMath";
import { measureShoulders } from "./bodyFit";
export function updateOverlayTargets(runtime, pose, worldLandmarks, now, setStatus) {
    const { camera, videoRect, rig, scratch, targets, body, seeds, refs } = runtime;
    const left = visibleInFrame(pose[11], SHOULDER_VIS_MIN) ? pose[11] : null;
    const right = visibleInFrame(pose[12], SHOULDER_VIS_MIN) ? pose[12] : null;
    const visibleShoulder = left ?? right;
    const leftWorld = worldLandmarks[11];
    const rightWorld = worldLandmarks[12];
    const shoulderYaw = estimateYaw(leftWorld, rightWorld, SHOULDER_VIS_MIN);
    const hipYaw = estimateYaw(worldLandmarks[23], worldLandmarks[24], HIP_VIS_MIN);
    // Prefer the chest when the wearer twists at the waist. Hips can carry the turn at profile.
    let yaw = shoulderYaw ?? hipYaw;
    if (shoulderYaw !== null && hipYaw !== null) {
        const hipDelta = shortestAngle(hipYaw - shoulderYaw);
        if (Math.abs(hipDelta) < Math.PI / 4)
            yaw = shoulderYaw + hipDelta * 0.25;
    }
    if (yaw === null && targets.hasShoulderAnchor && visibleShoulder) {
        const profile = estimateYaw(leftWorld, rightWorld, PROFILE_VIS_MIN);
        if (profile !== null && Math.abs(Math.cos(profile)) < 0.5 &&
            Math.abs(shortestAngle(profile - targets.yaw)) < Math.PI / 4) {
            yaw = profile;
        }
    }
    // Swapped landmark labels can briefly make the garment appear to face backward.
    if (yaw !== null && targets.hasShoulderAnchor && Math.abs(shortestAngle(yaw - targets.yaw)) > Math.PI / 2) {
        yaw = null;
    }
    if (yaw !== null) {
        targets.yaw = yaw;
        targets.lastOrientationAt = now;
    }
    if (shoulderYaw !== null) {
        targets.roll = Math.atan2(leftWorld.y - rightWorld.y, Math.hypot(leftWorld.x - rightWorld.x, leftWorld.z - rightWorld.z));
    }
    const cosYaw = Math.abs(Math.cos(targets.yaw));
    refs.calibrationSample.current = {
        capturedAt: now,
        shoulderM: measureShoulders(worldLandmarks),
        shoulderFrac: left && right ? Math.abs(left.x - right.x) : null,
        cosYaw: shoulderYaw === null ? 0 : Math.abs(Math.cos(shoulderYaw)),
    };
    if (targets.lastOrientationAt === null || now - targets.lastOrientationAt > POSE_HOLD_MS) {
        targets.hasShoulderAnchor = false;
    }
    else if (left && right) {
        landmarkToWorld(left, camera, ANCHOR_DEPTH, videoRect, scratch.leftShoulderWorld);
        landmarkToWorld(right, camera, ANCHOR_DEPTH, videoRect, scratch.rightShoulderWorld);
        const distance = estimateDistance(runtime, pose, cosYaw);
        targets.shoulderAnchor.addVectors(scratch.leftShoulderWorld, scratch.rightShoulderWorld)
            .multiplyScalar(0.5);
        placeAtDistance(runtime, distance);
        targets.lastAnchorAt = now;
        targets.hasShoulderAnchor = true;
    }
    else if (visibleShoulder && body.shoulder && targets.hasShoulderAnchor) {
        // Recover the center from the visible joint using the wearer's span and last reliable depth.
        const halfSpan = body.shoulder * refs.calibrationFactor.current * (left ? -0.5 : 0.5);
        const horizontalSpan = halfSpan * Math.cos(targets.roll);
        scratch.shoulderOffset.set(horizontalSpan * Math.cos(targets.yaw), halfSpan * Math.sin(targets.roll), horizontalSpan * Math.sin(targets.yaw * YAW_SIGN));
        const distance = camera.position.z - targets.shoulderAnchor.z;
        landmarkToWorld(visibleShoulder, camera, ANCHOR_DEPTH, videoRect, targets.shoulderAnchor);
        placeAtDistance(runtime, distance - scratch.shoulderOffset.z);
        targets.shoulderAnchor.sub(scratch.shoulderOffset);
        targets.lastAnchorAt = now;
    }
    else if (targets.lastAnchorAt === null || now - targets.lastAnchorAt > POSE_HOLD_MS) {
        targets.hasShoulderAnchor = false;
    }
    if (!targets.hasShoulderAnchor) {
        seeds.position = false;
        seeds.orientation = false;
        seeds.arms = false;
        targets.leftSleeve.tracked = false;
        targets.rightSleeve.tracked = false;
        setStatus(pose.length ? "Keep your upper body in view." : "Waiting for pose...");
        return;
    }
    if (rig.sleeves) {
        trackSleeve(targets.leftSleeve, leftWorld, worldLandmarks[13], worldLandmarks[15], refs.calibrationFactor.current);
        trackSleeve(targets.rightSleeve, rightWorld, worldLandmarks[14], worldLandmarks[16], refs.calibrationFactor.current);
    }
    setStatus("");
}
function isVisible(landmark, minimum) {
    return Boolean(landmark && (landmark.visibility ?? 0) >= minimum);
}
function visibleInFrame(landmark, minimum) {
    return isVisible(landmark, minimum) && landmark.x >= 0 && landmark.x <= 1 &&
        landmark.y >= 0 && landmark.y <= 1;
}
function estimateYaw(left, right, minimum) {
    if (!isVisible(left, minimum) || !isVisible(right, minimum))
        return null;
    const dx = left.x - right.x;
    const dz = left.z - right.z;
    // A collapsed axis gives an unstable direction when one joint is hidden.
    return Math.hypot(dx, dz) >= 0.1 ? YAW_SIGN * Math.atan2(dz, dx) : null;
}
function placeAtDistance({ camera, targets }, distance) {
    const referenceDistance = camera.position.z - ANCHOR_DEPTH;
    targets.shoulderAnchor.sub(camera.position).multiplyScalar(distance / referenceDistance).add(camera.position);
    targets.shoulderAnchor.y += GARMENT_Y_OFFSET;
}
function estimateDistance(runtime, pose, cosYaw) {
    const { camera, videoRect, scratch, body, refs, targets } = runtime;
    const referenceDistance = camera.position.z - ANCHOR_DEPTH;
    let projectedSpan = scratch.leftShoulderWorld.distanceTo(scratch.rightShoulderWorld);
    let measuredSpan = body.shoulder && cosYaw >= 0.35 ? body.shoulder * cosYaw : 0;
    const leftHip = pose[23];
    const rightHip = pose[24];
    if (body.torso && visibleInFrame(leftHip, HIP_VIS_MIN) && visibleInFrame(rightHip, HIP_VIS_MIN)) {
        landmarkToWorld(leftHip, camera, ANCHOR_DEPTH, videoRect, scratch.leftHipWorld);
        landmarkToWorld(rightHip, camera, ANCHOR_DEPTH, videoRect, scratch.rightHipWorld);
        const shoulderMid = scratch.anchorA.addVectors(scratch.leftShoulderWorld, scratch.rightShoulderWorld).multiplyScalar(0.5);
        const hipMid = scratch.anchorB.addVectors(scratch.leftHipWorld, scratch.rightHipWorld).multiplyScalar(0.5);
        const torsoSpan = shoulderMid.distanceTo(hipMid);
        if (torsoSpan > 0.01) {
            projectedSpan = torsoSpan;
            measuredSpan = body.torso;
        }
    }
    const distance = referenceDistance * measuredSpan * refs.calibrationFactor.current / projectedSpan;
    if (!Number.isFinite(distance) || distance <= 0) {
        return targets.hasShoulderAnchor ? camera.position.z - targets.shoulderAnchor.z : referenceDistance;
    }
    return Math.min(MAX_GARMENT_DISTANCE_M, Math.max(MIN_GARMENT_DISTANCE_M, distance));
}
```

### hooks/useRenderer.js — Smooths and renders the garment over the video

**Code** - `features/try-on/hooks/useRenderer.js`

```js
/* eslint-disable react-hooks/immutability */
import { useEffect } from "react";
import * as THREE from "three";
import { ARM_TAU_MS, ENABLE_IDLE_TEST, POSITION_TAU_MS, ROLL_TAU_MS, SHOW_GARMENT, YAW_TAU_MS, } from "../config";
import { computeVideoFit } from "../lib/objectFit";
import { updateGarmentVisibility } from "../lib/modelRig";
import { createSleevePoseScratch, poseSleeve } from "../lib/poseMath";
import { shortestAngle, smoothAlpha } from "../utils/math";
/**
 * Owns the Three.js scene, renderer, resize/DPR handling and the render loop.
 * The loop only eases toward the targets the pose tracker writes, so it can run
 * at display refresh rate independently of the (throttled) inference.
 */
export function useRenderer(runtime, containerRef, webcamRef) {
    useEffect(() => {
        const container = containerRef.current;
        const { scene, camera, clock } = runtime;
        const sleeveScratch = createSleevePoseScratch();
        const renderer = new THREE.WebGLRenderer({
            alpha: true,
            powerPreference: "high-performance",
        });
        // Recompute the video's on-screen rect (object-fit aware) and keep the
        // video element's CSS fit in lockstep with the landmark mapping.
        const updateVideoRect = () => {
            if (!container)
                return;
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
            runtime.videoRect = { ...fit, w, h };
            if (video)
                video.style.objectFit = fit.fit;
        };
        runtime.updateVideoRect = updateVideoRect;
        const resize = () => {
            if (!container)
                return;
            const w = container.clientWidth;
            const h = container.clientHeight;
            if (!w || !h)
                return;
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            updateVideoRect();
            // Snap (rather than ease) the garment onto the new framing.
            runtime.seeds.position = false;
        };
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
        if (container)
            resizeObserver.observe(container);
        window.addEventListener("resize", resize);
        window.addEventListener("orientationchange", resize);
        window.visualViewport?.addEventListener("resize", resize);
        // A pixel-ratio change (monitor switch, browser zoom) may not fire a resize.
        let dprMedia = null;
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
        let animationFrameId = 0;
        let lastFrameAt = 0;
        const animate = () => {
            animationFrameId = requestAnimationFrame(animate);
            const now = performance.now();
            const dt = lastFrameAt ? now - lastFrameAt : 1000 / 60;
            lastFrameAt = now;
            const { rig, targets, applied, seeds, scratch } = runtime;
            const shirt = rig.shirt;
            if (shirt)
                shirt.visible = SHOW_GARMENT && (ENABLE_IDLE_TEST || targets.hasShoulderAnchor);
            if (rig.boneDebug)
                rig.boneDebug.visible = Boolean(shirt?.visible);
            // Diagnostic idle animation, independent of the pose tracker.
            if (ENABLE_IDLE_TEST && shirt) {
                const t = clock.getElapsedTime();
                const swing = Math.sin(t * 2);
                const bend = Math.max(0, Math.sin(t * 3));
                if (rig.rightArm)
                    rig.rightArm.rotation.z = swing * 0.6;
                if (rig.leftArm)
                    rig.leftArm.rotation.z = -swing * 0.6;
                if (rig.rightElbow)
                    rig.rightElbow.rotation.z = bend * 1.1;
                if (rig.leftElbow)
                    rig.leftElbow.rotation.z = -bend * 1.1;
                if (rig.rootJoint)
                    rig.rootJoint.rotation.z = Math.sin(t) * 0.3;
            }
            if (shirt?.visible && !ENABLE_IDLE_TEST) {
                if (!seeds.orientation) {
                    applied.yaw = targets.yaw;
                    applied.roll = targets.roll;
                    seeds.orientation = true;
                }
                else {
                    applied.yaw += shortestAngle(targets.yaw - applied.yaw) * smoothAlpha(dt, YAW_TAU_MS);
                    applied.roll += (targets.roll - applied.roll) * smoothAlpha(dt, ROLL_TAU_MS);
                }
                shirt.rotation.set(0, applied.yaw, applied.roll);
                updateGarmentVisibility(rig.viewMaterials, applied.yaw);
                if (rig.sleeves && (targets.leftSleeve.tracked || targets.rightSleeve.tracked)) {
                    const weight = seeds.arms ? smoothAlpha(dt, ARM_TAU_MS) : 1;
                    poseSleeve(rig.sleeves.left, targets.leftSleeve, weight, sleeveScratch);
                    poseSleeve(rig.sleeves.right, targets.rightSleeve, weight, sleeveScratch);
                    seeds.arms = true;
                }
            }
            if (shirt && targets.hasShoulderAnchor) {
                if (!seeds.position) {
                    applied.shoulderAnchor.copy(targets.shoulderAnchor);
                    seeds.position = true;
                }
                else {
                    applied.shoulderAnchor.lerp(targets.shoulderAnchor, smoothAlpha(dt, POSITION_TAU_MS));
                }
                // Align after posing so turning cannot move the shoulder anchor.
                if (rig.leftShoulderBone && rig.rightShoulderBone) {
                    rig.leftShoulderBone.getWorldPosition(scratch.anchorA);
                    rig.rightShoulderBone.getWorldPosition(scratch.anchorB);
                    scratch.anchorMid.addVectors(scratch.anchorA, scratch.anchorB).multiplyScalar(0.5);
                    shirt.position.add(scratch.anchorA.subVectors(applied.shoulderAnchor, scratch.anchorMid));
                }
                else {
                    shirt.position.copy(applied.shoulderAnchor);
                }
            }
            renderer.render(scene, camera);
        };
        animate();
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

### hooks/useGarmentModel.js — Loads and removes the GLB model

**Code** - `features/try-on/hooks/useGarmentModel.js`

```js
import { useEffect } from "react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { bindModelRig, createEmptyRig } from "../lib/modelRig";
export function useGarmentModel(runtime, url, setStatus) {
    useEffect(() => {
        let active = true;
        new GLTFLoader().load(url, ({ scene }) => {
            if (!active)
                return;
            scene.position.set(0, 0, 0);
            scene.rotation.set(0, 0, 0);
            scene.scale.set(1, 1, 1);
            scene.visible = false;
            runtime.rig = bindModelRig(scene, url);
            runtime.scene.add(scene);
        }, undefined, () => {
            if (active)
                setStatus("Unable to load the garment model.");
        });
        return () => {
            active = false;
            runtime.rig.shirt?.removeFromParent();
            runtime.rig = createEmptyRig();
        };
    }, [runtime, url, setStatus]);
}
```

[Next](4-load-and-render-garment.md)
