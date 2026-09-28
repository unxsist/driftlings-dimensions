import {
  BufferGeometry, Color, ConeGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial,
  PlaneGeometry, Quaternion, SphereGeometry, Vector3, Vector4, type IUniform,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Mat, type Level, type VoxelGrid } from "@lr/sim";
import { hash3, type Palette } from "./palette";

const MAX_LEM = 32;
const ni = (g: BufferGeometry): BufferGeometry => (g.index ? g.toNonIndexed() : g);

/** Shared uniforms: wind time and nearby lemming positions (grass parts around them). */
export const windUniforms: { uTime: IUniform<number>; uLem: IUniform<Vector4[]> } = {
  uTime: { value: 0 },
  uLem: { value: Array.from({ length: MAX_LEM }, () => new Vector4(0, -999, 0, 0)) },
};

function windify(mat: MeshStandardMaterial, strength: number) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.uniforms.uLem = windUniforms.uLem;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uTime;\nuniform vec4 uLem[${MAX_LEM}];`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          float hgt = clamp(position.y * 3.0, 0.0, 1.0);
          float w = sin(uTime * 1.7 + wp.x * 0.6 + wp.z * 0.4) * 0.5 + sin(uTime * 3.1 + wp.x * 1.3) * 0.2;
          vec3 push = vec3(w * ${strength.toFixed(3)}, 0.0, w * ${(strength * 0.5).toFixed(3)});
          for (int i = 0; i < ${MAX_LEM}; i++) {
            vec3 d = wp.xyz - uLem[i].xyz;
            float dist = length(d.xz);
            float f = (1.0 - smoothstep(0.0, 0.55, dist)) * step(abs(d.y), 0.9);
            push.xz += normalize(d.xz + 0.0001) * f * 0.22;
            push.y -= f * 0.06;
          }
          transformed += push * hgt;
        }`,
      );
  };
}

function bladeTuft(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const b = new ConeGeometry(0.035, 0.22 + (k % 3) * 0.05, 3, 1);
    b.translate(0, 0.11, 0);
    b.rotateZ((k - 2) * 0.22);
    b.rotateY(k * 1.3);
    b.translate(Math.sin(k * 2.1) * 0.06, 0, Math.cos(k * 2.1) * 0.06);
    parts.push(ni(b));
  }
  return mergeGeometries(parts)!;
}

function flowerGeo(): BufferGeometry {
  const stem = new ConeGeometry(0.012, 0.22, 3);
  stem.translate(0, 0.11, 0);
  const head = new IcosahedronGeometry(0.045, 0);
  head.translate(0, 0.23, 0);
  return mergeGeometries([ni(stem), ni(head)])!;
}

