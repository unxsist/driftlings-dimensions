import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshStandardNodeMaterial, Vector3, type Object3D } from "three/webgpu";
import { attribute, color, float, max, mix, mx_noise_float, normalize, positionWorld, pow, sin, smoothstep, transformNormalToView, uniform, vec3 } from "three/tsl";
import { LState, type PathLevel, type PathSim } from "@driftlings/pathsim";
import { palette } from "../world/theme";
import { loadKit, partNow } from "../world/kits";
import { GlowParticles } from "../world/particles";
import { settings } from "../ui/settings";
import { audio } from "../audio";
import { besidePath, type Ground } from "./spots";
import { waterBodies, waterLevel, type WaterBody } from "./tideWater";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The water grid's cell (world units). */
const CELL = 0.36;
/** Water thins out over this distance from the island's rim (it never hangs over the edge). */
const RIM = 1.8;

interface Pool {
  body: WaterBody;
  mesh: Mesh;
  /** Low spots in it (buoys bob there) and points on it (sparkles). */
  deep: Vector3[];
  spots: Vector3[];
  level: number;
}

/**
 * Coral Cove's water: a turquoise lagoon over each tide crossing and lagoon, drawn over the
 * island's own sandy ground. A tide's water rises over the sandbar and sinks off it on the sim's
 * own cycle (path/tideWater.ts), so it floods exactly when the Driftlings find it flooded. The
 * water is clear over the sand and deepens to teal, with foam lapping wherever it meets the
 * shore, caustics in the shallows and the sun glinting on it; striped tide posts mark each
 * crossing's shores and buoys bob on the deep water. The ripples stand still with reduced motion;
 * the tide itself never does (it's the game's clock).
 */
export class Tides {
  readonly group = new Group();
  readonly pools: Pool[] = [];
  /** Seconds of ripple motion (frozen with reduced motion). */
  private clock = uniform(0);
  private sparkles: GlowParticles;
  private sparkleAt: { pool: number; p: Vector3; phase: number }[] = [];
  private posts: { at: Vector3; yaw: number }[] = [];
  private buoys: { o: Object3D; pool: number; k: number }[] = [];
  private lastTick = -1;

  constructor(private level: PathLevel, private ground: Ground) {
    const bodies = waterBodies(level);
    if (!bodies.length) {
      this.sparkles = new GlowParticles(1);
      return;
    }
    const mat = this.waterMat();
    const surfaces = this.surfaces(bodies);
    bodies.forEach((b, bi) => {
      const built = surfaces[bi];
      if (!built) return;
      const mesh = new Mesh(built.geo, mat);
      mesh.renderOrder = 2;
      mesh.receiveShadow = false;
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.pools.push({ body: b, mesh, deep: built.deep, spots: built.spots, level: b.mid });
    });
    // Tide posts on both shores of every crossing.
    level.edges.forEach((E) => {
      if (E.kind !== "tide") return;
      for (const n of [E.a, E.b]) {
        const at = besidePath(level, n, ground, 1.15);
        const far = level.nodes[n === E.a ? E.b : E.a]!.pos;
        this.posts.push({ at, yaw: Math.atan2(far[0] / 1024 - at.x, far[2] / 1024 - at.z) });
      }
    });
    // Glints on the water (fewer on the low preset).
    const per = settings().graphics.preset === "low" ? 6 : 18;
    this.pools.forEach((p, k) => {
      for (let j = 0; j < per && p.spots.length; j++) this.sparkleAt.push({ pool: k, p: p.spots[(j * 7919) % p.spots.length]!, phase: Math.random() * 10 });
    });
    this.sparkles = new GlowParticles(Math.max(1, this.sparkleAt.length));
    this.group.add(this.sparkles.mesh);
  }

