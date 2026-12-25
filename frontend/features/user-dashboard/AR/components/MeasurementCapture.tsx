import {useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode} from "react";
import Image, {type StaticImageData} from "next/image";
import {ChevronDown} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import poseGuide from "@/public/ar-pose-guide.png";
import shoulderGuide from "@/public/ar-shoulder-guide.png";
import sleeveGuide from "@/public/ar-sleeve-guide.png";
import {M_TO_IN} from "../lib/bodyFit";
import {ID_CARD_LONG_EDGE_M} from "../lib/calibration";
import type {AcceptedCapture} from "../lib/measurementCapture";
import type {FramePoint, MeasurementFrame} from "../lib/measurementFrame";
import {CardMagnifier} from "./CardMagnifier";

type Props = {
  fullscreen: boolean;
  captureFrame: () => MeasurementFrame | null;
  accepted: AcceptedCapture | null;
  onMeasuringChange: (measuring: boolean) => void;
  onAccept: (capture: AcceptedCapture, cardFraction: number) => void;
};

type MarkingPhase = "card" | "shoulders" | "torso" | "sleeve";
type Phase = MarkingPhase | "review";
type MarkingGuide = {
  title: string;
  instruction: string;
  illustration?: {src: StaticImageData; alt: string};
};
type PointIndex = 0 | 1;
type PointPair = [FramePoint | null, FramePoint | null];
type Drag = {
  phase: MarkingPhase;
  index: PointIndex;
  pointerId: number;
  offset: FramePoint;
};

const MOBILE_HEADER = "shrink-0 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[calc(3.5rem+env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-2";
const MOBILE_BAR = "mt-auto shrink-0 border-t bg-popover pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]";

function subscribeToViewport(change: () => void) {
  const viewport = window.visualViewport ?? window;
  viewport.addEventListener("resize", change);
  return () => viewport.removeEventListener("resize", change);
}

