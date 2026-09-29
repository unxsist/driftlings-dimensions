import {
  AdditiveBlending, CircleGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial,
  MeshStandardNodeMaterial, PointLight, Quaternion, Shape, ShapeGeometry, SphereGeometry, Vector3,
} from "three/webgpu";
import { atan, color, float, length, mix, mx_noise_float, normalView, positionLocal, sin, smoothstep, time, uniform, uv, vec3 } from "three/tsl";
import { fade } from "../gfx/tslUtil";

const UP = new Vector3(0, 1, 0);

/** A swirling vortex disc: spiral arms turning inward, bright at the eye, soft at the rim. */
function vortexMaterial(inner: string, outer: string, speed: number, additive = true) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, ...(additive ? { blending: AdditiveBlending } : {}) });
  const p = uv().sub(0.5).mul(2);
  const r = length(p), a = atan(p.y, p.x);
  const spin = uniform(speed);
  const arms = sin(a.mul(3).add(r.mul(9)).sub(time.mul(spin))).mul(0.5).add(0.5);
  const wisps = mx_noise_float(vec3(p.mul(3), time.mul(0.3))).mul(0.5).add(0.5);
  const body = arms.mul(0.75).add(wisps.mul(0.35)).mul(fade(1, 0.5, r));
  const eye = fade(0.45, 0.0, r);
  m.colorNode = mix(color(outer), color(inner), eye.add(arms.mul(0.3)));
  m.opacityNode = body.add(eye).mul(fade(1, 0.85, r)).mul(additive ? 0.9 : 1.25).min(1);
  return { m, spin };
}

/**
 * The entrance: a ring of painted cloud puffs slowly turning high over the island, a
 * vortex at its heart. Lemmings drop out of it in bubbles.
 */
export class SkySwirl {
  readonly group = new Group();
  private ring: InstancedMesh;
  private vortex: ReturnType<typeof vortexMaterial>;
  private puffs: { a: number; r: number; y: number; s: number }[] = [];
  private kick = 0;
  private m = new Matrix4();
  private q = new Quaternion();

  constructor(pos: Vector3, heading = 0) {
    const puffMat = new MeshStandardNodeMaterial({ roughness: 1 });
    // Warm-lit cloud puffs with a soft painted gradient.
    puffMat.colorNode = mix(color("#fff4e6"), color("#f3c9b8"), smoothstep(-0.3, 0.6, positionLocal.y.negate().add(mx_noise_float(positionLocal.mul(3)).mul(0.3))));
    puffMat.emissiveNode = color("#ffd9b0").mul(0.18);
    const N = 26;
    for (let k = 0; k < N; k++) this.puffs.push({ a: (k / N) * Math.PI * 2, r: 1.55 + ((k * 37) % 7) * 0.05, y: ((k * 13) % 5) * 0.06 - 0.1, s: 0.42 + ((k * 29) % 9) * 0.04 });
    this.ring = new InstancedMesh(new IcosahedronGeometry(1, 2), puffMat, N);
    this.ring.castShadow = true;
    this.group.add(this.ring);
    // Deep violet arms around a glowing eye: reads against a bright sky.
    this.vortex = vortexMaterial("#fff3c8", "#5a3f9e", 2.2, false);
    const disc = new Mesh(new CircleGeometry(1.5, 48), this.vortex.m);
    disc.rotation.x = -Math.PI / 2;
    disc.renderOrder = 5;
    this.group.add(disc);
    const glow = new PointLight("#ffd9f0", 2.5, 7, 1.6);
    glow.position.y = -0.4;
    this.group.add(glow);
    this.group.position.copy(pos);
    void heading;
    this.group.scale.setScalar(1.25);
    this.update(0, 0);
  }

  /** A lemming just popped out: the ring pulses and speeds up for a moment. */
  spawn() {
    this.kick = 1;
  }

