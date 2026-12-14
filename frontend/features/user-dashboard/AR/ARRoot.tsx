"use client";

import {useCallback, useMemo, useRef, useState} from "react";
import {X} from "lucide-react";
import {Portal} from "radix-ui";
import WebCam, {type WebcamHandle} from "./components/WebCam";
import {MeasurementCapture} from "./components/MeasurementCapture";
import {CriterionSelect, FitToast, SizePicker, TrackingHud} from "./components/Hud";
import {AR_FOCUS} from "./components/tones";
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

export function ARRoot(props: ARProps) {
  return (
    <Portal.Root className="contents">
      <ARModal {...props} />
    </Portal.Root>
  );
}

/**
 * AR virtual try-on. Split into hooks (renderer, garment, pose, calibration)
 * and presentational components; this file only wires state and layout.
 */
function ARModal({modelUrl, sizes, sizeMeasurements, category, onClose}: ARProps) {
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
    frameRequest,
    modelUrl,

    containerRef: threeContainerRef,
    webcamRef,
    poseDebugRef,
    calibrationFactor,
    calibrationSample,
    setStatus,
  });

  return (
    <>
      <div className="fixed inset-0 z-50 hidden bg-black lg:block" aria-hidden />
      {/* Full-screen on mobile, centered 16:9 modal on desktop (lg+). */}
      <div className="fixed inset-0 z-50 h-dvh overflow-hidden bg-black lg:inset-auto lg:left-1/2 lg:top-1/2 lg:h-[min(85vh,52vw)] lg:aspect-video lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-xl lg:shadow-2xl lg:ring-1 lg:ring-white/10">
        <button
          onClick={() => onClose((prev) => !prev)}
          aria-label="Close AR try-on"
          className={`absolute right-[max(1rem,env(safe-area-inset-right))] top-[max(1rem,env(safe-area-inset-top))] z-40 flex size-10 items-center justify-center rounded-lg border border-white/10 bg-black/55 text-white shadow-lg transition-colors hover:bg-black/70 ${AR_FOCUS}`}
        >
          <X className="size-5" />
        </button>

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
          <MeasurementCapture key={cameraSession} requestRef={frameRequest} accepted={accepted}
            onMeasuringChange={setMeasuring}
            onAccept={(capture, factor) => {
              calibrationFactor.current = factor;
              setPickedSize(null);
              setDismissedWarning(null);
              setAccepted(capture);
            }} />
        </div>
      </div>
    </>
  );
}
