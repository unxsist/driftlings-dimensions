import {
  ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardNodeMaterial, PlaneGeometry, Vector3, type Object3D,
} from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { color, mx_noise_float, positionLocal, float, vec3 } from "three/tsl";

const Q = 1024;

/** Felt-ish material: rough with soft fibre noise (props share the driftlings' handmade look). */
function felt(hex: string, rough = 0.95) {
  const m = new MeshStandardNodeMaterial({ roughness: rough });
  m.colorNode = color(hex).mul(float(0.9).add(mx_noise_float(positionLocal.mul(60)).mul(0.1)));
  return m;
}
function wood(hex = "#9c6a3e") {
  const m = new MeshStandardNodeMaterial({ roughness: 0.8 });
  // Grain: stretched noise along the board.
  m.colorNode = color(hex).mul(float(0.85).add(mx_noise_float(positionLocal.mul(vec3(3, 40, 40))).mul(0.15)));
  return m;
}

/** The entrance: a floating wooden trapdoor with a felt awning; doors swing open on the first spawn. */
export class Entrance {
  readonly group = new Group();
  private doors: Object3D[] = [];
  open = 0;

  constructor(pos: Vector3, heading: number) {
    const g = this.group;
    const frame = new Mesh(new RoundedBoxGeometry(1.25, 0.2, 1.25, 3, 0.06), wood("#a8743f"));
    const roof = new Mesh(new ConeGeometry(0.95, 0.55, 4, 1), felt("#6fa0d8"));
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.38;
    const trim = new Mesh(new CylinderGeometry(0.97, 0.97, 0.06, 4, 1, true), felt("#f3e6cf"));
    trim.rotation.y = Math.PI / 4;
    trim.position.y = 0.12;
    for (const m of [frame, roof, trim]) {
      m.castShadow = true;
      g.add(m);
    }
    for (const side of [-1, 1]) {
      const pivot = new Group();
      pivot.position.set(side * 0.52, -0.1, 0);
      const d = new Mesh(new RoundedBoxGeometry(0.52, 0.05, 0.95, 2, 0.02), wood("#8a5a33"));
      d.position.x = -side * 0.26;
      d.castShadow = true;
      pivot.add(d);
      g.add(pivot);
      this.doors.push(pivot);
    }
    g.position.set(pos.x, pos.y + 0.55, pos.z);
    g.rotation.y = (heading / 4096) * Math.PI * 2;
  }

  update(t: number, dt: number) {
    this.doors.forEach((d, k) => {
      const side = k === 0 ? -1 : 1;
      d.rotation.z += (side * this.open * 1.8 - d.rotation.z) * Math.min(1, dt * 4);
    });
    this.group.position.y += Math.sin(t * 1.4) * 0.0015;
  }
}

/** The exit: a round felt cottage with a warm glowing doorway and a little pennant. */
export class ExitHouse {
  readonly group = new Group();
  private flag: Mesh;
  private glow: MeshStandardNodeMaterial;

  constructor(pos: Vector3, facing: number) {
    const g = this.group;
    const body = new Mesh(new CylinderGeometry(0.62, 0.7, 1.0, 28), felt("#f3e6cf"));
    body.position.y = 0.5;
    const roof = new Mesh(new ConeGeometry(0.92, 0.9, 28), felt("#d9785a"));
    roof.position.y = 1.4;
    const band = new Mesh(new CylinderGeometry(0.72, 0.72, 0.08, 28, 1, true), felt("#e8b64a"));
    band.position.y = 0.96;
    this.glow = new MeshStandardNodeMaterial({ color: "#3a2418", emissive: "#ffc27a", emissiveIntensity: 2.2, roughness: 1 });
    const door = new Mesh(new PlaneGeometry(0.44, 0.66), this.glow);
    door.position.set(0, 0.34, 0.66);
    const pole = new Mesh(new CylinderGeometry(0.015, 0.015, 0.6, 6), wood("#6b4526"));
    pole.position.y = 2.05;
    this.flag = new Mesh(new PlaneGeometry(0.34, 0.2), felt("#6fa0d8"));
    (this.flag.material as MeshStandardNodeMaterial).side = DoubleSide;
    this.flag.position.set(0.17, 2.24, 0);
    const lamp = new LocalLight("#ffc27a", 3.5, 4, 1.6);
    lamp.position.set(0, 0.5, 0.95);
    for (const m of [body, roof, band, pole]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    g.add(body, roof, band, door, pole, this.flag, lamp);
    g.position.copy(pos).add(new Vector3(0, -0.06, 0));
    // The door faces the way driftlings arrive.
    g.rotation.y = (facing / 4096) * Math.PI * 2 + Math.PI;
  }

  update(t: number, cheer: number) {
    this.flag.rotation.y = Math.sin(t * 3) * 0.35;
    this.glow.emissiveIntensity = 2.2 + cheer * 3;
  }
}

/** Builder planks: wooden steps laid in place, springing out to their size. */
export class Planks {
  readonly group = new Group();
  private src: Object3D;
  private items: { m: Object3D; k: number; v: number; t: number }[] = [];

  constructor(plankMesh: Object3D) {
    this.src = plankMesh;
  }

  /** A plank like the ones builders lay (to draw once while loading: see gfx/warmUp.ts). */
  specimen(): Object3D {
    const m = this.src.clone();
    m.traverse((o) => {
      if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    return m;
  }

  /** `settled`: place it already at rest (rebuilding planks after a rewind). */
  add(pos: [number, number, number], heading: number, settled = false) {
    const m = this.src.clone();
    m.rotation.y = (heading / 4096) * Math.PI * 2;
    const y = pos[1] / Q - 0.13;
    // In place at once, springing out to its full size (dropped in from above, it fell through
    // the builder's feet: the builder stands where it's laid).
    m.position.set(pos[0] / Q, y, pos[2] / Q);
    m.userData.deck = true;
    m.traverse((o) => {
      if ((o as Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.group.add(m);
    const it = { m, k: settled ? 1 : 0.55, v: 0, t: settled ? 2 : 0 };
    this.items.push(it);
    this.size(it);
  }

  /** A plank at `k` of its size (along its length and across; never thicker than it is). */
  private size(it: { m: Object3D; k: number }) {
    it.m.scale.set(2.2 * it.k, 1.2 * Math.min(1, it.k), 1.05 * it.k);
  }

  update(dt: number) {
    for (const it of this.items) {
      if (it.t > 1.5) continue;
      it.t += dt;
      const x = it.k - 1;
      it.v += (-x * 220 - it.v * 14) * dt;
      it.k += it.v * dt;
      if (it.t > 1.5) it.k = 1;
      this.size(it);
    }
  }

  clear() {
    for (const it of this.items) this.group.remove(it.m);
    this.items = [];
  }
}
