import {
  AdditiveBlending, BackSide, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, NormalBlending, PlaneGeometry, SphereGeometry, Sprite, SpriteNodeMaterial, Vector3, RenderTarget, HalfFloatType, QuadMesh, type Texture, type WebGPURenderer,
} from "three/webgpu";
import {
  abs, atan, attribute, cameraProjectionMatrix, color, cos, dot, float, floor, fract, length, log, max, mix, modelViewMatrix, mx_fractal_noise_float, mx_noise_float, normalize, positionGeometry, positionLocal, positionWorld, pow, sin, smoothstep, uniform, uv, vec2, vec3, vec4, texture,
} from "three/tsl";
import { fade } from "../gfx/tslUtil";

/** The galaxy's colours (the Sunset Portal look, after the logo). */
export interface GalaxyLook {
  /** Sky from the horizon up: horizon, low, high, zenith. */
  sky: [string, string, string, string];
  /** The spiral galaxy and nebula clouds: three colours and how strongly they show. */
  nebula: [string, string, string];
  nebulaK: number;
  stars: number;
  sea: [string, string, string];
  /** Drifting cloud puffs: lit and shaded side. */
  puff: [string, string];
  hemi: [string, string, number];
  sun: [string, number];
}
export const LOOK: GalaxyLook = {
  sky: ["#ffb88a", "#f48cba", "#9a78f0", "#2e2080"], nebula: ["#b070ff", "#ff6ad8", "#5ae0ff"], nebulaK: 0.9, stars: 0.9,
  sea: ["#ff96b0", "#ffc298", "#8a68dc"], puff: ["#fff0e0", "#e89ad0"], hemi: ["#ffd8c8", "#7a5aa8", 1.15], sun: ["#ffc890", 2.9],
};

/**
 * The galaxy's atmosphere: a sky with a spiral galaxy and nebulae (the logo's swirl), twinkling
 * stars, slow cloud puffs, each world's own motes (fireflies, crystal sparkles, spores…), a comet
 * trail orbiting the whole galaxy, the odd shooting star, and waterfalls pouring off islands.
 * Everything moves on the GPU, on `clock` (which stands still for reduced motion).
 */
