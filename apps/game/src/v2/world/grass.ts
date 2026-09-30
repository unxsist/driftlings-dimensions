import { cutawayOpacity } from "../gfx/cutaway";
import { grassGlow, palette } from "./theme";
import { fade } from "../gfx/tslUtil";
import {
  BufferAttribute, DataTexture, DoubleSide, FloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardNodeMaterial, NearestFilter, RGBAFormat, Vector3,
} from "three/webgpu";
import {
  Fn, attribute, vec4, color, cos, dot, float, max, mix, mx_noise_float, normalize, positionGeometry, pow, transformNormalToView, texture, vec2, sin, smoothstep, time, uniform, vec3, Loop, int, length, clamp,
} from "three/tsl";

const SEGMENTS = 5;
export const MAX_TRAMPLERS = 32;

/** Tapered blade strip, 0..1 tall, centred on x = 0. */
function bladeGeometry(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const w = 0.5 * Math.sqrt(1 - t * 0.92);
    pos.push(-w, t, 0, w, t, 0);
    if (i < SEGMENTS) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

/**
 * GPU-instanced grass: each blade is placed/rotated/bent in the vertex shader. Wind is
 * layered noise; lemmings part the grass as they walk (a small uniform array of positions).
 * Tips pick up a warm backlit glow when the sun is behind them, which feeds the bloom.
 */
export class Grass {
  readonly mesh: Mesh;
  /** Row 0: lemming positions (tramplers). Row 1: carved craters (xyz + radius). Float texture = reliable per-frame upload. */
  private data = new Float32Array(MAX_TRAMPLERS * 2 * 4);
  private tex = new DataTexture(this.data, MAX_TRAMPLERS, 2, RGBAFormat, FloatType);
  readonly sunDir = uniform(new Vector3(0, 1, 0));
  readonly wind = uniform(1);
  private holeN = 0;

  private total: number;
  private geo!: InstancedBufferGeometry;

  constructor(blades: Float32Array, shapes: Float32Array) {
    // Shuffle the blades (deterministically) so any leading share of them is spread evenly:
    // the density setting just draws fewer.
    const n = blades.length / 4;
    let shuffleSeed = 777;
    const rnd = () => ((shuffleSeed = (Math.imul(shuffleSeed, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      for (let k = 0; k < 4; k++) {
        const a = blades[i * 4 + k]!, b = shapes[i * 4 + k]!;
        blades[i * 4 + k] = blades[j * 4 + k]!;
        blades[j * 4 + k] = a;
        shapes[i * 4 + k] = shapes[j * 4 + k]!;
        shapes[j * 4 + k] = b;
      }
    }
    this.total = n;
    for (let i = 0; i < MAX_TRAMPLERS * 2; i++) this.data.set([0, -999, 0, 0], i * 4);
    this.tex.magFilter = this.tex.minFilter = NearestFilter;
    this.tex.needsUpdate = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tap = (i: any, row: number) => texture(this.tex, vec2(float(i).add(0.5).div(MAX_TRAMPLERS), (row + 0.5) / 2));
    const geo = bladeGeometry();
    geo.setAttribute("aBlade", new InstancedBufferAttribute(blades, 4));
    geo.setAttribute("aShape", new InstancedBufferAttribute(shapes, 4));
    geo.instanceCount = blades.length / 4;
    this.geo = geo;

    const mat = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.75 });
    const blade = attribute("aBlade", "vec4"); // xyz root, w = yaw
    const shape = attribute("aShape", "vec4"); // x = height, y = width, z = lean, w = hue seed
    const t = positionGeometry.y; // 0..1 along the blade (undisplaced)
    const h = shape.x;
    const root = blade.xyz;

    // Wind: two octaves of travelling noise, stronger at the tip.
    const wp = root.mul(0.35).add(vec3(time.mul(0.55), 0, time.mul(0.3)));
    const gust = mx_noise_float(wp).mul(0.8).add(mx_noise_float(root.mul(1.7).add(vec3(time.mul(1.4), 0, 0))).mul(0.25));
    const bendAmt = shape.z.add(gust.mul(0.5).mul(this.wind));
    const windDir = vec3(0.8, 0, 0.6);

    // Trampling (bend away from lemmings) and crater removal: loops must live inside Fn().
    const holetest = new URLSearchParams(location.search).has("holetest");
    const effects = Fn(() => {
      const push = vec3(0).toVar();
      const alive = float(1).toVar();
      Loop(int(MAX_TRAMPLERS), ({ i }) => {
        const p = tap(i, 0);
        const dxz = vec3(root.x.sub(p.x), 0, root.z.sub(p.z));
        const d = length(dxz);
        const f = fade(0.55, 0.0, d).mul(fade(1.2, 0.2, root.y.sub(p.y).abs()));
        push.addAssign(normalize(dxz.add(vec3(0.0001, 0, 0))).mul(f));
        const hsph = holetest ? vec4(30, 15, 23, 100) : tap(i, 1);
        const dd = length(root.sub(vec3(hsph.x, hsph.y, hsph.z)));
        alive.mulAssign(fade(0.0, 0.3, dd.sub(hsph.w)));
      });
      return vec4(push, alive);
    });
    const fx = effects();
    const push = fx.xyz;
    const alive = fx.w;
    const yaw = blade.w;
    const local = vec3(positionGeometry.x.mul(shape.y).mul(alive), 0, 0);
    const rotated = vec3(local.x.mul(cos(yaw)), 0, local.x.mul(sin(yaw)));
    const curve = pow(t, float(1.8));
    const bend = windDir.mul(bendAmt).add(push.mul(1.3)).mul(curve).mul(h);
    const flatten = float(1).sub(clamp(length(push), 0, 1).mul(0.55));
    mat.positionNode = root.add(rotated).add(vec3(0, t.mul(h).mul(flatten).mul(alive), 0)).add(bend.mul(alive));

    // Colour: dark rich roots to sunlit yellow-green tips, per-blade hue variation.
    const seed = shape.w;
    const rootCol = mix(palette.bladeRootA, palette.bladeRootB, seed);
    const tipCol = mix(palette.bladeTipA, palette.bladeTipB, seed.mul(seed));
    const dry = mix(tipCol, palette.bladeDry, smoothstep(0.9, 1.0, seed).mul(0.6));
    mat.colorNode = mix(rootCol, dry, smoothstep(0.0, 0.9, t));
    // Blades between the camera and what you're looking at give way with the terrain.
    mat.opacityNode = cutawayOpacity();
    mat.alphaTest = 0.5;
    // Soft upward normal so blades light like a field rather than paper strips.
    const dbg = new URLSearchParams(location.search).get("gdbg");
    if (dbg !== "2") mat.normalNode = transformNormalToView(normalize(vec3(0, 1, 0)));
    // Backlit glow: tips facing away from the sun glow warm (translucency fake).
    const back = max(dot(normalize(vec3(this.sunDir.x.negate(), 0.2, this.sunDir.z.negate())), vec3(0.5, 0.2, 0.5)), 0);
    if (dbg !== "1") mat.emissiveNode = palette.bladeGlow.mul(pow(t, float(3))).mul(back.mul(0.35).add(0.05).add(grassGlow)).mul(seed.mul(0.6).add(0.4));

    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  addHole(p: Vector3, r: number) {
    this.data.set([p.x, p.y, p.z, r], (MAX_TRAMPLERS + (this.holeN++ % MAX_TRAMPLERS)) * 4);
    this.tex.needsUpdate = true;
  }

  /** Forget all holes (restart / rewind re-adds the ones that still exist). */
  clearHoles() {
    for (let i = 0; i < MAX_TRAMPLERS; i++) this.data.set([0, -999, 0, 0], (MAX_TRAMPLERS + i) * 4);
    this.holeN = 0;
    this.tex.needsUpdate = true;
  }

  /** Draw this share (0…1) of the blades. */
  setDensity(share: number) {
    this.geo.instanceCount = Math.max(0, Math.min(this.total, Math.floor(this.total * share)));
  }

  setTramplers(list: Vector3[]) {
    for (let i = 0; i < MAX_TRAMPLERS; i++) {
      const p = list[i];
      this.data.set(p ? [p.x, p.y, p.z, 1] : [0, -999, 0, 0], i * 4);
    }
    this.tex.needsUpdate = true;
  }
}

/**
 * Scatter blades over grassy terrain triangles (up-facing, soil material), area-weighted.
 */
export function scatterGrass(meshes: { positions: Float32Array; normals: Float32Array; mats: Float32Array; indices: Uint32Array }[], density: number, exclude: (x: number, y: number, z: number) => boolean, heightScale: (x: number, z: number) => number = () => 1, steepOk: (x: number, y: number, z: number) => boolean = () => false) {
  const blades: number[] = [];
  const shapes: number[] = [];
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const m of meshes) {
    const P = m.positions, N = m.normals, M = m.mats, I = m.indices;
    for (let k = 0; k < I.length; k += 3) {
      const a = I[k]!, b = I[k + 1]!, c = I[k + 2]!;
      const ny = (N[a * 3 + 1]! + N[b * 3 + 1]! + N[c * 3 + 1]!) / 3;
      const soil = (M[a * 4]! + M[b * 4]! + M[c * 4]!) / 3;
      if (soil < 0.7 || ny < 0.25) continue;
      const steep = ny < 0.72;
      if (steep && !steepOk(P[a * 3]!, P[a * 3 + 1]!, P[a * 3 + 2]!)) continue;
      const ax = P[a * 3]!, ay = P[a * 3 + 1]!, az = P[a * 3 + 2]!;
      const ux = P[b * 3]! - ax, uy = P[b * 3 + 1]! - ay, uz = P[b * 3 + 2]! - az;
      const vx = P[c * 3]! - ax, vy = P[c * 3 + 1]! - ay, vz = P[c * 3 + 2]! - az;
      const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      let n = area * density * (steep ? 0.8 : smoothstepJS(0.72, 0.9, ny));
      while (n > 0) {
        if (n < 1 && rnd() > n) break;
        n -= 1;
        let r1 = rnd(), r2 = rnd();
        if (r1 + r2 > 1) {
          r1 = 1 - r1;
          r2 = 1 - r2;
        }
        const x = ax + ux * r1 + vx * r2, y = ay + uy * r1 + vy * r2, z = az + uz * r1 + vz * r2;
        if (exclude(x, y, z)) continue;
        const clump = Math.sin(x * 0.9) * Math.sin(z * 1.1) * 0.5 + 0.5;
        const hs = heightScale(x, z);
        if (hs < 0.08 && rnd() < 0.7) continue;
        blades.push(x, y - 0.02, z, rnd() * Math.PI * 2);
        shapes.push((0.14 + rnd() * 0.14 + clump * 0.16) * Math.max(0.2, hs) * (steep ? 0.7 : 1), 0.08 + rnd() * 0.05, 0.1 + rnd() * 0.3, rnd());
      }
    }
  }
  return { blades: Float32Array.from(blades), shapes: Float32Array.from(shapes) };
}

function smoothstepJS(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

