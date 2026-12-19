# 6. Size evaluation and fit feedback

[Previous](5-capture-body-measurements.md)

## Measurements, size selection, and fit rules

### Define body measurements

`BodyMeasurements` holds shoulder, torso, and sleeve lengths in metres. The `marked` flag identifies values taken from the editor before they are compared with the garment measurements below.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L1)

```ts
/**
 * Body measurement + outfit fit helpers.
 *
 * Pure functions only (no React, no three.js) so the numbers are easy to tune.
 * Sizing is judged in INCHES — the unit the outfit's own measurements are
 * stored in. MediaPipe reports the body in metres, so the camera reading is
 * converted exactly once, at the inch boundary (`bideltoidFromJoint`).
 */

export type Point3 = {x: number; y: number; z: number};

/** A landmark that may carry a MediaPipe visibility score (0-1). */
type MeasuredPoint = Point3 & {visibility?: number};

export type BodyMeasurements = {
  marked?: true;
  /** shoulder joint (landmark 11) to shoulder joint (landmark 12), metres */
  shoulderWidth: number;
  /**
   * mid-shoulder to mid-hip, metres.
   * `null` when the hips are out of frame — only the length check is skipped.
   */
  torsoLength: number | null;
  /** shoulder -> elbow -> wrist along the arm (metres), averaged over visible arms. */
  sleeveLength: number | null;
};

```

### Define garment measurements by size

Garment measurements are keyed by size and stored in inches. A size's values supply the comparisons that become individual fit criteria.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L28)

```ts
/**
 * Real garment measurements for one size, as stored on the outfit (inches).
 * `chest` is a circumference; `shoulder` and `sleeveLength` are flat lengths.
 */
export type GarmentMeasurements = {
  waist?: number;
  chest?: number;
  bust?: number;
  shoulder?: number;
  sleeveLength?: number;
  outfitLength?: number;
};

/** Per-size garment measurements, keyed by the size label (e.g. "M"). */
export type GarmentSizeMap = Record<string, GarmentMeasurements>;

```

### Define fit criteria and verdicts

Each criterion carries a result, display label, warning text, and an estimated flag. The outfit category determines which of those criteria the fit result includes.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L44)

```ts
export const FIT_CRITERION_KEYS = ["shoulder", "waist", "sleeve", "length"] as const;

export type FitCriterionKey = (typeof FIT_CRITERION_KEYS)[number];

export type FitCriterionKind =
  | "fits"
  | "too-tight"
  | "too-loose"
  | "too-short"
  | "too-long"
  | "unknown";

export type FitCriterionTone = "red" | "amber" | "green" | "neutral";

export type FitCriterion = {
  key: FitCriterionKey;
  kind: FitCriterionKind;
  /** short label for the always-on HUD chip */
  label: string;
  /** detailed warning text, or null when there is nothing to warn about */
  detail: string | null;
  tone: FitCriterionTone;
  /**
   * True when the verdict leaned on a generic chart instead of the outfit's
   * real measurement.
   */
  estimated: boolean;
};

export type FitResult = {
  /** estimated clothing size, e.g. "M" */
  size: string | null;
  criteria: FitCriterion[];
};

```

### Set default sizes and long-cut categories

A default size list is available when no list is supplied. Long-cut categories use fewer criteria, while the shoulder chart below gives the estimator its standard size ranges.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L79)

```ts
/**
 * Fallback outfit description, used only when the caller passes no size list
 * at all. `sizes` drives the fit warning.
 */
export const OUTFIT = {
  name: "Classic Tee",
  sizes: ["S", "M", "L"] as const,
};

/**
 * Categories whose sleeve and hem are cut long on purpose. Gowns and dresses
 * accept being long, so sleeve/length verdicts are not judged for them.
 */
export const LONG_CUT_CATEGORIES = [
  "Gown",
  "Dress",
  "Cocktail Dress",
  "Debut Gown",
  "Wedding Gown",
  "Bridesmaid Dress",
  "Flower Girl Dress",
  "Filipiniana",
] as const;

const LONG_CUT_LOWER = new Set(
  LONG_CUT_CATEGORIES.map((category) => category.toLowerCase()),
);

/** True when the category's sleeve/length verdicts should be hidden. */
export function isLongCutCategory(category?: string | null): boolean {
  return !!category && LONG_CUT_LOWER.has(category.trim().toLowerCase());
}

```

### Define the shoulder chart and size labels

The chart maps shoulder widths to size labels and provides midpoint widths for estimates. The conversion helpers put body measurements in the chart's units.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L112)

