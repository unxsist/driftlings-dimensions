import { Group, Vector3, type Camera, type Object3D } from "three/webgpu";
import { settings } from "../ui/settings";
import type { Theme } from "./theme";
import type { WorldDef } from "./worldDefs";
import { loadCritters, type CritterShape } from "./critters/kit";
import { Herd } from "./critters/herd";
import { Field, type Clearing } from "./critters/field";
import { BEETLE, CHICKEN, CRAB, HEDGEHOG, Rabbits, Sleepers, Walkers, Watchers, tints, type Life, type Seen } from "./critters/ground";
import { DuckFamily, Darters, Leapers, LilyPond } from "./critters/water";
import { BEE, Bats, Buzzers, DOVE, GULL, MOTH, Perchers, SONGBIRD, type Perch } from "./critters/air";
import { Flock, Glowworms, Petals, SkyWhale } from "./critters/sky";
import { Puffs } from "./critters/puffs";
import type { Features } from "./critters/survey";

export { noFeatures, surveyProp, surveyTree, type Features } from "./critters/survey";

/**
 * The worlds' ambient life: felt creatures and drifting things, render-only (the simulation never
 * hears of them). Less, but noticed: a few of each kind, living away from the paths, and the big
 * moments on a rhythm of their own (world/critters/moments.ts) rather than always there. Each
 * world has its own cast:
 * - Meadow: a rabbit or two that pop out of their burrows where you're looking now and then, a
 *   duck and three ducklings on one brook, lily pads and two frogs, a leaping koi, a dragonfly, a
 *   sleeping fox, a few bees round the hives, songbirds on posts and treetops, two hens and a cat
 *   by the cottages, chimney smoke, a few petals on the wind, a flock crossing now and then.
 * - Cloud: doves on the pillars, a sky whale surfacing from the clouds every few minutes, a
 *   visiting rabbit, a flock (the balloons, kites, airship and petals are world/cloudDecor.ts's).
 * - Crystal: glowing moths, crystal beetles, glow-worms, glowing flakes (the bats and floating
 *   gems are world/cavernGlow.ts's).
 * - Mushroom: a hedgehog, bats under the caps, glow-worms (the forest's frogs, snails, moths and
 *   spores are world/forestLife.ts's).
 * - Coral Cove: gulls on the palms and the lighthouse, crabs on the sand, petals, a flock.
 *
 * Every kind is one instanced draw (world/critters/herd.ts) posed in the vertex shader
 * (world/critters/kit.ts); what comes and goes is only hidden in between, so nothing new is ever
 * compiled mid-game. Walkers keep to open ground, away from the paths, and shy from Driftlings;
 * nothing blocks the view of the paths. Half as many, and no shadows, on the low preset; under
 * reduced motion they all keep still (the drifting petals and flocks go).
 */
export interface CritterOptions {
  def: WorldDef;
  theme: Theme;
  /** Distance to the Driftlings' paths (when the level has no path map). */
  pathDist: (x: number, z: number) => number;
  /** What the dressing's props offer (critters/survey.ts). */
  features: Features;
  /** Where wild flowers grow (bees visit them). */
  flowers: Vector3[];
  /** The level's homes (hens peck about them when there's no cottage). */
  homes: Vector3[];
  /** Scenery that comes already merged (the homesteads): walkers keep off it, birds perch on it. */
  merged?: Object3D | null;
  /** The camera: far things begin in its view, and before the first frame some of the walkers move into it. */
  camera: Camera;
}

export interface Critters {
  group: Group;
  update(t: number, dt: number, driftlings: Vector3[]): void;
  /** The Driftlings, then the critters on the ground, for the grass to bend round (up to `max`). */
  tramplers(driftlings: Vector3[], max: number): Vector3[];
  /** What the critters know of the island (for debugging). */
  field: Field;
  /** Where each of a kind is now (for captures and debugging): the kinds present, if none given. */
  where(kind?: string): [number, number, number][] | string[];
  /** Every instance of every kind, where it is (null while hidden): for measuring the life on screen. */
  snapshot(): Record<string, ([number, number, number] | null)[]>;
  /** Bring a kind's moment on now (the sky whale, a rabbit, a flock), at (x, z) if it can say where: the trailer's cinematic mode. */
  cue(kind: string, at?: [number, number]): boolean;
}

/** One kind's share of a world: how many, and how to bring them to life once their herd exists. */
interface Plan {
  kind: string;
  n: number;
  make(herd: Herd, at: number): Life;
}

