import {
  DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicNodeMaterial, Quaternion, Shape, ShapeGeometry, Vector3, type BufferGeometry,
} from "three/webgpu";
import { attribute, color, float, fract, mix, time, uniform } from "three/tsl";
import { edgeLen, edgePoint, type EdgeKind, type PathLevel, type PathSim } from "@driftlings/pathsim";
import { fade } from "../gfx/tslUtil";
import { Flow, type Leg } from "./flow";

const Q = 1024;
/** How the paths are hinted (Settings › Gameplay). */
export type PathHintMode = "full" | "subtle" | "off";
/** Paths a Driftling walks on its feet: the ones that get stitches and chevrons. */
const FOOT: ReadonlySet<EdgeKind> = new Set<EdgeKind>(["walk", "tunnel", "blast", "gate", "door", "bridge", "crumble", "spirit", "tide"]);
/** Most instances any one of the hint meshes holds. */
const MAX = 1400;

/** A chevron lying flat, pointing +z: two short stitched strokes. */
function chevron(): BufferGeometry {
  const s = new Shape();
  s.moveTo(0, 0.1);
  s.lineTo(0.17, -0.055);
  s.lineTo(0.12, -0.095);
  s.lineTo(0, 0.02);
  s.lineTo(-0.12, -0.095);
  s.lineTo(-0.17, -0.055);
  s.closePath();
  return new ShapeGeometry(s).rotateX(Math.PI / 2).scale(1.3, 1, 1.3);
}

/** A running stitch: one short dash along +z. */
function dash(): BufferGeometry {
  const s = new Shape(), w = 0.022, l = 0.085;
  s.moveTo(-w, -l);
  s.lineTo(w, -l);
  s.lineTo(w, l);
  s.lineTo(-w, l);
  s.closePath();
  return new ShapeGeometry(s).rotateX(Math.PI / 2);
}

/** One layer of hints: a flat felt-thread mark repeated along paths, one draw. */
class Stitches {
  readonly mesh: InstancedMesh;
  /** Every mark's size (bigger as the camera pulls back: PathHints sets it). */
  scale = 1;
  private phase: InstancedBufferAttribute;
  private glow: InstancedBufferAttribute;
  private n = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private up = new Vector3(0, 1, 0);
  private s = new Vector3();
  private p = new Vector3();

  constructor(geo: BufferGeometry, tint: string, warm: string, readonly opacity = uniform(0), flowSpeed = uniform(0.3)) {
    const g = geo.clone();
    this.phase = new InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.glow = new InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.phase.setUsage(DynamicDrawUsage);
    this.glow.setUsage(DynamicDrawUsage);
    g.setAttribute("aPhase", this.phase);
    g.setAttribute("aGlow", this.glow);
    const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    // A slow swell running along the way home: each mark brightens as it passes.
    const wave = fract(attribute("aPhase", "float").mul(0.16).sub(time.mul(flowSpeed)));
    const swell = fade(0, 0.18, wave).mul(fade(0.55, 0.18, wave));
    const glow = attribute("aGlow", "float");
    // aGlow: 0 a plain stitch … 1 the way you're looking at; below 0, a way that ends in a fall.
    const danger = fade(0, -1, glow);
    mat.colorNode = mix(mix(color(tint), color(warm), swell.mul(0.8).add(glow.max(0).mul(0.5))), color("#ff7a5c"), danger);
    mat.opacityNode = this.opacity.mul(float(0.55).add(swell.mul(0.45)).add(glow.abs().mul(0.35)));
    this.mesh = new InstancedMesh(g, mat, MAX);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.count = 1;
    this.m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(0, this.m);
  }

  begin() {
    this.n = 0;
  }

