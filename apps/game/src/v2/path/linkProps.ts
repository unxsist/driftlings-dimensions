import {
  AdditiveBlending, CylinderGeometry, DodecahedronGeometry, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, OctahedronGeometry, PointLight,
  RingGeometry, TubeGeometry, CatmullRomCurve3, Vector3, type Object3D,
} from "three/webgpu";
import { color, float, mix, positionLocal, sin, time, uv } from "three/tsl";
import { edgeLen, edgePoint, type PathLevel, type PathSim } from "@lr/pathsim";
import { GlowParticles } from "../world/particles";
import { aurora } from "../world/portals";

const Q = 1024;
const wv = (p: [number, number, number]) => new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);

/**
 * What the links look like before (and after) anyone uses them, so a level reads at a glance:
 *   float-stone lifts: a rune stone with a soft column of light and motes drifting up it
 *   wisp lifts: a faint shimmer where a wisp could carry someone up
 *   climbs: a vine-and-rope ladder hanging down the cliff face
 *   digs: a cracked, mossy ring in the ground
 *   bridges: two posts on each bank with a sagging rope between (the bridge-to-be)
 *   treasures: a golden acorn turning in the air above the path (gone once collected)
 */
export class LinkProps {
  readonly group = new Group();
  private motes: GlowParticles;
  private columns: { a: Vector3; b: Vector3; strong: boolean }[] = [];
  private life: Float32Array;
  private treasures: { m: Object3D; k: number; base: Vector3 }[] = [];

