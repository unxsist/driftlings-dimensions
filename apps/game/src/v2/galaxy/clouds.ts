import { InstancedBufferAttribute, InstancedBufferGeometry, Line3, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type Camera, type WebGPURenderer } from "three/webgpu";
import { attribute, cameraProjectionMatrix, float, floor, length, mix, modelViewMatrix, positionGeometry, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4 } from "three/tsl";
import { fade } from "../gfx/tslUtil";
import { CloudBanks, TILES, bakeBillows, type Billow, type BillowLook } from "../world/billows";
import { clock, tone } from "./atmosphere";

/**
 * The galaxy's clouds (the billows: world/billows.ts): cumulus banks drifting under and between
 * the worlds, a cloud sea the islands rise out of, mist hugging the islands' roots and adrift between
 * the worlds, spray where the waterfalls thin out, and wisps streaming past the camera as it flies.
 * Lit peach-cream on top, rose, lilac underneath (the galaxy's `tone`, drifting with its day); they
 * fade softly against the scene's depth, so roots and waterfalls sink into them.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const v3: N = vec3, v4: N = vec4;

export type { Billow };

/** The galaxy's billows: its sunset colours, softly faded into the islands. */
export function galaxyClouds(renderer: WebGPURenderer, billows: Billow[]): CloudBanks {
  const [top, lit, mid, shade] = tone.cloud as N[];
  const look: BillowLook = {
    clock, top, lit, mid, shade, rim: tone.cloudRim, haze: mix((tone.sky as N[])[0], mid, 0.55),
    far: [120, 300, 0.5], near: [4, 16], soft: true, lift: 0,
  };
  return new CloudBanks(renderer, billows, look, "galaxy:clouds");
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
    return seg.at(t, q).distanceTo(p) > c.r * (0.15 + 0.85 * t) + b.r * 1.1;
  }));
}
