import { Mat, fbm, sdBox, sdEllipsoid, smax, smin, type SdfScene } from "@lr/field";

/**
 * "Tumbledown Hollow": a rocky gully cut through a floating island, running west → east,
 * with a high path along its north rim.
 *
 *   portal meadow ─┬─ log trench ─ stone gully (boulder in a notch) ─ slope ─ crumble wall ─ exit
 *                  └─ ramp ─ high path (behind a dry-stone lip) ─ cliff above the exit
 *
 * Wanderers split at the portal meadow: some drop into the gully, some climb the ramp. The
 * gully needs the boulder blasting loose (it tumbles down, bursts the cracked sandstone and
 * sails off the edge); the high path ends in a sheer drop by the lantern tree — float them
 * down, or turn them back. Units: 1 = one lemming height.
 */
export const HOLLOW_SIZE: [number, number, number] = [52, 26, 40];
const CX = 25.5, CZ = 20, RX = 22.5, RZ = 11.5;

/** The lemmings' line (z) and key x positions along it. */
export const HOLLOW = {
  z: 20,
  plateau: 16,
  trench: { x0: 15.2, x1: 16.45, depth: 1.0 },
  gullyStart: 16.45,
  slopeStart: 20.7,
  slopeEnd: 30,
  slope: 0.25,
  wall: { x0: 32.7, x1: 34.1, h: 2.9 },
  runout: { x: 34.5, slope: 0.12 },
  exitX: 38.5,
  entranceX: 8,
  /** The high path: a terrace north of the gully, reached by a ramp from the portal meadow. */
  high: { h: 20.3, x0: 15, x1: 36.2 },
  /** Where the high path squeezes between two standing stones (a blocker fits the gap). */
  gate: { x: 23, z: 13.9, gap: 0.3 },
};

/** Height of the path floor along the gully. */
export function pathHeight(x: number): number {
  const { plateau, slopeStart, slopeEnd, slope, runout } = HOLLOW;
  if (x <= slopeStart) return plateau;
  const h = plateau - slope * (Math.min(x, slopeEnd) - slopeStart);
  // Past the wall the floor tips gently toward the edge, so a boulder that breaks through keeps going.
  return x > runout.x ? h - runout.slope * (x - runout.x) : h;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Island footprint distance: 0 at the centre, 1 at the edge. */
const rim = (x: number, z: number) => Math.hypot((x - CX) / RX, (z - CZ) / RZ);

/** On the rim bank (for long grass). */
export const onHollowRim = (x: number, z: number) => Math.abs(rim(x, z) - 0.87) * Math.min(RX, RZ) < 0.9 && !(x > CX && Math.abs(z - HOLLOW.z) < 2.6);

/** Height of the high path at x: level along the terrace, then the cliff above the exit. */
export function highHeight(x: number): number {
  if (x > HOLLOW.high.x1) return pathHeight(x);
  // West of the ramp top the terrace ends in a jumpable drop back to the portal meadow.
  return HOLLOW.plateau + (HOLLOW.high.h - HOLLOW.plateau) * smooth(12.2, 12.8, x);
}

/** The ramp up to the high path: a straight strip from the portal meadow to the terrace. */
export const RAMP = { ax: 10.4, az: 18.6, bx: 15.4, bz: 13.4, hw: 1.15 };
function rampAt(x: number, z: number): { t: number; w: number } {
  const vx = RAMP.bx - RAMP.ax, vz = RAMP.bz - RAMP.az, L2 = vx * vx + vz * vz;
  const t = ((x - RAMP.ax) * vx + (z - RAMP.az) * vz) / L2;
  const perp = Math.abs((x - RAMP.ax) * vz - (z - RAMP.az) * vx) / Math.sqrt(L2);
  const inside = smooth(-0.15, 0, t) * smooth(1.25, 1.05, t);
  return { t: Math.max(0, Math.min(1, t)), w: smooth(RAMP.hw + 0.35, RAMP.hw, perp) * inside };
}

/** Ground height: the path floor, the steep gully sides, the high path to the north. */
export function hollowGround(x: number, z: number): number {
  const dz = z - HOLLOW.z;
  const n = (fbm(x * 0.09, 0, z * 0.09, 3) - 0.5) * 1.6;
  const p = pathHeight(x);
  // Round the portal the meadow opens out south; east of it, steep gully sides.
  const open = smooth(11.2, 10.9, x);
  // The gully pinches to a notch round the boulder, so it plugs the way.
  const g = Math.exp(-((x - 19.6) ** 2) / 1.2);
  const w = 1.95 - 1.35 * g, sw = 0.65 - 0.25 * g;
  const steep = (a: number) => smooth(w, w + sw, a);
  if (dz > 0) {
    // South: a low stony step (enough to turn a walker) up to a meadow shelf that rolls
    // gently away, so you can look down into the gully from this side.
    const shoulder = 1.3 * Math.exp(-((x - 33) ** 2 + (z - 27) ** 2) / 26);
    const up = (1.5 + n * 0.08) * (1 - open) + smooth(3, 7, dz) * (0.8 + n * 0.5);
    return p + steep(dz) * up + shoulder * smooth(2.8, 4.5, dz) + n * 0.12 * smooth(2.8, 4, dz);
  }
  // North: the high path (up its ramp near the portal); flat landing ground past its cliff.
  const t = x > HOLLOW.high.x1 ? 0 : steep(-dz);
  const h = p + (highHeight(x) - p) * t + n * 0.1 * smooth(1.4, 3, -dz) * (1 - t * 0.7);
  const r = rampAt(x, z);
  return h + (HOLLOW.plateau + (HOLLOW.high.h - HOLLOW.plateau) * r.t - h) * r.w;
}

/** A railing of stones along the ramp's north-west side (the other side drops into the gully). */
function railSdf(x: number, y: number, z: number): number {
  const vx = RAMP.bx - RAMP.ax, vz = RAMP.bz - RAMP.az, L = Math.hypot(vx, vz);
  const nx = vz / L, nz = -vx / L; // left of travel = north-west
  const off = RAMP.hw + 0.12;
  const ax = RAMP.ax + nx * off, az = RAMP.az + nz * off;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (L * L)));
  const dxz = Math.hypot(x - ax - vx * t, z - az - vz * t) - 0.3;
  const h = HOLLOW.plateau + (HOLLOW.high.h - HOLLOW.plateau) * t;
  return Math.max(dxz, y - (h + 1.1), h - 1.5 - y) + (fbm(x * 1.6, y * 1.6, z * 1.6, 2) - 0.5) * 0.1;
}

