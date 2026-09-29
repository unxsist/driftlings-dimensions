import type { Vector3 } from "three/webgpu";
import { GlowParticles } from "./particles";

/** Clumps of soil that fly and fall when terrain is carved. */
export class Dirt {
  fx = new GlowParticles(260, false);
  private vel = new Float32Array(260 * 3);
  private life = new Float32Array(260).fill(9);
  private n = 0;

  burst(at: Vector3, count = 40, power = 1, color: [number, number, number] = [0.45, 0.3, 0.2]) {
    for (let k = 0; k < count; k++) {
      const i = this.n++ % 260;
      this.fx.pos.set([at.x, at.y + 0.3, at.z, 0.12 + Math.random() * 0.16], i * 4);
      this.vel.set([(Math.random() - 0.5) * 5 * power, (Math.random() * 5 + 2) * power, (Math.random() - 0.5) * 5 * power], i * 3);
      this.fx.col.set([color[0], color[1], color[2], 1], i * 4);
      this.life[i] = 0;
    }
  }

  update(dt: number) {
    for (let i = 0; i < 260; i++) {
      this.life[i]! += dt;
      const l = this.life[i]!;
      this.vel[i * 3 + 1]! -= 12 * dt;
      for (let a = 0; a < 3; a++) this.fx.pos[i * 4 + a]! += this.vel[i * 3 + a]! * dt;
      this.fx.col[i * 4 + 3] = l < 1.2 ? 1 - l / 1.2 : 0;
    }
    this.fx.commit();
  }
}
