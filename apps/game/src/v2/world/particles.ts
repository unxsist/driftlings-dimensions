import { AdditiveBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, NormalBlending, PlaneGeometry, Vector3 } from "three/webgpu";
import { attribute, cameraProjectionMatrix, length, modelViewMatrix, positionGeometry, uv, vec3, vec4, float, uniform, color, pow } from "three/tsl";
import { fade } from "../gfx/tslUtil";

/**
 * Camera-facing soft glow particles, CPU-simulated and GPU-drawn in one instanced call.
 * Each instance: aP = (x, y, z, size), aC = (r, g, b, alpha) in HDR so bloom picks them up.
 */
export class GlowParticles {
  readonly mesh: Mesh;
  readonly pos: Float32Array;
  readonly col: Float32Array;
  private aP: InstancedBufferAttribute;
  private aC: InstancedBufferAttribute;
  readonly count: number;
  readonly intensity = uniform(1);

  constructor(count: number, additive = true) {
    this.count = count;
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    this.pos = new Float32Array(count * 4);
    this.col = new Float32Array(count * 4);
    this.aP = new InstancedBufferAttribute(this.pos, 4).setUsage(DynamicDrawUsage);
    this.aC = new InstancedBufferAttribute(this.col, 4).setUsage(DynamicDrawUsage);
    g.setAttribute("aP", this.aP);
    g.setAttribute("aC", this.aC);
    g.instanceCount = count;

    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending, fog: false });
    const p = attribute("aP", "vec4");
    const c = attribute("aC", "vec4");
    const view = modelViewMatrix.mul(vec4(p.xyz, 1));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const offset = vec4((positionGeometry.xy as any).mul(p.w), 0, 0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    m.vertexNode = cameraProjectionMatrix.mul((view as any).add(offset));
    const d = length(uv().sub(0.5)).mul(2);
    const core = pow(fade(1.0, 0.0, d), float(2.2));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    m.colorNode = vec4(c.rgb.mul(this.intensity), (c.a as any).mul(core));
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  commit(n = this.count) {
    this.aP.needsUpdate = true;
    this.aC.needsUpdate = true;
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n;
  }
}

/** Fireflies: lazy wandering glows that drift toward whatever the cursor points at. */
export class Fireflies {
  readonly fx: GlowParticles;
  private vel: Float32Array;
  private home: Float32Array;
  private phase: Float32Array;
  attract: Vector3 | null = null;
  /** How many are out (the level's weather may want fewer than were made; at most the count). */
  shown: number;

  constructor(count: number, sample: () => Vector3) {
    this.fx = new GlowParticles(count);
    this.shown = count;
    this.vel = new Float32Array(count * 3);
    this.home = new Float32Array(count * 3);
    this.phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const p = sample();
      this.home.set([p.x, p.y, p.z], i * 3);
      this.fx.pos.set([p.x, p.y, p.z, 0.16], i * 4);
      this.phase[i] = Math.random() * 100;
    }
  }

  update(t: number, dt: number) {
    const P = this.fx.pos, C = this.fx.col, V = this.vel, H = this.home;
    for (let i = 0; i < this.shown; i++) {
      const ph = this.phase[i]!;
      const px = P[i * 4]!, py = P[i * 4 + 1]!, pz = P[i * 4 + 2]!;
      // Wander: smooth pseudo-noise steering plus a spring back home.
      let ax = Math.sin(t * 0.7 + ph) * 0.9 + (H[i * 3]! - px) * 0.08;
      let ay = Math.cos(t * 0.9 + ph * 1.3) * 0.5 + (H[i * 3 + 1]! - py) * 0.15;
      let az = Math.sin(t * 0.6 + ph * 0.7) * 0.9 + (H[i * 3 + 2]! - pz) * 0.08;
      if (this.attract && i % 3 === 0) {
        const dx = this.attract.x - px, dy = this.attract.y + 0.8 - py, dz = this.attract.z - pz;
        const d = Math.hypot(dx, dy, dz);
        if (d < 14) {
          const k = (1 - d / 14) * 2.2;
          ax += (dx / (d + 0.1)) * k;
          ay += (dy / (d + 0.1)) * k;
          az += (dz / (d + 0.1)) * k;
        }
      }
      V[i * 3] = V[i * 3]! * 0.96 + ax * dt;
      V[i * 3 + 1] = V[i * 3 + 1]! * 0.96 + ay * dt;
      V[i * 3 + 2] = V[i * 3 + 2]! * 0.96 + az * dt;
      P[i * 4] = px + V[i * 3]! * dt;
      P[i * 4 + 1] = py + V[i * 3 + 1]! * dt;
      P[i * 4 + 2] = pz + V[i * 3 + 2]! * dt;
      // Blink: slow pulses, occasionally off.
      const b = Math.max(0, Math.sin(t * 1.7 + ph * 3)) ** 3;
      C[i * 4] = 3.2 * b;
      C[i * 4 + 1] = 2.6 * b;
      C[i * 4 + 2] = 0.9 * b;
      C[i * 4 + 3] = b;
      P[i * 4 + 3] = 0.12 + b * 0.08;
    }
    this.fx.commit(this.shown);
  }
}

