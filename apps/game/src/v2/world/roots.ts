import { BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";
import { attribute, color, cos, float, mix, mx_noise_float, normalize, sin, smoothstep, transformNormalToView, uniform, vec3 } from "three/tsl";
import type { ChunkMesh } from "../terrain/terrain";
import { settings } from "../ui/settings";
import { fade } from "../gfx/tslUtil";
import { palette, type Theme } from "./theme";
import type { WorldDef } from "./worldDefs";

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A spot on the island's rock (from its mesh) and the way the rock faces there. */
interface Spot {
  p: Vector3;
  n: Vector3;
}

/**
 * Life hanging under the island (docs/art/ref/ui-hud-lantern-felt.png: "roots and vines hanging
 * underneath"): tree roots dangling from the root's belly, ivy spilling over the rim and down
 * its cliffs, beards of moss, a few trickles of water, and each world's own: glowing crystal
 * drips in the Crystal Caverns, shelf fungi glowing on the Mushroom forest's rock, coral growing
 * on the Coral Cove's ledges and shells stuck to its faces.
 *
 * The spots come from the terrain's own mesh (downward faces under the rim, cliff faces just
 * under the lip), picked by a hash of where they are, so a level always grows the same. Every
 * kind is one instanced mesh (a draw call each, no shadows of their own); strands sway in the
 * vertex shader, on a clock that stands still with reduced motion.
 */
export class HangingLife {
  readonly group = new Group();
  private clock = uniform(0);
  /** Pale blossoms on the ivy (the Meadow's). */
  private blossom = float(0);

  /** `rimIvy`: hang ivy over the rim and down the cliffs too (off where the homestead hangs its own). */
  constructor(chunks: ChunkMesh[], def: WorldDef, theme: Theme, o: { rimIvy?: boolean } = {}) {
    this.group.name = "hanging-life";
    const root = def.root;
    if (!root) return;
    const { under, rim, face, ledge } = findSpots(chunks, def, root.rim);
    const R = Math.max(def.island.rx, def.island.rz);
    const crystal = theme.id === "crystal", mushroom = theme.id === "mushroom", cloud = theme.id === "cloud", cove = theme.id === "cove";
    const depth = Math.max(4, root.rim - root.bottom);
    this.blossom = float(theme.id === "meadow" ? 1 : 0);

    // Tree roots from the belly: long ones out near the rim, shorter deeper in.
    const roots: number[][] = [];
    pick(under, Math.round(R * (crystal ? 2.5 : cove ? 3 : 5)), 1.0, 11).forEach((s, k) => {
      const h = hash(s.p.x, s.p.y, s.p.z, 3);
      const high = 1 - Math.min(1, Math.max(0, (root.rim - s.p.y - depth * 0.1) / (depth * 0.6)));
      roots.push([s.p.x, s.p.y + 0.2, s.p.z, h * 6.28, (1.5 + hash(s.p.x, k, s.p.z, 5) * 5) * (0.5 + high * 0.8), 0.06 + h * h * 0.12, 0.6 + hash(k, s.p.y, 1, 7) * 1.4, h * 40]);
    });
    // Ivy over the rim and down the cliffs, and beards of moss under the belly.
    const ivy: number[][] = [];
    if (o.rimIvy !== false) pick(rim, Math.round(R * (cove ? 5 : cloud ? 14 : 20)), cove ? 0.8 : 0.36, 13).forEach((s, k) => {
      const out = s.n.clone().setY(0).normalize();
      const h = hash(s.p.x, s.p.z, k, 17);
      const room = s.p.y - (spotBelow(def, s.p, out) ?? -1e9) - 0.4;
      const len = Math.min(room, (1.2 + h * h * 5) * (mushroom ? 0.7 : 1));
      if (len < 0.6) return;
      ivy.push([s.p.x + out.x * 0.15, s.p.y + 0.45, s.p.z + out.z * 0.15, Math.atan2(out.x, out.z), len, 0.03, 0.3, h * 40]);
    });
    pick(under, Math.round(R * 3), 0.9, 19).forEach((s, k) => {
      const h = hash(s.p.x, k, s.p.z, 23);
      ivy.push([s.p.x, s.p.y + 0.15, s.p.z, h * 6.28, 0.7 + h * 2, 0.03, (h - 0.5) * 0.6, h * 40]);
    });
    if (roots.length) this.group.add(this.strands(roots, strandGeometry(5, 12, 0, 0), "root"));
    if (ivy.length) this.group.add(this.strands(ivy, strandGeometry(3, 10, 26, 0.34), "ivy"));

    // Glowing crystal drips under the Crystal Caverns' islands.
    if (crystal) {
      const drips: number[][] = [];
      pick(under, Math.round(R * 2.6), 1.4, 29).forEach((s, k) => {
        const h = hash(s.p.x, s.p.y, k, 31);
        drips.push([s.p.x, s.p.y + 0.25, s.p.z, h * 6.28, 0.5 + h * 1.6, 0.12 + h * 0.14, 0, h * 40]);
      });
      if (drips.length) this.group.add(this.strands(drips, crystalGeometry(), "crystal"));
    }
    // Shelf fungi on the Mushroom forest's rock faces.
    if (mushroom) {
      const caps: number[][] = [];
      pick(face, Math.round(R * 2.5), 0.9, 37).forEach((s, k) => {
        const out = s.n.clone().setY(0).normalize();
        const h = hash(s.p.x, k, s.p.z, 41);
        // In little tiers of two or three, smaller up the stack.
        for (let j = 0; j < 1 + Math.floor(h * 2.99); j++) {
          caps.push([s.p.x - out.x * 0.05, s.p.y + j * 0.32, s.p.z - out.z * 0.05, Math.atan2(out.x, out.z) + (j - 1) * 0.3, 0, (0.24 + h * 0.22) * (1 - j * 0.22), 0, h * 40]);
        }
      });
      if (caps.length) this.group.add(this.strands(caps, shelfGeometry(), "shelf"));
    }
    // Coral on the Coral Cove's ledges (little fans of fingers growing up and out), and shells
    // stuck to its rock faces.
    if (cove) {
      const coral: number[][] = [], shells: number[][] = [];
      pick(ledge, Math.round(R * 4), 0.8, 59).forEach((s, k) => {
        const h = hash(s.p.x, k, s.p.z, 61);
        for (let j = 0; j < 3 + Math.floor(h * 3); j++) {
          const hj = hash(k, j, s.p.y, 67);
          coral.push([s.p.x + (hj - 0.5) * 0.3, s.p.y - 0.05, s.p.z + (h - 0.5) * 0.3, h * 6.28 + j * 1.25, -(0.5 + hj * 0.8) * (0.8 + h * 0.6), 0.07 + hj * 0.05, 1.4, h * 40]);
        }
      });
      pick(face, Math.round(R * 3), 0.9, 71).forEach((s, k) => {
        const out = s.n.clone().setY(0).normalize();
        const h = hash(s.p.x, k, s.p.z, 73);
        shells.push([s.p.x - out.x * 0.03, s.p.y, s.p.z - out.z * 0.03, Math.atan2(out.x, out.z), 0, 0.12 + h * 0.12, 0, h * 40]);
      });
      if (coral.length) this.group.add(this.strands(coral, strandGeometry(5, 6, 0, 0), "coral"));
      if (shells.length) this.group.add(this.strands(shells, shelfGeometry(), "shell"));
    }
    // A few trickles of water falling from the belly, catching the light.
    const trickles: number[][] = [];
    pick(under.filter((s) => root.rim - s.p.y < depth * 0.45), Math.max(2, Math.round(R / 5)), 6, 43).forEach((s, k) => {
      trickles.push([s.p.x, s.p.y + 0.2, s.p.z, hash(k, 1, 2, 47) * 3.14, 9 + hash(s.p.x, 3, s.p.z, 53) * 10, 0.06, 0, k * 13]);
    });
    if (trickles.length) this.group.add(this.strands(trickles, strandGeometry(2, 12, 0, 0, true), "water"));
  }

  /** One frame: the strands' sway (held still with reduced motion). */
  update(t: number) {
    if (!settings().access.reduceMotion) this.clock.value = t;
  }

  /** Strands of one kind: [x, y, z, yaw, length, radius, bend, phase] each. */
  private strands(list: number[][], geo: InstancedBufferGeometry, kind: "root" | "ivy" | "crystal" | "shelf" | "coral" | "shell" | "water"): Mesh {
    const a = new Float32Array(list.length * 4), b = new Float32Array(list.length * 4);
    list.forEach((s, k) => {
      a.set(s.slice(0, 4), k * 4);
      b.set(s.slice(4, 8), k * 4);
    });
    geo.setAttribute("aSpot", new InstancedBufferAttribute(a, 4));
    geo.setAttribute("aDim", new InstancedBufferAttribute(b, 4));
    geo.instanceCount = list.length;
    const water = kind === "water";
    const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: kind === "crystal" || water ? 0.25 : 0.85, transparent: water, depthWrite: !water });
    const spot: N = attribute("aSpot", "vec4"), dim: N = attribute("aDim", "vec4");
    const t: N = attribute("sT", "float"), ring: N = attribute("sRing", "vec3"), leaf: N = attribute("sLeaf", "vec3"), nrm: N = attribute("sNormal", "vec3");
    const len: N = dim.x, rad: N = dim.y, bend: N = dim.z, phase: N = dim.w;
    // Down from the spot, bending out a little (local +z), the ring round the spine and any leaf.
    const wiggle: N = kind === "root" || kind === "ivy" ? sin(t.mul(len).mul(1.7).add(phase)).mul(t).mul(kind === "root" ? 0.28 : 0.12) : float(0);
    const local: N = vec3(wiggle, t.mul(len).negate(), bend.mul(t.mul(t)).mul(len).mul(0.35)).add(ring.mul(rad)).add(leaf);
    const yaw: N = spot.w, c: N = cos(yaw), s: N = sin(yaw);
    const turn = (v: N) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    // The sway: the breeze swinging the strand's free end most (crystals and fungi hold still).
    const swing: N = { root: 0.05, ivy: 0.09, water: 0.02, crystal: 0, shelf: 0, coral: 0, shell: 0 }[kind];
    const clk: N = this.clock;
    const breeze: N = vec3(sin(clk.mul(0.9).add(phase).add(t.mul(1.8))), 0, cos(clk.mul(0.7).add(phase.mul(1.3)).add(t.mul(1.4))).mul(0.6)).mul(t.mul(t).mul(len).mul(swing));
    m.positionNode = spot.xyz.add(turn(local)).add(breeze);
    m.normalNode = transformNormalToView(normalize(turn(nrm)));
    const n: N = mx_noise_float(vec3(phase.mul(3.1), t.mul(len).mul(1.3), 0.5)).mul(0.5).add(0.5);
    const isLeaf: N = leaf.length().greaterThan(0.001).select(float(1), float(0));
    if (kind === "root") {
      // Woody, darker at the tip; moss on the upper end.
      const bark: N = mix(palette.soilA, palette.soilB, n.mul(0.5)).mul(0.85);
      m.colorNode = mix(mix(bark, palette.mossA, fade(0.25, 0.0, t).mul(0.6)), bark.mul(0.7), smoothstep(0.6, 1, t));
    } else if (kind === "ivy") {
      // Leaves in the world's moss greens, the odd pale blossom (Meadow), the stem darker.
      const greens: N = mix(palette.mossA, palette.mossB, n);
      const bloom: N = smoothstep(0.86, 0.9, n).mul(isLeaf).mul(this.blossom);
      m.colorNode = mix(mix(mix(palette.mossA, palette.bladeRootA, 0.55), greens, isLeaf), color("#f7e4c2"), bloom);
      m.emissiveNode = palette.bladeGlow.mul(isLeaf.mul(0.04));
    } else if (kind === "crystal") {
      // Violet, cyan and rose crystal, glowing from within (the bloom catches the tips).
      const hue: N = phase.mul(0.37).fract();
      const col: N = mix(mix(color("#8f6bff"), color("#45e0f0"), smoothstep(0.2, 0.45, hue)), color("#ff7ac8"), smoothstep(0.7, 0.85, hue));
      m.colorNode = col.mul(0.6);
      m.emissiveNode = col.mul(t.mul(1.6).add(0.5));
    } else if (kind === "coral") {
      // Coral-pink, rose and peach fingers, paler at their tips.
      const hue: N = phase.mul(0.31).fract();
      const col: N = mix(mix(color("#ff7e6a"), color("#ff8cb4"), smoothstep(0.3, 0.45, hue)), color("#ffb46a"), smoothstep(0.7, 0.85, hue));
      m.colorNode = mix(col, color("#ffe6d2"), smoothstep(0.7, 1, t).mul(0.6));
      m.emissiveNode = col.mul(0.12);
    } else if (kind === "shell") {
      // Cream and peach scallops, ridged from the hinge out.
      const ridges: N = sin(ring.x.mul(22)).mul(0.5).add(0.5);
      m.colorNode = mix(color("#fff2e2"), color("#ffc0a0"), phase.mul(0.43).fract()).mul(float(0.82).add(ridges.mul(0.18)));
    } else if (kind === "shelf") {
      // Shelf fungi: a soft teal or magenta glow under their caps (an accent on the rock, not a light).
      const hue: N = phase.mul(0.29).fract();
      const col: N = mix(palette.bladeGlow, color("#d44fc6"), smoothstep(0.45, 0.55, hue));
      m.colorNode = mix(color("#e8dcc8"), col, 0.3);
      m.emissiveNode = col.mul(0.35);
    } else {
      // Thin falling water: streaks running down, fading in under the rock and out below.
      const flow: N = t.mul(len).sub(clk.mul(4.5)).add(phase);
      const streak: N = smoothstep(0.3, 0.75, mx_noise_float(vec3(ring.x.mul(4), flow.mul(0.7), phase)));
      m.colorNode = mix(palette.waterShallow, color("#f4fbf7"), streak.mul(0.7).add(0.2));
      m.emissiveNode = palette.waterShallow.mul(0.25).add(streak.mul(0.25));
      m.opacityNode = streak.mul(0.45).add(0.25).mul(fade(0.0, 0.08, t)).mul(fade(1.0, 0.55, t));
    }
    const mesh = new Mesh(geo, m);
    mesh.frustumCulled = false;
    mesh.receiveShadow = !water;
    if (water) mesh.renderOrder = 2;
    mesh.name = kind;
    return mesh;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as MeshStandardNodeMaterial).dispose();
    });
    this.group.removeFromParent();
  }
}