```ts
/** Standard body shoulder-width chart (inches). Ordered widest first. */
const SIZE_CHART: Array<{size: string; minShoulder: number}> = [
  {size: "XL", minShoulder: 19},
  {size: "L", minShoulder: 17.5},
  {size: "M", minShoulder: 16},
  {size: "S", minShoulder: 14.5},
  {size: "XS", minShoulder: 0},
];

export const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

function sizeRank(size: string): number {
  const label = size.trim().toUpperCase();
  return SIZE_ORDER.indexOf(label === "2XL" ? "XXL" : label);
}

/** Shoulder-width midpoint per size (inches), used when garment measurements are missing. */
export const SIZE_MIDPOINT: Record<string, number> = {
  XS: 13.5,
  S: 15.25,
  M: 16.75,
  L: 18.25,
  XL: 20.25,
};

```

### Convert units and apply shoulder and sleeve allowances

The code converts between metres and inches and applies allowances for measurements taken from body joints. The resulting widths and lengths can be judged using the fit thresholds below.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L137)

```ts
/** MediaPipe reports metres; the sizing layer judges in inches. */
export const M_TO_IN = 1 / 0.0254;

/** Inches to metres, for turning a garment measurement into model units. */
const M_TO_M = 0.0254;

/** One decimal place, for turning a measurement into a toast number. */
const inches = (value: number) => Math.round(value * 10) / 10;

/**
 * MediaPipe's shoulder landmarks (11/12) are the shoulder *joints*, which sit
 * inside the outer deltoid — where a garment's shoulder seam lands. Add the
 * per-side gap here (in total inches) to reach the seam-to-seam width before
 * comparing against the size chart or a garment's measurement.
 *
 * Currently 4: a tailoring-style allowance added to the joint span before
 * comparing against the size chart or a garment's measurement.
 */
export const SHOULDER_JOINT_TO_BIDELTOID_IN = 4;

/**
 * Tailoring-style sleeve allowance, in inches. The tracked arm path runs from
 * the shoulder joint, not the garment seam, so this readjustment is added
 * before comparing against a garment's sleeve measurement.
 */
export const SLEEVE_LENGTH_ADJUSTMENT_IN = 3;

export function adjustedSleeveIn(sleeveLengthM: number): number {
  return sleeveLengthM * M_TO_IN + SLEEVE_LENGTH_ADJUSTMENT_IN;
}

```

### Set fit thresholds and find shoulder size bands

The tolerance constants define acceptable differences, and the chart helpers find the bounds of a shoulder size band. The size estimator uses those bands to decide when to change its recommendation.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L168)

```ts
/**
 * Fit tolerance, in inches. A garment whose measurement sits within this
 * distance of the body (either direction) still counts as a fit.
 */
const FIT_TOLERANCE_IN = 2;
const STRUCTURED_SHOULDER_TOLERANCE_IN = 0.5;
const STRUCTURED_CATEGORIES = new Set(["suit", "coat and tie", "tuxedo"]);

/** Minimum world-landmark visibility before a measurement is trusted. */
const MEASURE_VIS_MIN = 0.6;

/**
 * Deadband so a measurement sitting right on a size boundary does not make the
 * chip flicker between two letters.
 */
const SIZE_HYSTERESIS = 0.25;

function rawSize(shoulderWidth: number): string {
  for (const entry of SIZE_CHART) {
    if (shoulderWidth >= entry.minShoulder) return entry.size;
  }
  return "XS";
}

/** Lower/upper shoulder-width bounds of a size letter. */
function sizeBand(size: string): {lo: number; hi: number} {
  const lo = SIZE_CHART.find((entry) => entry.size === size)?.minShoulder ?? 0;
  const hi = SIZE_CHART.filter((entry) => entry.minShoulder > lo).reduce(
    (smallest, entry) => Math.min(smallest, entry.minShoulder),
    Number.POSITIVE_INFINITY,
  );
  return {lo, hi};
}

```

### Estimate a size and stabilize changes near a boundary

The estimator picks a size from the shoulder chart and can keep a previous size near a boundary. The next helper filters and orders the sizes available for this outfit.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L202)

```ts
/**
 * Maps body shoulder width (inches, seam-to-seam — run the raw MediaPipe joint
 * span through `bideltoidFromJoint` first) to a clothing size.
 * Pass the previously shown size to get a small deadband around boundaries.
 */
export function sizeFromShoulderWidth(
  shoulderWidth: number,
  previousSize?: string | null,
): string {
  const size = rawSize(shoulderWidth);
  if (!previousSize || previousSize === size) return size;
  if (Math.abs(SIZE_ORDER.indexOf(size) - SIZE_ORDER.indexOf(previousSize)) !== 1) {
    return size;
  }

  const band = sizeBand(previousSize);
  const goingUp = SIZE_ORDER.indexOf(size) > SIZE_ORDER.indexOf(previousSize);
  const clearlyPastEdge = goingUp
    ? shoulderWidth > band.hi + SIZE_HYSTERESIS
    : shoulderWidth < band.lo - SIZE_HYSTERESIS;

  return clearlyPastEdge ? size : previousSize;
}

```

