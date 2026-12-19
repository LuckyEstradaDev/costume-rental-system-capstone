# 5. Frozen-frame body measurement

[Previous](4-load-and-render-garment.md)

## Frame capture and pixel coordinates

### Define the snapshot and validate required landmarks

`MeasurementFrame` holds the image, its dimensions, and reference landmarks. The helper checks that shoulders, hips, and a wrist are visible before drawing the snapshot.

**Code** - [measurementFrame.ts](../frontend/features/user-dashboard/AR/lib/measurementFrame.ts#L1)

```ts
import type {NormalizedLandmark} from "@mediapipe/tasks-vision";
import {SHOULDER_VIS_MIN} from "../config";

export type FramePoint = {x: number; y: number};
export type MeasurementFrame = {
  image: string;
  width: number;
  height: number;
  shoulders: [FramePoint, FramePoint];
  hips: [FramePoint, FramePoint];
  shoulderM: number;
};
export type FrameRequest = (frame: MeasurementFrame | null) => void;

export function freezeMeasurementFrame(
  video: HTMLVideoElement,
  pose: NormalizedLandmark[],
  shoulderM: number,
): MeasurementFrame | null {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return null;

  function point(index: number): FramePoint | null {
    const p = pose[index];
    if (!p || p.visibility < SHOULDER_VIS_MIN || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null;
    return {x: (1 - p.x) * width, y: p.y * height};
  }

  const left = point(11);
  const right = point(12);
  const leftHip = point(23);
  const rightHip = point(24);
  if (!left || !right || !leftHip || !rightHip || !(point(15) || point(16))) return null;
  if (leftHip.y + rightHip.y <= left.y + right.y || left.x === right.x) return null;

```

### Mirror the video frame and return the image

The canvas mirrors the camera frame to match the marker coordinates and returns a JPEG with the original shoulder estimate. The editor then uses the known card width to measure distances in that image.

**Code** - [measurementFrame.ts](../frontend/features/user-dashboard/AR/lib/measurementFrame.ts#L37)

```ts
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  // Mirror the saved image so it lines up with the marker coordinates.
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(video, 0, 0, width, height);

  return {
    image: canvas.toDataURL("image/jpeg", 0.92),
    width,
    height,
    shoulders: left.x <= right.x ? [left, right] : [right, left],
    hips: [leftHip, rightHip],
    shoulderM,
  };
}
```

## Card width and preview factor

**Code** - [calibration.ts excerpt](../frontend/features/user-dashboard/AR/lib/calibration.ts#L13)

```ts
/** ID card (CR80) long edge in metres (85.6 mm), the reference span we ask the user to show. */
export const ID_CARD_LONG_EDGE_M = 0.0856;
```

**Code** - [calibration.ts excerpt](../frontend/features/user-dashboard/AR/lib/calibration.ts#L24)

```ts
/** Broad guard against absurd/corrupt values (e.g. from storage). */
const SANE_MIN = 0.2;
const SANE_MAX = 5;
```

**Code** - [calibration.ts excerpt](../frontend/features/user-dashboard/AR/lib/calibration.ts#L54)

```ts
/** Keeps only finite factors inside a broad sanity range. */
export function sanitizeFactor(factor: number): number | null {
  if (!Number.isFinite(factor) || factor < SANE_MIN || factor > SANE_MAX) return null;
  return factor;
}
```

## Accepted capture types

**Code** - [measurementCapture.ts excerpt](../frontend/features/user-dashboard/AR/lib/measurementCapture.ts#L18)

```ts
export type CapturedMeasurements = {
  body: BodyMeasurements;
  shoulderIn: number;
  torsoIn: number;
  sleeveIn: number;
};
export type AcceptedCapture = {values: CapturedMeasurements; waistInches: number | null};
```

## Countdown, card alignment, marking, and review

[Pose guide](../frontend/public/ar-pose-guide.png) · [Shoulder guide](../frontend/public/ar-shoulder-guide.png) · [Torso guide](../frontend/public/ar-torso-guide.png) · [Sleeve guide](../frontend/public/ar-sleeve-guide.png)

### Import the capture tools and define editor types

`MeasurementCapture` receives its `fullscreen` mode from `ARRoot`. The types also define the marking steps and the pointer state used to adjust the handles.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L1)

```tsx
import {useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject} from "react";
import Image from "next/image";
import {ChevronDown} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import poseGuide from "@/public/ar-pose-guide.png";
import shoulderGuide from "@/public/ar-shoulder-guide.png";
import sleeveGuide from "@/public/ar-sleeve-guide.png";
import torsoGuide from "@/public/ar-torso-guide.png";
import {ID_CARD_ASPECT} from "../config";
import {M_TO_IN} from "../lib/bodyFit";
import {ID_CARD_LONG_EDGE_M, sanitizeFactor} from "../lib/calibration";
import type {AcceptedCapture} from "../lib/measurementCapture";
import type {FramePoint, FrameRequest, MeasurementFrame} from "../lib/measurementFrame";
import {CardMagnifier, type CardCorner} from "./CardMagnifier";

type Props = {
  fullscreen: boolean;
  requestRef: RefObject<FrameRequest | null>;
  accepted: AcceptedCapture | null;
  onMeasuringChange: (measuring: boolean) => void;
  onAccept: (capture: AcceptedCapture, previewFactor: number) => void;
};

type Handle = "card" | "cardResize" | "shoulderLeft" | "shoulderRight" | "top" | "bottom" | "box" | "cuff";
type Box = {x: number; y: number; width: number; height: number};
type Phase = "card" | "shoulders" | "torso" | "sleeve" | "review";
type Drag = {
  handle: Handle;
  pointerId: number;
  offset: FramePoint;
};

```

### Set viewport rules and marking instructions

Safe-area padding reserves room for the header, footer, and close button. Viewport resize events update the available height, and the guide definitions supply the text and images for the mobile disclosure below.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L35)

```tsx
const MOBILE_HEADER = "shrink-0 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[calc(3.5rem+env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-2";
const MOBILE_BAR = "mt-auto shrink-0 border-t bg-popover pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]";

function subscribeToViewport(change: () => void) {
  const viewport = window.visualViewport ?? window;
  viewport.addEventListener("resize", change);
  return () => viewport.removeEventListener("resize", change);
}

const MARKING_GUIDES = {
  shoulders: {
    title: "2. Mark your shoulders",
    instruction: "Line up the center of each crosshair with the point where a shirt’s shoulder seam meets your upper arm.",
    image: shoulderGuide,
    alt: "Crosshairs on the two outer shoulder points where the sleeves join the shirt.",
  },
  torso: {
    title: "3. Mark your torso",
    instruction: "Move the box over your torso. Line up the top edge with your collarbones and the bottom edge with your hip joints.",
    image: torsoGuide,
    alt: "Torso box with its top edge at collarbone level and its bottom edge at hip level.",
  },
  sleeve: {
    title: "4. Mark your sleeve",
    instruction: "Tap the wrist of your free arm, where you want the cuff to end. Drag the crosshair so its center lands on that spot.",
    image: sleeveGuide,
    alt: "A line from the shoulder to a cuff crosshair at the wrist of the free arm.",
  },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const distance = (a: FramePoint, b: FramePoint) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: FramePoint, b: FramePoint) => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});

```

### Define the mobile instructions disclosure

`MobileMarkingGuide` starts collapsed and toggles an instruction panel above the editor. The button exposes its expanded state and identifies the panel it controls.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L69)

```tsx
function MobileMarkingGuide({title, children}: {title: string; children: ReactNode}) {
  const [open, setOpen] = useState(false);
  const guideId = useId();

  return (
    <div className="relative z-20 shrink-0 pb-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
      <div className="relative">
        <h3>
          <Button type="button" variant="outline" className="min-h-10 w-full justify-between" aria-expanded={open}
            aria-controls={guideId} onClick={() => setOpen(!open)}>
            <span>{title}</span>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              Instructions
              <ChevronDown aria-hidden="true" className={open ? "rotate-180" : undefined} />
            </span>
          </Button>
        </h3>
        <div id={guideId} hidden={!open} className="absolute inset-x-0 top-full mt-2 max-h-[40dvh] overflow-y-auto overscroll-contain rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-lg">
          {children}
        </div>
      </div>
    </div>
  );
}

```

### Initialize the card and body markers

The editor uses the tracked shoulders and hips to place the first card outline and body markers. The following calculations turn those adjustable positions into measurement readouts.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L94)

```tsx
function FrameEditor({frame, waistInches, fullscreen, onRetake, onAccept}: {
  frame: MeasurementFrame;
  waistInches: number | null;
  fullscreen: boolean;
  onRetake: () => void;
  onAccept: Props["onAccept"];
}) {
  const [phase, setPhase] = useState<Phase>("card");
  const [guideOpen, setGuideOpen] = useState(false);
  const stepTitleRef = useRef<HTMLHeadingElement>(null);
  const center = midpoint(...frame.shoulders);
  const hip = midpoint(...frame.hips);
  const span = frame.shoulders[1].x - frame.shoulders[0].x;
  const cardY = (center.y * 3 + hip.y) / 4;
  const [card, setCard] = useState(() => {
    const width = Math.min(Math.max(2, span / 5), frame.height / ID_CARD_ASPECT, frame.width);
    return {
      x: clamp(center.x - width / 2, 0, frame.width - width),
      y: clamp(cardY, 0, frame.height - width * ID_CARD_ASPECT),
      width,
    };
  });
  const [shoulderLeft, setShoulderLeft] = useState(frame.shoulders[0]);
  const [shoulderRight, setShoulderRight] = useState(frame.shoulders[1]);
  const [box, setBox] = useState<Box>({
    x: frame.shoulders[0].x,
    y: center.y,
    width: Math.max(1, span),
    height: Math.max(1, hip.y - center.y),
  });
  const [cuff, setCuff] = useState<FramePoint | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [magnifiedCorner, setMagnifiedCorner] = useState<CardCorner | null>(null);
```

### Convert marker distances and manage the marking step

The marked card sets the metres-per-pixel scale. The editor applies it to the shoulder span, torso box, and cuff distance, then updates the current readout as the handles move.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L128)

```tsx
  const cuffShoulder = cuff && (cuff.x < (shoulderLeft.x + shoulderRight.x) / 2 ? shoulderLeft : shoulderRight);
  const cardHeight = card.width * ID_CARD_ASPECT;
  // The card's known width converts frame pixels to metres.
  const scale = ID_CARD_LONG_EDGE_M / card.width;
  const shoulderWidth = (shoulderRight.x - shoulderLeft.x) * scale;
  const torsoLength = box.height * scale;
  const sleeveLength = cuff && cuffShoulder ? distance(cuff, cuffShoulder) * scale : 0;
  const ready = shoulderWidth > 0 && torsoLength > 0 && sleeveLength > 0 &&
    cuff !== null && (cuff.x < shoulderLeft.x || cuff.x > shoulderRight.x);
  const liveReadouts = {
    shoulders: {label: "Shoulder width", metres: shoulderWidth},
    torso: {label: "Body torso length", metres: torsoLength},
    sleeve: {label: "Sleeve length", metres: ready ? sleeveLength : 0},
  };
  const liveReadout = phase === "card" || phase === "review" ? null : liveReadouts[phase];
  const markingGuide = phase === "card" || phase === "review" ? null : MARKING_GUIDES[phase];
  const radius = Math.min(frame.width, frame.height) * 0.018;

  function goToStep(next: Phase) {
    drag.current = null;
    setPhase(next);
    setGuideOpen(next !== "card" && next !== "review");
    setMagnifiedCorner(null);
  }

  function framePoint(event: PointerEvent<SVGElement>): FramePoint | null {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }

```

### Move and constrain each handle

Each handle update keeps its point or box inside the frozen image. The drag handlers below use these rules for pointer movement and card adjustment.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L158)

