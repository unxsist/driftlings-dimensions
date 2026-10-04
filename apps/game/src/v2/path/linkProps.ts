import {
  AdditiveBlending, CylinderGeometry, DodecahedronGeometry, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, OctahedronGeometry, Raycaster, RingGeometry, TubeGeometry, CatmullRomCurve3, Vector3, type Object3D,
} from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { color, float, mix, positionLocal, positionWorld, sin, time, uniform, uv } from "three/tsl";
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, SphereGeometry } from "three/webgpu";
import { LState, edgeLen, edgePoint, type PathLevel, type PathSim } from "@driftlings/pathsim";
import { loadKit, partNow } from "../world/kits";
import { GlowParticles } from "../world/particles";
import { aurora } from "../world/portals";
import { settings } from "../ui/settings";
import { Glimmer } from "./glimmer";
import { LightProps } from "./lightProps";
import { Runes } from "./runes";
import { Updrafts } from "./updrafts";
import { Tides } from "./tides";
import type { Ground } from "./spots";
import type { AirPaths } from "./airPaths";

const Q = 1024;
type UNum = import("three/webgpu").UniformNode<"float", number>;
const wv = (p: [number, number, number]) => new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);

/**
 * What the links look like before (and after) anyone uses them, so a level reads at a glance:
 *   float-stone lifts: a rune stone with a soft column of light and motes drifting up it
 *   wisp lifts: a faint shimmer where a wisp could carry someone up
 *   climbs: a vine-and-rope ladder hanging down the cliff face
 *   digs: a cracked, mossy ring in the ground
 *   bridges: two posts on each bank with a sagging rope between (the bridge-to-be)
 *   treasures: a golden acorn turning in the air above the path (gone once collected)
 *   spirit bridges: faint glass shimmering over the gap until a lantern lights them, then solid
 *   bounce mushrooms: a springy glowing cap at the foot of the ledge, squashing as it throws
 *   mine carts: rails along the ride; each rider gets a cart under it
 *   gusts: ribbons of wind blowing across the gap
 *   crumbling paths: a rickety plank bridge with a felt knot on its post for each crossing left;
 *     planks loosen as it's used and tumble into the gap when it falls away
 *   gates: a wooden garden gate that swings open while its switch stone (glowing) is held
 *   powered lifts: the column is faint until its light point is lit, then strong
 * and, in their own modules, light and crystal doors (lightProps), teleport runes (runes) and
 * updrafts (updrafts), with the sparkles they share (glimmer).
 */
export class LinkProps {
  readonly group = new Group();
  private motes: GlowParticles;
  private columns: { a: Vector3; b: Vector3; strong: boolean; e: number; power: UNum | null }[] = [];
  /** Sparkles and the clock the mechanics' shimmer runs on. */
  readonly glimmer = new Glimmer();
  readonly light: LightProps;
  readonly runes: Runes;
  readonly updrafts: Updrafts;
  /** Coral Cove: lagoons and the tide over the sandbars. */
  readonly tides: Tides;
  private life: Float32Array;
  private treasures: { m: Object3D; k: number; base: Vector3 }[] = [];
  private spirits: { e: number; lit: UNum }[] = [];
  private bouncers: { e: number; m: Object3D; squash: number }[] = [];
  private carts: Object3D[] = [];
  private cartSrc: Object3D | null = null;
  private crumbles: { e: number; planks: { m: Mesh; y: number; tilt: number }[]; knots: Mesh[]; fall: number; ropes: Mesh[] }[] = [];
  private gateProps: { e: number; leaf: Group; base: number; swing: number; glow: UNum }[] = [];

