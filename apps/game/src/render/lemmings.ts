import {
  BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial,
  Quaternion, Sprite, SpriteMaterial, Vector3, type Material,
} from "three";
import { DIR_VEC, Dir, FLAG_CLIMBER, FLAG_FLOATER, LState, SIGNPOST, type Simulation } from "@lr/sim";
import { LEMMING_COLORS, makePartGeometries, type PartGeometries } from "./lemmingParts";

const MAX = 256;
/** Lemmings are drawn a little larger than one voxel so they read clearly from the diorama camera. */
export const LEM_SCALE = 1.3;
const GRAVITY_COLORS = ["#ff9f8a", "#ff9f8a", "#9fe0ff", "#9fe0ff", "#c6f59a", "#c6f59a"];

class Part {
  readonly mesh: InstancedMesh;
  n = 0;
  constructor(geo: BufferGeometry, mat: Material, parent: Group, shadow = true) {
    this.mesh = new InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = shadow;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    parent.add(this.mesh);
  }
  begin() {
    this.n = 0;
  }
  add(m: Matrix4, c?: Color) {
    if (this.n >= MAX) return;
    this.mesh.setMatrixAt(this.n, m);
    if (c) this.mesh.setColorAt(this.n, c);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Per-lemming presentation state that the deterministic sim doesn't care about. */
interface Vis {
  q: Quaternion;
  squash: number;
  squashV: number;
  react: number;
  reactKind: number;
  blinkAt: number;
  seed: number;
  pos: Vector3;
  shown: boolean;
}

function digitTexture(d: number): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff8ec";
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = "#e0685a";
  g.stroke();
  g.fillStyle = "#e0685a";
  g.font = "bold 36px Fraunces, Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(d), 32, 35);
  const t = new CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export class LemmingView {
  readonly group = new Group();
  readonly geo: PartGeometries;
  private body: Part;
  private belly: Part;
  private hair: Part;
  private eyes: Part;
  private footL: Part;
  private footR: Part;
  private hat: Part;
  private umbrella: Part;
  private closed: Part;
  private stop: Part;
  private arrow: Part;
  private bag: Part;
  private lantern: Part;
  private halo: Part;
  private cosmetic: Part | null = null;
  private vipCrown: Part;
  private hover: InstancedMesh;
  private vis: Vis[] = [];
  private digits: SpriteMaterial[] = [];
  private fuseSprites: Sprite[] = [];
  viewPhase = 0;
  hovered = -1;
  selected = -1;

  private tmpM = new Matrix4();
  private base = new Matrix4();
  private part = new Matrix4();
  private c = new Color();
  private bodyColor = new Color(LEMMING_COLORS.body);
  private ghostColor = new Color(LEMMING_COLORS.ghostBody);
  private red = new Color("#ff6b5a");
  private white = new Color("#ffffff");
  private gold = new Color("#f2c35b");

  constructor(hat: string | null = null, ghost = false) {
    this.geo = makePartGeometries();
    const std = (c: string, r = 0.55, extra: Partial<MeshStandardMaterial> = {}) => Object.assign(new MeshStandardMaterial({ color: c, roughness: r }), extra);
    const g = this.group;
    this.body = new Part(this.geo.body, std("#ffffff", 0.4, { emissive: new Color("#2c3f7a"), emissiveIntensity: 0.55 }), g);
    this.belly = new Part(this.geo.belly, std(LEMMING_COLORS.belly, 0.6), g, false);
    this.hair = new Part(this.geo.hair, std(LEMMING_COLORS.hair, 0.5, { emissive: new Color("#2f6a1e"), emissiveIntensity: 0.5 }), g);
    this.eyes = new Part(this.geo.eyes, std(LEMMING_COLORS.eyes, 0.15), g, false);
    this.footL = new Part(this.geo.foot, std(LEMMING_COLORS.feet, 0.6), g);
    this.footR = new Part(this.geo.foot, std(LEMMING_COLORS.feet, 0.6), g);
    this.hat = new Part(this.geo.hat, std("#ffd35a", 0.35), g);
    this.umbrella = new Part(this.geo.umbrella, std("#ff8fa3", 0.6, { side: 2 }), g);
    this.closed = new Part(this.geo.closed, std("#ff8fa3", 0.6), g, false);
    this.stop = new Part(this.geo.stop, std("#ef6a5b", 0.5), g);
    this.arrow = new Part(this.geo.arrow, std("#d7a86e", 0.7), g);
    this.bag = new Part(this.geo.bag, std("#c98b6a", 0.8), g, false);
    this.lantern = new Part(this.geo.lantern, new MeshBasicMaterial({ color: "#d9c8ff" }), g, false);
    this.halo = new Part(this.geo.halo, new MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85 }), g, false);
    this.vipCrown = new Part(this.geo.hats.crown!, new MeshStandardMaterial({ color: "#ffd35a", roughness: 0.25, metalness: 0.7, emissive: "#8a5a10", emissiveIntensity: 0.4 }), g);
    this.setHat(hat);
    if (ghost) {
      // Racing ghost: every part becomes a pale, translucent wisp.
      this.group.traverse((o) => {
        if (o instanceof InstancedMesh) {
          const m = o.material as MeshStandardMaterial;
          m.transparent = true;
          m.opacity = 0.45;
          if ("emissive" in m) { m.emissive.set("#b8b0ff"); m.emissiveIntensity = 0.6; }
          m.depthWrite = false;
          o.castShadow = false;
        }
      });
      this.bodyColor.set("#e8e4ff");
    }
    this.hover = new InstancedMesh(this.geo.halo, new MeshBasicMaterial({ color: "#fff7d6", transparent: true, opacity: 0.95, depthTest: false }), 2);
    this.hover.renderOrder = 10;
    this.hover.frustumCulled = false;
    this.hover.count = 0;
    g.add(this.hover);
    for (let d = 1; d <= 5; d++) this.digits.push(new SpriteMaterial({ map: digitTexture(d), depthTest: false, transparent: true }));
  }

