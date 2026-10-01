import {
  AdditiveBlending, CircleGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, RingGeometry,
  SphereGeometry, Vector3, type Object3D,
} from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { atan, color, float, length, mix, mx_noise_float, normalView, positionLocal, sin, time, uniform, uv, vec3 } from "three/tsl";
import { fade } from "../gfx/tslUtil";
import { GlowParticles } from "./particles";
import { placeTree, swayTrees, type Tree } from "./props";

type N = ReturnType<typeof float>;

/** Aurora hues for magic: teal → violet → gold, drifting with `phase`. */
export function aurora(phase: N) {
  return mix(mix(color("#46e3d3"), color("#a57bff"), sin(phase).mul(0.5).add(0.5)), color("#ffd27a"), sin(phase.mul(0.63).add(2)).mul(0.5).add(0.5).mul(0.5));
}

/** A swirling vortex disc: spiral arms turning inward in shifting aurora colours, a bright eye. */
function vortexMaterial(speed: number, warm = false) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
  const p = uv().sub(0.5).mul(2);
  const r = length(p), a = atan(p.y, p.x);
  const spin = uniform(speed);
  const arms = sin(a.mul(3).add(r.mul(10)).sub(time.mul(spin))).mul(0.5).add(0.5);
  const fine = sin(a.mul(7).sub(r.mul(18)).add(time.mul(spin.mul(1.7)))).mul(0.5).add(0.5);
  const wisps = mx_noise_float(vec3(p.mul(3), time.mul(0.4))).mul(0.5).add(0.5);
  const body = arms.mul(0.55).add(fine.mul(0.25)).add(wisps.mul(0.3)).mul(fade(1, 0.45, r));
  const eye = fade(0.42, 0.0, r);
  const hue = warm ? mix(color("#ff9a4a"), color("#ffe7a8"), arms) : aurora(a.add(r.mul(4)).add(time.mul(0.5)) as N);
  m.colorNode = mix(hue, vec3(1, 0.97, 0.9), eye);
  m.opacityNode = body.add(eye).mul(fade(1, 0.8, r));
  return { m, spin };
}

/** A thin glowing ring with dashes of light running round it. */
export function ringMaterial(speed: number, dashes: number) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
  const p = uv().sub(0.5);
  const a = atan(p.y, p.x);
  const dash = sin(a.mul(dashes).add(time.mul(speed))).mul(0.5).add(0.5);
  m.colorNode = aurora(a.mul(2).add(time.mul(0.7)) as N).mul(1.3);
  m.opacityNode = dash.pow(2).mul(0.9).add(0.12);
  return m;
}

/**
 * The entrance: a magic whirl hanging in the sky — nested rings of aurora light spinning
 * against each other round a spiral vortex, sparkles orbiting inward. It turns to face the
 * camera, tipped toward the ground. Driftlings drop out of its eye in bubbles.
 */
export class MagicWhirl {
  readonly group = new Group();
  private face = new Group();
  private rings: Mesh[] = [];
  private vortex: ReturnType<typeof vortexMaterial>;
  private motes: GlowParticles;
  private moteA: Float32Array;
  private kick = 0;

  constructor(pos: Vector3) {
    this.vortex = vortexMaterial(2.5);
    // A deep indigo well behind the light, so the aurora reads even against a bright sky.
    const well = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    const wr = length(uv().sub(0.5).mul(2));
    well.colorNode = mix(color("#1b1245"), color("#3d2a8a"), wr);
    well.opacityNode = fade(1, 0.7, wr).mul(0.85);
    const back = new Mesh(new CircleGeometry(1.5, 64), well);
    back.renderOrder = 4;
    back.position.z = -0.02;
    const disc = new Mesh(new CircleGeometry(1.45, 64), this.vortex.m);
    disc.renderOrder = 5;
    this.face.add(back, disc);
    for (const [r0, r1, sp, n] of [[1.55, 1.68, 1.4, 18], [1.8, 1.86, -0.9, 30], [2.05, 2.09, 0.6, 12]] as const) {
      const ring = new Mesh(new RingGeometry(r0, r1, 96), ringMaterial(sp * 3, n));
      ring.renderOrder = 5;
      ring.userData.speed = sp;
      this.rings.push(ring);
      this.face.add(ring);
    }
    // Sparkles spiralling inward toward the eye.
    this.motes = new GlowParticles(90, true);
    this.moteA = new Float32Array(90).map(() => Math.random());
    this.face.add(this.motes.mesh);
    const glow = new LocalLight("#d6c2ff", 3, 8, 1.6);
    glow.position.y = -0.6;
    this.group.add(this.face, glow);
    this.group.position.copy(pos);
    this.group.scale.setScalar(1.1);
  }

  /** A driftling just dropped out: the whirl flares and spins up for a moment. */
  spawn() {
    this.kick = 1;
  }

  /** `eye`: the camera position — the whirl turns to show its face, tipped down toward the ground. */
  update(t: number, dt: number, eye?: Vector3) {
    if (eye) {
      const yaw = Math.atan2(eye.x - this.group.position.x, eye.z - this.group.position.z);
      this.face.rotation.set(-0.55, yaw, 0, "YXZ");
    }
    this.kick *= Math.exp(-dt * 2.5);
    this.vortex.spin.value = 2.5 + this.kick * 6;
    for (const r of this.rings) r.rotation.z += dt * (r.userData.speed as number) * (1 + this.kick * 2);
    const P = this.motes.pos, C = this.motes.col;
    for (let i = 0; i < this.motes.count; i++) {
      this.moteA[i] = (this.moteA[i]! + dt * (0.25 + this.kick * 0.5)) % 1;
      const k = this.moteA[i]!, r = 2.1 * (1 - k), ang = i * 2.4 + k * 9 + t * 0.4;
      P.set([Math.cos(ang) * r, Math.sin(ang) * r, 0.05, 0.05 + (1 - k) * 0.05], i * 4);
      C.set([0.7 + 0.3 * Math.sin(i), 0.8, 1, Math.sin(k * Math.PI) * 0.9], i * 4);
    }
    this.motes.commit();
  }
}

