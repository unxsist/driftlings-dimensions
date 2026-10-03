import type { Vector3 } from "three/webgpu";
import { GlowParticles } from "../particles";
import type { Life } from "./ground";

/**
 * Soft puffs, in one draw: chimney smoke curling up from the cottages, and splashes where fish
 * leap and frogs plop.
 */
export class Puffs implements Life {
  readonly fx: GlowParticles;
  private smoke: number;
  private life: Float32Array;
  private drops: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number }[] = [];
  private next = 0;

  constructor(private chimneys: Vector3[], perChimney: number, private splashes: number) {
    this.smoke = chimneys.length * perChimney;
    this.fx = new GlowParticles(Math.max(1, this.smoke + splashes), false);
    this.life = new Float32Array(this.smoke).map((_, i) => (i % perChimney) / perChimney);
    for (let i = 0; i < splashes; i++) this.drops.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 9 });
    this.fx.commit();
  }

  /** A splash at the water's surface: n droplets thrown up and out. */
  splash(x: number, y: number, z: number, n = 8) {
    for (let k = 0; k < n && this.drops.length; k++) {
      const d = this.drops[this.next]!;
      this.next = (this.next + 1) % this.drops.length;
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.5;
      const v = 0.5 + Math.random() * 0.5;
      d.x = x;
      d.y = y + 0.02;
      d.z = z;
      d.vx = Math.cos(a) * v * 0.6;
      d.vz = Math.sin(a) * v * 0.6;
      d.vy = 1.2 + Math.random() * 0.9;
      d.age = 0;
    }
  }

  update(t: number, dt: number) {
    const P = this.fx.pos, C = this.fx.col;
    const per = this.chimneys.length ? this.smoke / this.chimneys.length : 1;
    for (let i = 0; i < this.smoke; i++) {
      const s = this.chimneys[Math.floor(i / per)]!;
      this.life[i] = (this.life[i]! + dt * 0.11) % 1;
      const l = this.life[i]!;
      // Rising, swelling, curling on the breeze, and thinning away.
      P[i * 4] = s.x + Math.sin(l * 5 + i) * l * 0.45 + l * 0.9;
      P[i * 4 + 1] = s.y + l * 3.4;
      P[i * 4 + 2] = s.z + Math.cos(l * 4 + i) * l * 0.35 + l * 0.3;
      P[i * 4 + 3] = 0.22 + l * 1.0;
      C[i * 4] = 0.95;
      C[i * 4 + 1] = 0.92;
      C[i * 4 + 2] = 0.9;
      C[i * 4 + 3] = Math.sin(Math.min(1, l * 1.4) * Math.PI) * 0.22;
    }
    this.drops.forEach((d, k) => {
      const i = this.smoke + k;
      if (d.age > 0.8) {
        P[i * 4 + 1] = -999;
        C[i * 4 + 3] = 0;
        return;
      }
      d.age += dt;
      d.vy -= 5.5 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      P[i * 4] = d.x;
      P[i * 4 + 1] = d.y;
      P[i * 4 + 2] = d.z;
      P[i * 4 + 3] = 0.05 + d.age * 0.04;
      C[i * 4] = 0.9;
      C[i * 4 + 1] = 0.97;
      C[i * 4 + 2] = 1;
      C[i * 4 + 3] = (1 - d.age / 0.8) * 0.75;
    });
    void t;
    this.fx.commit();
  }
}