```tsx
  function move(handle: Handle, point: FramePoint) {
    const next = {x: clamp(point.x, 0, frame.width), y: clamp(point.y, 0, frame.height)};
    switch (handle) {
      case "card":
        setCard((current) => ({
          ...current,
          x: clamp(next.x, 0, frame.width - current.width),
          y: clamp(next.y, 0, frame.height - current.width * ID_CARD_ASPECT),
        }));
        break;
      case "cardResize":
        setCard((current) => {
          const dx = next.x - current.x;
          const dy = next.y - current.y;
          const width = (dx + dy * ID_CARD_ASPECT) / (1 + ID_CARD_ASPECT ** 2);
          const maxWidth = Math.min(frame.width - current.x, (frame.height - current.y) / ID_CARD_ASPECT);
          return {...current, width: clamp(width, 2, maxWidth)};
        });
        break;
      case "shoulderLeft": setShoulderLeft(next); break;
      case "shoulderRight": setShoulderRight(next); break;
      case "cuff": setCuff(next); break;
      case "top":
        setBox((current) => {
          const bottom = current.y + current.height;
          const y = clamp(next.y, 0, bottom - 1);
          return {...current, y, height: bottom - y};
        });
        break;
      case "bottom":
        setBox((current) => ({...current, height: clamp(next.y - current.y, 1, frame.height - current.y)}));
        break;
      case "box":
        setBox((current) => ({
          ...current,
          x: clamp(next.x, 0, frame.width - current.width),
          y: clamp(next.y, 0, frame.height - current.height),
        }));
        break;
    }
  }

```