/**
 * How much bigger than life each kind is drawn: toy-like next to a Driftling (about 0.6 tall),
 * so they read at a glance and stand out of the grass.
 */
const TOY: Record<string, number> = {
  rabbit: 1.8, duck: 1.6, duckling: 1.7, fox: 1.45, bee: 1.6, songbird: 1.7, chicken: 1.4, cat: 1.45, frog: 1.8, lilypad: 1.5, fish: 1.5,
  dragonfly: 1.5, dove: 1.6, moth: 1.6, beetle: 2.3, bat: 1.6, hedgehog: 1.8, glowworm: 1.3, petal: 1.5, crab: 1.8,
};
/** Kinds on the ground that the grass bends away from, as it does round the Driftlings. */
const TRAMPLERS = ["fox", "rabbit", "chicken", "hedgehog", "beetle", "frog", "crab"];
/** Kinds that cast shadows (the bigger ones on the ground). */
const SHADOWS = new Set(["rabbit", "chicken", "fox", "cat", "hedgehog", "duck"]);
/** Kinds that drift by (and go under reduced motion). */
const DRIFTERS = new Set(["petal", "swift"]);

export async function buildCritters(o: CritterOptions): Promise<Critters | null> {
  const kit = await loadCritters();
  if (!kit.size) return null;
  const { def, theme, features: F } = o;
  const f = new Field(def, o.pathDist);
  for (const c of F.obstacles) f.block(c);
  const perches: Perch[] = [...F.perches];
  if (o.merged) {
    // The homesteads' high points, spread out: barrels, crates, a well, shrubs.
    for (const p of f.blockUnder(o.merged)) if (perches.length < 40 && perches.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 1.6)) perches.push({ ...p, low: true });
  }
  /** The level's own clearings (a campfire glade), kept as places that want room. */
  const clearings: Clearing[] = (def.clearings ?? []).map(([x, z, r]) => ({ x, z, r }));
  f.keep = clearings;
  const low = settings().graphics.preset === "low";
  const { rx, rz } = def.island;
  // A little more life on bigger islands; half as much on the low preset.
  const k = Math.min(1.25, Math.max(0.7, (Math.PI * rx * rz) / 1300)) * (low ? 0.5 : 1);
  const many = (n: number) => Math.max(n > 0 ? 1 : 0, Math.round(n * k));
  const plans: Plan[] = [];
  const add = (kind: string, n: number, make: Plan["make"]) => {
    if (n > 0 && kit.has(kind)) plans.push({ kind, n, make });
  };
  const lifes: Life[] = [];
  const group = new Group();
  group.name = "critters";

  /** Open spots spread over the island, at least `apart` from each other. */
  const spread = (n: number, clear: number, apart: number, near?: { x: number; z: number; r: number }[]) => {
    const out: { x: number; z: number }[] = [];
    for (let tries = 0; out.length < n && tries < n * 40; tries++) {
      const c = near?.length ? near[Math.floor(f.rnd() * near.length)]! : null;
      const p = c ? f.spot(c.x, c.z, c.r, clear, 6) : f.anywhere(clear, 6);
      if (p && out.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > apart)) out.push(p);
    }
    return out;
  };
  // Puffs: chimney smoke and splashes.
  let puffs: Puffs | null = null;
  const splash = (x: number, y: number, z: number, n?: number) => puffs?.splash(x, y, z, n);
  // One brook's life (a duck family, lily pads, a fish): one place to find it, not every stream.
  const brooks = f.brooks.filter((b) => b.length > 6).slice(0, 1);
  /**
   * What the camera sees now, for visitors that come out where you're looking (a rabbit from its
   * burrow): the middle of the frame between the HUD's bands, not too far off.
   */
  const viewNow = (): Seen => {
    const cam = o.camera, v = new Vector3();
    cam.updateMatrixWorld();
    return (x, y, z) => {
      v.set(x, y + 0.2, z);
      if (v.distanceTo(cam.position) > 55) return false;
      v.project(cam);
      return Math.abs(v.x) < 0.75 && v.y > -0.5 && v.y < 0.42 && v.z < 1;
    };
  };

  switch (theme.id) {
    case "meadow": {
      // A rabbit or two in their burrows, popping out now and then where you're looking.
      const rabbits = spread(many(2), 3, 6);
      add("rabbit", rabbits.length, (h) => new Rabbits(h, f, rabbits, tints(["#fff4e6", "#f0b070", "#b07850"]), viewNow));
      // A fox asleep in a quiet corner, by a tree if there's one.
      const den = spread(1, 2.6, 0, F.trunks.map((t) => ({ x: t.x, z: t.z, r: t.r + 1.8 })))[0] ?? spread(1, 2.6, 0)[0];
      if (den) add("fox", 1, (h) => new Sleepers(h, f, [{ ...den, yaw: f.rnd() * Math.PI * 2 }]));
      // A couple of hens about the cottages (or the homes), and a cat on a roof (or a rock).
      const yards = F.ridges.length ? F.ridges.map((r) => ({ x: r.x, z: r.z, r: 3.5 })) : o.homes.map((p) => ({ x: p.x, z: p.z, r: 4 }));
      const hens = yards.length ? spread(many(2), 1.8, 0.7, yards) : [];
      add("chicken", hens.length, (h) => new Walkers(h, f, hens, tints(["#fff8ee", "#f0a050", "#c8582c"]), CHICKEN));
      const seat = F.ridges[0] ?? F.perches.filter((p) => p.low).map((p) => ({ x: p.x, y: p.y, z: p.z, yaw: f.rnd() * 6.28 }))[0];
      if (seat) add("cat", 1, (h) => new Watchers(h, f, [seat], tints(["#ff8a3c", "#8c9ad8", "#4a3858"])));
      if (perches.length >= 2) add("songbird", many(3), (h, at) => new Perchers(h, at, many(3), f, perches, SONGBIRD, tints(["#3c84f0", "#e8343c", "#ffc93c"])));
      // Bees: a few round the hives and the flowers near them (or a couple round the flowers).
      const stops: Vector3[] = [...F.hives];
      const homes = F.hives.map((_, i) => i);
      const near = (p: Vector3) => !F.hives.length || F.hives.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 6);
      for (let i = 0; i < o.flowers.length && stops.length < 24; i += 7) if (near(o.flowers[i]!)) stops.push(o.flowers[i]!);
      const bees = F.hives.length ? Math.min(3, many(F.hives.length + 1)) : stops.length ? many(2) : 0;
      if (stops.length) add("bee", bees, (h, at) => new Buzzers(h, at, bees, f, stops, homes, BEE, tints(["#ffffff"])));
      for (const b of brooks) {
        add("duck", 1, (h, at) => {
          // Her ducklings' herd is made just before hers (see below).
          const kids = herds.get("duckling");
          const kAt = kidsAt;
          kidsAt += 3;
          return new DuckFamily(h, at, kids ?? null, kAt, kids ? 3 : 0, f, b);
        });
        add("duckling", 3, () => ({ update() {} }));
        const pads = many(4);
        add("lilypad", pads, (h, at) => {
          const frogs = herds.get("frog");
          const fAt = frogsAt;
          frogsAt += 2;
          return new LilyPond(h, at, pads, frogs ?? null, fAt, frogs ? 2 : 0, f, b, tints(["#5ed43c", "#9ee04c", "#3ecf8a"]), splash);
        });
        add("frog", 2, () => ({ update() {} }));
        add("fish", 1, (h, at) => new Leapers(h, at, 1, f, b, splash));
        add("dragonfly", 1, (h, at) => new Darters(h, at, 1, f, b, tints(["#28c8c0", "#a57cf2"])));
      }
      add("petal", many(10), (h, at) => new Petals(h, at, many(10), f, tints(["#ff8cc0", "#fff6ee", "#ffd84a", "#8cc860", "#ff9a7a"]), 0.15));
      add("swift", 5, (h, at) => new Flock(h, at, 5, f, tints(["#4e3266", "#3a3a7a"])));
      break;
    }
    case "cloud": {
      // (The balloons, kites, airship and petals are world/cloudDecor.ts's.)
      if (perches.length >= 2) add("dove", many(4), (h, at) => new Perchers(h, at, many(4), f, perches, DOVE, tints(["#fbf6ee", "#ece4ff", "#ffe8d8"])));
      add("whale", 1, (h, at) => new SkyWhale(h, at, f, o.camera, tints(["#7c8cf2"])[0]!));
      const rabbits = spread(1, 3, 4);
      add("rabbit", rabbits.length, (h) => new Rabbits(h, f, rabbits, tints(["#e8b07a"]), viewNow));
      for (const b of brooks) add("fish", 1, (h, at) => new Leapers(h, at, 1, f, b, splash));
      add("swift", 5, (h, at) => new Flock(h, at, 5, f, tints(["#8a7ac8", "#5a4a9a"])));
      break;
    }
    case "crystal": {
      if (F.lights.length) add("moth", many(4), (h, at) => new Buzzers(h, at, many(4), f, F.lights, [], MOTH, tints(["#5ff0ff", "#b48cff", "#ffc04a"])));
      const beetles = spread(many(3), 2.4, 4);
      add("beetle", beetles.length, (h) => new Walkers(h, f, beetles, tints(["#34e0cf", "#ff6ec8", "#ffbf2a"]), BEETLE));
      // (The caverns' bats and floating gems are world/cavernGlow.ts's.)
      const worms = glowSpots(f, many(10), []);
      add("glowworm", worms.length, (h, at) => new Glowworms(h, at, worms, f, tints(["#5ff0ff", "#34e0cf", "#b48cff", "#ff8cd0"])));
      add("petal", many(8), (h, at) => new Petals(h, at, many(8), f, tints(["#9af0ff", "#d0b0ff", "#ff9ce0"]), 1.4));
      break;
    }
    case "mushroom": {
      // The forest's frogs, snails, moths and spores are world/forestLife.ts's; these keep it company.
      const hogs = spread(1, 2.6, 5);
      add("hedgehog", hogs.length, (h) => new Walkers(h, f, hogs, tints(["#9a6450"]), HEDGEHOG));
      if (F.roosts.length) add("bat", many(3), (h, at) => new Bats(h, at, many(3), f, F.roosts, tints(["#ffffff"])));
      const capped = F.caps.flatMap((c) => [0, 1, 2].map((j) => ({ x: c.x + Math.cos(j * 2.1 + c.x) * c.r * 0.55, y: c.under - 0.02, z: c.z + Math.sin(j * 2.1 + c.x) * c.r * 0.55 })));
      const worms = glowSpots(f, many(6), capped);
      add("glowworm", worms.length, (h, at) => new Glowworms(h, at, worms, f, tints(["#8ce8d8", "#b4a0ff"])));
      break;
    }
    case "cove": {
      // A few gulls on the palms and the lighthouse (and off soaring), crabs scuttling on the sand.
      if (perches.length >= 2) add("dove", many(3), (h, at) => new Perchers(h, at, many(3), f, perches, GULL, tints(["#ffffff", "#f4f6ff", "#fff8f0"])));
      const crabs = spread(many(3), 2.4, 4);
      add("crab", crabs.length, (h) => new Walkers(h, f, crabs, tints(["#ff5a3c", "#ff7a4c", "#ff4a6a"]), CRAB));
      add("petal", many(8), (h, at) => new Petals(h, at, many(8), f, tints(["#ff7e9a", "#fff2e2", "#ffb47a", "#ff5a8c"]), 0.2));
      add("swift", 5, (h, at) => new Flock(h, at, 5, f, tints(["#fbfbff", "#e8ecf8"])));
      break;
    }
  }
  if (F.chimneys.length || brooks.length) {
    puffs = new Puffs(F.chimneys, low ? 12 : 22, brooks.length ? (low ? 24 : 48) : 0);
    group.add(puffs.fx.mesh);
    lifes.push(puffs);
  }

  // One herd per kind, sized for every plan of that kind; ducklings and frogs before the
  // families and ponds that move them.
  const herds = new Map<string, Herd>();
  let kidsAt = 0, frogsAt = 0;
  const totals = new Map<string, number>();
  for (const p of plans) totals.set(p.kind, (totals.get(p.kind) ?? 0) + p.n);
  for (const [kind, n] of totals) {
    const h = new Herd(kit.get(kind) as CritterShape, n, !low && SHADOWS.has(kind), TOY[kind] ?? 1);
    herds.set(kind, h);
    group.add(h.mesh);
  }
  const used = new Map<string, number>();
  /** Each kind's lives (to cue their moments). */
  const byKind = new Map<string, Life[]>();
  for (const p of plans) {
    const at = used.get(p.kind) ?? 0;
    used.set(p.kind, at + p.n);
    const life = p.make(herds.get(p.kind)!, at);
    lifes.push(life);
    byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), life]);
  }

  /** Places that want room (`userData.keepClear` on a top-level scene object: a campfire's circle). */
  let keepScan = 0;
  const scanKeep = (scene: Object3D) => {
    const keep: Clearing[] = [...clearings];
    for (const c of scene.children) {
      const r = c.userData.keepClear as number | undefined;
      if (r) keep.push({ x: c.position.x, z: c.position.z, r });
    }
    const changed = keep.length !== f.keep.length || keep.some((k, i) => k.x !== f.keep[i]!.x || k.z !== f.keep[i]!.z);
    f.keep = keep;
    return changed;
  };
  let first = true;
  let wasStill = false;
  const trample: Vector3[] = [];
  const pool = Array.from({ length: 32 }, () => new Vector3());
  const walkers = TRAMPLERS.map((k) => herds.get(k)).filter((h): h is Herd => !!h);
  return {
    group,
    field: f,
    tramplers(driftlings: Vector3[], max: number) {
      if (!walkers.length) return driftlings;
      // Most of the room for the Driftlings, the rest for the critters.
      trample.length = 0;
      for (let i = 0; i < driftlings.length && trample.length < max - 10; i++) trample.push(driftlings[i]!);
      let k = 0;
      for (const h of walkers) {
        for (let i = 0; i < h.count && trample.length < max && k < pool.length; i++) {
          const p = h.positionOf(i);
          if (p) trample.push(pool[k++]!.set(p[0], p[1], p[2]));
        }
      }
      return trample;
    },
    where(kind?: string) {
      if (!kind) return [...herds.keys()];
      const h = herds.get(kind);
      if (!h) return [];
      const out: [number, number, number][] = [];
      for (let i = 0; i < h.count; i++) {
        const p = h.positionOf(i);
        if (p) out.push(p);
      }
      return out;
    },
    cue(kind: string, at?: [number, number]) {
      return (byKind.get(kind) ?? []).some((l) => l.cue?.(at) ?? false);
    },
    snapshot() {
      const out: Record<string, ([number, number, number] | null)[]> = {};
      for (const [kind, h] of herds) out[kind] = Array.from({ length: h.count }, (_, i) => h.positionOf(i));
      return out;
    },
    update(t: number, dt: number, driftlings: Vector3[]) {
      dt = Math.min(dt, 0.1);
      f.driftlings = driftlings;
      if ((keepScan -= dt) <= 0 && group.parent?.parent) {
        keepScan = 1;
        const changed = scanKeep(group.parent.parent);
        // Before the first frame: anything sitting where room is wanted moves off, and some come
        // into the opening view (the menu's, the level's), so there's life to see from the start.
        if (first) {
          const cam = o.camera, v = new Vector3();
          // (Where the rig has just put it: its matrices are otherwise last frame's.)
          cam.updateMatrixWorld();
          const seen = (x: number, y: number, z: number) => {
            v.set(x, y + 0.2, z);
            if (v.distanceTo(cam.position) > 42) return false;
            v.project(cam);
            return Math.abs(v.x) < 0.8 && v.y > -0.75 && v.y < 0.55 && v.z < 1;
          };
          for (const l of lifes) l.settle?.(seen);
        } else if (changed) for (const l of lifes) l.settle?.(() => true);
      }
      const still = settings().access.reduceMotion;
      if (still && !first) {
        if (!wasStill) for (const [kind, h] of herds) if (DRIFTERS.has(kind)) for (let i = 0; i < h.count; i++) h.hide(i);
        wasStill = true;
        for (const h of herds.values()) h.commit();
        return;
      }
      wasStill = false;
      first = false;
      for (const l of lifes) l.update(t, dt);
      for (const h of herds.values()) h.commit();
    },
  };
}

