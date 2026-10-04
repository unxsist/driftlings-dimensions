import { Mat, fbm, sdBox, sdCapsule, sdEllipsoid, smax, smin, type SdfScene } from "@driftlings/field";
import type { Compiled, EdgeGeo } from "./compile";
import { IslandRoot } from "./root";
import { BASE_Y } from "./spec";

type V3 = [number, number, number];

/** Grid cell size (world units) for the generator's maps. */
const G = 0.25;
/** Kinds whose path runs on the ground (the land grows around them). */
const GROUND = new Set(["walk", "tunnel", "blast", "cart", "gate", "door"]);

/**
 * The island around a level's paths.
 *
 * A 2D map (a quarter-unit grid) gives every spot the height of the path it belongs to: the
 * nearest path, allowing for each path's reach (width + margin). Where land of two tiers
 * meets, the higher one ends in a cliff; along a path that rises, the land rises with it.
 * Away from the paths the land rolls gently and rounds off at the island's edge, and below
 * hangs a deep root of layered rock (root.ts). Then the level's features are shaped in: chasms under
 * bridges, rock heaped over tunnels, crumbly walls for bombs, caves under dig floors, brook
 * channels, and a rock outcrop for the portal.
 */
export class TerrainGen {
  readonly size: [number, number, number];
  readonly nx: number;
  readonly nz: number;
  /** Height of the land (world y) per cell; NaN outside the island. */
  readonly h: Float32Array;
  /** Signed distance to the island's edge (negative inside). */
  readonly edge: Float32Array;
  /** Distance to the nearest ground path's centre line. */
  readonly pathD: Float32Array;
  /** The height of the path whose own width a cell is in (NaN: none): kept, whatever else is shaped. */
  private claimY: Float32Array;
  /** The rock the island hangs from. */
  readonly root: IslandRoot;
  /** World y where the baked field starts (under the root's lowest point; whole chunks). */
  readonly floor: number;
  private chasms: { a: [number, number]; b: [number, number]; half: number; y0: number; y1: number }[] = [];
  private caves: { pts: V3[]; r: number }[] = [];
  private mounds: { a: V3; b: V3; r: number }[] = [];
  private walls: { c: V3; dir: [number, number]; half: number }[] = [];
  private brooks: { pts: [number, number][]; w: number }[] = [];
  private outcrops: { c: V3; r: number }[] = [];
  /** Where diggers go down (from the floor they open to where they land). */
  private shafts: { a: V3; b: V3 }[] = [];
  /**
   * The open ways into a tunnel hill: along each path to one of its ends, as far as a flat face
   * just past the end (`at`, facing back along `dir`), cut only where the hill is.
   */
  private portals: { segs: [V3, V3][]; at: V3; dir: [number, number]; mound: { a: V3; b: V3; r: number } }[] = [];

  constructor(readonly c: Compiled) {
    // Bounds: everything written, with room around.
    let x1 = 0, z1 = 0, y1 = 0;
    for (const e of c.edges) for (const p of e.pts) {
      x1 = Math.max(x1, p[0]);
      z1 = Math.max(z1, p[2]);
      y1 = Math.max(y1, p[1]);
    }
    for (const l of c.spec.lands ?? []) {
      x1 = Math.max(x1, l.at[0] + l.r);
      z1 = Math.max(z1, l.at[1] + l.r);
    }
    this.size = [Math.ceil(x1 + 10), Math.ceil(y1 + 9), Math.ceil(z1 + 10)];
    this.nx = Math.round(this.size[0] / G);
    this.nz = Math.round(this.size[2] / G);
    const N = this.nx * this.nz;
    this.h = new Float32Array(N).fill(NaN);
    this.edge = new Float32Array(N).fill(99);
    this.pathD = new Float32Array(N).fill(99);
    this.claimY = new Float32Array(N).fill(NaN);
    this.buildMaps();
    this.root = new IslandRoot(this.h, this.nx, this.nz, G, c.spec.id ?? c.spec.name ?? "isle");
    this.floor = Math.min(0, Math.floor((this.root.bottom - 2) / 8) * 8);
    this.buildFeatures();
  }

  // ─── The 2D maps ───────────────────────────────────────────────────────────

