import { Group, Vector3, type Mesh, type Object3D } from "three/webgpu";
import { loadKit } from "./kits";
import { assemblePart } from "./kitCatalog";
import { LocalLight } from "../gfx/localLights";
import { mergeStatic } from "../gfx/mergeStatic";
import { settings } from "../ui/settings";
import { makePetals } from "./petals";
import type { Landmarks } from "./village";
import type { Footprint, Standing } from "./homestead";
import type { WorldDef } from "./worldDefs";

/**
 * The Cloud Sea Ruins' temple gardens and sky life (the world sheet, docs/art/ref/
 * world-cloud-sea-ruins.png): a domed rotunda in a garden of cypresses, urns and flower beds near
 * the Driftlings' home; a fountain court on a mosaic floor further off; a bell tower, a wind
 * turbine and a colonnade as landmarks; silk banners along the paths and pennants strung across
 * them near home; a balloon on its tether. Round the island, hot-air balloons and an airship drift
 * by and kites fly on long strings from its rim.
 *
 * Everything on the island keeps off the paths, the junctions and the cliffs' lips, and is merged
 * into a few meshes (silk and water keep moving in their shaders, world/kitLife.ts; rotors, bells
 * and vanes are moved by world/kitMovers.ts). The sky life is a handful of single-material
 * objects that cast no shadow. At most three small lights (braziers, the rotunda's lantern).
 */
export interface CloudDecor {
  group: Group;
  /** What the gardens put where (for the scatter and the homesteads to keep clear of). */
  standing: Standing[];
  update(dt: number): void;
}

/** Ground each part covers (radius at scale 1), for what's placed after to keep clear of. */
const ROOM: Record<string, number> = {
  rotunda: 1.9, colonnade: 3.2, temple_gate: 2.0, bell_tower: 1.4, turbine: 1.2, balloon_tether: 0.8, pergola: 1.9, weather_vane: 0.6,
  vine_wall: 1.6, fountain: 1.6, mosaic_floor: 1.9, sky_dock: 1.6, dock_crates: 1.0, dock_lamp_post: 0.5, topiary_cypress: 0.5,
  topiary_ball: 0.4, planter_urn: 0.5, flower_bed: 0.85, statue_driftling: 0.75, cloud_bush: 0.8, sundial: 0.45, flower_pots: 0.6,
  blossom_tree: 1.1, marble_bench: 1.0, brazier: 0.45, hedge: 1.1, banner_silk: 0.6, banner_sky: 0.6, chime_post: 0.5, prayer_flags: 0.5,
  pennant_string: 0.5,
};

/** Lights for the whole garden (warm flames). */
const MAX_LIGHTS = 3;
/**
 * Where the play camera looks from (play3.ts sets its yaw to 0.8): tall landmarks, balloons and
 * kites keep to the island's far half, behind the play, rather than standing in front of it.
 */
const VIEW = { x: Math.sin(0.8), z: Math.cos(0.8) };

/**
 * Dress a Cloud Sea island, clear of what stands on it already (`around`: rocks, the level's own
 * props). What it places comes back as `standing`.
 */
