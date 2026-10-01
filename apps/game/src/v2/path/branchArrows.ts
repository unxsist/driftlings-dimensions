import { AdditiveBlending, BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, RingGeometry, Shape, ShapeGeometry, Vector3, type Camera, type Object3D } from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { color, float, mix, sin, time, uniform } from "three/tsl";
import { edgePoint, type PathLevel, type PathSim } from "@driftlings/pathsim";
import { departHeading } from "./pathView";
import { loadKit, partNow } from "../world/kits";

type UNum = import("three/webgpu").UniformNode<"float", number>;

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

/** Something clickable at a junction: one of its ways out, or (edge -1) its signpost. */
export interface JunctionTarget {
  node: number;
  edge: number;
  x: number;
  y: number;
}

type Arrow = { mesh: Mesh; node: number; edge: number; on: UNum; hot: UNum; show: number };
type Post = { group: Group; node: number; plank: Group; glow: UNum; heading: number };

/**
 * The junctions, where the guide skill is played.
 *
 * Faint golden chevrons always show which way each junction sends people by default. With the
 * guide skill in hand, every junction you could post at breathes a soft ring; bring the cursor
 * near one and it opens into big arrows, one per way out. Click an arrow: a signpost is planted
 * there (glowing until the next plain walker comes by and takes it up as its guide). Click
 * another arrow to re-point it; click the signpost to pull it up (or let its guide go).
 */
export class BranchArrows {
  readonly group = new Group();
  /** Nodes where three or more paths meet. */
  readonly junctions: number[];
  private arrows: Arrow[] = [];
  private rings = new Map<number, { mesh: Mesh; show: UNum }>();
  private posts = new Map<number, Post>();
  private geo = arrowGeometry(1.15, 0.62);
  private rim = (() => {
    const g = arrowGeometry(1.4, 0.8);
    g.translate(0, -0.012, -0.12);
    return g;
  })();
  private hints = new Group();
  private pos = new Map<number, Vector3>();

