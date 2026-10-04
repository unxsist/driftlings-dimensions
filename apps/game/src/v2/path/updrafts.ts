import { AdditiveBlending, CatmullRomCurve3, Group, Mesh, MeshBasicNodeMaterial, TubeGeometry, Vector3 } from "three/webgpu";
import { color, float, positionWorld, sin, uv } from "three/tsl";
import type { PathLevel } from "@driftlings/pathsim";
import { loadKit, partNow } from "../world/kits";
import { GlowParticles } from "../world/particles";
import { settings } from "../ui/settings";
import type { Glimmer } from "./glimmer";
import { besidePath, wv, type Ground } from "./spots";
import type { AirPaths } from "./airPaths";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Where the wind leaves the vent, above its pivot (`vent_hub`). */
const VENT_HUB = 0.24;
const RIBBONS = 5;

interface Draft { pts: Vector3[]; foot: Vector3; post: Vector3; yaw: number }

/**
 * Updrafts (Cloud Sea): a round wind vent in the ground at the foot, with pale ribbons of wind
 * spiralling up from it along the way the kite-bearers ride, motes rising in it, and a kite post
 * with its streamers beside the top, so the way up reads from afar. The wind runs on the
 * mechanics' clock, so it stands still with reduced motion.
 */
export class Updrafts {
  readonly group = new Group();
  private drafts: Draft[] = [];
  private motes: GlowParticles;
  private life: Float32Array;
  private perDraft: number;

  constructor(level: PathLevel, private glimmer: Glimmer, ground: Ground, air: AirPaths | null = null) {
    const mat = this.windMat();
    for (const E of level.edges) {
      if (E.kind !== "updraft") continue;
      // Along the line the riders are drawn on (path/airPaths.ts: up the column, then over).
      const line = air?.line(level.edges.indexOf(E));
      const all = line ? line.filter((_, k) => k % 3 === 0 || k === line.length - 1) : E.pts.map((p) => wv(p)), a = all[0]!;
      // The vent sits where the wind leaves the path (a step out from the node, which may hold
      // a lift's pedestal too), and the wind rises from there.
      let k0 = all.findIndex((p) => Math.hypot(p.x - a.x, p.z - a.z) >= 0.9);
      if (k0 < 0 || all[k0]!.y - a.y > 1.5) k0 = 0;
      const pts = all.slice(k0);
      const top = pts[pts.length - 1]!;
      const foot = pts[0]!.clone().setY(a.y);
      // Sharing its foot with a lift (whose pedestal stands on the node): the vent steps aside.
      const shared = level.edges.some((o) => o !== E && o.kind === "lift" && (o.a === E.a || o.b === E.a));
      if (shared && k0 === 0) {
        const d = new Vector3(top.x - a.x, 0, top.z - a.z);
        if (d.lengthSq() < 0.01) d.set(1, 0, 0);
        foot.addScaledVector(d.normalize(), 1.35);
      }
      pts[0] = foot.clone();
      const post = besidePath(level, E.b, ground, 1.25);
      this.drafts.push({ pts, foot, post, yaw: Math.atan2(top.x - post.x, top.z - post.z) });
      // Spiralling ribbons, wider as they rise, from the vent to a little over the top.
      const path = new CatmullRomCurve3([...pts, top.clone().setY(top.y + 1.2)]);
      const n = 48;
      for (let k = 0; k < RIBBONS; k++) {
        const ring: Vector3[] = [];
        for (let j = 0; j <= n; j++) {
          const u = j / n, c = path.getPointAt(u);
          const ang = (k / RIBBONS) * Math.PI * 2 + u * Math.PI * 2.4;
          const r = 0.42 + u * 0.38 + Math.sin(u * 9 + k) * 0.05;
          ring.push(new Vector3(c.x + Math.cos(ang) * r, c.y + VENT_HUB + Math.sin(u * 7 + k * 2) * 0.05, c.z + Math.sin(ang) * r));
        }
        const tube = new Mesh(new TubeGeometry(new CatmullRomCurve3(ring), 96, 0.03 + (k % 2) * 0.012, 4), mat);
        tube.castShadow = false;
        tube.renderOrder = 3;
        this.group.add(tube);
      }
    }
    // Motes rising in each draft (fewer on the low preset).
    this.perDraft = settings().graphics.preset === "low" ? 10 : 26;
    this.motes = new GlowParticles(Math.max(1, this.drafts.length * this.perDraft));
    this.life = new Float32Array(this.motes.count).map(() => Math.random());
    this.group.add(this.motes.mesh);
  }

  /** Pale wind: dashes running up each ribbon, fading in at the vent and out at the top. */
  private windMat() {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    const u: N = uv().x;
    const offset: N = sin(positionWorld.x.mul(1.7).add(positionWorld.z.mul(1.3))).mul(2);
    const dash: N = sin(u.mul(26).sub(this.glimmer.flow.mul(4.2)).add(offset)).mul(0.5).add(0.5).pow(3);
    m.colorNode = color("#e9f6ff").mul(1.7);
    m.opacityNode = dash.mul(0.7).add(0.1).mul(sin(u.mul(Math.PI)).pow(0.7)).mul(float(0.85));
    return m;
  }

  async loadKits() {
    const kit = await loadKit("cloud");
    for (const d of this.drafts) {
      const vent = partNow(kit, "updraft_vent");
      if (vent) {
        vent.position.copy(d.foot).setY(d.foot.y - 0.03);
        this.group.add(vent);
      }
      const post = partNow(kit, "kite_post");
      if (post) {
        post.position.copy(d.post);
        // Its streamers fly out away from the edge.
        post.rotation.y = d.yaw + Math.PI / 2;
        this.group.add(post);
      }
    }
  }

  update(dt: number, still: boolean) {
    const P = this.motes.pos, C = this.motes.col;
    for (let i = 0; i < this.motes.count && this.drafts.length; i++) {
      const d = this.drafts[Math.floor(i / this.perDraft)]!, pts = d.pts;
      if (!still) this.life[i] = (this.life[i]! + dt * 0.32) % 1;
      const l = this.life[i]!, f = l * (pts.length - 1), j = Math.floor(f), t = f - j;
      const a = pts[j]!, b = pts[Math.min(pts.length - 1, j + 1)]!;
      const ang = i * 2.39 + l * 7, r = 0.15 + ((i * 0.37) % 0.55);
      P.set([a.x + (b.x - a.x) * t + Math.cos(ang) * r, a.y + (b.y - a.y) * t + VENT_HUB + l * 0.8, a.z + (b.z - a.z) * t + Math.sin(ang) * r, 0.05], i * 4);
      C.set([1.6, 1.9, 2.2, Math.sin(l * Math.PI) * 0.6], i * 4);
    }
    this.motes.commit();
  }
}