### Normalize offered sizes and convert shoulder measurements

The offered-size helper sorts recognized labels, and the shoulder helpers convert raw joint spans into garment-comparison widths. Size lookup then finds the corresponding garment measurements.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L226)

```ts
/**
 * Keeps only known sizes, sorted from smallest to largest.
 * `undefined` falls back to `OUTFIT.sizes`; an explicit empty list stays empty
 * (so filtering out unusable sizes cannot resurrect phantom defaults).
 */
export function normalizeOutfitSizes(sizes?: readonly string[]): string[] {
  if (sizes === undefined) return [...OUTFIT.sizes];
  const known = sizes.filter((size) => sizeRank(size) >= 0);
  return [...new Set(known)].sort(
    (a, b) => sizeRank(a) - sizeRank(b),
  );
}

/**
 * Converts MediaPipe's joint-to-joint shoulder span (metres) into the
 * seam-to-seam width a garment's "shoulder" measurement refers to, in INCHES.
 */
export function bideltoidFromJoint(shoulderWidthM: number): number {
  return shoulderWidthM * M_TO_IN + SHOULDER_JOINT_TO_BIDELTOID_IN;
}

/** Adds the tailor's seam allowance to a raw shoulder width (metres). */
export function shoulderWithAllowanceM(shoulderWidthM: number): number {
  return shoulderWidthM + SHOULDER_JOINT_TO_BIDELTOID_IN * M_TO_M;
}

```

### Find garment measurements and the nearest offered size

The lookup matches size labels without regard to case. When the estimated size is unavailable, the nearest-offered helper chooses an available label before measurements are compared.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L252)

```ts
/** Case-insensitive lookup of a size's garment measurements. */
function garmentFor(
  size: string,
  map?: GarmentSizeMap,
): GarmentMeasurements | undefined {
  if (!map) return undefined;
  const wanted = size.trim().toUpperCase();
  const key = Object.keys(map).find((k) => k.trim().toUpperCase() === wanted);
  return key ? map[key] : undefined;
}

const hasShoulder = (
  garment: GarmentMeasurements | undefined,
): garment is GarmentMeasurements & {shoulder: number} =>
  typeof garment?.shoulder === "number" && garment.shoulder > 0;

/** Offered size closest to the measured one (ties prefer the roomier size). */
function nearestOffered(target: string, offered: string[]): string {
  const targetIndex = sizeRank(target);
  return offered.reduce((best, size) => {
    const gap = Math.abs(sizeRank(size) - targetIndex);
    const bestGap = Math.abs(sizeRank(best) - targetIndex);
    if (gap < bestGap) return size;
    if (gap === bestGap && sizeRank(size) > sizeRank(best)) {
      return size;
    }
    return best;
  });
}

```

### Validate measurement values and define comparison inputs

A usable measurement must be finite and positive. The remaining types define the inputs for a fit comparison and the result returned when data is missing.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L282)

```ts
const positiveIn = (value?: number): number | null =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;

const noDataCriterion = (key: FitCriterionKey, name: string): FitCriterion => ({
  key,
  kind: "unknown",
  label: `${name} no data`,
  detail: null,
  tone: "neutral",
  estimated: false,
});

type CriterionComparison = {
  key: FitCriterionKey;
  name: string;
  bodyIn: number;
  garmentIn: number;
  smallToleranceIn?: number;
  small: {
    kind: "too-tight" | "too-short";
    tone: "red" | "amber";
    text: string;
  };
  large: {
    kind: "too-loose" | "too-long";
    tone: "red" | "amber";
    text: string;
  };
};

```

### Compare measurements using fit tolerances

The shared comparison returns a tight, loose, short, long, or fitting result based on the provided values and tolerances. Shoulder fit uses it with category-specific rules.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L312)

```ts
/** Compares one garment measurement against the body within the fit tolerance. */
function compareCriterion({
  key,
  name,
  bodyIn,
  garmentIn,
  smallToleranceIn = FIT_TOLERANCE_IN,
  small,
  large,
}: CriterionComparison): FitCriterion {
  if (garmentIn < bodyIn - smallToleranceIn) {
    return {
      key,
      kind: small.kind,
      label: `${name} ${small.kind === "too-tight" ? "too tight" : "too short"}`,
      detail: small.text,
      tone: small.tone,
      estimated: false,
    };
  }
  if (garmentIn > bodyIn + FIT_TOLERANCE_IN) {
    return {
      key,
      kind: large.kind,
      label: `${name} ${large.kind === "too-loose" ? "too loose" : "too long"}`,
      detail: large.text,
      tone: large.tone,
      estimated: false,
    };
  }
  return {key, kind: "fits", label: `${name} fits`, detail: null, tone: "green", estimated: false};
}

```

