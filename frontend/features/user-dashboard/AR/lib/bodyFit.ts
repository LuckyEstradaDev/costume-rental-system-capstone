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

function waistCriterion(bodyIn: number | null, garment: GarmentMeasurements | undefined, size: string): FitCriterion {
  const garmentIn = positiveIn(garment?.waist);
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
  const comparable = withRoom.length ? withRoom : withWaist.length ? withWaist : candidates;
  const withShoulder = comparable.filter(({shoulderGap}) => shoulderGap !== null);
  const matches = withShoulder.length ? withShoulder : comparable;
  return matches.sort((a, b) => a.distance - b.distance)[0]?.size ?? null;
}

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

  const garment = garmentFor(judgedSize, garmentSizes);
  const criteria: FitCriterion[] = [shoulder];
  criteria.push(waistCriterion(waistIn, garment, judgedSize));
  if (!isLongCutCategory(category)) {
    criteria.push(
      sleeveCriterion(measurements.sleeveLength, garment, judgedSize, measurements.marked),
      lengthCriterion(measurements.marked ? null : measurements.torsoLength, garment, judgedSize),
    );
  }
  return {size: judgedSize, criteria};
}

const distance = (a: Point3, b: Point3) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

const midpoint = (a: Point3, b: Point3): Point3 => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  z: (a.z + b.z) / 2,
});

/** One arm's shoulder -> elbow -> wrist length, or null when a joint is hidden. */
function armLength(
  shoulder: MeasuredPoint | undefined,
  elbow: MeasuredPoint | undefined,
  wrist: MeasuredPoint | undefined,
): number | null {
  if (!shoulder || !elbow || !wrist) return null;
  if (
    (shoulder.visibility ?? 1) < MEASURE_VIS_MIN ||
    (elbow.visibility ?? 1) < MEASURE_VIS_MIN ||
    (wrist.visibility ?? 1) < MEASURE_VIS_MIN
  ) {
    return null;
  }

  const length = distance(shoulder, elbow) + distance(elbow, wrist);
  return length >= 0.2 && length <= 1.2 ? length : null;
}

/**
 * Shoulder width alone — enough for the size estimate. Rejects joints the
 * tracker is not confident about (occluded or off-frame shoulders).
 */
export function measureShoulders(world: MeasuredPoint[] | undefined): number | null {
  if (!world) return null;

  const leftShoulder = world[11];
  const rightShoulder = world[12];
  if (!leftShoulder || !rightShoulder) return null;
  if (
    (leftShoulder.visibility ?? 1) < MEASURE_VIS_MIN ||
    (rightShoulder.visibility ?? 1) < MEASURE_VIS_MIN
  ) {
    return null;
  }

  const shoulderWidth = distance(leftShoulder, rightShoulder);
  // Reject a collapsed joint pair without imposing an adult shoulder-size range.
  if (!Number.isFinite(shoulderWidth) || shoulderWidth < 0.05) return null;

  return shoulderWidth;
}

/**
 * Full body dimensions. Always returns the shoulder width when it is usable;
 * the torso entry is `null` while the hips are out of frame or the tracker is
 * not confident about them, so a cropped upper body still yields a size
 * estimate.
 */
export function measureBody(
  world: MeasuredPoint[] | undefined,
  image?: MeasuredPoint[],
): BodyMeasurements | null {
  if (image && world) {
    world = world.map((point, index) => {
      const pixel = image[index];
      const inFrame = pixel && pixel.x >= 0 && pixel.x <= 1 && pixel.y >= 0 && pixel.y <= 1;
      return inFrame && (pixel.visibility ?? 0) >= MEASURE_VIS_MIN ? point : {...point, visibility: 0};
    });
  }
  const shoulderWidth = measureShoulders(world);
  if (shoulderWidth === null || !world) return null;

  const leftShoulder = world[11];
  const rightShoulder = world[12];
  const leftHip = world[23];
  const rightHip = world[24];

  let torsoLength: number | null = null;

  if (
    leftShoulder &&
    rightShoulder &&
    leftHip &&
    rightHip &&
    (leftHip.visibility ?? 1) >= MEASURE_VIS_MIN &&
    (rightHip.visibility ?? 1) >= MEASURE_VIS_MIN
  ) {
    const shoulderMid = midpoint(leftShoulder, rightShoulder);
    const hipMid = midpoint(leftHip, rightHip);
    const candidateTorso = distance(shoulderMid, hipMid);

    // Sanity checks: a torso is never shorter than half the shoulders are
    // wide, and shoulder/hip lines must be clearly separated vertically (the
    // y axis points differently in image vs world landmarks, so compare
    // magnitudes only).
    if (
      candidateTorso >= shoulderWidth * 0.4 &&
      Math.abs(hipMid.y - shoulderMid.y) >= 0.1
    ) {
      torsoLength = candidateTorso;
    }
  }

  const armLengths = [
    armLength(world[11], world[13], world[15]),
    armLength(world[12], world[14], world[16]),
  ].filter((value): value is number => value !== null);
  const sleeveLength = armLengths.length
    ? armLengths.reduce((sum, value) => sum + value, 0) / armLengths.length
    : null;

  return {shoulderWidth, torsoLength, sleeveLength};
}

/**
 * Pushes a value into a bounded rolling window and returns the window's
 * median. One frame of motion blur or a limb crossing a joint cannot skew the
 * median, so it runs before the EMA as an outlier filter.
 */
export function medianWindow(window: number[], value: number, maxLen = 5): number {
  window.push(value);
  if (window.length > maxLen) window.splice(0, window.length - maxLen);
  const sorted = [...window].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Exponential moving average used to stop measurements from jittering. */
export function ema(previous: number | null, next: number, alpha = 0.15): number {
  if (previous === null || !Number.isFinite(previous)) return next;
  return previous + alpha * (next - previous);
}
