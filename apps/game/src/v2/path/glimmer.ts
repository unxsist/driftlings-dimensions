import type { Vector3 } from "three/webgpu";
import { uniform } from "three/tsl";
import { GlowParticles } from "../world/particles";

const N = 640;

/**
 * Glimmer: the little lights of the mechanics. Sparkles that burst and rise (a prism set down, a
 * door waking), swirl into or out of a rune, or stream along a line (power reaching a door), all
 * in one instanced draw. It also keeps the mechanics' clock, `flow`: a uniform their shimmer and
 * wind run on, which stands still with reduced motion.
 */
export class Glimmer {
  readonly fx = new GlowParticles(N);
  /** Seconds of motion so far (frozen while reduced motion is on). */
  readonly flow = uniform(0);
  private vel = new Float32Array(N * 3);
  private life = new Float32Array(N).fill(9);
  private span = new Float32Array(N).fill(1);
  /** 0: drift and slow, 1: swirl round a centre (rune), 2: fly to a target. */
  private mode = new Uint8Array(N);
  private centre = new Float32Array(N * 4);
  private n = 0;
  still = false;

  private next() {
    return this.n++ % N;
  }

  /** A burst of sparkles rising from `at`, in a colour (HDR). */
  burst(at: Vector3, count: number, rgb: [number, number, number], power = 1, rise = 1) {
    for (let k = 0; k < count; k++) {
      const i = this.next();
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.25;
      this.fx.pos.set([at.x + Math.cos(a) * r, at.y + Math.random() * 0.2, at.z + Math.sin(a) * r, 0.07 + Math.random() * 0.09], i * 4);
      const sp = (0.6 + Math.random() * 1.6) * power;
      this.vel.set([Math.cos(a) * sp, (0.8 + Math.random() * 2.2) * rise * power, Math.sin(a) * sp], i * 3);
      this.fx.col.set([rgb[0], rgb[1], rgb[2], 1], i * 4);
      this.life[i] = 0;
      this.span[i] = 0.8 + Math.random() * 0.7;
      this.mode[i] = 0;
    }
  }

  /**
   * Motes swirling round a vertical axis at `at`: inward and down (`dir` -1, sinking into a rune)
   * or outward and up (`dir` 1, rising out of one).
   */
  swirl(at: Vector3, count: number, rgb: [number, number, number], dir: 1 | -1) {
    for (let k = 0; k < count; k++) {
      const i = this.next();
      const a = Math.random() * Math.PI * 2;
      const r = dir < 0 ? 0.55 + Math.random() * 0.35 : 0.05 + Math.random() * 0.15;
      const y = dir < 0 ? 0.4 + Math.random() * 0.9 : Math.random() * 0.3;
      this.centre.set([at.x, at.y, at.z, a], i * 4);
      // vel holds: radius, height, radial speed.
      this.vel.set([r, y, dir], i * 3);
      this.fx.pos.set([at.x + Math.cos(a) * r, at.y + y, at.z + Math.sin(a) * r, 0.1 + Math.random() * 0.08], i * 4);
      this.fx.col.set([rgb[0], rgb[1], rgb[2], 1], i * 4);
      this.life[i] = 0;
      this.span[i] = 0.6 + Math.random() * 0.4;
      this.mode[i] = 1;
    }
  }

  /** One sparkle that hangs where it's made and fades (a trail, laid a dot a frame). */
  dot(at: Vector3, rgb: [number, number, number], size = 0.12, secs = 0.45) {
    const i = this.next();
    this.fx.pos.set([at.x, at.y, at.z, size], i * 4);
    this.vel.set([0, 0.15, 0], i * 3);
    this.fx.col.set([rgb[0], rgb[1], rgb[2], 1], i * 4);
    this.life[i] = 0;
    this.span[i] = secs;
    this.mode[i] = 0;
  }

  /** Sparkles streaming from `from` to `to` (power reaching what it powers), spread over `secs`. */
  stream(from: Vector3, to: Vector3, count: number, rgb: [number, number, number], secs = 0.9) {
    for (let k = 0; k < count; k++) {
      const i = this.next();
      this.centre.set([to.x, to.y, to.z, 0], i * 4);
      this.fx.pos.set([from.x, from.y, from.z, 0.08 + Math.random() * 0.06], i * 4);
      this.vel.set([from.x, from.y, from.z], i * 3);
      this.fx.col.set([rgb[0], rgb[1], rgb[2], 0], i * 4);
      // A head start below zero staggers them along the way.
      this.life[i] = -(k / count) * secs * 0.6;
      this.span[i] = secs;
      this.mode[i] = 2;
    }
  }

  update(dt: number) {
    if (!this.still) this.flow.value += dt;
    const P = this.fx.pos, C = this.fx.col, V = this.vel;
    for (let i = 0; i < N; i++) {
      const l = (this.life[i] = this.life[i]! + dt);
      const span = this.span[i]!;
      if (l > span) {
        C[i * 4 + 3] = 0;
        continue;
      }
      const k = Math.max(0, l / span);
      if (this.still && this.mode[i] !== 2) {
        // Reduced motion: they glow where they were made and fade, without flying about.
        C[i * 4 + 3] = Math.sin(Math.min(1, k) * Math.PI) * 0.8;
      } else if (this.mode[i] === 0) {
        V[i * 3]! *= Math.exp(-dt * 2.5);
        V[i * 3 + 2]! *= Math.exp(-dt * 2.5);
        V[i * 3 + 1] = V[i * 3 + 1]! * Math.exp(-dt * 1.5) - dt * 0.6;
        for (let a = 0; a < 3; a++) P[i * 4 + a]! += V[i * 3 + a]! * dt;
        C[i * 4 + 3] = Math.min(1, (1 - k) * 2) * (0.75 + 0.25 * Math.sin(l * 30 + i));
      } else if (this.mode[i] === 1) {
        const dir = V[i * 3 + 2]!;
        const r = dir < 0 ? V[i * 3]! * (1 - k * 0.9) : V[i * 3]! + k * 0.7;
        const y = dir < 0 ? V[i * 3 + 1]! * (1 - k) : V[i * 3 + 1]! + k * 1.6;
        const a = this.centre[i * 4 + 3]! + l * 7 * (dir < 0 ? 1.4 : 1);
        P[i * 4] = this.centre[i * 4]! + Math.cos(a) * r;
        P[i * 4 + 1] = this.centre[i * 4 + 1]! + y;
        P[i * 4 + 2] = this.centre[i * 4 + 2]! + Math.sin(a) * r;
        C[i * 4 + 3] = Math.sin(k * Math.PI);
      } else {
        if (l < 0) {
          C[i * 4 + 3] = 0;
          continue;
        }
        const e = this.still ? 1 : k * k * (3 - 2 * k);
        for (let a = 0; a < 3; a++) P[i * 4 + a] = V[i * 3 + a]! + (this.centre[i * 4 + a]! - V[i * 3 + a]!) * e;
        if (!this.still) P[i * 4 + 1]! += Math.sin(k * Math.PI) * 0.6;
        C[i * 4 + 3] = Math.sin(k * Math.PI) * 0.9 + 0.1;
      }
    }
    this.fx.commit();
  }
}
