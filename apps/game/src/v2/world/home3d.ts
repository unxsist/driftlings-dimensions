import {
  AdditiveBlending, BackSide, Color, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry, SphereGeometry, Vector3,
  type Material, type Object3D,
} from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { loadModel } from "../gfx/assets";
import { atan, attribute, color, float, length, mix, mx_noise_float, normalView, positionLocal, positionWorld, sin, texture, time, uniform, uv, vec3 } from "three/tsl";
import { cutawayOpacity } from "../gfx/cutaway";
import { cutOut, fade } from "../gfx/tslUtil";
import { GlowParticles } from "./particles";
import { aurora } from "./portals";

type UNum = import("three/webgpu").UniformNode<"float", number>;

type N = ReturnType<typeof float>;

function shadows(root: Object3D) {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
  });
}
const named = (root: Object3D, name: string) => {
  let out: Object3D | null = null;
  root.traverse((o) => {
    if (!out && o.name === name) out = o;
  });
  return out as Object3D | null;
};

/**
 * The entrance: a ring of carved standing stones on a mossy outcrop (Blender: portal.glb).
 * Runes glow in drifting aurora colours; inside the ring a soft orb of light turns slowly,
 * its swirl clearly visible, with a halo and motes orbiting it. It pulses as each driftling
 * steps out of it.
 */
export class StonePortal {
  readonly group = new Group();
  /** World position of the core (driftlings emerge here). */
  readonly core = new Vector3();
  private swirl = uniform(0);
  private pulse = uniform(0);
  private kick = 0;
  private motes: GlowParticles;
  private light: LocalLight;
  private coreLocal = new Vector3(0, 2.35, 0);

  static async load(): Promise<Object3D> {
    const g = await loadModel("/assets/portal.glb");
    shadows(g.scene);
    return g.scene;
  }

  /** `at`: the ground in front of the ring; `yaw`: the way the driftlings set off. */
  constructor(src: Object3D, at: Vector3, yaw: number) {
    const m = src.clone(true);
    m.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const name = (mesh.material as Material).name;
      if (name === "stone") mesh.material = stoneMaterial();
      if (name === "rune") mesh.material = runeMaterial();
    });
    const c = named(m, "core");
    if (c) this.coreLocal.copy(c.position);
    this.group.add(m);
    // The core: an inner light, a turning swirl shell, a soft halo.
    const inner = new Mesh(new SphereGeometry(0.5, 32, 20), coreMaterial(this.swirl, this.pulse, true));
    const shell = new Mesh(new SphereGeometry(0.95, 48, 32), coreMaterial(this.swirl, this.pulse, false));
    const halo = new Mesh(new PlaneGeometry(4.2, 4.2), haloMaterial(this.pulse));
    for (const o of [inner, shell, halo]) {
      o.position.copy(this.coreLocal);
      o.renderOrder = 6;
      this.group.add(o);
    }
    this.halo = halo;
    this.light = new LocalLight("#cbb8ff", 3, 9, 1.6);
    this.light.position.copy(this.coreLocal);
    this.group.add(this.light);
    this.motes = new GlowParticles(70, true);
    this.group.add(this.motes.mesh);
    this.group.position.copy(at);
    this.group.rotation.y = yaw;
    this.group.updateMatrixWorld(true);
    this.core.copy(this.coreLocal).applyMatrix4(this.group.matrixWorld);
  }
  private halo: Mesh;

  spawn() {
    this.kick = 1;
  }

  update(t: number, dt: number, eye?: Vector3) {
    this.kick *= Math.exp(-dt * 2.5);
    this.swirl.value = (this.swirl.value as number) + dt * (0.6 + this.kick * 2.4);
    this.pulse.value = this.kick;
    this.light.intensity = 3 + this.kick * 5 + Math.sin(t * 1.7) * 0.4;
    if (eye) this.halo.lookAt(eye);
    const P = this.motes.pos, C = this.motes.col, c = this.coreLocal;
    for (let i = 0; i < this.motes.count; i++) {
      const a = t * (0.35 + (i % 5) * 0.06) + i * 1.9, r = 1.05 + ((i * 0.37) % 0.5);
      const tilt = (i % 3) * 0.6;
      P.set([c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * Math.cos(tilt), c.z + Math.sin(a) * r * Math.sin(tilt) * 0.4, 0.045], i * 4);
      C.set([0.75 + 0.25 * Math.sin(i), 0.8, 1, 0.35 + 0.4 * Math.abs(Math.sin(t * 1.4 + i))], i * 4);
    }
    this.motes.commit();
  }
}

