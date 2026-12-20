# 6. Mark and review the frozen frame

[Previous](5-capture-body-measurements.md)

Click or tap the image in the order shown. Undo corrects the last mark, Retake captures a new frame, and Accept returns the result to the live preview.

### components/MeasurementCapture.jsx — Guides marking and reviews the measured values

**Code** - `features/try-on/components/MeasurementCapture.jsx`

```jsx
import { useState } from "react";
import { calculateMeasurements, prompts } from "../lib/bodyMeasurements";
export function MeasurementCapture({ frame, onAccept, onRetake }) {
    const [points, setPoints] = useState([]);
    const [waist, setWaist] = useState("");
    const result = calculateMeasurements(frame, points, waist);
    return (<section aria-label="Body measurement">
      <p aria-live="polite">{prompts[points.length] ?? "Review your measurements."}</p>
      <img src={frame.image} alt="Frozen camera frame for marking" style={{ maxWidth: "100%" }} onClick={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const point = {
                x: (event.clientX - bounds.left) * frame.width / bounds.width,
                y: (event.clientY - bounds.top) * frame.height / bounds.height,
            };
            setPoints((previous) => previous.length < prompts.length ? [...previous, point] : previous);
        }}/>
      <p><label>Waist (inches, optional) <input type="number" min="0" step="any" value={waist} onChange={(event) => setWaist(event.target.value)}/></label></p>
      {result && <p>Shoulder: {result.shoulderInches.toFixed(1)} in. Torso: {result.torsoInches.toFixed(1)} in. Sleeve: {result.sleeveInches.toFixed(1)} in.</p>}
      {points.length === prompts.length && !result && <p>Check your points and waist entry.</p>}
      <button type="button" disabled={!points.length} onClick={() => setPoints((value) => value.slice(0, -1))}>Undo mark</button>
      <button type="button" onClick={onRetake}>Retake</button>
      <button type="button" disabled={!result} onClick={() => { if (result)
        onAccept(result); }}>Accept</button>
    </section>);
}
```

[Next](7-verify-and-troubleshoot.md)
