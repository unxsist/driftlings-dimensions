import type { Vector3 } from "three/webgpu";
import { GlowParticles } from "../particles";
import type { Field } from "./field";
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

/**
 * Glowing spores puffed now and then from the giant mushrooms' caps, drifting up and out and
 * fading (the Mushroom Forest at night).
 */
export class Spores implements Life {
  readonly fx: GlowParticles;
  private ps: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; c: number }[] = [];
  private wait: number[];
  private next = 0;
  private static COLOURS: [number, number, number][] = [[0.35, 1.6, 1.45], [1.5, 0.45, 1.35], [1.4, 1.1, 0.4]];

  constructor(private caps: { x: number; top: number; z: number; r: number }[], count: number, private f: Field) {
    this.fx = new GlowParticles(Math.max(1, count), true);
    for (let i = 0; i < count; i++) this.ps.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 1, c: i % 3 });
    this.wait = caps.map(() => 1 + f.rnd() * 8);
    this.fx.commit();
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.caps.forEach((c, k) => {
      this.wait[k]! -= dt;
      if (this.wait[k]! > 0) return;
      this.wait[k] = 6 + f.rnd() * 9;
      const n = Math.min(18, this.ps.length);
      for (let j = 0; j < n; j++) {
        const p = this.ps[this.next]!;
        this.next = (this.next + 1) % this.ps.length;
        const a = f.rnd() * Math.PI * 2, r = c.r * (0.3 + f.rnd() * 0.7);
        p.x = c.x + Math.cos(a) * r;
        p.z = c.z + Math.sin(a) * r;
        p.y = c.top - 0.2;
        p.vx = Math.cos(a) * 0.25;
        p.vz = Math.sin(a) * 0.25;
        p.vy = 0.25 + f.rnd() * 0.35;
        p.age = 0;
        p.life = 3 + f.rnd() * 2.5;
        p.c = Math.floor(f.rnd() * 3);
      }
    });
    const P = this.fx.pos, C = this.fx.col;
    this.ps.forEach((p, i) => {
      if (p.age >= p.life) {
        P[i * 4 + 1] = -999;
        C[i * 4 + 3] = 0;
        return;
      }
      p.age += dt;
      p.x += (p.vx + Math.sin(t * 0.8 + i) * 0.1) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + Math.cos(t * 0.7 + i) * 0.1) * dt;
      p.vx *= 1 - dt * 0.5;
      p.vz *= 1 - dt * 0.5;
      const l = p.age / p.life, col = Spores.COLOURS[p.c]!;
      P[i * 4] = p.x;
      P[i * 4 + 1] = p.y;
      P[i * 4 + 2] = p.z;
      P[i * 4 + 3] = 0.05 + 0.04 * Math.sin(l * Math.PI);
      C[i * 4] = col[0];
      C[i * 4 + 1] = col[1];
      C[i * 4 + 2] = col[2];
      C[i * 4 + 3] = Math.sin(l * Math.PI) * (0.6 + 0.4 * Math.sin(t * 6 + i));
    });
    this.fx.commit();
  }
}
