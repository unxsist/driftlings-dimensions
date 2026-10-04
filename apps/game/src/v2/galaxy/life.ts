import { Color, Group, Vector3, type Mesh, type Object3D } from "three/webgpu";
import { loadCritters } from "../world/critters/kit";
import { Herd } from "../world/critters/herd";
import { assemblePart } from "../world/kitCatalog";
import { motes } from "./atmosphere";

/**
 * The galaxy's life, the levels' own cast in miniature (world/critters' kit, one instanced draw
 * per kind):
 * - swifts circling over the Meadow, and now and then a flock crossing from one world to another;
 * - doves round the Cloud Sea's temple, gulls gliding round Coral Cove, bats flitting under the
 *   Mushroom Forest's caps, glowing moths round the Crystal Caverns' islands;
 * - a sky whale and her calf swimming slowly round the galaxy through the cloud sea, rising out of
 *   it and sinking back;
 * - hot-air balloons and an airship drifting round the Cloud Sea;
 * - fireflies round every shrine (thicker round the lit ones), smoke curling from the Meadow's
 *   chimneys, glints on the crystals, and dust motes catching the light.
 * Under reduced motion everything keeps still (the crossing flock stays away).
 */

/** What life needs to know about a world. */
export interface LifeWorld {
  id: string;
  centre: Vector3;
  /** The world's group (it bobs; fireflies ride along in it). */
  group: Group;
  /** Each shrine's lantern (in the galaxy) and whether it's lit. */
  shrines: { pos: Vector3; lit: boolean }[];
  /** Glowing colour, accent (as in galaxy.ts's PALETTE). */
  glow: string;
  accent: string;
}

/** Where the Meadow's chimneys smoke and the crystals glint (relative to their world's middle). */
export interface LifeSpots {
  chimneys: { world: string; at: Vector3 }[];
  glints: { world: string; at: Vector3; r: number }[];
}

const TAU = Math.PI * 2;
const tints = (hex: string[]) => hex.map((h) => new Color(h));

/** One bird (or bat, or moth) going round and round, with its own wobble. */
interface Flier {
  at: number;
  /** The middle it circles, radius, height, angular speed (+ counter-clockwise), phase. */
  c: Vector3;
  r: number;
  h: number;
  w: number;
  ph: number;
  s: number;
  seed: number;
  /** How it flies: wingbeat, how much of the time it glides, how jittery it is. */
  flap: number;
  glide: number;
  wobble: number;
  glow?: boolean;
}