const MARKING_GUIDES: Record<Exclude<MarkingPhase, "card">, MarkingGuide> = {
  shoulders: {
    title: "2. Mark your shoulders",
    instruction: "Tap the two outer shoulder points where a shirt’s shoulder seams meet your upper arms.",
    illustration: {
      src: shoulderGuide,
      alt: "Crosshairs on the two outer shoulder points where the sleeves join the shirt.",
    },
  },
  torso: {
    title: "3. Mark your torso",
    instruction: "Tap the center of your torso at collarbone level, then tap directly below it at hip level.",
  },
  sleeve: {
    title: "4. Mark your sleeve",
    instruction: "Tap the outer shoulder of your free arm, then tap the wrist where you want the cuff to end.",
    illustration: {
      src: sleeveGuide,
      alt: "A line from the shoulder to a cuff crosshair at the wrist of the free arm.",
    },
  },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
function pixelSpan([first, second]: PointPair): number {
  return first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
}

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
  const [points, setPoints] = useState<Record<MarkingPhase, PointPair>>({
    card: [null, null],
    shoulders: [null, null],
    torso: [null, null],
    sleeve: [null, null],
  });
  const [keyboardPoint, setKeyboardPoint] = useState<FramePoint | null>(null);
  const [magnifiedIndex, setMagnifiedIndex] = useState<PointIndex | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const cardPixels = pixelSpan(points.card);
  const scale = cardPixels >= 2 ? ID_CARD_LONG_EDGE_M / cardPixels : 0;
  const shoulderWidth = pixelSpan(points.shoulders) * scale;
  const torsoLength = pixelSpan(points.torso) * scale;
  const sleeveLength = pixelSpan(points.sleeve) * scale;
  const ready = shoulderWidth > 0 && torsoLength > 0 && sleeveLength > 0;
  const activePoints = phase === "review" ? null : points[phase];
  const magnifiedPoint = magnifiedIndex === null ? null : points.card[magnifiedIndex];
  const liveReadouts = {
    shoulders: {label: "Shoulder width", metres: shoulderWidth},
    torso: {label: "Body torso length", metres: torsoLength},
    sleeve: {label: "Sleeve length", metres: sleeveLength},
  };
  const liveReadout = phase === "card" || phase === "review" ? null : liveReadouts[phase];
  const markingGuide = phase === "card" || phase === "review" ? null : MARKING_GUIDES[phase];
  const radius = Math.min(frame.width, frame.height) * 0.018;

  function goToStep(next: Phase) {
    drag.current = null;
    setPhase(next);
    setGuideOpen(next === "shoulders" || next === "sleeve");
    setMagnifiedIndex(null);
    setKeyboardPoint(null);
  }

  function framePoint(event: PointerEvent<SVGElement>): FramePoint | null {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }

  function placePoint(point: FramePoint) {
    if (phase === "review") return;
    setPoints((current) => {
      const [first, second] = current[phase];
      if (second) return current;
      return {...current, [phase]: first ? [first, point] : [point, null]};
    });
  }

  function withinFrame(point: FramePoint): FramePoint {
    return {x: clamp(point.x, 0, frame.width), y: clamp(point.y, 0, frame.height)};
  }

  function move(phase: MarkingPhase, index: PointIndex, point: FramePoint) {
    const next = withinFrame(point);
    setPoints((current) => ({
      ...current,
      [phase]: index === 0 ? [next, current[phase][1]] : [current[phase][0], next],
    }));
  }

  function startDrag(event: PointerEvent<SVGElement>, index: PointIndex, origin: FramePoint) {
    if (phase === "review" || !activePoints?.[1] || event.button !== 0 || drag.current) return;
    const point = framePoint(event);
    if (!point) return;
    event.stopPropagation();
    drag.current = {phase, index, pointerId: event.pointerId, offset: {x: point.x - origin.x, y: point.y - origin.y}};
    if (fullscreen && phase === "card") setMagnifiedIndex(index);
    svgRef.current?.setPointerCapture(event.pointerId);
  }

  function stopDrag(event: PointerEvent<SVGElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setMagnifiedIndex(null);
  }

  function shiftedPoint(event: KeyboardEvent<SVGElement>, point: FramePoint): FramePoint | null {
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case "ArrowLeft": return {...point, x: point.x - step};
      case "ArrowRight": return {...point, x: point.x + step};
      case "ArrowUp": return {...point, y: point.y - step};
      case "ArrowDown": return {...point, y: point.y + step};
      default: return null;
    }
  }

  function markWithKeyboard(event: KeyboardEvent<SVGElement>) {
    if (event.target !== event.currentTarget || activePoints?.[1]) return;
    const origin = keyboardPoint ?? {x: frame.width / 2, y: frame.height / 2};
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      placePoint(origin);
      setKeyboardPoint(null);
      return;
    }
    const next = shiftedPoint(event, origin);
    if (next) {
      event.preventDefault();
      setKeyboardPoint(withinFrame(next));
    }
  }

  function marker(index: PointIndex, point: FramePoint) {
    if (phase === "review") return null;
    const crosshairSize = radius / 2;
    const crosshair = `M ${-crosshairSize} 0 H ${crosshairSize} M 0 ${-crosshairSize} V ${crosshairSize}`;
    return (
      <g transform={`translate(${point.x} ${point.y})`} role="button" tabIndex={0}
        aria-label={`Adjust ${phase} point ${index + 1}`} className="group cursor-grab"
        onPointerDown={(event) => startDrag(event, index, point)}
        onKeyDown={(event) => {
          const next = shiftedPoint(event, point);
          if (next) {
            event.preventDefault();
            move(phase, index, next);
          }
        }}>
        <circle r={radius} fill="transparent" stroke="transparent" strokeWidth={fullscreen ? 16 : 0} vectorEffect="non-scaling-stroke" />
        <path d={crosshair} fill="none" stroke="white" strokeWidth={4} vectorEffect="non-scaling-stroke" pointerEvents="none" />
        <path d={crosshair} fill="none" stroke="#047857" strokeWidth={2} vectorEffect="non-scaling-stroke"
          pointerEvents="none" className="group-focus:stroke-blue-600" />
      </g>
    );
  }

  function confirm() {
    if (!ready) return;
    onAccept({
      waistInches,
      values: {
        body: {marked: true, shoulderWidth, torsoLength, sleeveLength},
        shoulderIn: shoulderWidth * M_TO_IN,
        torsoIn: torsoLength * M_TO_IN,
        sleeveIn: sleeveLength * M_TO_IN,
      },
    }, cardPixels / frame.width);
  }

  const readout = liveReadout && (
    <p className="flex items-baseline justify-between gap-4 text-sm">
      <span>{liveReadout.label}</span>
      <strong aria-live="polite" className="tabular-nums">
        {liveReadout.metres > 0 ? `${(liveReadout.metres * M_TO_IN).toFixed(1)} in` : "Unmeasured"}
      </strong>
    </p>
  );

  const cardInstructions = (
    <>
      <p>Tap both ends of the same long edge of the card, then select <strong>Confirm card</strong>.</p>
      <p>Drag a crosshair to fine-tune either point. With a keyboard, focus the photo, use the arrow keys, and press Enter to place a point.</p>
    </>
  );

  return (
    <>
      {fullscreen && phase === "card" && (
        <MobileMarkingGuide key={phase} title="1. Mark the card">
          <div className="space-y-1">{cardInstructions}</div>
        </MobileMarkingGuide>
      )}
      {fullscreen && markingGuide && (
        <MobileMarkingGuide key={phase} title={markingGuide.title}>
          <p>{markingGuide.instruction}</p>
          {markingGuide.illustration && (
            <Image src={markingGuide.illustration.src} alt={markingGuide.illustration.alt} sizes="(max-width: 480px) 85vw, 20rem"
              className="mx-auto mt-2 h-auto max-h-44 w-full max-w-80 rounded-md object-contain" />
          )}
        </MobileMarkingGuide>
      )}
      {!fullscreen && phase === "card" && (
        <div className="space-y-1 text-sm">
          <h3 className="font-medium">1. Mark the card</h3>
          {cardInstructions}
        </div>
      )}
      {!fullscreen && markingGuide && (
        <>
          <div className="space-y-1 text-sm">
            <h3 ref={stepTitleRef} tabIndex={-1} className="font-medium">{markingGuide.title}</h3>
            <p>{markingGuide.instruction}</p>
          </div>
          {markingGuide.illustration && <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                stepTitleRef.current?.focus();
              }}>
              <DialogHeader>
                <DialogTitle>{markingGuide.title}</DialogTitle>
                <DialogDescription>{markingGuide.instruction}</DialogDescription>
              </DialogHeader>
              <Image src={markingGuide.illustration.src} alt={markingGuide.illustration.alt} sizes="(max-width: 640px) 90vw, 350px"
                className="h-auto max-h-[50dvh] w-full rounded-md object-contain" />
              <DialogFooter>
                <Button onClick={() => setGuideOpen(false)}>Start marking</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>}
        </>
      )}
      {phase === "review" && <p className={fullscreen ? MOBILE_HEADER : "text-sm"}>5. Review the measurements. Select <strong>{fullscreen ? "Back" : "Back to sleeve"}</strong> to make adjustments or <strong>Start try-on</strong> to continue.</p>}
      {phase !== "review" && (
        <div className={fullscreen ? "relative min-h-0 flex-1 overflow-hidden bg-black" : undefined}>
          <svg ref={svgRef} viewBox={`0 0 ${frame.width} ${frame.height}`}
            className={fullscreen ? "absolute inset-0 size-full touch-none" : "block max-h-[58dvh] w-full touch-none"}
            aria-label="Frozen camera frame. Use arrow keys to position the cursor and Enter to place a point."
            tabIndex={0}
            onKeyDown={markWithKeyboard}
            onBlur={() => setKeyboardPoint(null)}
            onPointerDown={(event) => {
              if (event.button !== 0 || drag.current) return;
              const point = framePoint(event);
              if (point && point.x >= 0 && point.y >= 0 && point.x <= frame.width && point.y <= frame.height) {
                setKeyboardPoint(null);
                placePoint(point);
              }
            }}
            onPointerMove={(event) => {
              const active = drag.current;
              if (!active || active.pointerId !== event.pointerId) return;
              const point = framePoint(event);
              if (!point) return;
              move(active.phase, active.index, {x: point.x - active.offset.x, y: point.y - active.offset.y});
            }}
            onPointerUp={stopDrag}
            onPointerCancel={stopDrag}
            onLostPointerCapture={stopDrag}>
            <image href={frame.image} width={frame.width} height={frame.height} />
            {activePoints?.[0] && activePoints[1] && (
              <line x1={activePoints[0].x} y1={activePoints[0].y} x2={activePoints[1].x} y2={activePoints[1].y}
                stroke="#34d399" strokeWidth={3} vectorEffect="non-scaling-stroke" pointerEvents="none" />
            )}
            {activePoints?.[0] && marker(0, activePoints[0])}
            {activePoints?.[1] && marker(1, activePoints[1])}
            {keyboardPoint && (
              <circle cx={keyboardPoint.x} cy={keyboardPoint.y} r={radius / 2} fill="none" stroke="white"
                strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />
            )}
          </svg>
          {fullscreen && phase === "card" && magnifiedPoint && <CardMagnifier frame={frame} point={magnifiedPoint} />}
        </div>
      )}
      {!fullscreen && readout}
      {phase === "review" && (
        <div className={fullscreen ? "px-3" : undefined}>
          <Measurements shoulder={shoulderWidth * M_TO_IN} torso={torsoLength * M_TO_IN} sleeve={sleeveLength * M_TO_IN} waist={waistInches} />
        </div>
      )}
      <DialogFooter className={fullscreen ? `mx-0 mb-0 flex-col gap-1 rounded-none sm:flex-col ${MOBILE_BAR}` : undefined}>
        {fullscreen && readout}
        <div className={fullscreen ? "flex flex-wrap items-center gap-2 [&>button:last-child]:ml-auto" : "contents"}>
          <Button variant="outline" onClick={onRetake}>{fullscreen ? "Retake" : "Retake frame"}</Button>
          {phase === "card" && <Button disabled={scale === 0} onClick={() => goToStep("shoulders")}>Confirm card</Button>}
          {phase === "shoulders" && <Button type="button" variant="outline" onClick={() => goToStep("card")}>{fullscreen ? "Back" : "Back to card"}</Button>}
          {phase === "shoulders" && <Button disabled={shoulderWidth <= 0} onClick={() => goToStep("torso")}>{fullscreen ? "Continue" : "Continue to torso"}</Button>}
          {phase === "torso" && <Button type="button" variant="outline" onClick={() => goToStep("shoulders")}>{fullscreen ? "Back" : "Back to shoulders"}</Button>}
          {phase === "torso" && <Button disabled={torsoLength <= 0} onClick={() => goToStep("sleeve")}>{fullscreen ? "Continue" : "Continue to sleeve"}</Button>}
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