/** Along the high path's gully edge: a dry-stone lip (open at the ramp) so walkers don't step off. */
function lipSdf(x: number, y: number, z: number): number {
  const { x0, x1 } = HOLLOW.high;
  const zl = HOLLOW.z - 2.85;
  const h = highHeight(Math.min(x, x1));
  const along = Math.max(x0 - x, x - x1 + 0.35);
  let d = Math.max(Math.abs(z - zl) - 0.32, along, y - (h + 1.15), h - 1.2 - y);
  // And across the terrace's west end, from the rim to the ramp.
  d = Math.min(d, sdBox(x, y, z, 12.55, (HOLLOW.plateau + HOLLOW.high.h + 1.15) / 2, 11.6, 0.34, (HOLLOW.high.h + 1.15 - HOLLOW.plateau) / 2 + 0.3, 3.1, 0.1));
  return d + (fbm(x * 1.6, y * 1.6, z * 1.6, 2) - 0.5) * 0.12;
}

/**
 * Across the high path, a dry-stone wall with one narrow gap between two standing stones:
 * wanderers funnel through it, and a single blocker there turns the whole path back.
 */
function gateSdf(x: number, y: number, z: number): number {
  const { x: gx, z: gz, gap } = HOLLOW.gate;
  const h = HOLLOW.high.h;
  const wall = Math.max(sdBox(x, y, z, gx, h + 0.05, 13.5, 0.34, 1.0, 4.2, 0.1), -sdBox(x, y, z, gx, h + 0.4, gz, 0.6, 2, gap, 0.02));
  let d = wall;
  for (const s of [-1, 1]) d = smin(d, sdEllipsoid(x, y, z, gx, h + 0.6, gz + s * (gap + 0.42), 0.5, 1.5, 0.42), 0.2);
  return d + (fbm(x * 1.5, y * 1.5, z * 1.5, 2) - 0.5) * 0.08;
}

/** A grassy bank round the island's rim (open east, where the gully spills over the edge). */
function rimSdf(x: number, y: number, z: number): number {
  const h = hollowGround(x, z);
  let d = Math.abs(rim(x, z) - 0.87) * Math.min(RX, RZ) - 0.38;
  if (x > CX && Math.abs(z - HOLLOW.z) < 2.6) d = 9;
  const ht = 1.25 + (fbm(x * 0.7, 0, z * 0.7, 2) - 0.5) * 0.3;
  return Math.max(d, y - (h + ht), h - 1.5 - y) + (fbm(x * 1.3, y * 1.3, z * 1.3, 2) - 0.5) * 0.14;
}

