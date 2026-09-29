import { Mat, fbm, sdBox, sdEllipsoid, smax, smin, type SdfScene } from "@lr/field";

/**
 * "Echo Mere": one floating meadow, two phases.
 *
 * Now: a mossy stone ruin stands across the way, too hard and too tall for any skill; the
 * lemmings pace between the rocks by the portal and the ruin.
 * Echo: the ruin was never built, but the floor beyond has fallen away into the sky.
 *
 * Phase a lemming into the echo, let it build over the collapse, then send the rest through
 * once the bridge stands. Units: 1 = one lemming height.
 */
export const ECHO_SIZE: [number, number, number] = [50, 26, 36];
const CX = 25, CZ = 18, RX = 20.5, RZ = 11.5, TOP = 14;

export const ECHO = {
  z: 18,
  entranceX: 8.5,
  /** The ruin (now only). */
  ruin: { x0: 16, x1: 17.2, h: 3.4 },
  /** The collapse (echo only). */
  pit: { x0: 22.4, x1: 25.3, hz: 2.3 },
  exitX: 32.5,
};

export function echoGround(x: number, z: number): number {
  let h = TOP + (fbm(x * 0.08, 0, z * 0.08, 3) - 0.5) * 1.4;
  // Keep the lemmings' line level so the puzzle reads; gentle hummocks elsewhere.
  const off = Math.abs(z - ECHO.z);
  h = TOP + (h - TOP) * Math.min(1, Math.max(0, (off - 1.5) / 3));
  h += 1.6 * Math.exp(-((x - 30) ** 2 + (z - 9.5) ** 2) / 20);
  h += 1.1 * Math.exp(-((x - 13) ** 2 + (z - 27) ** 2) / 18);
  return h;
}

function islandSdf(x: number, y: number, z: number): number {
  const h = echoGround(x, z);
  const top = y - h;
  const depth = Math.max(0, h - 2 - y);
  const taper = Math.max(0.04, 1 - Math.pow(depth / 12, 1.35));
  const wob = (fbm(x * 0.15, y * 0.15, z * 0.15, 3) - 0.5) * 0.35;
  const fp = (Math.hypot((x - CX) / RX, (z - CZ) / RZ) - taper - wob) * Math.min(RX, RZ);
  let d = smax(top, fp, 1.4);
  if (y < h - 2.5) d += (fbm(x * 0.35, y * 0.35, z * 0.35, 3) - 0.5) * 1.1;
  return d;
}

/** Rocks heaped behind the portal so the lemmings turn round there (both phases). */
const WEST: [number, number, number, number, number, number][] = [
  [5.2, 14.5, 18, 1.2, 1.5, 2.8],
  [6, 14.3, 15.2, 0.9, 1.1, 1.1],
  [5.8, 14.3, 20.9, 1.0, 1.2, 1.0],
];
function westSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const [rx, ry, rz, ax, ay, az] of WEST) d = smin(d, sdEllipsoid(x, y, z, rx, ry, rz, ax, ay, az), 0.5);
  return d + (fbm(x * 0.8, y * 0.8, z * 0.8, 2) - 0.5) * 0.25;
}

/** Now: a mossy ruin wall across the island, with a broken crest and fallen blocks. */
function ruinSdf(x: number, y: number, z: number): number {
  const r = ECHO.ruin, h = TOP;
  const crest = h + r.h - Math.abs(Math.sin(z * 0.9)) * 0.7 - (fbm(z * 0.6, 1, 1, 2) - 0.5) * 0.8;
  const wall = Math.max(Math.abs(x - (r.x0 + r.x1) / 2) - (r.x1 - r.x0) / 2, y - crest, h - 1 - y, Math.abs(z - ECHO.z) - 9);
  const rubble = Math.min(
    sdEllipsoid(x, y, z, 18.6, h + 0.2, 13.5, 0.6, 0.45, 0.5),
    sdEllipsoid(x, y, z, 14.9, h + 0.15, 23.4, 0.5, 0.35, 0.6),
  );
  return Math.min(wall, rubble) + (fbm(x * 1.1, y * 1.1, z * 1.1, 2) - 0.5) * 0.2;
}

/** Echo: the floor beyond the ruin line has fallen through into the sky. */
function pitSdf(x: number, y: number, z: number): number {
  const p = ECHO.pit;
  return sdBox(x, y, z, (p.x0 + p.x1) / 2, TOP - 6, ECHO.z, (p.x1 - p.x0) / 2, 9, p.hz, 0.15) + (fbm(x * 0.7, y * 0.7, z * 0.7, 2) - 0.5) * 0.3;
}

/** Echo: standing stones in a ring on the hill — the echo's own landmark. */
const STONES: [number, number][] = [[28.5, 8.6], [30.6, 8.1], [32.2, 9.7], [31.5, 11.6]];
function stonesSdf(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const [sx, sz] of STONES) d = Math.min(d, sdBox(x, y, z, sx, echoGround(sx, sz) + 1, sz, 0.28, 1.1, 0.4, 0.12));
  return d;
}

const base = (x: number, y: number, z: number) => smin(islandSdf(x, y, z), westSdf(x, y, z), 0.5);

function material(x: number, y: number, z: number, extra: (x: number, y: number, z: number) => number): number {
  if (westSdf(x, y, z) < 0.15 || extra(x, y, z) < 0.2) return Mat.STONE;
  return y < echoGround(x, z) - 2.2 ? Mat.STONE : Mat.SOIL;
}

export const echoMereNow: SdfScene = {
  size: ECHO_SIZE,
  sdf: (x, y, z) => Math.min(base(x, y, z), ruinSdf(x, y, z)),
  material: (x, y, z) => material(x, y, z, ruinSdf),
};

export const echoMereEcho: SdfScene = {
  size: ECHO_SIZE,
  sdf: (x, y, z) => Math.min(smax(base(x, y, z), -pitSdf(x, y, z), 0.3), stonesSdf(x, y, z)),
  material: (x, y, z) => material(x, y, z, stonesSdf),
};
