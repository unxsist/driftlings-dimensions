import { AdditiveBlending, CylinderGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, Quaternion, Vector3 } from "three/webgpu";
import { color, float, instancedBufferAttribute, max, mix, normalView, positionGeometry, positionViewDirection, sin, smoothstep } from "three/tsl";
import { GlowParticles } from "../world/particles";
import { settings } from "../ui/settings";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
/** The mechanics' clock (`Glimmer.flow`). */
type Clock = N;

/** How fast a beam's light runs along it when it wakes (units a second). */
const RUN = 16;
/** Each beam further from the source waits this long, so the light spreads from it. */
const STAGGER = 0.28;
/** Motes drifting along each lit beam (fewer on the low preset). */
const motesPerBeam = () => (settings().graphics.preset === "low" ? 3 : 7);
const UP = new Vector3(0, 1, 0);

/**
 * Light beams (Crystal Caverns): a glowing shaft along every lit lane between two light points,
 * all in one instanced draw. Each beam is a soft tube: a bright warm core fading to a lilac
 * fringe, with bands of brighter light running away from the source and a few motes drifting
 * along it. When a beam lights up, its light runs out from the source end (the next beam along
 * waits for it); when it goes dark it fades. Everything is driven per instance (`aBeam`), so
 * beams coming and going never touch a shader.
 */
export class LightBeams {
  readonly group = new Group();
  private mesh: InstancedMesh;
  /** Per instance: (glow 0…1, how far its light has run 0…1, direction ±1 or 0, length). */
  private beam: Float32Array;
  private attr: InstancedBufferAttribute;
  private lanes: [Vector3, Vector3][];
  /** Per lane: 1 lit a → b, -1 lit b → a, 2 both ways, 0 dark (as last seen). */
  private state: Int8Array;
  private glow: Float32Array;
  private startAt: Float64Array;
  private motes: GlowParticles;
  private moteT: Float32Array;
  private clock = 0;
  private perBeam: number;

  constructor(ends: Vector3[], lanes: [number, number][], private flow: Clock) {
    const n = lanes.length;
    this.lanes = lanes.map(([a, b]) => [ends[a]!.clone(), ends[b]!.clone()]);
    this.state = new Int8Array(n);
    this.glow = new Float32Array(n);
    this.startAt = new Float64Array(n);
    // Two instances a lane: the core (k < n) and a wide faint halo round it.
    const count = Math.max(1, n * 2);
    const geo = new CylinderGeometry(1, 1, 1, 14, 1, true);
    geo.translate(0, 0.5, 0);
    this.beam = new Float32Array(count * 4);
    this.attr = new InstancedBufferAttribute(this.beam, 4).setUsage(DynamicDrawUsage);
    const halo = new Float32Array(count).map((_, k) => (k >= n ? 1 : 0));
    this.mesh = new InstancedMesh(geo, this.material(this.attr, new InstancedBufferAttribute(halo, 1)), count);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    const m = new Matrix4(), q = new Quaternion(), s = new Vector3();
    this.lanes.forEach(([a, b], l) => {
      const d = b.clone().sub(a), len = Math.max(0.01, d.length());
      q.setFromUnitVectors(UP, d.normalize());
      for (const [k, r] of [[l, 0.1], [l + n, 0.3]] as const) {
        m.compose(a, q, s.set(r, len, r));
        this.mesh.setMatrixAt(k, m);
        this.beam[k * 4 + 3] = len;
      }
    });
    if (!n) this.mesh.setMatrixAt(0, m.makeScale(0, 0, 0));
    this.group.add(this.mesh);
    this.perBeam = motesPerBeam();
    this.motes = new GlowParticles(Math.max(1, n * this.perBeam));
    this.moteT = new Float32Array(this.motes.count).map(() => Math.random());
    this.group.add(this.motes.mesh);
  }

