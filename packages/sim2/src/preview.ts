import { Mat, icos, isin, type DensityField } from "@lr/field";
import { GROUND_BLOCKED, GROUND_NONE, groundBetween, materialAt, solid } from "./sample";
import { BASH_R, BASH_STEP, DIG_STEP, HEAD_LOW, PLANKS, PLANK_RISE, PLANK_RUN, SPLAT_HEIGHT, STEP_UP } from "./sim";

/**
 * Read-only forecasts of what a skill will carve or build, using the sim's own probes and
 * constants. They look at the terrain as it is now (not other lemmings or future digging),
 * so the UI can draw a "shape ghost" before the player commits.
 */

const Q14 = 16384;
const fwdX = (h: number, d: number) => Math.trunc((isin(h) * d) / Q14);
const fwdZ = (h: number, d: number) => Math.trunc((icos(h) * d) / Q14);
/** Look this far down when a dig breaks through, and stop forecasting a dig past it. */
const DIG_MAX = 12 * 1024;
const BASH_MAX = 10 * 1024;

export interface DigForecast {
  /** How far the floor sinks before the digger stops (Q). */
  depth: number;
  /** "stone": stops on stone; "through": breaks into air; "deep": still digging at DIG_MAX. */
  end: "stone" | "through" | "deep";
  /** For "through": the drop below the hole (Q), or -1 if there is no ground at all. */
  drop: number;
}

export function forecastDig(f: DensityField, x: number, y: number, z: number): DigForecast {
  let yy = y;
  while (y - yy < DIG_MAX) {
    if (materialAt(f, x, yy - 120, z) === Mat.STONE) return { depth: y - yy, end: "stone", drop: 0 };
    // Each scoop lowers the floor by DIG_STEP; if there is air under the new floor it falls.
    const floor = yy - DIG_STEP;
    if (!solid(f, x, floor - 64, z)) {
      const g = groundBetween(f, x, floor - 64, floor - 30 * 1024, z);
      return { depth: y - floor, end: "through", drop: g === GROUND_NONE || g === GROUND_BLOCKED ? -1 : floor - g };
    }
    yy = floor;
  }
  return { depth: DIG_MAX, end: "deep", drop: 0 };
}

export interface BashForecast {
  /** The basher's foot positions along the tunnel, [x, y, z] in Q (empty when there's no wall). */
  path: [number, number, number][];
  /** Index in `path` where carving starts (before that it walks up to the wall). */
  carveFrom: number;
  /** "open": breaks out the far side; "stone": turns back at stone; "long": still bashing at BASH_MAX; "none": no wall. */
  end: "open" | "stone" | "long" | "none";
}

/**
 * Replays the sim's bash loop against the terrain plus the spheres it would have carved so
 * far, so the tunnel follows the ground the way the real basher does.
 */
export function forecastBash(f: DensityField, x: number, y: number, z: number, h: number): BashForecast {
  const carved: [number, number, number][] = [];
  const r2 = BASH_R * BASH_R;
  const solidV = (px: number, py: number, pz: number) => {
    for (const [cx, cy, cz] of carved) {
      const dx = px - cx, dy = py - cy, dz = pz - cz;
      if (dx * dx + dy * dy + dz * dz < r2) return false;
    }
    return solid(f, px, py, pz);
  };
  const groundV = (px: number, top: number, bottom: number, pz: number) => {
    if (solidV(px, top, pz)) return GROUND_BLOCKED;
    for (let yy = top - 64; yy >= bottom; yy -= 64) if (solidV(px, yy, pz)) return yy + 64;
    return GROUND_NONE;
  };
  const path: [number, number, number][] = [[x, y, z]];
  let carveFrom = -1;
  for (let n = 0; n * BASH_STEP < BASH_MAX; n++) {
    const px = x + fwdX(h, 380), pz = z + fwdZ(h, 380);
    const high = solidV(px, y + 450, pz), low = solidV(px, y + 200, pz);
    if (!high && !low) {
      const fx2 = x + fwdX(h, 750), fz2 = z + fwdZ(h, 750);
      if (!(solidV(fx2, y + 450, fz2) || solidV(fx2, y + 200, fz2))) break;
      const nx = x + fwdX(h, BASH_STEP), nz = z + fwdZ(h, BASH_STEP);
      const g = groundV(nx, y + STEP_UP, y - 300, nz);
      if (g === GROUND_NONE || g === GROUND_BLOCKED) break;
      x = nx; z = nz; y = g;
      path.push([x, y, z]);
      continue;
    }
    if (materialAt(f, px, high ? y + 450 : y + 200, pz) === Mat.STONE) return { path, carveFrom: Math.max(0, carveFrom), end: "stone" };
    if (carveFrom < 0) carveFrom = path.length - 1;
    carved.push([x + fwdX(h, 260), y + BASH_R - 20, z + fwdZ(h, 260)]);
    const nx = x + fwdX(h, BASH_STEP), nz = z + fwdZ(h, BASH_STEP);
    const g = groundV(nx, y + 200, y - 300, nz);
    x = nx; z = nz;
    if (g !== GROUND_NONE && g !== GROUND_BLOCKED) y = g;
    path.push([x, y, z]);
  }
  if (carveFrom < 0) return { path: [], carveFrom: 0, end: "none" };
  const last = path.length * BASH_STEP >= BASH_MAX;
  return { path, carveFrom, end: last ? "long" : "open" };
}

export interface BuildForecast {
  /** Plank centres and top heights, as the sim will lay them: [x, y, z] in Q. */
  planks: [number, number, number][];
  /** "full": lays every plank; "bonk": turns back when its head would hit something. */
  end: "full" | "bonk";
}

export function forecastBuild(f: DensityField, x: number, y: number, z: number, h: number, left = PLANKS): BuildForecast {
  const planks: [number, number, number][] = [];
  let cx = x, cy = y, cz = z;
  for (let k = 0; k < left; k++) {
    const ax = cx + fwdX(h, PLANK_RUN), az = cz + fwdZ(h, PLANK_RUN);
    if (solid(f, ax, cy + PLANK_RISE + HEAD_LOW, az) || solid(f, ax, cy + PLANK_RISE + 200, az)) return { planks, end: "bonk" };
    planks.push([cx + fwdX(h, 180), cy + PLANK_RISE, cz + fwdZ(h, 180)]);
    cx = ax;
    cz = az;
    cy += PLANK_RISE;
  }
  return { planks, end: "full" };
}

/** True when a fall of `drop` Q units kills a lemming without an umbrella. */
export const isSplat = (drop: number) => drop < 0 || drop > SPLAT_HEIGHT;