/** A repeatable hash of a spot (0 … 1). */
function hash(x: number, y: number, z: number, k: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 4.581) * 43758.5453;
  return s - Math.floor(s);
}

/** The ground (world y) out past a cliff spot, or null over the void. */
function spotBelow(def: WorldDef, p: Vector3, out: Vector3): number | null {
  const x = p.x + out.x * 1.3, z = p.z + out.z * 1.3;
  return def.onLand?.(x, z) ? def.heightAt(x, z) : null;
}

/**
 * Spots on the rock from the terrain mesh: `under` faces down under the rim (the root's belly),
 * `rim` faces out just under the lip of the land, `face` faces out lower on the root, `ledge`
 * faces up on the root's ledges.
 */
function findSpots(chunks: ChunkMesh[], def: WorldDef, rimY: number) {
  const under: Spot[] = [], rim: Spot[] = [], face: Spot[] = [], ledge: Spot[] = [];
  for (const c of chunks) {
    const P = c.positions, Nn = c.normals, M = c.mats;
    for (let v = 0; v < P.length / 3; v += 3) {
      // Stone only (not the builders' planks or the sand of a brook).
      if (M[v * 4 + 1]! + M[v * 4]! < 0.8) continue;
      const x = P[v * 3]!, y = P[v * 3 + 1]!, z = P[v * 3 + 2]!;
      const nx = Nn[v * 3]!, ny = Nn[v * 3 + 1]!, nz = Nn[v * 3 + 2]!;
      if (ny < -0.55 && y < rimY - 0.6) under.push({ p: new Vector3(x, y, z), n: new Vector3(nx, ny, nz) });
      else if (ny > 0.55 && y < rimY - 1.5) ledge.push({ p: new Vector3(x, y, z), n: new Vector3(nx, ny, nz) });
      else if (Math.abs(ny) < 0.45) {
        const land = def.heightAt(x - nx * 0.7, z - nz * 0.7);
        const below = land - y;
        if (below > 0.45 && below < 1.6 && def.onLand?.(x - nx * 1.5, z - nz * 1.5) !== false) rim.push({ p: new Vector3(x, y, z), n: new Vector3(nx, ny, nz) });
        else if (y < rimY - 1.5 && y > rimY - 9) face.push({ p: new Vector3(x, y, z), n: new Vector3(nx, ny, nz) });
      }
    }
  }
  return { under, rim, face, ledge };
}

