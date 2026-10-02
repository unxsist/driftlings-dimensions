import { AdditiveBlending, Group, Mesh, MeshBasicNodeMaterial, Vector3, type Material, type MeshStandardMaterial, type Object3D } from "three/webgpu";
import { color, sin } from "three/tsl";
import { edgeLen, edgePoint, type PathLevel, type PathSim } from "@driftlings/pathsim";
import { LocalLight } from "../gfx/localLights";
import { loadKit, partNow } from "../world/kits";
import { LightBeams } from "./lightBeams";
import type { Glimmer } from "./glimmer";
import { besidePath, wv, type Ground } from "./spots";

const Q = 1024;
/** Where a part's hub sits above its pivot (tools/blender/props_crystal_e.py). */
const HUB = { beam: 0.8, prism: 0.55, receiver: 1.0 };
/** The prism's optical centre above its bottom tip: where beams meet it. */
const PRISM_HEART = 0.23;
/** Pedestals and their prisms are drawn this much bigger than the kit, to stand clear of the grass. */
const FACET_SCALE = 1.5;
/** How far a crystal door's leaf sinks to open. */
const LEAF_DROP = 2.05;
const GOLD: [number, number, number] = [3.2, 2.3, 1.0];
const LILAC: [number, number, number] = [1.9, 1.3, 3.2];

interface Facet { node: number; at: Vector3; hub: Vector3; prism: Object3D | null; ghost: Object3D | null; mats: MeshStandardMaterial[]; light: LocalLight; pop: number; placed: boolean; spin: number }
interface Receiver { p: number; at: Vector3; mats: MeshStandardMaterial[]; light: LocalLight; glow: number }
interface Door { e: number; at: Vector3; yaw: number; power: number | undefined; leaf: Object3D | null; mats: MeshStandardMaterial[]; light: LocalLight; open: number }

/**
 * Light in the Crystal Caverns, and what it powers. Crystal lamps (the sources) shine from their
 * hubs; light runs along the lanes as beams (path/lightBeams.ts) to receivers, which wake from a
 * dull amber to a bright glow, and to prism spots: a stone pedestal beside the path with a faint
 * ghost of the prism that goes there, until a Driftling sets one down and it pops in with a
 * sparkle. Crystal doors stand across their paths, the violet crystal leaf glowing softly while
 * shut and sinking into the ground when the lamp that powers them lights.
 *
 * Lamps that hang above the ground stand on a rock spire (or, over the void, on a floating rock).
 */
export class LightProps {
  readonly group = new Group();
  /** Where beams meet each light point (a lamp's hub, a prism's heart). */
  readonly ends: Vector3[] = [];
  private beams: LightBeams | null = null;
  private facets: Facet[] = [];
  private receivers: Receiver[] = [];
  private doors: Door[] = [];
  private sources: { p: number; at: Vector3 }[] = [];
  private seen = new Uint8Array(0);
  private depth: Int16Array;
  private ghostMat: MeshBasicNodeMaterial;

  constructor(private level: PathLevel, private glimmer: Glimmer, private ground: Ground) {
    const g = level.light;
    const pts = g?.points ?? [];
    this.depth = new Int16Array(pts.length);
    const ghost = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    ghost.colorNode = color("#b796ff");
    ghost.opacityNode = sin(glimmer.flow.mul(2.2)).mul(0.07).add(0.17);
    this.ghostMat = ghost;
    // Prism spots: a pedestal beside the path (never on it), on the side the light comes from.
    level.nodes.forEach((n, k) => {
      if (!n.facet) return;
      // Toward the light it's part of, so beams don't cross the walkers.
      const toward = new Vector3(), at0 = wv(n.pos);
      const p = g ? g.node.indexOf(k) : -1;
      if (g && p >= 0) for (const [a, b] of g.lanes) {
        const o = a === p ? b : b === p ? a : -1;
        if (o >= 0) toward.add(wv(g.points[o]!).sub(at0).setY(0).normalize());
      }
      const at = besidePath(level, k, ground, 1.05, toward);
      const hub = at.clone().setY(at.y + HUB.prism * FACET_SCALE);
      const light = new LocalLight("#c7a4ff", 0, 4.5, 1.6);
      light.position.copy(hub).setY(hub.y + 0.3);
      this.group.add(light);
      this.facets.push({ node: k, at, hub, prism: null, ghost: null, mats: [], light, pop: 0, placed: false, spin: 0 });
    });
    pts.forEach((q, p) => {
      const node = g!.node[p]!;
      const facet = node >= 0 ? this.facets.find((f) => f.node === node) : undefined;
      if (facet) {
        this.ends[p] = facet.hub.clone().setY(facet.hub.y + PRISM_HEART * FACET_SCALE);
        return;
      }
      this.ends[p] = node >= 0 ? wv(q).setY(q[1]! / Q + 1.0) : wv(q);
    });
    if (g && g.lanes.length) {
      this.beams = new LightBeams(this.ends, g.lanes, glimmer.flow);
      this.group.add(this.beams.group);
    }
    level.edges.forEach((E, e) => {
      if (E.kind !== "door") return;
      const len = edgeLen(E), s = Math.min(Math.trunc(len / 2), Math.trunc(1.1 * Q));
      const at = wv(edgePoint(E, s));
      const a = wv(edgePoint(E, Math.max(0, s - 300))), b = wv(edgePoint(E, Math.min(len, s + 300)));
      const light = new LocalLight("#a98cff", 1.2, 4, 1.8);
      light.position.copy(at).setY(at.y + 1.6);
      this.group.add(light);
      this.doors.push({ e, at, yaw: Math.atan2(b.x - a.x, b.z - a.z), power: E.power, leaf: null, mats: [], light, open: 0 });
    });
  }