function bushGeo(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const blobs: [number, number, number, number][] = [[0, 0.18, 0, 0.24], [0.16, 0.13, 0.05, 0.17], [-0.14, 0.12, -0.04, 0.16], [0.03, 0.3, -0.03, 0.15]];
  for (const [x, y, z, r] of blobs) {
    const s = new IcosahedronGeometry(r, 1);
    s.translate(x, y, z);
    parts.push(ni(s));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** Cells the lemmings will plausibly walk: never put bushes there. */
function laneCells(level: Level): Set<string> {
  const s = new Set<string>();
  const add = (p: readonly number[]) => {
    for (let dx = -30; dx <= 30; dx++) s.add(`${p[0]! + dx},${p[2]}`);
    for (let dz = -30; dz <= 30; dz++) s.add(`${p[0]},${p[2]! + dz}`);
  };
  level.entrances.forEach((e) => add(e.pos));
  level.exits.forEach((e) => add(e.pos));
  (level.hazards ?? []).forEach((h) => add(h.pos));
  return s;
}

export class Foliage {
  readonly group = new Group();
  private grass: InstancedMesh;
  private flowers: InstancedMesh;
  private bushes: InstancedMesh;
  private level: Level;
  private pal: Palette;

  constructor(level: Level, pal: Palette) {
    this.level = level;
    this.pal = pal;
    const gm = new MeshStandardMaterial({ roughness: 1 });
    windify(gm, 0.07);
    const fm = new MeshStandardMaterial({ roughness: 0.8 });
    windify(fm, 0.05);
    const bm = new MeshStandardMaterial({ roughness: 0.95 });
    windify(bm, 0.015);
    this.grass = new InstancedMesh(bladeTuft(), gm, 4000);
    this.flowers = new InstancedMesh(flowerGeo(), fm, 1500);
    this.bushes = new InstancedMesh(bushGeo(), bm, 400);
    for (const m of [this.grass, this.flowers, this.bushes]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      m.receiveShadow = true;
      this.group.add(m);
    }
    this.bushes.castShadow = true;
  }

  /** Scatter decorations on exposed grass tops. Rebuilt when terrain changes (dug grass loses its tufts). */
  rebuild(g: VoxelGrid) {
    const lanes = laneCells(this.level);
    let ng = 0, nf = 0, nb = 0;
    const m = new Matrix4(), q = new Quaternion(), s = new Vector3(), p = new Vector3(), c = new Color();
    const yAxis = new Vector3(0, 1, 0);
    const grassC = new Color(this.pal.foliage);
    for (let y = 0; y < g.sy - 1; y++)
      for (let z = 0; z < g.sz; z++)
        for (let x = 0; x < g.sx; x++) {
          if (g.get(x, y, z) !== Mat.EARTH || g.get(x, y + 1, z) !== Mat.AIR) continue;
          const onLane = lanes.has(`${x},${z}`);
          const r = hash3(x, y, z, 7);
          const tufts = onLane ? 2 : 4;
          for (let k = 0; k < tufts && ng < 4000; k++) {
            const rx = hash3(x, y, z, 11 + k), rz = hash3(x, y, z, 23 + k);
            p.set(x + 0.15 + rx * 0.7, y + 1.02, z + 0.15 + rz * 0.7);
            q.setFromAxisAngle(yAxis, rx * 6.28);
            const sc = 0.7 + hash3(x, y, z, 31 + k) * 0.6;
            s.set(sc, sc, sc);
            m.compose(p, q, s);
            this.grass.setMatrixAt(ng, m);
            this.grass.setColorAt(ng, c.copy(grassC).multiplyScalar(0.9 + rz * 0.2));
            ng++;
          }
          if (r < (onLane ? 0.12 : 0.35) && nf < 1500) {
            const n = 1 + Math.floor(hash3(x, y, z, 41) * 3);
            for (let k = 0; k < n && nf < 1500; k++) {
              const rx = hash3(x, y, z, 51 + k), rz = hash3(x, y, z, 61 + k);
              p.set(x + 0.1 + rx * 0.8, y + 1.0, z + 0.1 + rz * 0.8);
              q.setFromAxisAngle(yAxis, rx * 6.28);
              const sc = 0.8 + rz * 0.5;
              s.set(sc, sc, sc);
              m.compose(p, q, s);
              this.flowers.setMatrixAt(nf, m);
              this.flowers.setColorAt(nf, c.set(this.pal.flowers[Math.floor(rx * this.pal.flowers.length)]!));
              nf++;
            }
          }
          if (!onLane && r > 0.86 && nb < 400) {
            p.set(x + 0.5, y + 1.0, z + 0.5);
            q.setFromAxisAngle(yAxis, r * 20);
            const sc = 0.8 + hash3(x, y, z, 71) * 0.6;
            s.set(sc, sc * (0.8 + r * 0.3), sc);
            m.compose(p, q, s);
            this.bushes.setMatrixAt(nb, m);
            this.bushes.setColorAt(nb, c.copy(grassC).multiplyScalar(0.8 + hash3(x, y, z, 81) * 0.25));
            nb++;
          }
        }
    this.grass.count = ng;
    this.flowers.count = nf;
    this.bushes.count = nb;
    for (const im of [this.grass, this.flowers, this.bushes]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  static setLemmings(positions: Vector3[]) {
    const arr = windUniforms.uLem.value;
    for (let k = 0; k < MAX_LEM; k++) {
      const p = positions[k];
      if (p) arr[k]!.set(p.x, p.y - 0.3, p.z, 1);
      else arr[k]!.set(0, -999, 0, 0);
    }
  }
}

export { PlaneGeometry, SphereGeometry };
