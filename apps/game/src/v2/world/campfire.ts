import { AdditiveBlending, ConeGeometry, CylinderGeometry, DodecahedronGeometry, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { color, float, positionLocal, sin, time } from "three/tsl";
import { GlowParticles } from "./particles";

/**
 * A little campfire: a ring of stones, crossed logs, a flickering flame, warm light and embers
 * drifting up. For the title island's glade (and later, levels).
 */
export class Campfire {
  readonly group = new Group();
  private light: LocalLight;
  private embers = new GlowParticles(40, true);
  private seeds: Float32Array;

  constructor(at: Vector3) {
    const stone = new MeshStandardNodeMaterial({ color: "#9d968a", roughness: 0.95 });
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      const s = new Mesh(new DodecahedronGeometry(0.16 + (k % 3) * 0.03, 0), stone);
      s.position.set(Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55);
      s.rotation.set(k, k * 2, 0);
      s.scale.y = 0.7;
      s.castShadow = true;
      this.group.add(s);
    }
    const bark = new MeshStandardNodeMaterial({ color: "#6b4a2e", roughness: 0.9 });
    for (let k = 0; k < 4; k++) {
      const log = new Mesh(new CylinderGeometry(0.07, 0.08, 0.8, 7), bark);
      log.rotation.z = Math.PI / 2 - 0.35;
      log.rotation.y = (k / 4) * Math.PI * 2;
      log.position.y = 0.16;
      log.castShadow = true;
      this.group.add(log);
    }
    // Two flame cones, their tips licking up and down.
    for (const [r, h, c, sp] of [[0.26, 0.75, "#ff9a3c", 7], [0.15, 0.55, "#ffe08a", 11]] as const) {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
      const up = positionLocal.y.add(h / 2).div(h);
      m.colorNode = color(c).mul(float(1.6).sub(up));
      m.opacityNode = float(1).sub(up).mul(0.9).mul(sin(time.mul(sp).add(positionLocal.x.mul(9))).mul(0.15).add(0.85));
      const f = new Mesh(new ConeGeometry(r, h, 10, 4, true), m);
      f.position.y = 0.2 + h / 2;
      this.group.add(f);
    }
    this.light = new LocalLight("#ffa04a", 5, 7, 1.5);
    this.light.position.y = 0.7;
    this.group.add(this.light);
    this.group.add(this.embers.mesh);
    this.seeds = new Float32Array(40).map((_, i) => (i * 0.6180339) % 1);
    this.group.position.copy(at);
    // The critters (world/critters.ts) keep out of the fire's circle, and whoever sits round it.
    this.group.userData.keepClear = 3.4;
  }

  update(t: number) {
    this.light.intensity = 5 + Math.sin(t * 13) * 0.6 + Math.sin(t * 7.3) * 0.8;
    const P = this.embers.pos, C = this.embers.col;
    for (let i = 0; i < this.embers.count; i++) {
      const life = (t * 0.35 + this.seeds[i]!) % 1;
      const a = i * 2.4 + t * 0.6;
      P.set([Math.cos(a) * 0.15 * (1 + life), 0.4 + life * 2.6, Math.sin(a) * 0.15 * (1 + life), 0.025 + (1 - life) * 0.02], i * 4);
      C.set([1, 0.62 + life * 0.2, 0.25, (1 - life) * 0.9], i * 4);
    }
    this.embers.commit();
  }
}