  /** The kit's parts, once it has loaded. */
  async loadKits() {
    const kit = await loadKit("crystal");
    const g = this.level.light;
    for (const f of this.facets) {
      const ped = partNow(kit, "prism_pedestal");
      if (ped) {
        ped.position.copy(f.at);
        ped.scale.setScalar(FACET_SCALE);
        this.group.add(ped);
      }
      const prism = partNow(kit, "prism");
      if (prism) {
        f.mats = this.ownGlow(prism, "prism_glow");
        prism.position.copy(f.hub);
        prism.scale.setScalar(FACET_SCALE);
        prism.visible = false;
        this.group.add(prism);
        f.prism = prism;
        const ghost = prism.clone(true);
        ghost.traverse((o) => {
          const m = o as Mesh;
          if (!m.isMesh) return;
          m.material = this.ghostMat;
          m.castShadow = false;
        });
        ghost.scale.setScalar(FACET_SCALE * 1.02);
        ghost.visible = true;
        this.group.add(ghost);
        f.ghost = ghost;
      }
    }
    g?.points.forEach((_, p) => {
      if (g.node[p]! >= 0) return;
      const end = this.ends[p]!;
      const source = g.sources.includes(p);
      const o = partNow(kit, source ? "light_source" : "light_receiver");
      if (!o) return;
      const base = end.clone().setY(end.y - (source ? HUB.beam : HUB.receiver));
      o.position.copy(base);
      o.rotation.y = (p * 2.399) % (Math.PI * 2);
      this.group.add(o);
      this.footing(kit, base, p);
      if (source) {
        const l = new LocalLight("#ffc77a", 3.2, 8, 1.5);
        l.position.copy(end);
        this.group.add(l);
        this.sources.push({ p, at: end });
        return;
      }
      const glow = partNow(kit, "light_receiver_glow");
      const mats = glow ? this.ownGlow(glow, "receiver_glow") : [];
      if (glow) {
        glow.position.copy(base);
        glow.rotation.y = o.rotation.y;
        this.group.add(glow);
      }
      const l = new LocalLight("#ffb45e", 0, 6, 1.6);
      l.position.copy(end);
      this.group.add(l);
      this.receivers.push({ p, at: end, mats, light: l, glow: 0 });
    });
    for (const d of this.doors) {
      const frame = partNow(kit, "crystal_door"), leaf = partNow(kit, "crystal_door_leaf");
      if (frame) {
        frame.position.copy(d.at);
        frame.rotation.y = d.yaw;
        this.group.add(frame);
      }
      if (leaf) {
        d.mats = this.ownGlow(leaf, "door_crystal");
        leaf.position.copy(d.at);
        leaf.rotation.y = d.yaw;
        this.group.add(leaf);
        d.leaf = leaf;
      }
    }
  }

  /**
   * A lamp hanging in the air stands on a rock spire grown from the ground below, or over the
   * void sits on a floating rock with a stalactite hanging under it.
   */
  private footing(kit: Map<string, Object3D>, base: Vector3, k: number) {
    const h = this.ground(base.x, base.z);
    const gap = Number.isNaN(h) ? Infinity : base.y - h;
    if (gap < 0.25) return;
    if (gap < 9) {
      const spire = partNow(kit, "stalagmite_b");
      if (!spire) return;
      spire.position.set(base.x, h - 0.15, base.z);
      spire.scale.set(0.8, (gap + 0.2) / 2.7, 0.8);
      spire.rotation.y = k * 1.7;
      this.group.add(spire);
      return;
    }
    const rock = partNow(kit, "stalactite_c");
    if (!rock) return;
    rock.position.copy(base).setY(base.y + 0.05);
    rock.scale.set(0.8, 0.7, 0.8);
    rock.rotation.y = k * 1.3;
    this.group.add(rock);
  }

  /** Give this part its own copy of the glowing material `name`, to dim and brighten on its own. */
  private ownGlow(o: Object3D, name: string): MeshStandardMaterial[] {
    const out: MeshStandardMaterial[] = [];
    o.traverse((x) => {
      const m = x as Mesh;
      if (!m.isMesh) return;
      const mats = (Array.isArray(m.material) ? m.material : [m.material]) as Material[];
      const next = mats.map((mt) => {
        if (mt.name !== name) return mt;
        const c = (mt as MeshStandardMaterial).clone();
        out.push(c);
        return c;
      });
      m.material = Array.isArray(m.material) ? next : next[0]!;
    });
    return out;
  }