### Track dragging and select the magnified corner

On mobile, starting a card drag selects the corner nearest the pointer. Resizing selects the lower-right corner, and ending the drag clears the magnifier.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L200)

```tsx
  function startDrag(event: PointerEvent<SVGElement>, handle: Handle, origin: FramePoint) {
    if (event.button !== 0 || drag.current) return;
    const point = framePoint(event);
    if (!point) return;
    event.stopPropagation();
    if (fullscreen && (handle === "card" || handle === "cardResize")) {
      setMagnifiedCorner({
        cornerX: handle === "cardResize" || point.x >= card.x + card.width / 2 ? 1 : 0,
        cornerY: handle === "cardResize" || point.y >= card.y + cardHeight / 2 ? 1 : 0,
      });
    }
    drag.current = {handle, pointerId: event.pointerId, offset: {x: point.x - origin.x, y: point.y - origin.y}};
    svgRef.current?.setPointerCapture(event.pointerId);
  }

  function stopDrag(event: PointerEvent<SVGElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setMagnifiedCorner(null);
  }

```

### Render keyboard-adjustable markers

Arrow keys nudge the same handle positions that dragging updates. The SVG controls expose those handles so the final measurements can be reviewed and accepted.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L221)

```tsx
  function nudge(event: KeyboardEvent<SVGElement>, handle: Handle, point: FramePoint) {
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case "ArrowLeft": move(handle, {...point, x: point.x - step}); break;
      case "ArrowRight": move(handle, {...point, x: point.x + step}); break;
      case "ArrowUp": move(handle, {...point, y: point.y - step}); break;
      case "ArrowDown": move(handle, {...point, y: point.y + step}); break;
      default: return;
    }
    event.preventDefault();
  }

  function marker(handle: Handle, point: FramePoint, label: string) {
    const isBodyPoint = handle === "shoulderLeft" || handle === "shoulderRight" || handle === "cuff";
    const crosshairSize = radius / 2;
    const crosshair = `M ${-crosshairSize} 0 H ${crosshairSize} M 0 ${-crosshairSize} V ${crosshairSize}`;
    return (
      <g transform={`translate(${point.x} ${point.y})`} role="button" tabIndex={0}
        aria-label={label} className="group cursor-grab"
        onPointerDown={(event) => startDrag(event, handle, point)}
        onKeyDown={(event) => nudge(event, handle, point)}>
        {fullscreen && (
          <circle r={radius} fill="transparent" stroke="transparent" strokeWidth={20} vectorEffect="non-scaling-stroke" />
        )}
        {isBodyPoint ? (
          <>
            <circle r={radius} fill="transparent" />
            <path d={crosshair} fill="none" stroke="white" strokeOpacity={0.8}
              strokeWidth={3} vectorEffect="non-scaling-stroke" pointerEvents="none" />
            <path d={crosshair} fill="none" stroke="#047857" strokeWidth={1.5}
              vectorEffect="non-scaling-stroke" pointerEvents="none" className="group-focus:stroke-blue-600" />
          </>
        ) : (
          <circle r={radius} fill="white" stroke="#047857" strokeWidth={3} className="group-focus:stroke-blue-600" />
        )}
      </g>
    );
  }

```