  private buildMaps() {
    // Ground samples: points along ground paths (and extra lands), each with its reach.
    type S = { x: number; z: number; y: number; reach: number; half: number; path: boolean };
    const samples: S[] = [];
    for (const e of this.c.edges) {
      if (!GROUND.has(e.kind) || e.cave) continue;
      e.pts.forEach((p, k) => {
        if (k % 2) return;
        samples.push({ x: p[0], z: p[2], y: p[1], reach: e.width / 2 + e.margin, half: e.width / 2, path: true });
      });
    }
    // Nodes carry land too (the ends of links, landings, lips).
    this.c.nodePos.forEach((p, k) => {
      const spec = this.c.spec.nodes[this.c.nodeNames[k]!]!;
      if (spec.void) return;
      samples.push({ x: p[0], z: p[2], y: p[1], reach: 2.2, half: 0.8, path: true });
      // Room for the portal (behind the entrance) and the lantern-tree home (behind the exit).
      if (spec.entrance || spec.exit) {
        const e = this.c.edges.find((g) => g.from === this.c.nodeNames[k] || g.to === this.c.nodeNames[k]);
        if (!e) return;
        const q = e.from === this.c.nodeNames[k] ? e.pts[Math.min(4, e.pts.length - 1)]! : e.pts[Math.max(0, e.pts.length - 5)]!;
        const dx = p[0] - q[0], dz = p[2] - q[2], l = Math.hypot(dx, dz) || 1;
        const back = spec.exit ? 2.6 : 1.4, r = spec.exit ? 5 : 3.2;
        for (const f of [0.3, 1]) samples.push({ x: p[0] + (dx / l) * back * f, z: p[2] + (dz / l) * back * f, y: p[1], reach: r, half: 0, path: false });
      }
    });
    for (const l of this.c.spec.lands ?? []) {
      for (let a = 0; a < Math.PI * 2; a += 0.5) for (const f of [0, 0.5]) {
        samples.push({ x: l.at[0] + Math.cos(a) * l.r * f, z: l.at[1] + Math.sin(a) * l.r * f, y: BASE_Y + l.h, reach: l.r * (1 - f) + 1.5, half: 0, path: false });
      }
    }
    // Bucket them (2-unit cells) so each map cell only looks nearby.
    const B = 2, bw = Math.ceil(this.size[0] / B) + 1, bh = Math.ceil(this.size[2] / B) + 1;
    const buckets: S[][] = Array.from({ length: bw * bh }, () => []);
    let maxReach = 0;
    for (const s of samples) {
      buckets[Math.floor(s.z / B) * bw + Math.floor(s.x / B)]?.push(s);
      maxReach = Math.max(maxReach, s.reach);
    }
    const R = Math.ceil((maxReach * 1.3 + 1) / B);
    for (let iz = 0; iz < this.nz; iz++) {
      const z = (iz + 0.5) * G;
      for (let ix = 0; ix < this.nx; ix++) {
        const x = (ix + 0.5) * G;
        const bx = Math.floor(x / B), bz = Math.floor(z / B);
        // Wobbly, organic shore: each spot's reach is scaled by noise.
        const wob = 1 + (fbm(x * 0.12, 0, z * 0.12, 3) - 0.5) * 0.55;
        let best = Infinity, by = 0, pd = 99;
        // A path's own width is always its own ground, at its own height: a tier above or below
        // with a wider reach mustn't take it (a path along a ledge was left in the air over the
        // land below, or buried under the land above).
        let claim = Infinity, cy = 0;
        for (let dz = -R; dz <= R; dz++) {
          const row = bz + dz;
          if (row < 0 || row >= bh) continue;
          for (let dx = -R; dx <= R; dx++) {
            const col = bx + dx;
            if (col < 0 || col >= bw) continue;
            for (const s of buckets[row * bw + col]!) {
              const d = Math.hypot(x - s.x, z - s.z);
              const score = d - Math.max(s.half + 0.4, s.reach * wob);
              if (score < best) {
                best = score;
                by = s.y;
              }
              if (s.path && d < pd) pd = d;
              if (s.path && s.half > 0 && d < s.half + 0.3 && d < claim) {
                claim = d;
                cy = s.y;
              }
            }
          }
        }
        if (claim < Infinity) {
          by = cy;
          best = Math.min(best, claim - 1.1);
        }
        const k = iz * this.nx + ix;
        this.edge[k] = best;
        this.pathD[k] = pd;
        if (best < 0) this.h[k] = by;
        if (claim < Infinity) this.claimY[k] = cy;
      }
    }
    this.carveWater();
    // Rolling ground away from the paths (flat on the paths themselves).
    for (let iz = 0; iz < this.nz; iz++) for (let ix = 0; ix < this.nx; ix++) {
      const k = iz * this.nx + ix;
      if (Number.isNaN(this.h[k]!)) continue;
      const x = (ix + 0.5) * G, z = (iz + 0.5) * G;
      // Gentle knolls and dells away from the paths: the meadow rolls.
      const away = smooth01(1.2, 5, this.pathD[k]!);
      this.h[k] = this.h[k]! + ((fbm(x * 0.07, 3, z * 0.07, 3) - 0.42) * 1.9 + (fbm(x * 0.2, 9, z * 0.2, 2) - 0.5) * 0.4) * away;
    }
  }

