import { AdditiveBlending, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, Shape, ShapeGeometry, Vector3, type Camera } from "three/webgpu";
import { color, float, sin, time, uniform } from "three/tsl";
import { LState, edgePoint, type PathLevel, type PathSim } from "@lr/pathsim";
import { departHeading } from "./pathView";

const Q = 1024;

/** A flat arrow (pointing +z), a little chevron-like. */
function arrowGeometry(len = 0.7, w = 0.42) {
  const s = new Shape();
  s.moveTo(-w * 0.35, 0);
  s.lineTo(w * 0.35, 0);
  s.lineTo(w * 0.35, len * 0.55);
  s.lineTo(w, len * 0.55);
  s.lineTo(0, len);
  s.lineTo(-w, len * 0.55);
  s.lineTo(-w * 0.35, len * 0.55);
  s.closePath();
  const g = new ShapeGeometry(s);
  g.rotateX(Math.PI / 2);
  return g;
}

export interface ArrowTarget {
  lemming: number;
  edge: number;
  x: number;
  y: number;
}

/**
 * Arrows at the junctions. Faint golden chevrons show which way each junction sends people
 * by default. A guide standing at a junction gets a ring of big arrows, one per way out;
 * the one it points along glows, and clicking another points it there.
 */
export class BranchArrows {
  readonly group = new Group();
  private guideArrows: { mesh: Mesh; lemming: number; edge: number; mat: MeshBasicNodeMaterial; on: ReturnType<typeof uniform> }[] = [];
  private geo = arrowGeometry();
  private hints = new Group();

  constructor(private level: PathLevel) {
    this.group.add(this.hints);
    // Default cues: a soft chevron a little way along each default way out.
    const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    mat.colorNode = color("#ffd98a");
    mat.opacityNode = float(0.22).add(sin(time.mul(1.6)).mul(0.08));
    const small = arrowGeometry(0.55, 0.32);
    for (const [n, map] of Object.entries(level.defaults)) {
      const seen = new Set<number>();
      for (const out of Object.values(map)) {
        if (seen.has(out)) continue;
        seen.add(out);
        const m = new Mesh(small, mat);
        this.place(m, Number(n), out, 1.1, 0.06);
        this.hints.add(m);
      }
    }
  }

  /** Put an arrow `dist` along edge e from node n, lying on the path, pointing out. */
  private place(m: Mesh, n: number, e: number, dist: number, lift: number) {
    const E = this.level.edges[e]!;
    const s = E.a === n ? dist * Q : E.cum[E.cum.length - 1]! - dist * Q;
    const p = edgePoint(E, s);
    m.position.set(p[0] / Q, p[1] / Q + lift, p[2] / Q);
    m.rotation.y = (departHeading(this.level, e, n) / 4096) * Math.PI * 2;
  }

  /** Guides' arrow rings, following the sim. */
  update(sim: PathSim) {
    const want: { lemming: number; node: number; edge: number; on: boolean }[] = [];
    for (let i = 0; i < sim.stats.spawned; i++) {
      if (sim.lem.state[i] !== LState.GUIDE) continue;
      const n = sim.lem.gNode[i]!;
      if (n < 0) continue;
      for (const x of sim.edgesAt(n)) want.push({ lemming: i, node: n, edge: x.edge, on: x.edge === sim.lem.gEdge[i] });
    }
    // Rebuild when the set changes (rare: guides come and go), else just restyle.
    const key = want.map((w) => `${w.lemming}:${w.edge}`).join(",");
    if (key !== this.key) {
      this.key = key;
      for (const a of this.guideArrows) this.group.remove(a.mesh);
      this.guideArrows = want.map((w) => {
        const on = uniform(0);
        const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
        mat.colorNode = color("#fff1b8").mul(on.mul(0.9).add(0.55));
        mat.opacityNode = on.mul(0.5).add(0.35).add(sin(time.mul(4)).mul(0.08).mul(on));
        const mesh = new Mesh(this.geo, mat);
        this.place(mesh, w.node, w.edge, 1.35, 0.1);
        mesh.renderOrder = 7;
        this.group.add(mesh);
        return { mesh, lemming: w.lemming, edge: w.edge, mat, on };
      });
    }
    this.guideArrows.forEach((a, k) => {
      const w = want[k]!;
      a.on.value += ((w.on ? 1 : 0) - (a.on.value as number)) * 0.2;
      a.mesh.scale.setScalar(w.on ? 1.15 : 0.9);
    });
  }
  private key = "";

  /** Screen positions of the clickable guide arrows. */
  targets(camera: Camera): ArrowTarget[] {
    const v = new Vector3();
    return this.guideArrows.map((a) => {
      v.copy(a.mesh.position).project(camera);
      return { lemming: a.lemming, edge: a.edge, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    });
  }
}