/** Up to `want` of the spots, spread out (no two within `gap`), chosen by their hash. */
function pick(spots: Spot[], want: number, gap: number, k: number): Spot[] {
  const ranked = spots.map((s) => ({ s, h: hash(s.p.x, s.p.y, s.p.z, k) })).sort((a, b) => a.h - b.h);
  const out: Spot[] = [];
  const taken = new Map<string, Vector3[]>();
  const key = (x: number, z: number) => `${Math.floor(x / gap)},${Math.floor(z / gap)}`;
  for (const { s } of ranked) {
    if (out.length >= want) break;
    let near = false;
    for (let dz = -1; dz <= 1 && !near; dz++) for (let dx = -1; dx <= 1 && !near; dx++) {
      for (const q of taken.get(key(s.p.x + dx * gap, s.p.z + dz * gap)) ?? []) if (q.distanceToSquared(s.p) < gap * gap) near = true;
    }
    if (near) continue;
    const kk = key(s.p.x, s.p.z);
    taken.set(kk, [...(taken.get(kk) ?? []), s.p]);
    out.push(s);
  }
  return out;
}

/**
 * A strand: a thin tube (`sides` round, `segs` long) from its spot (t = 0) to its end (t = 1),
 * narrowing as it goes, with `leaves` small leaf cards along it (`leaf` big). `flat`: crossed
 * ribbons instead of a tube (falling water).
 */
