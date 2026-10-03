import { fbm, sdEllipsoid, smin, vnoise } from "@driftlings/field";
import { rngOf } from "./decor";

/** A cone hanging down (one of the points the root tapers to, or a small rock spur). */
interface Spire {
  x: number;
  z: number;
  /** Depths below the rim (world units) where it starts (hidden in the rock above) and ends. */
  top: number;
  bottom: number;
  /** Radius at the top, how it narrows (1: straight; more: pinched to a needle), how it wanders. */
  r: number;
  k: number;
  sway: number;
  phase: number;
}

/** A boulder bulging out of the root's side. */
interface Lobe {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

/** Smooth maximum (the rounded lip where the land meets its cliff). */
const smaxK = (a: number, b: number, k: number) => -smin(-a, -b, k);

const smooth01 = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The rock an island hangs from (docs/art/ref/ui-hud-lantern-felt.png): below the rim a cliff
 * of layered stone drops straight for a few units, then the rock tapers in, with ledges where
 * harder strata stand out, boulders bulging from its sides, cracks running down it and spurs
 * hanging from it, to one or two points far below. Its shape follows the island's outline (the
 * distance in from the shore) and the level's seed, so every island has its own root.
 *
 * Only the rock below the land is shaped here: `TerrainGen.islandSdf` keeps the top and the
 * rim's cliffs as they are and asks for `sdf` below them.
 */
export class IslandRoot {
  /** Distance in from the shore (world units) per map cell; 0 off the island. */
  readonly shore: Float32Array;
  /** World y of the root's top: just under the island's lowest land. */
  readonly rim: number;
  /** How far in from the shore the island's fattest spot is. */
  readonly R: number;
  /** Depths below the rim: where the cliff starts to taper in, and where the root's belly closes. */
  readonly wall: number;
  readonly belly: number;
  /** How the belly rounds under (more: fuller, closing late). */
  private pb: number;
  /** Strata: band height, how far the softer layers sit back, and their tilt. */
  readonly band: number;
  private bulge: number;
  private tilt: [number, number];
  private crackSeed: number;
  readonly tips: Spire[] = [];
  readonly spurs: Spire[] = [];
  readonly lobes: Lobe[] = [];
  /** Boulders standing out of the cliffs under the rim (past the shore: `TerrainGen.sdf` adds them). */
  readonly boulders: Lobe[] = [];
  /** World y of the root's lowest point. */
  readonly bottom: number;

  constructor(
    private h: Float32Array,
    private nx: number,
    private nz: number,
    private G: number,
    seed: string,
  ) {
    this.shore = shoreDistance(h, nx, nz, G);
    let R = 0, rim = Infinity;
    for (let k = 0; k < nx * nz; k++) {
      if (Number.isNaN(h[k]!)) continue;
      R = Math.max(R, this.shore[k]!);
      if (this.shore[k]! > 1) rim = Math.min(rim, h[k]!);
    }
    this.R = Math.max(R, 1);
    this.rim = (Number.isFinite(rim) ? rim : 14) - 0.4;
    const rr = rngOf(`${seed}:root`);
    // The island's own build: a taller or shorter cliff, a fuller or leaner belly, its strata.
    this.wall = 1.6 + rr() * 1.2;
    this.belly = Math.max(11, Math.min(22, this.R * (0.8 + rr() * 0.25) + 6));
    this.pb = 1.15 + rr() * 0.35;
    this.band = 2.4 + rr() * 1.1;
    this.bulge = 0.55 + rr() * 0.35;
    this.tilt = [(rr() - 0.5) * 0.12, (rr() - 0.5) * 0.12];
    this.crackSeed = rr() * 100;
    this.placeTips(rr);
    this.placeSpurs(rr);
    this.placeLobes(rr);
    this.placeBoulders(rr);
    let deepest = this.belly;
    for (const b of this.boulders) deepest = Math.max(deepest, this.rim - b.y + b.ry);
    for (const s of [...this.tips, ...this.spurs]) deepest = Math.max(deepest, s.bottom);
    this.bottom = this.rim - deepest;
  }

  /** Distance in from the shore at (x, z), smoothly between cells. */
  shoreAt(x: number, z: number): number {
    const { nx, nz, G } = this;
    const fx = Math.max(0, Math.min(nx - 1.001, x / G - 0.5)), fz = Math.max(0, Math.min(nz - 1.001, z / G - 0.5));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const s = this.shore, k = iz * nx + ix;
    return (s[k]! * (1 - tx) + s[k + 1]! * tx) * (1 - tz) + (s[k + nx]! * (1 - tx) + s[k + nx + 1]! * tx) * tz;
  }