  /**
   * Every body's water surface at its highest: a grid over the ground the water can reach,
   * flooded out from the body's own paths through every spot low enough to be under water at its
   * high tide (so a basin fills, and the dunes round it hold the water in). All the bodies flood at
   * once, so a spot belongs to whichever reaches it first: two lagoons never stack two waters.
   */
  private surfaces(bodies: WaterBody[]): ({ geo: BufferGeometry; deep: Vector3[]; spots: Vector3[] } | null)[] {
    const g = (x: number, z: number) => this.ground(x, z);
    const i0 = Math.floor(Math.min(...bodies.map((b) => b.min[0])) / CELL), j0 = Math.floor(Math.min(...bodies.map((b) => b.min[1])) / CELL);
    const nx = Math.ceil(Math.max(...bodies.map((b) => b.max[0])) / CELL) - i0 + 1, nz = Math.ceil(Math.max(...bodies.map((b) => b.max[1])) / CELL) - j0 + 1;
    const X = (i: number) => (i0 + i) * CELL, Z = (j: number) => (j0 + j) * CELL;
    const floor = new Float32Array(nx * nz).fill(NaN), rim = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = X(i), z = Z(j), h = g(x, z);
      if (Number.isNaN(h)) continue;
      floor[j * nx + i] = h;
      // How far in from the island's rim (the water thins out towards it).
      let r = RIM;
      for (let k = 1; k <= 6 && r === RIM; k++) {
        const d = (k / 6) * RIM;
        for (let a = 0; a < 8; a++) if (Number.isNaN(g(x + Math.cos(a * 0.785) * d, z + Math.sin(a * 0.785) * d))) {
          r = d - RIM / 6;
          break;
        }
      }
      rim[j * nx + i] = r;
    }
    // Flood out from every body's paths at once, through the low ground (breadth first).
    const owner = new Int16Array(nx * nz).fill(-1);
    let front: number[] = [];
    const low = (k: number, b: number) => !Number.isNaN(floor[k]!) && floor[k]! < bodies[b]!.high + 0.04;
    const inBox = (b: WaterBody, i: number, j: number) => X(i) >= b.min[0] && X(i) <= b.max[0] && Z(j) >= b.min[1] && Z(j) <= b.max[1];
    bodies.forEach((b, bi) => {
      for (const e of b.edges) for (const p of this.level.edges[e]!.pts) {
        const i = Math.round(p[0] / 1024 / CELL) - i0, j = Math.round(p[2] / 1024 / CELL) - j0;
        if (i < 0 || j < 0 || i >= nx || j >= nz || !inBox(b, i, j)) continue;
        const k = j * nx + i;
        if (owner[k]! < 0 && low(k, bi)) {
          owner[k] = bi;
          front.push(k);
        }
      }
    });
    while (front.length) {
      const next: number[] = [];
      for (const k of front) {
        const i = k % nx, j = (k - i) / nx, bi = owner[k]!;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const a = i + di, c = j + dj;
          if (a < 0 || c < 0 || a >= nx || c >= nz) continue;
          const m = c * nx + a;
          if (owner[m]! >= 0 || !low(m, bi) || !inBox(bodies[bi]!, a, c)) continue;
          owner[m] = bi;
          next.push(m);
        }
      }
      front = next;
    }
    return bodies.map((b, bi) => {
      const pos: number[] = [], fl: number[] = [], rims: number[] = [], idx: number[] = [];
      const vid = new Map<number, number>();
      const vert = (k: number) => {
        let v = vid.get(k);
        if (v === undefined) {
          vid.set(k, (v = pos.length / 3));
          pos.push(X(k % nx), 0, Z(Math.floor(k / nx)));
          fl.push(floor[k]!);
          rims.push(rim[k]! / RIM);
        }
        return v;
      };
      const deep: Vector3[] = [], spots: Vector3[] = [];
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const ks = [j * nx + i, j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1];
        // A quad with a corner in this body's water (its others may be the shore it laps), and
        // none in another's.
        if (!ks.some((k) => owner[k] === bi) || ks.some((k) => owner[k]! >= 0 && owner[k] !== bi) || ks.some((k) => Number.isNaN(floor[k]!))) continue;
        if (Math.max(...ks.map((k) => rim[k]!)) <= 0) continue;
        const [a, r, d, e] = ks.map(vert) as [number, number, number, number];
        idx.push(a, d, r, r, d, e);
        const top = Math.max(...ks.map((k) => floor[k]!)), x = X(i) + CELL / 2, z = Z(j) + CELL / 2;
        if (top < b.low - 0.25 && (i * 31 + j * 17) % 23 === 0) deep.push(new Vector3(x, top, z));
        if (top < b.mid && (i * 13 + j * 7) % 5 === 0) spots.push(new Vector3(x, top, z));
      }
      if (!idx.length) return null;
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute("floor", new BufferAttribute(new Float32Array(fl), 1));
      geo.setAttribute("rim", new BufferAttribute(new Float32Array(rims), 1));
      geo.setAttribute("normal", new BufferAttribute(new Float32Array(pos.length).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
      geo.setIndex(idx);
      return { geo, deep, spots };
    });
  }

  /**
   * Lagoon water: clear and pale over the sand, deepening to teal; foam lapping at the shore (a
   * band where the water is shallowest, broken up and breathing in and out), caustics dancing in
   * the shallows, and sun glints bright enough for the bloom.
   */
  private waterMat() {
    const m = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, roughness: 0.1, metalness: 0 });
    const t: N = this.clock;
    const floorY: N = attribute("floor", "float");
    const depth: N = positionWorld.y.sub(floorY);
    const x: N = positionWorld.x, z: N = positionWorld.z;
    const n1: N = mx_noise_float(vec3(x.mul(0.45).add(t.mul(0.07)), z.mul(0.45), t.mul(0.05)));
    const n2: N = mx_noise_float(vec3(x.mul(1.7).sub(t.mul(0.21)), z.mul(1.7).add(t.mul(0.13)), 4));
    const n3: N = mx_noise_float(vec3(x.mul(3.1), z.mul(3.1), t.mul(0.4)));
    const deepK: N = smoothstep(0.02, 0.95, depth.add(n1.mul(0.08)));
    const body: N = mix(palette.waterShallow, palette.waterDeep, pow(deepK, float(0.8)));
    // Foam at the shore: a ragged band that swells and slackens like small waves lapping in.
    const lap: N = sin(t.mul(1.6).add(x.mul(0.5)).add(z.mul(0.35))).mul(0.035);
    const band: N = float(1).sub(smoothstep(0.0, max(float(0.03), n2.mul(0.05).add(0.1).add(lap)), depth));
    const froth: N = smoothstep(-0.25, 0.45, n3.add(n2.mul(0.5)));
    const foam: N = band.mul(froth.mul(0.7).add(0.3)).clamp(0, 1);
    // Caustics: a shifting net of light on the sand, only where it's shallow.
    const net: N = sin(x.mul(6.3).add(sin(z.mul(3.1).add(t.mul(0.9))).mul(1.6)).add(t.mul(0.7)))
      .mul(sin(z.mul(5.9).add(sin(x.mul(3.7).sub(t.mul(0.8))).mul(1.4)).sub(t.mul(0.6)))).abs();
    const caustic: N = pow(float(1).sub(net), float(16)).mul(float(1).sub(deepK)).mul(smoothstep(-0.3, 0.6, n1)).mul(0.22);
    const foamCol = color("#fffaf0");
    m.colorNode = mix(body, foamCol, foam);
    // Fades in at the waterline (no hard seam on the sand), clearer when shallow.
    // …and thins out towards the island's rim, where nothing could hold it.
    const rimK: N = smoothstep(0.0, 0.7, attribute("rim", "float"));
    m.opacityNode = smoothstep(-0.005, 0.035, depth).mul(mix(float(0.42), float(0.9), deepK).add(foam.mul(0.5))).clamp(0, 0.96).mul(rimK);
    m.normalNode = transformNormalToView(normalize(vec3(n2.mul(0.16).add(n1.mul(0.1)), 1, n3.mul(0.12))));
    m.roughnessNode = mix(float(0.06), float(0.6), foam);
    // Sun glints on the ripple crests (over 1 so the bloom catches them), and a soft self-light so
    // the lagoon reads bright turquoise even in shadow.
    const glint: N = pow(max(n3.mul(0.6).add(n2.mul(0.5)), 0), float(7)).mul(9).mul(float(1).sub(foam));
    m.emissiveNode = body.mul(0.3).add(vec3(1.0, 0.9, 0.7).mul(glint)).add(vec3(1, 0.98, 0.9).mul(caustic)).add(foamCol.mul(foam.mul(0.25)));
    return m;
  }

  /** Tide posts and buoys from the Coral Cove kit (nothing if it isn't there). */
  async loadKits() {
    if (!this.pools.length && !this.posts.length) return;
    const kit = await loadKit("cove");
    for (const p of this.posts) {
      const o = partNow(kit, "tide_post");
      if (!o) break;
      o.position.copy(p.at);
      o.rotation.y = p.yaw;
      this.group.add(o);
    }
    this.pools.forEach((pool, k) => {
      pool.deep.slice(0, 2).forEach((d, j) => {
        const o = partNow(kit, "buoy");
        if (!o) return;
        o.position.copy(d);
        o.rotation.y = j * 2.1 + k;
        o.userData.dynamic = true;
        this.group.add(o);
        this.buoys.push({ o, pool: k, k: j });
      });
    });
  }

  /** The water's height in body `k` now. */
  levelOf(k: number) {
    return this.pools[k]?.level ?? NaN;
  }

  /** Each frame: the water to the tide's height (at the sim's fractional tick), ripples, glints, buoys. */
  update(dt: number, sim: PathSim, posOf?: (i: number) => Vector3 | null) {
    if (!this.pools.length) return;
    const still = settings().access.reduceMotion;
    if (!still) this.clock.value = (this.clock.value as number) + dt;
    const tick = sim.tick;
    for (const p of this.pools) {
      p.level = waterLevel(p.body, Math.max(0, tick));
      p.mesh.position.y = p.level;
    }
    const now = this.clock.value as number;
    for (const b of this.buoys) {
      const lv = this.pools[b.pool]!.level;
      b.o.position.y = lv + (still ? 0 : Math.sin(now * 1.7 + b.k * 2) * 0.05);
      b.o.rotation.z = still ? 0 : Math.sin(now * 1.3 + b.k) * 0.12;
    }
    const P = this.sparkles.pos, C = this.sparkles.col;
    this.sparkleAt.forEach((s, i) => {
      const lv = this.pools[s.pool]!.level, wet = lv > s.p.y + 0.05;
      const tw = still ? 0.5 : Math.max(0, Math.sin(now * 2.3 + s.phase * 3.1)) ** 6;
      P.set([s.p.x + Math.sin(s.phase) * 0.3, lv + 0.03, s.p.z + Math.cos(s.phase) * 0.3, 0.14 + tw * 0.12], i * 4);
      C.set([2.4, 2.2, 1.8, wet ? tw * 0.9 : 0], i * 4);
    });
    this.sparkles.commit();
    // A paddle stroke now and then for each paddler (on the sim's clock, so fast-forward is quicker).
    if (sim.tick !== this.lastTick && posOf) {
      let sounds = 0;
      for (let t = Math.max(this.lastTick + 1, sim.tick - 4); t <= sim.tick && sounds < 2; t++) {
        for (let i = 0; i < sim.stats.spawned && sounds < 2; i++) {
          if (sim.lem.state[i] !== LState.PADDLE || (t + i * 13) % 34 !== 0) continue;
          const p = posOf(i);
          if (!p) continue;
          audio.sfx("paddle", { pos: [p.x, p.y, p.z], volume: 0.6 });
          sounds++;
        }
      }
      this.lastTick = sim.tick;
    }
  }

  /** The middle of a tide crossing (for its sounds). */
  middleOf(e: number): Vector3 {
    const E = this.level.edges[e]!, p = E.pts[Math.floor(E.pts.length / 2)]!;
    return new Vector3(p[0] / 1024, p[1] / 1024, p[2] / 1024);
  }
}

/** Grass never grows where the water can reach (path/levelWorld.ts asks before it plants). */
export function underWater(level: PathLevel, ground: Ground): (x: number, y: number, z: number) => boolean {
  const bodies = waterBodies(level);
  if (!bodies.length) return () => false;
  return (x, y, z) => bodies.some((b) => x > b.min[0] && x < b.max[0] && z > b.min[1] && z < b.max[1] && (Number.isNaN(y) ? ground(x, z) : y) < b.high + 0.08);
}