  /**
   * Sandbars and lagoons (Coral Cove): the ground sinks to their paths, a causeway along a bar and
   * a channel along a lagoon, sloping back up to the land beside them. Otherwise a short bar lies
   * under the plateaus its shores and the paths to them spread, and the sea that floods it in the
   * sim would never be seen rising over the sand the Driftlings walk on.
   */
  private carveWater() {
    const FALL = 1.4;
    for (const e of this.c.edges) {
      if (e.link !== "tide" && e.link !== "lagoon") continue;
      const half = e.width / 2, r = half + FALL;
      for (let k = 0; k + 1 < e.pts.length; k++) {
        const a = e.pts[k]!, b = e.pts[k + 1]!;
        const vx = b[0] - a[0], vz = b[2] - a[2], vv = vx * vx + vz * vz || 1;
        const ix0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - r) / G)), ix1 = Math.min(this.nx - 1, Math.ceil((Math.max(a[0], b[0]) + r) / G));
        const iz0 = Math.max(0, Math.floor((Math.min(a[2], b[2]) - r) / G)), iz1 = Math.min(this.nz - 1, Math.ceil((Math.max(a[2], b[2]) + r) / G));
        for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
          const c = iz * this.nx + ix, h = this.h[c]!;
          if (Number.isNaN(h)) continue;
          const x = (ix + 0.5) * G, z = (iz + 0.5) * G;
          const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[2]) * vz) / vv));
          const d = Math.hypot(x - a[0] - vx * t, z - a[2] - vz * t);
          if (d >= r) continue;
          const y = a[1] + (b[1] - a[1]) * t;
          if (h <= y) continue;
          // Flat across the path itself, then easing back up to the land.
          const u = smooth01(half, r, d);
          // (Never below the path a cell belongs to: the shore a crowd waits on stays dry.)
          const keep = this.claimY[c]!;
          this.h[c] = Math.max(Math.min(h, y + (h - y) * u), Number.isNaN(keep) ? -Infinity : Math.min(h, keep));
        }
      }
    }
  }

  /** Map lookups (nearest cell). */
  private cell(x: number, z: number) {
    const ix = Math.min(this.nx - 1, Math.max(0, Math.floor(x / G)));
    const iz = Math.min(this.nz - 1, Math.max(0, Math.floor(z / G)));
    return iz * this.nx + ix;
  }

  /** Land height at (x, z), smoothly blended within a tier (NaN off the island). */
  heightAt(x: number, z: number): number {
    const fx = x / G - 0.5, fz = z / G - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const at = (i: number, j: number) => this.h[Math.min(this.nz - 1, Math.max(0, j)) * this.nx + Math.min(this.nx - 1, Math.max(0, i))]!;
    const a = at(ix, iz), b = at(ix + 1, iz), c = at(ix, iz + 1), d = at(ix + 1, iz + 1);
    const vals = [a, b, c, d];
    if (vals.some((v) => Number.isNaN(v))) return this.h[this.cell(x, z)]!;
    // Across a cliff (tiers a step apart), don't smear: take the nearest.
    if (Math.max(...vals) - Math.min(...vals) > 1) return this.h[this.cell(x, z)]!;
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  /** Distance to the island's edge (negative inside). */
  edgeAt(x: number, z: number) {
    return this.edge[this.cell(x, z)]!;
  }
  /** The same, smoothly between cells (the cliffs under the lip, free of the map's steps). */
  edgeSmooth(x: number, z: number) {
    const fx = Math.max(0, Math.min(this.nx - 1.001, x / G - 0.5)), fz = Math.max(0, Math.min(this.nz - 1.001, z / G - 0.5));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const e = this.edge, k = iz * this.nx + ix;
    return (e[k]! * (1 - tx) + e[k + 1]! * tx) * (1 - tz) + (e[k + this.nx]! * (1 - tx) + e[k + this.nx + 1]! * tx) * tz;
  }
  /** Distance to the nearest ground path. */
  pathDist(x: number, z: number) {
    return this.pathD[this.cell(x, z)]!;
  }

  // ─── Features ──────────────────────────────────────────────────────────────

  private buildFeatures() {
    for (const e of this.c.edges) {
      const p0 = e.pts[0]!, p1 = e.pts[e.pts.length - 1]!;
      switch (e.kind) {
        case "bridge": case "spirit": case "gust": case "crumble": {
          // A chasm across the land between the two banks, all the way down (a spirit bridge
          // spans it in glass; a gust blows across it).
          const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
          const ux = (p1[0] - p0[0]) / len, uz = (p1[2] - p0[2]) / len;
          const inset = Math.min(0.9, len * 0.2);
          this.chasms.push({ a: [p0[0] + ux * inset, p0[2] + uz * inset], b: [p1[0] - ux * inset, p1[2] - uz * inset], half: e.width / 2 + e.margin + 1.5, y0: -10, y1: 60 });
          break;
        }
        case "tunnel": {
          // A mossy rock hill heaped over the path: the basher tunnels through it.
          const m = e.pts[Math.floor(e.pts.length / 2)]!;
          const mound = { a: [p0[0], m[1], p0[2]] as V3, b: [p1[0], m[1], p1[2]] as V3, r: 2.4 };
          this.mounds.push(mound);
          // The hill reaches well past both ends of its tunnel, over the paths that lead to them:
          // those are kept open up to a face at each end, where the basher starts (and walkers
          // that can't tunnel turn back) instead of inside the hill.
          for (const end of [e.from, e.to]) this.portalTo(e, end, mound);
          break;
        }
        case "blast": {
          // The wall stands just in from the start (as the sim's blastPoint).
          const m = e.pts[Math.min(Math.floor(e.pts.length / 2), 5)]!;
          const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) || 1;
          this.walls.push({ c: m, dir: [(p1[0] - p0[0]) / len, (p1[2] - p0[2]) / len], half: e.width / 2 + 2.2 });
          break;
        }
        case "walk":
          if (e.cave) this.caves.push({ pts: e.pts, r: Math.max(1.1, e.width * 0.75) });
          break;
        case "dig":
          // The rock a digger goes down through is soil all the way (the stone under the land
          // can't be dug: the shaft stayed solid, and the Driftlings went down through rock).
          this.shafts.push({ a: p0, b: p1 });
          break;
      }
    }
    // Caves also run under dig shafts (the floor above is dug through at play time).
    for (const b of this.c.spec.brooks ?? []) this.brooks.push({ pts: b, w: 1.2 });

  }

  /** Keep the ground paths into tunnel `t`'s end `end` (a node's name) open through its hill. */
  private portalTo(t: EdgeGeo, end: string, mound: { a: V3; b: V3; r: number }) {
    const k = this.c.nodeNames.indexOf(end);
    if (k < 0) return;
    const at = this.c.nodePos[k]!;
    // The tunnel's way in from this end, flat.
    const tp = t.from === end ? t.pts : [...t.pts].reverse();
    const ahead = tp[Math.min(4, tp.length - 1)]!;
    const len = Math.hypot(ahead[0] - at[0], ahead[2] - at[2]) || 1;
    const dir: [number, number] = [(ahead[0] - at[0]) / len, (ahead[2] - at[2]) / len];
    const segs: [V3, V3][] = [];
    for (const e of this.c.edges) {
      if (e === t || !GROUND.has(e.kind) || (e.from !== end && e.to !== end)) continue;
      // Out from the tunnel's end along this path, until well clear of the hill.
      const pts = e.from === end ? e.pts : [...e.pts].reverse();
      let walked = 0;
      for (let i = 1; i < pts.length && walked < mound.r + 1.6; i++) {
        const p = pts[i - 1]!, q = pts[i]!;
        walked += Math.hypot(q[0] - p[0], q[2] - p[2]);
        segs.push([p, q]);
      }
    }
    if (segs.length) this.portals.push({ segs, at, dir, mound });
  }

  /** Negative inside a way into a tunnel hill: a rounded passage over the path, up to a face. */
  private portalSdf(p: { segs: [V3, V3][]; at: V3; dir: [number, number]; mound: { a: V3; b: V3; r: number } }, x: number, y: number, z: number): number {
    const m = p.mound;
    // Only where the hill is (never a notch in anything else beside the path).
    if (sdCapsule(x, y, z, m.a[0], m.a[1] + 0.2, m.a[2], m.b[0], m.b[1] + 0.2, m.b[2], m.r) > 1.2) return 9;
    const R = 1.0, LIFT = 1.05;
    let d = Infinity;
    for (const [a, b] of p.segs) d = Math.min(d, sdCapsule(x, y, z, a[0], a[1] + LIFT, a[2], b[0], b[1] + LIFT, b[2], R));
    // The face: a little past the tunnel's end, so a Driftling standing there has its nose to it.
    const into = (x - p.at[0]) * p.dir[0] + (z - p.at[2]) * p.dir[1];
    return Math.max(d, into - 0.32) + (fbm(x * 0.9, y * 0.9, z * 0.9, 2) - 0.5) * 0.18;
  }

  /** Where the land stops, and its underside (the deep rock root, from `root`). */
  private islandSdf(x: number, y: number, z: number): number {
    const k = this.cell(x, z);
    const e = this.edge[k]!;
    const hTop = this.h[k]!;
    if (Number.isNaN(hTop)) {
      // Off the island: distance to the shore, roughly (upper bound is fine for baking).
      return Math.max(e, 0.5);
    }
    const top = y - this.heightAt(x, z);
    let d = smax(top, e, 0.7);
    if (y >= hTop - 1.5) {
      // The land and its lip, exactly as they always were (the old underside's floor only
      // ever reached up here on the shore, where the density is saturated anyway).
      const inside = Math.max(0, -e);
      const depth = 2.6 + 7 * smooth01(0, 9, inside) + (fbm(x * 0.2, 7, z * 0.2, 3) - 0.5) * 2.2;
      return Math.max(d, hTop - depth - y);
    }
    // Below the lip: the cliffs and the root (root.ts), on the smooth shore line.
    d = this.root.sdf(x, y, z, top, this.edgeSmooth(x, z), hTop);
    return d + (fbm(x * 0.35, y * 0.35, z * 0.35, 3) - 0.5) * 0.9;
  }

  readonly scene: SdfScene = {
    size: [0, 0, 0],
    sdf: (x, y, z) => this.sdf(x, y, z),
    material: (x, y, z) => this.material(x, y, z),
  };

  sdf(x: number, y: number, z: number): number {
    let d = this.islandSdf(x, y, z);
    // Boulders under the rim, standing out past the shore.
    d = smin(d, this.root.boulderSdf(x, y, z), 0.7);
    for (const m of this.mounds) d = smin(d, sdCapsule(x, y, z, m.a[0], m.a[1] + 0.2, m.a[2], m.b[0], m.b[1] + 0.2, m.b[2], m.r) + (fbm(x * 0.7, y * 0.7, z * 0.7, 2) - 0.5) * 0.5, 0.8);
    for (const p of this.portals) d = smax(d, -this.portalSdf(p, x, y, z), 0.25);
    for (const w of this.walls) d = Math.min(d, this.wallSdf(w, x, y, z));
    for (const o of this.outcrops) d = smin(d, sdEllipsoid(x, y, z, o.c[0], o.c[1], o.c[2], o.r, o.r * 0.9, o.r * 1.1) + (fbm(x * 0.9, y * 0.9, z * 0.9, 2) - 0.5) * 0.4, 0.6);
    for (const c of this.chasms) d = Math.max(d, -this.chasmSdf(c, x, y, z));
    for (const c of this.caves) d = Math.max(d, -this.caveSdf(c, x, y, z));
    for (const b of this.brooks) d = smax(d, -this.brookSdf(b, x, y, z), 0.5);
    return d;
  }

  material(x: number, y: number, z: number): number {
    for (const w of this.walls) if (this.wallSdf(w, x, y, z) < 0.2) return Mat.CRUMBLE;
    for (const s of this.shafts) if (sdCapsule(x, y, z, s.a[0], s.a[1], s.a[2], s.b[0], s.b[1], s.b[2], 1.3) < 0) return Mat.SOIL;
    const h = this.h[this.cell(x, z)]!;
    // Deep under the land (the root): stone, and no brook reaches down here.
    if (Number.isNaN(h) || y < h - 4) return Mat.STONE;
    if (this.brooks.some((b) => this.brookSdf(b, x, y, z) < 0.35)) return Mat.SAND;
    return y > h - 1.6 ? Mat.SOIL : Mat.STONE;
  }

  private wallSdf(w: { c: V3; dir: [number, number]; half: number }, x: number, y: number, z: number) {
    // A slab across the path: thin along it, wide across it.
    const dx = x - w.c[0], dz = z - w.c[2];
    const along = dx * w.dir[0] + dz * w.dir[1], across = -dx * w.dir[1] + dz * w.dir[0];
    return sdBox(along, y, across, 0, w.c[1] + 1.1, 0, 0.45, 1.3, w.half, 0.1) + (fbm(x * 1.4, y * 1.4, z * 1.4, 2) - 0.5) * 0.18;
  }

  private chasmSdf(c: { a: [number, number]; b: [number, number]; half: number }, x: number, _y: number, z: number) {
    // A slot along the bridge's middle stretch (negative inside the gap), ragged at the sides.
    const vx = c.b[0] - c.a[0], vz = c.b[1] - c.a[1], len = Math.hypot(vx, vz) || 1;
    const ux = vx / len, uz = vz / len;
    const dx = x - (c.a[0] + c.b[0]) / 2, dz = z - (c.a[1] + c.b[1]) / 2;
    const along = Math.abs(dx * ux + dz * uz) - len / 2, across = Math.abs(-dx * uz + dz * ux) - c.half;
    const wob = (fbm(x * 0.5, 1, z * 0.5, 2) - 0.5) * 0.5;
    return Math.max(along + wob, across);
  }

  private caveSdf(c: { pts: V3[]; r: number }, x: number, y: number, z: number) {
    let d = Infinity;
    for (let k = 0; k < c.pts.length - 1; k += 2) {
      const a = c.pts[k]!, b = c.pts[Math.min(c.pts.length - 1, k + 2)]!;
      // A rounded tunnel whose floor is the path.
      d = Math.min(d, sdCapsule(x, y, z, a[0], a[1] + c.r - 0.1, a[2], b[0], b[1] + c.r - 0.1, b[2], c.r));
    }
    return d + (fbm(x * 0.8, y * 0.8, z * 0.8, 2) - 0.5) * 0.25;
  }

  private brookSdf(b: { pts: [number, number][]; w: number }, x: number, y: number, z: number) {
    let best = Infinity;
    for (let k = 0; k < b.pts.length - 1; k++) {
      const [ax, az] = b.pts[k]!, [bx, bz] = b.pts[k + 1]!;
      const vx = bx - ax, vz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
    }
    const h = this.heightAt(x, z);
    if (Number.isNaN(h)) return 9;
    return Math.hypot(best / b.w, (y - (h + 0.35)) / 1.1) - 1;
  }

  /** The water surface height along a brook (for the renderer). */
  waterLevel(x: number, z: number) {
    return this.heightAt(x, z) - 0.42;
  }
}

function smooth01(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Convenience: the scene with its size filled in. */
export function sceneOf(t: TerrainGen): SdfScene {
  return { size: t.size, floor: t.floor, fineBelow: t.root.rim - 3, sdf: (x, y, z) => t.sdf(x, y, z), material: (x, y, z) => t.material(x, y, z) };
}

export type { EdgeGeo };