### Accept the measurements and calculate the preview scale

The editor packages the marked lengths for fit and calculates a separate scale factor for live tracking. It also prepares the inch readout used by the marking screens.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L260)

```tsx
  function confirm() {
    if (!ready) return;
    // Use the raw shoulder span to correct the live overlay scale.
    const rawShoulder = frame.shoulders[1].x - frame.shoulders[0].x;
    const previewFactor = sanitizeFactor(rawShoulder * scale / frame.shoulderM) ?? 1;
    onAccept({
      waistInches,
      values: {
        body: {marked: true, shoulderWidth, torsoLength, sleeveLength},
        shoulderIn: shoulderWidth * M_TO_IN,
        torsoIn: torsoLength * M_TO_IN,
        sleeveIn: sleeveLength * M_TO_IN,
      },
    }, previewFactor);
  }

  const readout = liveReadout && (
    <p className="flex items-baseline justify-between gap-4 text-sm">
      <span>{liveReadout.label}</span>
      <strong className="tabular-nums">
        {liveReadout.metres > 0 ? `${(liveReadout.metres * M_TO_IN).toFixed(1)} in` : "Unmeasured"}
      </strong>
    </p>
  );

```

### Show collapsible instructions on mobile

On small screens, the card and each marking step use the disclosure above the frozen frame. The user can start marking immediately and expand the instructions as needed.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L284)