  /** How far the belly has drawn in at depth t below the rim (0 at the cliff, R where it closes). */
  private shrink(t: number): number {
    const u = Math.max(0, Math.min(1, (t - this.wall) / (this.belly - this.wall)));
    return this.R * Math.pow(u, this.pb);
  }
  /** Its rate of change with depth (the belly's steepest pull, for distance bounds). */
  private shrinkRate(t: number): number {
    const u = Math.max(0, Math.min(1, (t - this.wall) / (this.belly - this.wall)));
    return (this.R * this.pb * Math.pow(u, this.pb - 1)) / (this.belly - this.wall);
  }
  /** The depth where the belly's underside lies under a spot `s` in from the shore. */
  private bellyAt(s: number): number {
    return this.wall + (this.belly - this.wall) * Math.pow(Math.min(1, Math.max(0, (s + 0.6) / this.R)), 1 / this.pb);
  }

  /**
   * The strata at depth t below the rim: 0 where a harder layer stands out (its top a ledge),
   * up to the bulge where the softer rock under it sits back; `below` (depth under the land
   * right here) fades them in under the lip. Also returns the steepest change nearby.
   */
  private strata(t: number, below: number, x: number, z: number): [number, number] {
    const ramp = smooth01(1.5, 3, below);
    if (ramp <= 0) return [0, 0];
    const wob = (vnoise(x * 0.09, 5.5, z * 0.09) - 0.5) * 1.4;
    const ph = (t + this.tilt[0] * x + this.tilt[1] * z + wob) / this.band;
    const f = ph - Math.floor(ph);
    const RISE = 0.22;
    const p = f < 1 - RISE ? smooth01(0, 1 - RISE, f) : 1 - smooth01(1 - RISE, 1, f);
    // Within reach of a riser (the ledge), the profile changes fast.
    const toRise = Math.min(Math.abs(f - (1 - RISE / 2)), Math.abs(f + RISE / 2)) * this.band;
    const gLow = (this.bulge * 1.5) / ((1 - RISE) * this.band), gHigh = (this.bulge * 1.5) / (RISE * this.band);
    return [this.bulge * p * ramp, (gLow + (gHigh - gLow) * (1 - smooth01(1.4, 2.4, toRise))) * ramp + 0.1];
  }

  /**
   * Signed distance to the island's rock below its land at (x, y, z), an underestimate where
   * the shapes are steep: the rim's cliffs (`top`: height over the land here, `e`: distance
   * out from the shore, `hTop`: the land's height) going down into the root.
   */
  sdf(x: number, y: number, z: number, top: number, e: number, hTop: number): number {
    const t = this.rim - y;
    const below = hTop - y;
    const s = this.shoreAt(x, z);
    const [band, gb] = this.strata(t, below, x, z);
    // The cliffs under the rim, banded by the strata.
    const wall = smaxK(top, e + band, 0.7) / Math.sqrt(1 + gb * gb);
    // The belly: inside wherever the spot is further in from the shore than it has drawn in.
    const gs = this.shrinkRate(t + 1.6);
    let d = (this.shrink(t) + band - s - 0.6) / Math.sqrt(1 + (gs + gb) * (gs + gb));
    for (const p of this.tips) d = smin(d, this.spire(p, x, t, z, band), 3);
    for (const p of this.spurs) {
      // Far from a spur's axis: it can't matter (cheap test before the cone).
      const dx = x - p.x, dz = z - p.z, reach = p.r + p.sway + 3;
      if (dx * dx + dz * dz > reach * reach || t < p.top - 3 || t > p.bottom + 3) continue;
      d = smin(d, this.spire(p, x, t, z, band), 1.1);
    }
    for (const l of this.lobes) {
      const dx = x - l.x, dy = y - l.y, dz = z - l.z, reach = Math.max(l.rx, l.ry, l.rz) + 2.5;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      d = smin(d, sdEllipsoid(x, y, z, l.x, l.y, l.z, l.rx, l.ry, l.rz) + band * 0.5, 1.3);
    }
    // Big craggy lumps: on the belly both ways; on the cliffs only hollows (they can't stand
    // out past the shore, where the land's map ends).
    const deep = smooth01(1.5, 4, below);
    // (Gentler down where the root narrows to its points, so they stay whole.)
    const lump = deep > 0 ? (fbm(x * 0.11, y * 0.11 + 40, z * 0.11, 2) - 0.3) * 2.2 * deep * (1 - 0.7 * smooth01(this.belly * 0.6, this.belly + 4, t)) : 0;
    d = Math.max(wall + Math.max(0, lump), d + lump);
    // Cracks running down the rock (joints), in some stretches of it.
    const where = deep > 0 ? smooth01(0.5, 0.62, vnoise(x * 0.06 + this.crackSeed, 2.5, z * 0.06)) * deep : 0;
    if (where > 0) {
      const c = Math.abs(vnoise(x * 0.17, 7.3 + this.crackSeed, z * 0.17) - 0.5);
      // The groove's walls are steep: the distance is scaled down near it (smoothly).
      if (c < 0.24) d = (d + 0.75 * where * (1 - smooth01(0, 0.12, c))) / (1 + 1.3 * where * (1 - smooth01(0.12, 0.24, c)));
    }
    return d;
  }