### Evaluate the garment's measured shoulder width

The measured shoulder criterion compares the chosen garment with the shopper's width and uses a narrower tolerance for certain structured garments. The chart fallback below covers sizes with missing shoulder data.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L345)

```ts
function shoulderFromGarment(
  garmentIn: number,
  bodyIn: number,
  size: string,
  structuredPilot: boolean,
): FitCriterion {
  const detail = `Size ${size} shoulders measure ${inches(garmentIn)} in; yours are ${inches(bodyIn)} in.`;
  const result = compareCriterion({
    key: "shoulder",
    name: "Shoulder",
    bodyIn,
    garmentIn,
    smallToleranceIn: structuredPilot ? STRUCTURED_SHOULDER_TOLERANCE_IN : FIT_TOLERANCE_IN,
    small: {
      kind: "too-tight",
      tone: structuredPilot ? "amber" : "red",
      text: structuredPilot ? `${detail} The shoulders may feel narrow.` : `${detail} This size may be too tight.`,
    },
    large: {
      kind: "too-loose",
      tone: "amber",
      text: structuredPilot ? `${detail} This cut has extra shoulder room.` : `${detail} It will look oversized.`,
    },
  });

  if (!structuredPilot) return result;
  switch (result.kind) {
    case "too-tight": return {...result, label: "Shoulders may be narrow"};
    case "too-loose": return {...result, label: "Extra shoulder room"};
    default: return {...result, label: "Shoulder fit expected"};
  }
}

```

### Estimate shoulder fit from a chart size

A missing garment shoulder width can fall back to the size's chart midpoint. The result is marked as estimated, and automatic sizing can instead use the range of offered sizes.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L378)

```ts
function shoulderFromChart(
  midIn: number,
  bodyIn: number,
  size: string,
  estimatedNote: string,
): FitCriterion {
  const criterion = compareCriterion({
    key: "shoulder",
    name: "Shoulder",
    bodyIn,
    garmentIn: midIn,
    small: {
      kind: "too-tight",
      tone: "red",
      text: `Size ${size} your shoulders ${inches(bodyIn)} in are wider than this size's ${inches(midIn)} in cut, so it may be too tight.${estimatedNote}`,
    },
    large: {
      kind: "too-loose",
      tone: "amber",
      text: `Size ${size} your shoulders ${inches(bodyIn)} in are narrower than this size's ${inches(midIn)} in cut, so it will look oversized.${estimatedNote}`,
    },
  });
  return {...criterion, estimated: true, label: `${criterion.label} (est.)`};
}

```

### Estimate shoulder fit from the offered size range

The offered-size range checks whether the body width falls outside the smallest and largest available shoulder estimates. Sleeve and waist checks then evaluate their own recorded values.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L403)

```ts
function shoulderFromRange(
  minMid: number,
  maxMid: number,
  bodyIn: number,
  size: string,
  sizeRange: string,
  estimatedNote: string,
): FitCriterion {
  if (bodyIn > maxMid + FIT_TOLERANCE_IN) {
    return {
      key: "shoulder",
      kind: "too-tight",
      label: "Shoulder too tight (est.)",
      detail: `Size ${size} this outfit is cut ${sizeRange}. Your shoulders ${inches(bodyIn)} in are wider than its fit range, so it may be too tight.${estimatedNote}`,
      tone: "red",
      estimated: true,
    };
  }
  if (bodyIn < minMid - FIT_TOLERANCE_IN) {
    return {
      key: "shoulder",
      kind: "too-loose",
      label: "Shoulder too loose (est.)",
      detail: `Size ${size} this outfit is cut ${sizeRange}. It will look oversized on you.${estimatedNote}`,
      tone: "amber",
      estimated: true,
    };
  }
  return {
    key: "shoulder",
    kind: "fits",
    label: "Shoulder fits (est.)",
    detail: null,
    tone: "green",
    estimated: true,
  };
}

