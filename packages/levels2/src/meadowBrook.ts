import { Mat, fbm, sdCapsule, sdEllipsoid, smax, smin, type SdfScene } from "@lr/field";

/**
 * "Meadow brook at golden hour": a floating meadow island with a winding stream that
 * spills off the edge as a waterfall, a mossy stone arch, a tree hill, and rocks.
 * Units: 1 = one lemming height.
 */
export const SIZE: [number, number, number] = [60, 26, 46];
const CX = 30, CZ = 23, RX = 23, RZ = 17, TOP = 14;

/** Stream centreline (x, z). The last point is past the island edge: that's the waterfall lip. */
export const STREAM: [number, number][] = [
  [11, 31], [15, 30], [19, 28.6], [24, 26.4], [29, 24.6], [34, 22.6], [39, 21.4], [44, 20.2], [49, 19.4], [54, 19],
];

export function groundHeight(x: number, z: number): number {
  let h = TOP + (fbm(x * 0.07, 0, z * 0.07, 3) - 0.5) * 2.2;
  // The tree hill (back left) and a gentle rise behind the arch.
  h += 3.2 * Math.exp(-((x - 17) ** 2 + (z - 13) ** 2) / 55);
  h += 1.4 * Math.exp(-((x - 42) ** 2 + (z - 34) ** 2) / 40);
  // The land slopes gently toward the waterfall edge.
  h -= Math.max(0, (x - 40) * 0.08);
  return h;
}

/** Distance (xz) to the stream polyline and the parameter along it. */
export function streamDist(x: number, z: number): { d: number; t: number } {
  let best = Infinity, bt = 0;
  for (let i = 0; i < STREAM.length - 1; i++) {
    const [ax, az] = STREAM[i]!, [bx, bz] = STREAM[i + 1]!;
    const vx = bx - ax, vz = bz - az;
    const h = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    const d = Math.hypot(x - ax - vx * h, z - az - vz * h);
    if (d < best) {
      best = d;
      bt = (i + h) / (STREAM.length - 1);
    }
  }
  return { d: best, t: bt };
}

const ROCKS: [number, number, number, number, number, number][] = [
  // x, y, z, rx, ry, rz
  // The spring: the brook wells up from a mossy rock pile at the island's west rim.
  [9.8, 13.8, 31.2, 2.6, 1.7, 2.7],
  [12, 13.6, 32.5, 2.2, 1.7, 1.9],
  [9.5, 13.2, 29.5, 1.4, 1.1, 1.3],
  [47, 13.1, 16.4, 1.9, 1.5, 1.6],
  [48.5, 13.4, 22.8, 1.6, 1.8, 1.5],
  [29.5, 14.2, 36.2, 1.2, 0.9, 1.1],
  [38, 13.6, 12.5, 1.5, 1.1, 1.3],
];

/** Stepping stones across the stream (second crossing of the lemming loop). */
export const STEPPING: [number, number][] = [[40.4, 19.9], [40.9, 21.3], [41.3, 22.7]];

/** The stone arch's key points. */
const ARCH: [number, number, number][] = [
  [33.5, 13.2, 32.5], [34.3, 16.2, 33], [36.6, 17.9, 33.4], [38.9, 16.3, 33.6], [39.6, 13.2, 33.8],
];

function islandSdf(x: number, y: number, z: number): number {
  const h = groundHeight(x, z);
  const top = y - h;
  // Footprint shrinks with depth: a tapered, rocky floating-island underside.
  const depth = Math.max(0, h - 2 - y);
  const taper = Math.max(0.04, 1 - Math.pow(depth / 13, 1.35));
  const wob = (fbm(x * 0.15, y * 0.15, z * 0.15, 3) - 0.5) * 0.35;
  const fp = (Math.hypot((x - CX) / RX, (z - CZ) / RZ) - taper - wob) * Math.min(RX, RZ);
  let d = smax(top, fp, 1.6);
  if (y < h - 2.5) d += (fbm(x * 0.35, y * 0.35, z * 0.35, 3) - 0.5) * 1.1;
  return d;
}

/**
 * The brook's half-width at (x, z): it swells and narrows along its length, and pinches in
 * at the two fords so a builder's bridge lands on the far bank.
 */
export function streamWidth(x: number, z: number): number {
  const { t } = streamDist(x, z);
  let pinch = 0;
  for (const [a, b] of FORDS) {
    const k = Math.max(0, Math.min(1, (2.4 - Math.abs(x - (a + b) / 2)) / 1.6));
    pinch = Math.max(pinch, k * k * (3 - 2 * k));
  }
  return (1.5 + 0.4 * Math.sin(t * 17)) * (1 - 0.35 * pinch);
}

function streamCarve(x: number, y: number, z: number): number {
  const { d } = streamDist(x, z);
  const h = groundHeight(x, z);
  const width = streamWidth(x, z);
  // A rounded channel: carve an ellipse cross-section sunk below the local ground.
  return Math.hypot(d / width, (y - (h + 0.35)) / 1.2) - 1;
}

function archSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (let i = 0; i < ARCH.length - 1; i++) {
    const a = ARCH[i]!, b = ARCH[i + 1]!;
    const r = i === 0 || i === ARCH.length - 2 ? 1.05 : 0.8;
    d = smin(d, sdCapsule(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], r), 0.8);
  }
  return d + (fbm(x * 0.9, y * 0.9, z * 0.9, 2) - 0.5) * 0.35;
}

function rocksSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const [rx, ry, rz, ax, ay, az] of ROCKS) d = smin(d, sdEllipsoid(x, y, z, rx, ry, rz, ax, ay, az), 0.6);
  for (const [sx, sz] of STEPPING) d = Math.min(d, sdEllipsoid(x, y, z, sx, groundHeight(sx, sz) - 0.25, sz, 0.55, 0.35, 0.5));
  return d + (fbm(x * 0.8, y * 0.8, z * 0.8, 2) - 0.5) * 0.25;
}