  constructor(private level: PathLevel) {
    this.group.add(this.hints);
    const degree = new Map<number, number>();
    for (const e of level.edges) {
      degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
      degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
    }
    this.junctions = [...degree].filter(([n, d]) => d >= 3 && !level.nodes[n]!.exit).map(([n]) => n);
    for (const n of this.junctions) {
      const p = level.nodes[n]!.pos;
      this.pos.set(n, new Vector3(p[0] / Q, p[1] / Q, p[2] / Q));
    }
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
    // Per junction: a breathing ring (shown while the guide is in hand) and its arrows.
    const ringGeo = new RingGeometry(1.25, 1.55, 48);
    ringGeo.rotateX(-Math.PI / 2);
    for (const n of this.junctions) {
      const show = uniform(0);
      const rm = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
      rm.colorNode = color("#ffe3a0");
      rm.opacityNode = show.mul(float(0.3).add(sin(time.mul(3)).mul(0.12)));
      const ring = new Mesh(ringGeo, rm);
      ring.position.copy(this.pos.get(n)!).setY(this.pos.get(n)!.y + 0.08);
      ring.renderOrder = 6;
      ring.visible = false;
      this.group.add(ring);
      this.rings.set(n, { mesh: ring, show });
      level.edges.forEach((E, e) => {
        if (E.a !== n && E.b !== n) return;
        if (E.a !== n && E.oneWay) return; // can't send anyone up a one-way link backwards
        const on = uniform(0), hot = uniform(0);
        // A gold arrow on a dark wooden rim, so it reads on bright grass; the way it points
        // (and the one under the cursor) glows.
        const am = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
        am.colorNode = mix(color("#f3e2b8"), color("#ffc94a"), on.max(hot)).mul(float(1).add(on.mul(0.6)).add(hot.mul(0.35)).add(sin(time.mul(4)).mul(0.08).mul(on)));
        am.opacityNode = float(0.82).add(on.mul(0.18));
        const rm = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
        rm.colorNode = color("#5a3f26");
        rm.opacityNode = float(0.55);
        const mesh = new Mesh(this.geo, am);
        const rim = new Mesh(this.rim, rm);
        rim.renderOrder = 6;
        mesh.add(rim);
        this.place(mesh, n, e, 1.7, 0.12);
        mesh.renderOrder = 7;
        mesh.visible = false;
        this.group.add(mesh);
        this.arrows.push({ mesh, node: n, edge: e, on, hot, show: 0 });
      });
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

  private guideSrc: Map<string, Object3D> | undefined;
  /** The Blender kit's glowing guide-arrow marker (used for planted signposts once loaded). */
  async loadKits() {
    this.guideSrc = await loadKit("meadow");
  }

  /** A signpost like the ones guides plant (to draw once while loading: see gfx/warmUp.ts). */
  specimen(): Object3D | null {
    const n = this.junctions[0];
    if (n === undefined) return null;
    const p = this.makePost(n);
    this.group.remove(p.group);
    return p.group;
  }

  /** A little wooden signpost: a stake, and a plank arrow that swings round to the way it points. */
  private makePost(n: number): Post {
    const g = new Group();
    const glow = uniform(1);
    const kit = partNow(this.guideSrc, "guide_arrow");
    if (kit) {
      // The kit's marker: a glowing golden arrow on a stake in a stump (it points +X).
      const plank = new Group();
      kit.rotation.y = -Math.PI / 2;
      plank.add(kit);
      g.add(plank);
      const light = new LocalLight("#ffc76a", 2.5, 5, 1.6);
      light.position.y = 1.3;
      g.add(light);
      const p = this.pos.get(n)!;
      g.position.set(p.x + 0.55, p.y, p.z + 0.35);
      g.scale.setScalar(0.95);
      this.group.add(g);
      return { group: g, node: n, plank, glow, heading: 0 };
    }
    const wood = new MeshStandardNodeMaterial({ roughness: 0.85 });
    wood.colorNode = mix(color("#b58a5a"), color("#ffd98a"), glow.mul(0.6));
    wood.emissiveNode = color("#ffb347").mul(glow.mul(0.9));
    const stake = new Mesh(new CylinderGeometry(0.06, 0.08, 1.3, 7), wood);
    stake.position.y = 0.65;
    g.add(stake);
    const plank = new Group();
    const board = new Mesh(new BoxGeometry(0.16, 0.2, 0.7), wood);
    board.position.set(0, 0, 0.3);
    const tip = new Mesh(new CylinderGeometry(0, 0.16, 0.24, 3), wood);
    tip.rotation.x = Math.PI / 2;
    tip.rotation.y = Math.PI / 2;
    tip.position.set(0, 0, 0.75);
    plank.add(board, tip);
    plank.position.y = 1.1;
    g.add(plank);
    const lantern = new MeshBasicNodeMaterial();
    lantern.colorNode = color("#ffcf6a").mul(glow.mul(0.6).add(1.2));
    const bulb = new Mesh(new BoxGeometry(0.14, 0.16, 0.14), lantern);
    bulb.position.y = 1.4;
    g.add(bulb);
    // Stand just beside the junction so the guide can stand on it.
    const p = this.pos.get(n)!;
    g.position.set(p.x + 0.55, p.y, p.z + 0.35);
    g.scale.setScalar(1.15);
    this.group.add(g);
    return { group: g, node: n, plank, glow, heading: 0 };
  }

  /**
   * Follow the sim. `near`: the junction the cursor is near while the guide skill is in hand
   * (-1: none); `armed`: the guide skill is in hand (rings breathe); `hotKey`: the arrow under
   * the cursor ("node:edge").
   */
  update(sim: PathSim, dt: number, near: number, armed: boolean, hotKey: string) {
    const k = Math.min(1, dt * 10);
    const pointing = new Map<number, { edge: number; waiting: boolean }>();
    for (const n of this.junctions) {
      const g = sim.guideAt(n);
      if (g >= 0) pointing.set(n, { edge: sim.lem.gEdge[g]!, waiting: false });
      else if (sim.posts[n]! >= 0) pointing.set(n, { edge: sim.posts[n]!, waiting: true });
    }
    for (const n of this.junctions) {
      const r = this.rings.get(n)!;
      const want = armed && !pointing.has(n) ? (n === near ? 0.5 : 1) : 0;
      r.show.value += (want - (r.show.value as number)) * k;
      r.mesh.visible = (r.show.value as number) > 0.01;
      // The signpost.
      const pt = pointing.get(n);
      let post = this.posts.get(n);
      if (pt && !post) {
        post = this.makePost(n);
        this.posts.set(n, post);
        post.heading = (departHeading(this.level, pt.edge, n) / 4096) * Math.PI * 2;
        post.plank.rotation.y = post.heading;
      }
      if (!pt && post) {
        this.group.remove(post.group);
        this.posts.delete(n);
      }
      if (pt && post) {
        const target = (departHeading(this.level, pt.edge, n) / 4096) * Math.PI * 2;
        let d = target - post.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        post.heading += d * Math.min(1, dt * 8);
        post.plank.rotation.y = post.heading;
        post.glow.value += ((pt.waiting ? 1 : 0.15) - (post.glow.value as number)) * k;
        post.group.position.y = this.pos.get(n)!.y + (pt.waiting ? 0.05 + Math.sin(performance.now() / 300) * 0.04 : 0);
      }
    }
    for (const a of this.arrows) {
      const pt = pointing.get(a.node);
      const show = a.node === near || (pt !== undefined && a.node === near) ? 1 : pt ? 0.55 : 0;
      a.show += (show - a.show) * k;
      a.mesh.visible = a.show > 0.02;
      const on = pt?.edge === a.edge ? 1 : 0;
      a.on.value += (on - (a.on.value as number)) * k;
      const hot = hotKey === `${a.node}:${a.edge}` ? 1 : 0;
      a.hot.value += (hot - (a.hot.value as number)) * Math.min(1, dt * 16);
      a.mesh.scale.setScalar(a.show * (0.85 + 0.2 * on + 0.15 * hot));
    }
  }

  /** Screen positions of the junctions. */
  junctionsOnScreen(camera: Camera): { node: number; x: number; y: number }[] {
    const v = new Vector3();
    return this.junctions.map((n) => {
      v.copy(this.pos.get(n)!).project(camera);
      return { node: n, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, behind: v.z > 1 };
    }).filter((j) => !j.behind);
  }

  /** What's clickable at a junction: its arrows (while shown) and its signpost. */
  targets(camera: Camera): JunctionTarget[] {
    const v = new Vector3();
    const out: JunctionTarget[] = [];
    for (const a of this.arrows) {
      if (a.show < 0.4) continue;
      v.copy(a.mesh.position).project(camera);
      out.push({ node: a.node, edge: a.edge, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight });
    }
    for (const p of this.posts.values()) {
      v.copy(p.group.position).setY(p.group.position.y + 1.1).project(camera);
      out.push({ node: p.node, edge: -1, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight });
    }
    return out;
  }
}