```

### Evaluate sleeve length

Sleeve fit compares the garment length with either the marked cuff distance or an adjusted live estimate. Waist is evaluated separately because it is a circumference with its own fit rule.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L441)

```ts
function sleeveCriterion(
  sleeveLengthM: number | null,
  garment: GarmentMeasurements | undefined,
  size: string,
  marked?: true,
): FitCriterion {
  if (sleeveLengthM === null || !Number.isFinite(sleeveLengthM) || sleeveLengthM <= 0) {
    return noDataCriterion("sleeve", "Sleeve");
  }
  const garmentIn = positiveIn(garment?.sleeveLength);
  if (garmentIn === null) return noDataCriterion("sleeve", "Sleeve");

  const bodyIn = marked ? sleeveLengthM * M_TO_IN : adjustedSleeveIn(sleeveLengthM);
  return compareCriterion({
    key: "sleeve",
    name: "Sleeve",
    bodyIn,
    garmentIn,
    small: {
      kind: "too-short",
      tone: "red",
      text: `Size ${size} sleeves measure ${inches(garmentIn)} in; your arm is ${inches(bodyIn)} in. They may be too short.`,
    },
    large: {
      kind: "too-long",
      tone: "amber",
      text: `Size ${size} sleeves measure ${inches(garmentIn)} in; your arm is ${inches(bodyIn)} in. They may be too long.`,
    },
  });
}

```

### Evaluate waist circumference

Waist fit requires a shopper value and a recorded garment value. A measured waist also helps rank the available sizes in automatic mode.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L472)

```ts
function waistCriterion(bodyIn: number | null, garment: GarmentMeasurements | undefined, size: string): FitCriterion {
  const garmentIn = positiveIn(garment?.waist);
  // A waist verdict needs both the shopper's and the garment's measurement.
  if (!bodyIn || garmentIn === null) return noDataCriterion("waist", "Waist");
  const detail = `Size ${size} measures ${inches(garmentIn)} in around the waist. Your waist measures about ${inches(bodyIn)} in.`;
  if (garmentIn < bodyIn) {
    return {key: "waist", kind: "too-tight", label: "Waist may be tight", detail, tone: "red", estimated: false};
  }
  if (garmentIn > bodyIn + FIT_TOLERANCE_IN) {
    return {key: "waist", kind: "too-loose", label: "Waist has extra room", detail, tone: "amber", estimated: false};
  }
  return {key: "waist", kind: "fits", label: "Waist fits", detail: null, tone: "green", estimated: false};
}

```

### Rank sizes by shoulder and waist measurements

Automatic ranking favors options with enough waist room when available, then uses shoulder and waist differences to choose a close match. The selected size supplies the garment values for the remaining checks.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L485)

```ts
/** Prefer a size with enough waist room, then the closest available shoulder and waist measurements. */
function closestMeasuredSize(
  sizes: string[], garments: GarmentSizeMap | undefined, shoulder: number | null, waist: number | null,
): string | null {
  const candidates = sizes.map((size) => {
    const garment = garmentFor(size, garments);
    const garmentWaist = positiveIn(garment?.waist);
    const garmentShoulder = positiveIn(garment?.shoulder);
    const shoulderGap = shoulder !== null && garmentShoulder !== null ? garmentShoulder - shoulder : null;
    const waistGap = waist !== null && garmentWaist !== null ? garmentWaist - waist : null;
    return {size, shoulderGap, waistGap, distance: Math.abs(shoulderGap ?? 0) + Math.abs(waistGap ?? 0)};
  }).filter(({shoulderGap, waistGap}) => shoulderGap !== null || waistGap !== null);

  const withWaist = candidates.filter(({waistGap}) => waistGap !== null);
  const withRoom = withWaist.filter(({waistGap}) => waistGap !== null && waistGap >= 0);
  // If all measured waists are too small, keep them in the ranking.
  const comparable = withRoom.length ? withRoom : withWaist.length ? withWaist : candidates;
  const withShoulder = comparable.filter(({shoulderGap}) => shoulderGap !== null);
  const matches = withShoulder.length ? withShoulder : comparable;
  return matches.sort((a, b) => a.distance - b.distance)[0]?.size ?? null;
}

```

### Evaluate outfit length

The length helper compares garment length with a usable torso estimate. The main fit function decides when that comparison can be used with the current capture.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L506)

```ts
function lengthCriterion(
  torsoLengthM: number | null,
  garment: GarmentMeasurements | undefined,
  size: string,
): FitCriterion {
  if (torsoLengthM === null || !Number.isFinite(torsoLengthM) || torsoLengthM <= 0) {
    return noDataCriterion("length", "Length");
  }
  const garmentIn = positiveIn(garment?.outfitLength);
  if (garmentIn === null) return noDataCriterion("length", "Length");

  const bodyIn = torsoLengthM * M_TO_IN;
  return compareCriterion({
    key: "length",
    name: "Outfit length",
    bodyIn,
    garmentIn,
    small: {
      kind: "too-short",
      tone: "amber",
      text: `Size ${size} is ${inches(garmentIn)} in long while your torso is ${inches(bodyIn)} in. It may ride up.`,
    },
    large: {
      kind: "too-long",
      tone: "amber",
      text: `Size ${size} is ${inches(garmentIn)} in long while your torso is ${inches(bodyIn)} in. It may hang too long.`,
    },
  });
}

