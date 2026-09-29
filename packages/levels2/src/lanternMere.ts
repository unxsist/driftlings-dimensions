import { Mat, fbm, sdBox, sdEllipsoid, smax, smin, type SdfScene } from "@lr/field";

/**
 * "Lantern Mere": an open floating meadow split by a chasm to the sky. Two spirit bridges
 * span it — glowing, but only solid in a lantern's light. A fork on the west meadow sends
 * each lemming toward one bridge or the other; a low bank lines the chasm and the island's
 * rim so wanderers turn back instead of stepping off.
 * Units: 1 = one lemming height.
 */
export const MERE_SIZE: [number, number, number] = [54, 26, 38];
const CX = 26.5, CZ = 19, RX = 23.5, RZ = 15.5, TOP = 14;

/** On the rim bank (for grass). */
export const onRim = (x: number, z: number) => Math.abs(rim(x, z) - 0.87) * Math.min(RX, RZ) < 0.9;

export const MERE = {
  entrance: [8.5, 19] as [number, number],
  fork: [14.5, 19] as [number, number],
  chasm: { x: 27, half: 2.1 },
  bridges: [
    { z0: 8.8, z1: 13.2 },
    { z0: 24.8, z1: 29.2 },
  ],
  exit: [42.5, 19] as [number, number],
};

const chasmX = (z: number) => MERE.chasm.x + 0.5 * Math.sin(z * 0.35);
const inBridge = (z: number, pad = 0) => MERE.bridges.some((b) => z > b.z0 - pad && z < b.z1 + pad);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Island footprint distance: 0 at the centre, 1 at the edge. */
const rim = (x: number, z: number) => Math.hypot((x - CX) / RX, (z - CZ) / RZ);

export function mereGround(x: number, z: number): number {
  let h = TOP + (fbm(x * 0.09, 0, z * 0.09, 3) - 0.5) * 1.2;
  void inBridge;
  // A gentle hill in the south-west for the mushroom ring, a rise behind the exit.
  h += 1.2 * Math.exp(-((x - 11) ** 2 + (z - 28) ** 2) / 18);
  h += 1.4 * Math.exp(-((x - 46) ** 2 + (z - 19) ** 2) / 14);
  return h;
}

/**
 * Low dry-stone walls: round the island's rim, and along both lips of the chasm (open where
 * the bridges land), so wanderers turn back instead of stepping off.
 */
function wallsSdf(x: number, y: number, z: number): number {
  const h = mereGround(x, z);
  const ht = 1.3 + (fbm(x * 0.7, 0, z * 0.7, 2) - 0.5) * 0.3;
  const vertical = Math.max(y - (h + ht), h - 1.5 - y);
  const rimD = Math.abs(rim(x, z) - 0.87) * Math.min(RX, RZ) - 0.38;
  const dc = Math.abs(x - chasmX(z)) - MERE.chasm.half;
  let lip = Math.abs(dc - 0.5) - 0.34;
  // Gaps where the bridges land: the wall stops a little inside each deck's width.
  for (const b of MERE.bridges) lip = Math.max(lip, -(Math.abs(z - (b.z0 + b.z1) / 2) - ((b.z1 - b.z0) / 2 - 0.35)));
  return Math.max(Math.min(rimD, lip), vertical) + (fbm(x * 1.6, y * 1.6, z * 1.6, 2) - 0.5) * 0.12;
}

function islandSdf(x: number, y: number, z: number): number {
  const h = mereGround(x, z);
  const top = y - h;
  const depth = Math.max(0, h - 2 - y);
  const taper = Math.max(0.04, 1 - Math.pow(depth / 12, 1.35));
  const wob = (fbm(x * 0.15, y * 0.15, z * 0.15, 3) - 0.5) * 0.35;
  const fp = (rim(x, z) - taper - wob) * Math.min(RX, RZ);
  let d = smax(top, fp, 1.4);
  if (y < h - 2.5) d += (fbm(x * 0.35, y * 0.35, z * 0.35, 3) - 0.5) * 1.1;
  return d;
}

/** The chasm: straight down through the island. */
function chasmSdf(x: number, y: number, z: number): number {
  return Math.abs(x - chasmX(z)) - MERE.chasm.half + (fbm(x * 0.6, y * 0.6, z * 0.6, 2) - 0.5) * 0.35 + 0 * y;
}

/** Rocks where the portal drops them, so the first steps are toward the fork. */
const ROCKS: [number, number, number, number, number, number][] = [
  [5.3, 14.5, 19, 1.2, 1.5, 3.2],
  [34, 14.4, 7.5, 1.0, 0.8, 1.1],
  [38.5, 14.3, 29, 1.1, 0.9, 1.0],
];
function rocksSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const [rx, ry, rz, ax, ay, az] of ROCKS) d = smin(d, sdEllipsoid(x, y, z, rx, ry, rz, ax, ay, az), 0.5);
  return d + (fbm(x * 0.8, y * 0.8, z * 0.8, 2) - 0.5) * 0.25;
}

export const lanternMere: SdfScene = {
  size: MERE_SIZE,
  sdf(x, y, z) {
    let d = islandSdf(x, y, z);
    d = smax(d, -chasmSdf(x, y, z), 0.5);
    d = Math.min(d, wallsSdf(x, y, z));
    return smin(d, rocksSdf(x, y, z), 0.5);
  },
  material(x, y, z) {
    if (rocksSdf(x, y, z) < 0.15) return Mat.STONE;
    // The chasm lips are dry-stone; the rim wall is an earth bank that grass grows over.
    if (wallsSdf(x, y, z) < 0.2) return Math.abs(rim(x, z) - 0.87) * Math.min(RX, RZ) < 0.8 ? Mat.SOIL : Mat.STONE;
    return y < mereGround(x, z) - 2.2 ? Mat.STONE : Mat.SOIL;
  },
};

/** The spirit bridges: gently arched slabs across the chasm, their decks level with the meadow. */
function bridgeSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const b of MERE.bridges) {
    const cz = (b.z0 + b.z1) / 2, cx = chasmX(cz);
    const span = MERE.chasm.half + 1.6;
    const arch = 0.35 * (1 - ((x - cx) / span) ** 2);
    const deck = mereGround(cx - span, cz) - 0.02 + Math.max(0, arch);
    const hw = (b.z1 - b.z0) / 2;
    d = Math.min(d, sdBox(x, y, z, cx, deck - 0.25, cz, span, 0.25, hw, 0.08));
    // Railings along both edges, so meandering walkers slide along instead of stepping off.
    for (const side of [-1, 1]) d = Math.min(d, sdBox(x, y, z, cx, deck + 0.45, cz + side * (hw - 0.12), span - 0.3, 0.45, 0.12, 0.06));
  }
  return d;
}

export const lanternMereSpirit: SdfScene = {
  size: MERE_SIZE,
  sdf: bridgeSdf,
  material: () => Mat.STONE,
};