```tsx
  const cardInstructions = (
    <>
      <p>Drag the rectangle over your card and resize it with the bottom-right handle. Line up the <strong>green border directly on the card’s four outer edges</strong>, including the top, bottom, left, and right sides.</p>
      <p>The left and right edges set the scale for every measurement. Once the border matches the card, select <strong>Confirm card</strong>.</p>
      <p className="text-muted-foreground">If an edge is covered or the card looks tilted, select <strong>{fullscreen ? "Retake" : "Retake frame"}</strong> and hold it flat with all four corners visible.</p>
    </>
  );

  return (
    <>
      {fullscreen && phase === "card" && (
        <MobileMarkingGuide key={phase} title="1. Match the card">
          <div className="space-y-1">{cardInstructions}</div>
        </MobileMarkingGuide>
      )}
      {fullscreen && markingGuide && (
        <MobileMarkingGuide key={phase} title={markingGuide.title}>
          <p>{markingGuide.instruction}</p>
          <Image src={markingGuide.image} alt={markingGuide.alt} sizes="(max-width: 480px) 85vw, 20rem"
            className="mx-auto mt-2 h-auto max-h-44 w-full max-w-80 rounded-md object-contain" />
        </MobileMarkingGuide>
      )}
```

### Show the desktop guide and review prompt

Desktop displays card instructions inline and opens a guide dialog for shoulder, torso, and sleeve marking. Outside the review step, the frozen frame below is the interactive surface.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L306)

```tsx
      {!fullscreen && phase === "card" && (
        <div className="space-y-1 text-sm">
          <h3 className="font-medium">1. Match the card</h3>
          {cardInstructions}
        </div>
      )}
      {!fullscreen && markingGuide && (
        <>
          <div className="space-y-1 text-sm">
            <h3 ref={stepTitleRef} tabIndex={-1} className="font-medium">{markingGuide.title}</h3>
            <p>{markingGuide.instruction}</p>
            {phase === "shoulders" && <p>Use the arrow keys to fine-tune a selected crosshair.</p>}
          </div>
          <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                stepTitleRef.current?.focus();
              }}>
              <DialogHeader>
                <DialogTitle>{markingGuide.title}</DialogTitle>
                <DialogDescription>{markingGuide.instruction}</DialogDescription>
              </DialogHeader>
              <Image src={markingGuide.image} alt={markingGuide.alt} sizes="(max-width: 640px) 90vw, 350px"
                className="h-auto max-h-[50dvh] w-full rounded-md object-contain" />
              <DialogFooter>
                <Button onClick={() => setGuideOpen(false)}>Start marking</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
      {phase === "review" && <p className={fullscreen ? MOBILE_HEADER : "text-sm"}>5. Review the measurements. Select <strong>{fullscreen ? "Back" : "Back to sleeve"}</strong> to make adjustments or <strong>Start try-on</strong> to continue.</p>}
```

### Wire pointer actions on the frozen frame

The SVG translates pointer positions into frame coordinates and routes movement to the active handle. The shapes drawn inside it show which points or edges can be adjusted.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L339)

```tsx
      {phase !== "review" && (
        <div className={fullscreen ? "relative min-h-0 flex-1 overflow-hidden bg-black" : undefined}>
          <svg ref={svgRef} viewBox={`0 0 ${frame.width} ${frame.height}`}
            className={fullscreen ? "absolute inset-0 size-full touch-none" : "block max-h-[58dvh] w-full touch-none"}
            aria-label="Frozen camera frame"
            onPointerDown={(event) => {
              if (phase !== "sleeve" || event.button !== 0) return;
              const point = framePoint(event);
              if (point && point.x >= 0 && point.y >= 0 && point.x <= frame.width && point.y <= frame.height) move("cuff", point);
            }}
            onPointerMove={(event) => {
              const active = drag.current;
              if (!active || active.pointerId !== event.pointerId) return;
              const point = framePoint(event);
              if (!point) return;
              move(active.handle, {x: point.x - active.offset.x, y: point.y - active.offset.y});
            }}
            onPointerUp={stopDrag}
            onPointerCancel={stopDrag}
            onLostPointerCapture={stopDrag}>
```

### Draw the card and body markers

The card outline, shoulder line, torso box, and cuff marker appear in their corresponding steps. During a mobile card drag, the editor also draws the magnifier for the active corner.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L359)

