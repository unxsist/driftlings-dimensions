import {
  DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, LinearMipmapLinearFilter, InstancedBufferGeometry, Line3, Mesh, MeshBasicNodeMaterial, PlaneGeometry, QuadMesh, RenderTarget, Vector3, Vector4,
  type Camera, type Texture, type WebGPURenderer,
} from "three/webgpu";
import {
  attribute, cameraNear, cameraFar, cameraProjectionMatrix, dot, float, floor, length, max, mix, modelViewMatrix, mx_fractal_noise_float, normalize, perspectiveDepthToViewZ, positionGeometry,
  sin, cos, smoothstep, sqrt, texture, uniform, uniformArray, uv, varying, vec2, vec3, vec4, viewportDepthTexture,
} from "three/tsl";
import { fade } from "../gfx/tslUtil";
import { clock, tone } from "./atmosphere";

/**
 * The galaxy's clouds: cumulus banks drifting under and between the worlds, a cloud sea the
 * islands rise out of, mist hugging the islands' roots and adrift between the worlds, spray where
 * the waterfalls thin out, and wisps streaming past the camera as it flies.
 *
 * Every billow is a camera-facing quad cut from a baked atlas of cumulus shapes (each texel: how
 * dense, which way the lumpy surface faces, how thick), lit from the galaxy's sun in the shader, so
 * sunlit peach tops shade down to lilac undersides and thin edges glow against the light. Where a
 * billow meets an island it fades out over the last stretch before the rock (a soft-particle fade
 * against the scene's depth), so roots and waterfalls sink into the cloud instead of being cut. All
 * of them are one instanced draw, sorted back to front as the camera moves. They drift and boil on
 * the galaxy's clock, which stands still for reduced motion.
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

/** The shapes atlas: TILES × TILES cumulus silhouettes. */
const TILES = 4;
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
const isHeap = (tile: number) => tile % 2 === 0;

/**
 * Bakes the cumulus atlas once: each tile is a dozen overlapping spheres (seen face on) in rows
 * over a flat, soft base, with frayed edges and a cauliflower texture. Per texel: r = density,
 * g/b = the surface's facing (x, y, packed), a = how thick the cloud is there (0 at the rim, 1 at
 * a sphere's middle).
 */