  /** `air`: the drawn lines of the links that leave the ground (ropes and columns follow them). */
  constructor(private level: PathLevel, ground: Ground = () => NaN, air: AirPaths | null = null) {
    this.light = new LightProps(level, this.glimmer, ground);
    this.runes = new Runes(level, this.glimmer, ground);
    this.updrafts = new Updrafts(level, this.glimmer, ground, air);
    this.tides = new Tides(level, ground);
    this.group.add(this.light.group, this.runes.group, this.updrafts.group, this.tides.group, this.glimmer.fx.mesh);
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
          // A lift with a light point is strong while that's lit (and faint, for wisps, while not).
          const power = E.power !== undefined ? uniform(0) : null;
          // The column stands where the riders go up (path/airPaths.ts), or halfway across.
          const line = air?.line(this.level.edges.indexOf(E));
          const mid = line ? line[Math.round(line.length * 0.45)]! : a.clone().lerp(b, 0.5);
          const col = this.column(a, b, !!E.stone, power, mid);
          this.group.add(col);
          this.columns.push({ a, b, strong: !!E.stone, e: this.level.edges.indexOf(E), power });
          if (E.stone) {
            const r = new Mesh(new DodecahedronGeometry(0.4, 0), rune);
            r.scale.set(0.8, 1.9, 0.7);
            const side = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
            r.position.copy(a).addScaledVector(new Vector3(-side.z, 0, side.x), 0.9).setY(a.y + 0.6);
            r.rotation.y = Math.atan2(side.x, side.z);
            this.swaps.push({ kit: "cloud", part: "rune_stone", stand: r, at: r.position.clone().setY(a.y + 1.3), rot: r.rotation.y, float: true });
            this.swaps.push({ kit: "cloud", part: "rune_pedestal", stand: null, at: a.clone().setY(a.y - 0.02), rot: 0, float: false });
            const glow = new LocalLight("#bda9ff", 2.2, 6, 1.6);
            glow.position.copy(a).setY(a.y + 1.4);
            this.group.add(r, glow);
          }
          break;
        }
        case "climb": {
          // Two ropes down the face with rungs, and vines curling round them: along the line the
          // climbers are drawn on (path/airPaths.ts), which hugs the real face.
          const e = this.level.edges.indexOf(E);
          const line = air?.line(e) ?? E.pts.map((p) => wv(p));
          // Only where it climbs: from the foot of the face, up it, and draped a little over the lip.
          let k0 = line.findIndex((p) => p.y > a.y + 0.08), k1 = line.findIndex((p) => p.y > b.y - 0.05);
          if (k0 < 0) k0 = 0;
          if (k1 < 0) k1 = line.length - 1;
          const pts = line.slice(Math.max(0, k0 - 2), Math.min(line.length, k1 + 5));
          const rise = line.slice(k0, Math.max(k0 + 1, k1));
          for (const off of [-0.28, 0.28]) {
            const dir = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
            const side = new Vector3(-dir.z, 0, dir.x).multiplyScalar(off);
            const curve = new CatmullRomCurve3(pts.map((p) => p.clone().add(side).addScaledVector(dir, 0.15)));
            this.group.add(new Mesh(new TubeGeometry(curve, 40, 0.035, 5), rope));
            const vc = new CatmullRomCurve3(pts.map((p, k) => p.clone().add(side).addScaledVector(dir, 0.1 + Math.sin(k) * 0.05)));
            this.group.add(new Mesh(new TubeGeometry(vc, 40, 0.05, 5), vine));
          }
          for (let t = 0.1; t < 0.95; t += 0.1) {
            const p = air?.has(e) ? rise[Math.round(t * (rise.length - 1))]!.clone() : wv(edgePoint(E, Math.trunc(edgeLen(E) * (0.15 + t * 0.7))));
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
        case "spirit": {
          // Spirit glass: a ribbon over the gap, faint until a lantern wakes it.
          const lit = uniform(0);
          const glass = this.ribbon(E.pts.map((p) => wv(p)), 1.5, this.spiritMat(lit));
          // Walked on (scripts/clip-audit.mjs measures feet against what's marked so).
          glass.userData.deck = true;
          this.group.add(glass);
          for (const end of [a, b]) {
            const lamp = new Mesh(new CylinderGeometry(0.08, 0.12, 1.2, 6), stone);
            lamp.position.copy(end).setY(end.y + 0.6);
            const side = new Vector3(b.x - a.x, 0, b.z - a.z).normalize();
            this.swaps.push({ kit: "mushroom", part: "spirit_post", stand: lamp, at: end.clone().addScaledVector(new Vector3(-side.z, 0, side.x), 0.95), rot: 0, float: false });
            const orb = new Mesh(new SphereGeometry(0.14, 12, 8), this.glowMat("#9fe8ff", lit));
            orb.position.copy(end).setY(end.y + 1.3);
            this.group.add(lamp, orb);
          }
          this.spirits.push({ e: this.level.edges.indexOf(E), lit });
          break;
        }
        case "bounce": {
          // A squat springy mushroom where the throw begins.
          const m = new Group();
          const stem = new Mesh(new CylinderGeometry(0.28, 0.4, 0.7, 12), this.flat("#efe3cf"));
          stem.position.y = 0.35;
          const cap = new Mesh(new SphereGeometry(0.95, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), this.glowCap());
          cap.scale.y = 0.55;
          cap.position.y = 0.62;
          m.add(stem, cap);
          m.position.copy(a);
          this.group.add(m);
          this.bouncers.push({ e: this.level.edges.indexOf(E), m, squash: 0 });
          this.swaps.push({ kit: "mushroom", part: "bounce_mushroom", stand: m, at: a.clone(), rot: 0, float: false, into: m });
          break;
        }
        case "cart": {
          // Iron rails on wooden sleepers along the ride.
          const pts = E.pts.map((p) => wv(p));
          const iron = this.flat("#7c7f86", 0.5, 0.6);
          for (const off of [-0.34, 0.34]) {
            const rail = pts.map((p, k) => {
              const q = pts[Math.min(pts.length - 1, k + 1)]!, r = pts[Math.max(0, k - 1)]!;
              const d = new Vector3(q.x - r.x, 0, q.z - r.z).normalize();
              return p.clone().add(new Vector3(-d.z, 0, d.x).multiplyScalar(off)).setY(p.y + 0.08);
            });
            this.group.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(rail), Math.max(8, pts.length * 2), 0.04, 5), iron));
          }
          const len = edgeLen(E) / Q;
          for (let d = 0.3; d < len; d += 0.6) {
            const p = wv(edgePoint(E, Math.trunc(d * Q))), q = wv(edgePoint(E, Math.trunc(Math.min(len, d + 0.2) * Q)));
            const sl = new Mesh(new BoxGeometry(1.0, 0.07, 0.18), wood);
            sl.position.copy(p).setY(p.y + 0.03);
            sl.rotation.y = Math.atan2(q.x - p.x, q.z - p.z) + Math.PI / 2;
            this.group.add(sl);
          }
          break;
        }
        case "gust": {
          // Wind: pale ribbons streaming across the gap.
          const pts = E.pts.map((p) => wv(p));
          for (let k = 0; k < 5; k++) {
            const dy = -0.3 + k * 0.35, side = (k - 2) * 0.35;
            const curve = new CatmullRomCurve3(pts.map((p, j) => {
              const q = pts[Math.min(pts.length - 1, j + 1)]!, r = pts[Math.max(0, j - 1)]!;
              const d = new Vector3(q.x - r.x, 0, q.z - r.z).normalize();
              return p.clone().add(new Vector3(-d.z, 0, d.x).multiplyScalar(side + Math.sin(j * 1.3 + k) * 0.15)).setY(p.y + dy + 0.6);
            }));
            this.group.add(new Mesh(new TubeGeometry(curve, 48, 0.055, 5), this.windMat(k)));
          }
          break;
        }
        case "crumble": {
          // A rickety plank bridge; knots on the near post count the crossings left.
          const k = this.level.edges.indexOf(E), len = edgeLen(E) / Q;
          const dir = new Vector3(b.x - a.x, 0, b.z - a.z).normalize(), side = new Vector3(-dir.z, 0, dir.x);
          const planks: { m: Mesh; y: number; tilt: number }[] = [];
          const old = this.flat("#8a6a4a", 0.95);
          for (let d = 0.25, n = 0; d < len - 0.1; d += 0.42, n++) {
            const p = wv(edgePoint(E, Math.trunc(d * Q)));
            const m = new Mesh(new BoxGeometry(1.25 + (n % 3) * 0.08, 0.08, 0.32), old);
            m.position.copy(p).setY(p.y - 0.03);
            // Across the way, between the ropes (its length runs side to side), a touch askew.
            m.rotation.y = Math.atan2(dir.x, dir.z) + ((n * 37) % 7 - 3) * 0.02;
            m.userData.deck = true;
            this.group.add(m);
            planks.push({ m, y: m.position.y, tilt: ((n * 53) % 9 - 4) * 0.03 });
          }
          const ropes: Mesh[] = [];
          for (const sd of [-0.7, 0.7]) {
            const p0 = a.clone().addScaledVector(side, sd).setY(a.y + 0.75), p1 = b.clone().addScaledVector(side, sd).setY(b.y + 0.75);
            const mid = p0.clone().lerp(p1, 0.5).setY(Math.min(p0.y, p1.y) - 0.25);
            const r = new Mesh(new TubeGeometry(new CatmullRomCurve3([p0, mid, p1]), 16, 0.022, 4), rope);
            this.group.add(r);
            ropes.push(r);
          }
          const knots: Mesh[] = [];
          const felt = this.flat("#d9573f", 0.95);
          for (const end of [a, b]) for (const sd of [-0.7, 0.7]) {
            const post = new Mesh(new CylinderGeometry(0.06, 0.08, 0.95, 6), wood);
            post.position.copy(end).addScaledVector(side, sd).setY(end.y + 0.47);
            this.group.add(post);
          }
          const holds = E.crossings ?? 3;
          for (let n = 0; n < holds; n++) {
            const kn = new Mesh(new SphereGeometry(0.11, 10, 8), felt);
            kn.position.copy(a).addScaledVector(side, -0.7).addScaledVector(dir, -0.1).setY(a.y + 0.22 + n * 0.21);
            this.group.add(kn);
            knots.push(kn);
          }
          this.crumbles.push({ e: k, planks, knots, fall: 0, ropes });
          break;
        }
        case "gate": {
          // A garden gate at the near end, hinged on its left post; the switch stone glows when held.
          const k = this.level.edges.indexOf(E);
          const dir = new Vector3(b.x - a.x, 0, b.z - a.z).normalize(), side = new Vector3(-dir.z, 0, dir.x);
          const at = wv(edgePoint(E, Math.min(Math.trunc(edgeLen(E) / 2), Math.trunc(0.9 * Q))));
          const W = 1.5;
          for (const sd of [-W / 2, W / 2]) {
            const post = new Mesh(new CylinderGeometry(0.09, 0.11, 1.3, 6), wood);
            post.position.copy(at).addScaledVector(side, sd).setY(at.y + 0.65);
            this.group.add(post);
          }
          const leaf = new Group();
          leaf.position.copy(at).addScaledVector(side, -W / 2).setY(at.y);
          leaf.rotation.y = Math.atan2(side.x, side.z) - Math.PI / 2;
          const honey = this.flat("#c08a4e", 0.85);
          for (const y of [0.3, 0.8]) {
            const rail = new Mesh(new BoxGeometry(W - 0.12, 0.1, 0.06), honey);
            rail.position.set((W - 0.12) / 2 + 0.06, y, 0);
            leaf.add(rail);
          }
          for (let n = 0; n < 4; n++) {
            const slat = new Mesh(new BoxGeometry(0.1, 0.85, 0.05), honey);
            slat.position.set(0.2 + n * ((W - 0.4) / 3), 0.55, 0.02);
            leaf.add(slat);
          }
          this.group.add(leaf);
          const glow = uniform(0);
          const pad = E.pad !== undefined ? this.level.nodes[E.pad] : undefined;
          if (pad) {
            const pp = wv(pad.pos);
            const plate = new Mesh(new CylinderGeometry(0.55, 0.62, 0.12, 20), this.flat("#a29c90", 0.8));
            plate.position.copy(pp).setY(pp.y + 0.03);
            const runeM = new MeshBasicNodeMaterial();
            runeM.colorNode = color("#9fe0ff").mul(glow.mul(2.2).add(0.35));
            const runeMesh = new Mesh(new RingGeometry(0.22, 0.34, 6), runeM);
            runeMesh.rotation.x = -Math.PI / 2;
            runeMesh.position.copy(pp).setY(pp.y + 0.1);
            this.group.add(plate, runeMesh);
          }
          this.gateProps.push({ e: k, leaf, base: leaf.rotation.y, swing: 0, glow });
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
      const l = new LocalLight("#ffcf7a", 1.5, 4, 1.6);
      m.add(l);
      this.group.add(m);
      this.treasures.push({ m, k, base: p });
    });
    this.motes = new GlowParticles(Math.max(1, this.columns.length) * 40, true);
    this.life = new Float32Array(this.motes.count).map(() => Math.random());
    this.group.add(this.motes.mesh);
  }

  private deckRay = new Raycaster();
  private deckFrom = new Vector3();
  private deckDown = new Vector3(0, -1, 0);
  /** The top of a crumbling bridge's board under (x, z) near height y (null: none there). */
  deckTop(x: number, y: number, z: number): number | null {
    if (!this.crumbles.length) return null;
    this.deckRay.set(this.deckFrom.set(x, y + 0.45, z), this.deckDown);
    this.deckRay.far = 0.9;
    let top: number | null = null;
    for (const c of this.crumbles) {
      if (c.fall > 0) continue;
      for (const p of c.planks) {
        if (Math.abs(p.m.position.x - x) > 1 || Math.abs(p.m.position.z - z) > 1) continue;
        const hit = this.deckRay.intersectObject(p.m, false)[0];
        if (hit && (top === null || hit.point.y > top)) top = hit.point.y;
      }
    }
    return top;
  }

  private makeCart(): Object3D {
    const kit = partNow(this.crystalKit, "mine_cart");
    if (kit) {
      kit.rotation.y = Math.PI / 2;
      const g = new Group();
      g.add(kit);
      return g;
    }
    const g = new Group();
    const body = new Mesh(new BoxGeometry(0.8, 0.5, 1.1), this.flat("#8a5a36"));
    body.position.y = 0.4;
    const trim = new Mesh(new BoxGeometry(0.86, 0.08, 1.16), this.flat("#6d7078", 0.5, 0.6));
    trim.position.y = 0.66;
    g.add(body, trim);
    for (const x of [-0.42, 0.42]) for (const z of [-0.35, 0.35]) {
      const w = new Mesh(new CylinderGeometry(0.16, 0.16, 0.08, 10), this.flat("#4b4d52", 0.5, 0.7));
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.16, z);
      g.add(w);
    }
    return g;
  }

  private crystalKit: Map<string, Object3D> | undefined;
  /** Placeholders that the Blender kits' parts replace once loaded. */
  private swaps: { kit: "cloud" | "mushroom"; part: string; stand: Object3D | null; at: Vector3; rot: number; float: boolean; into?: Group }[] = [];
  private floaters: { o: Object3D; y: number; k: number }[] = [];
  /** Swap in the Blender kits' parts when they've loaded. */
  async loadKits() {
    await Promise.all([this.light.loadKits(), this.runes.loadKits(), this.updrafts.loadKits(), this.tides.loadKits()]);
    this.crystalKit = await loadKit("crystal");
    for (const s of this.swaps) {
      const kit = await loadKit(s.kit);
      const o = partNow(kit, s.part);
      if (!o) continue;
      if (s.into) {
        // Keep the group (it squashes on bounces); swap its contents.
        s.into.clear();
        s.into.add(o);
        continue;
      }
      if (s.stand) s.stand.visible = false;
      o.position.copy(s.at);
      o.rotation.y = s.rot;
      this.group.add(o);
      if (s.float) this.floaters.push({ o, y: s.at.y, k: this.floaters.length });
    }
  }

  private column(a: Vector3, b: Vector3, strong: boolean, power: UNum | null = null, at = a.clone().lerp(b, 0.5)) {
    const h = b.y - a.y + 1.2;
    const g = new CylinderGeometry(0.75, 0.9, h, 24, 1, true);
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    const v = uv().y;
    const flow = sin(v.mul(18).sub(time.mul(2.2))).mul(0.5).add(0.5);
    m.colorNode = mix(color("#a88cff"), color("#7fe6d8"), v);
    m.opacityNode = (power ? mix(float(0.08), float(0.24), power) : float(strong ? 0.22 : 0.08)).mul(float(1).sub(v).mul(0.6).add(0.4)).mul(flow.mul(0.6).add(0.4));
    const mesh = new Mesh(g, m);
    mesh.position.copy(at).setY(a.y + h / 2 - 0.3);
    return mesh;
  }

  private flat(hex: string, rough = 0.85, metal = 0) {
    const m = new MeshStandardNodeMaterial({ roughness: rough, metalness: metal });
    m.colorNode = color(hex);
    return m;
  }

  private glowMat(hex: string, lit: UNum) {
    const m = new MeshBasicNodeMaterial();
    m.colorNode = color(hex).mul(lit.mul(2.5).add(0.6));
    return m;
  }

  private glowCap() {
    const m = new MeshStandardNodeMaterial({ roughness: 0.6 });
    m.colorNode = color("#35c7b6");
    const spots = sin(positionLocal.x.mul(9)).mul(sin(positionLocal.z.mul(9))).mul(0.5).add(0.5).pow(8);
    m.emissiveNode = mix(color("#1c8f86"), color("#e6fff9"), spots).mul(sin(time.mul(2)).mul(0.25).add(1.1));
    return m;
  }

  private spiritMat(lit: UNum) {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    const v = uv();
    // Soft flowing light inside the glass, bright rims, a few drifting sparkles.
    const flowA = sin(v.x.mul(6).sub(time.mul(0.8)).add(sin(v.y.mul(5).add(time.mul(0.6))).mul(1.5))).mul(0.5).add(0.5);
    const sparkle = sin(v.x.mul(53).add(time.mul(2))).mul(sin(v.y.mul(37).sub(time.mul(1.3)))).mul(0.5).add(0.5).pow(24);
    const edge = v.y.sub(0.5).abs().mul(2).pow(4);
    m.colorNode = mix(color("#6fcfff"), color("#effaff"), flowA.mul(0.4).add(edge.mul(0.8)).add(sparkle));
    m.opacityNode = mix(float(0.06).add(edge.mul(0.12)).add(sparkle.mul(0.3)), float(0.34).add(flowA.mul(0.16)).add(edge.mul(0.35)).add(sparkle), lit);
    return m;
  }

  private windMat(k: number) {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    const u = uv().x;
    const dash = sin(u.mul(14).sub(time.mul(3.2 + k * 0.4)).add(k)).mul(0.5).add(0.5).pow(3);
    m.colorNode = color("#dff1ff").mul(1.6);
    m.opacityNode = dash.mul(0.75).add(0.08).mul(sin(u.mul(Math.PI)));
    return m;
  }

  /** A flat ribbon of `width` following a line of points (for spirit bridges). */
  private ribbon(pts: Vector3[], width: number, mat: MeshBasicNodeMaterial) {
    const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
    let run = 0;
    pts.forEach((p, k) => {
      const q = pts[Math.min(pts.length - 1, k + 1)]!, r = pts[Math.max(0, k - 1)]!;
      const d = new Vector3(q.x - r.x, 0, q.z - r.z).normalize();
      const side = new Vector3(-d.z, 0, d.x).multiplyScalar(width / 2);
      if (k) run += p.distanceTo(pts[k - 1]!);
      pos.push(p.x + side.x, p.y + 0.02, p.z + side.z, p.x - side.x, p.y + 0.02, p.z - side.z);
      uvs.push(run / 4, 0, run / 4, 1);
      if (k) idx.push((k - 1) * 2, k * 2, (k - 1) * 2 + 1, (k - 1) * 2 + 1, k * 2, k * 2 + 1);
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new Mesh(g, mat);
  }

  /** A bounce mushroom squashes as it throws someone (called on the sim's bounce events). */
  bounced(e: number) {
    const b = this.bouncers.find((x) => x.e === e);
    if (b) b.squash = 1;
  }

  private crackMat() {
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    const p = uv().sub(0.5);
    const cracks = sin(p.x.mul(40).add(sin(p.y.mul(23)).mul(2))).mul(sin(p.y.mul(37).add(p.x.mul(9)))).abs().oneMinus().pow(8);
    m.colorNode = mix(color("#5a4230"), color("#2e2118"), cracks);
    m.opacityNode = cracks.mul(0.8).add(0.25);
    return m;
  }

  update(dt: number, t: number, sim: PathSim, posOf?: (i: number) => Vector3 | null) {
    const still = settings().access.reduceMotion;
    this.glimmer.still = still;
    this.glimmer.update(dt);
    this.light.update(dt, sim, still);
    this.runes.update(dt, sim, still, (p) => this.light.endOf(p));
    this.updrafts.update(dt, still);
    this.tides.update(dt, sim, posOf);
    for (const c of this.columns) {
      if (!c.power) continue;
      const want = sim.powered(sim.level.edges[c.e]!.power) ? 1 : 0;
      c.power.value += (want - (c.power.value as number)) * Math.min(1, dt * 2.5);
      c.strong = (c.power.value as number) > 0.5;
    }
    for (const f of this.floaters) {
      f.o.position.y = f.y + Math.sin(t * 1.3 + f.k) * 0.15;
      f.o.rotation.y += dt * 0.5;
    }
    for (const sp of this.spirits) {
      const want = sim.open[sp.e] ? 1 : 0;
      sp.lit.value += (want - (sp.lit.value as number)) * Math.min(1, dt * 2);
    }
    // Crumbling paths: a knot gone per crossing, planks loosening, then the lot tumbles away.
    for (const c of this.crumbles) {
      const used = sim.used[c.e]!, fallen = used === 255;
      c.knots.forEach((kn, n) => (kn.visible = !fallen && n < c.knots.length - used));
      if (fallen) c.fall += dt;
      c.planks.forEach((p, n) => {
        const loose = fallen ? 1 : Math.min(1, used / Math.max(1, c.knots.length));
        const f = Math.max(0, c.fall - n * 0.06);
        p.m.position.y = p.y - f * f * 9;
        p.m.rotation.z = p.tilt * loose * 3 + f * (n % 2 ? 2.5 : -2.5) + (loose > 0 ? Math.sin(t * 6 + n) * 0.015 * loose : 0);
        p.m.visible = f < 2.5;
      });
      for (const r of c.ropes) r.visible = c.fall < 0.4;
    }
    // Gates swing toward open while their switch is held.
    for (const g of this.gateProps) {
      const want = sim.open[g.e] ? 1 : 0;
      g.swing += (want - g.swing) * Math.min(1, dt * 4);
      g.leaf.rotation.y = g.base - g.swing * 1.75;
      g.glow.value = g.swing;
    }
    for (const b of this.bouncers) {
      b.squash *= Math.exp(-dt * 6);
      const s = Math.sin(t * 20) * b.squash * 0.25;
      b.m.scale.set(1 + s, 1 - s * 1.4, 1 + s);
    }
    // Carts: one under each rider.
    if (posOf) {
      let n = 0;
      for (let i = 0; i < sim.stats.spawned; i++) {
        if (sim.lem.state[i] !== LState.RIDE) continue;
        const p = posOf(i);
        if (!p) continue;
        let c = this.carts[n];
        if (!c) {
          c = this.makeCart();
          this.carts.push(c);
          this.group.add(c);
        }
        const E = sim.level.edges[sim.lem.edge[i]!]!;
        const ahead = wv(edgePoint(E, sim.lem.s[i]! + sim.lem.dir[i]! * 300));
        c.visible = true;
        c.position.copy(p).setY(p.y - 0.05);
        c.rotation.y = Math.atan2(ahead.x - p.x, ahead.z - p.z);
        n++;
      }
      for (let k = n; k < this.carts.length; k++) this.carts[k]!.visible = false;
    }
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
