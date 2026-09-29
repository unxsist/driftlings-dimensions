import { DirectionalLight, DodecahedronGeometry, Group, Mesh, MeshStandardNodeMaterial, PointLight, Quaternion, RingGeometry, Vector3 } from "three/webgpu";
import { color, float, mix, positionLocal, sin, time } from "three/tsl";
import { dirToWorld } from "@lr/sim2";
import { GlowParticles } from "./particles";
import { ringMaterial } from "./portals";

const Q = 1024;
interface Stone { pos: [number, number, number]; half: [number, number, number]; down: number }

/**
 * Gravity stones: where a lemming's world turns. Each shows as a slowly turning ring of
 * aurora runes, standing across the way (its face toward the new down), with sparkles
 * drifting along that down; on the brink, a pair of rune-carved standing stones glow.
 * Every time one takes hold of a lemming it flares.
 */
export class GravityStones {
  readonly group = new Group();
  private rings: { ring: Mesh; halo: Mesh; kick: number; light: PointLight; c: Vector3; down: Vector3 }[] = [];
  private motes: GlowParticles;
  private life: Float32Array;

  constructor(stones: readonly Stone[], heightAt: (x: number, z: number) => number) {
    const runeMat = new MeshStandardNodeMaterial({ roughness: 0.9 });
    runeMat.colorNode = color("#8c8a86");
    // Rune bands glowing through the stone.
    const band = sin(positionLocal.y.mul(14).add(sin(positionLocal.x.mul(9)).mul(1.5))).mul(0.5).add(0.5).pow(6);
    runeMat.emissiveNode = mix(color("#46e3d3"), color("#a57bff"), sin(time.mul(0.8)).mul(0.5).add(0.5)).mul(band.mul(1.8).add(float(0.05)));
    for (const s of stones) {
      const c = new Vector3(s.pos[0] / Q, s.pos[1] / Q, s.pos[2] / Q);
      const down = new Vector3(...dirToWorld(s.down, [0, -1, 0]));
      const ring = new Mesh(new RingGeometry(1.15, 1.3, 72), ringMaterial(2.2, 14));
      const halo = new Mesh(new RingGeometry(0.7, 0.78, 48), ringMaterial(-3, 8));
      // The ring's face looks along the new down.
      const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), down);
      for (const m of [ring, halo]) {
        m.quaternion.copy(q);
        m.position.copy(c);
        m.renderOrder = 6;
        this.group.add(m);
      }
      const light = new PointLight("#b9a6ff", 1.2, 5, 1.8);
      light.position.copy(c);
      this.group.add(light);
      this.rings.push({ ring, halo, kick: 0, light, c, down });
      // On level ground beside a ring, a pair of standing stones mark the way.
      if (Math.abs(down.y) < 0.5) {
        const side = new Vector3(0, 1, 0).cross(down).normalize();
        for (const k of [-1, 1]) {
          const at = c.clone().addScaledVector(side, k * (s.half[2] / Q + 0.1)).addScaledVector(down, 0.9);
          const stone = new Mesh(new DodecahedronGeometry(0.42, 0), runeMat);
          stone.scale.set(0.8, 2.4, 0.7);
          stone.position.set(at.x, heightAt(at.x, at.z) + 0.8, at.z);
          stone.rotation.set(0.05 * k, k * 0.4, 0.06);
          this.group.add(stone);
        }
      }
    }
    this.motes = new GlowParticles(40 * stones.length, true);
    this.life = new Float32Array(this.motes.count).map(() => Math.random());
    this.group.add(this.motes.mesh);
  }

  /** Stone k just turned a lemming's world. */
  flare(k: number) {
    const r = this.rings[k];
    if (r) r.kick = 1;
  }

  update(dt: number) {
    for (const r of this.rings) {
      r.kick *= Math.exp(-dt * 2.2);
      r.ring.rotateZ(dt * (0.4 + r.kick * 3));
      r.halo.rotateZ(-dt * (0.7 + r.kick * 4));
      const s = 1 + r.kick * 0.25;
      r.ring.scale.setScalar(s);
      r.light.intensity = 1.2 + r.kick * 6;
    }
    // Sparkles drifting through each ring along its down.
    const P = this.motes.pos, C = this.motes.col, n = this.rings.length;
    for (let i = 0; i < this.motes.count; i++) {
      const r = this.rings[i % n]!;
      this.life[i] = (this.life[i]! + dt * 0.35) % 1;
      const l = this.life[i]!, a = i * 2.39 + l * 2;
      const u = new Vector3(Math.cos(a), Math.sin(a), 0).applyQuaternion(r.ring.quaternion).multiplyScalar(0.2 + 1.0 * ((i * 0.618) % 1));
      const p = r.c.clone().add(u).addScaledVector(r.down, (l - 0.5) * 2.2);
      P.set([p.x, p.y, p.z, 0.05 + r.kick * 0.04], i * 4);
      C.set([0.6 + 0.4 * Math.sin(i), 0.75, 1, Math.sin(l * Math.PI) * (0.55 + r.kick * 0.45)], i * 4);
    }
    this.motes.commit();
  }
}

/**
 * Under an island you can walk: soft violet sky-light bouncing up onto the underside, and
 * luminous motes drifting beneath it, so the upside-down walk reads (and feels a bit magic).
 */
export class UnderGlow {
  readonly group = new Group();
  private motes: GlowParticles;
  private seeds: Float32Array;
  constructor(def: { island: { cx: number; cz: number; rx: number; rz: number }; underAt?(x: number, z: number): number }) {
    const { cx, cz, rx, rz } = def.island;
    const under = def.underAt!(cx, cz);
    const bounce = new DirectionalLight("#b9a9ff", 1.4);
    bounce.position.set(cx + 4, under - 30, cz + 6);
    bounce.target.position.set(cx, under, cz);
    this.group.add(bounce, bounce.target);
    const warm = new PointLight("#ffcf8a", 3, 14, 1.4);
    warm.position.set(cx, under - 2.5, cz);
    this.group.add(warm);
    this.motes = new GlowParticles(120, true);
    this.seeds = new Float32Array(120 * 3).map(() => Math.random());
    this.group.add(this.motes.mesh);
    this.box = { cx, cz, rx, rz, under };
  }
  private box: { cx: number; cz: number; rx: number; rz: number; under: number };
  update(_dt: number, t: number) {
    const { cx, cz, rx, rz, under } = this.box, P = this.motes.pos, C = this.motes.col;
    for (let i = 0; i < this.motes.count; i++) {
      const a = this.seeds[i * 3]! * 6.283 + t * 0.05 * (0.5 + this.seeds[i * 3 + 1]!), r = Math.sqrt(this.seeds[i * 3 + 1]!) * 0.9;
      const y = under - 0.6 - this.seeds[i * 3 + 2]! * 4 + Math.sin(t * 0.4 + i) * 0.3;
      P.set([cx + Math.cos(a) * r * rx, y, cz + Math.sin(a) * r * rz, 0.05], i * 4);
      C.set([0.75, 0.7 + 0.2 * Math.sin(i), 1, 0.35 + 0.45 * Math.abs(Math.sin(t * 1.3 + i))], i * 4);
    }
    this.motes.commit();
  }
}