  /** `eye`: the camera position — the ring turns to show its vortex, tipped down toward the ground. */
  update(t: number, dt: number, eye?: Vector3) {
    if (eye) {
      const yaw = Math.atan2(eye.x - this.group.position.x, eye.z - this.group.position.z);
      this.group.rotation.set(0.85, yaw, 0, "YXZ");
    }
    this.kick *= Math.exp(-dt * 2.5);
    const spin = t * (0.35 + this.kick * 1.4);
    this.vortex.spin.value = 2.2 + this.kick * 5;
    this.puffs.forEach((p, k) => {
      const a = p.a + spin;
      const bob = Math.sin(t * 1.3 + k) * 0.06;
      const s = p.s * (1 + this.kick * 0.25 * Math.sin(k + t * 9));
      this.m.compose(new Vector3(Math.cos(a) * p.r, p.y + bob, Math.sin(a) * p.r), this.q.setFromAxisAngle(UP, a), new Vector3(s, s * 0.8, s));
      this.ring.setMatrixAt(k, this.m);
    });
    this.ring.instanceMatrix.needsUpdate = true;
  }
}

/** One pinwheel blade: a curled felt triangle. */
function bladeGeometry() {
  const s = new Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.35, 0.55, 0.12, 1.15);
  s.quadraticCurveTo(-0.1, 0.9, -0.42, 0.72);
  s.lineTo(0, 0);
  return new ShapeGeometry(s, 12);
}

/**
 * The exit: a giant felt whirligig on a stem, turning in the breeze. Lemmings that reach
 * it are whisked up into its glowing hub in a spiral of petals; every save spins it faster.
 */
export class Whirligig {
  readonly group = new Group();
  readonly hub = new Vector3();
  private wheel = new Group();
  private vortex: ReturnType<typeof vortexMaterial>;
  private speed = 1;
  private angle = 0;
  private glow: PointLight;

  constructor(pos: Vector3, facing: number) {
    const felt = (hex: string) => {
      const m = new MeshStandardNodeMaterial({ roughness: 0.95, side: DoubleSide });
      m.colorNode = color(hex).mul(float(0.9).add(mx_noise_float(positionLocal.mul(40)).mul(0.1)));
      return m;
    };
    const H = 2.9;
    const stem = new Mesh(new CylinderGeometry(0.09, 0.13, H, 10), felt("#6d9a4a"));
    stem.position.y = H / 2;
    stem.castShadow = true;
    // A couple of leaves on the stem.
    for (const [y, s] of [[0.55, 1], [1.05, -1]] as const) {
      const leaf = new Mesh(new SphereGeometry(0.22, 12, 8), felt("#86b35a"));
      leaf.scale.set(1, 0.18, 0.5);
      leaf.position.set(s * 0.2, y, 0);
      leaf.rotation.z = s * 0.5;
      this.group.add(leaf);
    }
    const cols = ["#e0657d", "#f0b62e", "#4f8fd0", "#8b6fd0", "#e3843a", "#4fae72"];
    const blade = bladeGeometry();
    cols.forEach((c, k) => {
      const b = new Mesh(blade, felt(c));
      b.rotation.z = (k / cols.length) * Math.PI * 2;
      b.castShadow = true;
      this.wheel.add(b);
    });
    this.vortex = vortexMaterial("#fffbe8", "#ffb45a", 3);
    const eye = new Mesh(new CircleGeometry(0.62, 40), this.vortex.m);
    eye.position.z = 0.02;
    this.wheel.add(eye);
    const cap = new Mesh(new SphereGeometry(0.11, 12, 10), felt("#fff3df"));
    cap.position.z = 0.05;
    this.wheel.add(cap);
    this.wheel.position.y = H;
    this.wheel.scale.setScalar(1.55);
    this.glow = new PointLight("#ffc27a", 3, 6, 1.6);
    this.glow.position.set(0, H, 0.5);
    this.group.add(stem, this.wheel, this.glow);
    this.group.position.copy(pos);
    // Face the lemmings as they arrive.
    this.group.rotation.y = (facing / 4096) * Math.PI * 2 + Math.PI;
    this.group.updateMatrixWorld(true);
    this.hub.set(0, H, 0.1).applyMatrix4(this.group.matrixWorld);
  }

  /** Someone made it: spin up. */
  cheer(strength = 1) {
    this.speed = Math.min(9, this.speed + 1.6 * strength);
  }

  update(dt: number) {
    this.speed += (1 - this.speed) * Math.min(1, dt * 0.6);
    this.angle -= dt * this.speed * 1.4;
    this.wheel.rotation.z = this.angle;
    this.vortex.spin.value = 2 + this.speed;
    this.glow.intensity = 2.5 + this.speed * 0.6;
  }
}

/** Iridescent soap-bubble material for lemmings drifting down from the sky portal. */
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

