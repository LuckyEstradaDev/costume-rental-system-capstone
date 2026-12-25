# 2. Track body landmarks

[Previous](1-prepare-garment-and-inventory.md)

Process only new video frames. The tracker writes current body and overlay targets into the shared runtime, and answers a pending frame request in step 4.

### config.js — Sets tracking thresholds and smoothing values

**Code** - `features/try-on/config.js`

```js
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
/** Diagnostic: drive the bones with a sine idle animation instead of the tracker. */
export const ENABLE_IDLE_TEST = false;
/** Show the 3D garment in the AR scene. */
export const SHOW_GARMENT = true;
/** Show tracked landmarks and garment bones over the try-on preview. */
/** Vertical nudge (world units) for the garment; positive lifts it. */
export const GARMENT_Y_OFFSET = 0;
/** Pose inference runs at most ~30 times a second. */
export const DETECT_INTERVAL_MS = 1000 / 30;
```

### types.js — Defines the shared pose, rig, and runtime types

**Code** - `features/try-on/types.js`

```js

```

### lib/bodyFit.js — Estimates live body dimensions from landmarks

**Code** - `features/try-on/lib/bodyFit.js`

```js
const MEASURE_VIS_MIN = 0.6;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const midpoint = (a, b) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: (a.z + b.z) / 2,
});
/** One arm's shoulder -> elbow -> wrist length, or null when a joint is hidden. */
function armLength(shoulder, elbow, wrist) {
    if (!shoulder || !elbow || !wrist)
        return null;
    if ((shoulder.visibility ?? 1) < MEASURE_VIS_MIN ||
        (elbow.visibility ?? 1) < MEASURE_VIS_MIN ||
        (wrist.visibility ?? 1) < MEASURE_VIS_MIN) {
        return null;
    }
    const length = distance(shoulder, elbow) + distance(elbow, wrist);
    return length >= 0.2 && length <= 1.2 ? length : null;
}
/**
 * Shoulder width alone — enough for the size estimate. Rejects joints the
 * tracker is not confident about (occluded or off-frame shoulders).
 */
export function measureShoulders(world) {
    if (!world)
        return null;
    const leftShoulder = world[11];
    const rightShoulder = world[12];
    if (!leftShoulder || !rightShoulder)
        return null;
    if ((leftShoulder.visibility ?? 1) < MEASURE_VIS_MIN ||
        (rightShoulder.visibility ?? 1) < MEASURE_VIS_MIN) {
        return null;
    }
    const shoulderWidth = distance(leftShoulder, rightShoulder);
    // Reject a collapsed joint pair without imposing an adult shoulder-size range.
    if (!Number.isFinite(shoulderWidth) || shoulderWidth < 0.05)
        return null;
    return shoulderWidth;
}
/**
 * Full body dimensions. Always returns the shoulder width when it is usable;
 * the torso entry is `null` while the hips are out of frame or the tracker is
 * not confident about them, so a cropped upper body still yields a size
 * estimate.
 */
export function measureBody(world, image) {
    if (image && world) {
        world = world.map((point, index) => {
            const pixel = image[index];
            const inFrame = pixel && pixel.x >= 0 && pixel.x <= 1 && pixel.y >= 0 && pixel.y <= 1;
            return inFrame && (pixel.visibility ?? 0) >= MEASURE_VIS_MIN ? point : { ...point, visibility: 0 };
        });
    }
    const shoulderWidth = measureShoulders(world);
    if (shoulderWidth === null || !world)
        return null;
    const leftShoulder = world[11];
    const rightShoulder = world[12];
    const leftHip = world[23];
    const rightHip = world[24];
    let torsoLength = null;
    if (leftShoulder &&
        rightShoulder &&
        leftHip &&
        rightHip &&
        (leftHip.visibility ?? 1) >= MEASURE_VIS_MIN &&
        (rightHip.visibility ?? 1) >= MEASURE_VIS_MIN) {
        const shoulderMid = midpoint(leftShoulder, rightShoulder);
        const hipMid = midpoint(leftHip, rightHip);
        const candidateTorso = distance(shoulderMid, hipMid);
        // Sanity checks: a torso is never shorter than half the shoulders are
        // wide, and shoulder/hip lines must be clearly separated vertically (the
        // y axis points differently in image vs world landmarks, so compare
        // magnitudes only).
        if (candidateTorso >= shoulderWidth * 0.4 &&
            Math.abs(hipMid.y - shoulderMid.y) >= 0.1) {
            torsoLength = candidateTorso;
        }
    }
    const armLengths = [
        armLength(world[11], world[13], world[15]),
        armLength(world[12], world[14], world[16]),
    ].filter((value) => value !== null);
    const sleeveLength = armLengths.length
        ? armLengths.reduce((sum, value) => sum + value, 0) / armLengths.length
        : null;
    return { shoulderWidth, torsoLength, sleeveLength };
}
/**
 * Pushes a value into a bounded rolling window and returns the window's
 * median. One frame of motion blur or a limb crossing a joint cannot skew the
 * median, so it runs before the EMA as an outlier filter.
 */
export function medianWindow(window, value, maxLen = 5) {
    window.push(value);
    if (window.length > maxLen)
        window.splice(0, window.length - maxLen);
    const sorted = [...window].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
/** Exponential moving average used to stop measurements from jittering. */
export function ema(previous, next, alpha = 0.15) {
    if (previous === null || !Number.isFinite(previous))
        return next;
    return previous + alpha * (next - previous);
}
```