  /** One mark at (x, y, z), pointing along heading `yaw`, `phase` units along the way. */
  put(x: number, y: number, z: number, yaw: number, phase: number, glow: number, size = 1) {
    if (this.n >= MAX) return;
    this.q.setFromAxisAngle(this.up, yaw);
    const k = size * this.scale;
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(k, k, k));
    this.mesh.setMatrixAt(this.n, this.m);
    this.phase.setX(this.n, phase);
    this.glow.setX(this.n, glow);
    this.n++;
  }

  end() {
    if (!this.n) {
      this.m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(0, this.m);
    }
    this.mesh.count = Math.max(1, this.n);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.phase.needsUpdate = true;
    this.glow.needsUpdate = true;
  }
}

/**
 * Hints in the world for reading the paths, stitched like the felt the world is made of:
 *   - chevrons along the way the crowd will go from the portal as things stand (signposts,
 *     opened links and all), a slow swell running along them toward where it ends; if it ends
 *     in a fall, the last stretch turns warning-coral;
 *   - with "full" hints, a running stitch along every path a Driftling can walk;
 *   - pointing at a junction (or one of its arrows, guide in hand): each way out traced to where
 *     it leads, the way under the pointer brightest.
 * `mode`: Settings › Gameplay › Path hints. Calm by design: thin thread on the ground, never
 * over the Driftlings, and nothing moves with reduced motion.
 */
export class PathHints {
  readonly group = new Group();
  readonly flow: Flow;
  private route: Stitches;
  private network: Stitches;
  private ways: Stitches;
  private speed = uniform(0.3);
  /** How big the marks are drawn (bigger as the camera pulls back, so they read at any zoom). */
  private scale = 1;
  private routeKey = "";
  private waysKey = "";
  private lastTick = -999;
  private builtMode: PathHintMode | null = null;

  constructor(private level: PathLevel, private ground: (x: number, y: number, z: number) => number) {
    this.flow = new Flow(level);
    const chev = chevron();
    this.route = new Stitches(chev, "#fff0c8", "#ffc95c", uniform(0), this.speed);
    this.network = new Stitches(dash(), "#f6e2bc", "#f6e2bc", uniform(0), this.speed);
    this.ways = new Stitches(chev, "#fff6e0", "#ffd35c", uniform(0), this.speed);
    this.group.add(this.network.mesh, this.route.mesh, this.ways.mesh);
    this.drawNetwork();
  }

  /** A running stitch along every path a Driftling can walk (shown with full hints). */
  private drawNetwork() {
    this.network.begin();
    this.level.edges.forEach((E, e) => {
      if (!FOOT.has(E.kind)) return;
      this.along({ edge: e, dir: 1 }, 0.5, 0, (x, y, z, yaw) => this.network.put(x, y, z, yaw, 0, 0), 0.45 * Math.max(1, this.scale * 0.75));
    });
    this.network.end();
  }

  /** Marks every `step` units along a leg (from `start` in), each with its heading and distance. */
  private along(leg: Leg, start: number, from: number, put: (x: number, y: number, z: number, yaw: number, at: number) => void, step: number): number {
    const E = this.level.edges[leg.edge]!, len = edgeLen(E) / Q;
    const deck = E.kind === "bridge" || E.kind === "crumble" || E.kind === "spirit";
    for (let d = start; d < len - 0.35; d += step) {
      const s = leg.dir > 0 ? d : len - d;
      const p = edgePoint(E, Math.round(s * Q)), q = edgePoint(E, Math.round(Math.min(len, Math.max(0, s + leg.dir * 0.2)) * Q));
      const x = p[0] / Q, z = p[2] / Q, py = p[1] / Q;
      const y = (deck ? py : this.ground(x, py, z)) + 0.035;
      put(x, y, z, Math.atan2(q[0] - p[0], q[2] - p[2]), from + d);
    }
    return from + len;
  }

