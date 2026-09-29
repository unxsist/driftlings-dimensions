import {
  CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardNodeMaterial, Quaternion, Vector3, type BufferGeometry, type Object3D,
} from "three/webgpu";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { abs, atan, color, float, mix, mx_noise_float, normalWorld, positionLocal, smoothstep, sin, vec3 } from "three/tsl";
import { fbm } from "@lr/field";
import { BodyKind, BodyState, type Sim2 } from "@lr/sim2";

const Q = 1024;
const UP = new Vector3(0, 1, 0);

/** A lumpy mossy boulder: a displaced icosphere, stone below, moss where it faces up. */
function boulderMesh(r: number): Mesh {
  const g = new IcosahedronGeometry(r, 5);
  const p = g.attributes.position!;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize();
    const k = 1 + (fbm(n.x * 1.7 + 3, n.y * 1.7, n.z * 1.7, 3) - 0.5) * 0.28;
    v.copy(n.multiplyScalar(r * k));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const m = new MeshStandardNodeMaterial({ roughness: 0.92 });
  const grain = mx_noise_float(positionLocal.mul(6)).mul(0.5).add(0.5);
  const stone = mix(color("#8d8578"), color("#b3aa9b"), grain);
  // Moss on the upper side in world space, so it tumbles round as the rock rolls.
  const mossy = smoothstep(0.15, 0.7, normalWorld.y.add(mx_noise_float(positionLocal.mul(3)).mul(0.35)));
  m.colorNode = mix(stone, mix(color("#5f8a3a"), color("#86ad4c"), grain), mossy.mul(0.85));
  const mesh = new Mesh(g, m);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A felled log lying along local Z: bark all round, pale rings on the cut ends. */
function logMesh(r: number, halfLen: number): Group {
  const g = new Group();
  const bark = new MeshStandardNodeMaterial({ roughness: 0.95 });
  const ridges = abs(sin(atan(positionLocal.x, positionLocal.z).mul(22).add(mx_noise_float(positionLocal.mul(vec3(2, 0.6, 2))).mul(3))));
  bark.colorNode = mix(color("#4a3322"), color("#7a5a3e"), ridges.mul(0.7).add(mx_noise_float(positionLocal.mul(9)).mul(0.15)));
  const body = new Mesh(new CylinderGeometry(r, r * 0.97, halfLen * 2, 28, 6), bark);
  body.rotation.x = Math.PI / 2;
  const endMat = new MeshStandardNodeMaterial({ roughness: 0.85 });
  const rr = positionLocal.x.mul(positionLocal.x).add(positionLocal.z.mul(positionLocal.z)).sqrt();
  endMat.colorNode = mix(color("#c9a574"), color("#a8834f"), abs(sin(rr.mul(60))).mul(0.6));
  for (const s of [-1, 1]) {
    const end = new Mesh(new CylinderGeometry(r * 0.92, r * 0.92, 0.02, 28), endMat);
    end.rotation.x = Math.PI / 2;
    end.position.z = s * halfLen;
    g.add(end);
  }
  g.add(body);
  g.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = (o as Mesh).receiveShadow = true) : null));
  return g;
}

function stoneMat() {
  const m = new MeshStandardNodeMaterial({ roughness: 0.9 });
  m.colorNode = mix(color("#8e877c"), color("#aaa192"), mx_noise_float(positionLocal.mul(5)).mul(0.5).add(0.5));
  return m;
}

function woodMat(hex = "#9c6a3e") {
  const m = new MeshStandardNodeMaterial({ roughness: 0.8 });
  m.colorNode = color(hex).mul(float(0.85).add(mx_noise_float(positionLocal.mul(vec3(40, 3, 3))).mul(0.15)));
  return m;
}

interface View {
  root: Object3D;
  /** The part that spins (boulder/log) or tilts (seesaw plank). */
  spin: Object3D;
  prev: Vector3;
  cur: Vector3;
  shown: Vector3;
}

/**
 * Draws the sim's physics bodies, interpolated between ticks. Boulders and logs roll by the
 * distance they cover, so what you see matches how fast they're going.
 */
export class BodyViews {
  readonly group = new Group();
  private views: View[] = [];

