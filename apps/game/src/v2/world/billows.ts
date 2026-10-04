import {
  DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, LinearMipmapLinearFilter, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, QuadMesh, RenderTarget, Vector3, Vector4,
  type Camera, type Texture, type WebGPURenderer,
} from "three/webgpu";
import {
  attribute, cameraNear, cameraFar, cameraProjectionMatrix, dot, float, floor, max, mix, modelViewMatrix, mx_fractal_noise_float, normalize, perspectiveDepthToViewZ, positionGeometry,
  sin, cos, smoothstep, sqrt, texture, uniform, uniformArray, uv, varying, vec2, vec3, vec4, viewportDepthTexture,
} from "three/tsl";
import { fade } from "../gfx/tslUtil";

/**
 * Cumulus billows, for any sky (the galaxy's cloud sea, the mist between a level and its far
 * isles): each a camera-facing quad cut from a baked atlas of cumulus shapes (each texel: how dense,
 * which way the lumpy surface faces, how thick), lit from the sun in the shader, so sunlit tops shade
 * down to undersides in the shade colour and thin edges glow against the light. All of a set are one
 * instanced draw, sorted back to front as the camera moves; they drift and boil on a clock that
 * stands still for reduced motion. Where one meets solid ground it either fades out against the
 * scene's depth (`soft`: smooth, but it splits the render pass for a depth copy) or stands a little
 * in front of what it surrounds (`lift`: free, and the root it hugs vanishes behind it).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const v3: N = vec3, v4: N = vec4;

/** One billow (or wisp of mist). */
export interface Billow {
  x: number;
  y: number;
  z: number;
  /** Half its height (world units); it's `aspect` times as wide. */
  r: number;
  aspect: number;
  alpha: number;
  /** 0: a cumulus billow, lit as a lump; 1: flat mist, barely shaded. */
  mist: number;
  /** Its bank's drift: phase, reach sideways (units) and how far it swells up and down. */
  ph: number;
  amp: number;
  swell: number;
}

/** How a set of billows looks: its colours (nodes, so they can drift with the light) and manners. */
export interface BillowLook {
  /** Seconds (standing still for reduced motion). */
  clock: N;
  /** Sunlit top, lit side, middle, shade; the glow on thin sunlit edges; the haze far ones pale into. */
  top: N;
  lit: N;
  mid: N;
  shade: N;
  rim: N;
  haze: N;
  /** From how far (view distance) to how far they pale into the haze, and how much at most. */
  far: [number, number, number];
  /** Where the lens is: nearer than `near[0]` none shows, by `near[1]` all of it (mist: further on). */
  near: [number, number];
  /** Fade softly against the scene's depth (or not: see `lift`). */
  soft: boolean;
  /** How far toward the camera each stands, as a share of its size (when not `soft`). */
  lift: number;
  /**
   * A sphere to keep clear in front of (in the camera's view: xyz its middle, w its radius): where a
   * billow would stand between the camera and it, it thins away (the playable island and its root).
   */
  clear?: N;
  /**
   * How soft the edges are: 0 (or left out) the crisp cumulus silhouette of the galaxy's cloud sea;
   * up to 1 for drifting mist (a level's banks), whose shape is read from a blurrier level of the
   * atlas and thins out over a wide, rounded rim, the mistier the softer.
   */
  feather?: number;
}

/** The shapes atlas: TILES × TILES cumulus silhouettes. */
export const TILES = 4;
/** Spheres that make one silhouette: rows of lumps over a flat base, smaller toward the crown. */
const LUMPS = 12;
/**
 * The rows of lumps (from the base up) for the two shapes: even tiles are heaps (towering, about
 * as wide as tall), odd tiles banks (long and low). Each row: how many, how far either side, its
 * height, and the lumps' radius.
 */