  /**
   * Each frame. `preview`: a junction the pointer is at (-1: none), and `hot` the way out under
   * it (-1: none); with the guide in hand the preview is brighter.
   */
  update(sim: PathSim, dt: number, mode: PathHintMode, still: boolean, preview: number, hot: number, armed: boolean, zoom = 0.5) {
    // Marks grown for the zoom (laid again when it's changed enough to tell).
    const scale = 1 + 1.3 * Math.pow(Math.max(0, 1 - zoom), 1.5);
    if (Math.abs(scale - this.scale) > this.scale * 0.08) {
      this.scale = this.route.scale = this.network.scale = this.ways.scale = scale;
      this.drawNetwork();
      this.routeKey = this.waysKey = "";
      this.lastTick = -999;
    }
    this.group.visible = mode !== "off";
    if (mode === "off") return;
    this.speed.value = still ? 0 : 0.3;
    const k = Math.min(1, dt * 4);
    const ease = (u: { value: number }, want: number) => (u.value += (want - u.value) * (still ? 1 : k));
    ease(this.route.opacity as never, mode === "full" ? 0.85 : 0.62);
    ease(this.network.opacity as never, mode === "full" ? 0.28 : 0);
    ease(this.ways.opacity as never, preview >= 0 ? (armed ? 0.95 : 0.7) : 0);
    // Nothing drawn where nothing shows: subtle hints leave the running stitch out, and with no
    // junction pointed at there are no ways to trace (each was still a draw, at no opacity).
    // (Their shaders are warmed up with the rest, so they come back without a hitch.)
    this.network.mesh.visible = (this.network.opacity.value as number) > 0.004;
    this.ways.mesh.visible = (this.ways.opacity.value as number) > 0.004;
    // The crowd's route: worked out again now and then (signposts, links opened, the tide).
    if (sim.tick - this.lastTick >= 15 || sim.tick < this.lastTick || this.builtMode !== mode) {
      this.lastTick = sim.tick;
      const { legs, end } = this.flow.crowd(sim);
      const key = `${mode}|${end}|${legs.map((l) => l.edge * l.dir).join(",")}`;
      if (key !== this.routeKey) {
        this.routeKey = key;
        this.builtMode = mode;
        this.drawRoute(legs, end === "fall", (mode === "full" ? 1.15 : 1.7) * Math.max(1, this.scale * 0.7));
      }
    }
    // Where each way out of the junction under the pointer leads.
    const wkey = preview < 0 ? "" : `${preview}|${hot}|${this.routeKey}`;
    if (wkey !== this.waysKey) {
      this.waysKey = wkey;
      this.ways.begin();
      if (preview >= 0) {
        for (const e of this.flow.edgesAt(preview)) {
          const E = this.level.edges[e]!;
          if (E.oneWay && E.a !== preview) continue;
          const { legs, end } = this.flow.route(sim, preview, e, true);
          const glow = e === hot ? 1 : hot >= 0 ? 0.15 : 0.45;
          let at = 0;
          const total = legs.reduce((s, l) => s + edgeLen(this.level.edges[l.edge]!) / Q, 0);
          for (const [li, leg] of legs.entries()) {
            if (!FOOT.has(this.level.edges[leg.edge]!.kind)) break;
            at = this.along(leg, li === 0 ? 1.6 : 0.3, at, (x, y, z, yaw, d) => this.ways.put(x, y + 0.01, z, yaw, d, end === "fall" && total - d < 4 ? -glow : glow, 1.15), 0.8 * Math.max(1, this.scale * 0.7));
          }
        }
      }
      this.ways.end();
    }
  }

  private drawRoute(legs: Leg[], falls: boolean, step: number) {
    this.route.begin();
    let at = 0;
    const total = legs.reduce((s, l) => s + edgeLen(this.level.edges[l.edge]!) / Q, 0);
    for (const leg of legs) {
      const E = this.level.edges[leg.edge]!;
      if (!FOOT.has(E.kind)) {
        at += edgeLen(E) / Q;
        continue;
      }
      at = this.along(leg, 0.6, at, (x, y, z, yaw, d) => this.route.put(x, y, z, yaw, d, falls && total - d < 5 ? -0.6 : 0), step);
    }
    this.route.end();
  }
}