```tsx
            <image href={frame.image} width={frame.width} height={frame.height} />
            {phase === "card" && (
              <>
                <rect x={card.x} y={card.y} width={card.width} height={cardHeight}
                  fill="#34d399" fillOpacity={0.15} stroke="#34d399" strokeWidth={3}
                  role="button" tabIndex={0} aria-label="Move card outline" className="cursor-move focus:stroke-blue-600"
                  onPointerDown={(event) => startDrag(event, "card", card)}
                  onKeyDown={(event) => nudge(event, "card", card)} />
                {marker("cardResize", {x: card.x + card.width, y: card.y + cardHeight}, "Resize card outline")}
              </>
            )}
            {phase === "shoulders" && (
              <>
                <line x1={shoulderLeft.x} y1={shoulderLeft.y} x2={shoulderRight.x} y2={shoulderRight.y}
                  stroke="#34d399" strokeWidth={3} pointerEvents="none" />
                {marker("shoulderLeft", shoulderLeft, "Shoulder on the left of the image")}
                {marker("shoulderRight", shoulderRight, "Shoulder on the right of the image")}
              </>
            )}
            {phase === "torso" && (
              <>
                <rect x={box.x} y={box.y} width={box.width} height={box.height}
                  fill="#34d399" fillOpacity={0.15} stroke="#34d399" strokeWidth={3}
                  className="cursor-move" onPointerDown={(event) => startDrag(event, "box", box)} />
                {marker("top", {x: box.x + box.width / 2, y: box.y}, "Torso box top")}
                {marker("bottom", {x: box.x + box.width / 2, y: box.y + box.height}, "Torso box bottom")}
              </>
            )}
            {phase === "sleeve" && cuff && cuffShoulder && (
              <>
                <circle cx={cuffShoulder.x} cy={cuffShoulder.y} r={radius / 5} fill="#34d399" pointerEvents="none" />
                <line x1={cuffShoulder.x} y1={cuffShoulder.y} x2={cuff.x} y2={cuff.y}
                  stroke="#34d399" strokeWidth={3} pointerEvents="none" />
                {marker("cuff", cuff, "Sleeve cuff point")}
              </>
            )}
          </svg>
          {fullscreen && phase === "card" && magnifiedCorner && (
            <CardMagnifier frame={frame} outline={{...card, height: cardHeight}} corner={magnifiedCorner} />
          )}
        </div>
      )}
      {!fullscreen && readout}
```

### Show measurement results and editor controls

The footer moves through the marking steps, supports retaking the photo, and confirms the reviewed numbers. The outer capture dialog manages the countdown and supplies the next frozen frame.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L402)

```tsx
      {phase === "review" && (
        <div className={fullscreen ? "px-3" : undefined}>
          <Measurements shoulder={shoulderWidth * M_TO_IN} torso={torsoLength * M_TO_IN} sleeve={sleeveLength * M_TO_IN} waist={waistInches} />
        </div>
      )}
      <DialogFooter className={fullscreen ? `mx-0 mb-0 flex-col gap-1 rounded-none sm:flex-col ${MOBILE_BAR}` : undefined}>
        {fullscreen && readout}
        <div className={fullscreen ? "flex flex-wrap items-center gap-2 [&>button:last-child]:ml-auto" : "contents"}>
          <Button variant="outline" onClick={onRetake}>{fullscreen ? "Retake" : "Retake frame"}</Button>
          {phase === "card" && <Button onClick={() => goToStep("shoulders")}>Confirm card</Button>}
          {phase === "shoulders" && <Button type="button" variant="outline" onClick={() => goToStep("card")}>{fullscreen ? "Back" : "Back to card"}</Button>}
          {phase === "shoulders" && <Button disabled={shoulderWidth <= 0} onClick={() => goToStep("torso")}>{fullscreen ? "Continue" : "Continue to torso"}</Button>}
          {phase === "torso" && <Button type="button" variant="outline" onClick={() => goToStep("shoulders")}>{fullscreen ? "Back" : "Back to shoulders"}</Button>}
          {phase === "torso" && <Button onClick={() => goToStep("sleeve")}>{fullscreen ? "Continue" : "Continue to sleeve"}</Button>}
          {phase === "sleeve" && <Button type="button" variant="outline" onClick={() => goToStep("torso")}>{fullscreen ? "Back" : "Back to torso"}</Button>}
          {phase === "sleeve" && <Button disabled={!ready} onClick={() => goToStep("review")}>{fullscreen ? "Review" : "Review measurements"}</Button>}
          {phase === "review" && <Button type="button" variant="outline" onClick={() => goToStep("sleeve")}>{fullscreen ? "Back" : "Back to sleeve"}</Button>}
          {phase === "review" && <Button onClick={confirm}>Start try-on</Button>}
        </div>
      </DialogFooter>
    </>
  );
}

function Measurements({shoulder, torso, sleeve, waist}: {shoulder: number; torso: number; sleeve: number; waist: number | null}) {
  const rows = [
    {label: "Shoulder width", value: shoulder},
    {label: "Body torso length", value: torso},
    {label: "Sleeve length", value: sleeve},
    {label: "Waist circumference", value: waist},
  ];
  return (
    <dl className="space-y-2">
      {rows.map(({label, value}) => (
        <div key={label} className="flex justify-between gap-4">
          <dt>{label}</dt>
          <dd>{value === null ? "Unmeasured" : `${value.toFixed(1)} in`}</dd>
        </div>
      ))}
    </dl>
  );
}

```

