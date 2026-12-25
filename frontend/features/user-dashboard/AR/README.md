# AR Virtual Try-On

> See the [storefront AR developer guide](../../../../docs/ar-virtual-try-on-guide.md) for the current workflow. Use the [portable AR feature guide](../../../../ar-try-on-implementation/1-prepare-garment-and-inventory.md) to add try-on to an existing React project.

`ARRoot` selects the viewport layout below `64rem` and passes that choice to `MeasurementCapture`. The mobile editor keeps the frozen frame visible while users open the marking instructions and holds the card magnifier at the top left during a drag. The calibration and capture sections below describe an earlier workflow. [Storefront dialog source](ARRoot.tsx) · [Frozen-frame editor source](components/MeasurementCapture.tsx)

This feature overlays a 3D garment on the shopper's webcam feed and tells them
whether a chosen size fits. It runs entirely in the browser: Three.js renders the
garment, MediaPipe Pose estimates the body, and a small amount of math maps one
onto the other.

If you are new to this folder, read in this order:

1. `index.tsx` and `ARRoot.tsx` (public surface + what is rendered)
2. `types.ts` (the vocabulary)
3. `runtime.ts` (the shared state object)
4. `hooks/` (the three lifecycles)
5. `lib/` (pure logic)
6. `components/` (UI only)

---

## 1. Big picture

```text
                        webcam (react-webcam)
                                 |
             +-------------------+--------------------+
             |                                        |
      usePoseTracking                         useRenderer (Three.js)
   (MediaPipe, ~30 Hz)                      (requestAnimationFrame, 60 Hz)
             |                                        |
     measureBody() -> smoothBody()                    |
     updateOverlayTargets() -----> runtime -----> animate(): ease toward targets
             |                        |               and render scene
      steady capture on request      |
             |                       +--- useGarmentModel: GLTF + bones
      accepted capture -> fit                    (loads once per modelUrl)
```

Two loops run independently:

- **Detection loop** (fast enough to track, throttled to ~30 Hz): reads the pose,
  writes *desired* values into `runtime.targets`.
- **Render loop** (display rate): eases the garment toward those targets. It never
  waits for inference, so the model stays smooth even when detection is slow.

React is only used for UI state (status text, fit chip, toast, size buttons).
The frame-by-frame values never go through React state on purpose.

---

## 2. Folder map

| Path | Responsibility |
| --- | --- |
| `index.tsx` | Public entrypoint. Exports `AR`, `ARProps`, `GarmentMeasurements`. Import from `@/features/user-dashboard/AR`, not deep paths. |
| `ARRoot.tsx` | Wires state + hooks, renders the layout (webcam, canvas host, HUD). No math. |
| `config.ts` | All tuning numbers. Start here before changing behaviour. |
| `types.ts` | Shared types. The `ARRuntime` bag and the easing vocabulary live here. |
| `runtime.ts` | `createRuntime()` builds the mutable object shared by all hooks. |
| `hooks/useARTracking.ts` | Composes the three lifecycle hooks and mirrors props into `runtime.refs`. |
| `hooks/useRenderer.ts` | Creates the WebGL renderer, handles resize/DPR, runs the render loop. |
| `hooks/useGarmentModel.ts` | Loads the GLB, binds the rig, adds/removes it from the scene. |
| `hooks/usePoseTracking.ts` | Starts MediaPipe, runs detection, feeds measurements + targets. |
| `hooks/useCalibration.ts` | ID-card calibration UI state, countdown, sampling, persistence. |
| `lib/modelRig.ts` | Finds garment bones, captures the sleeve rest pose, sets up lights. |
| `lib/overlayTargets.ts` | Estimates garment position, camera distance, and torso angles. |
| `lib/poseMath.ts` | Turns tracked 3D arm directions into sleeve bone rotations. |
| `lib/bodyFit.ts` | Body measurements, size chart, fit verdict. Pure functions, inches at boundaries. |
| `lib/fitFeedback.ts` | Smooths live pose measurements for garment tracking. |
| `lib/calibration.ts` | Reference-object math + localStorage. No React/Three. |
| `lib/objectFit.ts` | Maps the camera stream's `contain` box to on-screen pixels. |
| `utils/anchors.ts` | Landmark -> 3D anchor plane. |
| `utils/math.ts` | `shortestAngle`, `smoothAlpha`. |
| `components/` | Presentational only: `WebCam`, `Hud` (chip/toast/size), `CalibrationPanel`, `tones`. |

