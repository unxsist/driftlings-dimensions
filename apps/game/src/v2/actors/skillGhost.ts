import {
  BoxGeometry, CatmullRomCurve3, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicNodeMaterial, Object3D, Quaternion, RingGeometry, SphereGeometry, TubeGeometry, Vector3,
} from "three/webgpu";
import { abs, float, fract, mix, time, uniform, uv, vec3 } from "three/tsl";
import type { BashForecast, BuildForecast, DigForecast } from "@lr/sim2";
import { fade } from "../gfx/tslUtil";

const Q = 1024;
const UP = new Vector3(0, 1, 0);

/**
 * A translucent "shape ghost" of what a skill will do: the dig shaft, the bash tunnel, the
 * builder's staircase, the blast radius. Stitched dashes crawl along it, like tacking thread
 * on felt, and it shows faintly through terrain so an underground shaft still reads.
 */
export class SkillGhost {
  readonly group = new Group();
  private tint = uniform(new Color("#6fa8d8"));
  private warn = uniform(new Color("#e0685a"));
  private stop = uniform(new Color("#efe6d8"));
  /** 0..1 fade for the whole ghost. */
  private alpha = uniform(0);
  private shown = 0;
  private target = 0;
  private parts: Object3D[] = [];
  private mat: MeshBasicNodeMaterial;
  private xray: MeshBasicNodeMaterial;
  private warnMat: MeshBasicNodeMaterial;
  private stopMat: MeshBasicNodeMaterial;
  private key = "";