function islandSdf(x: number, y: number, z: number): number {
  const h = hollowGround(x, z);
  const top = y - h;
  const depth = Math.max(0, h - 2 - y);
  const taper = Math.max(0.04, 1 - Math.pow(depth / 12, 1.35));
  const wob = (fbm(x * 0.15, y * 0.15, z * 0.15, 3) - 0.5) * 0.35;
  const fp = (Math.hypot((x - CX) / RX, (z - CZ) / RZ) - taper - wob) * Math.min(RX, RZ);
  let d = smax(top, fp, 1.4);
  if (y < h - 2.5) d += (fbm(x * 0.35, y * 0.35, z * 0.35, 3) - 0.5) * 1.1;
  // Rock faces (the high path's cliff, the gully steps) get layered, weathered strata.
  else if (y < h - 0.45) d += (fbm(x * 0.8, y * 2.2, z * 0.8, 3) - 0.5) * 0.4 * smooth(h - 0.45, h - 1.2, y);
  return d;
}

/**
 * The trench the log drops into: straight-sided, just wider than the log, and only a step
 * deep past the log's ends (anyone who wanders into a corner can climb out).
 */
function trenchSdf(x: number, y: number, z: number): number {
  const t = HOLLOW.trench, cx = (t.x0 + t.x1) / 2, hx = (t.x1 - t.x0) / 2;
  const deep = sdBox(x, y, z, cx, HOLLOW.plateau - t.depth + 1.5, HOLLOW.z, hx, 1.5, 2.05);
  const step = sdBox(x, y, z, cx, HOLLOW.plateau - 0.22 + 1.5, HOLLOW.z, hx, 1.5, 2.3);
  return Math.min(deep, step);
}

/** Cracked sandstone dammed across the hollow floor: thick, lumpy-topped, flared at the foot. */
function wallSdf(x: number, y: number, z: number): number {
  const w = HOLLOW.wall, h = pathHeight(w.x0);
  const cx = (w.x0 + w.x1) / 2, hx = (w.x1 - w.x0) / 2;
  const up = Math.max(0, Math.min(1, (y - h) / w.h));
  // Thicker at the foot, and an uneven crest.
  const flare = hx + 0.2 * (1 - up) ** 2;
  const crest = h + w.h + (fbm(z * 0.9, 3, x * 0.9, 2) - 0.5) * 0.9;
  const d = Math.max(Math.abs(x - cx) - flare, y - crest, h - 0.02 - y, Math.abs(z - HOLLOW.z) - 3.6);
  return d + (fbm(x * 1.4, y * 1.4, z * 1.4, 2) - 0.5) * 0.14;
}

/** Mossy boulders heaped at the west end so the lemmings turn round there. */
const WEST_ROCKS: [number, number, number, number, number, number][] = [
  [4.6, 16.4, 20, 1.3, 1.5, 2.6],
  [5.4, 16.1, 18.2, 1.0, 1.1, 1.2],
  [5.2, 16.2, 21.9, 1.1, 1.2, 1.1],
];
/** Rocks on the banks, for looks. */
const BANK_ROCKS: [number, number, number, number, number, number][] = [
  [27, 19.6, 11.6, 1.0, 0.8, 0.9],
  [26, 16.1, 23.9, 1.0, 0.8, 1.1],
  [12, 17, 23.4, 0.9, 0.7, 0.8],
];
function rocksSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const [rx, ry, rz, ax, ay, az] of [...WEST_ROCKS, ...BANK_ROCKS]) d = smin(d, sdEllipsoid(x, y, z, rx, ry, rz, ax, ay, az), 0.5);
  return d + (fbm(x * 0.8, y * 0.8, z * 0.8, 2) - 0.5) * 0.25;
}

export const tumbledownHollow: SdfScene = {
  size: HOLLOW_SIZE,
  sdf(x, y, z) {
    let d = islandSdf(x, y, z);
    d = smax(d, -trenchSdf(x, y, z), 0.05);
    d = smin(d, rocksSdf(x, y, z), 0.5);
    d = Math.min(d, wallSdf(x, y, z));
    d = smin(d, lipSdf(x, y, z), 0.3);
    d = Math.min(d, gateSdf(x, y, z));
    d = smin(d, railSdf(x, y, z), 0.25);
    return smin(d, rimSdf(x, y, z), 0.4);
  },
  material(x, y, z) {
    if (wallSdf(x, y, z) < 0.25 && y > pathHeight(x) + 0.05) return Mat.CRUMBLE;
    if (rocksSdf(x, y, z) < 0.15 || lipSdf(x, y, z) < 0.2 || gateSdf(x, y, z) < 0.2 || railSdf(x, y, z) < 0.2) return Mat.STONE;
    const h = hollowGround(x, z);
    if (y < h - 2.2) return Mat.STONE;
    // The gully floor and its lower banks are bare rock: bombs leave no crater here.
    const dz = Math.abs(z - HOLLOW.z);
    if (x > HOLLOW.gullyStart && x < HOLLOW.slopeEnd + 0.5 && dz < 3.2 && y < pathHeight(x) + 0.3 + smooth(1.6, 3.2, dz) * 1.2) return Mat.STONE;
    return Mat.SOIL;
  },
};