let atlas: Texture | null = null;
function bakeBillows(renderer: WebGPURenderer): Texture {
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

/** Which way the sun is, in the camera's view (billows face the camera, so they light in view space). */
const sunView = uniform(new Vector3(0, 1, 0));
const sunWorld = new Vector3();

/** Floats per billow in each of the three instance attributes. */
const STRIDE = 4;
/**
 * How fast the banks drift to and fro (radians a second: sideways, up and down, in depth). The
 * shader moves them; the sort follows the same sway.
 */
const DRIFT = { x: 0.05, y: 0.07, z: 0.04 };

export class CloudBanks {
  readonly mesh: Mesh;
  private atA: InstancedBufferAttribute;
  private atB: InstancedBufferAttribute;
  private atC: InstancedBufferAttribute;
  /** The billows back to front, and that order before the last sort. */
  private order: number[];
  private was: Uint16Array;
  private depth: Float32Array;
  private seeds: Float32Array;
  private tiles: Float32Array;
  private lastSort = -1;

  constructor(renderer: WebGPURenderer, private billows: Billow[]) {
    const n = billows.length;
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
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    this.atA = new InstancedBufferAttribute(new Float32Array(n * STRIDE), STRIDE).setUsage(DynamicDrawUsage);
    this.atB = new InstancedBufferAttribute(new Float32Array(n * STRIDE), STRIDE).setUsage(DynamicDrawUsage);
    this.atC = new InstancedBufferAttribute(new Float32Array(n * STRIDE), STRIDE).setUsage(DynamicDrawUsage);
    g.setAttribute("iA", this.atA);
    g.setAttribute("iB", this.atB);
    g.setAttribute("iC", this.atC);
    g.instanceCount = n;
    this.write();
    this.mesh = new Mesh(g, billowMaterial(bakeBillows(renderer)));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = "galaxy:clouds";
    this.mesh.raycast = () => {};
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
    sunView.value.copy(sunWorld.copy(sun).normalize().transformDirection(camera.matrixWorldInverse));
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
 * shape and facing, lit by the sun (a wrapped ramp from lilac shade to peach and cream), thin
 * sunlit edges glowing, mist flatter and paler, fading softly into whatever it meets.
 */
function billowMaterial(shapes: Texture): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const A: N = attribute("iA", "vec4"), B: N = attribute("iB", "vec4"), C: N = attribute("iC", "vec4");
  const t: N = clock;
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
  const vpos: N = view.xyz.add(v3(corner, 0));
  m.vertexNode = cameraProjectionMatrix.mul(v4(vpos, 1));
  const viewZ: N = varying(vpos.z, "vCloudZ");

  const q: N = varying(qv, "vCloudQ");
  const flip: N = B.z.greaterThan(15.5).select(float(-1), float(1));
  const tileUV: N = vec2(tileId.mod(TILES), floor(tileId.div(TILES))).add(vec2(q.x.mul(flip), q.y).mul(0.5).add(0.5)).div(TILES);
  const tex: N = texture(shapes, tileUV);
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
  const [top, lit, mid, shade] = tone.cloud as N[];
  let c: N = mix(shade, mid, smoothstep(0.1, 0.38, light));
  c = mix(c, lit, smoothstep(0.32, 0.62, light));
  c = mix(c, top, smoothstep(0.58, 0.9, light));
  // Mist pales toward the sky's haze.
  c = mix(c, mix(mid, top, 0.5), mist.mul(0.5));
  // Thin edges toward the sun glow (the silver lining), warmer still when the sun is behind.
  const thin: N = float(1).sub(tex.a).pow(2.2);
  const toward: N = smoothstep(-0.1, 0.7, dot(n2, L.xy)).mul(L.z.negate().mul(0.6).add(0.7));
  c = c.add(tone.cloudRim.mul(thin.mul(toward).mul(0.55).mul(float(1).sub(mist))));
  // Far off, they pale into the haze over the cloud sea (near ones keep their contrast).
  const far: N = smoothstep(120.0, 300.0, viewZ.negate());
  c = mix(c, mix((tone.sky as N[])[0], mid, 0.55), far.mul(0.5));
  // Soft against the scene: fade over the last stretch before whatever is behind it.
  const sceneZ: N = perspectiveDepthToViewZ(viewportDepthTexture(), cameraNear, cameraFar);
  const soft: N = viewZ.sub(sceneZ).div(A.w.mul(0.55).add(0.4)).clamp(0, 1);
  // And never a wall right in front of the lens (mist, which drifts in the open sky the camera
  // flies through, thins out sooner).
  const near: N = smoothstep(mist.mul(14).add(4), mist.mul(26).add(16), viewZ.negate());
  // (Nothing at the quad's edge, whatever the atlas's smaller mip levels bleed in from the next tile.)
  const body: N = smoothstep(0.0, 0.75, tex.r).mul(fade(0.97, 0.82, max(q.x.abs(), q.y.abs())));
  m.colorNode = v4(c, body.mul(B.y).mul(soft).mul(near));
  return m;
}

// ─── Wisps past the camera ────────────────────────────────────────────────────

/** How much the camera is flying (0 at rest … 1 sweeping across the galaxy). */
export const flight = uniform(0);
/** The camera's place, for the wisps (they tile the space round it). */
const camAt = uniform(new Vector3());
/** How big the box of space round the camera is that the wisps fill (they wrap round in it). */
const WISP_BOX = 46;

/**
 * Mist wisps that stream past the camera while it flies (to a world and back): they hang still in
 * the galaxy, filling a box of space round the camera and wrapping round in it, so the faster the
 * camera goes the more of them rush by. At rest they're gone (and not drawn).
 */
export class FlightWisps {
  readonly mesh: Mesh;
  private speed = 0;
  private last = new Vector3();
  private seen = 0;

  constructor(renderer: WebGPURenderer, n: number) {
    const rnd = ((s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647))(91);
    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    g.setAttribute("uv", quad.getAttribute("uv"));
    const P = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) P.set([rnd() * WISP_BOX, rnd() * WISP_BOX * 0.5, rnd() * WISP_BOX, Math.floor(rnd() * 32)], i * 4);
    g.setAttribute("aW", new InstancedBufferAttribute(P, 4));
    g.instanceCount = n;
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const w: N = attribute("aW", "vec4");
    // Wrapped into the box centred on the camera.
    const rel: N = w.xyz.sub(camAt).div(v3(WISP_BOX, WISP_BOX * 0.5, WISP_BOX)).add(0.5).fract().sub(0.5).mul(v3(WISP_BOX, WISP_BOX * 0.5, WISP_BOX));
    const view: N = modelViewMatrix.mul(v4(camAt.add(rel), 1));
    const size: N = float(5.5);
    const vpos: N = view.xyz.add(v3(positionGeometry.xy.mul(vec2(size.mul(2.6), size)), 0));
    m.vertexNode = cameraProjectionMatrix.mul(v4(vpos, 1));
    const dist: N = varying(length(rel), "vWispD");
    const q: N = uv().mul(2).sub(1);
    const tileId: N = w.w.mod(16);
    const tileUV: N = vec2(tileId.mod(TILES), floor(tileId.div(TILES))).add(q.mul(0.5).add(0.5)).div(TILES);
    const tex: N = texture(bakeBillows(renderer), tileUV);
    // Faint near the lens and at the box's edge (where they wrap round), strongest between.
    const shown: N = smoothstep(3.5, 9.0, dist).mul(fade(WISP_BOX * 0.42, WISP_BOX * 0.22, dist));
    const [top, , mid] = tone.cloud as N[];
    m.colorNode = v4(mix(mid, top, 0.7), smoothstep(0.05, 0.6, tex.r).mul(shown).mul(flight).mul(0.42));
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.raycast = () => {};
  }

  /** Each frame, from the camera's travel (reduced motion: none). */
  update(camera: Camera, dt: number, still: boolean) {
    const moved = this.last.distanceTo(camera.position);
    this.last.copy(camera.position);
    const v = dt > 0 ? moved / dt : 0;
    this.speed += ((still ? 0 : Math.min(1, Math.max(0, (v - 6) / 40))) - this.speed) * (1 - Math.exp(-dt * 4));
    flight.value = this.speed;
    camAt.value.copy(camera.position);
    // Drawn on the first frames (so its shader is compiled with everything else), then only in flight.
    this.seen++;
    this.mesh.visible = this.seen < 4 || this.speed > 0.01;
  }
}

// ─── Where the clouds are ─────────────────────────────────────────────────────

/** An island the clouds gather round: its middle, how wide, where its top and its roots are. */
export interface CloudIsle {
  x: number;
  z: number;
  /** Half its width (rock, not props). */
  half: number;
  top: number;
  bottom: number;
}

/** What the clouds are laid out round. */
export interface CloudSite {
  /**
   * Each world: its middle, its islands (the neighbours' far isles count as islands too) and how
   * thick a bed of cloud it lies on (1 as most; the Cloud Sea more).
   */
  worlds: { centre: Vector3; isles: CloudIsle[]; bed?: number }[];
  /** Where each waterfall thins out, and how wide it is. */
  falls: { x: number; y: number; z: number; w: number }[];
  /** The galaxy's middle (the cloud sea's swirl turns round it). */
  middle: Vector3;
  /**
   * Lines of sight no cloud may stand in, `r` either side (from where the overview's camera stands
   * to the mystery, which floats low, under the cloud sea's level: seen through a gap in it).
   */
  clear: { from: Vector3; to: Vector3; r: number }[];
  /** Fewer, on the low preset. */
  low: boolean;
}

/**
 * The galaxy's cloudscape:
 * - round every island's foot, a few billows it rises out of (the lower part of its rock only, never
 *   its top, so the shrines and paths stay clear);
 * - under each world, a floor of cloud its roots and waterfalls sink into;
 * - between and below the worlds, banks of a cloud sea, with gaps the galaxy glows up through;
 * - a few wisps of mist adrift in the open sky between the worlds;
 * - spray where each waterfall thins out.
 */
export function layClouds(s: CloudSite): Billow[] {
  const rnd = ((v: number) => () => ((v = (v * 16807) % 2147483647) / 2147483647))(4242);
  const out: Billow[] = [];
  const all = s.worlds.flatMap((w) => w.isles);
  /** Clear of every island (horizontally), by this much past its edge. */
  const clear = (x: number, z: number, by: number) => all.every((i) => Math.hypot(i.x - x, i.z - z) > i.half + by);
  /**
   * A billow kept low enough under the islands it reaches (wherever its drift takes it): its top
   * no higher than the lower third of their rock, so their tops, shrines and paths stay clear.
   */
  const under = (b: Billow): Billow => {
    const wide = b.r * b.aspect * 0.85 + b.amp;
    let ceiling = Infinity;
    for (const i of all) if (Math.hypot(i.x - b.x, i.z - b.z) < i.half + wide) ceiling = Math.min(ceiling, i.bottom + (i.top - i.bottom) * 0.3);
    b.y = Math.min(b.y, ceiling - b.r * 0.66 - b.swell);
    return b;
  };
  const k = s.low ? 0.5 : 1;
  s.worlds.forEach((w, wi) => {
    const ph = wi * 1.9 + 0.4;
    // Round each island's foot.
    for (const i of w.isles) {
      const H = Math.max(2, i.top - i.bottom);
      const n = s.low ? 1 : 2;
      const a0 = rnd() * Math.PI * 2;
      for (let j = 0; j < n; j++) {
        const a = a0 + (j / n) * Math.PI * 2 + (rnd() - 0.5) * 0.8;
        const d = i.half * (0.5 + rnd() * 0.3);
        const r = H * (0.17 + rnd() * 0.06) + i.half * 0.18;
        out.push({ x: i.x + Math.cos(a) * d, y: i.bottom + H * 0.1 + rnd() * H * 0.08, z: i.z + Math.sin(a) * d, r, aspect: 1.7 + rnd() * 0.5, alpha: 0.85, mist: 0.25, ph, amp: 0.6, swell: 0.35 });
      }
    }
    // The world's floor: under its islands, lower than any of their roots.
    const floor = Math.min(...w.isles.map((i) => i.bottom)) - 1.5;
    for (let j = 0; j < Math.round(7 * k * (w.bed ?? 1)); j++) {
      const a = rnd() * Math.PI * 2, d = 5 + Math.sqrt(rnd()) * 18 * Math.sqrt(w.bed ?? 1);
      const r = 4.2 + rnd() * 3.6;
      out.push(under({ x: w.centre.x + Math.cos(a) * d, y: floor - rnd() * 2, z: w.centre.z + Math.sin(a) * d * 0.8, r, aspect: rnd() < 0.4 ? 1.2 + rnd() * 0.3 : 1.8 + rnd() * 0.5, alpha: 0.95, mist: 0, ph: ph + j * 0.3, amp: 2, swell: 1 }));
    }
  });
  // The cloud sea: banks round ten places below the worlds, gaps between them. Each bank heaps up
  // in its middle (big towering billows) and trails off in long low ones.
  const M = s.middle;
  for (let b = 0; b < 10; b++) {
    const a = (b / 10) * Math.PI * 2 + rnd() * 0.5, d = 32 + rnd() * 100;
    const bx = M.x + Math.cos(a) * d, bz = M.z + Math.sin(a) * d * 0.85, along = rnd() * Math.PI;
    const n = Math.max(2, Math.round((3 + rnd() * 3) * k));
    const reach = 18 + rnd() * 14;
    for (let j = 0; j < n; j++) {
      const t = (j / (n - 1) - 0.5) * 2 + (rnd() - 0.5) * 0.3, off = (rnd() - 0.5) * 0.6;
      const mid = 1 - Math.abs(t);
      const x = bx + Math.cos(along) * t * reach - Math.sin(along) * off * 10, z = bz + Math.sin(along) * t * reach + Math.cos(along) * off * 10;
      const r = 7 + mid * 8 + rnd() * 3;
      out.push(under({ x, y: -14 + r * 0.3 + rnd(), z, r, aspect: mid > 0.45 ? 1.15 + rnd() * 0.3 : 1.7 + rnd() * 0.5, alpha: 0.97, mist: 0, ph: b * 0.77, amp: 5, swell: 1.4 }));
    }
  }
  // Far beyond the worlds, a few cumulus heaps tower out of the cloud sea (behind the Cloud Sea and
  // the Crystal Caverns from the overview, framing them).
  for (let j = 0; j < Math.round(7 * (s.low ? 0.6 : 1)); j++) {
    const a = Math.PI * (1.12 + (j / 6) * 0.76) + (rnd() - 0.5) * 0.15, d = 112 + rnd() * 50;
    const r = 13 + rnd() * 7;
    out.push(under({ x: M.x + Math.cos(a) * d, y: -14 + r * 0.72, z: M.z + Math.sin(a) * d * 0.85, r, aspect: 1.15 + rnd() * 0.25, alpha: 1, mist: 0, ph: j * 1.7, amp: 4, swell: 1.2 }));
  }
  // Mist adrift in the open sky between the worlds (never over an island).
  for (let tries = 0, n = 0; n < Math.round(10 * k) && tries < 400; tries++) {
    const a = rnd() * Math.PI * 2, d = 12 + rnd() * 60;
    const x = M.x + Math.cos(a) * d, z = M.z + 20 + Math.sin(a) * d * 0.9;
    if (!clear(x, z, 9)) continue;
    out.push({ x, y: -3 + rnd() * 9, z, r: 1.8 + rnd() * 1.6, aspect: 3.2 + rnd() * 1.6, alpha: 0.32, mist: 1, ph: n * 2.1, amp: 5, swell: 0.8 });
    n++;
  }
  // Spray where the waterfalls thin out.
  for (const f of s.falls) {
    for (let j = 0; j < (s.low ? 1 : 3); j++) {
      out.push({ x: f.x + (rnd() - 0.5) * f.w * 2, y: f.y + (rnd() - 0.5) * 0.8, z: f.z + 0.3, r: 0.8 + f.w * 0.8 + rnd() * 0.4, aspect: 1.3 + rnd() * 0.4, alpha: 0.5, mist: 0.8, ph: j, amp: 0.15, swell: 0.2 });
    }
  }
  // (The clear way widens toward the far end, as the view does.)
  const p = new Vector3(), q = new Vector3(), seg = new Line3();
  return out.filter((b) => s.clear.every((c) => {
    seg.set(c.from, c.to);
    const t = seg.closestPointToPointParameter(p.set(b.x, b.y, b.z), true);
    return seg.at(t, q).distanceTo(p) > c.r * (0.3 + 0.7 * t) + b.r * b.aspect;
  }));
}
