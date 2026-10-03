import { BufferAttribute, Group, Mesh, Quaternion, Raycaster, Sphere, Vector3, type BufferGeometry, type Material, type Object3D } from "three/webgpu";
import { Fn, abs, attribute, cos, normalLocal, positionLocal, sign, sin, smoothstep, vec3 } from "three/tsl";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { loadKit, partNow } from "./kits";
import { LocalLight } from "../gfx/localLights";
import { floats } from "../gfx/assets";
import { GlowParticles } from "./particles";
import { cavernClock, freshGlow, glowsOnly, livenMerge, tickCaverns, toNodeMaterial } from "./cavernGlow";
import { settings } from "../ui/settings";
import type { WorldDef } from "./worldDefs";
import type { Landmarks } from "./village";
import type { Footprint, Standing } from "./homestead";

/**
 * The Crystal Caverns, lived in: gem clusters in clumps of the logo's colours, glowing plants
 * along the way, a miners' camp by the Driftlings' home (a tent, a campfire with a kettle, crates,
 * barrels, tools, a cart on a rail spur), a dwarf's door near where they set out, a gem arch over a
 * path, lantern lines with bunting across the paths near home, a fall of light, a crystal pool,
 * geodes, ore, bats asleep under a ledge and bats on the wing, glow-worm threads hanging off the
 * rims, glowing flowers along them, and cut gems floating in the air.
 *
 * Everything keeps off the paths (cart tracks and gates too), the junctions and the cliffs' lips,
 * and what never moves is merged into a few meshes per material with live glowing materials
 * (cavernGlow.ts). Bats and floating gems are each one mesh per material, moved in their shaders.
 * A handful of small lights: the campfire, a lantern line, the fall of light, the dwarf's window,
 * and a crystal glow or two.
 */

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Caverns {
  group: Group;
  /** What stands on the ground now (the homesteads keep clear of it). */
  placed: Standing[];
  /** Each frame: the caverns' clock, the campfire's flicker and embers. */
  update(t: number, dt: number): void;
}

export interface CavernsInput {
  def: WorldDef;
  /** The ground paths (world points), and distance to the nearest one. */
  paths: Vector3[][];
  pathDist: (x: number, z: number) => number;
  /** The level's homes, portal, junctions and ways. */
  marks?: Landmarks;
  /** The terrain's meshes, to find the cliff faces crystals grow out of (none: they don't). */
  walls?: Object3D[];
  /** What already stands on the island (rocks, the world's scatter, the level's props). */
  standing?: Footprint[];
}

const WAY_CELL = 2;
/** Room on the island: what's level, what's clear of the paths and of everything placed. */
class Ground {
  readonly taken: Footprint[] = [];
  /** What the caverns put down (for the homesteads). */
  readonly own: Standing[] = [];
  private ways = new Map<number, Vector3[]>();
  constructor(private def: WorldDef, private trail: (x: number, z: number) => number, readonly nodes: Vector3[], ways: Vector3[]) {
    for (const [x, z] of def.trees) this.taken.push({ x, z, r: 1.7 });
    for (const [x, z, r] of def.clearings ?? []) this.taken.push({ x, z, r });
    for (const w of ways) {
      const k = Math.floor(w.x / WAY_CELL) * 4096 + Math.floor(w.z / WAY_CELL);
      let b = this.ways.get(k);
      if (!b) this.ways.set(k, (b = []));
      b.push(w);
    }
  }
  /** Distance to any way the Driftlings go: the walks, cart tracks, gates and doors, bridges, climbs, drops and lifts. */
  path(x: number, z: number) {
    const m = this.def.pathMap;
    let d = this.trail(x, z);
    if (m) {
      const ix = Math.floor(x / m.cell), iz = Math.floor(z / m.cell);
      if (ix >= 0 && iz >= 0 && ix < m.nx && iz < m.nz) d = Math.min(d, m.dist[iz * m.nx + ix]!);
    }
    const gx = Math.floor(x / WAY_CELL), gz = Math.floor(z / WAY_CELL);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const w of this.ways.get((gx + i) * 4096 + gz + j) ?? []) d = Math.min(d, Math.hypot(w.x - x, w.z - z));
    return d;
  }
  land(x: number, z: number) {
    return !this.def.onLand || this.def.onLand(x, z);
  }
  flat(x: number, z: number, r: number, tol: number) {
    const h = this.def.heightAt(x, z);
    return [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, r * 0.7]].every(
      ([dx, dz]) => this.land(x + dx!, z + dz!) && Math.abs(this.def.heightAt(x + dx!, z + dz!) - h) < tol);
  }
  nearNode(x: number, z: number, r: number) {
    return this.nodes.some((n) => Math.hypot(n.x - x, n.z - z) < r);
  }
  free(x: number, z: number, r: number) {
    return this.taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r);
  }
  take(x: number, z: number, r: number, name = "caverns") {
    this.taken.push({ x, z, r });
    this.own.push({ name, x, z, r });
  }
  /** Room for a prop of radius r: on land, level, `clear` beyond its edge from any path, off the junctions. */
  fits(x: number, z: number, r: number, clear = 0.7, tol = 0.6) {
    return this.land(x, z) && this.path(x, z) > r + clear && !this.nearNode(x, z, r + 2) && this.free(x, z, r) && this.flat(x, z, Math.max(0.5, r * 0.8), tol);
  }
  /** Which way the nearest path lies from here (a unit vector in x, z). */
  towardPath(x: number, z: number): [number, number] {
    const e = 0.6;
    const gx = this.path(x + e, z) - this.path(x - e, z), gz = this.path(x, z + e) - this.path(x, z - e);
    const l = Math.hypot(gx, gz) || 1;
    return [-gx / l, -gz / l];
  }
}

