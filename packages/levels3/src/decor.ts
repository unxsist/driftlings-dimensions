import type { Compiled } from "./compile";
import type { TerrainGen } from "./terrain";

/** Where the scenery goes: placed by the level's own seed, so a level always looks the same. */
export interface Decor {
  /** x, z, height, rotation, seed. */
  trees: [number, number, number, number, number][];
  /** x, z, scale. */
  rocks: [number, number, number][];
  /** Mushroom clusters: x, z, count. */
  mushrooms: [number, number, number][];
  /** Lantern posts at junctions and ends: x, y, z. */
  lanterns: [number, number, number][];
  /** Brooks: water surface points (x, y, z), spilling off the island at their ends. */
  brooks: [number, number, number][][];
  /** Footprint ellipse (fireflies, birds). */
  island: { cx: number; cz: number; rx: number; rz: number };
}

export function rngOf(seed: string) {
  let h = 2166136261;
  for (let k = 0; k < seed.length; k++) h = Math.imul(h ^ seed.charCodeAt(k), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function placeDecor(c: Compiled, t: TerrainGen): Decor {
  const rr = rngOf(c.spec.id);
  const [W, , D] = t.size;
  // Land area → how busy to make it.
  let land = 0, sx = 0, sz = 0, x0 = W, x1 = 0, z0 = D, z1 = 0;
  for (let z = 0; z < D; z += 1) for (let x = 0; x < W; x += 1) if (t.edgeAt(x, z) < 0) {
    land++;
    sx += x;
    sz += z;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const island = { cx: sx / Math.max(1, land), cz: sz / Math.max(1, land), rx: (x1 - x0) / 2, rz: (z1 - z0) / 2 };
  const ok = (x: number, z: number, fromPath: number, fromEdge: number) => t.edgeAt(x, z) < -fromEdge && t.pathDist(x, z) > fromPath;
  const nodeNear = (x: number, z: number, r: number) => c.nodePos.some((p) => Math.hypot(p[0] - x, p[2] - z) < r);

  // How much to grow by itself (format 2: `decor.auto`); hand-set counts always win.
  const auto = c.spec.decor?.auto === "none" ? 0 : c.spec.decor?.auto === "light" ? 0.4 : 1;
  const trees: Decor["trees"] = [];
  for (const [x, z, h] of c.spec.decor?.bigTrees ?? []) trees.push([x, z, h, rr() * 6.28, trees.length + 1]);
  const want = c.spec.decor?.trees ?? Math.round((land / 160) * auto);
  // Not on a cliff's lip or foot (they'd hide the tiers).
  const flat = (x: number, z: number) => {
    const h = t.heightAt(x, z);
    return [[2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dz]) => Math.abs(t.heightAt(x + dx!, z + dz!) - h) < 1.2);
  };
  for (let tries = 0; trees.length < want && tries < want * 80; tries++) {
    const x = rr() * W, z = rr() * D;
    if (!ok(x, z, 4.2, 1.5) || nodeNear(x, z, 4) || !flat(x, z)) continue;
    if (trees.some((q) => Math.hypot(q[0] - x, q[1] - z) < 6)) continue;
    trees.push([x, z, 4.8 + rr() * 4.5, rr() * 6.28, trees.length + 1]);
  }
  const rocks: Decor["rocks"] = [];
  for (let tries = 0; rocks.length < (land / 30) * auto && tries < 4000; tries++) {
    const x = rr() * W, z = rr() * D;
    // Rocks like shores and path sides, but never on the path.
    if (!ok(x, z, 1.4, 0.3)) continue;
    const e = t.edgeAt(x, z);
    if (e < -3.5 && rr() < 0.6) continue;
    rocks.push([x, z, 0.25 + rr() * 0.55]);
  }
  const mushrooms: Decor["mushrooms"] = [];
  const mwant = c.spec.decor?.mushrooms ?? (auto ? Math.max(2, Math.round((land / 400) * auto)) : 0);
  for (let tries = 0; mushrooms.length < mwant && tries < 2000; tries++) {
    const tr = trees[Math.floor(rr() * trees.length)];
    const x = tr ? tr[0] + (rr() - 0.5) * 4 : rr() * W, z = tr ? tr[1] + (rr() - 0.5) * 4 : rr() * D;
    if (!ok(x, z, 1.6, 0.8)) continue;
    mushrooms.push([x, z, 3 + Math.floor(rr() * 4)]);
  }
  // Lantern posts at junctions (three or more ways) and by the exit.
  const degree = c.nodePos.map(() => 0);
  for (const e of c.level.edges) {
    degree[e.a]!++;
    degree[e.b]!++;
  }
  const lanterns: Decor["lanterns"] = [];
  c.nodePos.forEach((p, k) => {
    const s = c.spec.nodes[c.nodeNames[k]!]!;
    if (!(degree[k]! >= 3 || s.lantern || s.exit)) return;
    // Beside the path, not on it.
    for (let a = 0; a < 6.28; a += 0.7) {
      const x = p[0] + Math.cos(a) * 1.5, z = p[2] + Math.sin(a) * 1.5;
      if (t.pathDist(x, z) > 1 && t.edgeAt(x, z) < -0.6) {
        lanterns.push([x, t.heightAt(x, z), z]);
        break;
      }
    }
  });
  const brooks = (c.spec.brooks ?? []).map((b) => b.map(([x, z]) => [x, t.waterLevel(x, z), z] as [number, number, number]).filter((p) => !Number.isNaN(p[1])));
  return { trees, rocks, mushrooms, lanterns, brooks, island };
}