  /** A hanging cone: wandering a little, narrowing to its point, banded like the rock above. */
  private spire(p: Spire, x: number, t: number, z: number, band: number): number {
    const ax = p.x + Math.sin(t * 0.21 + p.phase) * p.sway, az = p.z + Math.cos(t * 0.17 + p.phase) * p.sway;
    const rho = Math.hypot(x - ax, z - az);
    if (t > p.bottom) return Math.hypot(rho, t - p.bottom);
    const len = p.bottom - p.top;
    const v = Math.max(0, (t - p.top) / len);
    const r = p.r * Math.pow(1 - v, p.k);
    const g = (p.r * p.k) / len + p.sway * 0.21 + 0.5;
    // Hidden in the rock above its top: capped there.
    return Math.max((rho - r + band * (r / p.r)) / Math.sqrt(1 + g * g), p.top - 2 - t);
  }

  /** The points the root tapers to: the island's fattest spot, and a second where it's long. */
  private placeTips(rr: () => number) {
    const { nx, nz, G, shore, R } = this;
    // Local maxima of the distance in from the shore, biggest first.
    const peaks: [number, number, number][] = [];
    for (let iz = 2; iz < nz - 2; iz += 2) for (let ix = 2; ix < nx - 2; ix += 2) {
      const s = shore[iz * nx + ix]!;
      if (s < R * 0.5) continue;
      let top = true;
      for (let dz = -4; dz <= 4 && top; dz += 2) for (let dx = -4; dx <= 4; dx += 2) if (shore[(iz + dz) * nx + ix + dx]! > s) {
        top = false;
        break;
      }
      if (top) peaks.push([(ix + 0.5) * G, (iz + 0.5) * G, s]);
    }
    peaks.sort((a, b) => b[2] - a[2]);
    const want = 1 + (R > 7 ? 1 : 0) + (R > 12 && rr() < 0.4 ? 1 : 0);
    for (const [x, z, s] of peaks) {
      if (this.tips.length >= want) break;
      if (this.tips.length && s < R * 0.62) break;
      if (this.tips.some((p) => Math.hypot(p.x - x, p.z - z) < Math.max(10, R * 1.3))) continue;
      const first = !this.tips.length;
      const k = s / R;
      const jx = (rr() - 0.5) * s * 0.5, jz = (rr() - 0.5) * s * 0.5;
      this.tips.push({
        x: x + jx, z: z + jz,
        top: this.wall + (this.belly - this.wall) * (first ? 0.35 : 0.5),
        bottom: this.bellyAt(s) + Math.max(5, Math.min(13, R * 0.6 + 3)) * (first ? 1 : 0.6 + rr() * 0.25) * k,
        r: Math.max(2.2, Math.min(8, s * (first ? 0.62 : 0.5))),
        k: 1.1 + rr() * 0.35,
        sway: 0.6 + rr() * 1.2,
        phase: rr() * 6.28,
      });
    }
  }