---

## 3. The shared runtime (most important concept)

`createRuntime()` returns one object that every hook reads and writes **by
reference**. It is mutable on purpose: touching React state every frame would
re-render the tree 30-60 times a second.

```ts
type ARRuntime = {
  scene, camera, clock;      // Three.js world
  rig;                       // loaded garment + bones + measurements
  videoRect;                 // where the camera image sits on screen
  targets;                   // DESIRED values written by pose tracking
  applied;                   // SMOOTHED values the render loop applies
  seeds;                     // "snap on next frame" flags
  body;                      // smoothed measurements for pose tracking
  windows;                   // median pre-filter buffers
  refs;                      // calibration and waist capture
  scratch;                   // reused Vector3s (no per-frame allocation)
  updateVideoRect;           // assigned by the renderer, used by pose tracking
};
```

Understand these five groups and the rest of the folder is easy:

| Field | Meaning | Who writes | Who reads |
| --- | --- | --- | --- |
| `targets` | Where the garment *should* be this instant. | `lib/overlayTargets.ts` | `useRenderer` loop |
| `applied` | Where it *currently* is, after easing. | `useRenderer` loop | `overlayTargets` (yaw foreshortening) |
| `seeds` | One-shot "snap instead of ease" switches. | both loops | both loops |
| `refs` | Latest React props, mirrored so loops see them without re-subscribing. | `useARTracking` effects | pose/fit code |
| `scratch` | Preallocated vectors. Reuse, never keep a reference past the call. | both loops | both loops |

Why `seeds`? When tracking is (re)acquired or the window is resized, easing from
an old position looks like the garment flies in. Clearing a seed makes the next
frame copy the target directly.

> The two `eslint-disable react-hooks/*` lines exist because this bag is
> intentionally mutable. Do not "fix" them by moving the runtime into
> `useState`; that re-renders on every pose frame.

---

## 4. Lifecycle, in order

1. `ARRoot` mounts and calls `useARTracking`.
2. `useARTracking` lazily creates the runtime once and mirrors props into
   `runtime.refs` (picked size, offered sizes, real measurements, calibration).
3. `useRenderer` creates the `WebGLRenderer`, pins the canvas CSS box, starts the
   render loop and wires resize / orientation / DPR listeners.
4. `useGarmentModel` loads the GLB, resets its transform, calls `bindModelRig`
   (bones, shoulder width, height, arm rest), then adds it to the scene.
5. `usePoseTracking` loads MediaPipe (GPU, falling back to CPU), then starts a
   `requestAnimationFrame` loop that detects at ~30 Hz.
6. Each detection:
   - `measureBody` (metres) -> `smoothBody` (median window + EMA)
   - A pending body capture collects steady frames for review.
   - `updateOverlayTargets` -> `runtime.targets`
7. Each animation frame: ease `targets` -> `applied` on the model and render.

Until the model is loaded `runtime.rig.shirt` is `null`, and the render loop
simply skips the garment. The rest of the pipeline is already running.

---

## 5. Coordinates and the DPI gotcha

- MediaPipe landmarks are normalized `0..1` of the camera frame, `y` pointing
  down. The webcam is mirrored, so `x` is flipped when mapping.
- `computeVideoFit` implements CSS `object-fit: contain` (letterbox). The whole
  camera frame is always visible, which keeps the full body in view on both the
  mobile full-screen view and the desktop 16:9 modal.
- `landmarkToWorld` first maps a normalized point through that letterbox rect,
  flips x/y, unprojects through the camera at `ANCHOR_DEPTH` (1.5 world units).
- Model units are metres. The garment keeps its exported dimensions.
- A `<canvas>` is a replaced element: if you only set the drawing-buffer size,
  the browser uses that pixel size as its CSS size. At `devicePixelRatio != 1`
  the overlay then drifts from the video. `useRenderer` therefore pins CSS
  `width/height/inset` to the container and only lets the buffer scale with DPR.