  private material(beam: InstancedBufferAttribute, halo: InstancedBufferAttribute) {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
    const b: N = instancedBufferAttribute(beam, "vec4");
    const isHalo: N = instancedBufferAttribute(halo, "float");
    const glow: N = b.x, run: N = b.y, dir: N = b.z, len: N = b.w;
    // How far along from the source end (0 at the source, 1 at the far point).
    const along: N = positionGeometry.y;
    const t: N = dir.lessThan(0).select(float(1).sub(along), along);
    // The edge-on fade of a tube: bright where we look through its middle, nothing at its rim.
    const facing: N = normalView.dot(positionViewDirection).abs();
    const core: N = mix(facing.pow(2.2), facing.pow(2.4).mul(0.22), isHalo);
    // Only the stretch the light has reached so far, with a bright head while it runs.
    const reached: N = float(1).sub(smoothstep(run, run.add(0.05), t));
    const head: N = max(float(0), float(1).sub(t.sub(run).abs().mul(len).mul(1.8))).mul(float(1).sub(run).mul(12).clamp(0, 1)).mul(isHalo.oneMinus());
    // Bands of brighter light running away from the source, and a fine glitter.
    const ph: N = t.mul(len);
    const bands: N = sin(ph.mul(2.1).sub(this.flow.mul(3.2))).mul(0.18).add(0.82);
    const glitter: N = sin(ph.mul(9.0).sub(this.flow.mul(6.0)).add(sin(ph.mul(2.3)).mul(2.0))).mul(0.5).add(0.5).pow(14).mul(0.5);
    const warm = mix(color("#b98cff"), color("#ffb85c"), facing.pow(0.8));
    m.colorNode = mix(warm, color("#ffe2b0"), facing.pow(6).mul(isHalo.oneMinus())).mul(2.6);
    m.opacityNode = core.mul(bands.add(glitter)).mul(reached).add(head).mul(glow);
    return m;
  }

  /**
   * Follow the light: `lit(2·l)` / `lit(2·l + 1)` say whether lane l is lit each way, and `depth`
   * how many beams the light passed through to get there (for the stagger).
   */
  update(dt: number, lit: (beam: number) => boolean, depth: (beam: number) => number, still: boolean) {
    this.clock += dt;
    const n = this.lanes.length, B = this.beam;
    let dirty = false;
    for (let l = 0; l < n; l++) {
      const f = lit(2 * l), r = lit(2 * l + 1);
      const st = f && r ? 2 : f ? 1 : r ? -1 : 0;
      if (st !== this.state[l]) {
        // Woken (or turned round): the light runs out again from its source end.
        if (st !== 0) this.startAt[l] = this.clock + depth(st === -1 ? 2 * l + 1 : 2 * l) * STAGGER;
        this.state[l] = st;
      }
      const len = B[l * 4 + 3]!;
      const want = st ? 1 : 0;
      const g = this.glow[l]! + (want - this.glow[l]!) * Math.min(1, dt * (st ? 6 : 3.5));
      this.glow[l] = g;
      const run = st === 0 ? B[l * 4 + 1]! : still ? 1 : Math.max(0, Math.min(1, ((this.clock - this.startAt[l]!) * RUN) / len));
      // Before its turn comes, a waiting beam stays dark.
      const shown = st !== 0 && run <= 0 ? 0 : g;
      const dir = st === -1 ? -1 : 1;
      for (const k of [l, l + n]) {
        if (B[k * 4] !== shown || B[k * 4 + 1] !== run || B[k * 4 + 2] !== dir) dirty = true;
        B[k * 4] = shown;
        B[k * 4 + 1] = run;
        B[k * 4 + 2] = dir;
      }
    }
    if (dirty) this.attr.needsUpdate = true;
    // Motes drift along each lit beam, away from its source.
    const P = this.motes.pos, C = this.motes.col;
    for (let i = 0; i < this.motes.count && n; i++) {
      const l = Math.floor(i / this.perBeam), [a, b] = this.lanes[l]!;
      const len = B[l * 4 + 3]!, g = B[l * 4]!, run = B[l * 4 + 1]!, dir = B[l * 4 + 2]!;
      if (!still) this.moteT[i] = (this.moteT[i]! + (dt * 1.1) / Math.max(1, len)) % 1;
      const k = this.moteT[i]!;
      const u = dir < 0 ? 1 - k : k;
      const wob = Math.sin(i * 12.9 + k * 9) * 0.07;
      P.set([a.x + (b.x - a.x) * u + wob, a.y + (b.y - a.y) * u + Math.cos(i * 7.1 + k * 7) * 0.07, a.z + (b.z - a.z) * u - wob, 0.07], i * 4);
      C.set([3.0, 2.2, 1.2, k < run ? g * Math.sin(k * Math.PI) * 0.8 : 0], i * 4);
    }
    this.motes.commit();
  }
}