  constructor(private level: PathLevel) {
    const stone = new MeshStandardNodeMaterial({ roughness: 0.85 });
    stone.colorNode = color("#9a978f");
    const rune = new MeshStandardNodeMaterial({ roughness: 0.8 });
    rune.colorNode = color("#8d8a84");
    const band = sin(positionLocal.y.mul(12).add(sin(positionLocal.x.mul(8)))).mul(0.5).add(0.5).pow(6);
    rune.emissiveNode = aurora(time.mul(0.6) as never).mul(band.mul(2).add(0.08));
    const wood = new MeshStandardNodeMaterial({ roughness: 0.9 });
    wood.colorNode = color("#6e4b31");
    const rope = new MeshStandardNodeMaterial({ roughness: 1 });
    rope.colorNode = color("#c9b38a");
    const vine = new MeshStandardNodeMaterial({ roughness: 0.9 });
    vine.colorNode = color("#4f7d3a");

    level.edges.forEach((E) => {
      const a = wv(E.pts[0]!), b = wv(E.pts[E.pts.length - 1]!);
      switch (E.kind) {
        case "lift": {
          const col = this.column(a, b, !!E.stone);
          this.group.add(col);
          this.columns.push({ a, b, strong: !!E.stone });
          if (E.stone) {
            const r = new Mesh(new DodecahedronGeometry(0.4, 0), rune);
            r.scale.set(0.8, 1.9, 0.7);
            const side = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
            r.position.copy(a).addScaledVector(new Vector3(-side.z, 0, side.x), 0.9).setY(a.y + 0.6);
            r.rotation.y = Math.atan2(side.x, side.z);
            const glow = new PointLight("#bda9ff", 2.2, 6, 1.6);
            glow.position.copy(a).setY(a.y + 1.4);
            this.group.add(r, glow);
          }
          break;
        }
        case "climb": {
          // Two ropes down the face with rungs, and vines curling round them.
          const pts = E.pts.map((p) => wv(p));
          for (const off of [-0.28, 0.28]) {
            const dir = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
            const side = new Vector3(-dir.z, 0, dir.x).multiplyScalar(off);
            const curve = new CatmullRomCurve3(pts.map((p) => p.clone().add(side).addScaledVector(dir, 0.15)));
            this.group.add(new Mesh(new TubeGeometry(curve, 40, 0.035, 5), rope));
            const vc = new CatmullRomCurve3(pts.map((p, k) => p.clone().add(side).addScaledVector(dir, 0.1 + Math.sin(k) * 0.05)));
            this.group.add(new Mesh(new TubeGeometry(vc, 40, 0.05, 5), vine));
          }
          for (let t = 0.15; t < 0.9; t += 0.08) {
            const p = wv(edgePoint(E, Math.trunc(edgeLen(E) * t)));
            const rung = new Mesh(new CylinderGeometry(0.03, 0.03, 0.6, 5), wood);
            const dir = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
            rung.rotation.set(0, Math.atan2(dir.x, dir.z) + Math.PI / 2, Math.PI / 2);
            rung.position.copy(p).addScaledVector(dir, 0.15);
            this.group.add(rung);
          }
          break;
        }
        case "dig": {
          const ring = new Mesh(new RingGeometry(0.55, 1.05, 18, 1), this.crackMat());
          ring.rotation.x = -Math.PI / 2;
          ring.position.copy(a).setY(a.y + 0.04);
          this.group.add(ring);
          break;
        }
        case "bridge": {
          // Posts on each bank and a sagging rope: a bridge could go here.
          const dir = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
          const side = new Vector3(-dir.z, 0, dir.x);
          for (const end of [a, b]) for (const s of [-0.75, 0.75]) {
            const post = new Mesh(new CylinderGeometry(0.06, 0.08, 0.9, 6), wood);
            post.position.copy(end).addScaledVector(side, s).setY(end.y + 0.45);
            this.group.add(post);
          }
          for (const s of [-0.75, 0.75]) {
            const p0 = a.clone().addScaledVector(side, s).setY(a.y + 0.85), p1 = b.clone().addScaledVector(side, s).setY(b.y + 0.85);
            const mid = p0.clone().lerp(p1, 0.5).setY(Math.min(p0.y, p1.y) - 0.5);
            this.group.add(new Mesh(new TubeGeometry(new CatmullRomCurve3([p0, mid, p1]), 16, 0.025, 4), rope));
          }
          break;
        }
      }
    });
    // Treasures: golden acorns hovering over the path.
    const gold = new MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0.6 });
    gold.colorNode = color("#e8b64a");
    gold.emissiveNode = color("#b8701a").mul(sin(time.mul(3)).mul(0.2).add(0.5));
    (level.collectibles ?? []).forEach((c, k) => {
      const p = wv(edgePoint(level.edges[c.edge]!, c.s)).add(new Vector3(0, 1.1, 0));
      const m = new Group();
      const nut = new Mesh(new OctahedronGeometry(0.22, 1), gold);
      nut.scale.set(1, 1.3, 1);
      const cap = new Mesh(new CylinderGeometry(0.2, 0.24, 0.12, 10), wood);
      cap.position.y = 0.24;
      m.add(nut, cap);
      m.position.copy(p);
      const l = new PointLight("#ffcf7a", 1.5, 4, 1.6);
      m.add(l);
      this.group.add(m);
      this.treasures.push({ m, k, base: p });
    });
    this.motes = new GlowParticles(Math.max(1, this.columns.length) * 40, true);
    this.life = new Float32Array(this.motes.count).map(() => Math.random());
    this.group.add(this.motes.mesh);
  }

  private column(a: Vector3, b: Vector3, strong: boolean) {
    const h = b.y - a.y + 1.2;
    const g = new CylinderGeometry(0.75, 0.9, h, 24, 1, true);
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    const v = uv().y;
    const flow = sin(v.mul(18).sub(time.mul(2.2))).mul(0.5).add(0.5);
    m.colorNode = mix(color("#a88cff"), color("#7fe6d8"), v);
    m.opacityNode = float(strong ? 0.22 : 0.08).mul(float(1).sub(v).mul(0.6).add(0.4)).mul(flow.mul(0.6).add(0.4));
    const mesh = new Mesh(g, m);
    mesh.position.copy(a.clone().lerp(b, 0.5)).setY(a.y + h / 2 - 0.3);
    return mesh;
  }

  private crackMat() {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    const p = uv().sub(0.5);
    const cracks = sin(p.x.mul(40).add(sin(p.y.mul(23)).mul(2))).mul(sin(p.y.mul(37).add(p.x.mul(9)))).abs().oneMinus().pow(8);
    m.colorNode = mix(color("#5a4230"), color("#2e2118"), cracks);
    m.opacityNode = cracks.mul(0.8).add(0.25);
    return m;
  }

  update(dt: number, t: number, sim: PathSim) {
    const P = this.motes.pos, C = this.motes.col, n = this.columns.length;
    for (let i = 0; i < this.motes.count && n; i++) {
      const c = this.columns[i % n]!;
      this.life[i] = (this.life[i]! + dt * (c.strong ? 0.3 : 0.18)) % 1;
      const l = this.life[i]!, ang = i * 2.39 + t * 0.6;
      const r = 0.25 + ((i * 0.37) % 0.6);
      const x = c.a.x + (c.b.x - c.a.x) * l + Math.cos(ang) * r, z = c.a.z + (c.b.z - c.a.z) * l + Math.sin(ang) * r;
      P.set([x, c.a.y + (c.b.y - c.a.y + 1) * l, z, 0.05], i * 4);
      C.set([0.7, 0.8, 1, Math.sin(l * Math.PI) * (c.strong ? 0.8 : 0.35)], i * 4);
    }
    this.motes.commit();
    for (const tr of this.treasures) {
      const gone = sim.taken[tr.k] === 1;
      tr.m.visible = !gone;
      tr.m.rotation.y = t * 1.4;
      tr.m.position.y = tr.base.y + Math.sin(t * 2 + tr.k) * 0.08;
    }
  }
}