  /** A prism was set down at spot `node`: its sparkle (where, for the sound). */
  prismPlaced(node: number): Vector3 | null {
    const f = this.facets.find((x) => x.node === node);
    if (!f) return null;
    const heart = f.hub.clone().setY(f.hub.y + PRISM_HEART * FACET_SCALE);
    this.glimmer.burst(heart, 34, LILAC, 0.9);
    this.glimmer.burst(heart, 16, GOLD, 0.6);
    return heart;
  }

  /** A crystal door opened or shut: power streams to it from its lamp (where, for the sound). */
  doorChanged(e: number, open: boolean): Vector3 | null {
    const d = this.doors.find((x) => x.e === e);
    if (!d) return null;
    const top = d.at.clone().setY(d.at.y + 2.3);
    if (open && d.power !== undefined && this.ends[d.power]) {
      this.glimmer.stream(this.ends[d.power]!, top, 26, GOLD, 1.0);
      this.glimmer.burst(d.at.clone().setY(d.at.y + 1), 30, LILAC, 0.7, 0.6);
    }
    return top;
  }

  /** Where light point p's beams meet it (for whatever it powers to draw a line from). */
  endOf(p: number | undefined): Vector3 | null {
    return p === undefined ? null : this.ends[p] ?? null;
  }

  /** How many beams the light passed through to reach each point (sources are 0). */
  private relight(sim: PathSim) {
    const g = this.level.light!;
    const D = this.depth.fill(999);
    for (const s of g.sources) D[s] = 0;
    for (let pass = 0; pass < g.points.length; pass++) {
      let changed = false;
      for (let h = 0; h < sim.litBeam.length; h++) {
        if (!sim.litBeam[h]) continue;
        const [a, b] = g.lanes[h >> 1]!;
        const from = h & 1 ? b : a, to = h & 1 ? a : b;
        if (D[from]! + 1 < D[to]!) {
          D[to] = D[from]! + 1;
          changed = true;
        }
      }
      if (!changed) break;
    }
  }

  update(dt: number, sim: PathSim, still: boolean) {
    const g = this.level.light;
    if (g && this.beams) {
      let changed = this.seen.length !== sim.litBeam.length;
      for (let k = 0; !changed && k < sim.litBeam.length; k++) changed = this.seen[k] !== sim.litBeam[k];
      if (changed) {
        this.seen = sim.litBeam.slice();
        this.relight(sim);
      }
      this.beams.update(dt, (h) => sim.litBeam[h] === 1, (h) => {
        const [a, b] = g.lanes[h >> 1]!;
        return Math.min(12, this.depth[h & 1 ? b : a]!);
      }, still);
    }
    const ease = (v: number, want: number, k: number) => v + (want - v) * Math.min(1, dt * k);
    for (const r of this.receivers) {
      r.glow = ease(r.glow, sim.litPoint[r.p] ? 1 : 0, 3);
      for (const m of r.mats) m.emissiveIntensity = 0.3 + r.glow * 3.4;
      r.light.intensity = r.glow * 2.6;
    }
    for (const f of this.facets) {
      const placed = sim.prisms[f.node] === 1;
      if (placed && !f.placed) f.pop = still ? 1 : 0;
      f.placed = placed;
      if (f.ghost) f.ghost.visible = !placed;
      if (!f.prism) continue;
      f.prism.visible = placed;
      if (!placed) {
        f.light.intensity = 0;
        continue;
      }
      f.pop = Math.min(1, f.pop + dt * 2.2);
      // Pops in with a little overshoot, then turns slowly while light runs through it.
      const p = f.pop, s = p >= 1 ? 1 : 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);
      f.prism.scale.setScalar(Math.max(0.01, s) * FACET_SCALE);
      const p0 = g ? g.node.indexOf(f.node) : -1;
      const lit = p0 >= 0 && sim.litPoint[p0] === 1;
      if (!still) f.spin += dt * (lit ? 0.9 : 0.25);
      f.prism.rotation.y = f.spin;
      for (const m of f.mats) m.emissiveIntensity = lit ? 3.4 : 1.4;
      f.light.intensity = lit ? 1.8 : 0.5;
    }
    for (const d of this.doors) {
      const want = sim.open[d.e] ? 1 : 0;
      d.open = still ? want : d.open + (want - d.open) * Math.min(1, dt * 2.6);
      if (d.leaf) {
        d.leaf.position.y = d.at.y - d.open * LEAF_DROP;
        d.leaf.visible = d.open < 0.985;
      }
      // Shut, the crystal glows softly; powered, it flares as it sinks away.
      for (const m of d.mats) m.emissiveIntensity = 1.1 + Math.sin(Math.min(1, d.open) * Math.PI) * 3;
      d.light.intensity = 0.9 + want * 1.4;
    }
  }
}