```

### Read fit inputs and handle waist-only captures

`evaluateFit` normalizes the offered sizes and can produce a waist-only result if no valid shoulder width is available. With a shoulder width, it proceeds to size selection and comparison.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L536)

```ts
/**
 * Decides how well the outfit fits. Everything here is judged in INCHES.
 *
 * - **Auto** (`pickedSize` null): estimates the user's size and checks it
 *   against the sizes this outfit is cut in (`outfitSizes`).
 * - **Picked size**: judges the size the user chose against their body.
 *
 * Gowns skip sleeve and hem judgments. A waist check requires a real garment measurement.
 */
export function evaluateFit(
  measurements: BodyMeasurements | null,
  previousSize?: string | null,
  pickedSize?: string | null,
  outfitSizes?: readonly string[],
  garmentSizes?: GarmentSizeMap,
  category?: string | null,
  waistIn: number | null = null,
): FitResult {
  const sizes = normalizeOutfitSizes(outfitSizes);
  if (
    !measurements ||
    !Number.isFinite(measurements.shoulderWidth) ||
    measurements.shoulderWidth <= 0
  ) {
    if (waistIn === null) return {size: null, criteria: []};
    const size = pickedSize ?? closestMeasuredSize(sizes, garmentSizes, null, waistIn);
    return size ? {size, criteria: [waistCriterion(waistIn, garmentFor(size, garmentSizes), size)]} : {size: null, criteria: []};
  }

```

### Convert shoulder width and check a manually picked size

Marked shoulder widths are converted directly to inches. If the shopper picked a size, the function checks that size using its garment width or a chart estimate. Otherwise, automatic selection takes over.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L565)

```ts
  // The shopper marks the shoulder seams, so that width only needs conversion.
  const bideltoid = measurements.marked
    ? measurements.shoulderWidth * M_TO_IN
    : bideltoidFromJoint(measurements.shoulderWidth);
  const structuredPilot = measurements.marked === true &&
    STRUCTURED_CATEGORIES.has(category?.trim().toLowerCase() ?? "");
  const measuredSize = sizeFromShoulderWidth(bideltoid, previousSize);
  const estimatedNote = " (estimated because this size has no usable measurements)";

  let judgedSize = measuredSize;
  let shoulder: FitCriterion;

  // The user picked a size: is THAT size right for this body?
  if (pickedSize) {
    judgedSize = pickedSize;
    const garment = garmentFor(pickedSize, garmentSizes);

    if (hasShoulder(garment)) {
      shoulder = shoulderFromGarment(garment.shoulder, bideltoid, pickedSize, structuredPilot);
    } else {
      const pickedMid = SIZE_MIDPOINT[pickedSize];
      shoulder =
        typeof pickedMid === "number"
          ? shoulderFromChart(pickedMid, bideltoid, pickedSize, estimatedNote)
          : noDataCriterion("shoulder", "Shoulder");
    }
```

### Choose and evaluate an automatic size

Automatic mode uses the closest measured candidate when one exists and falls back to the offered shoulder chart. That chosen size is used to assemble the final criteria.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L590)

```ts
  } else {
    // Auto: compare the body with the sizes this outfit is cut in.
    if (sizes.length === 0) return {size: null, criteria: []};

    const chartSize = sizes.includes(measuredSize)
      ? measuredSize
      : nearestOffered(measuredSize, sizes);
    judgedSize = closestMeasuredSize(sizes, garmentSizes, bideltoid, waistIn) ?? chartSize;
    const garment = garmentFor(judgedSize, garmentSizes);

    if (hasShoulder(garment)) {
      shoulder = shoulderFromGarment(garment.shoulder, bideltoid, judgedSize, structuredPilot);
    } else {
      const sizeRange = `${sizes[0]}-${sizes[sizes.length - 1]}`;
      const minMid = SIZE_MIDPOINT[sizes[0]];
      const maxMid = SIZE_MIDPOINT[sizes[sizes.length - 1]];
      shoulder =
        typeof minMid === "number" && typeof maxMid === "number"
          ? shoulderFromRange(minMid, maxMid, bideltoid, measuredSize, sizeRange, estimatedNote)
          : noDataCriterion("shoulder", "Shoulder");
    }
  }

```

### Assemble the fit criteria for the outfit category

Shoulder and waist are included for long-cut garments, while other categories also get sleeve and length entries. The AR scene passes those criteria to the HUD and warning controls.

**Code** - [bodyFit.ts](../frontend/features/user-dashboard/AR/lib/bodyFit.ts#L613)

```ts
  const garment = garmentFor(judgedSize, garmentSizes);
  const criteria: FitCriterion[] = [shoulder];
  criteria.push(waistCriterion(waistIn, garment, judgedSize));
  if (!isLongCutCategory(category)) {
    criteria.push(
      sleeveCriterion(measurements.sleeveLength, garment, judgedSize, measurements.marked),
      // The marked torso span appears in review and stays out of length fit.
      lengthCriterion(measurements.marked ? null : measurements.torsoLength, garment, judgedSize),
    );
  }
  return {size: judgedSize, criteria};
}
```

## Fit state, size selection, and warnings

**Code** - [ARRoot.tsx excerpt](../frontend/features/user-dashboard/AR/ARRoot.tsx#L65)

```tsx
  const [accepted, setAccepted] = useState<AcceptedCapture | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [dismissedWarning, setDismissedWarning] = useState<string | null>(null);
  const [pickedSize, setPickedSize] = useState<string | null>(null);
  const [selectedCriterion, setSelectedCriterion] = useState<FitCriterionKey>("shoulder");

  const offeredSizes = normalizeOutfitSizes(sizes);
  const manualSize = pickedSize && offeredSizes.includes(pickedSize) ? pickedSize : null;

  const tryingOn = accepted !== null && !measuring;
  // A size change reevaluates the same accepted body measurements.
  const fit = useMemo(() => tryingOn && accepted
    ? evaluateFit(accepted.values.body, null, manualSize, sizes, sizeMeasurements, category, accepted.waistInches)
    : null, [tryingOn, accepted, manualSize, sizes, sizeMeasurements, category]);
  const activeSize = manualSize ?? fit?.size ?? null;
  const warning = fit?.criteria.find((criterion) => criterion.key === selectedCriterion);
  const fitToast = warning?.detail && warning.detail !== dismissedWarning && (warning.tone === "red" || warning.tone === "amber")
    ? {text: warning.detail, tone: warning.tone}
    : null;