export async function galaxyLife(scene: Object3D, worlds: LifeWorld[], kits: Map<string, Map<string, Object3D>>, spots: LifeSpots, low: boolean) {
  const kit = await loadCritters();
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const k = low ? 0.5 : 1;
  const many = (n: number) => Math.max(1, Math.round(n * k));
  const byId = new Map(worlds.map((w) => [w.id, w]));
  const herds: Herd[] = [];
  const herd = (kind: string, n: number) => {
    const shape = kit.get(kind);
    if (!shape || n <= 0) return null;
    const h = new Herd(shape, n, false, 1);
    h.mesh.renderOrder = 1;
    scene.add(h.mesh);
    herds.push(h);
    return h;
  };

  // ─── Birds, bats and moths, each going round its world ─────────────────────────
  const fliers: { herd: Herd; ones: Flier[] }[] = [];
  const circle = (h: Herd | null, at: number, n: number, o: { c: Vector3; r: [number, number]; h: [number, number]; w: number; s: number; flap: number; glide: number; wobble: number; spread: number; colours: Color[]; glow?: boolean }) => {
    if (!h) return;
    let set = fliers.find((f) => f.herd === h);
    if (!set) fliers.push((set = { herd: h, ones: [] }));
    const ph0 = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      set.ones.push({ at: at + i, c: o.c, r: o.r[0] + rnd() * (o.r[1] - o.r[0]), h: o.h[0] + rnd() * (o.h[1] - o.h[0]), w: o.w * (0.9 + rnd() * 0.2), ph: ph0 + i * o.spread + rnd() * o.spread, s: o.s * (0.85 + rnd() * 0.3), seed: rnd() * 100, flap: o.flap, glide: o.glide, wobble: o.wobble, glow: o.glow });
      h.tint(at + i, o.colours[i % o.colours.length]!, o.glow ? 1 : 0);
    }
  };
  const meadow = byId.get("meadow"), cloud = byId.get("cloud"), cove = byId.get("cove"), mush = byId.get("mushroom"), crystal = byId.get("crystal");
  const nSwift = meadow ? many(6) : 0, nCross = many(7);
  const swifts = herd("swift", nSwift + nCross);
  if (meadow) circle(swifts, 0, nSwift, { c: meadow.centre, r: [11, 15], h: [7, 10], w: 0.16, s: 2.2, flap: 11, glide: 0.4, wobble: 0.5, spread: 0.16, colours: tints(["#4e3266", "#3a3a7a", "#5a3a6a"]) });
  const nDove = cloud ? many(5) : 0, nGull = cove ? many(6) : 0;
  const doves = herd("dove", nDove + nGull);
  if (cloud) circle(doves, 0, nDove, { c: cloud.centre, r: [8, 13], h: [5, 8], w: -0.13, s: 2.2, flap: 14, glide: 0.5, wobble: 0.3, spread: 0.5, colours: tints(["#fbf6ee", "#ece4ff", "#ffe8d8"]) });
  if (cove) circle(doves, nDove, nGull, { c: cove.centre, r: [9, 17], h: [3, 8], w: 0.11, s: 2.4, flap: 12, glide: 0.8, wobble: 0.2, spread: 1.05, colours: tints(["#ffffff", "#f4f6ff", "#fff8f0"]) });
  if (mush) circle(herd("bat", many(6)), 0, many(6), { c: mush.centre, r: [6, 13], h: [3, 7], w: 0.32, s: 2.6, flap: 19, glide: 0, wobble: 1.4, spread: 1.1, colours: tints(["#4a3a6a", "#3a2e58"]) });
  if (crystal) circle(herd("moth", many(8)), 0, many(8), { c: crystal.centre, r: [5, 14], h: [3, 8], w: 0.2, s: 3, flap: 17, glide: 0.1, wobble: 1.1, spread: 0.8, colours: tints(["#5ff0ff", "#b48cff", "#ff8cd0", "#ffc04a"]), glow: true });

  // A flock crossing from one world to another, now and then (a loose V, high over the cloud sea).
  const cross = { t0: -1, wait: 6 + rnd() * 6, dur: 1, from: new Vector3(), to: new Vector3() };
  const crossTints = tints(["#4e3266", "#3a3a7a"]);
  if (swifts) for (let i = 0; i < nCross; i++) {
    swifts.tint(nSwift + i, crossTints[i % 2]!);
    swifts.hide(nSwift + i);
  }
  const pos = new Vector3(), dir = new Vector3(), side = new Vector3();
  function crossing(t: number, dt: number) {
    if (!swifts || worlds.length < 2) return;
    if (cross.t0 < 0) {
      cross.wait -= dt;
      if (cross.wait > 0) return;
      const a = worlds[Math.floor(rnd() * worlds.length)]!;
      let b = worlds[Math.floor(rnd() * worlds.length)]!;
      if (b === a) b = worlds[(worlds.indexOf(a) + 1) % worlds.length]!;
      cross.from.copy(a.centre).add(new Vector3(0, 9, 0));
      cross.to.copy(b.centre).add(new Vector3(0, 9, 0));
      cross.dur = cross.from.distanceTo(cross.to) / 5;
      cross.t0 = t;
    }
    const u = (t - cross.t0) / cross.dur;
    if (u > 1) {
      cross.t0 = -1;
      cross.wait = 25 + rnd() * 30;
      for (let i = 0; i < nCross; i++) swifts.hide(nSwift + i);
      return;
    }
    dir.copy(cross.to).sub(cross.from).normalize();
    side.set(-dir.z, 0, dir.x);
    const yaw = Math.atan2(dir.x, dir.z);
    for (let i = 0; i < nCross; i++) {
      const c = i - (nCross - 1) / 2;
      pos.copy(cross.from).lerp(cross.to, u).addScaledVector(dir, -Math.abs(c) * 0.9).addScaledVector(side, c * 0.8);
      pos.y += Math.sin(u * Math.PI) * 6 + Math.sin(t * 0.9 + i) * 0.3;
      swifts.place(nSwift + i, pos.x, pos.y, pos.z, 2.2, yaw, 0, Math.sin(t * 0.7 + i) * 0.12);
      swifts.pose(nSwift + i, 0, 0, Math.sin(t * 0.6 + i * 0.4) > 0.3 ? 0.08 : Math.sin(t * 13 + i * 1.3) * 0.85, 0);
    }
  }

  // ─── The sky whale and her calf ─────────────────────────────────────────────────
  const whales = herd("whale", 2);
  if (whales) {
    whales.tint(0, new Color("#7c8cf2"), 0.9);
    whales.tint(1, new Color("#9aa6ff"), 1);
  }
  /**
   * Round the galaxy (a wide ellipse clear of every world), rising out of the cloud sea and sinking
   * back. From the overview she's seen on the far side, beyond the worlds; she starts there.
   */
  const WHALE = { cx: -5, cz: -8, rx: 82, rz: 78, w: 0.0105, a0: 3.5 };
  const whaleAt = (t: number, lag: number, out: Vector3) => {
    const a = WHALE.a0 + t * WHALE.w - lag;
    return out.set(WHALE.cx + Math.cos(a) * WHALE.rx, -5.5 + Math.sin(t * 0.05 - lag * 3) * 4.5, WHALE.cz + Math.sin(a) * WHALE.rz);
  };
  const wa = new Vector3(), wb = new Vector3(), beside = new Vector3(0, 1.4, 0);
  function swim(t: number) {
    if (!whales) return;
    for (let i = 0; i < 2; i++) {
      // The calf a little behind her and above.
      const lag = i * 0.05;
      whaleAt(t, lag, wa);
      whaleAt(t + 0.5, lag, wb);
      if (i === 1) {
        wa.add(beside);
        wb.add(beside);
      }
      const yaw = Math.atan2(wb.x - wa.x, wb.z - wa.z);
      const climb = Math.atan2(wb.y - wa.y, Math.hypot(wb.x - wa.x, wb.z - wa.z));
      const s = i ? 1.5 : 2.8;
      whales.place(i, wa.x, wa.y, wa.z, s, yaw, -climb, Math.sin(t * 0.3 + i) * 0.06 + 0.1);
      whales.pose(i, 0, 0, Math.sin(t * (0.9 + i * 0.4) + 1) * 0.25, 0, 0, Math.sin(t * (0.9 + i * 0.4)) * 0.4, 0, Math.sin(t * 0.45) * 0.015);
    }
  }

  // ─── Balloons and an airship round the Cloud Sea ────────────────────────────────
  const craft: { o: Object3D; r: number; a: number; w: number; h: number; bob: number; orbit: boolean; prop: Object3D | null }[] = [];
  if (cloud) {
    const parts = kits.get("cloud");
    const fly = (name: string, r: number, h: number, w: number, s: number, orbit: boolean) => {
      const o = assemblePart(parts, name);
      if (!o) return;
      o.scale.setScalar(s);
      o.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
      scene.add(o);
      let prop: Object3D | null = null;
      o.traverse((c) => (c.userData.motion ? (prop = c) : null));
      craft.push({ o, r, a: rnd() * TAU, w, h, bob: rnd() * 6, orbit, prop });
    };
    fly("balloon", 17, cloud.centre.y + 5, 0.03, 0.42, false);
    fly("balloon_small", 21, cloud.centre.y + 8, 0.022, 0.4, false);
    if (!low) fly("balloon", 24, cloud.centre.y + 2, 0.026, 0.34, false);
    fly("airship", 27, cloud.centre.y + 11, 0.028, 0.5, true);
  }
  function sail(t: number, dt: number) {
    if (!cloud) return;
    for (const d of craft) {
      // Balloons wander slowly to and fro round the world; the airship goes round and round.
      const a = d.orbit ? d.a + t * d.w : d.a + Math.sin(t * d.w + d.bob) * 1.1;
      d.o.position.set(cloud.centre.x + Math.cos(a) * d.r, d.h + Math.sin(t * 0.4 + d.bob) * 0.35, cloud.centre.z + Math.sin(a) * d.r * 0.8);
      d.o.rotation.y = d.orbit ? -a - Math.PI / 2 : t * 0.04 + d.bob;
      if (d.prop) d.prop.rotation.x += dt * 9;
    }
  }

  // ─── Fireflies, smoke, glints and dust ──────────────────────────────────────────
  for (const w of worlds) {
    // Round every shrine, thicker round the lit ones (local to the world, so they bob with it).
    const at: [number, number, number][] = [];
    for (const s of w.shrines) {
      for (let i = 0; i < (s.lit ? 7 : 2); i++) {
        const a = rnd() * TAU, d = 0.6 + rnd() * 1.6;
        at.push([s.pos.x - w.centre.x + Math.cos(a) * d, s.pos.y - w.centre.y - 1.1 + rnd() * 2.4, s.pos.z - w.centre.z + Math.sin(a) * d]);
      }
    }
    const n = Math.max(1, Math.round(at.length * (low ? 0.5 : 1)));
    w.group.add(motes({ count: n, seed: 300 + worlds.indexOf(w), at: (i) => at[i % at.length]!, size: [0.12, 0.24], colors: ["#ffd27a", "#fff0a0", w.glow], motion: "wander", speed: 0.7, amp: 0.45, alpha: 0.95 }));
  }
  for (const c of spots.chimneys) {
    const w = byId.get(c.world);
    if (!w) continue;
    w.group.add(motes({ count: low ? 5 : 9, seed: 500 + c.at.x, at: () => [c.at.x, c.at.y + 0.1, c.at.z], size: [0.3, 0.42], colors: ["#b4a4bc", "#c4b4c4", "#a898b0"], motion: "smoke", speed: 1, amp: 2.4, alpha: 0.42, additive: false }));
  }
  const byWorld = new Map<string, LifeSpots["glints"]>();
  for (const g of spots.glints) byWorld.set(g.world, [...(byWorld.get(g.world) ?? []), g]);
  for (const [id, gl] of byWorld) {
    const w = byId.get(id);
    if (!w) continue;
    w.group.add(motes({ count: gl.length * 2, seed: 700, at: (i, r) => {
      const g = gl[i % gl.length]!;
      return [g.at.x + (r() - 0.5) * g.r, g.at.y + (r() - 0.3) * g.r, g.at.z + (r() - 0.5) * g.r];
    }, size: [0.35, 0.7], colors: ["#ffffff", w.accent, w.glow], motion: "sparkle", speed: 0.8, amp: 0, flare: true, alpha: 1 }));
  }
  // Dust catching the light, drifting through the whole galaxy at every depth.
  scene.add(motes({ count: low ? 40 : 90, seed: 919, at: (_i, r) => [-3 + (r() - 0.5) * 150, -8 + r() * 34, -10 + (r() - 0.5) * 130], size: [0.3, 0.75], colors: ["#fff4dc", "#ffe0b0", "#ffd0e8"], motion: "drift", speed: 0.6, amp: 4, alpha: 0.4 }));

  let was = -1;
  return {
    /** Where the first of a kind is now (for captures and debugging). */
    where: (kind: string) => herds.find((h) => h.kind === kind)?.positionOf(0) ?? null,
    /** Each frame (t: the galaxy's clock, which stands still for reduced motion). */
    update(t: number, dt: number, still: boolean) {
      if (still) {
        // Everything keeps still; the crossing flock goes.
        if (swifts && cross.t0 >= 0) {
          for (let i = 0; i < nCross; i++) swifts.hide(nSwift + i);
          cross.t0 = -1;
        }
        if (was !== t) {
          was = t;
          step(t, 0);
        }
        for (const h of herds) h.commit();
        return;
      }
      step(t, dt);
      crossing(t, dt);
      for (const h of herds) h.commit();
    },
  };

  function step(t: number, dt: number) {
    for (const { herd: h, ones } of fliers) {
      for (const o of ones) {
        const a = o.ph + t * o.w;
        const r = o.r * (1 + 0.12 * Math.sin(a * 0.7 + o.seed));
        const wb = o.wobble;
        const x = o.c.x + Math.cos(a) * r + Math.sin(t * 2.3 + o.seed) * 0.5 * wb;
        const z = o.c.z + Math.sin(a) * r * 0.85 + Math.cos(t * 1.9 + o.seed) * 0.5 * wb;
        const y = o.c.y + o.h + Math.sin(a * 2 + o.seed) * 0.7 + Math.sin(t * 3.1 + o.seed) * 0.35 * wb;
        // Heading along the circle (its way round), banking into the turn.
        const yaw = Math.atan2(-Math.sin(a) * Math.sign(o.w), Math.cos(a) * 0.85 * Math.sign(o.w));
        h.place(o.at, x, y, z, o.s, yaw, 0, -0.3 * Math.sign(o.w));
        const gliding = Math.sin(t * 0.55 + o.seed) * 0.5 + 0.5 < o.glide;
        h.pose(o.at, 0, 0, gliding ? 0.12 : Math.sin(t * o.flap + o.seed) * 0.85, 0);
        if (o.glow) h.glow(o.at, 0.65 + 0.35 * Math.sin(t * 2.2 + o.seed));
      }
    }
    swim(t);
    sail(t, dt);
  }
}
