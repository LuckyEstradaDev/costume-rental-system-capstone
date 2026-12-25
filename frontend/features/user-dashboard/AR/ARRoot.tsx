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
import {POSE_HOLD_MS} from "./config";
import {computeCalibration} from "./lib/calibration";
import {freezeMeasurementFrame} from "./lib/measurementFrame";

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

/**
 * AR virtual try-on. Split into hooks (renderer, garment, pose, calibration)
 * and presentational components; this file only wires state and layout.
 */
function ARScene({modelUrl, sizes, sizeMeasurements, category, fullscreen}: Omit<ARProps, "onClose"> & {fullscreen: boolean}) {
  const webcamRef = useRef<WebcamHandle | null>(null);
  const threeContainerRef = useRef<HTMLDivElement | null>(null);
  const poseDebugRef = useRef<HTMLCanvasElement | null>(null);
  const calibrationFactor = useRef(1);
  const calibrationSample = useRef<CalibrationSample>({capturedAt: 0, shoulderM: null, shoulderFrac: null, cosYaw: 0});
  const capturedPose = useRef<CalibrationSample | null>(null);
  const [cameraSession, setCameraSession] = useState(0);

  const captureFrame = useCallback(() => {
    const frame = freezeMeasurementFrame(webcamRef.current?.video);
    const sample = calibrationSample.current;
    capturedPose.current = frame && performance.now() - sample.capturedAt <= POSE_HOLD_MS ? sample : null;
    return frame;
  }, []);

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

  function beginMeasurement() {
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
    modelUrl,

    containerRef: threeContainerRef,
    webcamRef,
    poseDebugRef,
    calibrationFactor,
    calibrationSample,
    setStatus,
  });

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        <div className="absolute inset-0">
          <WebCam ref={webcamRef} onStatusChange={setStatus} onCameraReady={() => {
            capturedPose.current = null;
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

      <div className="absolute bottom-[calc(4rem+env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40">
        <MeasurementCapture key={cameraSession} captureFrame={captureFrame} accepted={accepted} fullscreen={fullscreen}
          onMeasuringChange={setMeasuring}
          onAccept={(capture, cardFraction) => {
            const pose = capturedPose.current;
            const overlayCalibration = pose?.shoulderFrac && pose.shoulderM
              ? computeCalibration({refFrac: cardFraction, shoulderFrac: pose.shoulderFrac, mediapipeShoulderM: pose.shoulderM})
              : null;
            calibrationFactor.current = overlayCalibration?.factor ?? 1;
            setPickedSize(null);
            setDismissedWarning(null);
            setAccepted(capture);
          }} />
      </div>
    </div>
  );
}