  setHat(hat: string | null) {
    if (this.cosmetic) {
      this.group.remove(this.cosmetic.mesh);
      this.cosmetic = null;
    }
    const geo = hat ? this.geo.hats[hat] : undefined;
    if (!geo) return;
    const colors: Record<string, string> = { party: "#ffb3c7", crown: "#ffd35a", flower: "#fff0a8", topHat: "#3a3448", beanie: "#ff9a7a" };
    this.cosmetic = new Part(geo, new MeshStandardMaterial({ color: colors[hat!] ?? "#ffffff", roughness: hat === "crown" ? 0.25 : 0.6, metalness: hat === "crown" ? 0.6 : 0 }), this.group);
  }

  private ensure(i: number) {
    while (this.vis.length <= i) {
      const k = this.vis.length;
      this.vis.push({ q: new Quaternion(), squash: 0, squashV: 0, react: -99, reactKind: 0, blinkAt: 2 + ((k * 7919) % 50) / 10, seed: (k * 2654435761) % 1000 / 1000, pos: new Vector3(), shown: false });
    }
  }

  /** Called by the diorama when sim events happen. */
  onLand(i: number, height: number) {
    this.ensure(i);
    this.vis[i]!.squashV -= 2.5 + height * 0.8;
  }

  react(near: Vector3, radius: number, kind: 1 | 2, now: number) {
    for (let i = 0; i < this.vis.length; i++) {
      const v = this.vis[i]!;
      if (v.shown && v.pos.distanceTo(near) < radius) {
        v.react = now + ((i * 37) % 10) * 0.03;
        v.reactKind = kind;
      }
    }
  }

  worldPos(i: number): Vector3 | null {
    const v = this.vis[i];
    return v && v.shown ? v.pos : null;
  }

  /** Interpolated feet position of lemming i at fractional render tick. */
  static feet(sim: Simulation, i: number, rt: number, out: Vector3): Vector3 {
    const L = sim.lem;
    const period = Math.max(1, L.period[i]!);
    const t = Math.min(1, Math.max(0, (rt - (L.moveTick[i]! + 1)) / period));
    const e = t * t * (3 - 2 * t);
    const gv = DIR_VEC[L.gravity[i]!]!;
    out.set(
      L.px[i]! + (L.x[i]! - L.px[i]!) * e + 0.5 + gv[0] * 0.5,
      L.py[i]! + (L.y[i]! - L.py[i]!) * e + 0.5 + gv[1] * 0.5,
      L.pz[i]! + (L.z[i]! - L.pz[i]!) * e + 0.5 + gv[2] * 0.5,
    );
    // Little hop when stepping up or down a block while walking.
    const dUp = (L.x[i]! - L.px[i]!) * -gv[0] + (L.y[i]! - L.py[i]!) * -gv[1] + (L.z[i]! - L.pz[i]!) * -gv[2];
    const moved = L.x[i] !== L.px[i] || L.y[i] !== L.py[i] || L.z[i] !== L.pz[i];
    if (moved && L.state[i] === LState.WALK && t < 1) {
      const hop = Math.sin(t * Math.PI) * (dUp !== 0 ? 0.28 : 0.0);
      out.x -= gv[0] * hop;
      out.y -= gv[1] * hop;
      out.z -= gv[2] * hop;
    }
    return out;
  }