  /** Small rock spurs hanging from the belly, like stalactites. */
  private placeSpurs(rr: () => number) {
    const { R } = this;
    const want = Math.round(Math.max(4, Math.min(14, R * 0.75)));
    for (let tries = 0; this.spurs.length < want && tries < want * 60; tries++) {
      const k = Math.floor(rr() * this.shore.length);
      const s = this.shore[k]!;
      if (s < Math.max(2.2, R * 0.22) || s > R * 0.88) continue;
      const x = ((k % this.nx) + rr()) * this.G, z = (Math.floor(k / this.nx) + rr()) * this.G;
      if (this.tips.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 1.5)) continue;
      if (this.spurs.some((p) => Math.hypot(p.x - x, p.z - z) < 3)) continue;
      const r = 0.5 + rr() * 0.9 * Math.min(1.4, R / 10);
      const under = this.bellyAt(s);
      this.spurs.push({ x, z, top: under - 1.4, bottom: under + 1.8 + rr() * 4.5 * Math.min(1.4, R / 10), r, k: 1.05 + rr() * 0.5, sway: 0.2 + rr() * 0.4, phase: rr() * 6.28 });
    }
  }

  /** Distance to the boulders under the rim (far: a cheap bound). */
  boulderSdf(x: number, y: number, z: number): number {
    let d = 99;
    for (const b of this.boulders) {
      const dx = x - b.x, dy = y - b.y, dz = z - b.z, reach = Math.max(b.rx, b.ry, b.rz) + 2.5;
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      d = Math.min(d, sdEllipsoid(x, y, z, b.x, b.y, b.z, b.rx, b.ry, b.rz) + (vnoise(x * 1.1, y * 1.1, z * 1.1) - 0.5) * 0.35);
    }
    return d;
  }

  /** Boulders half out of the cliffs just under the rim, well below the land. */
  private placeBoulders(rr: () => number) {
    const { R } = this;
    const want = Math.round(Math.max(6, Math.min(26, R * 1.8)));
    for (let tries = 0; this.boulders.length < want && tries < want * 80; tries++) {
      const k = Math.floor(rr() * this.shore.length);
      const s = this.shore[k]!;
      if (s < 0.3 || s > 1.4) continue;
      const land = this.h[k]!;
      const r = (0.9 + rr() * 1.3) * Math.min(1.3, Math.max(0.8, R / 11));
      const ry = r * (0.65 + rr() * 0.25);
      const y = this.rim - (this.wall * 0.6 + rr() * (this.wall + 3));
      if (y + ry > land - 2.3) continue;
      const x = ((k % this.nx) + 0.5) * this.G, z = (Math.floor(k / this.nx) + 0.5) * this.G;
      if (this.boulders.some((b) => Math.hypot(b.x - x, b.z - z, b.y - y) < b.rx + r * 0.8)) continue;
      this.boulders.push({ x, y, z, rx: r * (0.9 + rr() * 0.4), ry, rz: r * (0.9 + rr() * 0.4) });
    }
  }

  /** Boulders bulging from the root's sides, at all depths. */
  private placeLobes(rr: () => number) {
    const { R } = this;
    const want = Math.round(Math.max(5, Math.min(18, R * 1.1)));
    for (let tries = 0; this.lobes.length < want && tries < want * 80; tries++) {
      const t = this.wall + 1 + rr() * (this.belly - this.wall) * 0.75;
      const at = this.shrink(t) + 0.6;
      const k = Math.floor(rr() * this.shore.length);
      const s = this.shore[k]!;
      const r = (1.4 + rr() * 1.8) * Math.min(1.5, Math.max(0.7, R / 11));
      if (Math.abs(s - at) > 0.35 || s < r + 0.4) continue;
      const x = ((k % this.nx) + 0.5) * this.G, z = (Math.floor(k / this.nx) + 0.5) * this.G;
      if (this.lobes.some((l) => Math.hypot(l.x - x, l.z - z, l.y - (this.rim - t)) < l.rx + r)) continue;
      this.lobes.push({ x, y: this.rim - t, z, rx: r * (0.9 + rr() * 0.4), ry: r * (0.6 + rr() * 0.3), rz: r * (0.9 + rr() * 0.4) });
    }
  }
}

/**
 * Distance in from the shore for every cell of the land map (exact Euclidean distance to the
 * nearest cell off the island, in world units; 0 off it). Felzenszwalb's two-pass transform.
 */
function shoreDistance(h: Float32Array, nx: number, nz: number, G: number): Float32Array {
  const INF = 1e12;
  // Padded by a ring of sea, so land at the map's border still has a shore.
  const W = nx + 2, H = nz + 2;
  const f = new Float64Array(W * H);
  for (let iz = 0; iz < H; iz++) for (let ix = 0; ix < W; ix++) {
    const land = ix > 0 && iz > 0 && ix <= nx && iz <= nz && !Number.isNaN(h[(iz - 1) * nx + ix - 1]!);
    f[iz * W + ix] = land ? INF : 0;
  }
  const n = Math.max(W, H);
  const line = new Float64Array(n), out = new Float64Array(n), v = new Int32Array(n), zz = new Float64Array(n + 1);
  const pass = (len: number, get: (i: number) => number, set: (i: number, d: number) => void) => {
    for (let i = 0; i < len; i++) line[i] = get(i);
    let k = 0;
    v[0] = 0;
    zz[0] = -Infinity;
    zz[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s = (line[q]! + q * q - (line[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      while (s <= zz[k]!) {
        k--;
        s = (line[q]! + q * q - (line[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      }
      k++;
      v[k] = q;
      zz[k] = s;
      zz[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (zz[k + 1]! < q) k++;
      out[q] = (q - v[k]!) * (q - v[k]!) + line[v[k]!]!;
    }
    for (let i = 0; i < len; i++) set(i, out[i]!);
  };
  for (let iz = 0; iz < H; iz++) pass(W, (i) => f[iz * W + i]!, (i, d) => (f[iz * W + i] = d));
  for (let ix = 0; ix < W; ix++) pass(H, (i) => f[i * W + ix]!, (i, d) => (f[i * W + ix] = d));
  const shore = new Float32Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const d = f[(iz + 1) * W + ix + 1]!;
    // From cell centres to the shore line between cells.
    shore[iz * nx + ix] = d > 0 ? Math.max(0, Math.sqrt(d) * G - G / 2) : 0;
  }
  return shore;
}