### lib/fitFeedback.js — Smooths live measurement changes

**Code** - `features/try-on/lib/fitFeedback.js`

```js
import { POSE_HOLD_MS } from "../config";
import { ema, medianWindow } from "./bodyFit";
/** Feeds one frame of measurements through a median pre-filter then the EMA. */
export function smoothBody(runtime, measured, emaAlpha, now) {
    const values = { shoulder: measured?.shoulderWidth, torso: measured?.torsoLength, sleeve: measured?.sleeveLength };
    for (const key of ["shoulder", "torso", "sleeve"]) {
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

### utils/math.js — Provides angle and smoothing helpers

**Code** - `features/try-on/utils/math.js`

```js
/** Wraps an angle to (-pi, pi] so pose deltas take the short way round. */
export const shortestAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * Fraction of the remaining gap an exponential ease closes in `dtMs` with time
 * constant `tauMs`. Frame-rate independent smoothing.
 */
export const smoothAlpha = (dtMs, tauMs) => 1 - Math.exp(-dtMs / tauMs);
```

### hooks/usePoseTracking.js — Runs MediaPipe and handles snapshot requests

**Code** - `features/try-on/hooks/usePoseTracking.js`

```js
import { useEffect } from "react";
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { DETECT_INTERVAL_MS, MEASURE_TAU_MS, POSE_HOLD_MS } from "../config";
import { measureBody } from "../lib/bodyFit";
import { smoothBody } from "../lib/fitFeedback";
import { updateOverlayTargets } from "../lib/overlayTargets";
import { freezeMeasurementFrame } from "../lib/measurementFrame";
import { smoothAlpha } from "../utils/math";
/**
 * Runs MediaPipe pose detection and feeds the results into the shared runtime:
 * smoothed body measurements (for fit) and overlay targets (for rendering).
 * Inference is throttled to ~30 Hz; the render loop runs independently.
 */
export function usePoseTracking(runtime, webcamRef, setStatus, frameRequest) {
    useEffect(() => {
        let poseLandmarker = null;
        let animationFrameId = 0;
        let isMounted = true;
        let lastDetectAt = 0;
        let lastProcessedAt = 0;
        let lastVideoTime = -1;
        function losePose(now) {
            smoothBody(runtime, null, 1, now);
            updateOverlayTargets(runtime, [], [], now, setStatus);
        }
        const setup = async () => {
            try {
                setStatus("Loading pose model...");
                const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
                const createLandmarker = (delegate) => PoseLandmarker.createFromOptions(vision, {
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
                }
                catch (gpuError) {
                    console.warn("[pose] GPU delegate unavailable, using CPU", gpuError);
                    poseLandmarker = await createLandmarker("CPU");
                }
                if (!isMounted) {
                    poseLandmarker.close();
                    return;
                }
                setStatus("Tracking body pose...");
            }
            catch (error) {
                console.error("Pose setup failed", error);
                setStatus("Pose setup failed. Please refresh and allow camera access.");
                return;
            }
            const predict = () => {
                if (!isMounted || !poseLandmarker)
                    return;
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
                        frameRequest.current = null;
                        request(measured ? freezeMeasurementFrame(video, pose, measured.shoulderWidth) : null);
                    }
                    smoothBody(runtime, measured, emaAlpha, now);
                    updateOverlayTargets(runtime, result.landmarks[0], worldLandmarks, now, setStatus);
                });
                animationFrameId = requestAnimationFrame(predict);
            };
            predict();
        };
        void setup();
        return () => {
            isMounted = false;
            cancelAnimationFrame(animationFrameId);
            poseLandmarker?.close();
        };
    }, [runtime, webcamRef, setStatus, frameRequest]);
}
```

[Next](3-track-pose-and-project-landmarks.md)