  update(sim: Simulation, rt: number, now: number, dt: number, camera: { position: Vector3 }) {
    const L = sim.lem;
    const parts = [this.body, this.belly, this.hair, this.eyes, this.footL, this.footR, this.hat, this.umbrella, this.closed, this.stop, this.arrow, this.bag, this.lantern, this.halo, this.vipCrown];
    if (this.cosmetic) parts.push(this.cosmetic);
    for (const p of parts) p.begin();
    let fuseN = 0;
    let hoverN = 0;
    const up = new Vector3(), fwd = new Vector3(), right = new Vector3(), feet = new Vector3();
    const targetQ = new Quaternion();
    const basis = new Matrix4();
    const scl = new Vector3();
    const tq = new Quaternion();
    const zero = new Vector3();
    const k = 1 - Math.exp(-dt * 14);
    const worldGravity = sim.worldGravity >= 0 ? sim.worldGravity : Dir.NY;

    for (let i = 0; i < sim.stats.spawned; i++) {
      this.ensure(i);
      const v = this.vis[i]!;
      const s = L.state[i]! as LState;
      if (s === LState.DEAD || s === LState.SAVED) {
        v.shown = false;
        continue;
      }
      LemmingView.feet(sim, i, rt, feet);
      const gv = DIR_VEC[L.gravity[i]!]!;
      const fv = DIR_VEC[L.facing[i]!]!;
      up.set(-gv[0], -gv[1], -gv[2]);
      fwd.set(fv[0], fv[1], fv[2]);
      right.crossVectors(up, fwd);
      basis.makeBasis(right, up, fwd);
      targetQ.setFromRotationMatrix(basis);
      if (!v.shown) v.q.copy(targetQ);
      else v.q.slerp(targetQ, k);
      v.shown = true;
      v.pos.copy(feet).addScaledVector(up, 0.3);

      // Spring-driven squash & stretch.
      v.squashV += (-v.squash * 90 - v.squashV * 9) * dt;
      v.squash += v.squashV * dt;
      const seed = v.seed;
      const tt = now + seed * 10;
      let sy = 1 + Math.max(-0.35, Math.min(0.3, v.squash * 0.12));
      let lean = 0, wob = 0, lift = 0, footSwing = 0, grow = 1;
      const floater = (L.flags[i]! & FLAG_FLOATER) !== 0;
      const period = Math.max(1, L.period[i]!);

      switch (s) {
        case LState.WALK: {
          const ph = ((rt - L.moveTick[i]!) / period) * Math.PI;
          lift = Math.abs(Math.sin(ph)) * 0.045;
          footSwing = Math.sin(ph) * 0.07;
          lean = 0.08;
          break;
        }
        case LState.FALL:
          if (floater && L.fall[i]! >= 2) {
            wob = Math.sin(tt * 3) * 0.18;
          } else {
            sy *= 1.08;
            wob = Math.sin(tt * 22) * 0.16;
          }
          break;
        case LState.CLIMB:
          lean = -0.35;
          footSwing = Math.sin(tt * 10) * 0.05;
          lift = Math.abs(Math.sin(tt * 10)) * 0.03;
          break;
        case LState.BLOCK:
          footSwing = Math.max(0, Math.sin(tt * 5)) * 0.03;
          sy *= 1 + Math.max(0, Math.sin(tt * 0.7) - 0.9) * 0.8;
          break;
        case LState.BUILD: {
          const p = 1 - L.timer[i]! / 22;
          lift = Math.max(0, Math.sin(p * Math.PI * 2)) * 0.06;
          lean = 0.2;
          break;
        }
        case LState.DIG: {
          const p = tt * 9;
          sy *= 1 - Math.max(0, Math.sin(p)) * 0.12;
          lean = 0.45;
          break;
        }
        case LState.BASH:
          lean = 0.25 + Math.max(0, Math.sin(tt * 10)) * 0.3;
          break;
        case LState.SHRUG:
          wob = Math.sin(tt * 8) * 0.2;
          break;
        case LState.EXITING: {
          const p = 1 - L.timer[i]! / 24;
          grow = Math.max(0.001, 1 - p);
          lift = Math.sin(p * Math.PI) * 0.35;
          break;
        }
      }

      // Crowd reactions: gasp (hop back) or cheer (hop + stretch).
      const since = now - v.react;
      if (since >= 0 && since < 0.5) {
        const h = Math.sin((since / 0.5) * Math.PI);
        lift += h * (v.reactKind === 2 ? 0.22 : 0.12);
        sy *= 1 + h * 0.12;
      }

      const sx = (1 / Math.sqrt(sy)) * grow * LEM_SCALE;
      sy *= grow * LEM_SCALE;
      scl.set(sx, sy, sx);
      tq.copy(v.q);
      if (lean || wob) {
        const lq = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean);
        const wq = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), wob);
        tq.multiply(lq).multiply(wq);
      }
      if (s === LState.EXITING) tq.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (1 - grow) * Math.PI * 3));
      const pos = feet.clone().addScaledVector(up, lift);
      if (s === LState.CLIMB) pos.addScaledVector(fwd, 0.22);
      this.base.compose(pos, tq, scl);

      const inOther = L.phase[i]! !== this.viewPhase;
      const vip = sim.isVip(i);
      let bc = inOther ? this.ghostColor : vip ? this.gold : this.bodyColor;
      const fuse = L.fuse[i]!;
      if (fuse >= 0) {
        const flash = fuse < 120 ? (Math.sin(now * (fuse < 60 ? 30 : 16)) > 0 ? 0.55 : 0) : 0;
        bc = this.c.copy(bc).lerp(this.red, flash);
      }
      this.body.add(this.base, bc);
      this.belly.add(this.base);
      this.hair.add(this.base);

      // Blink: squash eyes for ~120 ms every few seconds.
      if (now > v.blinkAt + 0.12) v.blinkAt = now + 2 + ((seed * 997 + now) % 3.5);
      const blink = now > v.blinkAt && now < v.blinkAt + 0.12;
      const sleepy = s === LState.BLOCK && Math.sin(tt * 0.7) > 0.9;
      if (blink || sleepy) {
        this.part.makeTranslation(0, 0.43, 0).multiply(new Matrix4().makeScale(1, 0.15, 1)).multiply(new Matrix4().makeTranslation(0, -0.43, 0));
        this.eyes.add(this.tmpM.multiplyMatrices(this.base, this.part));
      } else this.eyes.add(this.base);

      this.part.makeTranslation(-0.075, 0, footSwing);
      this.footL.add(this.tmpM.multiplyMatrices(this.base, this.part));
      this.part.makeTranslation(0.075, 0, -footSwing);
      this.footR.add(this.tmpM.multiplyMatrices(this.base, this.part));

      if (s === LState.DIG || s === LState.BASH) this.hat.add(this.base);
      if (s === LState.BUILD) this.bag.add(this.base);
      if (s === LState.BLOCK) (L.count[i] === SIGNPOST ? this.arrow : this.stop).add(this.base);
      if (floater) (s === LState.FALL && L.fall[i]! >= 2 ? this.umbrella : this.closed).add(this.base);
      if (L.flags[i]! & FLAG_CLIMBER && s !== LState.FALL) {
        this.part.makeScale(0.6, 0.6, 0.6).setPosition(0, 0.2, 0);
        this.halo.add(this.tmpM.multiplyMatrices(this.base, this.part), this.c.set("#ffd35a"));
      }
      if (L.phase[i] === 1) this.lantern.add(this.base);
      if (L.gravity[i] !== worldGravity) this.halo.add(this.base, this.c.set(GRAVITY_COLORS[L.gravity[i]!]!));
      if (vip && s !== LState.DIG && s !== LState.BASH) this.vipCrown.add(this.base);
      else if (this.cosmetic && s !== LState.DIG && s !== LState.BASH) this.cosmetic.add(this.base);

      if (fuse >= 0 && s !== LState.EXITING) {
        let sp = this.fuseSprites[fuseN];
        if (!sp) {
          sp = new Sprite(this.digits[0]);
          sp.renderOrder = 20;
          this.fuseSprites.push(sp);
          this.group.add(sp);
        }
        sp.visible = true;
        sp.material = this.digits[Math.min(4, Math.floor(fuse / 60))]!;
        sp.position.copy(feet).addScaledVector(up, 1.05);
        const pulse = 0.34 + Math.max(0, Math.sin(now * 8)) * 0.04;
        sp.scale.set(pulse, pulse, pulse);
        fuseN++;
      }

      if (i === this.hovered || i === this.selected) {
        const pulse = 1.25 + Math.sin(now * 6) * 0.08;
        this.tmpM.compose(feet.clone().addScaledVector(up, 0.03), v.q, scl.set(pulse, pulse, pulse));
        this.hover.setMatrixAt(hoverN, this.tmpM);
        this.hover.setColorAt(hoverN, i === this.hovered ? this.white : this.c.set("#ffd35a"));
        hoverN++;
      }
    }
    for (let k2 = fuseN; k2 < this.fuseSprites.length; k2++) this.fuseSprites[k2]!.visible = false;
    for (const p of parts) p.end();
    this.hover.count = hoverN;
    this.hover.instanceMatrix.needsUpdate = true;
    if (this.hover.instanceColor) this.hover.instanceColor.needsUpdate = true;
    void camera;
    void zero;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof InstancedMesh) o.dispose();
    });
  }
}
