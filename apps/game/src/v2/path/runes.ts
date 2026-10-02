import { AdditiveBlending, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, RingGeometry, Vector3, type Material, type MeshStandardMaterial, type Object3D } from "three/webgpu";
import { atan, color, float, mix, sin, uniform, uv } from "three/tsl";
import { LState, WARP_TICKS, type PathLevel, type PathSim } from "@driftlings/pathsim";
import { LocalLight } from "../gfx/localLights";
import { loadKit, partNow } from "../world/kits";
import { audio } from "../audio";
import type { Glimmer } from "./glimmer";
import { besidePath, wv, type Ground } from "./spots";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type UNum = import("three/webgpu").UniformNode<"float", number>;

const CYAN: [number, number, number] = [0.9, 2.6, 3.2];
const VIOLET: [number, number, number] = [2.2, 1.3, 3.4];
/** Share of a warp spent sinking into the near stone, and rising out of the far one. */
export const WARP_SINK = 0.32, WARP_RISE = 0.68;

interface RunePair { e: number; ends: [Vector3, Vector3]; stones: Vector3[]; power: number | undefined; mats: MeshStandardMaterial[]; awake: UNum; glow: number; on: number; lights: LocalLight[] }

/**
 * Teleport runes: a standing rune stone beside each end of a rune path, its spiral glyph glowing
 * cyan, and a circle of runes on the ground where the Driftlings step on. A rune pair powered by a
 * light point sleeps (glyphs dark, circles faint) until its lamp is lit. A warping Driftling sinks
 * into a swirl of motes at the near circle, a spark arcs across to the far stone, and it rises out
 * of a swirl there (actors/gear.ts shrinks and grows it to match).
 */
export class Runes {
  readonly group = new Group();
  private pairs: RunePair[] = [];
  /** Each Driftling's warp progress last frame (-1: not warping). */
  private was: Float32Array;

  constructor(private level: PathLevel, private glimmer: Glimmer, ground: Ground) {
    this.was = new Float32Array(level.driftlings).fill(-1);
    level.edges.forEach((E, e) => {
      if (E.kind !== "rune") return;
      const ends: [Vector3, Vector3] = [wv(E.pts[0]!), wv(E.pts[E.pts.length - 1]!)];
      const stones = [E.a, E.b].map((n) => besidePath(level, n, ground, 1.15));
      const awake = uniform(E.power === undefined ? 1 : 0);
      const lights: LocalLight[] = [];
      for (const at of ends) {
        const ring = new Mesh(new RingGeometry(0.3, 0.82, 40, 1), this.circleMat(awake));
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(at).setY(at.y + 0.05);
        ring.renderOrder = 3;
        this.group.add(ring);
        const l = new LocalLight("#7fe3ff", 1.6, 4, 1.8);
        l.position.copy(at).setY(at.y + 0.9);
        this.group.add(l);
        lights.push(l);
      }
      this.pairs.push({ e, ends, stones, power: E.power, mats: [], awake, glow: E.power === undefined ? 1 : 0, on: E.power === undefined ? 1 : 0, lights });
    });
  }

  /** The circle of runes on the ground: a slowly turning spiral of cyan light. */
  private circleMat(awake: UNum) {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    const p: N = uv().sub(0.5).mul(2);
    const r: N = p.length(), a: N = atan(p.y, p.x);
    const spin: N = this.glimmer.flow.mul(0.9);
    const spiral: N = sin(a.mul(3).add(r.mul(9)).sub(spin.mul(2))).mul(0.5).add(0.5).pow(4);
    const ticks: N = sin(a.mul(22).add(spin)).mul(0.5).add(0.5).pow(10).mul(float(1).sub(r.sub(0.86).abs().mul(12)).clamp(0, 1));
    const rim: N = float(1).sub(r.sub(0.95).abs().mul(18)).clamp(0, 1);
    m.colorNode = mix(color("#a18cff"), color("#8ff0ff"), spiral).mul(2.2);
    m.opacityNode = spiral.mul(0.55).add(ticks.mul(0.8)).add(rim.mul(0.6)).mul(awake.mul(0.94).add(0.06));
    return m;
  }