/**
 * The puzzle ridge: a soft grassy earth bank north of the brook, too high to step over
 * (lemmings turn around at it) but made of soil, so it can be built over, bashed through
 * or climbed. It sits between the brook and the exit.
 */
export const RIDGE = { ax: 16.5, bx: 27.5, z: 23.2, r: 0.85, lift: 0.3 };
/** The ridge is a chain of overlapping turf mounds, so it reads as a natural bank, not a kerb. */
const RIDGE_BLOBS: [number, number, number, number][] = [];
for (let k = 0; k <= 14; k++) {
  const x = RIDGE.ax + ((RIDGE.bx - RIDGE.ax) * k) / 14;
  const wob = Math.sin(k * 1.9) * 0.5 + Math.sin(k * 0.7 + 1) * 0.3;
  RIDGE_BLOBS.push([x, RIDGE.lift + 0.12 * wob, RIDGE.z + 0.25 * Math.sin(k * 1.3), 0.95 + 0.18 * wob]);
}
function ridgeSdf(x: number, y: number, z: number): number {
  if (Math.abs(z - RIDGE.z) > 3 || x < RIDGE.ax - 3 || x > RIDGE.bx + 3) return 9;
  const h = groundHeight(x, RIDGE.z);
  let d = Infinity;
  for (const [bx, by, bz, r] of RIDGE_BLOBS) d = smin(d, sdEllipsoid(x, y, z, bx, h + by, bz, r * 0.9, r, r * 0.8), 0.45);
  return d + (fbm(x * 0.8, y * 0.8, z * 0.8, 3) - 0.5) * 0.3;
}

/** The two fords where the hedges along the brook open (x ranges). */
export const FORDS: [number, number][] = [[14.4, 16.6], [23.6, 25.8]];

/** Signed side of the brook: + south (toward the entrance), − north. */
function brookSide(x: number, z: number): number {
  let best = Infinity, side = 1;
  for (let i = 0; i < STREAM.length - 1; i++) {
    const [ax, az] = STREAM[i]!, [bx, bz] = STREAM[i + 1]!;
    const vx = bx - ax, vz = bz - az;
    const h = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    const d = Math.hypot(x - ax - vx * h, z - az - vz * h);
    if (d < best) {
      best = d;
      side = vx * (z - az) - vz * (x - ax) >= 0 ? 1 : -1;
    }
  }
  return side;
}

/** The hedge line's z at x on the brook's south (+1) or north (−1) side. */
export function hedgeZ(x: number, side: 1 | -1): number {
  let z = side > 0 ? 39.9 : 6.1;
  while (z > 6 && z < 40 && streamDist(x, z).d > 2.15) z -= side * 0.05;
  return z;
}


/** Distance from (x, z) to a 2D segment. */
function sdSeg2(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az;
  const h = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(x - ax - vx * h, z - az - vz * h);
}

/**
 * Hedge-banks: a grassy bank round the island's rim (open where the brook spills over), and
 * along both sides of the brook, open at the two fords. Wanderers turn back at them.
 */
export function hedgeSdf(x: number, y: number, z: number): number {
  const h = groundHeight(x, z);
  const ht = 1.25 + (fbm(x * 0.6, 0, z * 0.6, 2) - 0.5) * 0.35;
  const vertical = Math.max(y - (h + ht), h - 1.5 - y);
  let rimD = Math.abs(Math.hypot((x - CX) / RX, (z - CZ) / RZ) - 0.86) * Math.min(RX, RZ) - 0.45;
  // The brook's outlet over the edge stays open.
  if (x > 45 && Math.abs(z - 19.5) < 3) rimD = 9;
  const { d } = streamDist(x, z);
  let bank = Math.abs(d - 2.15) - 0.38;
  if (x > 52 || FORDS.some(([a, b]) => x > a && x < b)) bank = 9;
  void brookSide;
  return Math.max(Math.min(rimD, bank), vertical) + (fbm(x * 1.3, y * 1.3, z * 1.3, 2) - 0.5) * 0.18;
}

/** A low mossy stone wall behind the entrance so lemmings don't wander off the south edge. */
const BACKWALL = { ax: 17.5, bx: 27.5, z: 38.6, r: 0.75 };
function backwallSdf(x: number, y: number, z: number): number {
  const h = groundHeight(x, BACKWALL.z);
  return sdCapsule(x, y, z, BACKWALL.ax, h + 0.35, BACKWALL.z, BACKWALL.bx, h + 0.35, BACKWALL.z, BACKWALL.r) + (fbm(x * 0.9, y * 0.9, z * 0.9, 2) - 0.5) * 0.3;
}

export const meadowBrook: SdfScene = {
  size: SIZE,
  sdf(x, y, z) {
    let d = islandSdf(x, y, z);
    d = smax(d, -streamCarve(x, y, z), 1.1);
    d = smin(d, rocksSdf(x, y, z), 0.5);
    d = smin(d, archSdf(x, y, z), 0.9);
    d = smin(d, hedgeSdf(x, y, z), 0.4);
    return d;
  },
  material(x, y, z) {
    if (rocksSdf(x, y, z) < 0.15 || archSdf(x, y, z) < 0.2) return Mat.STONE;
    const h = groundHeight(x, z);
    if (y < h - 2.2) return Mat.STONE;
    const { d } = streamDist(x, z);
    if (d < 1.5 && y < h + 0.2) return Mat.SAND;
    return Mat.SOIL;
  },
};

/** Water surface height along the stream (slightly below the banks). */
export function waterLevel(x: number, z: number): number {
  return groundHeight(x, z) - 0.42;
}