- DPR can change without a `resize` event (monitor switch, browser zoom), so the
  renderer also watches `matchMedia("(resolution: Xdppx)")`.

---

## 6. What the pose loop computes

`lib/overlayTargets.ts` writes these targets:

| Target | How |
| --- | --- |
| **Distance** | Compare the on-screen shoulder or torso span with the calibrated body estimate. Move the garment closer or farther from the camera without scaling it. |
| **Yaw** | 3D angle between the world-space shoulder line and the camera. `YAW_SIGN` flips direction if the garment turns the wrong way. |
| **Roll** | Shoulder tilt, measured in 3D so it stays stable side-on. |
| **Arms** | Aim the sleeve bones using the tracked shoulder-to-elbow and elbow-to-wrist directions in 3D. Hidden limbs hold their last reliable pose. |
| **Position** | Place the shoulder midpoint along the camera ray at the estimated distance. The renderer smooths that point and aligns the garment after applying bone rotations. |

Visibility gates (`SHOULDER_VIS_MIN`, `HIP_VIS_MIN`, `LIMB_VIS_MIN`) keep noisy
frames from moving the garment; the last good targets stay applied.

The render loop then eases each value with `smoothAlpha(dt, tau)` and snaps on
the first frame / after a `seed` reset.

---

## 7. Calibration (ID card)

MediaPipe's absolute scale is inferred from an assumed field of view and an
average-human prior, so it can be off by a lot. To correct it we need one known
length in the same image:

1. The user holds a landscape ID card (CR80, 85.6 mm long edge) flat **against
   their chest** at shoulder height, facing the camera.
2. The on-screen guide is drawn as a fraction of the camera frame's width
   (`ID_CARD_FRAME_FRACTION`, widened to `ID_CARD_FRAME_FRACTION_MOBILE` on
   portrait/mobile screens), with the card's aspect ratio.
3. After `I'm ready`, a 5-second countdown runs, followed by a sample of distinct
   front-facing frames. Unstable or insufficient readings prompt another capture.
4. `computeCalibration` uses:
   `trueShoulderM = referenceM * shoulderFrac / refFrac`
   then `factor = trueShoulderM / mediapipeShoulderM`.
5. The percentage shown is the factor times 100. A 100% scale means the initial
   estimate already agrees with the reference. The shoulder width and factor are saved
   for the signed-in account and camera. Unidentified cameras use session-only calibration. A factor
   outside the plausible band still applies but the panel warns the user.
6. Body capture uses the card-based shoulder width and scales the steady torso and
   sleeve estimates by their proportions to the shoulders. The garment's camera
   distance uses the original factor. Use "Reset" before fitting a different wearer.

Calibration opens on a first visit and when an older record contains only a factor.

---

## 8. Fit verdict pipeline

```text
ID-card calibration (saved for this account and camera, or completed now)
  -> Measure body: collect steady shoulder, torso and sleeve readings
  -> Review calibrated measurements, including an optional waist reading
  -> Start try-on: accept the snapshot and reveal the garment
  -> evaluateFit(snapshot, selected size) -> fit chips and warning
```

- Sizing is judged in **inches**; conversion happens at the inch boundary in
  `bideltoidFromJoint` and `evaluateFit`.
- Each criterion gets its own chip for shoulder, waist, sleeve length, and outfit length.
  A garment within `FIT_TOLERANCE_IN` (2 in) of the body measurement still counts
  as a fit.
- Long-cut categories (`LONG_CUT_CATEGORIES` in `lib/bodyFit.ts`: gowns,
  dresses, Filipiniana) use shoulder and waist fit.
- Completing or restoring camera calibration opens the body measurement prompt.
  Customers can enter their waist circumference from a tape in inches before
  starting capture. Leaving it blank makes the waist fit unknown for that try-on.
- Size selection uses the active variant's recorded garment measurements. When a
  waist measurement is available, the closest-size comparison prefers a garment
  with room at the waist. A customer can select any offered size to check it.
- The **Fit warning** dropdown chooses which criterion's detailed warning
  message is shown. All available chips remain visible.
- Sleeve length is the tracked shoulder-to-wrist path plus a 4-inch readjustment
  (`SLEEVE_LENGTH_ADJUSTMENT_IN`) before comparing against the outfit's
  `sleeveLength` measurement.