```

**Code** - [ARRoot.tsx excerpt](../frontend/features/user-dashboard/AR/ARRoot.tsx#L130)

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

### Display tracking status and fit chips

The HUD shows tracking status and a chip for each returned criterion. The size buttons below let the shopper request another assessment from the same capture.

**Code** - [Hud.tsx](../frontend/features/user-dashboard/AR/components/Hud.tsx#L1)

```tsx
import {Shirt, TriangleAlert, X} from "lucide-react";
import {FIT_CRITERION_KEYS, type FitCriterionKey} from "../lib/bodyFit";
import type {FitChipState, FitToastState} from "../types";
import {AR_FOCUS, AR_SURFACE, CHIP_TONES, TOAST_TONES, sizePillClass} from "./tones";

const CRITERION_LABELS: Record<FitCriterionKey, string> = {
  shoulder: "Shoulder",
  waist: "Waist",
  sleeve: "Sleeve",
  length: "Length",
};

/** Top-left status line and the always-on fit chips. */
export function TrackingHud({
  statusMessage,
  fitChips,
}: {
  statusMessage: string;
  fitChips: FitChipState[] | null;
}) {
  return (
    <div className="pointer-events-none absolute left-4 top-4 z-40 flex max-w-[calc(100%-7rem)] flex-col items-start gap-2">
      {statusMessage && (
        <div
          aria-live="polite"
          className={`rounded-lg px-3 py-1.5 text-sm text-white ${AR_SURFACE}`}
        >
          {statusMessage}
        </div>
      )}

      {fitChips?.map((chip) => (
        <div
          key={chip.key}
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium text-white shadow-sm backdrop-blur-sm ${CHIP_TONES[chip.tone]}`}
        >
          <Shirt className="size-3.5" />
          {chip.label}
        </div>
      ))}
    </div>
  );
}

```

### Show available sizes and the active choice

The picker highlights the active size and sends a selection back to the scene. The scene reevaluates the fit, and the warning selector determines which detail to display.

**Code** - [Hud.tsx](../frontend/features/user-dashboard/AR/components/Hud.tsx#L45)

```tsx
/** Bottom-left size buttons; hidden when the outfit offers no sizes. */
export function SizePicker({
  sizes,
  activeSize,
  automatic,
  onPick,
}: {
  sizes: string[];
  activeSize: string | null;
  automatic: boolean;
  onPick: (size: string) => void;
}) {
  if (sizes.length === 0) return null;

  return (
    <div
      className={`pointer-events-auto absolute bottom-4 left-4 z-40 flex max-w-[calc(100%-6.5rem)] flex-wrap items-center gap-1 rounded-xl p-1 ${AR_SURFACE}`}
    >
      <span className="px-2 text-[10px] font-medium uppercase tracking-wide text-white/60">
        {automatic && activeSize ? "Closest size" : "Check size"}
      </span>
      {sizes.map((size) => (
        <button
          key={size}
          onClick={() => onPick(size)}
          aria-label={`Check fit for size ${size}`}
          aria-pressed={activeSize === size}
          className={sizePillClass(activeSize === size)}
        >
          {size}
        </button>
      ))}
    </div>
  );
}

```

### Choose which fit warning to show

The selector chooses a criterion such as shoulder or waist. An amber or red result with a detail message can then appear in the warning banner.

**Code** - [Hud.tsx](../frontend/features/user-dashboard/AR/components/Hud.tsx#L81)

```tsx
/** Chooses which criterion's detailed fit warning is shown. */
export function CriterionSelect({
  selected,
  onSelect,
  options = FIT_CRITERION_KEYS,
}: {
  selected: FitCriterionKey;
  onSelect: (criterion: FitCriterionKey) => void;
  options?: readonly FitCriterionKey[];
}) {
  return (
    <label
      className={`pointer-events-auto absolute bottom-16 left-4 z-40 flex items-center gap-2 rounded-xl px-2 py-1 text-xs text-white ${AR_SURFACE}`}
    >
      <span className="pl-1 text-[10px] font-medium uppercase tracking-wide text-white/60">
        Fit warning
      </span>
      <select
        value={selected}
        onChange={(event) => {
          const criterion = FIT_CRITERION_KEYS.find((key) => key === event.target.value);
          if (criterion) onSelect(criterion);
        }}
        aria-label="Fit warning criterion"
        className={`rounded-md border border-white/10 bg-white/10 px-2 py-1 text-xs font-medium text-white ${AR_FOCUS}`}
      >
        {options.map((criterion) => (
          <option key={criterion} value={criterion} className="bg-neutral-900 text-white">
            {CRITERION_LABELS[criterion]}
          </option>
        ))}
      </select>
    </label>
  );
}

```

### Display and dismiss the selected warning

The banner displays the selected warning and reports when it is dismissed. Step 7 checks the measurement, sizing, and outfit-eligibility logic that supplies these results.

**Code** - [Hud.tsx](../frontend/features/user-dashboard/AR/components/Hud.tsx#L117)

```tsx
/** Dismissible fit warning banner. */
export function FitToast({toast, onDismiss}: {toast: FitToastState | null; onDismiss: () => void}) {
  if (!toast) return null;

  return (
    <div
      role="alert"
      className={`animate-[toast-in_0.18s_ease-out] pointer-events-auto absolute bottom-32 left-1/2 z-40 w-[min(92vw,26rem)] -translate-x-1/2 rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-md ${TOAST_TONES[toast.tone]}`}
    >
      <div className="flex items-start gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0" />
        <p className="flex-1 text-sm leading-5">{toast.text}</p>
        <button
          onClick={onDismiss}
          aria-label="Dismiss fit warning"
          className={`-mr-1 -mt-1 flex size-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-white/10 ${AR_FOCUS}`}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
```

**Code** - [tones.ts](../frontend/features/user-dashboard/AR/components/tones.ts)

```ts
import type {FitTone} from "../types";

/** Shared focus treatment for AR controls over video. */
export const AR_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-black";

/** Shared translucent HUD surface. Pair with a radius utility. */
export const AR_SURFACE = "border border-white/10 bg-black/55 shadow-lg";

/** Floating panel surface, matching the dashboard card radius. */
export const AR_PANEL = "rounded-xl border border-white/10 bg-black/80 shadow-2xl";

/** Background and border classes for the fit chip, by verdict tone. */
export const CHIP_TONES: Record<FitTone, string> = {
  green: "border-emerald-400/30 bg-emerald-600/90",
  amber: "border-amber-400/30 bg-amber-600/90",
  red: "border-red-400/30 bg-red-600/90",
  neutral: "border-white/10 bg-slate-600/90",
};

/** Container classes for the fit warning toast. */
export const TOAST_TONES = {
  red: "border-red-500/50 bg-red-950/90 text-red-100 [&_svg]:text-red-400",
  amber: "border-amber-500/50 bg-amber-950/90 text-amber-100 [&_svg]:text-amber-400",
};

/** Shared button styling for size choices and secondary calibration actions. */
export const sizePillClass = (active: boolean) =>
  `rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${AR_FOCUS} ${
    active
      ? "bg-primary text-primary-foreground shadow-sm"
      : "text-white/70 hover:bg-white/10 hover:text-white"
  }`;

/** Calibration action button, optionally using the primary brand treatment. */
export const actionButtonClass = (emphasis: "primary" | "neutral" = "neutral") =>
  `rounded-full border px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${AR_FOCUS} ${
    emphasis === "primary"
      ? "border-primary bg-primary text-primary-foreground hover:bg-primary/85"
      : "border-white/10 bg-white/5 text-white/80 hover:bg-white/10 hover:text-white"
  }`;
```

[Next](7-verify-and-troubleshoot.md)