/** Weathered stone with moss on its tops (the model's vertex alpha marks the moss). */
function stoneMaterial() {
  const m = new MeshStandardNodeMaterial({ roughness: 0.92 });
  const vc = attribute("color", "vec4");
  const n = mx_noise_float(positionWorld.mul(2.2)).mul(0.5).add(0.5);
  const stone = mix(color("#9c968b"), color("#b9b2a5"), n);
  const moss = mix(color("#4f7a33"), color("#7aa64a"), mx_noise_float(positionWorld.mul(4)).mul(0.5).add(0.5));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  m.colorNode = mix(stone.mul((vc as any).rgb), moss, (vc as any).a.mul(0.9));
  return m;
}
function runeMaterial() {
  const m = new MeshBasicNodeMaterial();
  m.colorNode = aurora(time.mul(0.5).add(positionWorld.x.mul(0.8)) as N).mul(sin(time.mul(1.4).add(positionWorld.y.mul(3))).mul(0.25).add(1.1));
  return m;
}
/** The turning core: spiral bands that visibly rotate, brighter toward the middle. */
function coreMaterial(swirl: UNum, pulse: UNum, inner: boolean) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: inner ? DoubleSide : BackSide });
  const p = positionLocal.normalize();
  const lon = atan(p.x, p.z), lat = p.y;
  const band = sin(lon.mul(3).add(lat.mul(6)).sub(swirl.mul(inner ? 2.2 : 1.4))).mul(0.5).add(0.5);
  const fine = sin(lon.mul(7).sub(lat.mul(9)).add(swirl.mul(inner ? 3.1 : 2))).mul(0.5).add(0.5);
  const rim = float(1).sub(normalView.z.abs());
  const hue = aurora(lon.add(swirl.mul(0.7)) as N);
  if (inner) {
    // Coloured bands turning round a small warm heart, so the rotation reads through the bloom.
    m.colorNode = hue.mul(band.mul(0.9).add(0.25)).add(vec3(1, 0.93, 0.8).mul(fine.mul(0.25))).mul(float(0.75).add(pulse.mul(0.7)));
    m.opacityNode = float(0.55).add(band.mul(0.4));
  } else {
    m.colorNode = hue.mul(band.mul(0.7).add(fine.mul(0.3)).add(0.2));
    m.opacityNode = rim.pow(1.5).mul(0.55).add(band.mul(0.22)).mul(float(0.8).add(pulse.mul(0.6)));
  }
  return m;
}
function haloMaterial(pulse: UNum) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
  const d = length(uv().sub(0.5)).mul(2);
  m.colorNode = mix(color("#c9b8ff"), color("#ffe0a8"), fade(0.2, 0.9, d as N));
  m.opacityNode = fade(1, 0.3, d as N).mul(0.35).mul(float(1).add(pulse.mul(1.2)));
  return m;
}

/**
 * The exit: the lantern-tree home (Blender: home.glb) — a wide old trunk with a round door,
 * warm windows, a porch and a chimney, paper lanterns hanging all round its crown. Driftlings
 * walk up to the door and slip inside; every arrival makes the windows and lanterns glow.
 */