- Real per-size garment measurements take priority over the generic size chart;
  missing shoulder data falls back to the chart and is marked `estimated`.
  Missing sleeve/length data shows a neutral `No data` chip.
- Moving in the camera view updates garment tracking. Selecting a different size compares it with the same accepted measurements. Retaking the capture or resetting calibration returns to setup.
- Real-world accuracy needs paired tape and camera measurements. Compare shoulder,
  sleeve and waist errors separately, including repeat scans across cameras, body
  shapes and clothing. The existing shoulder and sleeve allowances need separate
  validation against the shop's measurement conventions.

---

## 9. Model requirements

- A `.glb` with a skeleton. Bone names are normalized (lowercase, non-alphanumerics
  stripped), so `arm.l` and `arml` both match.
- Recognized bones: upper arms (`arml`/`armr`, `upperarml`/`upperarmr`), forearms
  (`forearml`/`forearmr`, `lowerarml`/`lowerarmr`), shoulders (`shoulderl`/
  `shoulderr`), and a root/spine (`rootjoint`, `spine3`, `neutralbone`).
- If no root and no full arm rig are found, the mesh is rendered as a static
  overlay and a console warning is logged.
- Export the garment at its measured size, with 1 unit = 1 metre. The forearm bones point along local +Y.
- Selecting a size checks the measurements for that size. The mesh still represents the size authored in Blender.

---

## 10. Tuning

Everything numeric lives in `config.ts` unless noted.

| Goal | Change |
| --- | --- |
| Snappier / smoother garment | `*_TAU_MS` (smaller = snappier) |
| Garment placement | `GARMENT_Y_OFFSET`, `MIN_GARMENT_DISTANCE_M`, `MAX_GARMENT_DISTANCE_M` |
| Turn direction | `YAW_SIGN` |
| Detection rate | `DETECT_INTERVAL_MS` |
| Trust thresholds | `SHOULDER_VIS_MIN`, `HIP_VIS_MIN`, `LIMB_VIS_MIN` |
| Calibration guide size | `ID_CARD_FRAME_FRACTION`, `ID_CARD_ASPECT` |
| Fit tolerance / chart | `FIT_TOLERANCE_IN`, `SIZE_CHART`, `SIZE_MIDPOINT`, `SIZE_HYSTERESIS` in `lib/bodyFit.ts` |
| Shoulder seam adjustment | `SHOULDER_JOINT_TO_BIDELTOID_IN` in `lib/bodyFit.ts` |
| Sleeve length adjustment | `SLEEVE_LENGTH_ADJUSTMENT_IN` in `lib/bodyFit.ts` |
| Fit copy / UI | `lib/bodyFit.ts` (toasts) and `components/` |

---

## 11. Debugging

- Console tags: `[fit]` (accepted verdict) and `[pose]` (GPU/CPU delegate).
- No garment? Check the model URL and that the mesh was
  exported with an armature.
- Garment offset from the body? Check `computeVideoFit` output and the canvas
  CSS box first, then calibration.
- Fit chip never appears? Check that the outfit has a `shoulder` measurement for
  at least one size (the page filters AR sizes on this).
- `ENABLE_IDLE_TEST = true` drives the bones with a sine wave, useful to confirm
  rendering/rigging without a camera pose.
- The MediaPipe WASM loads from a CDN and the model from
  `public/models/pose_landmarker_full.task`; camera access needs `localhost` or
  HTTPS.

---

## 12. Glossary

- **Landmark**: one MediaPipe body point (shoulders are 11/12, hips 23/24,
  elbows 13/14, wrists 15/16).
- **Bideltoid width**: seam-to-seam shoulder width. MediaPipe gives joint-to-joint,
  so `SHOULDER_JOINT_TO_BIDELTOID_IN` bridges the difference.
- **Target / applied / seed**: desired value / eased current value / snap flag.
- **Anchor depth**: the fixed world plane the garment is projected onto.
- **Object-fit rect**: where the `contain`-fitted video is drawn inside its box.
- **Calibration factor**: multiplier that corrects MediaPipe's metric scale; `1`
  means uncalibrated.
