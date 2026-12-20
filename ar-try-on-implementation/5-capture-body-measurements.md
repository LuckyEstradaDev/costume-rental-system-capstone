# 5. Calculate body measurements

[Previous](4-load-and-render-garment.md)

The card’s 85.6 mm width establishes the snapshot scale. Marked points produce the measurements in inches. The original tracked shoulder span supplies a separate scale for live rendering.

### lib/bodyMeasurements.js — Converts marked distances into inches using the card

**Code** - `features/try-on/lib/bodyMeasurements.js`

```js
export const prompts = ["Left end of card", "Right end of card", "Left shoulder seam",
    "Right shoulder seam", "Collarbone", "Hip level", "Free wrist"];
export function calculateMeasurements(frame, points, waist) {
    if (points.length !== prompts.length)
        return null;
    const [cardLeft, cardRight, left, right, collar, hip, wrist] = points;
    const cardPixels = cardRight.x - cardLeft.x;
    const torsoPixels = hip.y - collar.y;
    if (cardPixels < 2 || right.x <= left.x || torsoPixels <= 0 ||
        (wrist.x >= left.x && wrist.x <= right.x))
        return null;
    const metresPerPixel = 0.0856 / cardPixels;
    const inchesPerPixel = metresPerPixel / 0.0254;
    const shoulder = wrist.x < left.x ? left : right;
    const scale = (frame.shoulders[1].x - frame.shoulders[0].x) * metresPerPixel / frame.shoulderM;
    const waistInches = waist.trim() === "" ? null : Number(waist);
    if (waistInches !== null && (!Number.isFinite(waistInches) || waistInches <= 0))
        return null;
    return {
        shoulderInches: (right.x - left.x) * inchesPerPixel,
        torsoInches: torsoPixels * inchesPerPixel,
        sleeveInches: Math.hypot(wrist.x - shoulder.x, wrist.y - shoulder.y) * inchesPerPixel,
        waistInches,
        calibrationFactor: Number.isFinite(scale) && scale >= 0.2 && scale <= 5 ? scale : 1,
    };
}
```

[Next](6-evaluate-fit-and-show-feedback.md)
