# 3. MediaPipe pose tracking and projection

[Previous](2-open-try-on-and-start-camera.md)

## MediaPipe dependency and model

**Code** - [package.json excerpt](../frontend/package.json#L13)

```json
    "@mediapipe/tasks-vision": "^0.10.35",
```

[Pose Landmarker model](../frontend/public/models/pose_landmarker_full.task)

## Pose detection

### Set anchor depth, distance limits, and card geometry

The anchor plane and distance limits set the range for garment placement. The card constants define the reference shape used in measurement, while the following timing constants govern live tracking.

**Code** - [config.ts](../frontend/features/user-dashboard/AR/config.ts#L1)

```ts
/**
 * Central tuning values for the AR try-on. Lengths are metres unless noted.
 * Keeping them here means the rest of the feature has no magic numbers.
 */

/** Reference plane for estimating where the garment should sit in depth. */
export const ANCHOR_DEPTH = 1.5;

/** Camera-distance limits for noisy or unreasonably close poses, in metres. */
export const MIN_GARMENT_DISTANCE_M = 0.6;
export const MAX_GARMENT_DISTANCE_M = 8;

/** ID card guide width as a fraction of the camera frame width. */
export const ID_CARD_FRAME_FRACTION = 0.1;

/** Larger guide on portrait (mobile) screens so users can stand closer. */
export const ID_CARD_FRAME_FRACTION_MOBILE = 0.16;

/** ID card (CR80) landscape height : width, for drawing the guide. */
export const ID_CARD_ASPECT = 53.98 / 85.6;

```

### Set smoothing and landmark visibility thresholds

The easing values control how quickly the overlay responds, and visibility thresholds decide which landmarks can guide it. The diagnostic and inference settings below control how these rules are exercised.

**Code** - [config.ts](../frontend/features/user-dashboard/AR/config.ts#L22)

```ts
/** Easing time constants (ms); smaller closes the gap faster. */
export const YAW_TAU_MS = 140;
export const ROLL_TAU_MS = 140;
export const POSITION_TAU_MS = 90;
export const ARM_TAU_MS = 80;

/** Time constant (ms) for the body-measurement EMA. */
export const MEASURE_TAU_MS = 120;

/** Minimum landmark visibility before it is trusted. */
export const SHOULDER_VIS_MIN = 0.6;
export const HIP_VIS_MIN = 0.6;
export const LIMB_VIS_MIN = 0.5;
export const PROFILE_VIS_MIN = 0.35;

/** Keep the last reliable pose through brief landmark dropouts. */
export const POSE_HOLD_MS = 400;

/** Flip to +1 if the garment turns the wrong way when the body faces sideways. */
export const YAW_SIGN = -1;

```

### Configure diagnostics and inference cadence

The flags toggle the garment and alignment diagnostics. The inference interval sets the upper rate for the camera-frame loop initialized next.

**Code** - [config.ts](../frontend/features/user-dashboard/AR/config.ts#L43)

```ts
/** Diagnostic: drive the bones with a sine idle animation instead of the tracker. */
export const ENABLE_IDLE_TEST = false;

/** Show the 3D garment in the AR scene. */
export const SHOW_GARMENT = true;

/** Show tracked landmarks and garment bones over the try-on preview. */
export const SHOW_ALIGNMENT_DEBUG = false;
export const POSE_DEBUG_COLOR = "#4ade80";
export const BONE_DEBUG_COLOR = "#22d3ee";

/** Vertical nudge (world units) for the garment; positive lifts it. */
export const GARMENT_Y_OFFSET = 0;

/** Pose inference runs at most ~30 times a second. */
export const DETECT_INTERVAL_MS = 1000 / 30;
```

### Initialize tracker state and handle pose loss

The hook tracks the current detector, frame timing, and mount state. Its pose-loss handler clears stale measurements and targets before the setup code starts processing video.

**Code** - [usePoseTracking.ts](../frontend/features/user-dashboard/AR/hooks/usePoseTracking.ts#L1)

```ts
import {useEffect} from "react";
import type {RefObject} from "react";
import {FilesetResolver, PoseLandmarker} from "@mediapipe/tasks-vision";
import {DETECT_INTERVAL_MS, MEASURE_TAU_MS, POSE_HOLD_MS} from "../config";
import {measureBody, shoulderWithAllowanceM} from "../lib/bodyFit";
import {smoothBody} from "../lib/fitFeedback";
import {updateOverlayTargets} from "../lib/overlayTargets";
import {drawPoseDebug} from "../lib/poseDebug";
import {freezeMeasurementFrame, type FrameRequest} from "../lib/measurementFrame";
import type {ARRuntime} from "../types";
import {smoothAlpha} from "../utils/math";
import type {WebcamHandle} from "../components/WebCam";

/**
 * Runs MediaPipe pose detection and feeds the results into the shared runtime:
 * smoothed body measurements (for fit) and overlay targets (for rendering).
 * Inference is throttled to ~30 Hz; the render loop runs independently.
 */
export function usePoseTracking(
  runtime: ARRuntime,
  webcamRef: RefObject<WebcamHandle | null>,
  poseDebugRef: RefObject<HTMLCanvasElement | null>,
  setStatus: (message: string) => void,
  frameRequest: RefObject<FrameRequest | null>,
): void {
  useEffect(() => {
    let poseLandmarker: PoseLandmarker | null = null;
    let animationFrameId = 0;
    let isMounted = true;
    let lastDetectAt = 0;
    let lastProcessedAt = 0;
    let lastVideoTime = -1;

    function losePose(now: number) {
      smoothBody(runtime, null, 1, now);
      updateOverlayTargets(runtime, [], [], now, setStatus);
      if (poseDebugRef.current) {
        drawPoseDebug(poseDebugRef.current, runtime.videoRect, [], {shoulderM: null, torsoM: null, sleeveM: null});
      }
    }

```

### Load MediaPipe and choose a compute delegate

The setup loads the WebAssembly runtime and pose model, then falls back to CPU inference if GPU initialization fails. Once the detector is ready, the frame loop can read the camera.

**Code** - [usePoseTracking.ts](../frontend/features/user-dashboard/AR/hooks/usePoseTracking.ts#L42)

```ts
    const setup = async () => {
      try {
        setStatus("Loading pose model...");
        // Load the WebAssembly runtime before initializing the pose model.
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm",
        );

        const createLandmarker = (delegate: "GPU" | "CPU") =>
          PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "/models/pose_landmarker_full.task",
              delegate,
            },
            runningMode: "VIDEO",
            numPoses: 1,
          });

        // GPU is much faster when supported; CPU keeps headless/older browsers working.
        try {
          poseLandmarker = await createLandmarker("GPU");
          console.log("[pose] using GPU delegate");
        } catch (gpuError) {
          console.warn("[pose] GPU delegate unavailable, using CPU", gpuError);
          poseLandmarker = await createLandmarker("CPU");
        }
        if (!isMounted) {
          poseLandmarker.close();
          return;
        }
        setStatus("Tracking body pose...");
      } catch (error) {
        console.error("Pose setup failed", error);
        setStatus("Pose setup failed. Please refresh and allow camera access.");
        return;
      }

```

### Wait for a usable camera frame

The loop waits for a playable video and checks whether frames have stalled long enough to clear the pose. A ready video then goes through size and timing checks.

**Code** - [usePoseTracking.ts](../frontend/features/user-dashboard/AR/hooks/usePoseTracking.ts#L78)

```ts
      const predict = () => {
        if (!isMounted || !poseLandmarker) return;

        const video = webcamRef.current?.video;
        const now = performance.now();
        const stalled = !video || video.readyState < 2 || video.currentTime === lastVideoTime;
        if (stalled && lastProcessedAt > 0 && now - lastProcessedAt > POSE_HOLD_MS && now - lastDetectAt >= DETECT_INTERVAL_MS) {
          losePose(now);
          lastDetectAt = now;
        }

        if (!video) {
          animationFrameId = requestAnimationFrame(predict);
          return;
        }

        if (video.readyState < 2) {
          if (video.paused) {
            void video.play().catch(() => {
              setStatus("Allow autoplay to start the pose tracker");
            });
          }
          animationFrameId = requestAnimationFrame(predict);
          return;
        }

```

### Keep the video rectangle current and throttle inference

Stream size changes refresh the video rectangle. The loop skips duplicate frames and enforces the detection interval before sending a frame to MediaPipe.

**Code** - [usePoseTracking.ts](../frontend/features/user-dashboard/AR/hooks/usePoseTracking.ts#L104)

```ts
        // Keep the video-fit rect in sync if the stream dimensions change.
        if (video.videoWidth !== runtime.lastVideoW || video.videoHeight !== runtime.lastVideoH) {
          runtime.lastVideoW = video.videoWidth;
          runtime.lastVideoH = video.videoHeight;
          runtime.updateVideoRect();
        }

        // Skip frames the camera has not advanced past, and throttle the rest.
        if (now - lastDetectAt < DETECT_INTERVAL_MS || video.currentTime === lastVideoTime) {
          animationFrameId = requestAnimationFrame(predict);
          return;
        }
        lastDetectAt = now;
        lastVideoTime = video.currentTime;

        const emaAlpha = lastProcessedAt ? smoothAlpha(now - lastProcessedAt, MEASURE_TAU_MS) : 1;
        lastProcessedAt = now;

```

### Process landmarks and fulfill a measurement request

The callback uses image and world landmarks to measure the body, fulfill one snapshot request, and set overlay targets. The effect below controls when this processing starts and stops.

**Code** - [usePoseTracking.ts](../frontend/features/user-dashboard/AR/hooks/usePoseTracking.ts#L122)

```ts
        poseLandmarker.detectForVideo(video, now, (result) => {
          if (!result.landmarks?.length || !result.worldLandmarks?.length) {
            losePose(now);
            return;
          }

          // Shoulders alone are enough for the size estimate, so an upper-body
          // framing (hips cropped out) still produces a fit chip.
          const worldLandmarks = result.worldLandmarks[0];
          const pose = result.landmarks[0];
          const measured = measureBody(worldLandmarks, pose);
          const request = frameRequest.current;
          if (request) {
            // Clear the callback so later frames cannot replace this capture.
            frameRequest.current = null;
            request(measured ? freezeMeasurementFrame(video, pose, measured.shoulderWidth) : null);
          }
          smoothBody(runtime, measured, emaAlpha, now);
          updateOverlayTargets(runtime, result.landmarks[0], worldLandmarks, now, setStatus);

          if (poseDebugRef.current) {
            const scale = runtime.refs.calibrationFactor.current;
            drawPoseDebug(poseDebugRef.current, runtime.videoRect, result.landmarks[0] ?? [], {
              shoulderM:
                runtime.body.shoulder === null
                  ? null
                  : shoulderWithAllowanceM(runtime.body.shoulder * scale),
              torsoM: runtime.body.torso === null ? null : runtime.body.torso * scale,
              sleeveM: runtime.body.sleeve === null ? null : runtime.body.sleeve * scale,
            });
          }
        });

        animationFrameId = requestAnimationFrame(predict);
      };

      predict();
    };

```

### Start setup and release tracking resources

The effect starts asynchronous setup and, on teardown, cancels the frame loop and closes MediaPipe. The measurement helpers below show how the callback interprets each result.

**Code** - [usePoseTracking.ts](../frontend/features/user-dashboard/AR/hooks/usePoseTracking.ts#L160)

```ts
    void setup();

    return () => {
      isMounted = false;
      cancelAnimationFrame(animationFrameId);
      poseLandmarker?.close();
    };
  }, [runtime, webcamRef, poseDebugRef, setStatus, frameRequest]);
}
```

## Live measurements and smoothing

### Calculate 3D distances and visible arm length

The distance and midpoint helpers work in 3D. The arm helper uses them to sum the two visible arm segments, while the next helper measures the shoulders separately.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L625)

```ts
const distance = (a: Point3, b: Point3) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

const midpoint = (a: Point3, b: Point3): Point3 => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  z: (a.z + b.z) / 2,
});

/** One arm's shoulder -> elbow -> wrist length, or null when a joint is hidden. */
function armLength(
  shoulder: MeasuredPoint | undefined,
  elbow: MeasuredPoint | undefined,
  wrist: MeasuredPoint | undefined,
): number | null {
  if (!shoulder || !elbow || !wrist) return null;
  if (
    (shoulder.visibility ?? 1) < MEASURE_VIS_MIN ||
    (elbow.visibility ?? 1) < MEASURE_VIS_MIN ||
    (wrist.visibility ?? 1) < MEASURE_VIS_MIN
  ) {
    return null;
  }

  const length = distance(shoulder, elbow) + distance(elbow, wrist);
  return length >= 0.2 && length <= 1.2 ? length : null;
}

```

### Measure the shoulder span

The shoulder helper checks visibility and rejects a collapsed pair of joints. The full-body helper uses that width after filtering points against the image frame.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L653)

```ts
/**
 * Shoulder width alone — enough for the size estimate. Rejects joints the
 * tracker is not confident about (occluded or off-frame shoulders).
 */
export function measureShoulders(world: MeasuredPoint[] | undefined): number | null {
  if (!world) return null;

  const leftShoulder = world[11];
  const rightShoulder = world[12];
  if (!leftShoulder || !rightShoulder) return null;
  if (
    (leftShoulder.visibility ?? 1) < MEASURE_VIS_MIN ||
    (rightShoulder.visibility ?? 1) < MEASURE_VIS_MIN
  ) {
    return null;
  }

  const shoulderWidth = distance(leftShoulder, rightShoulder);
  // Reject a collapsed joint pair without imposing an adult shoulder-size range.
  if (!Number.isFinite(shoulderWidth) || shoulderWidth < 0.05) return null;

  return shoulderWidth;
}

```

### Filter image landmarks before measuring the body

The image landmarks mark cropped or low-confidence world points as unusable. With valid shoulders, the remaining landmarks can supply torso and sleeve lengths.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L677)

```ts
/**
 * Full body dimensions. Always returns the shoulder width when it is usable;
 * the torso entry is `null` while the hips are out of frame or the tracker is
 * not confident about them, so a cropped upper body still yields a size
 * estimate.
 */
export function measureBody(
  world: MeasuredPoint[] | undefined,
  image?: MeasuredPoint[],
): BodyMeasurements | null {
  if (image && world) {
    world = world.map((point, index) => {
      const pixel = image[index];
      const inFrame = pixel && pixel.x >= 0 && pixel.x <= 1 && pixel.y >= 0 && pixel.y <= 1;
      return inFrame && (pixel.visibility ?? 0) >= MEASURE_VIS_MIN ? point : {...point, visibility: 0};
    });
  }
  const shoulderWidth = measureShoulders(world);
  if (shoulderWidth === null || !world) return null;

```

### Measure torso and sleeve length

The torso uses the distance between shoulder and hip midpoints. Sleeve length averages valid arm measurements before the smoothing helpers process the live values.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L697)

```ts
  const leftShoulder = world[11];
  const rightShoulder = world[12];
  const leftHip = world[23];
  const rightHip = world[24];

  let torsoLength: number | null = null;

  if (
    leftShoulder &&
    rightShoulder &&
    leftHip &&
    rightHip &&
    (leftHip.visibility ?? 1) >= MEASURE_VIS_MIN &&
    (rightHip.visibility ?? 1) >= MEASURE_VIS_MIN
  ) {
    const shoulderMid = midpoint(leftShoulder, rightShoulder);
    const hipMid = midpoint(leftHip, rightHip);
    const candidateTorso = distance(shoulderMid, hipMid);

    // Sanity checks: a torso is never shorter than half the shoulders are
    // wide, and shoulder/hip lines must be clearly separated vertically (the
    // y axis points differently in image vs world landmarks, so compare
    // magnitudes only).
    if (
      candidateTorso >= shoulderWidth * 0.4 &&
      Math.abs(hipMid.y - shoulderMid.y) >= 0.1
    ) {
      torsoLength = candidateTorso;
    }
  }

  const armLengths = [
    armLength(world[11], world[13], world[15]),
    armLength(world[12], world[14], world[16]),
  ].filter((value): value is number => value !== null);
  const sleeveLength = armLengths.length
    ? armLengths.reduce((sum, value) => sum + value, 0) / armLengths.length
    : null;

  return {shoulderWidth, torsoLength, sleeveLength};
}

```

### Filter outliers and smooth live measurements

A rolling median rejects isolated spikes and the moving average reduces jitter over time. The smoothed dimensions help place the garment once image points are mapped into the displayed video.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L739)

```ts
/**
 * Pushes a value into a bounded rolling window and returns the window's
 * median. One frame of motion blur or a limb crossing a joint cannot skew the
 * median, so it runs before the EMA as an outlier filter.
 */
export function medianWindow(window: number[], value: number, maxLen = 5): number {
  window.push(value);
  if (window.length > maxLen) window.splice(0, window.length - maxLen);
  const sorted = [...window].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Exponential moving average used to stop measurements from jittering. */
export function ema(previous: number | null, next: number, alpha = 0.15): number {
  if (previous === null || !Number.isFinite(previous)) return next;
  return previous + alpha * (next - previous);
}
```

**Code** - [fitFeedback.ts](../frontend/features/user-dashboard/AR/lib/fitFeedback.ts)

```ts
import {POSE_HOLD_MS} from "../config";
import type {ARRuntime} from "../types";
import {ema, medianWindow, type BodyMeasurements} from "./bodyFit";

/** Feeds one frame of measurements through a median pre-filter then the EMA. */
export function smoothBody(
  runtime: Pick<ARRuntime, "body" | "windows" | "lastMeasuredAt">,
  measured: BodyMeasurements | null,
  emaAlpha: number,
  now: number,
): void {
  const values = {shoulder: measured?.shoulderWidth, torso: measured?.torsoLength, sleeve: measured?.sleeveLength};
  for (const key of ["shoulder", "torso", "sleeve"] as const) {
    // Expire each measurement on its own when its landmarks disappear.
    if (now - runtime.lastMeasuredAt[key] > POSE_HOLD_MS) {
      runtime.body[key] = null;
      runtime.windows[key].length = 0;
    }
    const value = values[key];
    if (value != null && Number.isFinite(value)) {
      runtime.body[key] = ema(runtime.body[key], medianWindow(runtime.windows[key], value), emaAlpha);
      runtime.lastMeasuredAt[key] = now;
    }
  }
}
```

**Code** - [math.ts](../frontend/features/user-dashboard/AR/utils/math.ts)

```ts
/** Wraps an angle to (-pi, pi] so pose deltas take the short way round. */
export const shortestAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Fraction of the remaining gap an exponential ease closes in `dtMs` with time
 * constant `tauMs`. Frame-rate independent smoothing.
 */
export const smoothAlpha = (dtMs: number, tauMs: number) => 1 - Math.exp(-dtMs / tauMs);
```

## Landmark projection and overlay targets

### Define the displayed video rectangle

`VideoFitRect` describes the drawn image size and its offsets inside the container. The next helper calculates those values from the video and container dimensions.

**Code** - [objectFit.ts](../frontend/features/user-dashboard/AR/lib/objectFit.ts#L1)

```ts
/**
 * Object-fit aware mapping between the camera stream's intrinsic pixels and the
 * on-screen container box. Shared by the AR render loop (which maps MediaPipe
 * landmarks onto the canvas) and the calibration guides (which map dragged
 * container pixels back to the video frame), so the two can never drift apart.
 */

export type VideoFit = "cover" | "contain";

export type VideoFitRect = {
  /** placement of the drawn video inside the container, in CSS px */
  offsetX: number;
  offsetY: number;
  /** size of the drawn video, in CSS px */
  drawW: number;
  drawH: number;
  fit: VideoFit;
};

```

### Calculate the letterboxed video bounds

`computeVideoFit` fits the entire image inside the preview and centers it. `landmarkToWorld` uses those bounds to project the visible shoulder points into the scene.

**Code** - [objectFit.ts](../frontend/features/user-dashboard/AR/lib/objectFit.ts#L20)

```ts
/**
 * Letterbox fit: always show the whole camera frame (contain) so the entire
 * body stays visible in both the full-screen mobile view and the desktop modal,
 * regardless of the container's shape. Returns null until the container and the
 * stream both have real dimensions.
 */
export function computeVideoFit(
  containerW: number,
  containerH: number,
  videoW: number,
  videoH: number,
): VideoFitRect | null {
  if (!containerW || !containerH || !videoW || !videoH) return null;

  const fit: VideoFit = "contain";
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

**Code** - [anchors.ts](../frontend/features/user-dashboard/AR/utils/anchors.ts)

```ts
import type * as THREE from "three";
import type {ARVideoRect} from "../types";

/**
 * Maps a MediaPipe landmark (x, y in 0-1 of the camera stream) onto the anchor
 * plane, writing into `out` so no vectors are allocated per frame. The landmark
 * is placed through the video's on-screen (object-fit) rect, then flipped to
 * match the mirrored x and MediaPipe's downward y.
 */
export function landmarkToWorld(
  landmark: {x: number; y: number},
  camera: THREE.PerspectiveCamera,
  depth: number,
  videoRect: ARVideoRect | null,
  out: THREE.Vector3,
): THREE.Vector3 {
  let nx = landmark.x;
  let ny = landmark.y;
  if (videoRect) {
    nx = (videoRect.offsetX + landmark.x * videoRect.drawW) / videoRect.w;
    ny = (videoRect.offsetY + landmark.y * videoRect.drawH) / videoRect.h;
  }
  out.set(-(nx * 2 - 1), -(ny * 2 - 1), 0.5);
  // Trace a ray from the Three.js camera through the video point.
  out.unproject(camera);
  out.sub(camera.position).normalize();
  out.multiplyScalar((depth - camera.position.z) / out.z);
  return out.add(camera.position);
}
```

### Read visible shoulders and estimate body yaw

The tracker identifies visible image shoulders and estimates yaw from the 3D shoulders and hips. The following logic decides which estimate to trust when they disagree.

**Code** - [overlayTargets.ts](../frontend/features/user-dashboard/AR/lib/overlayTargets.ts#L1)

```ts
import {
  ANCHOR_DEPTH,
  GARMENT_Y_OFFSET,
  HIP_VIS_MIN,
  MAX_GARMENT_DISTANCE_M,
  MIN_GARMENT_DISTANCE_M,
  POSE_HOLD_MS,
  PROFILE_VIS_MIN,
  SHOULDER_VIS_MIN,
  YAW_SIGN,
} from "../config";
import type {ARRuntime} from "../types";
import {landmarkToWorld} from "../utils/anchors";
import {shortestAngle} from "../utils/math";
import {trackSleeve, type Landmark} from "./poseMath";
import {measureShoulders} from "./bodyFit";

export function updateOverlayTargets(
  runtime: ARRuntime,
  pose: Landmark[],
  worldLandmarks: Landmark[],
  now: number,
  setStatus: (message: string) => void,
): void {
  const {camera, videoRect, rig, scratch, targets, body, seeds, refs} = runtime;
  const left = visibleInFrame(pose[11], SHOULDER_VIS_MIN) ? pose[11] : null;
  const right = visibleInFrame(pose[12], SHOULDER_VIS_MIN) ? pose[12] : null;
  const visibleShoulder = left ?? right;
  const leftWorld = worldLandmarks[11];
  const rightWorld = worldLandmarks[12];
  const shoulderYaw = estimateYaw(leftWorld, rightWorld, SHOULDER_VIS_MIN);
  const hipYaw = estimateYaw(worldLandmarks[23], worldLandmarks[24], HIP_VIS_MIN);

```

### Resolve torso rotation and record a calibration sample

Shoulder yaw leads when reliable, with the hips available as a fallback. The tracker also records roll and a shoulder sample before placing the garment anchor.

**Code** - [overlayTargets.ts](../frontend/features/user-dashboard/AR/lib/overlayTargets.ts#L34)

```ts
  // Prefer the chest when the wearer twists at the waist. Hips can carry the turn at profile.
  let yaw = shoulderYaw ?? hipYaw;
  if (shoulderYaw !== null && hipYaw !== null) {
    const hipDelta = shortestAngle(hipYaw - shoulderYaw);
    if (Math.abs(hipDelta) < Math.PI / 4) yaw = shoulderYaw + hipDelta * 0.25;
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
    targets.roll = Math.atan2(leftWorld.y - rightWorld.y,
      Math.hypot(leftWorld.x - rightWorld.x, leftWorld.z - rightWorld.z));
  }

  const cosYaw = Math.abs(Math.cos(targets.yaw));
  refs.calibrationSample.current = {
    capturedAt: now,
    shoulderM: measureShoulders(worldLandmarks),
    shoulderFrac: left && right ? Math.abs(left.x - right.x) : null,
    cosYaw: shoulderYaw === null ? 0 : Math.abs(Math.cos(shoulderYaw)),
  };

```

### Place or recover the shoulder anchor

Two visible shoulders give a direct midpoint. If one disappears briefly, the tracker uses body width and the last depth to recover the center before checking whether tracking can continue.

**Code** - [overlayTargets.ts](../frontend/features/user-dashboard/AR/lib/overlayTargets.ts#L69)

```ts
  if (targets.lastOrientationAt === null || now - targets.lastOrientationAt > POSE_HOLD_MS) {
    targets.hasShoulderAnchor = false;
  } else if (left && right) {
    landmarkToWorld(left, camera, ANCHOR_DEPTH, videoRect, scratch.leftShoulderWorld);
    landmarkToWorld(right, camera, ANCHOR_DEPTH, videoRect, scratch.rightShoulderWorld);
    const distance = estimateDistance(runtime, pose, cosYaw);
    targets.shoulderAnchor.addVectors(scratch.leftShoulderWorld, scratch.rightShoulderWorld)
      .multiplyScalar(0.5);
    placeAtDistance(runtime, distance);
    targets.lastAnchorAt = now;
    targets.hasShoulderAnchor = true;
  } else if (visibleShoulder && body.shoulder && targets.hasShoulderAnchor) {
    // Recover the center from the visible joint using the wearer's span and last reliable depth.
    const halfSpan = body.shoulder * refs.calibrationFactor.current * (left ? -0.5 : 0.5);
    const horizontalSpan = halfSpan * Math.cos(targets.roll);
    scratch.shoulderOffset.set(
      horizontalSpan * Math.cos(targets.yaw),
      halfSpan * Math.sin(targets.roll),
      horizontalSpan * Math.sin(targets.yaw * YAW_SIGN),
    );
    const distance = camera.position.z - targets.shoulderAnchor.z;
    landmarkToWorld(visibleShoulder, camera, ANCHOR_DEPTH, videoRect, targets.shoulderAnchor);
    placeAtDistance(runtime, distance - scratch.shoulderOffset.z);
    targets.shoulderAnchor.sub(scratch.shoulderOffset);
    targets.lastAnchorAt = now;
  } else if (targets.lastAnchorAt === null || now - targets.lastAnchorAt > POSE_HOLD_MS) {
    targets.hasShoulderAnchor = false;
  }

```

### Reset lost tracking and update sleeve targets

A lost anchor clears the render seeds and disables sleeve targets. With a valid anchor, visible arm landmarks update the sleeves using the landmark checks defined below.

**Code** - [overlayTargets.ts](../frontend/features/user-dashboard/AR/lib/overlayTargets.ts#L98)

```ts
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

```

### Validate landmarks and project onto the camera ray

These helpers reject off-frame or unstable landmarks and move an anchor along its camera ray. The distance calculation below supplies the target depth.

**Code** - [overlayTargets.ts](../frontend/features/user-dashboard/AR/lib/overlayTargets.ts#L115)

```ts
function isVisible(landmark: Landmark | undefined, minimum: number): landmark is Landmark {
  return Boolean(landmark && (landmark.visibility ?? 0) >= minimum);
}

function visibleInFrame(landmark: Landmark | undefined, minimum: number): landmark is Landmark {
  return isVisible(landmark, minimum) && landmark.x >= 0 && landmark.x <= 1 &&
    landmark.y >= 0 && landmark.y <= 1;
}

function estimateYaw(left: Landmark | undefined, right: Landmark | undefined, minimum: number): number | null {
  if (!isVisible(left, minimum) || !isVisible(right, minimum)) return null;
  const dx = left.x - right.x;
  const dz = left.z - right.z;
  // A collapsed axis gives an unstable direction when one joint is hidden.
  return Math.hypot(dx, dz) >= 0.1 ? YAW_SIGN * Math.atan2(dz, dx) : null;
}

function placeAtDistance({camera, targets}: ARRuntime, distance: number): void {
  const referenceDistance = camera.position.z - ANCHOR_DEPTH;
  targets.shoulderAnchor.sub(camera.position).multiplyScalar(distance / referenceDistance).add(camera.position);
  targets.shoulderAnchor.y += GARMENT_Y_OFFSET;
}

```

### Estimate garment distance from the body span

The tracker compares a calibrated body span with its projected span to estimate depth. These tracking results can be inspected in the optional debug canvas.

**Code** - [overlayTargets.ts](../frontend/features/user-dashboard/AR/lib/overlayTargets.ts#L138)

```ts
function estimateDistance(runtime: ARRuntime, pose: Landmark[], cosYaw: number): number {
  const {camera, videoRect, scratch, body, refs, targets} = runtime;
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

  // Use camera distance to match apparent size while preserving model scale.
  const distance = referenceDistance * measuredSpan * refs.calibrationFactor.current / projectedSpan;
  if (!Number.isFinite(distance) || distance <= 0) {
    return targets.hasShoulderAnchor ? camera.position.z - targets.shoulderAnchor.z : referenceDistance;
  }
  return Math.min(MAX_GARMENT_DISTANCE_M, Math.max(MIN_GARMENT_DISTANCE_M, distance));
}
```

### Size and clear the debug canvas

The debug canvas matches the on-screen size and pixel ratio, then clears the previous overlay. With a valid video rectangle and pose, it can draw the new landmarks.

**Code** - [poseDebug.ts](../frontend/features/user-dashboard/AR/lib/poseDebug.ts#L1)

```ts
import {DrawingUtils, PoseLandmarker} from "@mediapipe/tasks-vision";
import {BONE_DEBUG_COLOR, POSE_DEBUG_COLOR, SHOW_ALIGNMENT_DEBUG} from "../config";
import type {ARVideoRect} from "../types";
import {adjustedSleeveIn, M_TO_IN} from "./bodyFit";

type Landmark = {x: number; y: number; z?: number; visibility?: number};

export type PoseDebugReadout = {
  shoulderM: number | null;
  torsoM: number | null;
  sleeveM: number | null;
};

const PAD = 10;

const inches = (metres: number | null, convert = (m: number) => m * M_TO_IN) =>
  metres === null || !Number.isFinite(metres) ? "awaiting view" : `${convert(metres).toFixed(1)} in`;

/** Draws MediaPipe landmarks/connectors plus the live body readout on a 2D canvas. */
export function drawPoseDebug(
  canvas: HTMLCanvasElement,
  videoRect: ARVideoRect | null,
  landmarks: Landmark[],
  readout: PoseDebugReadout,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (!cssW || !cssH) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bufferW = Math.round(cssW * dpr);
  const bufferH = Math.round(cssH * dpr);
  if (canvas.width !== bufferW || canvas.height !== bufferH) {
    canvas.width = bufferW;
    canvas.height = bufferH;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, bufferW, bufferH);
  if (!videoRect || landmarks.length === 0) return;

```

### Draw pose landmarks and connections

The debug drawing maps the pose through the same displayed video rectangle as the garment. The measurement panel below adds the current shoulder, torso, and sleeve readings.

**Code** - [poseDebug.ts](../frontend/features/user-dashboard/AR/lib/poseDebug.ts#L45)

```ts
  if (SHOW_ALIGNMENT_DEBUG) {
    const mapped = landmarks.map((point) => ({
      x: 1 - (videoRect.offsetX + point.x * videoRect.drawW) / videoRect.w,
      y: (videoRect.offsetY + point.y * videoRect.drawH) / videoRect.h,
      z: point.z ?? 0,
      visibility: point.visibility ?? 1,
    }));
    const drawing = new DrawingUtils(ctx);
    drawing.drawConnectors(mapped, PoseLandmarker.POSE_CONNECTIONS, {
      color: POSE_DEBUG_COLOR,
      lineWidth: dpr,
    });
    drawing.drawLandmarks(mapped, {
      color: POSE_DEBUG_COLOR,
      fillColor: "transparent",
      lineWidth: 1.5 * dpr,
      radius: 5 * dpr,
    });
  }

```

### Draw the live measurement readout

The panel displays the live measurement values as a diagnostic. Step 4 takes the pose targets from this tracker and applies them to the garment mesh.

**Code** - [poseDebug.ts](../frontend/features/user-dashboard/AR/lib/poseDebug.ts#L65)

```ts
  const lines = [
    {label: `Shoulder width · ${inches(readout.shoulderM)}`, color: "#ffffff"},
    {label: `Torso length · ${inches(readout.torsoM)}`, color: "#ffffff"},
    {label: `Sleeve length · ${inches(readout.sleeveM, adjustedSleeveIn)}`, color: "#ffffff"},
  ];
  if (SHOW_ALIGNMENT_DEBUG) {
    lines.push({label: "MediaPipe landmarks", color: POSE_DEBUG_COLOR});
    lines.push({label: "Model bones", color: BONE_DEBUG_COLOR});
  }

  const fontSize = 14 * dpr;
  ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
  const lineHeight = fontSize * 1.4;
  const panelW = Math.max(...lines.map(({label}) => ctx.measureText(label).width)) + PAD * 2 * dpr;
  const panelH = lines.length * lineHeight + PAD * 2 * dpr;
  const panelX = bufferW - panelW - PAD * dpr;
  const panelY = PAD * dpr + 48 * dpr;

  ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
  ctx.beginPath();
  ctx.roundRect(panelX, panelY, panelW, panelH, 8 * dpr);
  ctx.fill();

  ctx.textBaseline = "top";
  lines.forEach(({label, color}, index) => {
    ctx.fillStyle = color;
    ctx.fillText(label, panelX + PAD * dpr, panelY + PAD * dpr + index * lineHeight);
  });
}
```

[Next](4-load-and-render-garment.md)