function strandGeometry(sides: number, segs: number, leaves: number, leaf: number, flat = false): InstancedBufferGeometry {
  const T: number[] = [], RING: number[] = [], LEAF: number[] = [], NOR: number[] = [], idx: number[] = [];
  const add = (t: number, ring: number[], lf: number[], n: number[]) => {
    T.push(t);
    RING.push(...ring);
    LEAF.push(...lf);
    NOR.push(...n);
    return T.length - 1;
  };
  if (flat) {
    // Two ribbons crossed at right angles.
    for (let r = 0; r < 2; r++) {
      const base = T.length;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs, w = 1 - t * 0.4;
        const dir = r ? [0, 0, w] : [w, 0, 0], n = r ? [1, 0, 0] : [0, 0, 1];
        add(t, dir, [0, 0, 0], n);
        add(t, dir.map((v) => -v), [0, 0, 0], n);
      }
      for (let s = 0; s < segs; s++) {
        const a = base + s * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  } else {
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, w = 1 - t * 0.8;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        add(t, [Math.cos(a) * w, 0, Math.sin(a) * w], [0, 0, 0], [Math.cos(a), 0, Math.sin(a)]);
      }
    }
    for (let s = 0; s < segs; s++) for (let k = 0; k < sides; k++) {
      const a = s * sides + k, b = s * sides + ((k + 1) % sides);
      idx.push(a, b, a + sides, b, b + sides, a + sides);
    }
    // Leaves: small diamond cards angled down and out, turning round the stem as it goes.
    for (let i = 0; i < leaves; i++) {
      const t = (i + 0.6) / leaves, a = i * 2.4, sz = leaf * (0.75 + ((i * 37) % 10) / 20);
      const dx = Math.cos(a), dz = Math.sin(a);
      const dir = [dx * 0.85, -0.45, dz * 0.85], side = [-dz, 0, dx];
      const n = [dir[1]! * side[2]! - dir[2]! * side[1]!, dir[2]! * side[0]! - dir[0]! * side[2]!, dir[0]! * side[1]! - dir[1]! * side[0]!];
      const at = (f: number, g: number) => [dir[0]! * f * sz + side[0]! * g * sz, dir[1]! * f * sz, dir[2]! * f * sz + side[2]! * g * sz];
      const b0 = add(t, [0, 0, 0], at(0.05, 0), n);
      const b1 = add(t, [0, 0, 0], at(0.5, 0.32), n);
      const b2 = add(t, [0, 0, 0], at(1, 0), n);
      const b3 = add(t, [0, 0, 0], at(0.5, -0.32), n);
      idx.push(b0, b1, b2, b0, b2, b3);
    }
  }
  return geometryOf(T, RING, LEAF, NOR, idx);
}