/** Gem parts by colour family, for clumps that hold together. */
const CLUMPS: { big: string[]; small: string[]; light: string }[] = [
  { big: ["amethyst_cluster", "crystal:crystal_cluster_c"], small: ["citrine_cluster", "amethyst_cluster", "crystal:crystal_cluster_c"], light: "#a35cff" },
  { big: ["aquamarine_cluster", "crystal:crystal_cluster_b"], small: ["aquamarine_cluster", "amethyst_cluster", "citrine_cluster"], light: "#3ee0ff" },
  { big: ["rose_quartz_cluster", "crystal:crystal_cluster_a"], small: ["rose_quartz_cluster", "aquamarine_cluster", "citrine_cluster"], light: "#ff5cb8" },
  { big: ["citrine_cluster", "amethyst_cluster"], small: ["citrine_cluster", "rose_quartz_cluster"], light: "#ffbe3a" },
];
const PLANTS = ["cave_mushrooms", "glow_ferns", "crystal:glow_mushrooms", "crystal_flowers", "crystal:glow_moss", "glow_ferns", "cave_mushrooms"];
/** Small things: no shadows (they'd cost more than they show). */
const SMALL = new Set(["gem_pebbles", "crystal_flowers", "glow_threads", "glow_ferns", "cave_mushrooms", "crystal:glow_moss", "crystal:glow_mushrooms", "citrine_cluster"]);
/** Lights for the whole cave decor. */
const MAX_LIGHTS = 8;