const ROWS: Record<"heap" | "bank", [number, number, number, [number, number]][]> = {
  heap: [[4, 0.55, -0.52, [0.16, 0.21]], [4, 0.4, -0.2, [0.2, 0.27]], [3, 0.24, 0.14, [0.18, 0.24]], [1, 0.08, 0.44, [0.14, 0.19]]],
  bank: [[5, 0.66, -0.4, [0.13, 0.19]], [4, 0.48, -0.15, [0.18, 0.24]], [3, 0.32, 0.1, [0.14, 0.2]]],
};
/** Whether a tile is a heap (as against a bank). */
export const isHeap = (tile: number) => tile % 2 === 0;

/**
 * Bakes the cumulus atlas once: each tile is a dozen overlapping spheres (seen face on) in rows
 * over a flat, soft base, with frayed edges and a cauliflower texture. Per texel: r = density,
 * g/b = the surface's facing (x, y, packed), a = how thick the cloud is there (0 at the rim, 1 at
 * a sphere's middle).
 */
let atlas: Texture | null = null;
export function bakeBillows(renderer: WebGPURenderer): Texture {
  if (atlas) return atlas;
  const rnd = ((s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(31);
  const lumps: Vector4[] = [];
  for (let t = 0; t < TILES * TILES; t++) {
    const rows = ROWS[isHeap(t) ? "heap" : "bank"];
    const lean = (rnd() - 0.5) * 0.2;
    for (const [n, span, y, [r0, r1]] of rows) {
      for (let k = 0; k < n; k++) {
        const r = r0 + rnd() * (r1 - r0);
        const x = (n === 1 ? 0 : -span + (k / (n - 1)) * span * 2) + (rnd() - 0.5) * 0.14 + lean * (y + 0.5);
        lumps.push(new Vector4(x, y + (rnd() - 0.5) * 0.08, r, 0));
      }
    }
    while (lumps.length % LUMPS) lumps.push(new Vector4(0, -5, 0.01, 0));
  }
  const P = uniformArray(lumps, "vec4");
  const m = new MeshBasicNodeMaterial();
  const cell: N = uv().mul(TILES);
  const tile: N = floor(cell);
  const q: N = cell.fract().mul(2).sub(1);
  const id: N = tile.x.add(tile.y.mul(TILES));
  const seed: N = id.mul(1.37);
  // Frayed, fluffy edges: the lookup point wobbles a little.
  const warp: N = vec2(mx_fractal_noise_float(v3(q.mul(3.2), seed), 3, 2, 0.5), mx_fractal_noise_float(v3(q.mul(3.2).add(5.2), seed), 3, 2, 0.5)).mul(0.075);
  const p: N = q.add(warp);
  let hb: N = float(0);
  let nb: N = vec2(0, 1);
  for (let k = 0; k < LUMPS; k++) {
    const c: N = P.element(id.mul(LUMPS).add(k));
    const d: N = p.sub(c.xy);
    const h: N = sqrt(max(c.z.mul(c.z).sub(dot(d, d)), 0)).div(c.z);
    const better: N = h.greaterThan(hb);
    hb = better.select(h, hb);
    nb = better.select(d.div(c.z), nb);
  }
  // A cauliflower texture on the lumps, and the flat base, softly frayed.
  const bumps: N = mx_fractal_noise_float(v3(p.mul(13), seed.add(3)), 2, 2, 0.5).mul(0.16);
  const base: N = smoothstep(-0.78, -0.42, p.y.add(warp.y.mul(2)));
  // (A wide edge: magnified, a narrow one shows the texels as steps.)
  const dens: N = smoothstep(0.0, 0.6, hb.add(bumps.mul(hb))).mul(base);
  m.colorNode = v4(dens, nb.x.add(bumps).clamp(-1, 1).mul(0.5).add(0.5), nb.y.add(bumps).clamp(-1, 1).mul(0.5).add(0.5), hb);
  // Mipmapped: far billows read a small level (sharper caches, no shimmer).
  const rt = new RenderTarget(1024, 1024, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const quad = new QuadMesh(m);
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  quad.render(renderer);
  renderer.setRenderTarget(was);
  m.dispose();
  atlas = rt.texture;
  return atlas;
}

/** Floats per billow in each of the three instance attributes. */
const STRIDE = 4;
/**
 * How fast the banks drift to and fro (radians a second: sideways, up and down, in depth). The
 * shader moves them; the sort follows the same sway.
 */
const DRIFT = { x: 0.05, y: 0.07, z: 0.04 };

export class CloudBanks {
  readonly mesh: Mesh;
  private atA!: InstancedBufferAttribute;
  private atB!: InstancedBufferAttribute;
  private atC!: InstancedBufferAttribute;
  /** The billows back to front, and that order before the last sort. */
  private order: number[] = [];
  private was = new Uint16Array(0);
  private depth = new Float32Array(0);
  private seeds = new Float32Array(0);
  private tiles = new Float32Array(0);
  private lastSort = -1;
  private billows: Billow[] = [];
  /** Which way the sun is, in the camera's view (billows face the camera, so they light in view space). */
  private sunView = uniform(new Vector3(0, 1, 0));
  private sunWorld = new Vector3();

  constructor(renderer: WebGPURenderer, billows: Billow[], look: BillowLook, name = "clouds") {
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    this.mesh = new Mesh(g, billowMaterial(bakeBillows(renderer), look, this.sunView));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = name;
    this.mesh.raycast = () => {};
    this.reset(billows);
  }

  /** Another set of billows (the same material: nothing compiles again). */
  reset(billows: Billow[]) {
    this.billows = billows;
    const n = billows.length, g = this.mesh.geometry as InstancedBufferGeometry;
    const rnd = ((s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(77);
    this.seeds = new Float32Array(n).map(() => rnd());
    // A tile per billow (a heap for the tall ones, a bank for the long), half of them mirrored.
    this.tiles = new Float32Array(n).map((_, i) => {
      const heap = billows[i]!.aspect < 1.6;
      let t = Math.floor(rnd() * TILES * TILES);
      if (isHeap(t) !== heap) t = (t + 1) % (TILES * TILES);
      return t + (rnd() < 0.5 ? 16 : 0);
    });
    this.order = billows.map((_, i) => i);
    this.was = new Uint16Array(n);
    this.depth = new Float32Array(n);
    const size = Math.max(1, n) * STRIDE;
    this.atA = new InstancedBufferAttribute(new Float32Array(size), STRIDE).setUsage(DynamicDrawUsage);
    this.atB = new InstancedBufferAttribute(new Float32Array(size), STRIDE).setUsage(DynamicDrawUsage);
    this.atC = new InstancedBufferAttribute(new Float32Array(size), STRIDE).setUsage(DynamicDrawUsage);
    g.setAttribute("iA", this.atA);
    g.setAttribute("iB", this.atB);
    g.setAttribute("iC", this.atC);
    g.instanceCount = n;
    this.lastSort = -1;
    this.write();
  }

  /** The billows in this order into the instance attributes. */
  private write() {
    const A = this.atA.array as Float32Array, B = this.atB.array as Float32Array, C = this.atC.array as Float32Array;
    this.order.forEach((i, k) => {
      const b = this.billows[i]!, o = k * STRIDE;
      A[o] = b.x; A[o + 1] = b.y; A[o + 2] = b.z; A[o + 3] = b.r;
      B[o] = b.aspect; B[o + 1] = b.alpha; B[o + 2] = this.tiles[i]!; B[o + 3] = b.mist;
      C[o] = b.ph; C[o + 1] = b.amp; C[o + 2] = b.swell; C[o + 3] = this.seeds[i]!;
    });
    this.atA.needsUpdate = this.atB.needsUpdate = this.atC.needsUpdate = true;
  }

  /**
   * Each frame: the sun in the camera's view, and the billows back to front (normal blending
   * needs it), where they've drifted to by `t` (the clock's value). Re-sorted only when the order
   * changed.
   */
  update(camera: Camera, sun: Vector3, t: number) {
    this.sunView.value.copy(this.sunWorld.copy(sun).normalize().transformDirection(camera.matrixWorldInverse));
    // A few times a second is plenty: the camera eases and the banks drift slowly.
    const now = performance.now();
    if (now - this.lastSort < 120) return;
    this.lastSort = now;
    const e = camera.matrixWorldInverse.elements;
    const d = this.depth;
    this.billows.forEach((b, i) => {
      const x = b.x + Math.sin(t * DRIFT.x + b.ph) * b.amp, y = b.y + Math.sin(t * DRIFT.y + b.ph * 1.3) * b.swell, z = b.z + Math.cos(t * DRIFT.z + b.ph * 0.7) * b.amp * 0.5;
      d[i] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    });
    this.was.set(this.order);
    this.order.sort((a, b) => d[a]! - d[b]!);
    if (this.order.some((i, k) => i !== this.was[k])) this.write();
  }
}

/**
 * The billows' material. Vertex: drift, boil and face the camera. Fragment: the atlas tile's
 * shape and facing, lit by the sun (a wrapped ramp from the shade colour up to the sunlit top),
 * thin sunlit edges glowing, mist flatter and paler, far ones paling into the haze, fading softly
 * into whatever they meet.
 */
function billowMaterial(shapes: Texture, look: BillowLook, sunView: N): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const A: N = attribute("iA", "vec4"), B: N = attribute("iB", "vec4"), C: N = attribute("iC", "vec4");
  const t: N = look.clock;
  const drift: N = v3(sin(t.mul(DRIFT.x).add(C.x)).mul(C.y), sin(t.mul(DRIFT.y).add(C.x.mul(1.3))).mul(C.z), cos(t.mul(DRIFT.z).add(C.x.mul(0.7))).mul(C.y.mul(0.5)));
  // Each billow slowly boils: swelling and settling a little on its own beat.
  const boil: N = sin(t.mul(0.2).add(C.w.mul(6.283))).mul(0.06).add(1);
  const view: N = modelViewMatrix.mul(vec4(A.xyz.add(drift), 1));
  const tileId: N = B.z.mod(16);
  // The quad covers only the part of its tile the shape can reach (heaps are tall, banks low), so
  // no fragments are spent on empty sky.
  const heap: N = tileId.mod(2).lessThan(0.5);
  const qv: N = mix(heap.select(vec2(-0.97, -0.82), vec2(-0.97, -0.72)), heap.select(vec2(0.97, 0.78), vec2(0.97, 0.48)), positionGeometry.xy.add(0.5));
  const corner: N = qv.mul(vec2(A.w.mul(B.x), A.w).mul(boil));
  // Without the depth fade, it stands a little toward the camera from where it is (in front of
  // the root it hugs).
  const lift: N = look.soft ? float(0) : A.w.mul(B.x).mul(look.lift);
  const vpos: N = view.xyz.add(v3(corner, lift));
  m.vertexNode = cameraProjectionMatrix.mul(v4(vpos, 1));
  const viewZ: N = varying(vpos.z, "vCloudZ");

  const q: N = varying(qv, "vCloudQ");
  const flip: N = B.z.greaterThan(15.5).select(float(-1), float(1));
  const tileUV: N = vec2(tileId.mod(TILES), floor(tileId.div(TILES))).add(vec2(q.x.mul(flip), q.y).mul(0.5).add(0.5)).div(TILES);
  // Feathered: the shape from a coarser level of the atlas (a blurred silhouette), the mistier the more.
  const feather = look.feather ?? 0;
  const soften: N = B.w.mul(0.5).add(0.5).mul(feather);
  const tex: N = feather > 0 ? texture(shapes, tileUV).bias(soften.mul(3.2)) : texture(shapes, tileUV);
  // Each lump's facing, eased toward the whole billow's (one soft volume, not popcorn).
  const n2: N = mix(tex.gb.mul(2).sub(1).mul(vec2(flip, 1)), q.mul(vec2(0.75, 0.6)).add(vec2(0, 0.12)), 0.45);
  const nrm: N = v3(n2, sqrt(max(float(1).sub(dot(n2, n2)), 0.0)));
  const mist: N = B.w;
  const L: N = sunView;
  // Each lump lit on its own (wrapped), then the whole cloud's shade: its underside, and the side
  // away from the sun. Mist is flatter.
  const lump: N = dot(nrm, L).mul(0.5).add(0.5);
  const sunward: N = smoothstep(-0.95, 0.75, dot(q, normalize(L.xy.add(vec2(0, 0.001)))));
  const under: N = smoothstep(-0.8, 0.5, q.y);
  const light: N = mix(lump.mul(sunward.mul(0.42).add(under.mul(0.42)).add(0.16)), float(0.6), mist.mul(0.75));
  const { top, lit, mid, shade } = look;
  let c: N = mix(shade, mid, smoothstep(0.1, 0.38, light));
  c = mix(c, lit, smoothstep(0.32, 0.62, light));
  c = mix(c, top, smoothstep(0.58, 0.9, light));
  // Mist pales toward the sky's haze.
  c = mix(c, mix(mid, top, 0.5), mist.mul(0.5));
  // Thin edges toward the sun glow (the silver lining), warmer still when the sun is behind.
  const thin: N = float(1).sub(tex.a).pow(2.2);
  const toward: N = smoothstep(-0.1, 0.7, dot(n2, L.xy)).mul(L.z.negate().mul(0.6).add(0.7));
  c = c.add(look.rim.mul(thin.mul(toward).mul(0.55).mul(float(1).sub(mist))));
  // Far off, they pale into the haze (near ones keep their contrast).
  const far: N = smoothstep(look.far[0], look.far[1], viewZ.negate());
  c = mix(c, look.haze, far.mul(look.far[2]));
  // Soft against the scene: fade over the last stretch before whatever is behind it.
  let soft: N = float(1);
  if (look.soft) {
    const sceneZ: N = perspectiveDepthToViewZ(viewportDepthTexture(), cameraNear, cameraFar);
    soft = viewZ.sub(sceneZ).div(A.w.mul(0.55).add(0.4)).clamp(0, 1);
  }
  // And never a wall right in front of the lens (mist, which drifts in the open sky the camera
  // flies through, thins out sooner).
  const [n0, n1] = look.near;
  const near: N = smoothstep(mist.mul(14).add(n0), mist.mul(26).add(n1), viewZ.negate());
  // (Nothing at the quad's edge, whatever the atlas's smaller mip levels bleed in from the next tile.)
  let body: N = smoothstep(0.0, 0.75, tex.r).mul(fade(0.97, 0.82, max(q.x.abs(), q.y.abs())));
  // Feathered: a wider fade at the rim, and rounded off toward the quad's edge (mist, not a cut-out).
  if (feather > 0) body = smoothstep(0.0, soften.mul(0.45).add(0.75), tex.r).mul(fade(0.97, 0.82, max(q.x.abs(), q.y.abs()))).mul(mix(float(1), fade(1.05, 0.25, q.mul(vec2(1, 1.15)).length()), soften.mul(0.85)));
  // Never between the camera and what must stay clear: how close the line of sight passes to its
  // middle, and whether this billow is nearer than that.
  // (Worked out at the quad's corners and spread across it: smooth enough, and far cheaper.)
  let open: N = float(1);
  if (look.clear) {
    const cs: N = look.clear;
    const dist: N = vpos.length();
    const dir: N = vpos.div(dist);
    const along: N = dot(cs.xyz, dir);
    const miss: N = cs.xyz.sub(dir.mul(along)).length();
    open = varying(max(smoothstep(cs.w.mul(0.9), cs.w.mul(1.3), miss), smoothstep(along.sub(cs.w.mul(0.3)), along.add(cs.w.mul(0.2)), dist)), "vCloudOpen");
  }
  m.colorNode = v4(c, body.mul(B.y).mul(soft).mul(near).mul(open));
  return m;
}