  constructor(sim: Sim2) {
    const B = sim.bodies;
    for (let i = 0; i < B.n; i++) {
      const root = new Group();
      let spin: Object3D = root;
      switch (B.kind[i]) {
        case BodyKind.BOULDER:
          spin = boulderMesh(B.r[i]! / Q);
          root.add(spin);
          break;
        case BodyKind.LOG: {
          spin = logMesh(B.r[i]! / Q, B.len[i]! / Q);
          root.add(spin);
          root.rotation.y = (B.axis[i]! / 4096) * Math.PI * 2;
          break;
        }
        case BodyKind.BLOCK: {
          const m = new Mesh(new RoundedBoxGeometry((B.hx[i]! * 2) / Q, (B.hy[i]! * 2) / Q, (B.hz[i]! * 2) / Q, 3, 0.08) as BufferGeometry, stoneMat());
          m.castShadow = m.receiveShadow = true;
          root.add(m);
          break;
        }
        case BodyKind.SEESAW: {
          const L = B.len[i]! / Q;
          const plank = new Group();
          const board = new Mesh(new RoundedBoxGeometry(0.9, 0.22, L * 2, 2, 0.05) as BufferGeometry, woodMat());
          board.position.y = 0.0;
          board.castShadow = board.receiveShadow = true;
          plank.add(board);
          const post = new Mesh(new CylinderGeometry(0.12, 0.3, 0.95, 5), woodMat("#6b4526"));
          post.position.y = -0.52;
          post.castShadow = true;
          root.add(post, plank);
          root.rotation.y = (B.axis[i]! / 4096) * Math.PI * 2;
          spin = plank;
          break;
        }
      }
      const p = new Vector3(B.x(i) / Q, B.y(i) / Q, B.z(i) / Q);
      root.position.copy(p);
      this.group.add(root);
      this.views.push({ root, spin, prev: p.clone(), cur: p.clone(), shown: p.clone() });
    }
  }

  /** Call right before each sim.step(). */
  beforeStep(sim: Sim2) {
    const B = sim.bodies;
    this.views.forEach((v, i) => {
      v.prev.copy(v.cur);
      v.cur.set(B.x(i) / Q, B.y(i) / Q, B.z(i) / Q);
    });
  }

  /** Snap to the sim (restart / rewind). */
  reset(sim: Sim2) {
    const B = sim.bodies;
    this.views.forEach((v, i) => {
      v.cur.set(B.x(i) / Q, B.y(i) / Q, B.z(i) / Q);
      v.prev.copy(v.cur);
      v.shown.copy(v.cur);
      v.root.position.copy(v.cur);
      v.spin.quaternion.identity();
    });
  }

  update(sim: Sim2, alpha: number) {
    const B = sim.bodies;
    const q = new Quaternion();
    this.views.forEach((v, i) => {
      const st = B.state[i];
      v.root.visible = st !== BodyState.GONE || B.kind[i] === BodyKind.LOG;
      if (B.kind[i] === BodyKind.BLOCK && st === BodyState.GONE) v.root.visible = false;
      if (B.kind[i] === BodyKind.SEESAW) {
        v.spin.rotation.x = -(B.tilt[i]! / 4096) * Math.PI * 2;
        return;
      }
      const p = v.prev.clone().lerp(v.cur, alpha);
      const d = p.clone().sub(v.shown);
      v.shown.copy(p);
      v.root.position.copy(p);
      const r = B.r[i]! / Q;
      if (!r) return;
      d.y = 0;
      const dist = d.length();
      if (dist < 1e-5 || dist > 2) return;
      if (B.kind[i] === BodyKind.LOG) {
        // Roll about the log's own axis (local Z), signed by which way it's going.
        const a = (B.axis[i]! / 4096) * Math.PI * 2;
        const across = new Vector3(Math.cos(a), 0, -Math.sin(a));
        v.spin.rotateZ(-(d.dot(across) / r));
      } else {
        const axis = new Vector3().crossVectors(UP, d).normalize();
        v.spin.quaternion.premultiply(q.setFromAxisAngle(axis, dist / r));
      }
    });
  }
}
