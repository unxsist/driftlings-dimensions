import { ConeGeometry, Group, Mesh, MeshStandardNodeMaterial, SphereGeometry, Vector3 } from "three/webgpu";
import { color, float, mx_noise_float, positionLocal } from "three/tsl";
import type { Level2, Sim2 } from "@lr/sim2";

const Q = 1024;

function felt(hex: string) {
  const m = new MeshStandardNodeMaterial({ roughness: 0.95 });
  m.colorNode = color(hex).mul(float(0.9).add(mx_noise_float(positionLocal.mul(50)).mul(0.1)));
  return m;
}

/** A felt hedgehog: a round spiny back, a pointy face with a pink nose, little feet. */
function hedgehog(): Group {
  const g = new Group();
  const body = new Mesh(new SphereGeometry(0.28, 20, 14), felt("#8a6a4c"));
  body.scale.set(1, 0.72, 1.25);
  body.position.y = 0.2;
  const spikeMat = felt("#5b4331");
  for (let k = 0; k < 46; k++) {
    // Spikes over the upper back, pointing outward and backward.
    const u = (k * 0.618) % 1, v = (k * 0.382) % 1;
    const th = u * Math.PI * 2, ph = 0.2 + v * 1.0;
    const dir = new Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th) - 0.5).normalize();
    if (dir.z > 0.55) continue;
    const s = new Mesh(new ConeGeometry(0.035, 0.16, 5), spikeMat);
    s.position.set(dir.x * 0.26, 0.2 + dir.y * 0.19, dir.z * 0.3);
    s.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
    g.add(s);
  }
  const face = new Mesh(new ConeGeometry(0.13, 0.26, 14), felt("#e7cfae"));
  face.rotation.x = Math.PI / 2;
  face.position.set(0, 0.17, 0.36);
  const nose = new Mesh(new SphereGeometry(0.035, 10, 8), felt("#e98fa0"));
  nose.position.set(0, 0.17, 0.5);
  for (const sx of [-1, 1]) {
    const eye = new Mesh(new SphereGeometry(0.02, 8, 6), felt("#2a1c14"));
    eye.position.set(sx * 0.06, 0.23, 0.38);
    g.add(eye);
  }
  g.add(body, face, nose);
  g.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = true) : null));
  return g;
}

/** Draws the sim's passers-by (hedgehogs), waddling along between ticks. */
export class CritterViews {
  readonly group = new Group();
  private views: { g: Group; prev: Vector3; cur: Vector3 }[] = [];

  constructor(private level: Level2, private heightAt: (x: number, z: number) => number) {
    for (const c of level.critters ?? []) {
      const g = hedgehog();
      g.visible = false;
      g.rotation.y = Math.atan2(c.b[0] - c.a[0], c.b[2] - c.a[2]);
      this.group.add(g);
      this.views.push({ g, prev: new Vector3(), cur: new Vector3() });
    }
  }

  beforeStep(sim: Sim2) {
    this.views.forEach((v, k) => {
      v.prev.copy(v.cur);
      v.cur.set(sim.critters.x[k]! / Q, 0, sim.critters.z[k]! / Q);
      if (!sim.critters.on[k]) v.prev.copy(v.cur);
    });
  }

  update(sim: Sim2, alpha: number, t: number) {
    this.views.forEach((v, k) => {
      v.g.visible = sim.critters.on[k] === 1;
      if (!v.g.visible) return;
      const p = v.prev.clone().lerp(v.cur, alpha);
      // A little side-to-side waddle.
      v.g.position.set(p.x, this.heightAt(p.x, p.z) + Math.abs(Math.sin(t * 9)) * 0.03, p.z);
      v.g.rotation.z = Math.sin(t * 9) * 0.06;
    });
  }
}
