import {
  BufferGeometry, Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshStandardMaterial, ShaderMaterial,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Mat, PHASE_A, PHASE_B, PHASE_BOTH, type VoxelGrid } from "@lr/sim";
import { hash3, type Palette } from "./palette";

/** Phase class of a voxel: shared by both worlds, or existing in only one. */
const CLASSES = [PHASE_BOTH, PHASE_A, PHASE_B] as const;
const MATS = [Mat.EARTH, Mat.STONE, Mat.BRICK, Mat.SAND, Mat.METAL, Mat.CRUMBLE] as const;

/**
 * Watercolor ghost: how the *other* phase looks. A desaturated, paper-grained wash
 * with darkened pigment edges and a noisy, bleeding alpha.
 */
export function watercolorMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uTint: { value: new Color("#9aa7e0") }, uReveal: { value: 1 }, uHatch: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying vec3 vView;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uTint;
      uniform float uReveal;
      uniform float uHatch;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying vec3 vView;
      float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float n3(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * n3(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), vView)), 2.0);
        float wash = fbm(vWorld * 1.3 + vec3(0.0, uTime * 0.05, 0.0));
        float grain = n3(vWorld * 18.0);
        vec3 base = mix(vec3(dot(vColor, vec3(0.333))), vColor, 0.35);
        vec3 col = mix(base, uTint, 0.45) * (0.92 + 0.12 * wash);
        col *= 1.0 - 0.28 * fres;
        float a = 0.18 + 0.32 * wash + 0.25 * fres;
        a *= smoothstep(0.15, 0.55, wash + 0.25 * grain) * uReveal;
        // Accessible mode: diagonal hatching so the other world never relies on colour alone.
        float hatch = step(0.5, fract((vWorld.x + vWorld.y + vWorld.z) * 3.0));
        col = mix(col, col * 0.55, hatch * uHatch);
        a = mix(a, max(a, 0.45), uHatch);
        if (a < 0.04) discard;
        gl_FragColor = vec4(col, a);
      }`,
  });
}

interface Bucket {
  mesh: InstancedMesh;
  cap: number;
}

export class Terrain {
  readonly group = new Group();
  private pal: Palette;
  private block: BufferGeometry;
  private cap: BufferGeometry;
  private crumbleBlock: BufferGeometry;
  private solidMats = new Map<number, MeshStandardMaterial>();
  private grassMat: MeshStandardMaterial;
  readonly ghost = watercolorMaterial();
  private buckets = new Map<string, Bucket>();
  viewPhase = 0;
  private deep: Color;

  constructor(pal: Palette) {
    this.pal = pal;
    this.deep = new Color(pal.earth).lerp(new Color(pal.stone), 0.35).offsetHSL(-0.02, 0.05, -0.12);
    this.block = new RoundedBoxGeometry(0.97, 0.97, 0.97, 3, 0.13);
    this.crumbleBlock = new RoundedBoxGeometry(0.86, 0.9, 0.86, 2, 0.2);
    this.cap = new RoundedBoxGeometry(1.0, 0.3, 1.0, 3, 0.12);
    this.cap.translate(0, 0.37, 0);
    for (const m of MATS) {
      const isMetal = m === Mat.METAL || (m === Mat.STONE && pal.metalness > 0.3);
      this.solidMats.set(m, new MeshStandardMaterial({ roughness: isMetal ? pal.roughness : 0.9, metalness: isMetal ? pal.metalness : 0.0 }));
    }
    this.grassMat = new MeshStandardMaterial({ roughness: 0.95 });
  }

  private matColor(m: number): string {
    const p = this.pal;
    return m === Mat.EARTH ? p.earth : m === Mat.STONE ? p.stone : m === Mat.BRICK ? p.brick : m === Mat.SAND ? p.sand : m === Mat.CRUMBLE ? "#e2cfae" : p.metal;
  }

  private bucket(key: string, geo: BufferGeometry, mat: Material, need: number): InstancedMesh {
    let b = this.buckets.get(key);
    if (!b || b.cap < need) {
      if (b) {
        this.group.remove(b.mesh);
        b.mesh.dispose();
      }
      const cap = Math.max(16, Math.ceil(need * 1.3));
      const mesh = new InstancedMesh(geo, mat, cap);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.phaseClass = Number(key.split(":")[1]);
      this.group.add(mesh);
      b = { mesh, cap };
      this.buckets.set(key, b);
    }
    return b.mesh;
  }

  /** Rebuild every instance buffer from the grid. At diorama scale this is well under a millisecond. */
  rebuild(g: VoxelGrid): void {
    type Item = { x: number; y: number; z: number; m: number };
    const lists = new Map<string, Item[]>();
    const push = (k: string, it: Item) => {
      let l = lists.get(k);
      if (!l) lists.set(k, (l = []));
      l.push(it);
    };
    const air = (x: number, y: number, z: number, cls: number) => {
      if (!g.inBounds(x, y, z)) return true;
      const i = g.index(x, y, z);
      return g.mat[i] === Mat.AIR || g.phase[i] !== cls;
    };
    for (let y = 0; y < g.sy; y++)
      for (let z = 0; z < g.sz; z++)
        for (let x = 0; x < g.sx; x++) {
          const i = g.index(x, y, z);
          const m = g.mat[i]!;
          if (m === Mat.AIR) continue;
          const cls = g.phase[i]!;
          const exposed = air(x + 1, y, z, cls) || air(x - 1, y, z, cls) || air(x, y + 1, z, cls) || air(x, y - 1, z, cls) || air(x, y, z + 1, cls) || air(x, y, z - 1, cls);
          if (!exposed) continue;
          push(`b${m}:${cls}`, { x, y, z, m });
          if ((m === Mat.EARTH || m === Mat.SAND) && air(x, y + 1, z, cls)) push(`g${m}:${cls}`, { x, y, z, m });
        }

    const mtx = new Matrix4();
    const c = new Color();
    const used = new Set<string>();
    for (const [key, items] of lists) {
      used.add(key);
      const isCap = key[0] === "g";
      const m = Number(key.slice(1, key.indexOf(":")));
      const cls = Number(key.split(":")[1]);
      const baseMat = isCap ? this.grassMat : this.solidMats.get(m)!;
      const mesh = this.bucket(key, isCap ? this.cap : m === Mat.CRUMBLE ? this.crumbleBlock : this.block, baseMat, items.length);
      mesh.count = items.length;
      items.forEach((it, k) => {
        mtx.makeTranslation(it.x + 0.5, it.y + 0.5, it.z + 0.5);
        mesh.setMatrixAt(k, mtx);
        const r = hash3(it.x, it.y, it.z);
        if (isCap) c.set(m === Mat.SAND ? this.pal.sand : r < 0.35 ? this.pal.grassAlt : this.pal.grass);
        else c.set(this.matColor(m));
        // Strata: blocks get warmer and deeper the further they are below the surface of their column.
        let depth = 0;
        if (!isCap) while (depth < 8 && g.inBounds(it.x, it.y + depth + 1, it.z) && g.mat[g.index(it.x, it.y + depth + 1, it.z)] !== Mat.AIR) depth++;
        if (!isCap && m === Mat.EARTH) c.lerp(this.deep, Math.min(0.65, depth * 0.11));
        const band = !isCap && (it.y % 3 === 0) ? 0.96 : 1;
        const shade = (0.94 + r * 0.09) * band;
        c.multiplyScalar(shade);
        mesh.setColorAt(k, c);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.userData.phaseClass = cls;
      mesh.userData.solidMat = baseMat;
    }
    for (const [key, b] of this.buckets) if (!used.has(key)) b.mesh.count = 0;
    this.applyPhase();
  }

  setAccessible(on: boolean): void {
    this.ghost.uniforms.uHatch!.value = on ? 1 : 0;
    this.ghost.uniforms.uTint!.value.set(on ? "#ffb347" : "#9aa7e0");
  }

  setViewPhase(p: number): void {
    this.viewPhase = p;
    this.applyPhase();
  }

  private applyPhase(): void {
    const viewBit = this.viewPhase === 0 ? PHASE_A : PHASE_B;
    for (const b of this.buckets.values()) {
      const cls = b.mesh.userData.phaseClass as number;
      const visibleSolid = cls === PHASE_BOTH || cls === viewBit;
      b.mesh.material = visibleSolid ? (b.mesh.userData.solidMat as Material) : this.ghost;
      b.mesh.castShadow = visibleSolid;
      b.mesh.renderOrder = visibleSolid ? 0 : 2;
    }
  }

  /** True if the level has phase-specific voxels at all (to show the Tab hint). */
  hasPhases(): boolean {
    for (const k of this.buckets.keys()) if (!k.endsWith(`:${PHASE_BOTH}`) && this.buckets.get(k)!.mesh.count > 0) return true;
    return false;
  }

  update(t: number): void {
    this.ghost.uniforms.uTime!.value = t;
  }

  dispose(): void {
    for (const b of this.buckets.values()) b.mesh.dispose();
    this.block.dispose();
    this.cap.dispose();
  }
}
