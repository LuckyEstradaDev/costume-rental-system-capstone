# 4. Freeze a measurement frame

[Previous](3-track-pose-and-project-landmarks.md)

The pose loop uses this callback to return one mirrored image. Both shoulders, both hips, and at least one wrist must be visible. Check the card visually before marking.

### lib/measurementFrame.js — Freezes a mirrored camera frame with visible landmarks

**Code** - `features/try-on/lib/measurementFrame.js`

```js
import { SHOULDER_VIS_MIN } from "../config";
export function freezeMeasurementFrame(video, pose, shoulderM) {
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height)
        return null;
    function point(index) {
        const p = pose[index];
        if (!p || p.visibility < SHOULDER_VIS_MIN || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)
            return null;
        return { x: (1 - p.x) * width, y: p.y * height };
    }
    const left = point(11);
    const right = point(12);
    const leftHip = point(23);
    const rightHip = point(24);
    if (!left || !right || !leftHip || !rightHip || !(point(15) || point(16)))
        return null;
    if (leftHip.y + rightHip.y <= left.y + right.y || left.x === right.x)
        return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context)
        return null;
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

[Next](5-capture-body-measurements.md)