/**
 * The exit: an old lantern tree. A warm glowing hollow at its foot draws the driftlings in;
 * paper lanterns hang in its crown and fireflies circle it. Every arrival makes it glow.
 */
export class LanternTree {
  readonly group = new Group();
  /** Where driftlings vanish into (the heart of the hollow). */
  readonly hub = new Vector3();
  private tree: Tree;
  private hollow: ReturnType<typeof vortexMaterial>;
  private lanterns: { m: Mesh; base: Vector3; ph: number }[] = [];
  private bright = uniform(1.1);
  private flies: GlowParticles;
  private crown = new Vector3();
  private light: LocalLight;
  private cheerAmt = 0;

  constructor(treeSrc: Object3D, treeH: number, pos: Vector3, heading: number) {
    // The trunk stands just beyond the exit point, its hollow facing the way driftlings come.
    const yaw = (heading / 4096) * Math.PI * 2;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const H = 7.5;
    const trunk = pos.clone().addScaledVector(fwd, 1.25);
    this.tree = placeTree(treeSrc, trunk.clone().setY(pos.y - 0.2), H / treeH, yaw + 0.8, 11);
    this.group.add(this.tree.group);
    // The hollow: a dark arch with a warm swirl inside.
    const face = new Group();
    face.position.copy(pos).addScaledVector(fwd, 0.55).setY(pos.y + 0.75);
    face.rotation.y = yaw + Math.PI;
    const bark = new MeshStandardNodeMaterial({ roughness: 1, side: DoubleSide });
    bark.colorNode = color("#3a2618");
    const arch = new Mesh(new CircleGeometry(0.72, 40), bark);
    arch.scale.set(0.9, 1.25, 1);
    this.hollow = vortexMaterial(2, true);
    const glow = new Mesh(new CircleGeometry(0.62, 40), this.hollow.m);
    glow.scale.set(0.9, 1.25, 1);
    glow.position.z = 0.02;
    face.add(arch, glow);
    this.group.add(face);
    this.hub.copy(face.position).addScaledVector(fwd, 0.4);
    // Paper lanterns in the crown.
    const lanternMat = new MeshBasicNodeMaterial();
    lanternMat.colorNode = color("#ffc76a").mul(this.bright);
    this.crown.copy(trunk).setY(pos.y + 3.4);
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4, r = 1.6 + (k % 3) * 0.55;
      const base = new Vector3(trunk.x + Math.cos(a) * r, pos.y + 3.2 + (k % 4) * 0.45, trunk.z + Math.sin(a) * r);
      const m = new Mesh(new SphereGeometry(0.16, 12, 10), lanternMat);
      m.scale.set(1, 1.3, 1);
      const string = new Mesh(new CylinderGeometry(0.006, 0.006, 0.5, 4), bark);
      string.position.y = 0.4;
      m.add(string);
      this.lanterns.push({ m, base, ph: k * 1.3 });
      this.group.add(m);
    }
    // Fireflies circling the crown.
    this.flies = new GlowParticles(60, true);
    this.group.add(this.flies.mesh);
    this.light = new LocalLight("#ffbf72", 4, 9, 1.5);
    this.light.position.copy(face.position).addScaledVector(fwd, -0.3);
    this.group.add(this.light);
  }

  /** Someone made it home: the hollow flares, the lanterns brighten. */
  cheer(strength = 1) {
    this.cheerAmt = Math.min(3, this.cheerAmt + strength);
  }

  update(dt: number, t: number) {
    this.cheerAmt *= Math.exp(-dt * 1.5);
    this.hollow.spin.value = 2 + this.cheerAmt * 3;
    this.bright.value = 1.1 + this.cheerAmt * 0.8;
    this.light.intensity = 3.5 + this.cheerAmt * 3;
    swayTrees([this.tree], t, 1);
    for (const l of this.lanterns) {
      l.m.position.copy(l.base).add(new Vector3(Math.sin(t * 0.9 + l.ph) * 0.06, Math.sin(t * 1.3 + l.ph) * 0.04, 0));
      l.m.rotation.z = Math.sin(t * 0.9 + l.ph) * 0.1;
    }
    const P = this.flies.pos, C = this.flies.col, c = this.crown;
    for (let i = 0; i < this.flies.count; i++) {
      const a = t * (0.3 + (i % 5) * 0.05) + i * 1.7, r = 1.4 + (i % 7) * 0.4;
      P.set([c.x + Math.cos(a) * r, c.y - 1.4 + Math.sin(t * 0.7 + i) * 1.4, c.z + Math.sin(a) * r, 0.05], i * 4);
      C.set([1, 0.85, 0.45, 0.4 + 0.6 * Math.abs(Math.sin(t * 2 + i))], i * 4);
    }
    this.flies.commit();
  }
}

/** Iridescent soap-bubble material for driftlings drifting down from the sky portal. */
export function bubbleMaterial() {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
  const n = positionLocal.normalize();
  // Fake thin-film: hue bands that drift over the surface, strongest at the rim.
  const film = sin(n.y.mul(9).add(n.x.mul(5)).add(time.mul(1.4)));
  const rim = float(1).sub(normalView.z.abs()).pow(1.5);
  m.colorNode = mix(vec3(0.6, 0.85, 1.0), vec3(1.0, 0.7, 0.95), film.mul(0.5).add(0.5)).add(vec3(0.3));
  m.opacityNode = rim.mul(0.55).add(0.06);
  return m;
}
