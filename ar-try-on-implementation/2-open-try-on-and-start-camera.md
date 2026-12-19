# 2. Storefront entry point, camera, and runtime

[Previous](1-prepare-garment-and-inventory.md)

## Outfit eligibility and mounting

**Code** - [outfitAr.ts](../frontend/features/user-dashboard/browse-tab/utils/outfitAr.ts)

```ts
import type {IOutfit, Variant} from "@/features/admin-dashboard/inventory-tab/types/IOutfit";
import type {GarmentMeasurements} from "@/features/user-dashboard/AR";

export function getOutfitArFit(outfit: IOutfit, selectedVariant?: Variant) {
  const arModelUrl =
    typeof outfit.modelURL === "string" ? outfit.modelURL.trim() : "";
  const sizeMeasurements: Record<string, GarmentMeasurements> = {};
  if (arModelUrl && Array.isArray(outfit.variants)) {
    for (const variant of selectedVariant ? [selectedVariant] : outfit.variants) {
      for (const size of variant.sizes ?? []) {
        if (!size.size || Object.hasOwn(sizeMeasurements, size.size) || !size.measurements) continue;

        const {chest, bust, shoulder, waist, sleeveLength, outfitLength} = size.measurements;
        const measurements = {chest, bust, shoulder, waist, sleeveLength, outfitLength};
        // Either a positive shoulder or waist measurement qualifies this size.
        if ([shoulder, waist].some((value) => typeof value === "number" && Number.isFinite(value) && value > 0)) {
          sizeMeasurements[size.size] = measurements;
        }
      }
    }
  }

  const arSizes = Object.keys(sizeMeasurements);
  return {arModelUrl, arSizes, sizeMeasurements, canTryInAR: arSizes.length > 0};
}
```