/** A hanging crystal: a long six-sided point (t runs from its root to its tip). */
function crystalGeometry(): InstancedBufferGeometry {
  const T: number[] = [], RING: number[] = [], LEAF: number[] = [], NOR: number[] = [], idx: number[] = [];
  const prof: [number, number][] = [[0, 0.55], [0.15, 1], [0.7, 0.7], [1, 0]];
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2, a1 = ((k + 1) / 6) * Math.PI * 2, am = (a0 + a1) / 2;
    for (let j = 0; j < prof.length - 1; j++) {
      const [t0, w0] = prof[j]!, [t1, w1] = prof[j + 1]!;
      const base = T.length;
      for (const [t, w, a] of [[t0, w0, a0], [t0, w0, a1], [t1, w1, a1], [t1, w1, a0]] as const) {
        T.push(t);
        RING.push(Math.cos(a) * w, 0, Math.sin(a) * w);
        LEAF.push(0, 0, 0);
        NOR.push(Math.cos(am), 0.25, Math.sin(am));
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return geometryOf(T, RING, LEAF, NOR, idx);
}

/** A shelf fungus: a half disc standing out from the rock (+z), a little domed. */
function shelfGeometry(): InstancedBufferGeometry {
  const T: number[] = [], RING: number[] = [], LEAF: number[] = [], NOR: number[] = [], idx: number[] = [];
  const S = 9;
  T.push(0);
  RING.push(0, 0.06, 0);
  LEAF.push(0, 0, 0);
  NOR.push(0, 1, 0);
  for (let k = 0; k <= S; k++) {
    const a = (k / S) * Math.PI;
    for (const [r, y, ny] of [[1, 0, 0.6], [0.92, -0.08, -1]] as const) {
      T.push(0);
      RING.push(Math.cos(a) * r, y, Math.sin(a) * r * 0.75);
      LEAF.push(0, 0, 0);
      NOR.push(Math.cos(a) * 0.4, ny, Math.sin(a) * 0.4);
    }
  }
  for (let k = 0; k < S; k++) {
    const a = 1 + k * 2, b = a + 2;
    idx.push(0, a, b, a, a + 1, b, b, a + 1, b + 1);
  }
  return geometryOf(T, RING, LEAF, NOR, idx);
}

function geometryOf(T: number[], RING: number[], LEAF: number[], NOR: number[], idx: number[]): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  // `position` only for three's bookkeeping; the shader builds the real one.
  g.setAttribute("position", new BufferAttribute(new Float32Array(RING), 3));
  g.setAttribute("sT", new BufferAttribute(new Float32Array(T), 1));
  g.setAttribute("sRing", new BufferAttribute(new Float32Array(RING), 3));
  g.setAttribute("sLeaf", new BufferAttribute(new Float32Array(LEAF), 3));
  g.setAttribute("sNormal", new BufferAttribute(new Float32Array(NOR), 3));
  g.setIndex(idx);
  return g;
}