export class HomeTree {
  readonly group = new Group();
  /** Where driftlings go in (the door). */
  readonly hub = new Vector3();
  private glow = uniform(1);
  private cheerAmt = 0;
  private swayers: Object3D[] = [];
  private crown: Object3D[] = [];
  private smoke: GlowParticles;
  private smokeAt = new Vector3();
  private smokeLife: Float32Array;
  private lights: LocalLight[] = [];
  private flies: GlowParticles;

  static async load(): Promise<Object3D> {
    const g = await loadModel("/assets/home.glb");
    shadows(g.scene);
    return g.scene;
  }

  /** `door`: where the driftlings arrive (the door stands just behind it); `yaw`: the door faces this way. */
  constructor(src: Object3D, door: Vector3, yaw: number) {
    const m = src.clone(true);
    m.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as Material & { map?: import("three/webgpu").Texture; color?: Color };
      switch (mat.name) {
        case "canopy": mesh.material = canopyMaterial(mat.color!); this.crown.push(mesh); break;
        case "leaves": mesh.material = leavesMaterial(mat.map ?? null); this.crown.push(mesh); break;
        case "bark": mesh.material = barkMaterial(); break;
        case "window": mesh.material = warmGlass(this.glow); break;
        case "paper": mesh.material = paperMaterial(this.glow); this.swayers.push(mesh); break;
        case "string": this.swayers.push(mesh); break;
      }
    });
    this.group.add(m);
    const hubN = named(m, "hub"), smokeN = named(m, "smoke"), lampN = named(m, "porchLamp");
    // Put the door at the arrival point.
    const hubLocal = hubN ? hubN.position.clone() : new Vector3(0, 0.9, -1.5);
    this.group.rotation.y = yaw;
    this.group.position.copy(door).sub(hubLocal.clone().setY(0).applyAxisAngle(new Vector3(0, 1, 0), yaw));
    this.group.updateMatrixWorld(true);
    this.hub.copy(hubLocal).applyMatrix4(this.group.matrixWorld);
    if (smokeN) this.smokeAt.copy(smokeN.position);
    // Warm light spilling from the door and windows, and the porch lamp.
    const doorLight = new LocalLight("#ffb766", 4, 7, 1.5);
    doorLight.position.copy(hubLocal).add(new Vector3(0, 0.4, -0.3));
    this.group.add(doorLight);
    this.lights.push(doorLight);
    if (lampN) {
      const lamp = new Mesh(new SphereGeometry(0.13, 12, 10), paperMaterial(this.glow, false));
      lamp.scale.set(1, 1.3, 1);
      lamp.position.copy(lampN.position);
      const l = new LocalLight("#ffc27a", 2.2, 5, 1.6);
      l.position.copy(lampN.position);
      this.group.add(lamp, l);
      this.lights.push(l);
    }
    const crownLight = new LocalLight("#ffcf82", 3, 10, 1.4);
    crownLight.position.set(0, 5, 0);
    this.group.add(crownLight);
    this.lights.push(crownLight);
    this.smoke = new GlowParticles(26, false);
    this.smokeLife = new Float32Array(26).map((_, i) => i / 26);
    this.group.add(this.smoke.mesh);
    this.flies = new GlowParticles(40, true);
    this.group.add(this.flies.mesh);
  }

  cheer(strength = 1) {
    this.cheerAmt = Math.min(3, this.cheerAmt + strength);
  }

  update(dt: number, t: number) {
    this.cheerAmt *= Math.exp(-dt * 1.5);
    this.glow.value = 1 + this.cheerAmt * 0.7 + Math.sin(t * 3.1) * 0.03;
    this.lights.forEach((l, k) => (l.intensity = (k === 0 ? 4 : k === 1 ? 2.2 : 3) * (1 + this.cheerAmt * 0.5)));
    // Lanterns and the crown sway a touch in the breeze.
    for (const s of this.swayers) s.rotation.z = Math.sin(t * 0.9) * 0.012;
    for (const c of this.crown) {
      c.rotation.x = Math.sin(t * 0.8) * 0.008;
      c.rotation.z = Math.cos(t * 0.6) * 0.007;
    }
    // Chimney smoke: soft puffs rising and spreading.
    const P = this.smoke.pos, C = this.smoke.col, s = this.smokeAt;
    for (let i = 0; i < this.smoke.count; i++) {
      this.smokeLife[i] = (this.smokeLife[i]! + dt * 0.12) % 1;
      const l = this.smokeLife[i]!;
      P.set([s.x + Math.sin(l * 5 + i) * l * 0.5 + l * 0.6, s.y + l * 3.2, s.z + Math.cos(l * 4 + i) * l * 0.3, 0.25 + l * 0.9], i * 4);
      C.set([0.93, 0.9, 0.88, Math.sin(l * Math.PI) * 0.18], i * 4);
    }
    this.smoke.commit();
    const F = this.flies.pos, FC = this.flies.col;
    for (let i = 0; i < this.flies.count; i++) {
      const a = t * (0.25 + (i % 5) * 0.04) + i * 1.7, r = 2.5 + (i % 7) * 0.35;
      F.set([Math.cos(a) * r, 3.6 + Math.sin(t * 0.7 + i) * 1.2, Math.sin(a) * r, 0.05], i * 4);
      FC.set([1, 0.85, 0.45, 0.35 + 0.6 * Math.abs(Math.sin(t * 2 + i))], i * 4);
    }
    this.flies.commit();
  }
}