export const clock = uniform(0);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** col() typed loosely (TSL's typings fight mixed vec3/float maths). */
const col = (h: string): N => color(h);
const v3: N = vec3, v4: N = vec4;
const rand = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ─── Sky ────────────────────────────────────────────────────────────────────
/** The sky dome: gradient, a tilted spiral galaxy behind the worlds, soft nebula clouds. */
export function skyDome(L: GalaxyLook, radius = 1500): Mesh {
  const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
  const d = normalize(positionLocal);
  const h = d.y;
  let sky: N = mix(col(L.sky[0]), col(L.sky[1]), smoothstep(-0.08, 0.14, h));
  sky = mix(sky, col(L.sky[2]), smoothstep(0.1, 0.4, h));
  sky = mix(sky, col(L.sky[3]), smoothstep(0.35, 0.9, h));
  // The spiral galaxy: gnomonic projection round its axis, seen at a slant.
  const G = new Vector3(0.18, 0.3, -1).normalize();
  const T = new Vector3(0, 1, 0).cross(G).normalize();
  const B = G.clone().cross(T).normalize();
  const facing = dot(d, vec3(G.x, G.y, G.z));
  const q0 = vec2(dot(d, vec3(T.x, T.y, T.z)), dot(d, vec3(B.x, B.y, B.z))).div(max(facing, 0.05));
  const rot = clock.mul(0.012);
  const q = vec2(q0.x.mul(cos(rot)).sub(q0.y.mul(sin(rot))), q0.x.mul(sin(rot)).add(q0.y.mul(cos(rot)))).mul(vec2(1, 1.9));
  const r = length(q), a = atan(q.y, q.x);
  const arms = pow(sin(a.mul(2).sub(log(r.add(0.02)).mul(4.2))).mul(0.5).add(0.5), 2.5);
  const disc = fade(0.75, 0.0, r).mul(smoothstep(0.0, 0.3, facing));
  const dust = mx_fractal_noise_float(vec3(q.mul(6), 1.3), 4, 2, 0.5).mul(0.5).add(0.5);
  const core = pow(fade(0.22, 0.0, r), 2.0);
  const armCol = mix(col(L.nebula[0]), col(L.nebula[1]), smoothstep(0.3, 0.7, dust));
  const galaxy = armCol.mul(arms.mul(dust).mul(disc).mul(1.4))
    .add(mix(col(L.nebula[2]), col("#ffffff"), 0.5).mul(core.mul(1.6)))
    .add(col(L.nebula[2]).mul(disc.mul(0.25)));
  // Star dust inside the arms.
  const specks = smoothstep(0.72, 0.9, mx_noise_float(d.mul(420))).mul(disc.mul(arms).add(0.05)).mul(1.5);
  // Nebula clouds elsewhere in the upper sky, drifting very slowly.
  const nb = mx_fractal_noise_float(d.mul(2.4).add(vec3(clock.mul(0.002), 0, 0)), 4, 2, 0.55);
  const nb2 = mx_fractal_noise_float(d.mul(5.0).add(7.1), 3, 2, 0.5);
  const upper = smoothstep(0.02, 0.35, h);
  const nebula = mix(col(L.nebula[0]), col(L.nebula[2]), smoothstep(-0.3, 0.4, nb2)).mul(smoothstep(0.05, 0.6, nb).mul(upper).mul(0.55));
  m.colorNode = sky.add(galaxy.add(nebula).add(vec3(specks)).mul(L.nebulaK));
  const mesh = new Mesh(new SphereGeometry(radius, 64, 32), m);
  mesh.renderOrder = -10;
  return mesh;
}

// ─── The cloud sea, with a galaxy turning beneath it ────────────────────────
/**
 * Soft billows drifting over a spiral galaxy (the logo's swirl) that glows up through the gaps
 * between the clouds, round the middle of the worlds.
 */
export function cloudSea(L: GalaxyLook, centre = new Vector3(-3, 0, -16)): Mesh {
  // A backdrop: it writes no depth, so cloud puffs and waterfalls melt into it instead of being cut.
  const m = new MeshBasicNodeMaterial({ fog: false, depthWrite: false });
  const w: N = positionWorld.xz;
  const p: N = w.mul(0.012).add(vec2(clock.mul(0.006), clock.mul(0.003)));
  const n1: N = mx_fractal_noise_float(vec3(p.x, p.y, clock.mul(0.01)), 4, 2, 0.5);
  const n2: N = mx_fractal_noise_float(vec3(p.x.mul(2.5), p.y.mul(2.5), 3), 3, 2, 0.5);
  const dist: N = length(w).div(700);
  const base: N = mix(mix(col(L.sea[0]), col(L.sea[1]), smoothstep(-0.3, 0.4, n1)), col(L.sea[2]), smoothstep(0.1, 0.9, n2.add(dist)));
  const tops: N = smoothstep(0.05, 0.55, n1);
  const clouds: N = base.mul(float(0.8).add(tops.mul(0.32)));
  // The galaxy below: log-spiral arms, a bright core, star specks; it shows where clouds thin.
  const rot = clock.mul(0.01);
  const g0: N = w.sub(vec2(centre.x, centre.z)).div(78);
  const g: N = vec2(g0.x.mul(cos(rot)).sub(g0.y.mul(sin(rot))), g0.x.mul(sin(rot)).add(g0.y.mul(cos(rot))));
  const r: N = length(g), a: N = atan(g.y, g.x);
  const arms: N = pow(sin(a.mul(2).sub(log(r.add(0.02)).mul(3.6))).mul(0.5).add(0.5), 3.5);
  const disc: N = fade(1.25, 0.0, r);
  const core: N = pow(fade(0.35, 0.0, r), 2.0);
  const dust: N = mx_fractal_noise_float(vec3(g.mul(5), 2.7), 3, 2, 0.5).mul(0.3).add(0.75);
  const specks: N = smoothstep(0.7, 0.88, mx_noise_float(vec3(w.mul(0.9), 0.5))).mul(disc.mul(arms).mul(1.4).add(0.12));
  const glowCol: N = mix(col(L.nebula[0]), col(L.nebula[1]), smoothstep(0.35, 0.7, dust));
  const galaxy: N = glowCol.mul(arms.mul(dust).mul(disc).mul(1.5)).add(mix(col(L.nebula[2]), col("#ffffff"), 0.4).mul(core.mul(1.3))).add(vec3(specks));
  // Clouds thin in general, and part over the galaxy.
  const gap: N = max(fade(0.15, -0.45, n1), fade(0.95, 0.25, r).mul(fade(0.35, -0.2, n1.sub(0.15))));
  const K = L.nebulaK;
  const seaCol: N = mix(clouds, clouds.mul(0.35).add(col(L.sky[3]).mul(0.3)), gap.mul(Math.min(1, K) * 0.75)).add(galaxy.mul(gap.mul(0.85).add(0.12)).mul(K));
  // Far off, the sea melts into the horizon.
  m.colorNode = mix(seaCol, col(L.sky[0]), smoothstep(0.5, 1.6, dist));
  const sea = new Mesh(new PlaneGeometry(3000, 3000, 1, 1), m);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -14;
  sea.renderOrder = -9;
  return sea;
}

// ─── Instanced glowing quads, animated on the GPU ───────────────────────────
type Motion = "wander" | "rise" | "fall" | "sparkle" | "drift" | "orbit" | "meteor";
interface MoteSet {
  count: number;
  /** Position (or, for orbit, angle/radius/height; for meteor, place along the trail). */
  at: (i: number, r: () => number) => [number, number, number];
  size: [number, number];
  colors: string[];
  motion: Motion;
  /** Motion speed and reach (world units). */
  speed?: number;
  amp?: number;
  alpha?: number;
  /** A four-point flare on the bright ones. */
  flare?: boolean;
  additive?: boolean;
  seed?: number;
}

export function motes(o: MoteSet): Mesh {
  const r = rand(o.seed ?? 1);
  const g = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute("position", quad.getAttribute("position"));
  g.setAttribute("uv", quad.getAttribute("uv"));
  const P = new Float32Array(o.count * 4), C = new Float32Array(o.count * 4), M = new Float32Array(o.count * 4);
  const cols = o.colors.map((h) => {
    const n = parseInt(h.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  });
  for (let i = 0; i < o.count; i++) {
    const [x, y, z] = o.at(i, r);
    P.set([x, y, z, o.size[0] + r() * (o.size[1] - o.size[0])], i * 4);
    const c = cols[Math.floor(r() * cols.length)]!;
    C.set([c[0]!, c[1]!, c[2]!, (o.alpha ?? 1) * (0.6 + r() * 0.4)], i * 4);
    M.set([r() * 100, 0.6 + r() * 0.8, r(), i / o.count], i * 4);
  }
  g.setAttribute("aP", new InstancedBufferAttribute(P, 4));
  g.setAttribute("aC", new InstancedBufferAttribute(C, 4));
  g.setAttribute("aM", new InstancedBufferAttribute(M, 4));
  g.instanceCount = o.count;

  const p = attribute("aP", "vec4") as N, c = attribute("aC", "vec4") as N, mm = attribute("aM", "vec4") as N;
  // Speed and reach as uniforms (not constants), so sets of one motion share a shader.
  const spU = uniform(o.speed ?? 1), ampU = uniform(o.amp ?? 1);
  const sp: N = spU, amp: N = ampU;
  const t: N = clock.mul(mm.y).mul(sp).add(mm.x);
  let pos: N = p.xyz, life: N = float(1), size: N = p.w;
  switch (o.motion) {
    case "wander":
      pos = p.xyz.add(v3(sin(t.mul(0.7)).mul(amp), sin(t.mul(0.9).add(1.3)).mul(amp.mul(0.5)), cos(t.mul(0.55)).mul(amp)));
      life = sin(t.mul(2.3)).mul(0.35).add(0.65);
      break;
    case "rise":
    case "fall": {
      const k = fract(t.mul(0.05));
      pos = p.xyz.add(v3(sin(t.mul(0.8)).mul(0.4), k.mul(o.motion === "rise" ? amp : amp.negate()), cos(t.mul(0.6)).mul(0.4)));
      life = sin(k.mul(Math.PI));
      break;
    }
    case "sparkle":
      pos = p.xyz.add(v3(sin(t.mul(0.3)).mul(amp.mul(0.3)), sin(t.mul(0.4)).mul(amp.mul(0.3)), 0));
      life = pow(sin(t.mul(1.6)).mul(0.5).add(0.5), 4).mul(0.85).add(0.15);
      size = p.w.mul(life.mul(0.6).add(0.6));
      break;
    case "drift":
      pos = p.xyz.add(v3(sin(t.mul(0.12)).mul(amp), sin(t.mul(0.2)).mul(amp.mul(0.15)), cos(t.mul(0.09)).mul(amp.mul(0.4))));
      life = sin(t.mul(0.5)).mul(0.25).add(0.75);
      break;
    case "orbit": {
      // p = (angle, radius, height): round a tilted ellipse; a bright comet head sweeps round.
      const ang: N = p.x.add(clock.mul(sp.mul(0.03)));
      pos = v3(cos(ang).mul(p.y), p.z.add(sin(ang).mul(p.y).mul(0.14)), sin(ang).mul(p.y).mul(0.62));
      const head = clock.mul(sp.mul(0.11));
      const rel = fract(p.x.sub(head).div(Math.PI * 2));
      life = pow(float(1).sub(rel), 10).mul(1.6).add(0.12).mul(sin(t.mul(3)).mul(0.25).add(0.75));
      size = p.w.mul(pow(float(1).sub(rel), 6).mul(1.6).add(0.6));
      break;
    }
    case "meteor": {
      const P0 = clock.div(7).add(uniform(o.seed ?? 0));
      const cyc = floor(P0), k = fract(P0);
      const hsh = (s: number) => fract(sin(cyc.mul(12.9898 + s).add(s * 7.1)).mul(43758.5453));
      const start = vec3(hsh(1).mul(700).sub(350), hsh(2).mul(160).add(260), hsh(3).mul(-300).sub(500));
      const dir = normalize(vec3(hsh(4).mul(2).sub(1), -0.45, 0.25));
      const head = start.add(dir.mul(k.mul(3200)));
      pos = head.sub(dir.mul(mm.w.mul(70)));
      const on = fade(0.16, 0.12, k).mul(smoothstep(0.0, 0.02, k));
      life = pow(float(1).sub(mm.w), 2).mul(on);
      size = p.w.mul(float(1).sub(mm.w.mul(0.7)));
      break;
    }
  }
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: o.additive === false ? NormalBlending : AdditiveBlending, fog: false, side: DoubleSide });
  const view: N = modelViewMatrix.mul(vec4(pos, 1));
  m.vertexNode = cameraProjectionMatrix.mul(view.add(vec4((positionGeometry.xy as N).mul(size), 0, 0)));
  const q: N = uv().sub(0.5).mul(2);
  const d = length(q);
  let shape: N = pow(fade(1.0, 0.0, d), float(2.4));
  if (o.flare) {
    const cross = fade(0.09, 0.0, abs(q.x)).mul(fade(1, 0, abs(q.y))).add(fade(0.09, 0.0, abs(q.y)).mul(fade(1, 0, abs(q.x))));
    shape = shape.add(cross.mul(0.7).mul(life));
  }
  m.colorNode = vec4(c.rgb.mul(1.6), c.a.mul(shape).mul(life));
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/** Twinkling stars across the upper sky (a few big ones with flares). */
export function stars(L: GalaxyLook, n = 700): Mesh[] {
  if (L.stars <= 0) return [];
  const onSky = (rad: number, lo: number) => (_i: number, r: () => number): [number, number, number] => {
    const y = lo + r() * (1 - lo), a = r() * Math.PI * 2, s = Math.sqrt(1 - y * y);
    return [Math.cos(a) * s * rad, y * rad, Math.sin(a) * s * rad];
  };
  const tint = ["#fff4dc", "#ffffff", "#dfe8ff", L.nebula[2], "#ffe0f0"];
  return [
    motes({ count: n, at: onSky(1150, 0.06), size: [2.2, 4.5], colors: tint, motion: "sparkle", speed: 1.2, amp: 0, alpha: L.stars, seed: 3 }),
    motes({ count: Math.round(n / 12), at: onSky(1100, 0.12), size: [9, 16], colors: tint, motion: "sparkle", speed: 0.7, amp: 0, alpha: L.stars, flare: true, seed: 5 }),
  ];
}

/** Big soft cloud puffs round the worlds, swaying slowly (normal blending: real clouds). */
const AROUND = [[-16, 10], [-30, -22], [4, -40], [28, -8]];
/** Puff shapes: a 4×4 atlas of the clouds' fractal noise, one seed per tile, baked once. */
const PUFF_TILES = 4;
function bakePuffNoise(renderer: WebGPURenderer): Texture {
  const rt = new RenderTarget(1024, 1024, { type: HalfFloatType });
  const m = new MeshBasicNodeMaterial();
  const cell: N = uv().mul(PUFF_TILES);
  const tile: N = cell.floor();
  const q: N = cell.fract().mul(2).sub(1);
  const s: N = tile.x.add(tile.y.mul(PUFF_TILES)).mul(10 / (PUFF_TILES * PUFF_TILES));
  m.colorNode = v4(mx_fractal_noise_float(vec3(q.mul(1.6).add(s), s), 4, 2, 0.5), 0, 0, 1);
  const quad = new QuadMesh(m);
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  quad.render(renderer);
  renderer.setRenderTarget(was);
  m.dispose();
  return rt.texture;
}

export function puffs(L: GalaxyLook, renderer: WebGPURenderer, n = 70, seed = 9): Mesh {
  const r = rand(seed);
  const g = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute("position", quad.getAttribute("position"));
  g.setAttribute("uv", quad.getAttribute("uv"));
  const P = new Float32Array(n * 4), M = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    // Most in a wide ring below and among the worlds; some far out, big, on the horizon.
    // Some far out, big, on the horizon; the rest low round the worlds (never between them and the camera).
    const far = i % 3 === 0;
    const a = r() * Math.PI * 2, d = far ? 200 + r() * 260 : 8 + r() * 22;
    const c = far ? [0, -15] : AROUND[i % AROUND.length]!;
    P.set([c[0]! + Math.cos(a) * d, far ? -14 + r() * 26 : -15 + r() * 5, c[1]! + Math.sin(a) * d * 0.7 - (far ? 0 : 6), far ? 70 + r() * 90 : 10 + r() * 16], i * 4);
    M.set([r() * 100, 0.5 + r(), r() * 10, far ? 0.5 + r() * 0.3 : 0.35 + r() * 0.35], i * 4);
  }
  g.setAttribute("aP", new InstancedBufferAttribute(P, 4));
  g.setAttribute("aM", new InstancedBufferAttribute(M, 4));
  g.instanceCount = n;
  const p = attribute("aP", "vec4") as N, mm = attribute("aM", "vec4") as N;
  const t: N = clock.mul(mm.y).add(mm.x);
  const pos = p.xyz.add(vec3(sin(t.mul(0.03)).mul(10), sin(t.mul(0.07)).mul(0.8), cos(t.mul(0.025)).mul(6)));
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: DoubleSide });
  const view = modelViewMatrix.mul(vec4(pos, 1));
  m.vertexNode = cameraProjectionMatrix.mul(view.add(vec4(positionGeometry.xy.mul(vec2(p.w.mul(1.6), p.w)), 0, 0)));
  const q: N = uv().sub(0.5).mul(2);
  // The puff's shape: its tile of the baked noise (mirrored for half of them), one texture read
  // where it used to be four octaves of 3D noise per pixel, over big overlapping quads.
  const k: N = mm.z.mul((PUFF_TILES * PUFF_TILES) / 10).floor().clamp(0, PUFF_TILES * PUFF_TILES - 1);
  const flip: N = fract(mm.x).greaterThan(0.5).select(float(-1), float(1));
  const tileUV: N = vec2(k.mod(PUFF_TILES), k.div(PUFF_TILES).floor()).add(vec2(q.x.mul(flip), q.y).mul(0.5).add(0.5)).div(PUFF_TILES);
  const n1: N = texture(bakePuffNoise(renderer), tileUV).r;
  const body = fade(1.0, 0.35, length(q.mul(vec2(1, 1.25))).add(n1.mul(0.45))).mul(fade(1.0, 0.75, length(q)));
  const lit: N = smoothstep(-0.7, 0.8, q.y.add(n1.mul(0.6)));
  m.colorNode = v4(mix(col(L.puff[1]), col(L.puff[0]), lit), body.mul(mm.w));
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

