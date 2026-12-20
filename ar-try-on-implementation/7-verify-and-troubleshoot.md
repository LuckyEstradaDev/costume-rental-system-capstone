# 7. Connect the feature to your screen

[Previous](6-evaluate-fit-and-show-feedback.md)

Place the component on an existing screen. Before measuring, hold the card flat against your upper chest with your free arm angled out. On acceptance, the calibrated renderer is revealed. Stop unmounts the camera and tracking loops.

### ARTryOn.jsx — Connects the preview, measurement editor, and controls

**Code** - `features/try-on/ARTryOn.jsx`

```jsx
"use client";
import { useEffect, useRef, useState } from "react";
import WebCam from "./components/WebCam";
import { MeasurementCapture } from "./components/MeasurementCapture";
import { createRuntime } from "./runtime";
import { useRenderer } from "./hooks/useRenderer";
import { useGarmentModel } from "./hooks/useGarmentModel";
import { usePoseTracking } from "./hooks/usePoseTracking";
export function ARTryOn({ modelUrl = "/models/barong.glb" }) {
    const [open, setOpen] = useState(false);
    return open ? <Session modelUrl={modelUrl} onStop={() => setOpen(false)}/> :
        <button type="button" onClick={() => setOpen(true)}>Start AR</button>;
}
function Session({ modelUrl, onStop }) {
    const webcam = useRef(null);
    const canvas = useRef(null);
    const request = useRef(null);
    const timeout = useRef(undefined);
    const [runtime] = useState(() => createRuntime({ current: 1 }, {
        current: { capturedAt: 0, shoulderM: null, shoulderFrac: null, cosYaw: 0 },
    }));
    const [status, setStatus] = useState("Starting camera…");
    const [captureStatus, setCaptureStatus] = useState("");
    const [pending, setPending] = useState(false);
    const [frame, setFrame] = useState(null);
    const [measurement, setMeasurement] = useState(null);
    useRenderer(runtime, canvas, webcam);
    useGarmentModel(runtime, modelUrl, setStatus);
    usePoseTracking(runtime, webcam, setStatus, request);
    useEffect(() => () => window.clearTimeout(timeout.current), []);
    function capture() {
        setFrame(null);
        setPending(true);
        setCaptureStatus("Hold the card flat against your chest.");
        const finish = (snapshot) => {
            window.clearTimeout(timeout.current);
            request.current = null;
            setPending(false);
            setFrame(snapshot);
            setCaptureStatus(snapshot ? "" : "Keep shoulders, hips, and a wrist in view, then try again.");
        };
        request.current = finish;
        timeout.current = window.setTimeout(() => finish(null), 2000);
    }
    return (<section>
      <p role="status">{status || (pending ? "Capturing…" : "Tracking pose")}</p>
      <p role="status">{captureStatus}</p>
      <div hidden={!!frame} style={{ position: "relative" }}>
        <WebCam ref={webcam} onStatusChange={setStatus}/>
        <div ref={canvas} hidden={!measurement} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}/>
      </div>
      {frame ? <MeasurementCapture frame={frame} onRetake={capture} onAccept={(value) => {
                runtime.refs.calibrationFactor.current = value.calibrationFactor;
                setMeasurement(value);
                setFrame(null);
            }}/> : <button type="button" disabled={pending} onClick={capture}>Measure body</button>}
      <button type="button" onClick={onStop}>Stop AR</button>
    </section>);
}
```

```jsx
import { ARTryOn } from "../features/try-on/ARTryOn";
// Inside an existing screen
<ARTryOn modelUrl="/models/barong.glb"/>;
```

Check camera denial, pose loss, capture and retake, and closing the preview. Compare two captures with manual measurements to assess repeatability.

[Back to step 1](1-prepare-garment-and-inventory.md)