  async loadKits() {
    const kit = await loadKit("crystal");
    for (const pr of this.pairs) {
      // Both stones of a pair share their glyph's glow (they wake together).
      let mats: MeshStandardMaterial[] | null = null;
      pr.stones.forEach((at, k) => {
        const face = pr.ends[k]!;
        const yaw = Math.atan2(face.x - at.x, face.z - at.z);
        const stone = partNow(kit, "rune_stone"), glyph = partNow(kit, "rune_glyph");
        for (const o of [stone, glyph]) {
          if (!o) continue;
          o.position.copy(at);
          o.rotation.y = yaw;
          this.group.add(o);
        }
        if (glyph) {
          if (!mats) mats = this.ownGlow(glyph);
          else this.share(glyph, mats);
        }
      });
      pr.mats = mats ?? [];
    }
  }

  private ownGlow(o: Object3D): MeshStandardMaterial[] {
    const out: MeshStandardMaterial[] = [];
    o.traverse((x) => {
      const m = x as Mesh;
      if (!m.isMesh) return;
      const c = (m.material as MeshStandardMaterial).clone();
      out.push(c);
      m.material = c;
    });
    return out;
  }

  private share(o: Object3D, mats: Material[]) {
    let k = 0;
    o.traverse((x) => {
      const m = x as Mesh;
      if (m.isMesh) m.material = mats[Math.min(k++, mats.length - 1)]!;
    });
  }

  /** Where Driftling `id` steps onto the runes of edge `e` (a sparkle; where, for the sound). */
  warped(e: number, from: Vector3) {
    if (!this.pairs.some((p) => p.e === e)) return;
    this.glimmer.swirl(from, 22, CYAN, -1);
  }

  /** The end a warp along edge e going `dir` starts (0) or finishes (1) at. */
  private endOf(pr: RunePair, dir: number, finish: boolean) {
    return pr.ends[(dir > 0) === finish ? 1 : 0]!;
  }

  update(dt: number, sim: PathSim, still: boolean, wake: (p: number | undefined) => Vector3 | null) {
    for (const pr of this.pairs) {
      const on = pr.power === undefined || sim.powered(pr.power) ? 1 : 0;
      // A pair waking up: its lamp's light streams to both stones.
      if (on && !pr.on && pr.power !== undefined) {
        const from = wake(pr.power);
        if (from) for (const s of pr.stones) this.glimmer.stream(from, s.clone().setY(s.y + 1.1), 14, CYAN, 1.1);
      }
      pr.on = on;
      pr.glow = still ? on : pr.glow + (on - pr.glow) * Math.min(1, dt * 2.5);
      pr.awake.value = pr.glow;
      for (const m of pr.mats) m.emissiveIntensity = 0.04 + pr.glow * 2.7;
      for (const l of pr.lights) l.intensity = 0.1 + pr.glow * 1.7;
    }
    const L = sim.lem;
    for (let i = 0; i < sim.stats.spawned && i < this.was.length; i++) {
      if (L.state[i] !== LState.WARP) {
        this.was[i] = -1;
        continue;
      }
      const pr = this.pairs.find((p) => p.e === L.edge[i]);
      if (!pr) continue;
      const p = 1 - L.timer[i]! / WARP_TICKS, before = this.was[i]!;
      this.was[i] = p;
      const dir = L.dir[i]!, a = this.endOf(pr, dir, false), b = this.endOf(pr, dir, true);
      if (p < WARP_SINK && Math.random() < dt * 40) this.glimmer.swirl(a, 1, CYAN, -1);
      // In between: a spark arcs over from one stone to the other, leaving a trail.
      if (p > WARP_SINK - 0.08 && p < WARP_RISE + 0.04) {
        const k = Math.min(1, Math.max(0, (p - (WARP_SINK - 0.08)) / (WARP_RISE + 0.04 - WARP_SINK + 0.08)));
        const e = k * k * (3 - 2 * k);
        const at = a.clone().lerp(b, e);
        at.y += 0.9 + Math.sin(e * Math.PI) * (1.2 + a.distanceTo(b) * 0.12);
        this.glimmer.dot(at, [3.2, 3.4, 3.6], 0.8, 0.12);
        this.glimmer.dot(at, k < 0.5 ? CYAN : VIOLET, 0.38, 0.7);
      }
      if (before >= 0 && before < WARP_RISE && p >= WARP_RISE) {
        this.glimmer.swirl(b, 26, CYAN, 1);
        this.glimmer.burst(b.clone().setY(b.y + 0.4), 10, VIOLET, 0.5);
        audio.sfx("teleport", { pos: [b.x, b.y, b.z], pitch: 1.25, volume: 0.7 });
      }
      if (p > WARP_RISE && Math.random() < dt * 30) this.glimmer.swirl(b, 1, CYAN, 1);
    }
  }
}