### Validate waist input and capture after the countdown

The dialog watches the visible viewport height for small-screen layout. It validates the optional waist value and requests a single frame from the pose loop when the countdown ends.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L445)

```tsx
export function MeasurementCapture({fullscreen, requestRef, accepted, onMeasuringChange, onAccept}: Props) {
  const visibleHeight = useSyncExternalStore(
    subscribeToViewport,
    () => window.visualViewport?.height ?? window.innerHeight,
    () => undefined,
  );
  const compactSetup = fullscreen && visibleHeight !== undefined && visibleHeight < 430;
  const [open, setOpen] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [frame, setFrame] = useState<MeasurementFrame | null>(null);
  const [retry, setRetry] = useState(false);
  const [waistInput, setWaistInput] = useState("");
  const waist = waistInput.trim() ? Number(waistInput) : null;
  const waistError = waist !== null && (!Number.isFinite(waist) || waist <= 0);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown > 0) {
      const timer = window.setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => window.clearTimeout(timer);
    }

    const complete: FrameRequest = (captured) => {
      setFrame(captured);
      setRetry(!captured);
      setCountdown(null);
    };
    // Ask the pose loop for one usable frame when the countdown ends.
    requestRef.current = complete;
    const timer = window.setTimeout(() => {
      if (requestRef.current === complete) complete(null);
    }, 2000);
    return () => {
      window.clearTimeout(timer);
      if (requestRef.current === complete) requestRef.current = null;
    };
  }, [countdown, requestRef]);

```

### Size the capture dialog and report its status

Mobile capture uses `viewport` placement and takes the height from `visualViewport` when available. Desktop uses a centered dialog, and the status message describes the current capture stage.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L483)

```tsx
  function changeOpen(next: boolean) {
    setOpen(next);
    setFrame(null);
    setCountdown(null);
    setRetry(false);
    setViewing(next && accepted !== null);
    onMeasuringChange(next && accepted === null);
    if (next) setWaistInput(accepted?.waistInches?.toString() ?? "");
    if (!next) requestRef.current = null;
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild><Button>{accepted ? "View measurements" : "Measure body"}</Button></DialogTrigger>
      <DialogContent
        placement={fullscreen ? "viewport" : "center"}
        style={fullscreen && visibleHeight ? {height: visibleHeight} : undefined}
        className={fullscreen
          ? frame || viewing ? undefined : "overflow-y-auto bg-transparent"
          : frame ? "max-h-[95dvh] overflow-y-auto sm:max-w-4xl" : "top-auto bottom-4 max-h-[85dvh] translate-y-0 overflow-y-auto"}
        overlayClassName="bg-transparent supports-backdrop-filter:backdrop-blur-none">
        <DialogHeader className={fullscreen ? `${MOBILE_HEADER} gap-1 bg-background` : undefined}>
          <DialogTitle>{viewing ? "Your measurements" : "Measure your body"}</DialogTitle>
          <DialogDescription aria-live="polite" className={fullscreen ? "text-sm leading-snug" : undefined}>
            {countdown !== null ? (countdown > 0 ? `Capture in ${countdown}. Hold the card flat and keep your free arm angled down and out.` : "Capturing frame…")
              : retry ? "Keep both shoulders, both hips, and your free wrist visible. Reposition the device and start the countdown again."
              : frame ? "Your frame is frozen. You can put the card down."
              : viewing ? "These measurements are used for garment fit."
              : "You’ll take one photo, match the card outline, and mark your measurements on the frozen image."}
          </DialogDescription>
        </DialogHeader>
```

### Show the saved capture, editor, or pose guide

With an accepted capture, the dialog shows the saved values. With a frozen frame, it opens the editor. For a new capture, it shows the pose guide and the countdown controls below.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L514)