/** Dress a crystal island. */
export async function buildCaverns(o: CavernsInput): Promise<Caverns | null> {
  const { def, paths: trails, pathDist, marks, walls = [] } = o;
  const [cav, cry] = await Promise.all([loadKit("caverns"), loadKit("crystal")]);
  if (!cav.size) return null;
  const group = new Group();
  group.name = "caverns";
  const statics = new Group();
  group.add(statics);
  const { cx, cz, rx, rz } = def.island;
  let seed = Math.round(cx * 53 + cz * 29) + 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
  const ground = new Ground(def, pathDist, marks?.nodes ?? [], marks?.ways ?? []);
  for (const f of o.standing ?? []) ground.taken.push(f);
  const homes = marks?.homes ?? [];
  const start = marks?.entrances?.[0];
  for (const h of homes) ground.taken.push({ x: h.x, z: h.z, r: 3.4 });
  if (start) ground.taken.push({ x: start.x, z: start.z, r: 2.6 });
  const lights: { at: Vector3; color: string; k: number; reach: number }[] = [];
  /** Where the set pieces went (window.__caverns, for looking at them: scripts/crystal-capture.mjs). */
  const spots: Record<string, [number, number, number]> = {};
  const mark = (what: string, x: number, z: number) => (spots[what] ??= [x, def.heightAt(x, z), z]);
  const placed: Record<string, number> = {};
  const area = Math.PI * rx * rz;

  /** A kit part ("name" from the caverns kit, "crystal:name" from the crystal one) with its glowing piece on. */
  const make = (name: string): Object3D | null => {
    const [kit, part] = name.includes(":") ? name.split(":") as [string, string] : ["caverns", name];
    const parts = kit === "crystal" ? cry : cav;
    const o = partNow(parts, part);
    if (!o) return null;
    for (const mate of [`${part}_glow`, `${part}_window`]) {
      const m = partNow(parts, mate);
      if (!m) continue;
      glowsOnly(m);
      o.add(m);
    }
    if (SMALL.has(name)) glowsOnly(o);
    return o;
  };
  const put = (name: string, x: number, z: number, yaw: number, scale = 1, sink = 0.06, y?: number) => {
    const o = make(name);
    if (!o) return null;
    o.position.set(x, (y ?? def.heightAt(x, z)) - sink, z);
    o.rotation.y = yaw;
    o.scale.setScalar(scale);
    statics.add(o);
    placed[name] = (placed[name] ?? 0) + 1;
    return o;
  };
  /** Try spots from `gen` until one fits (or give up). */
  const find = (tries: number, gen: () => [number, number], ok: (x: number, z: number) => boolean): [number, number] | null => {
    for (let k = 0; k < tries; k++) {
      const [x, z] = gen();
      if (ok(x, z)) return [x, z];
    }
    return null;
  };
  const anywhere = (): [number, number] => [cx + (rnd() * 2 - 1) * rx * 1.15, cz + (rnd() * 2 - 1) * rz * 1.15];
  const around = (c: { x: number; z: number }, r0: number, r1: number) => (): [number, number] => {
    const a = rnd() * Math.PI * 2, d = r0 + rnd() * (r1 - r0);
    return [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d];
  };
  const face = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

  // Path samples with their direction (for things that stand across a path).
  const samples: { p: Vector3; t: Vector3 }[] = [];
  for (const line of trails) {
    for (let i = 2; i + 2 < line.length; i += 2) {
      const t = line[i + 2]!.clone().sub(line[i - 2]!).setY(0);
      if (t.lengthSq() < 1e-4) continue;
      samples.push({ p: line[i]!, t: t.normalize() });
    }
  }
  /** Something standing across a path (its two feet `half` either side): the arch, the lantern lines. */
  const across = (s: { p: Vector3; t: Vector3 }, half: number, footR: number) => {
    const { p, t } = s;
    const nx = -t.z, nz = t.x;
    const a = [p.x + nx * half, p.z + nz * half] as const, b = [p.x - nx * half, p.z - nz * half] as const;
    if (![a, b].every(([x, z]) => ground.land(x, z) && ground.path(x, z) > half - 0.35 && ground.free(x, z, footR))) return null;
    // the path runs straight through (no bend into a foot), level from foot to foot
    const ahead = [p.x + t.x * 2, p.z + t.z * 2], back = [p.x - t.x * 2, p.z - t.z * 2];
    if (ground.path(ahead[0]!, ahead[1]!) > 0.6 || ground.path(back[0]!, back[1]!) > 0.6) return null;
    const ha = def.heightAt(a[0], a[1]), hb = def.heightAt(b[0], b[1]), hp = def.heightAt(p.x, p.z);
    if (Math.abs(ha - hb) > 0.5 || Math.abs(hp - (ha + hb) / 2) > 0.6) return null;
    if (ground.nearNode(p.x, p.z, 4)) return null;
    return { a, b, y: Math.min(ha, hb), yaw: Math.atan2(t.x, t.z) };
  };

  // ─── The miners' camp, by home ────────────────────────────────────────────────────────────
  const anchor = homes[0] ?? new Vector3(cx, def.heightAt(cx, cz), cz);
  let fire: Vector3 | null = null;
  // Round the fire: the tent (its door to the fire), the tools, a lantern; each has a few places it
  // may go (forward f toward the path, r to the right), the first that fits wins. (The homesteads
  // bring the camp's crates, barrels and woodpile by home: world/homestead.ts keeps clear of this.)
  const RING: { name: string; R: number; at: [number, number][] }[] = [
    { name: "miner_tent", R: 1.45, at: [[-3, -0.4], [-2.6, 2.4], [-2.6, -2.4], [-1, 3.2], [-1, -3.2]] },
    { name: "pickaxe_rack", R: 0.85, at: [[0.4, 2.8], [0.4, -2.8], [-3.2, 1.6], [-3.2, -1.6]] },
    { name: "crystal_lantern", R: 0.45, at: [[1.2, -2.0], [1.2, 2.0], [-1.6, 1.4], [-1.6, -1.4]] },
    { name: "gem_pebbles", R: 0.45, at: [[1.3, 1.1], [1.3, -1.1], [-1.2, 0.2]] },
  ];
  /** Where the camp's things would go round a fire at (x0, z0), facing (fx, fz). */
  const campLayout = (x0: number, z0: number, fx: number, fz: number) => {
    const out: { name: string; x: number; z: number; R: number }[] = [];
    for (const it of RING) {
      for (const [f, r] of it.at) {
        const x = x0 + fx * f - fz * r, z = z0 + fz * f + fx * r;
        if (!ground.fits(x, z, it.R, 0.5, 0.6) || out.some((o) => Math.hypot(o.x - x, o.z - z) < o.R + it.R) || Math.hypot(x - x0, z - z0) < it.R + 1.1) continue;
        out.push({ name: it.name, x, z, R: it.R });
        break;
      }
    }
    return out;
  };
  let camp: { x0: number; z0: number; fx: number; fz: number; items: ReturnType<typeof campLayout> } | null = null;
  for (let tries = 0; tries < 700 && (!camp || camp.items.length < RING.length); tries++) {
    const [x0, z0] = tries < 450 ? around(anchor, 4.5, 14)() : anywhere();
    const pd = ground.path(x0, z0);
    if (pd < 2.4 || pd > 9 || !ground.fits(x0, z0, 1.1, 0.8, 0.5)) continue;
    const [tx, tz] = ground.towardPath(x0, z0);
    for (const turn of [0, 0.6, -0.6, 1.3, -1.3]) {
      const fx = tx * Math.cos(turn) - tz * Math.sin(turn), fz = tx * Math.sin(turn) + tz * Math.cos(turn);
      const items = campLayout(x0, z0, fx, fz);
      if (!items.some((i) => i.name === "miner_tent")) continue;
      if (!camp || items.length > camp.items.length) camp = { x0, z0, fx, fz, items };
    }
  }
  if (camp) {
    const { x0, z0, fx, fz } = camp;
    const at = (f: number, r: number): [number, number] => [x0 + fx * f - fz * r, z0 + fz * f + fx * r];
    put("campfire_kettle", x0, z0, rnd() * Math.PI * 2, 1, 0.04);
    ground.take(x0, z0, 1.3);
    fire = new Vector3(x0, def.heightAt(x0, z0), z0);
    mark("camp", x0, z0);
    lights.push({ at: fire.clone().setY(fire.y + 0.7), color: "#ffa04a", k: 5, reach: 7.5 });
    for (const it of camp.items) {
      put(it.name, it.x, it.z, face(it.x, it.z, x0, z0));
      ground.take(it.x, it.z, it.R);
    }
    // A cart on a short spur of rail beside the camp, if there's room.
    for (const [f, r] of [[-0.6, 4.4], [-0.6, -4.4], [0.8, 4.6], [0.8, -4.6], [-4.6, 2.2], [-4.6, -2.2]] as const) {
      const [sx, sz] = at(f, r);
      const ux = -fx, uz = -fz;     // the spur runs away from the path
      const pts = [0, 1, 2, 3].map((k) => [sx + ux * k, sz + uz * k] as const);
      if (!pts.every(([x, z]) => ground.fits(x, z, 0.75, 0.5, 0.45))) continue;
      const yaw = Math.atan2(-uz, ux);        // the kit's rails run along X
      const y = Math.min(...pts.map(([x, z]) => def.heightAt(x, z)));
      put("crystal:rail", sx + ux * 1, sz + uz * 1, yaw, 1, 0.02, y);
      put("rail_buffer", sx + ux * 2.5, sz + uz * 2.5, yaw, 1, 0.02, y);
      put("crystal:mine_cart", sx + ux * 1.15, sz + uz * 1.15, yaw, 1, -0.13, y);
      for (const [x, z] of pts) ground.take(x, z, 0.75);
      break;
    }
  }

  // ─── A dwarf's door near where the Driftlings set out ─────────────────────────────────────
  const doorAnchor = start ?? new Vector3(cx, 0, cz);
  const doorAt = find(900, around(doorAnchor, 4, 15), (x, z) => ground.path(x, z) < 6.5 && ground.fits(x, z, 1.8, 1.0, 0.7))
    ?? find(600, anywhere, (x, z) => ground.path(x, z) < 7 && ground.fits(x, z, 1.8, 1.0, 0.7));
  if (doorAt) {
    const [x, z] = doorAt;
    const [tx, tz] = ground.towardPath(x, z);
    const yaw = Math.atan2(tx, tz) + (rnd() - 0.5) * 0.4;
    put("dwarf_door", x, z, yaw, 1.05, 0.1);
    mark("door", x, z);
    ground.take(x, z, 2.0);
    // The dwarf's yard: barrels on one side of the door, crates on the other.
    const YARD = [["barrels", 0.8, [[0.5, 2.7], [-1.0, 2.6], [0.9, 3.5], [-1.0, -2.6]]], ["crate_stack", 0.85, [[0.2, -2.8], [-1.0, -2.7], [0.8, -3.6], [-1.0, 2.7]]]] as const;
    for (const [name, R, offsets] of YARD) {
      for (const [f, r] of offsets) {
        const bx = x + tx * f - tz * r, bz = z + tz * f + tx * r;
        if (!ground.fits(bx, bz, R, 0.4, 0.6)) continue;
        put(name, bx, bz, yaw + (rnd() - 0.5) * 0.6);
        ground.take(bx, bz, R);
        break;
      }
    }
    lights.push({ at: new Vector3(x + tx * 1.4, def.heightAt(x, z) + 1.1, z + tz * 1.4), color: "#ffb04a", k: 3, reach: 5.5 });
  }

  // ─── Across the paths: a gem arch, lantern lines near home ───────────────────────────────
  const byHome = [...samples].sort((a, b) => a.p.distanceTo(anchor) - b.p.distanceTo(anchor));
  let arches = 0;
  const archWant = area > 1400 ? 2 : 1;
  for (const s of [...samples].sort(() => rnd() - 0.5)) {
    if (arches >= archWant) break;
    if (s.p.distanceTo(anchor) < 6 || (start && s.p.distanceTo(start) < 5)) continue;
    const fit = across(s, 1.75, 0.65);
    if (!fit) continue;
    put("gem_arch", s.p.x, s.p.z, fit.yaw, 1, 0.12, fit.y);
    for (const [x, z] of [fit.a, fit.b]) ground.take(x, z, 0.8);
    ground.take(s.p.x, s.p.z, 1.2);
    arches++;
    mark("arch", s.p.x, s.p.z);
  }
  const lines: Vector3[] = [];
  for (const s of byHome) {
    if (lines.length >= 2) break;
    const d = s.p.distanceTo(anchor);
    if (d < 3 || d > 24 || lines.some((l) => l.distanceTo(s.p) < 8)) continue;
    const fit = across(s, 2.3, 0.45);
    if (!fit) continue;
    put("lantern_line", s.p.x, s.p.z, fit.yaw, 1, 0.05, fit.y);
    for (const [x, z] of [fit.a, fit.b]) ground.take(x, z, 0.6);
    lines.push(s.p.clone());
    if (lines.length === 1) lights.push({ at: new Vector3(s.p.x, fit.y + 1.4, s.p.z), color: "#ffc070", k: 3.2, reach: 6.5 });
  }

  // ─── Set pieces: a fall of light, a crystal pool, geodes, ore, a bat roost, stalagmites ──
  const piece = (name: string, R: number, near: [number, number], scale: [number, number], clear = 0.9, tol = 0.6, sink = 0.08) => {
    const spot = find(700, anywhere, (x, z) => {
      const pd = ground.path(x, z);
      return pd > near[0] && pd < near[1] && ground.fits(x, z, R, clear, tol);
    });
    if (!spot) return null;
    const [x, z] = spot;
    const [tx, tz] = ground.towardPath(x, z);
    put(name, x, z, Math.atan2(tx, tz) + (rnd() - 0.5) * 0.7, scale[0] + rnd() * (scale[1] - scale[0]), sink);
    ground.take(x, z, R);
    mark(name.replace(/^crystal:/, ""), x, z);
    return { x, z, tx, tz };
  };
  const fall = piece("light_fall", 1.6, [2.6, 10], [1.05, 1.2], 1, 0.5, 0.1);
  if (fall) lights.push({ at: new Vector3(fall.x + fall.tx * 0.9, def.heightAt(fall.x, fall.z) + 0.8, fall.z + fall.tz * 0.9), color: "#5ae8ff", k: 4, reach: 6.5 });
  piece("crystal_pool", 1.4, [2.4, 9], [1, 1.15], 0.8, 0.35, 0.1);
  piece("geode_open", 1.2, [2.0, 9], [0.95, 1.2]);
  if (area > 900) piece("crystal:geode", 1.0, [2.0, 9], [1, 1.2]);
  piece("bat_roost", 1.3, [2.6, 11], [1.1, 1.3]);
  for (let k = 0; k < Math.max(1, Math.round(area / 700)); k++) piece("ore_vein_rock", 1.0, [1.8, 10], [0.9, 1.25]);
  for (let k = 0; k < Math.max(2, Math.round(area / 450)); k++) piece(pick(["mossy_stalagmite", "crystal:stalagmite_a", "mossy_stalagmite", "crystal:stalagmite_b"]), 0.9, [2.2, 12], [0.9, 1.3]);
  if (area > 700) piece("crystal_spire", 1.6, [3.5, 14], [0.95, 1.15], 1, 0.7);

  // ─── Gem clumps: a big cluster and a few small ones round it, all one colour family ─────
  const clumpSpots: { x: number; z: number; light: string }[] = [];
  const clumps = Math.max(4, Math.round((area / 100) * 0.75));
  for (let k = 0; k < clumps; k++) {
    const fam = CLUMPS[k % CLUMPS.length]!;
    // The first few are heroes: big, out in the open, each pooling its colour on the ground.
    const hero = k < 4;
    const spot = find(300, anywhere, (x, z) => ground.path(x, z) > (hero ? 3.2 : 2.2) && ground.fits(x, z, hero ? 1.1 : 0.9, 1.2, 0.7));
    if (!spot) continue;
    const [x, z] = spot;
    put(pick(fam.big), x, z, rnd() * Math.PI * 2, hero ? 1.9 + rnd() * 0.6 : 1.3 + rnd() * 0.6, 0.08);
    ground.take(x, z, 0.8);
    clumpSpots.push({ x, z, light: fam.light });
    const n = 2 + Math.floor(rnd() * 3);
    for (let j = 0, tries = 0; j < n && tries < 40; tries++) {
      const a = rnd() * Math.PI * 2, d = 1.0 + rnd() * 1.1;
      const sx = x + Math.cos(a) * d, sz = z + Math.sin(a) * d;
      if (!ground.fits(sx, sz, 0.45, 0.8, 0.6)) continue;
      put(pick(fam.small), sx, sz, rnd() * Math.PI * 2, 0.55 + rnd() * 0.45, 0.06);
      ground.take(sx, sz, 0.45);
      j++;
    }
    if (rnd() < 0.7) {
      const a = rnd() * Math.PI * 2;
      const sx = x + Math.cos(a) * 1.6, sz = z + Math.sin(a) * 1.6;
      if (ground.fits(sx, sz, 0.45, 0.5, 0.6)) {
        put("gem_pebbles", sx, sz, rnd() * Math.PI * 2, 0.9 + rnd() * 0.4, 0.02);
        ground.take(sx, sz, 0.4);
      }
    }
  }
  // Coloured light pooling round a few of the clumps.
  for (const c of clumpSpots.slice(0, 4)) lights.push({ at: new Vector3(c.x, def.heightAt(c.x, c.z) + 1.5, c.z), color: c.light, k: 3.6, reach: 7.5 });

  // ─── Along the way: glowing plants and lanterns by the paths, singles in the open ───────
  const plants = Math.round((area / 100) * 1.5);
  for (let k = 0, tries = 0; k < plants && tries < plants * 60; tries++) {
    const [x, z] = anywhere();
    const pd = ground.path(x, z);
    // Mostly close by the paths (where the Driftlings walk past them).
    if (pd > (k % 3 === 0 ? 9 : 3.2) || !ground.fits(x, z, 0.4, 0.75, 0.5)) continue;
    put(pick(PLANTS), x, z, rnd() * Math.PI * 2, 0.85 + rnd() * 0.5, 0.04);
    ground.take(x, z, 0.5);
    k++;
  }
  const singles = Math.round((area / 100) * 0.6);
  for (let k = 0, tries = 0; k < singles && tries < singles * 60; tries++) {
    const [x, z] = anywhere();
    if (!ground.fits(x, z, 0.5, 1.0, 0.6)) continue;
    put(pick(["citrine_cluster", "rose_quartz_cluster", "aquamarine_cluster", "amethyst_cluster", "gem_pebbles", "crystal:crystal_cluster_c"]), x, z, rnd() * Math.PI * 2, 0.6 + rnd() * 0.6, 0.05);
    ground.take(x, z, 0.5);
    k++;
  }
  let lamps = 0;
  for (const s of [...samples].sort(() => rnd() - 0.5)) {
    if (lamps >= Math.max(2, Math.round(area / 500))) break;
    const side = rnd() < 0.5 ? 1 : -1;
    const x = s.p.x - s.t.z * 1.6 * side, z = s.p.z + s.t.x * 1.6 * side;
    if (ground.path(x, z) < 1.2 || !ground.fits(x, z, 0.35, 0.8, 0.5) || ground.nearNode(x, z, 3)) continue;
    // The lamp hangs toward the path.
    put("crystal_lantern", x, z, face(x, z, s.p.x, s.p.z) - Math.PI / 2, 1, 0.04);
    ground.take(x, z, 2.5);
    lamps++;
  }

  // ─── The rims: glowing flowers and gems along them, glow-worm threads hanging off ──────
  const rims: { x: number; z: number; dx: number; dz: number }[] = [];
  const [sx_, , sz_] = def.size;
  const dirs = Array.from({ length: 8 }, (_, k) => [Math.cos((k / 8) * Math.PI * 2), Math.sin((k / 8) * Math.PI * 2)] as const);
  for (let z = 0.5; z < sz_; z += 1.1) {
    for (let x = 0.5; x < sx_; x += 1.1) {
      if (!ground.land(x, z)) continue;
      const h = def.heightAt(x, z);
      const out = dirs.find(([dx, dz]) => def.heightAt(x + dx * 2.6, z + dz * 2.6) < h - 2.5);
      if (out) rims.push({ x, z, dx: out[0], dz: out[1] });
    }
  }
  rims.sort(() => rnd() - 0.5);
  const rimPlaced: { x: number; z: number }[] = [];
  const RIM = ["crystal_flowers", "gem_pebbles", "crystal_flowers", "crystal:glow_moss", "citrine_cluster", "rose_quartz_cluster", "crystal_flowers"];
  const rimWant = Math.round((area / 100) * 1.1);
  for (const r of rims) {
    if (rimPlaced.length >= rimWant) break;
    if (rimPlaced.some((p) => Math.hypot(p.x - r.x, p.z - r.z) < 2.6)) continue;
    if (ground.path(r.x, r.z) < 1.4 || ground.nearNode(r.x, r.z, 2.6) || !ground.free(r.x, r.z, 0.4) || !ground.flat(r.x, r.z, 0.4, 0.4)) continue;
    const name = RIM[rimPlaced.length % RIM.length]!;
    put(name, r.x, r.z, rnd() * Math.PI * 2, name.endsWith("cluster") ? 0.55 + rnd() * 0.3 : 0.9 + rnd() * 0.4, 0.04);
    ground.take(r.x, r.z, 0.4);
    rimPlaced.push(r);
  }
  // Glow-worm threads: hung just past the lip, where nothing walks below.
  const hung: { x: number; z: number }[] = [];
  const threadWant = Math.min(12, Math.round(area / 110));
  for (const r of rims) {
    if (hung.length >= threadWant) break;
    const h = def.heightAt(r.x, r.z);
    // find the lip: walk out until the ground drops away
    let ex = r.x, ez = r.z;
    for (let s = 0; s < 40; s++) {
      const nx = ex + r.dx * 0.1, nz = ez + r.dz * 0.1;
      if (def.heightAt(nx, nz) < h - 1.2) break;
      ex = nx;
      ez = nz;
    }
    const hx = ex + r.dx * 0.28, hz = ez + r.dz * 0.28;
    if (hung.some((p) => Math.hypot(p.x - hx, p.z - hz) < 4.5)) continue;
    if (ground.path(hx, hz) < 1.6 || ground.nearNode(hx, hz, 2.5)) continue;
    // below: the void, or ground well below the threads (and no path down there)
    const below = def.heightAt(hx + r.dx * 0.3, hz + r.dz * 0.3);
    if (below > h - 3) continue;
    put("glow_threads", hx, hz, Math.atan2(r.dx, r.dz), 0.85 + rnd() * 0.4, -0.02, h);
    hung.push({ x: hx, z: hz });
  }

  // ─── Crystals growing out of the cliff faces (the concept's glowing veins in dark rock) ───
  if (walls.length) {
    const ray = new Raycaster();
    const grown: Vector3[] = [];
    const CLIFF = ["amethyst_cluster", "aquamarine_cluster", "rose_quartz_cluster", "citrine_cluster", "crystal:crystal_cluster_c", "aquamarine_cluster", "amethyst_cluster"];
    const want = Math.min(26, Math.round(area / 55));
    const up = new Vector3(0, 1, 0), q = new Quaternion(), spin = new Quaternion();
    for (const r of rims) {
      if (grown.length >= want) break;
      const h = def.heightAt(r.x, r.z);
      let ex = r.x, ez = r.z;
      for (let k = 0; k < 40; k++) {
        const nx = ex + r.dx * 0.1, nz = ez + r.dz * 0.1;
        if (def.heightAt(nx, nz) < h - 1.2) break;
        ex = nx;
        ez = nz;
      }
      const depth = 0.9 + rnd() * 2.2;
      const from = new Vector3(ex + r.dx * 3, h - depth, ez + r.dz * 3);
      ray.set(from, new Vector3(-r.dx, 0, -r.dz));
      ray.far = 5;
      const hit = ray.intersectObjects(walls, false)[0];
      if (!hit?.face) continue;
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      if (n.x * r.dx + n.z * r.dz < 0.3 || Math.abs(n.y) > 0.75) continue;
      const p = hit.point;
      if (grown.some((g) => g.distanceTo(p) < 2.6)) continue;
      // Nothing walks into them: a path at the cliff's foot keeps its distance.
      const ox = p.x + n.x * 1.1, oz = p.z + n.z * 1.1;
      if (def.heightAt(ox, oz) > p.y - 2.2 && ground.path(ox, oz) < 1.6) continue;
      if (ground.nearNode(p.x, p.z, 2.2)) continue;
      const o = make(pick(CLIFF));
      if (!o) continue;
      const dir = n.clone().setY(n.y + 0.55).normalize();
      q.setFromUnitVectors(up, dir);
      spin.setFromAxisAngle(up, rnd() * Math.PI * 2);
      o.quaternion.copy(q).multiply(spin);
      o.position.copy(p).addScaledVector(n, -0.22);
      o.scale.setScalar(0.75 + rnd() * 0.6);
      statics.add(o);
      placed["cliff crystals"] = (placed["cliff crystals"] ?? 0) + 1;
      grown.push(p.clone());
    }
  }

  // ─── Merge what never moves (live glowing materials) ─────────────────────────────────────
  livenMerge(statics);

  // ─── Lights ─────────────────────────────────────────────────────────────────────────────
  let fireLight: LocalLight | null = null;
  for (const l of lights.slice(0, MAX_LIGHTS)) {
    const o = new LocalLight(l.color, l.k, l.reach, 1.6);
    o.position.copy(l.at);
    group.add(o);
    if (fire && l.at.x === fire.x && l.at.z === fire.z) fireLight = o;
  }

  // ─── Bats on the wing and gems in the air (moved in their shaders) ───────────────────────
  const batSpots: { c: Vector3; r: number; w: number; ph: number; dir: number }[] = [];
  const batN = area > 900 ? 6 : 4;
  for (let k = 0, tries = 0; k < batN && tries < 200; tries++) {
    const [x, z] = anywhere();
    if (!ground.land(x, z)) continue;
    batSpots.push({ c: new Vector3(x, def.heightAt(x, z) + 5 + rnd() * 4, z), r: 2.5 + rnd() * 4, w: 0.55 + rnd() * 0.4, ph: rnd() * 6.28, dir: rnd() < 0.5 ? 1 : -1 });
    k++;
  }
  const bat = cav.get("bat");
  if (bat && batSpots.length) {
    for (const m of instances(bat, batSpots.map((b) => ({ batA: [b.c.x, b.c.y, b.c.z, b.r], batB: [b.w, b.ph, b.dir, 0] })), batFlight)) {
      m.geometry.boundingSphere = new Sphere(new Vector3(cx, def.heightAt(cx, cz) + 7, cz), Math.max(rx, rz) + 12);
      group.add(m);
    }
  }
  const gemSpots: { x: number; y: number; z: number; p: number; s: number; kind: string }[] = [];
  const GEMS = ["floating_gem_a", "floating_gem_b", "floating_gem_c"];
  for (const c of clumpSpots.slice(0, 6)) gemSpots.push({ x: c.x + (rnd() - 0.5), y: def.heightAt(c.x, c.z) + 2.3 + rnd() * 0.8, z: c.z + (rnd() - 0.5), p: rnd() * 6.28, s: 0.9 + rnd() * 0.5, kind: pick(GEMS) });
  for (const r of rims.slice(0, 40)) {
    if (gemSpots.length >= 14) break;
    const d = 1.6 + rnd() * 2.2;
    const x = r.x + r.dx * d, z = r.z + r.dz * d;
    if (gemSpots.some((g) => Math.hypot(g.x - x, g.z - z) < 4)) continue;
    gemSpots.push({ x, y: def.heightAt(r.x, r.z) + 0.6 + rnd() * 2.2, z, p: rnd() * 6.28, s: 1 + rnd() * 0.7, kind: pick(GEMS) });
  }
  for (const kind of GEMS) {
    const src = cav.get(kind);
    const spots = gemSpots.filter((g) => g.kind === kind);
    if (!src || !spots.length) continue;
    for (const m of instances(src, spots.map((g) => ({ gemA: [g.x, g.y, g.z, g.p], gemB: [g.s] })), gemFloat)) {
      m.geometry.boundingSphere = new Sphere(new Vector3(cx, def.heightAt(cx, cz), cz), Math.max(rx, rz) + 10);
      group.add(m);
    }
  }

  // ─── The campfire's embers ──────────────────────────────────────────────────────────────
  const embers = fire ? new GlowParticles(26, true) : null;
  const emberSeeds = new Float32Array(26).map((_, i) => (i * 0.6180339) % 1);
  if (embers) group.add(embers.mesh);

  (globalThis as { __caverns?: unknown }).__caverns = { ...spots, fall: spots.light_fall, pool: spots.crystal_pool, roost: spots.bat_roost, placed };

  return {
    group,
    placed: ground.own,
    update(t) {
      tickCaverns(t);
      if (settings().access.reduceMotion) return;
      if (fireLight) fireLight.intensity = 5 + Math.sin(t * 13) * 0.6 + Math.sin(t * 7.3) * 0.8;
      if (embers && fire) {
        const P = embers.pos, C = embers.col;
        for (let i = 0; i < embers.count; i++) {
          const life = (t * 0.32 + emberSeeds[i]!) % 1;
          const a = i * 2.4 + t * 0.6;
          P.set([fire.x + Math.cos(a) * 0.15 * (1 + life * 2), fire.y + 0.45 + life * 2.8, fire.z + Math.sin(a) * 0.15 * (1 + life * 2), 0.03 + (1 - life) * 0.025], i * 4);
          C.set([1, 0.6 + life * 0.2, 0.25, (1 - life) * 0.9], i * 4);
        }
        embers.commit();
      }
    },
  };
}