**Code** - [page.tsx excerpt](../frontend/app/%28protected%29/dashboard/browse/%5Bslug%5D/page.tsx#L45)

```tsx
import {AR} from "@/features/user-dashboard/AR";
import {getOutfitArFit} from "@/features/user-dashboard/browse-tab/utils/outfitAr";
```

**Code** - [page.tsx excerpt](../frontend/app/%28protected%29/dashboard/browse/%5Bslug%5D/page.tsx#L61)

```tsx
function findDefaultVariant(variants: Variant[]) {
  return (
    variants.find((variant) =>
      (variant.sizes ?? []).some((size) => (size.stock ?? 0) > 0),
    ) ?? variants[0]
  );
}
```

**Code** - [page.tsx excerpt](../frontend/app/%28protected%29/dashboard/browse/%5Bslug%5D/page.tsx#L225)

```tsx
  const [selectedVariant, setSelectedVariant] = useState<Variant>();
  const [loading, setLoading] = useState(false);
  const [isARDisplayed, setARDisplay] = useState(false);
```

**Code** - [page.tsx excerpt](../frontend/app/%28protected%29/dashboard/browse/%5Bslug%5D/page.tsx#L275)

```tsx
  const variants = Array.isArray(currentOutfit?.variants) ? currentOutfit.variants : [];
  const activeVariant =
    (selectedVariant &&
      variants.find(
        (variant) =>
          variant === selectedVariant ||
          (variant._id && variant._id === selectedVariant._id),
      )) ||
    findDefaultVariant(variants);
```

**Code** - [page.tsx excerpt](../frontend/app/%28protected%29/dashboard/browse/%5Bslug%5D/page.tsx#L440)

```tsx
  const {arModelUrl, arSizes, sizeMeasurements, canTryInAR} = getOutfitArFit(currentOutfit, activeVariant ?? undefined);
```

**Code** - [page.tsx excerpt](../frontend/app/%28protected%29/dashboard/browse/%5Bslug%5D/page.tsx#L684)

```tsx
            {canTryInAR && (
              <Button
                variant="outline"
                size="lg"
                className="min-w-0 flex-1 cursor-pointer whitespace-nowrap sm:flex-none sm:px-6"
                onClick={() => setARDisplay(true)}
              >
                Try in AR
              </Button>
            )}
```

**Code** - [page.tsx excerpt](../frontend/app/%28protected%29/dashboard/browse/%5Bslug%5D/page.tsx#L707)

```tsx
      {/* Mounting AR starts the camera and tracking. */}
      {isARDisplayed && canTryInAR && arModelUrl && (
        <AR
          key={user?._id}
          modelUrl={arModelUrl}
          sizes={arSizes}
          sizeMeasurements={sizeMeasurements}
          wearerId={user?._id}
          category={currentOutfit?.category}
          onClose={setARDisplay}
        />
      )}
```

## Public entry point and dialog

**Code** - [index.tsx](../frontend/features/user-dashboard/AR/index.tsx)

```tsx
/**
 * Public entrypoint for the AR virtual try-on feature. Import from
 * `@/features/user-dashboard/AR` so the internal file layout stays free to move.
 */
export {ARRoot as AR} from "./ARRoot";
export type {ARProps} from "./types";
export type {GarmentMeasurements} from "./lib/bodyFit";
```

### Choose the AR dialog layout

The `64rem` media query chooses the inset `fullscreen` dialog on desktop and the edge-to-edge `viewport` dialog on smaller screens. The same breakpoint sets the `fullscreen` prop passed to the scene.

**Code** - [ARRoot.tsx](../frontend/features/user-dashboard/AR/ARRoot.tsx#L1)

```tsx
"use client";

import {useCallback, useMemo, useRef, useState, useSyncExternalStore} from "react";
import {Dialog, DialogContent, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import WebCam, {type WebcamHandle} from "./components/WebCam";
import {MeasurementCapture} from "./components/MeasurementCapture";
import {CriterionSelect, FitToast, SizePicker, TrackingHud} from "./components/Hud";
import {useARTracking} from "./hooks/useARTracking";
import {
  FIT_CRITERION_KEYS,
  evaluateFit,
  isLongCutCategory,
  normalizeOutfitSizes,
  type FitCriterionKey,
} from "./lib/bodyFit";
import type {ARProps, CalibrationSample} from "./types";
import type {AcceptedCapture} from "./lib/measurementCapture";
import type {FrameRequest} from "./lib/measurementFrame";

const DESKTOP_QUERY = "(min-width: 64rem)";

function subscribeToDesktop(change: () => void) {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

export function ARRoot(props: ARProps) {
  const isDesktop = useSyncExternalStore(subscribeToDesktop, () => window.matchMedia(DESKTOP_QUERY).matches, () => false);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) props.onClose(false); }}>
      <DialogContent placement={isDesktop ? "fullscreen" : "viewport"} aria-describedby={undefined}>
        <DialogHeader className={isDesktop ? "shrink-0 py-5 pl-6 pr-14" : "shrink-0 pb-5 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[calc(3.5rem+env(safe-area-inset-right))] pt-[max(1.25rem,env(safe-area-inset-top))]"}>
          <DialogTitle>Virtual try-on</DialogTitle>
        </DialogHeader>
        <ARScene {...props} fullscreen={!isDesktop} />
      </DialogContent>
    </Dialog>
  );
}

```

### Initialize the scene and fit state

The scene creates refs for the webcam, canvas, frame request, and calibration, then derives fit from the accepted capture. A camera reset clears the capture and size choice before tracking continues.

**Code** - [ARRoot.tsx](../frontend/features/user-dashboard/AR/ARRoot.tsx#L43)

```tsx
/**
 * AR virtual try-on. Split into hooks (renderer, garment, pose, calibration)
 * and presentational components; this file only wires state and layout.
 */
function ARScene({modelUrl, sizes, sizeMeasurements, category, fullscreen}: Omit<ARProps, "onClose"> & {fullscreen: boolean}) {
  const webcamRef = useRef<WebcamHandle | null>(null);
  const threeContainerRef = useRef<HTMLDivElement | null>(null);
  const poseDebugRef = useRef<HTMLCanvasElement | null>(null);
  const frameRequest = useRef<FrameRequest | null>(null);
  const calibrationFactor = useRef(1);
  const calibrationSample = useRef<CalibrationSample>({capturedAt: 0, shoulderM: null, shoulderFrac: null, cosYaw: 0});
  const [cameraSession, setCameraSession] = useState(0);

  const [statusMessage, setStatusMessage] = useState("Starting camera...");
  const statusRef = useRef("");
  const setStatus = useCallback((message: string) => {
    if (message !== statusRef.current) {
      statusRef.current = message;
      setStatusMessage(message);
    }
  }, []);

  const [accepted, setAccepted] = useState<AcceptedCapture | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [dismissedWarning, setDismissedWarning] = useState<string | null>(null);
  const [pickedSize, setPickedSize] = useState<string | null>(null);
  const [selectedCriterion, setSelectedCriterion] = useState<FitCriterionKey>("shoulder");

  const offeredSizes = normalizeOutfitSizes(sizes);
  const manualSize = pickedSize && offeredSizes.includes(pickedSize) ? pickedSize : null;

  const tryingOn = accepted !== null && !measuring;
  const fit = useMemo(() => tryingOn && accepted
    ? evaluateFit(accepted.values.body, null, manualSize, sizes, sizeMeasurements, category, accepted.waistInches)
    : null, [tryingOn, accepted, manualSize, sizes, sizeMeasurements, category]);
  const activeSize = manualSize ?? fit?.size ?? null;
  const warning = fit?.criteria.find((criterion) => criterion.key === selectedCriterion);
  const fitToast = warning?.detail && warning.detail !== dismissedWarning && (warning.tone === "red" || warning.tone === "amber")
    ? {text: warning.detail, tone: warning.tone}
    : null;

```

### Reset the measurement session and start tracking

The reset returns the scale to 1 and clears the previous measurement and size. The tracking hook receives the camera and canvas refs used by the layout below.

**Code** - [ARRoot.tsx](../frontend/features/user-dashboard/AR/ARRoot.tsx#L84)

```tsx
  function beginMeasurement() {
    // A new camera session starts with an uncalibrated scale of 1.
    calibrationFactor.current = 1;
    setAccepted(null);
    setMeasuring(false);
    setPickedSize(null);
    setDismissedWarning(null);
  }

  const criterionOptions: readonly FitCriterionKey[] = isLongCutCategory(category)
    ? FIT_CRITERION_KEYS.filter((key) => key === "shoulder" || key === "waist")
    : FIT_CRITERION_KEYS;

  useARTracking({
    frameRequest,
    modelUrl,

    containerRef: threeContainerRef,
    webcamRef,
    poseDebugRef,
    calibrationFactor,
    calibrationSample,
    setStatus,
  });

```

### Layer the webcam and garment canvas

The garment canvas sits over the mirrored camera. It stays hidden until a capture is accepted, when the HUD and size controls can present the fit result.

**Code** - [ARRoot.tsx](../frontend/features/user-dashboard/AR/ARRoot.tsx#L108)

```tsx
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        <div className="absolute inset-0">
          <WebCam ref={webcamRef} onStatusChange={setStatus} onCameraReady={() => {
            frameRequest.current = null;
            beginMeasurement();
            setCameraSession((session) => session + 1);
          }} />
        </div>

        {/* Three.js canvas host; faded out while calibrating so the card and
            guide stay unobstructed. Kept laid out so its size still maps. */}
        <div
          ref={threeContainerRef}
          className={`absolute inset-0 transition-opacity duration-200 ${
            tryingOn ? "opacity-100" : "invisible opacity-0"
          }`}
        />

      </div>

```

### Show the size picker and fit warnings

The HUD shows fit criteria and a warning for the selected criterion. Size changes reuse the accepted measurements, which are set by the capture handler below.

**Code** - [ARRoot.tsx](../frontend/features/user-dashboard/AR/ARRoot.tsx#L130)

```tsx
      <TrackingHud statusMessage={statusMessage} fitChips={fit?.criteria ?? null} />

      {tryingOn && <SizePicker sizes={offeredSizes} activeSize={activeSize} automatic={!manualSize}
        onPick={(size) => { setDismissedWarning(null); setPickedSize(size === manualSize ? null : size); }} />}

      {tryingOn && (
        <CriterionSelect
          selected={selectedCriterion}
          onSelect={(criterion) => { setDismissedWarning(null); setSelectedCriterion(criterion); }}
          options={criterionOptions}
        />
      )}

      <FitToast
        toast={fitToast}
        onDismiss={() => setDismissedWarning(fitToast?.text ?? null)}
      />

```

### Accept the capture and apply calibration

The measurement dialog receives the layout choice from `ARRoot`. On acceptance, the scene stores the body measurements for fit and the scale factor for live tracking.

**Code** - [ARRoot.tsx](../frontend/features/user-dashboard/AR/ARRoot.tsx#L148)

```tsx
      <div className="absolute bottom-[calc(4rem+env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40">
        <MeasurementCapture key={cameraSession} requestRef={frameRequest} accepted={accepted} fullscreen={fullscreen}
          onMeasuringChange={setMeasuring}
          onAccept={(capture, factor) => {
            calibrationFactor.current = factor;
            setPickedSize(null);
            setDismissedWarning(null);
            setAccepted(capture);
          }} />
      </div>
    </div>
  );
}
```

## Shared dialog placement

### Recognize viewport placement in the shared dialog

`DialogContent` accepts `viewport` alongside the other placements. It treats both viewport and fullscreen as fullscreen layouts for animation.

**Code** - [dialog.tsx](../frontend/components/ui/dialog.tsx#L64)

```tsx
function DialogContent({
  className,
  children,
  overlayClassName,
  showCloseButton = true,
  placement = "center",
  onKeyDown,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  overlayClassName?: string
  showCloseButton?: boolean
  placement?: "center" | "right" | "fullscreen" | "viewport"
}) {
  const reduce = useReducedMotion()
  const isRight = placement === "right"
  const isViewport = placement === "viewport"
  const fullscreen = placement === "fullscreen" || isViewport

  return (
    <DialogPortal>
      <DialogOverlay sidebar={isRight} className={overlayClassName} />
      <DialogPrimitive.Content
        asChild
        onKeyDown={(event) => {
          onKeyDown?.(event)
          activateDialogPrimaryAction(event)
        }}
        {...props}
      >
```

### Apply the viewport surface and close button

Viewport mode picks its own surface and close button classes. The shared styles below keep the surface against the viewport edges and place the close button inside the device's safe area.

**Code** - [dialog.tsx](../frontend/components/ui/dialog.tsx#L93)

```tsx
        <motion.div
          data-slot="dialog-content"
          className={cn(
            styles.dialogSurface,
            isRight
              ? cn(sidebarAnimation, "inset-y-0 right-0 max-w-[40rem] overflow-y-auto rounded-l-xl border-l border-border p-5 shadow-lg overscroll-contain sm:p-6 motion-safe:data-open:slide-in-from-right motion-safe:data-closed:slide-out-to-right motion-reduce:data-open:fade-in-0 motion-reduce:data-closed:fade-out-0")
              : fullscreen
                ? isViewport ? styles.dialogViewport : styles.dialogLarge
                : styles.dialogCentered,
            className
          )}
          initial={isRight || fullscreen ? false : reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
          animate={isRight || fullscreen ? undefined : { opacity: 1, scale: 1, y: 0 }}
          transition={spring}
        >
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close data-slot="dialog-close" asChild>
              <Button
                variant="ghost"
                className={isViewport ? styles.dialogViewportClose : styles.dialogClose}
                size="icon-sm"
              >
                <XIcon
                />
                <span className="sr-only">Close</span>
              </Button>
            </DialogPrimitive.Close>
          )}
        </motion.div>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}
```

### Define the viewport surface and safe-area close button

The desktop surface has margins, while the viewport surface fills the screen. The close button uses the top and right safe-area insets so it stays reachable beside the AR header.

**Code** - [dialog-styles.ts](../frontend/components/ui/dialog-styles.ts#L3)

```ts
export const dialogLarge = "top-1/2 left-1/2 flex h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border shadow-lg sm:h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)]"
export const dialogViewport = "inset-x-0 top-0 flex h-dvh flex-col overflow-hidden"
```

**Code** - [dialog-styles.ts](../frontend/components/ui/dialog-styles.ts#L10)

```ts
export const dialogClose = "absolute top-4 right-4 z-10 sm:top-5 sm:right-5"
export const dialogViewportClose = "absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-10"
```

## Webcam and shared runtime

**Code** - [package.json excerpt](../frontend/package.json#L31)

```json
    "react-webcam": "^7.2.0",
```

### Expose the video element to the tracking hooks

The wrapper exposes the underlying `HTMLVideoElement`, so pose tracking can read frames and the renderer can read video dimensions. The following JSX configures the camera that provides it.

**Code** - [WebCam.tsx](../frontend/features/user-dashboard/AR/components/WebCam.tsx#L1)

```tsx
import {forwardRef, useImperativeHandle, useRef} from "react";
import Webcam from "react-webcam";

export type WebcamHandle = {
  video?: HTMLVideoElement | null;
};

type WebCamProps = {
  onStatusChange?: (message: string) => void;
  onCameraReady?: (deviceId?: string) => void;
};

const WebCam = forwardRef<WebcamHandle, WebCamProps>((props, ref) => {
  const {onStatusChange, onCameraReady} = props;
  const webcamRef = useRef<Webcam>(null);

  useImperativeHandle(ref, () => ({
    get video() {
      return webcamRef.current?.video;
    },
  }));

```

### Configure camera capture and report its status

The webcam requests a mirrored front-facing video stream and reports camera readiness or failure. It runs inside the AR session configured by the product-page props below.

**Code** - [WebCam.tsx](../frontend/features/user-dashboard/AR/components/WebCam.tsx#L23)

```tsx
  return (
    <div className="h-full w-full bg-black">
      <Webcam
        mirrored={true}
        ref={webcamRef}
        audio={false}
        screenshotFormat="image/jpeg"
        videoConstraints={{
          facingMode: "user",
          width: {ideal: 1280},
          height: {ideal: 720},
          frameRate: {ideal: 30},
        }}
        onUserMedia={(stream) => {
          onCameraReady?.(stream.getVideoTracks()[0]?.getSettings().deviceId);
          onStatusChange?.("Camera ready");
        }}
        onUserMediaError={() => onStatusChange?.("Camera access denied")}
        className="h-full w-full object-contain"
      />
    </div>
  );
});

WebCam.displayName = "WebCam";

export default WebCam;
```

### Define the product page inputs

`ARProps` defines the model URL, offered sizes, garment measurements, category, and close callback. Internally, the loaded model gets the rig and sleeve types defined next.

**Code** - [types.ts](../frontend/features/user-dashboard/AR/types.ts#L1)

```ts
import type * as THREE from "three";
import type {
  FitCriterionKey,
  FitCriterionTone,
  GarmentMeasurements,
} from "./lib/bodyFit";

/** Props the browse page passes to the AR try-on. */
export type ARProps = {
  wearerId?: string;
  modelUrl: string;
  sizes?: readonly string[];
  /** Real per-size garment measurements (inches), keyed by size label. */
  sizeMeasurements?: Record<string, GarmentMeasurements>;
  /** Outfit category; long-cut categories skip sleeve/length verdicts. */
  category?: string;
  onClose: React.Dispatch<React.SetStateAction<boolean>>;
};

```

### Describe the garment rig and sleeve targets

The rig types describe the garment mesh, its bones, and the arm directions that can drive sleeves. These directions become part of the target transforms.

**Code** - [types.ts](../frontend/features/user-dashboard/AR/types.ts#L20)

```ts
export type SleeveBone = {
  bone: THREE.Bone;
  restRotation: THREE.Quaternion;
  restDirection: THREE.Vector3;
};

export type SleeveRig = {
  restLength: number;
  restElbowOffset: THREE.Vector3;
  upperArm: SleeveBone;
  forearm: SleeveBone;
  elbowFolds: {weights: number[]; index: number}[];
};

export type SleeveTarget = {
  upperLength: number;
  forearmTracked: boolean;
  upperArm: THREE.Vector3;
  forearm: THREE.Vector3;
  tracked: boolean;
};

/** Bones resolved from a loaded garment. */
export type ARRig = {
  shirt: THREE.Object3D | null;
  boneDebug: THREE.SkeletonHelper | null;
  viewMaterials: {material: THREE.Material; side: number; rearCollar: boolean; baseOpacity: number}[];
  rightArm: THREE.Bone | null;
  leftArm: THREE.Bone | null;
  rightElbow: THREE.Bone | null;
  leftElbow: THREE.Bone | null;
  rootJoint: THREE.Bone | null;
  leftShoulderBone: THREE.Object3D | null;
  rightShoulderBone: THREE.Object3D | null;
  sleeves: {right: SleeveRig; left: SleeveRig} | null;
};

```

### Describe target and applied transforms

Pose tracking writes desired position and rotation, while the renderer stores the transforms it has applied. Calibration refs and reusable vectors support these updates between frames.

**Code** - [types.ts](../frontend/features/user-dashboard/AR/types.ts#L57)

```ts
/** Targets written by the pose tracker, eased toward by the render loop. */
export type ARTargets = {
  shoulderAnchor: THREE.Vector3;
  yaw: number;
  roll: number;
  rightSleeve: SleeveTarget;
  leftSleeve: SleeveTarget;
  hasShoulderAnchor: boolean;
  lastOrientationAt: number | null;
  lastAnchorAt: number | null;
};

/** Eased values the render loop applies to the model. */
export type ARApplied = {
  shoulderAnchor: THREE.Vector3;
  yaw: number;
  roll: number;
};

/** One-shot "snap instead of ease" flags. */
export type ARSeeds = {
  position: boolean;
  orientation: boolean;
  arms: boolean;
};

/** Smoothed body measurements in metres for live pose tracking. */
export type ARBody = {
  shoulder: number | null;
  torso: number | null;
  sleeve: number | null;
};

```

### Store calibration references and reusable vectors

Calibration refs let tracking read the current scale without a React render, and scratch vectors can be reused each frame. The runtime groups these with the video bounds and rendering state.

**Code** - [types.ts](../frontend/features/user-dashboard/AR/types.ts#L90)

```ts
/** Shoulder span sampled while the calibration card is held up. */
export type CalibrationSample = {
  capturedAt: number;
  shoulderM: number | null;
  shoulderFrac: number | null;
  cosYaw: number;
};

/** Refs shared between hooks without triggering re-renders. */
export type ARRefs = {
  calibrationFactor: {current: number};
  calibrationSample: {current: CalibrationSample};
};

/** Reused vectors so the render/pose loops do not allocate every frame. */
export type ARScratch = {
  anchorA: THREE.Vector3;
  anchorB: THREE.Vector3;
  anchorMid: THREE.Vector3;
  leftShoulderWorld: THREE.Vector3;
  rightShoulderWorld: THREE.Vector3;
  leftHipWorld: THREE.Vector3;
  rightHipWorld: THREE.Vector3;
  shoulderOffset: THREE.Vector3;
};

```

### Define the video rectangle, runtime, and HUD state

The video rectangle records where the camera image is drawn in CSS pixels. The runtime holds that rectangle and the shared scene state that `createRuntime` sets up below.

**Code** - [types.ts](../frontend/features/user-dashboard/AR/types.ts#L116)

```ts
/** The camera video's on-screen rect (object-fit aware), in CSS px. */
export type ARVideoRect = {
  offsetX: number;
  offsetY: number;
  drawW: number;
  drawH: number;
  fit: "cover" | "contain";
  w: number;
  h: number;
};

/** Everything the AR loop needs, shared by reference between hooks. */
export type ARRuntime = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: THREE.Clock;
  rig: ARRig;
  videoRect: ARVideoRect | null;
  lastVideoW: number;
  lastVideoH: number;
  targets: ARTargets;
  applied: ARApplied;
  seeds: ARSeeds;
  body: ARBody;
  windows: {
    shoulder: number[];
    torso: number[];
    sleeve: number[];
  };
  lastMeasuredAt: Record<"shoulder" | "torso" | "sleeve", number>;
  refs: ARRefs;
  scratch: ARScratch;
  updateVideoRect: () => void;
};

export type FitTone = FitCriterionTone;
export type FitChipState = {key: FitCriterionKey; label: string; tone: FitTone};
export type FitToastState = {text: string; tone: "red" | "amber"};
```

### Create the Three.js camera and scene

`createRuntime` sets the perspective camera position and adds lighting to the scene. It then returns that scene together with the initial tracking state.

**Code** - [runtime.ts](../frontend/features/user-dashboard/AR/runtime.ts#L1)

```ts
import * as THREE from "three";
import {addSceneLights, createEmptyRig} from "./lib/modelRig";
import type {ARRuntime, CalibrationSample, SleeveTarget} from "./types";

function createSleeveTarget(): SleeveTarget {
  return {upperLength: 0, forearmTracked: false, upperArm: new THREE.Vector3(), forearm: new THREE.Vector3(), tracked: false};
}

/**
 * Builds the shared mutable state for the AR loop. Created once per mount; the
 * hooks read and write it by reference, which keeps the render loop free of
 * React re-renders.
 */
export function createRuntime(
  calibrationFactor: {current: number},
  calibrationSample: {current: CalibrationSample},
): ARRuntime {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  camera.position.set(0, 1.2, 4.5);
  camera.lookAt(0, 1.2, 0);

  const scene = new THREE.Scene();
  addSceneLights(scene);

```

### Initialize pose targets and shared tracking state

An empty rig, unset pose targets, and fresh measurement windows give each session a clean starting point. The tracking hook receives the refs it needs to use this runtime.

**Code** - [runtime.ts](../frontend/features/user-dashboard/AR/runtime.ts#L25)

```ts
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
    seeds: {position: false, orientation: false, arms: false},
    body: {shoulder: null, torso: null, sleeve: null},
    windows: {shoulder: [], torso: [], sleeve: []},
    lastMeasuredAt: {shoulder: 0, torso: 0, sleeve: 0},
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
    updateVideoRect: () => {},
  };
}
```

### Define the tracking hook inputs

The hook takes the webcam, canvas, calibration, and frame-request refs together with the model URL and status callback. It uses those inputs to create one runtime for its three child hooks.

**Code** - [useARTracking.ts](../frontend/features/user-dashboard/AR/hooks/useARTracking.ts#L1)

```ts
/* eslint-disable react-hooks/refs */
import {useRef} from "react";
import type {RefObject} from "react";
import {createRuntime} from "../runtime";
import type {ARRuntime, CalibrationSample} from "../types";
import type {WebcamHandle} from "../components/WebCam";
import {useGarmentModel} from "./useGarmentModel";
import {usePoseTracking} from "./usePoseTracking";
import {useRenderer} from "./useRenderer";
import type {FrameRequest} from "../lib/measurementFrame";

type Options = {
  frameRequest: RefObject<FrameRequest | null>;
  modelUrl: string;
  containerRef: RefObject<HTMLDivElement | null>;
  webcamRef: RefObject<WebcamHandle | null>;
  poseDebugRef: RefObject<HTMLCanvasElement | null>;
  calibrationFactor: {current: number};
  calibrationSample: {current: CalibrationSample};
  setStatus: (message: string) => void;
};

```

### Share one runtime across the three tracking hooks

The renderer, garment loader, and pose tracker share one runtime for the lifetime of the dialog. Step 3 follows the tracker as it turns camera frames into pose targets.

**Code** - [useARTracking.ts](../frontend/features/user-dashboard/AR/hooks/useARTracking.ts#L23)

```ts
/**
 * Wires the three AR lifecycles together: renderer, garment model and pose
 * tracking all read from the same runtime object. Kept separate so each concern
 * can be read (and tuned) on its own.
 */
export function useARTracking(options: Options): void {
  const {
    modelUrl,
    containerRef,
    webcamRef,
    poseDebugRef,
    calibrationFactor,
    calibrationSample,
    setStatus,
  } = options;

  // The runtime is imperative mutable state (WebGL + pose refs); a ref keeps it
  // stable across renders without re-rendering when the loop updates it.
  const runtimeRef = useRef<ARRuntime | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = createRuntime(calibrationFactor, calibrationSample);
  }
  const runtime = runtimeRef.current;

  // Each hook manages its own setup and cleanup against the shared runtime.
  useRenderer(runtime, containerRef, webcamRef);
  useGarmentModel(runtime, modelUrl, setStatus);
  usePoseTracking(runtime, webcamRef, poseDebugRef, setStatus, options.frameRequest);
}
```

[Next](3-track-pose-and-project-landmarks.md)