/** Sunlit pollen and dust motes drifting on the breeze. */
export class Motes {
  readonly fx: GlowParticles;
  /** Colour (r, g, b, each ~0…1). */
  tint: [number, number, number] = [1, 0.85, 0.56];
  private base: Float32Array;
  /** How many are out (the level's weather may want fewer than were made; at most the count). */
  shown: number;

  constructor(count: number, center: Vector3, extent: Vector3) {
    this.fx = new GlowParticles(count);
    this.shown = count;
    this.base = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      this.base.set([center.x + (Math.random() - 0.5) * extent.x, center.y + Math.random() * extent.y, center.z + (Math.random() - 0.5) * extent.z, Math.random() * 100], i * 4);
    }
  }

  update(t: number) {
    const P = this.fx.pos, C = this.fx.col, B = this.base;
    for (let i = 0; i < this.shown; i++) {
      const s = B[i * 4 + 3]!;
      P[i * 4] = B[i * 4]! + Math.sin(t * 0.13 + s) * 2 + t * 0.15 % 30;
      P[i * 4 + 1] = B[i * 4 + 1]! + Math.sin(t * 0.21 + s * 2) * 0.8;
      P[i * 4 + 2] = B[i * 4 + 2]! + Math.cos(t * 0.11 + s) * 2;
      P[i * 4 + 3] = 0.05 + (s % 1) * 0.05;
      const tw = 0.5 + 0.5 * Math.sin(t * 2 + s * 7);
      C[i * 4] = 1.6 * tw * this.tint[0];
      C[i * 4 + 1] = 1.6 * tw * this.tint[1];
      C[i * 4 + 2] = 1.6 * tw * this.tint[2];
      C[i * 4 + 3] = 0.8;
    }
    this.fx.commit(this.shown);
  }
}

/** Soft mist puffs streaming down the waterfall and billowing where it meets the clouds. */
export class Mist {
  readonly fx: GlowParticles;
  private life: Float32Array;
  private src: () => Vector3;

  constructor(count: number, src: () => Vector3) {
    this.fx = new GlowParticles(count, false);
    this.life = new Float32Array(count).map(() => Math.random());
    this.src = src;
    for (let i = 0; i < count; i++) this.respawn(i);
  }

  private respawn(i: number) {
    const p = this.src();
    this.fx.pos.set([p.x + (Math.random() - 0.5) * 1.5, p.y, p.z + (Math.random() - 0.5) * 1.5, 1], i * 4);
  }

  update(dt: number) {
    const P = this.fx.pos, C = this.fx.col;
    for (let i = 0; i < this.fx.count; i++) {
      this.life[i]! += dt * 0.18;
      if (this.life[i]! > 1) {
        this.life[i] = 0;
        this.respawn(i);
      }
      const l = this.life[i]!;
      P[i * 4 + 1]! -= dt * 3.5 * (1 - l * 0.6);
      P[i * 4]! += dt * 0.6;
      P[i * 4 + 3] = 1.2 + l * 5;
      C[i * 4] = 1.0;
      C[i * 4 + 1] = 0.96;
      C[i * 4 + 2] = 0.92;
      C[i * 4 + 3] = Math.sin(l * Math.PI) * 0.35;
    }
    this.fx.commit();
  }
}

export { vec3, color };
