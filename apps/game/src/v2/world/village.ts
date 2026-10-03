import { Box3, Group, Vector3, type Mesh, type Object3D } from "three/webgpu";
import type { PathLevel } from "@driftlings/pathsim";
import { loadKit, partNow } from "./kits";
import { LocalLight } from "../gfx/localLights";
import { mergeStatic } from "../gfx/mergeStatic";
import type { WorldDef } from "./worldDefs";

/**
 * The Mushroom forest's villages: a cluster of mushroom houses with glowing windows round the
 * Driftlings' home, a house or two further along the way, strings of lanterns across the paths
 * near home (the Driftlings walk under them) and glowing fences along a path's edge. Everything
 * keeps off the paths, the junctions and the cliffs, and is merged into a few meshes; at most four
 * small lights (the windows and a lantern string) for the whole village.
 */

/** Where a level's homes and path nodes are (world units). */
export interface Landmarks {
  homes: Vector3[];
  nodes: Vector3[];
  /** The portals the Driftlings come out of. */
  entrances?: Vector3[];
  /** Points along every way they go (paths, bridges, climbs, drops, lifts), about a unit apart. */
  ways?: Vector3[];
}

const Q = 1024;
/** A level's landmarks, from its path graph. */
export function landmarksOf(level: PathLevel): Landmarks {
  const v = (p: readonly number[]) => new Vector3(p[0]! / Q, p[1]! / Q, p[2]! / Q);
  return {
    homes: level.nodes.filter((n) => n.exit).map((n) => v(n.pos)),
    nodes: level.nodes.map((n) => v(n.pos)),
    entrances: [v(level.nodes[level.entrance.node]!.pos)],
    ways: level.edges.flatMap((e) => e.pts.filter((_, i) => i % 4 === 0 || i === e.pts.length - 1).map(v)),
  };
}

const HOUSES = ["mushroom_house_a", "mushroom_house_b", "mushroom_house_c"];
/** Lights for the whole village: window glow and lanterns. */
const MAX_LIGHTS = 4;