export function MeasurementCapture({fullscreen, captureFrame, accepted, onMeasuringChange, onAccept}: Props) {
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
    const timer = window.setTimeout(() => {
      if (countdown > 1) {
        setCountdown(countdown - 1);
        return;
      }

      const captured = captureFrame();
      setFrame(captured);
      setRetry(!captured);
      setCountdown(null);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, captureFrame]);

  function changeOpen(next: boolean) {
    setOpen(next);
    setFrame(null);
    setCountdown(null);
    setRetry(false);
    setViewing(next && accepted !== null);
    onMeasuringChange(next && accepted === null);
    if (next) setWaistInput(accepted?.waistInches?.toString() ?? "");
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
            {countdown !== null ? `Capture in ${countdown}. Hold the card flat and keep your free arm angled down and out.`
              : retry ? "The camera frame wasn’t available. Wait for the camera preview, then start the countdown again."
              : frame ? "Your frame is frozen. You can put the card down."
              : viewing ? "These measurements are used for garment fit."
              : "Take one photo, mark the card, and tap your measurement points on the frozen image."}
          </DialogDescription>
        </DialogHeader>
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
        {frame && <FrameEditor frame={frame} waistInches={waist} fullscreen={fullscreen} onRetake={() => setFrame(null)} onAccept={(capture, cardFraction) => {
          onAccept(capture, cardFraction);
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