  constructor() {
    // Stitched rings: dashed thread lines around the shape that crawl slowly, like tacking on felt.
    const stitches = (scale: number) => {
      const u = uv();
      const dash = fade(0.25, 0.15, abs(fract(u.x.mul(scale * 2).sub(time.mul(0.6))).sub(0.5)));
      const toLine = float(0.5).sub(abs(fract(u.y.mul(scale * 0.5)).sub(0.5)));
      return dash.mul(fade(0.07, 0.025, toLine));
    };
    const make = (col: typeof this.tint, base: number, lines: number, depthTest: boolean) => {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest, side: DoubleSide });
      const s = stitches(16);
      m.colorNode = mix(mix(col, vec3(1, 0.97, 0.9), 0.3), vec3(1, 0.98, 0.94), s.mul(0.6));
      m.opacityNode = float(base).add(s.mul(lines)).mul(this.alpha);
      return m;
    };
    this.mat = make(this.tint, 0.34, 0.5, true);
    this.xray = make(this.tint, 0.1, 0.25, false);
    this.warnMat = make(this.warn, 0.45, 0.45, false);
    this.stopMat = make(this.stop, 0.4, 0.4, false);
    this.group.renderOrder = 7;
  }

  setColor(hex: string) {
    this.tint.value.set(hex);
  }

  hide() {
    this.target = 0;
  }

  private rebuild(key: string, build: () => void) {
    this.target = 1;
    if (key === this.key) return;
    this.key = key;
    for (const p of this.parts) {
      this.group.remove(p);
      p.traverse((o) => (o as Mesh).geometry?.dispose());
    }
    this.parts = [];
    build();
  }

  /** Adds a mesh twice: once depth-tested, once faint and on top (x-ray through terrain). */
  private add(geo: Mesh["geometry"], at: (m: Object3D) => void, mat = this.mat) {
    for (const mm of mat === this.mat ? [this.mat, this.xray] : [mat]) {
      const m = new Mesh(geo, mm);
      m.renderOrder = 7;
      at(m);
      this.group.add(m);
      this.parts.push(m);
    }
  }

  dig(key: string, foot: Vector3, fc: DigForecast, splat: boolean) {
    this.rebuild(key, () => {
      const r = 0.42, depth = Math.max(0.1, fc.depth / Q);
      this.add(new CylinderGeometry(r, r * 0.9, depth, 28, 1, true), (m) => m.position.set(0, -depth / 2 + 0.02, 0));
      this.add(new RingGeometry(r, r + 0.06, 28), (m) => {
        m.rotation.x = -Math.PI / 2;
        m.position.y = 0.03;
      });
      if (fc.end === "stone") {
        this.add(new CircleGeometry(r * 0.95, 28), (m) => {
          m.rotation.x = -Math.PI / 2;
          m.position.y = -depth;
        }, this.stopMat);
      } else if (fc.end === "through") {
        const drop = fc.drop < 0 ? 8 : fc.drop / Q;
        this.add(new CylinderGeometry(0.03, 0.03, drop, 6), (m) => m.position.set(0, -depth - drop / 2, 0), splat ? this.warnMat : this.mat);
        this.add(new ConeGeometry(0.18, 0.3, 12), (m) => {
          m.rotation.x = Math.PI;
          m.position.y = -depth - drop + 0.15;
        }, splat ? this.warnMat : this.mat);
      }
    });
    this.group.position.copy(foot);
    this.group.quaternion.identity();
  }

  bash(key: string, fc: BashForecast) {
    this.rebuild(key, () => {
      const pts = fc.path.slice(fc.carveFrom).map((p) => new Vector3(p[0] / Q, p[1] / Q + 0.48, p[2] / Q));
      if (pts.length < 2) return;
      const curve = new CatmullRomCurve3(pts);
      this.add(new TubeGeometry(curve, Math.max(8, pts.length), 0.46, 20, false), () => {});
      const end = pts[pts.length - 1]!, dir = end.clone().sub(pts[pts.length - 2]!).normalize();
      if (fc.end === "stone") {
        this.add(new CircleGeometry(0.44, 24), (m) => {
          m.position.copy(end);
          m.lookAt(end.clone().add(dir));
        }, this.stopMat);
      }
    });
    this.group.position.set(0, 0, 0);
    this.group.quaternion.identity();
  }

  build(key: string, fc: BuildForecast, heading: number) {
    this.rebuild(key, () => {
      const n = fc.planks.length;
      if (!n) return;
      const yaw = (heading / 4096) * Math.PI * 2;
      const geo = new BoxGeometry(0.62, 0.08, 0.34);
      for (const mat of [this.mat, this.xray]) {
        const im = new InstancedMesh(geo, mat, n);
        const m4 = new Matrix4(), qq = new Quaternion().setFromAxisAngle(UP, yaw);
        fc.planks.forEach((p, k) => im.setMatrixAt(k, m4.compose(new Vector3(p[0] / Q, p[1] / Q - 0.04, p[2] / Q), qq, new Vector3(1, 1, 1))));
        im.renderOrder = 7;
        this.group.add(im);
        this.parts.push(im);
      }
      if (fc.end === "bonk") {
        const last = fc.planks[n - 1]!;
        this.add(new SphereGeometry(0.12, 12, 8), (m) => m.position.set(last[0] / Q, last[1] / Q + 0.75, last[2] / Q), this.warnMat);
      }
    });
    this.group.position.set(0, 0, 0);
    this.group.quaternion.identity();
  }

  /** Round area around the lemming: blast radius, blocker footprint. */
  area(key: string, foot: Vector3, radius: number, dome: boolean) {
    this.rebuild(key, () => {
      if (dome) this.add(new SphereGeometry(radius, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), (m) => (m.position.y = -radius * 0.2));
      this.add(new RingGeometry(radius - 0.05, radius + 0.03, 48), (m) => {
        m.rotation.x = -Math.PI / 2;
        m.position.y = 0.04;
      });
    });
    this.group.position.copy(foot);
    this.group.quaternion.identity();
  }

  /** A ground arrow pointing along `yaw` (signpost direction, climber/floater cues). */
  arrow(key: string, foot: Vector3, yaw: number, up = false) {
    this.rebuild(key, () => {
      const len = up ? 1.6 : 1.5, y = up ? 0 : 0.35;
      this.add(new CylinderGeometry(0.08, 0.08, len, 10), (m) => {
        if (up) m.position.set(0, 0.5 + len / 2, 0.35);
        else {
          m.rotation.x = Math.PI / 2;
          m.position.set(0, y, len / 2 + 0.3);
        }
      });
      this.add(new ConeGeometry(0.26, 0.45, 16), (m) => {
        if (up) m.position.set(0, 0.5 + len + 0.2, 0.35);
        else {
          m.rotation.x = Math.PI / 2;
          m.position.set(0, y, len + 0.5);
        }
      });
    });
    this.group.position.copy(foot);
    this.group.quaternion.setFromAxisAngle(UP, yaw);
  }

  update(dt: number) {
    this.shown += (this.target - this.shown) * Math.min(1, dt * 12);
    this.alpha.value = this.shown;
    this.group.visible = this.shown > 0.01;
    if (this.shown < 0.01 && this.target === 0) this.key = "";
  }
}