function barkMaterial() {
  const m = new MeshStandardNodeMaterial({ roughness: 0.92 });
  const vc = attribute("color", "vec3");
  const n = mx_noise_float(positionWorld.mul(1.6)).mul(0.5).add(0.5);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  m.colorNode = mix(color("#5e3f28"), color("#80593a"), n).mul((vc as any).mul(0.6).add(0.5));
  return m;
}
function canopyMaterial(c: Color) {
  const m = new MeshStandardNodeMaterial({ roughness: 0.85 });
  const vc = attribute("color", "vec3");
  const n = mx_noise_float(positionWorld.mul(1.1));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  m.colorNode = color(c).mul((vc as any).mul(0.55).add(0.55)).mul(mix(vec3(0.8, 0.9, 0.8), vec3(1.05, 1.08, 0.95), n.mul(0.5).add(0.5)));
  m.emissiveNode = color("#ffcf7a").mul(0.05);
  m.opacityNode = cutawayOpacity();
  cutOut(m, 0.5);
  return m;
}
function leavesMaterial(map: import("three/webgpu").Texture | null) {
  const m = new MeshStandardNodeMaterial({ roughness: 0.8, side: DoubleSide });
  m.map = map;
  // The leaf cards' cut-out, in their shadows too.
  cutOut(m, 0.45, map ? texture(map, uv()).a.greaterThan(0.45) : undefined);
  const vc = attribute("color", "vec3");
  const n = mx_noise_float(positionWorld.mul(2.1));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  m.colorNode = mix(color("#3d7a2e"), color("#86b84a"), n.mul(0.5).add(0.5)).mul((vc as any).mul(0.5).add(0.6));
  if (map) m.opacityNode = texture(map, uv()).a.mul(cutawayOpacity());
  return m;
}
function warmGlass(glow: UNum) {
  const m = new MeshBasicNodeMaterial();
  m.colorNode = mix(color("#ffb45c"), color("#ffe2a8"), sin(time.mul(2.2)).mul(0.5).add(0.5).mul(0.3)).mul(glow.mul(1.4));
  return m;
}
function paperMaterial(glow: UNum, tinted = true) {
  const m = new MeshBasicNodeMaterial();
  const vc = tinted ? attribute("color", "vec3") : vec3(1, 0.85, 0.6);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  m.colorNode = color("#ffc978").mul(mix(vec3(1, 1, 1), vc as any, 0.6) as any).mul(glow.mul(1.3).add(sin(time.mul(1.7).add(positionWorld.x)).mul(0.06)));
  return m;
}
