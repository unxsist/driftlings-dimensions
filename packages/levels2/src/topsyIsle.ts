import { Mat, fbm, sdBox, sdEllipsoid, smin, type SdfScene } from "@lr/field";

/**
 * "Topsy Isle": a thick floating slab of meadow. The only way home is round the edge and
 * underneath: a rune gap in the east rim leads over the brink, where a gravity stone turns
 * the lemmings' down so they walk down the cliff face; a second stone at the bottom corner
 * turns it again, onto the island's underside, where the lantern tree hangs upside down.
 * A rootstone ridge hangs across the underside (bomb it, or climb over it), and a second gap
 * in the rim, to the south, is only a lookout over the sky.
 * Units: 1 = one lemming height.
 */
export const TOPSY_SIZE: [number, number, number] = [48, 26, 36];
const CX = 24, CZ = 18, RX = 17, RZ = 11;

export const TOPSY = {
  top: 18,
  under: 11.5,
  z: CZ,
  entrance: [9, CZ] as [number, number],
  /** The east brink the path leads over, and the cliff face below it. */
  brinkX: CX + RX,
  /** The rune gap in the east rim, and the lookout gap to the south. */
  eastGap: 1.25,
  southGap: { x: 25, half: 0.42 },
  /** The rootstone ridge hanging across the underside. */
  ridge: { x: 27.5, half: 0.25, drop: 1.1 },
  exit: [13.5, CZ] as [number, number],
};

/** Island footprint distance: 0 at the centre, 1 at the edge. */
const rim = (x: number, z: number) => Math.hypot((x - CX) / RX, (z - CZ) / RZ);
const RMIN = Math.min(RX, RZ);

/** On the rim bank (for long grass). */
export const onTopsyRim = (x: number, z: number) => Math.abs(rim(x, z) - 0.95) * RMIN < 0.9;

export function topsyGround(x: number, z: number): number {
  // A gently rolling top, a little rise in the north-west where the whirl hangs.
  return TOPSY.top + (fbm(x * 0.1, 0, z * 0.1, 3) - 0.5) * 0.7 * (1 - smooth(0.7, 0.95, rim(x, z)))
    + 0.8 * Math.exp(-((x - 12) ** 2 + (z - 12) ** 2) / 20);
}

/** The underside's surface height (world y) — nearly flat, so it can be walked upside down. */
export function topsyUnder(x: number, z: number): number {
  return TOPSY.under + (fbm(x * 0.12, 5, z * 0.12, 2) - 0.5) * 0.35;
}

function smooth(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The slab: a vertical-sided island between the meadow and the underside. */
function slabSdf(x: number, y: number, z: number): number {
  // Keep the east brink (where the path goes over) clean and straight up and down.
  const calm = x > CX + RX - 4 && Math.abs(z - CZ) < 3.5 ? 0 : 1;
  // Weathered strata along the cliff (layered rock), calm only where the path goes over.
  const wob = ((fbm(x * 0.2, y * 0.2, z * 0.2, 2) - 0.5) * 0.08 + (fbm(x * 0.6, y * 2.4, z * 0.6, 2) - 0.5) * 0.05) * calm;
  const side = (rim(x, z) - 1 - wob) * RMIN;
  return Math.max(y - topsyGround(x, z), topsyUnder(x, z) - y, side);
}

/** The rim bank on top, open at the rune gap (east) and the lookout (south). */
function bankSdf(x: number, y: number, z: number): number {
  let d = Math.abs(rim(x, z) - 0.95) * RMIN - 0.38;
  if (x > CX && Math.abs(z - CZ) < TOPSY.eastGap) d = 9;
  if (z > CZ && Math.abs(x - TOPSY.southGap.x) < TOPSY.southGap.half) d = 9;
  const h = topsyGround(x, z), ht = 1.25 + (fbm(x * 0.7, 0, z * 0.7, 2) - 0.5) * 0.3;
  return Math.max(d, y - (h + ht), h - 1.5 - y) + (fbm(x * 1.3, y * 1.3, z * 1.3, 2) - 0.5) * 0.14;
}

/**
 * A keel of rock round the underside's rim, hanging down like an upside-down bank, so that
 * ceiling walkers turn back instead of walking off the edge — open where they come round.
 */
function keelSdf(x: number, y: number, z: number): number {
  let d = Math.abs(rim(x, z) - 0.93) * RMIN - 0.4;
  if (x > CX && Math.abs(z - CZ) < TOPSY.eastGap + 0.2) d = 9;
  const h = topsyUnder(x, z);
  return Math.max(d, h - 1.3 - y, y - (h + 1.2)) + (fbm(x * 1.2, y * 1.2, z * 1.2, 2) - 0.5) * 0.14;
}

/** The rootstone ridge across the underside: soft, rooty earth — a bomb clears it. */
function ridgeSdf(x: number, y: number, z: number): number {
  const r = TOPSY.ridge;
  const h = TOPSY.under;
  const d = sdBox(x, y, z, r.x, h - r.drop / 2, CZ, r.half, r.drop / 2, 12, 0.15);
  return Math.max(d, (rim(x, z) - 0.9) * RMIN) + (fbm(x * 1.5, y * 1.5, z * 1.5, 2) - 0.5) * 0.18;
}

/** Hanging stalactite knobs under the island (looks) and a few mossy boulders on top. */
const KNOBS: [number, number, number, number, number, number][] = [
  [19, 9.6, 12.5, 0.8, 1.6, 0.8],
  [31, 9.9, 24, 0.7, 1.3, 0.7],
  [22, 9.2, 25.5, 0.9, 1.9, 0.9],
  [34, 18.3, 12, 1.1, 0.8, 1.0],
  [15, 18.4, 25.5, 1.0, 0.9, 0.9],
];
function knobSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const [a, b, c, rx, ry, rz] of KNOBS) d = smin(d, sdEllipsoid(x, y, z, a, b, c, rx, ry, rz), 0.5);
  return d + (fbm(x * 0.9, y * 0.9, z * 0.9, 2) - 0.5) * 0.2;
}

export const topsyIsle: SdfScene = {
  size: TOPSY_SIZE,
  sdf(x, y, z) {
    let d = slabSdf(x, y, z);
    d = smin(d, bankSdf(x, y, z), 0.35);
    d = smin(d, keelSdf(x, y, z), 0.35);
    d = Math.min(d, ridgeSdf(x, y, z));
    return smin(d, knobSdf(x, y, z), 0.4);
  },
  material(x, y, z) {
    // The ridge is rooty earth — but where it grows from the rock, the rock stays, so a blast
    // leaves the ceiling flush instead of a hollow to get stuck in.
    if (ridgeSdf(x, y, z) < 0.2 && y < TOPSY.under - 0.12) return Mat.SOIL;
    if (knobSdf(x, y, z) < 0.15) return Mat.STONE;
    const h = topsyGround(x, z);
    return y > h - 2.2 ? Mat.SOIL : Mat.STONE;
  },
};
