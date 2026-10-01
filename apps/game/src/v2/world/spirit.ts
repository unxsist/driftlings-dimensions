import { AdditiveBlending, Group, MeshBasicNodeMaterial, Vector3, Vector4 } from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import {
  Fn, Loop, abs, cameraPosition, color, dot, float, length, max, mix, mx_noise_float, normalWorld, normalize, positionWorld, sin, time, uniform, uniformArray, vec2, vec3,
} from "three/tsl";
import { fade } from "../gfx/tslUtil";
import { GlowParticles } from "./particles";

/** Up to this many lanterns glow at once (more still count in the sim; the light is shared). */
export const MAX_LANTERNS = 8;

/** Lantern spots for the shaders: xyz + on (w), in world units. */
export const lanternUniforms = {
  spots: uniformArray(Array.from({ length: MAX_LANTERNS }, () => new Vector4(0, -999, 0, 0))),
  radius: uniform(4.2),
};

/** 0..1: how lit a world point is by the nearest lantern (soft edge at the rim of its reach). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const litAt = Fn(([p]: [any]) => {
  const lit = float(0).toVar();
  Loop(MAX_LANTERNS, ({ i }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = lanternUniforms.spots.element(i) as any;
    const d = length(vec2(p.x.sub(s.x), p.z.sub(s.z)));
    const dy = abs(p.y.sub(s.y));
    const k = fade(lanternUniforms.radius as never, lanternUniforms.radius.mul(0.8) as never, d).mul(fade(3.2, 2.4, dy)).mul(s.w);
    lit.assign(max(lit, k));
  });
  return lit;
});

/**
 * Spirit structures: iridescent aurora glass. Unlit they're a faint shimmering outline with
 * light flowing through them (you can see where they are); in a lantern's light they firm
 * up, glow gold-teal and throw bloom.
 */
export function spiritMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
  const p = positionWorld;
  const lit = litAt(p);
  const view = normalize(cameraPosition.sub(p));
  const rim = float(1).sub(abs(dot(normalWorld, view))).pow(2);
  // Aurora hues drifting along the structure: teal → violet → gold.
  const phase = p.x.mul(0.35).add(p.z.mul(0.25)).add(time.mul(0.3)).add(mx_noise_float(p.mul(0.6)).mul(1.5));
  const hue = mix(mix(color("#4fe0d0"), color("#a680ff"), sin(phase).mul(0.5).add(0.5)), color("#ffd27a"), sin(phase.mul(0.7).add(2)).mul(0.5).add(0.5).mul(0.45));
  // Flowing light: bright filaments that crawl along the surface.
  const flow = mx_noise_float(vec3(p.x.mul(1.4), p.y.mul(2).sub(time.mul(0.8)), p.z.mul(1.4))).mul(0.5).add(0.5);
  const fil = fade(0.62, 0.8, flow);
  const glow = mix(float(0.22), float(1.15), lit);
  m.colorNode = hue.mul(glow.add(fil.mul(mix(float(0.35), float(0.9), lit)))).add(vec3(1, 0.95, 0.8).mul(rim.mul(lit).mul(0.6)));
  m.opacityNode = mix(rim.mul(0.7).add(fil.mul(0.3)).add(0.08), rim.mul(0.4).add(0.6), lit);
  return m;
}

/**
 * Motes rising off the spirit structures: sparse and dim when unlit, a swirl of bright
 * sparks where a lantern shines.
 */
export class SpiritMotes {
  readonly fx: GlowParticles;
  private seeds: Vector3[];
  private life: Float32Array;

  constructor(surface: Vector3[], count = 220) {
    this.fx = new GlowParticles(count, true);
    this.seeds = surface.length ? surface : [new Vector3()];
    this.life = new Float32Array(count).map(() => Math.random());
    for (let i = 0; i < count; i++) this.respawn(i);
  }

  private respawn(i: number) {
    const s = this.seeds[Math.floor(Math.random() * this.seeds.length)]!;
    this.fx.pos.set([s.x + (Math.random() - 0.5) * 0.3, s.y + 0.05, s.z + (Math.random() - 0.5) * 0.3, 0.06], i * 4);
  }

  /** The nearest spirit surface point within `R` (horizontally) of `p`, or null. */
  nearest(p: Vector3, R: number): Vector3 | null {
    let best: Vector3 | null = null, bd = R * R;
    for (const s of this.seeds) {
      const d = (s.x - p.x) ** 2 + (s.z - p.z) ** 2;
      if (d < bd && Math.abs(s.y - p.y) < 3) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  update(dt: number, lanterns: Vector3[], R: number) {
    const P = this.fx.pos, C = this.fx.col;
    for (let i = 0; i < this.fx.count; i++) {
      this.life[i]! += dt * 0.25;
      if (this.life[i]! > 1) {
        this.life[i] = 0;
        this.respawn(i);
      }
      const l = this.life[i]!;
      const x = P[i * 4]!, z = P[i * 4 + 2]!;
      let lit = 0;
      for (const L of lanterns) lit = Math.max(lit, 1 - Math.min(1, Math.hypot(x - L.x, z - L.z) / R));
      P[i * 4 + 1]! += dt * (0.35 + lit * 0.6);
      P[i * 4]! += Math.sin(l * 9 + i) * dt * 0.15;
      P[i * 4 + 3] = 0.05 + lit * 0.07;
      const hue = (i % 3) / 3;
      C[i * 4] = 0.5 + 0.5 * Math.sin(hue * 6.28 + 1);
      C[i * 4 + 1] = 0.75 + 0.25 * Math.sin(hue * 6.28 + 3);
      C[i * 4 + 2] = 0.9;
      C[i * 4 + 3] = Math.sin(l * Math.PI) * (0.25 + lit * 0.9);
    }
    this.fx.commit();
  }
}

/** A few real lights that follow the lanterns (the shaders handle the spirit glow for all). */
export class LanternLights {
  readonly group = new Group();
  private lights: LocalLight[] = [];
  constructor(n = 4) {
    for (let k = 0; k < n; k++) {
      const l = new LocalLight("#ffcf82", 0, 7, 1.6);
      this.lights.push(l);
      this.group.add(l);
    }
  }
  update(spots: Vector3[], t: number) {
    this.lights.forEach((l, k) => {
      const s = spots[k];
      l.intensity = s ? 3.2 + Math.sin(t * 9 + k) * 0.25 : 0;
      if (s) l.position.copy(s);
    });
  }
}