export async function buildCloudDecor(def: WorldDef, paths: Vector3[][], pathDist: (x: number, z: number) => number, marks?: Landmarks, around: Footprint[] = []): Promise<CloudDecor | null> {
  const parts = await loadKit("cloud");
  if (!["rotunda", "banner_silk", "pennant_string"].some((n) => parts.has(n))) return null;
  const g = new Group();
  g.name = "cloud-gardens";
  const { cx, cz, rx, rz } = def.island;
  let seed = Math.round(cx * 113 + cz * 59) + 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const homes = marks?.homes ?? [];
  const nodes = marks?.nodes ?? [];
  const anchor = homes[0] ?? new Vector3(cx, def.heightAt(cx, cz), cz);
  const onLand = (x: number, z: number) => !def.onLand || def.onLand(x, z);
  const flat = (x: number, z: number, r: number, tol: number) => {
    const h = def.heightAt(x, z);
    return [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, r * 0.7]].every(([dx, dz]) => onLand(x + dx!, z + dz!) && Math.abs(def.heightAt(x + dx!, z + dz!) - h) < tol);
  };
  const nearNode = (x: number, z: number, r: number) => nodes.some((n) => Math.hypot(n.x - x, n.z - z) < r);
  const taken: { x: number; z: number; r: number }[] = def.trees.map(([x, z]) => ({ x, z, r: 1.6 }));
  for (const h of homes) taken.push({ x: h.x, z: h.z, r: 3.4 });
  for (const n of nodes) taken.push({ x: n.x, z: n.z, r: 1.2 });
  for (const s of around) taken.push({ x: s.x, z: s.z, r: s.r * 0.8 });
  const standing: Standing[] = [];
  // Every way the Driftlings go (lifts and gusts too), the portals, the level's own set pieces.
  for (const w of marks?.ways ?? []) taken.push({ x: w.x, z: w.z, r: 1.2 });
  for (const e of marks?.entrances ?? []) taken.push({ x: e.x, z: e.z, r: 2.6 });
  for (const [x, z, r] of def.clearings ?? []) taken.push({ x, z, r });
  const free = (x: number, z: number, r: number) => taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r);
  /** Which way the nearest path lies from here (a unit vector in x, z). */
  const towardPath = (x: number, z: number) => {
    const e = 0.5;
    const gx = pathDist(x + e, z) - pathDist(x - e, z), gz = pathDist(x, z + e) - pathDist(x, z - e);
    const l = Math.hypot(gx, gz) || 1;
    return [-gx / l, -gz / l] as const;
  };
  /** How far toward the camera a spot is (+: the near half, -: the far half), in units. */
  const nearness = (x: number, z: number) => (x - cx) * VIEW.x + (z - cz) * VIEW.z;
  /**
   * A spot that fits something of radius r, `room` clear of the paths, between minD and maxD from
   * `from`, and away from the spots in `far`; `back`: only in the island's far half.
   */
  const spot = (from: Vector3, minD: number, maxD: number, r: number, room: number, tol = 0.5, far: { x: number; z: number; d: number }[] = [], back = false) => {
    for (let d = minD; d <= maxD; d += 0.8) {
      const a0 = rnd() * Math.PI * 2, n = Math.max(10, Math.round(d * 2.2));
      for (let k = 0; k < n; k++) {
        const a = a0 + (k / n) * Math.PI * 2;
        const x = from.x + Math.cos(a) * d, z = from.z + Math.sin(a) * d;
        if (!onLand(x, z) || pathDist(x, z) < room || nearNode(x, z, room + 1) || !free(x, z, r)) continue;
        if (far.some((f) => Math.hypot(f.x - x, f.z - z) < f.d) || (back && nearness(x, z) > -2)) continue;
        if (!flat(x, z, r, tol)) continue;
        return { x, z, y: def.heightAt(x, z) };
      }
    }
    return null;
  };
  /** What went where (capture scripts read it: the group named "cloud-gardens", `userData.placed`). */
  const placed: string[] = [];
  g.userData.placed = placed;
  /** Where flames burn (the rotunda's lantern, braziers): a few get a warm light. */
  const flames: Vector3[] = [];
  /** Put a part down at (x, z), sunk a little (dy), on the ground there or at height `y`. */
  const add = (name: string, x: number, z: number, yaw: number, s = 1, dy = -0.06, y = def.heightAt(x, z)) => {
    const o = assemblePart(parts, name);
    if (!o) return null;
    o.position.set(x, y + dy, z);
    o.rotation.y = yaw;
    o.scale.setScalar(s);
    g.add(o);
    placed.push(`${name} ${x.toFixed(1)},${z.toFixed(1)}`);
    standing.push({ name, x, z, r: (ROOM[name] ?? 0.8) * s });
    if (name === "brazier") flames.push(new Vector3(x, o.position.y + 1.45 * s, z));
    return o;
  };
  /** Facing the nearest path (the part's front, -Y in Blender, is +z here). */
  const facePath = (x: number, z: number) => {
    const [tx, tz] = towardPath(x, z);
    return Math.atan2(tx, tz);
  };
  const ring = (c: { x: number; z: number }, yaw: number, items: [string, number, number, number?][]) => {
    // items: part, angle from the front (radians), distance, scale
    for (const [name, a, d, s] of items) {
      const x = c.x + Math.sin(yaw + a) * d, z = c.z + Math.cos(yaw + a) * d;
      if (!onLand(x, z) || pathDist(x, z) < 1.3 || nearNode(x, z, 2) || !free(x, z, 0.5)) continue;
      add(name, x, z, yaw + a + Math.PI + (rnd() - 0.5) * 0.4, (s ?? 1) * (0.92 + rnd() * 0.16));
      taken.push({ x, z, r: 0.7 });
    }
  };

  // ─── The temple garden: a rotunda among cypresses, urns and flowers, near home ──────────────
  const gardens: { x: number; z: number; d: number }[] = [];
  const temple = spot(anchor, 5, 18, 2.2, 3.6, 0.55) ?? spot(anchor, 4, Math.max(rx, rz) * 1.5, 2.0, 3.0, 0.6, [], true);
  if (temple) {
    const yaw = facePath(temple.x, temple.z);
    add("rotunda", temple.x, temple.z, yaw, 1, -0.1);
    taken.push({ x: temple.x, z: temple.z, r: 2.1 });
    flames.push(new Vector3(temple.x, temple.y + 2.6, temple.z));
    // The garden's gate, between the rotunda and the path, the way in through it.
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const gx = temple.x + fx * 3.7, gz = temple.z + fz * 3.7;
    const piers = [-1, 1].map((k) => ({ x: gx + fz * 1.55 * k, z: gz - fx * 1.55 * k, r: 0.6 }));
    if (onLand(gx, gz) && pathDist(gx, gz) > 1.8 && piers.every((q) => onLand(q.x, q.z) && pathDist(q.x, q.z) > 1.4 && free(q.x, q.z, 0.6)) && flat(gx, gz, 1.6, 0.35)) {
      add("temple_gate", gx, gz, yaw, 0.95, -0.05);
      taken.push(...piers);
    }
    ring(temple, yaw, [
      ["topiary_cypress", 0.62, 2.9], ["topiary_cypress", -0.62, 2.9],
      ["planter_urn", 1.45, 2.7], ["planter_urn", -1.45, 2.7],
      ["flower_bed", 2.3, 2.9, 0.9], ["statue_driftling", Math.PI, 2.9], ["cloud_bush", -2.4, 2.8],
      ["sundial", 1.0, 3.9], ["flower_pots", -1.0, 3.7], ["blossom_tree", 2.6, 4.4, 0.9],
    ]);
    gardens.push({ x: temple.x, z: temple.z, d: 11 });
  }
  // ─── A second garden: a fountain court, or (on every other island) a reflecting pool ─────────
  const pool = (Math.round(cx * 7 + cz * 3) & 1) === 1;
  const reach = spot(anchor, 6, Math.max(rx, rz) * 1.6, 2.6, 3.0, 0.4, gardens);
  if (pool && reach) {
    // The pool's long side along the path, cypresses at its ends, a bench to sit and look.
    const [tx, tz] = towardPath(reach.x, reach.z);
    const yaw = Math.atan2(tx, tz);
    add("reflecting_pool", reach.x, reach.z, yaw, 1, -0.05);
    taken.push({ x: reach.x, z: reach.z, r: 2.4 });
    ring(reach, yaw, [["topiary_cypress", Math.PI / 2, 3.0], ["topiary_cypress", -Math.PI / 2, 3.0], ["marble_bench", 0, 2.3], ["flower_bed", Math.PI, 2.2, 0.8], ["planter_urn", 2.4, 2.9], ["planter_urn", -2.4, 2.9]]);
    gardens.push({ x: reach.x, z: reach.z, d: 9 });
  }
  // The fountain court: a fountain on a mosaic floor, urns at the corners, a bench.
  const court = pool ? null : reach;
  if (court) {
    const yaw = facePath(court.x, court.z);
    add("mosaic_floor", court.x, court.z, yaw, 1.15, -0.03);
    add("fountain", court.x, court.z, yaw, 1, -0.02);
    taken.push({ x: court.x, z: court.z, r: 2.3 });
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [dx, dz, name] of [[1.75, 1.75, "topiary_ball"], [-1.75, 1.75, "topiary_ball"], [1.75, -1.75, "planter_urn"], [-1.75, -1.75, "planter_urn"]] as const) {
      const x = court.x + dx * c + dz * s, z = court.z - dx * s + dz * c;
      if (!onLand(x, z) || pathDist(x, z) < 1.2) continue;
      add(name, x, z, yaw + rnd() * 6.28, 0.9 + rnd() * 0.15, -0.04);
    }
    ring(court, yaw, [["marble_bench", 0.5, 3.1], ["brazier", -0.6, 3.0], ["flower_bed", Math.PI * 0.75, 3.2, 0.85], ["hedge", Math.PI, 3.3], ["flower_bed", -Math.PI * 0.75, 3.2, 0.85]]);
    gardens.push({ x: court.x, z: court.z, d: 9 });
  }
  // ─── Landmarks: a bell tower, a wind turbine or two, a colonnade, a pergola, a balloon ───────
  const landmark = (name: string, minD: number, maxD: number, r: number, room: number, tol: number, s = 1, backOnly = false) => {
    // Behind the play if there's room there, anywhere otherwise (unless it must be behind).
    const p = spot(anchor, minD, maxD, r, room, tol, gardens, true) ?? (backOnly ? null : spot(anchor, minD, maxD, r, room, tol, gardens));
    if (!p) return null;
    const yaw = facePath(p.x, p.z) + (rnd() - 0.5) * 0.5;
    const o = add(name, p.x, p.z, yaw, s);
    if (!o) return null;
    taken.push({ x: p.x, z: p.z, r: r + 0.4 });
    gardens.push({ x: p.x, z: p.z, d: 6 });
    return { ...p, yaw };
  };
  const area = Math.PI * rx * rz;
  const big = Math.max(rx, rz) * 1.5;
  landmark("bell_tower", 6, big, 1.6, 3, 0.4);
  landmark("turbine", 8, big, 1.8, 3.4, 0.5);
  if (area > 1400) landmark("turbine", 14, big, 1.8, 3.4, 0.5, 0.85);
  landmark("balloon_tether", 6, big, 1.6, 3.2, 0.6, 1, true);
  landmark("pergola", 6, big, 2.0, 2.8, 0.35);
  // The colonnade runs along the path, a little way off it.
  const col = spot(anchor, 6, big, 3.0, 2.8, 0.4, gardens, true) ?? spot(anchor, 6, big, 3.0, 2.8, 0.4, gardens);
  if (col) {
    const [tx, tz] = towardPath(col.x, col.z);
    // Its long side (x) along the path: across the direction to it.
    add("colonnade", col.x, col.z, Math.atan2(tx, tz), 1, -0.08);
    taken.push({ x: col.x, z: col.z, r: 3.3 });
    gardens.push({ x: col.x, z: col.z, d: 6 });
  }
  if (area > 900) landmark("weather_vane", 4, big, 0.7, 2.2, 0.4);
  landmark("vine_wall", 8, big, 1.6, 2.6, 0.5);

  // ─── A sky dock off the far rim: planks out over the cloud sea, cargo and a lamp ────────────
  const farA = Math.atan2(-VIEW.z, -VIEW.x);
  for (let tries = 0; tries < 80; tries++) {
    const a = farA + (rnd() - 0.5) * 2.4;
    const ox = Math.cos(a), oz = Math.sin(a);
    // Out along this way from the last of the land (onLand keeps back from the lip) to the lip:
    // the last spot before the ground drops away.
    let lx = NaN, lz = NaN;
    for (let f = 0.2; f < 1.8; f += 0.015) {
      const x = cx + ox * rx * f, z = cz + oz * rz * f;
      if (onLand(x, z)) (lx = x), (lz = z);
      else if (!isNaN(lx)) break;
    }
    if (isNaN(lx)) continue;
    const h = def.heightAt(lx, lz);
    let ex = NaN, ez = NaN;
    for (let d = 0; d < 8; d += 0.2) {
      const y = def.heightAt(lx + ox * d, lz + oz * d);
      if (y < h - 3) break;
      if (Math.abs(y - h) > 0.35) (ex = NaN), (ez = NaN);
      else (ex = lx + ox * d), (ez = lz + oz * d);
    }
    // A real drop beyond (not a step down to a lower terrace), and room on the land behind it.
    if (isNaN(ex) || def.heightAt(ex + ox * 4, ez + oz * 4) > h - 5) continue;
    // Where the deck meets the land, the cargo and the lamp beside it: all off the paths.
    const bx = ex - ox * 1.4, bz = ez - oz * 1.4, sx = -oz, sz = ox;
    const crate = [bx - ox * 0.6 + sx * 1.5, bz - oz * 0.6 + sz * 1.5] as const, lamp = [bx + ox * 0.4 - sx * 1.4, bz + oz * 0.4 - sz * 1.4] as const;
    if ([[bx, bz], crate, lamp].some(([x, z]) => pathDist(x!, z!) < 1.8 || nearNode(x!, z!, 3.5) || !free(x!, z!, 0.9) || Math.abs(def.heightAt(x!, z!) - h) > 0.4)) continue;
    // The deck (3 long along its x) runs out over the edge, its top flush with the ground.
    add("sky_dock", ex + ox * 0.9, ez + oz * 0.9, Math.atan2(-oz, ox), 1, -0.02, h);
    add("dock_crates", crate[0], crate[1], Math.atan2(ox, oz) + 0.4, 0.9, -0.04);
    add("dock_lamp_post", lamp[0], lamp[1], Math.atan2(ox, oz), 1, -0.04);
    taken.push({ x: bx, z: bz, r: 2.2 });
    break;
  }

  // ─── Along the paths: silk banners beside them, pennants across them near home ─────────────
  const samples: { p: Vector3; t: Vector3 }[] = [];
  for (const line of paths) {
    for (let i = 2; i + 2 < line.length; i += 2) {
      const t = line[i + 2]!.clone().sub(line[i - 2]!).setY(0);
      if (t.lengthSq() < 1e-4) continue;
      samples.push({ p: line[i]!, t: t.normalize() });
    }
  }
  samples.sort((a, b) => a.p.distanceTo(anchor) - b.p.distanceTo(anchor));
  const strung: Vector3[] = [];
  for (const { p, t } of samples) {
    if (strung.length >= 2) break;
    const d = p.distanceTo(anchor);
    if (d < 4 || d > 24) continue;
    const nx = -t.z, nz = t.x, half = 2.8;
    const a = [p.x + nx * half, p.z + nz * half] as const, b = [p.x - nx * half, p.z - nz * half] as const;
    if (![a, b].every(([x, z]) => onLand(x, z) && pathDist(x, z) > 1.1 && free(x, z, 0.5))) continue;
    if (nearNode(p.x, p.z, 3.5) || strung.some((s) => s.distanceTo(p) < 8)) continue;
    const ha = def.heightAt(a[0], a[1]), hb = def.heightAt(b[0], b[1]);
    if (Math.abs(ha - hb) > 0.4 || Math.abs(def.heightAt(p.x, p.z) - (ha + hb) / 2) > 0.5) continue;
    const o = assemblePart(parts, "pennant_string");
    if (!o) break;
    o.position.set(p.x, Math.min(ha, hb) - 0.05, p.z);
    o.rotation.y = Math.atan2(-nz, nx);
    g.add(o);
    strung.push(p.clone());
    taken.push({ x: a[0], z: a[1], r: 0.5 }, { x: b[0], z: b[1], r: 0.5 });
    standing.push({ name: "pennant_string", x: a[0], z: a[1], r: 0.5 }, { name: "pennant_string", x: b[0], z: b[1], r: 0.5 });
  }
  let banners = 0, side = 1;
  const flown: Vector3[] = [];
  const maxBanners = Math.min(10, 4 + Math.round(area / 500));
  for (const { p, t } of samples) {
    if (banners >= maxBanners) break;
    if (nearNode(p.x, p.z, 3) || flown.some((f) => f.distanceTo(p) < 6.5) || strung.some((s) => s.distanceTo(p) < 3)) continue;
    const nx = -t.z * side, nz = t.x * side;
    const x = p.x + nx * 1.8, z = p.z + nz * 1.8;
    if (!onLand(x, z) || pathDist(x, z) < 1.4 || !free(x, z, 0.5) || !flat(x, z, 0.5, 0.35)) continue;
    // Its cloth along the path, the emblem toward it (and the walkers); magenta and sky by turns.
    add(banners % 2 ? "banner_sky" : "banner_silk", x, z, Math.atan2(-nx, -nz) + (rnd() - 0.5) * 0.3, 0.95 + rnd() * 0.15);
    taken.push({ x, z, r: 0.6 });
    flown.push(p.clone());
    banners++;
    side = -side;
  }
  // Chime posts and prayer flags by the way, a little further off it.
  let posts = 0;
  for (const { p, t } of samples) {
    if (posts >= 3) break;
    if (nearNode(p.x, p.z, 3) || flown.some((f) => f.distanceTo(p) < 3.5)) continue;
    const x = p.x + t.z * 2.2 * side, z = p.z - t.x * 2.2 * side;
    if (!onLand(x, z) || pathDist(x, z) < 1.6 || !free(x, z, 0.8) || !flat(x, z, 0.6, 0.4)) continue;
    const flags = posts === 1;
    if (flags) {
      // The flags run off along the path (the line runs along +x from the pole).
      const ex = x + t.x * 4.5, ez = z + t.z * 4.5;
      if (!onLand(ex, ez) || pathDist(ex, ez) < 1.4 || !free(ex, ez, 0.5)) continue;
      add("prayer_flags", x, z, Math.atan2(-t.z, t.x));
      taken.push({ x: ex, z: ez, r: 0.6 }, { x: (x + ex) / 2, z: (z + ez) / 2, r: 1.4 });
      standing.push({ name: "prayer_flags", x: ex, z: ez, r: 0.5 }, { name: "prayer_flags", x: (x + ex) / 2, z: (z + ez) / 2, r: 1.4 });
    } else add("chime_post", x, z, facePath(x, z) + Math.PI / 2, 1);
    taken.push({ x, z, r: 0.8 });
    flown.push(p.clone());
    posts++;
    side = -side;
  }

  // Everything on the island is still (but for the moving pieces): merge it.
  mergeStatic(g);

  // ─── Sky life: balloons and an airship drifting round, kites on strings off the rim ─────────
  const sky = new Group();
  sky.name = "cloud-sky";
  sky.userData.dynamic = true;
  g.add(sky);
  const topY = Math.max(anchor.y, def.heightAt(cx, cz)) + 2;
  const R = Math.max(rx, rz);
  const drifters: { o: Object3D; r: number; a: number; w: number; swing: number; h: number; bob: number; orbit: boolean }[] = [];
  /**
   * Something drifting in the sky at radius r round the island: balloons wander to and fro across
   * the far sky (`swing` radians wide); the airship (`orbit`) circles wide, so on the near side it
   * passes behind the camera.
   */
  const drift = (name: string, r: number, h: number, w: number, s: number, swing: number, orbit = false) => {
    const o = assemblePart(parts, name);
    if (!o) return;
    o.scale.setScalar(s);
    o.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
    sky.add(o);
    drifters.push({ o, r, a: orbit ? rnd() * Math.PI * 2 : (rnd() - 0.5) * swing, w, swing, h, bob: rnd() * 6, orbit });
  };
  // Two balloons, just past the far rim and well above the far islands' band (world/backdrop.ts
  // floats them round the level, low over the cloud sea, from about the island's reach outward).
  drift("balloon", R + 5 + rnd() * 4, topY + 6 + rnd() * 3, 0.05, 1.25, 1.1);
  drift("balloon_small", R + 10 + rnd() * 4, topY + 10 + rnd() * 4, 0.035, 1.15, 1.3);
  // The airship flies nose first round its circle (its nose is +x).
  drift("airship", R + 46 + rnd() * 8, topY + 14 + rnd() * 5, 0.012, 1.6, 0, true);
  // Kites: a couple of spots on the rim, the kite up and out over the cloud sea, its string down to the spot.
  const kites: { o: Object3D; base: Vector3; yaw: number; ph: number }[] = [];
  for (let k = 0, tries = 0; k < 2 && tries < 400; tries++) {
    const a = rnd() * Math.PI * 2;
    const f = 0.55 + rnd() * 0.35;
    const x = cx + Math.cos(a) * rx * f, z = cz + Math.sin(a) * rz * f;
    // Off the far and side rims (from the near one they'd fly in the camera's face).
    if (Math.cos(a) * VIEW.x + Math.sin(a) * VIEW.z > 0.15) continue;
    if (!onLand(x, z) || pathDist(x, z) < 2 || nearNode(x, z, 3)) continue;
    if (kites.some((kt) => Math.hypot(kt.base.x - x, kt.base.z - z) < 10)) continue;
    const name = k % 2 ? "kite_box" : "kite_diamond";
    const o = assemblePart(parts, name);
    if (!o) break;
    const s = 2.1;
    const ox = Math.cos(a), oz = Math.sin(a);
    // The string runs 4 down and 3 back (toward -z) in the kite's own frame.
    const base = new Vector3(x + ox * 3 * s, def.heightAt(x, z) + 4 * s, z + oz * 3 * s);
    const yaw = Math.atan2(ox, oz);
    o.scale.setScalar(s);
    o.position.copy(base);
    o.rotation.y = yaw;
    o.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
    sky.add(o);
    kites.push({ o, base, yaw, ph: rnd() * 6 });
    k++;
  }

  // Blossom petals on the wind, across the whole island: a scattering, not a snowfall.
  sky.add(makePetals(new Vector3(cx, topY + 1, cz), new Vector3(rx * 2 + 10, 14, rz * 2 + 10), 80));

  // The flames' warm light (it shows at dusk): the rotunda's lantern, the braziers.
  for (const at of flames.slice(0, MAX_LIGHTS)) {
    const l = new LocalLight("#ffb050", 2.6, 6, 1.7);
    l.position.copy(at);
    g.add(l);
  }

  const place = (t: number) => {
    for (const d of drifters) {
      // Balloons: to and fro about their own spot in the far sky; the airship: round and round.
      const a = d.orbit ? d.a + t * d.w : farA + d.a * 0.5 + Math.sin(t * d.w + d.bob) * d.swing * 0.5;
      d.o.position.set(cx + Math.cos(a) * d.r, d.h + Math.sin(t * 0.5 + d.bob) * 0.4, cz + Math.sin(a) * d.r);
      // Balloons turn slowly; the airship points along its way.
      d.o.rotation.y = d.orbit ? -a - Math.PI / 2 : t * 0.05 + d.bob;
    }
    for (const k of kites) {
      k.o.position.set(k.base.x, k.base.y + Math.sin(t * 0.9 + k.ph) * 0.25, k.base.z);
      k.o.rotation.set(Math.sin(t * 0.7 + k.ph) * 0.06, k.yaw + Math.sin(t * 0.5 + k.ph) * 0.12, Math.sin(t * 1.3 + k.ph) * 0.14);
    }
  };
  let clock = 0;
  place(0);
  return {
    group: g,
    standing,
    update(dt: number) {
      if (settings().access.reduceMotion) return;
      clock += dt;
      place(clock);
    },
  };
}