export async function buildVillage(def: WorldDef, paths: Vector3[][], pathDist: (x: number, z: number) => number, marks?: Landmarks): Promise<Group | null> {
  const parts = await loadKit("mushroom");
  if (!HOUSES.some((h) => parts.has(h))) return null;
  const g = new Group();
  g.name = "village";
  const { cx, cz, rx, rz } = def.island;
  let seed = Math.round(cx * 97 + cz * 41) + 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const homes = marks?.homes ?? [];
  const nodes = marks?.nodes ?? [];
  const anchor = homes[0] ?? new Vector3(cx, def.heightAt(cx, cz), cz);
  const onLand = (x: number, z: number) => !def.onLand || def.onLand(x, z);
  const flat = (x: number, z: number, r: number, tol: number) => {
    const h = def.heightAt(x, z);
    return [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7]].every(([dx, dz]) => onLand(x + dx!, z + dz!) && Math.abs(def.heightAt(x + dx!, z + dz!) - h) < tol);
  };
  const nearNode = (x: number, z: number, r: number) => nodes.some((n) => Math.hypot(n.x - x, n.z - z) < r);
  const taken: { x: number; z: number; r: number }[] = def.trees.map(([x, z]) => ({ x, z, r: 1.3 }));
  for (const h of homes) taken.push({ x: h.x, z: h.z, r: 3.2 });
  const free = (x: number, z: number, r: number) => taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r);
  /** Which way the nearest path lies from here (a unit vector in x, z). */
  const towardPath = (x: number, z: number) => {
    const e = 0.5;
    const gx = pathDist(x + e, z) - pathDist(x - e, z), gz = pathDist(x, z + e) - pathDist(x, z - e);
    const l = Math.hypot(gx, gz) || 1;
    return [-gx / l, -gz / l] as const;
  };
  const lit: Vector3[] = [];

  // ─── Houses: three or four round home, one or two further along the way ─────────────────────
  const area = Math.PI * rx * rz;
  const near = Math.min(4, 3 + Math.floor(area / 1400)), far = area > 900 ? 2 : 1;
  const place = (count: number, minD: number, maxD: number) => {
    let n = 0;
    for (let tries = 0; n < count && tries < 1500; tries++) {
      const a = rnd() * Math.PI * 2, d = minD + rnd() * (maxD - minD);
      const x = anchor.x + Math.cos(a) * d, z = anchor.z + Math.sin(a) * d;
      const pd = pathDist(x, z);
      // Beside a path (so it reads as a street), never on it; not on a junction or a cliff's lip.
      if (pd < 2.5 || pd > 7 || !onLand(x, z) || nearNode(x, z, 3.5) || !free(x, z, 1.9) || !flat(x, z, 1.6, 0.8)) continue;
      const name = HOUSES[(taken.length + n) % HOUSES.length]!;
      const house = partNow(parts, name);
      if (!house) continue;
      const win = partNow(parts, `${name}_window`);
      const box = new Box3().setFromObject(house), h = box.max.y - box.min.y || 1;
      const s = (3.1 + rnd() * 1.1) / h;
      const [tx, tz] = towardPath(x, z);
      const y = def.heightAt(x, z) - 0.08;
      for (const o of [house, win]) {
        if (!o) continue;
        o.scale.setScalar(s);
        o.position.set(x, y, z);
        // The door looks onto the path.
        o.rotation.y = Math.atan2(tx, tz) + (rnd() - 0.5) * 0.5;
        g.add(o);
      }
      if (win) win.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
      taken.push({ x, z, r: 2.2 });
      lit.push(new Vector3(x + tx * 1.6, y + 1.4, z + tz * 1.6));
      n++;
    }
    return n;
  };

  // ─── Along the paths: lantern strings across, glowing fences beside ────────────────────────
  // Path samples near home first (nearest first), spaced out.
  const samples: { p: Vector3; t: Vector3 }[] = [];
  for (const line of paths) {
    for (let i = 2; i + 2 < line.length; i += 2) {
      const t = line[i + 2]!.clone().sub(line[i - 2]!).setY(0);
      if (t.lengthSq() < 1e-4) continue;
      samples.push({ p: line[i]!, t: t.normalize() });
    }
  }
  samples.sort((a, b) => a.p.distanceTo(anchor) - b.p.distanceTo(anchor));
  const strings: Object3D[] = [];
  const stringPart = parts.get("lantern_string");
  const span = (() => {
    const a = parts.get("lantern_string_a_hub")?.position, b = parts.get("lantern_string_b_hub")?.position;
    return a && b ? Math.abs(b.x - a.x) : 5.9;
  })();
  if (stringPart) {
    for (const { p, t } of samples) {
      if (strings.length >= 2) break;
      const d = p.distanceTo(anchor);
      if (d < 3 || d > 22) continue;
      // Posts either side of the path, the string across it.
      const nx = -t.z, nz = t.x, half = span / 2;
      const a = [p.x + nx * half, p.z + nz * half] as const, b = [p.x - nx * half, p.z - nz * half] as const;
      if (![a, b].every(([x, z]) => onLand(x, z) && pathDist(x, z) > 1.1 && free(x, z, 0.6))) continue;
      if (nearNode(p.x, p.z, 3.5) || strings.some((s) => s.position.distanceTo(p) < 7)) continue;
      const ha = def.heightAt(a[0], a[1]), hb = def.heightAt(b[0], b[1]);
      if (Math.abs(ha - hb) > 0.5 || Math.abs(def.heightAt(p.x, p.z) - (ha + hb) / 2) > 0.6) continue;
      const o = partNow(parts, "lantern_string")!;
      o.position.set(p.x, Math.min(ha, hb) - 0.05, p.z);
      o.rotation.y = Math.atan2(-nz, nx);
      o.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
      g.add(o);
      strings.push(o);
      taken.push({ x: a[0], z: a[1], r: 0.6 }, { x: b[0], z: b[1], r: 0.6 });
      lit.unshift(new Vector3(p.x, o.position.y + 1.6, p.z));
    }
  }
  // A glowing fence along one side of a path near home: a run of segments following its bends.
  const fence = parts.get("glow_fence");
  if (fence) {
    let runs = 0;
    for (const { p, t } of samples) {
      if (runs >= 2) break;
      const d = p.distanceTo(anchor);
      if (d < 5 || d > 18) continue;
      const side = runs % 2 ? -1 : 1;
      const seg: { x: number; z: number; y: number; yaw: number }[] = [];
      for (let k = 0; k < 4; k++) {
        const c = p.clone().addScaledVector(t, k * 2.05);
        const x = c.x - t.z * 1.45 * side, z = c.z + t.x * 1.45 * side;
        const e0 = [x - t.x, z - t.z], e1 = [x + t.x, z + t.z];
        if (![e0, e1].every(([ex, ez]) => onLand(ex!, ez!) && pathDist(ex!, ez!) > 0.95) || nearNode(x, z, 3) || !free(x, z, 1) || !flat(x, z, 1, 0.45)) break;
        seg.push({ x, z, y: def.heightAt(x, z) - 0.04, yaw: Math.atan2(-t.z, t.x) });
      }
      if (seg.length < 3) continue;
      for (const s of seg) {
        const o = partNow(parts, "glow_fence")!;
        o.position.set(s.x, s.y, s.z);
        o.rotation.y = s.yaw;
        o.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
        g.add(o);
        taken.push({ x: s.x, z: s.z, r: 1.1 });
      }
      runs++;
    }
  }
  // The houses last: the strings and fences need their spots by the path more.
  const housed = place(near, 4, 12) + place(far, 12, Math.max(rx, rz) * 1.4);
  if (!housed && !strings.length) return null;
  // The lights: the lantern strings first, then the nearest windows.
  for (const at of lit.slice(0, MAX_LIGHTS)) {
    const l = new LocalLight("#ffae5c", 3.2, 6.5, 1.7);
    l.position.copy(at);
    g.add(l);
  }
  mergeStatic(g);
  return g;
}