/**
 * One mesh per material holding many copies of a part, each copy's numbers in per-vertex
 * attributes (its geometry stays in the part's own space): the material moves each copy.
 * (Packed in vec4s: a pipeline takes only 8 vertex buffers.)
 */
function instances(src: Object3D, copies: Record<string, number[]>[], material: (m: Material) => Material): Mesh[] {
  src.updateMatrixWorld(true);
  const out: Mesh[] = [];
  src.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const base = floats(m.geometry.clone()).applyMatrix4(m.matrixWorld);
    const geos: BufferGeometry[] = copies.map((c) => {
      const g = base.clone();
      const n = g.getAttribute("position").count;
      for (const [k, v] of Object.entries(c)) {
        const a = new Float32Array(n * v.length);
        for (let i = 0; i < n; i++) a.set(v, i * v.length);
        g.setAttribute(k, new BufferAttribute(a, v.length));
      }
      return g;
    });
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    base.dispose();
    if (!merged) return;
    const mesh = new Mesh(merged, material(m.material as Material));
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = `caverns:${src.name}`;
    out.push(mesh);
  });
  return out;
}

/** Turn a local vector about Y (sin, cos given). */
const yawed = (v: N, s: N, c: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.x.negate().mul(s).add(v.z.mul(c)));

/** Bats circling, wings beating: each copy's circle (centre, radius, speed, phase, direction) in its attributes. */
function batFlight(src: Material): Material {
  const m = toNodeMaterial(src);
  const t: N = cavernClock;
  const A: N = attribute("batA", "vec4"), B: N = attribute("batB", "vec4");
  const c: N = A.xyz, R: N = A.w, w: N = B.x, ph: N = B.y, dir: N = B.z;
  m.positionNode = Fn(() => {
    const a: N = t.mul(w).add(ph);
    const p: N = positionLocal;
    // the wings beat about the body's long axis, more the further out
    const wing: N = smoothstep(0.07, 0.24, abs(p.x));
    const flap: N = sin(t.mul(11).add(ph.mul(5))).mul(0.75).mul(wing).mul(sign(p.x));
    const lp: N = vec3(p.x.mul(cos(flap)).sub(p.y.mul(sin(flap))), p.x.mul(sin(flap)).add(p.y.mul(cos(flap))), p.z);
    // heading along the circle
    const sy: N = sin(a).negate(), cy: N = cos(a).mul(dir);
    normalLocal.assign(yawed(normalLocal, sy, cy));
    const at: N = c.add((vec3 as N)(cos(a).mul(R), sin(a.mul(2.3).add(ph)).mul(0.45), sin(a).mul(R).mul(dir)));
    return at.add(yawed(lp, sy, cy));
  })();
  return m;
}

/** Cut gems hovering: each turns slowly and bobs (centre, phase, size in its attributes). */
function gemFloat(src: Material): Material {
  const m = freshGlow(src);
  const t: N = cavernClock;
  const A: N = attribute("gemA", "vec4");
  const c: N = A.xyz, ph: N = A.w, s: N = attribute("gemB", "float");
  m.positionNode = Fn(() => {
    const a: N = t.mul(0.7).add(ph);
    const sy: N = sin(a), cy: N = cos(a);
    normalLocal.assign(yawed(normalLocal, sy, cy));
    return c.add(vec3(0, sin(t.mul(1.25).add(ph)).mul(0.16), 0)).add(yawed(positionLocal.mul(s), sy, cy));
  })();
  return m;
}
