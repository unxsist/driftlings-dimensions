import { Mat, fbm, sdBox, sdEllipsoid, smax, smin, type SdfScene } from "@lr/field";

/**
 * "Tumbledown Hollow": a rocky gully cut through a floating island, running west → east.
 *
 *   entrance plateau ─ log trench ─ stone gully (boulder in a notch) ─ slope ─ hollow floor
 *   ─ crumble wall ─ exit ─ island edge
 *
 * The lemmings roll the log into the trench themselves. The boulder blocks the gully; blast
 * it loose and it tumbles down the slope, bursts through the cracked sandstone and sails off
 * the edge, clearing the way home. Units: 1 = one lemming height.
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

/** Ground height: the path floor, with the hollow's sides rising away from it. */
export function hollowGround(x: number, z: number): number {
  const dz = Math.abs(z - HOLLOW.z);
  const n = (fbm(x * 0.09, 0, z * 0.09, 3) - 0.5) * 1.6;
  // Flat walkable strip ±1.6 either side of the line; the banks rise beyond it.
  const bank = smooth(1.7, 4.8, dz) * (3.0 + n);
  // A knoll on the north side over the boulder, and a gentle shoulder south-east.
  const knoll = 2.2 * Math.exp(-((x - 20) ** 2 + (z - 13.5) ** 2) / 18);
  const shoulder = 1.3 * Math.exp(-((x - 33) ** 2 + (z - 27) ** 2) / 26);
  return pathHeight(x) + bank + (knoll + shoulder) * smooth(1.5, 4, dz) + n * 0.15 * smooth(1.4, 3, dz);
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
  return d;
}

/** The trench the log drops into: straight-sided, just wider than the log. */
function trenchSdf(x: number, y: number, z: number): number {
  const t = HOLLOW.trench;
  return sdBox(x, y, z, (t.x0 + t.x1) / 2, HOLLOW.plateau - t.depth + 1.5, HOLLOW.z, (t.x1 - t.x0) / 2, 1.5, 2.6);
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
  [22.5, 17.3, 16.6, 1.2, 0.9, 1.0],
  [26, 16.1, 23.9, 1.0, 0.8, 1.1],
  [12, 17, 23.4, 0.9, 0.7, 0.8],
  [36.5, 15.2, 16.4, 1.3, 1.0, 1.1],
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
    return d;
  },
  material(x, y, z) {
    if (wallSdf(x, y, z) < 0.25 && y > pathHeight(x) + 0.05) return Mat.CRUMBLE;
    if (rocksSdf(x, y, z) < 0.15) return Mat.STONE;
    const h = hollowGround(x, z);
    if (y < h - 2.2) return Mat.STONE;
    // The gully floor and its lower banks are bare rock: bombs leave no crater here.
    const dz = Math.abs(z - HOLLOW.z);
    if (x > HOLLOW.gullyStart && x < HOLLOW.slopeEnd + 0.5 && dz < 3.2 && y < pathHeight(x) + 0.3 + smooth(1.6, 3.2, dz) * 1.2) return Mat.STONE;
    return Mat.SOIL;
  },
};