```tsx
        {viewing && accepted && (
          <>
            <div className={fullscreen ? "px-3" : undefined}>
              <Measurements shoulder={accepted.values.shoulderIn} torso={accepted.values.torsoIn}
                sleeve={accepted.values.sleeveIn} waist={accepted.waistInches} />
            </div>
            <DialogFooter className={fullscreen ? `mx-0 mb-0 rounded-none ${MOBILE_BAR}` : undefined}>
              <Button onClick={() => {
                setViewing(false);
                onMeasuringChange(true);
              }}>Measure again</Button>
            </DialogFooter>
          </>
        )}
        {frame && <FrameEditor frame={frame} waistInches={waist} fullscreen={fullscreen} onRetake={() => setFrame(null)} onAccept={(capture, factor) => {
          onAccept(capture, factor);
          changeOpen(false);
        }} />}
        {!viewing && !frame && countdown === null && (
          <div className={fullscreen ? `grid gap-2 ${MOBILE_BAR}` : "contents"}>
            <div className={fullscreen ? compactSetup ? "grid grid-cols-[minmax(0,6rem)_1fr] items-center gap-2" : "grid gap-2" : "contents"}>
              <Image
                src={poseGuide}
                alt="Face the camera with the card flat against your upper chest and your free arm angled down and out."
                sizes={compactSetup ? "96px" : "224px"}
                className={`mx-auto w-auto max-w-full rounded-md object-contain ${compactSetup ? "h-16" : fullscreen ? "h-28" : "h-40"}`}
              />
              {fullscreen ? (
                <p className="text-sm leading-snug">Set the device down and face the camera. Hold the card sideways, flat against your upper chest. Angle your free arm down and out so both shoulders, hips, and your wrist stay in view.</p>
              ) : (
                <ol className="list-decimal space-y-1 pl-5 text-sm">
                  <li>Set the device on a stable surface and face the camera. Step back until both shoulders, both hips, and your free wrist fit in the preview.</li>
                  <li>Hold a standard 8.56 cm card sideways, flat against your upper chest. Grip a short edge so all four corners stay visible.</li>
                  <li>Select <strong>Start countdown</strong> and make a one-arm <strong>A-pose</strong>. Keep your shoulders relaxed and your free elbow straight. Angle that arm down and out about 30–45° from your side, with the wrist clear of your torso. Hold still until the frame freezes.</li>
                </ol>
              )}
            </div>
```

### Accept optional waist input and start the countdown

The shopper can leave waist blank or enter a positive measurement before starting the five-second countdown. Once a usable frame is marked and accepted, the AR scene receives the capture and preview scale.

**Code** - [MeasurementCapture.tsx](../frontend/features/user-dashboard/AR/components/MeasurementCapture.tsx#L551)

```tsx
            <label htmlFor="ar-waist">Waist circumference in inches (optional)</label>
            <Input id="ar-waist" inputMode="decimal" value={waistInput} aria-invalid={waistError}
              onChange={(event) => setWaistInput(event.target.value)} />
            {waistError && <p className="text-sm text-destructive">Enter a number greater than zero.</p>}
            <DialogFooter className={fullscreen ? "mx-0 mb-0 border-0 bg-transparent p-0" : undefined}>
              <Button className={fullscreen ? "w-full" : undefined} disabled={waistError} onClick={() => { setRetry(false); setCountdown(5); }}>Start countdown</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
```

### Render the magnifier in a fixed position

The magnifier crops the frozen image around the selected card corner. It stays at the top left of the editor, with safe-area spacing, while the card outline moves beneath it.

**Code** - [CardMagnifier.tsx](../frontend/features/user-dashboard/AR/components/CardMagnifier.tsx)

```tsx
import type {MeasurementFrame} from "../lib/measurementFrame";

export type CardCorner = {
  cornerX: 0 | 1;
  cornerY: 0 | 1;
};

export function CardMagnifier({frame, outline, corner}: {
  frame: MeasurementFrame;
  outline: {x: number; y: number; width: number; height: number};
  corner: CardCorner;
}) {
  const crop = Math.min(frame.width, frame.height) / 5;
  const x = outline.x + outline.width * corner.cornerX - crop / 2;
  const y = outline.y + outline.height * corner.cornerY - crop / 2;

  return (
    <svg
      aria-hidden="true"
      viewBox={`${x} ${y} ${crop} ${crop}`}
      className="pointer-events-none absolute top-2 left-[max(0.5rem,env(safe-area-inset-left))] z-10 size-[min(28vw,28dvh,8rem)] max-h-[45%] max-w-[45%] rounded-lg border-2 border-white bg-black shadow-lg"
    >
      <image href={frame.image} width={frame.width} height={frame.height} />
      <rect {...outline} fill="none" stroke="#34d399" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
```

## Measurement state in the AR scene

**Code** - [ARRoot.tsx excerpt](../frontend/features/user-dashboard/AR/ARRoot.tsx#L148)

```tsx
      <div className="absolute bottom-[calc(4rem+env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40">
        <MeasurementCapture key={cameraSession} requestRef={frameRequest} accepted={accepted} fullscreen={fullscreen}
          onMeasuringChange={setMeasuring}
          onAccept={(capture, factor) => {
            // The live overlay reads the factor and fit reads the capture.
            calibrationFactor.current = factor;
            setPickedSize(null);
            setDismissedWarning(null);
            setAccepted(capture);
          }} />
      </div>
```

[Next](6-evaluate-fit-and-show-feedback.md)