/** A soft coloured glow under a world (its light spilling onto the clouds). */
export function aura(hex: string, size: number, k: number): Sprite {
  const m = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
  const d = length(uv().sub(0.5)).mul(2);
  m.colorNode = vec4(col(hex).mul(pow(fade(1, 0, d), 2.5).mul(k).mul(sin(clock.mul(0.6)).mul(0.12).add(1))), 1);
  const s = new Sprite(m);
  s.scale.setScalar(size);
  s.renderOrder = 2;
  return s;
}

/** A waterfall pouring off an island's lip, fading into mist far below. */
export function waterfall(top: Vector3, height: number, width: number, hex: string): Mesh {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
  const u: N = uv();
  const streak: N = mx_fractal_noise_float(vec3(u.x.mul(7), u.y.mul(2.2).add(clock.mul(0.9)), 0.5), 3, 2, 0.5).mul(0.5).add(0.5);
  const edge = smoothstep(0.0, 0.25, u.x).mul(fade(1.0, 0.75, u.x));
  const fall = smoothstep(0.0, 0.7, u.y);
  m.colorNode = v4(mix(col(hex), col("#ffffff"), streak.mul(0.6)), edge.mul(fall).mul(fade(0.0, 1.0, u.y).mul(0.4).add(0.6)).mul(streak.mul(0.6).add(0.15)).mul(0.75));
  const g = new PlaneGeometry(width, height, 1, 1);
  g.translate(0, -height / 2, 0);
  const mesh = new Mesh(g, m);
  mesh.position.copy(top);
  mesh.renderOrder = 4;
  return mesh;
}