/**
 * Where glow-worms hang: under the given spots (mushroom caps) and from cliff lips round the
 * island (out in front of the cliff face, clear of the paths), spread apart.
 */
function glowSpots(f: Field, n: number, under: { x: number; y: number; z: number }[]): { x: number; y: number; z: number }[] {
  const out = under.slice(0, Math.ceil(n / 2));
  const { cx, cz, rx, rz } = f.island;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
  for (let tries = 0; out.length < n && tries < 900; tries++) {
    const x = cx + (f.rnd() * 2 - 1) * rx, z = cz + (f.rnd() * 2 - 1) * rz;
    const h = f.h(x, z);
    // On the island (off it, the ground is far below), clear of the paths.
    if (h < f.top - 8 || f.pathDist(x, z) < 0.9) continue;
    const [dx, dz] = dirs[Math.floor(f.rnd() * dirs.length)]!;
    if (!(f.h(x + dx! * 1.5, z + dz! * 1.5) < h - 1.2)) continue;
    // Find the lip, then hang just out from it.
    let a = 0, b = 1.5;
    for (let i = 0; i < 6; i++) {
      const m = (a + b) / 2;
      if (f.h(x + dx! * m, z + dz! * m) < h - 0.4) b = m;
      else a = m;
    }
    const p = { x: x + dx! * (a + 0.14), y: h - 0.04, z: z + dz! * (a + 0.14) };
    if (out.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 1.3)) out.push(p);
  }
  return out;
}
