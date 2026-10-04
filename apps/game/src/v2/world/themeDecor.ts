import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshBasicNodeMaterial, MeshStandardMaterial, PlaneGeometry, Points, PointsNodeMaterial, Vector3, type Object3D, type Scene } from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { color, float, length, positionWorld, sin, time, uv } from "three/tsl";
import { loadKit, partNow, sizeOf, type KitName } from "./kits";
import { assemblePart } from "./kitCatalog";
import { floatsIsles } from "./backdrop";
import { tickLife } from "./kitLife";
import { mergeStatic } from "../gfx/mergeStatic";
import { fade } from "../gfx/tslUtil";
import type { Theme } from "./theme";
import type { WorldDef } from "./worldDefs";

/**
 * How each world dresses its islands from the Blender kits (props_<world>.py): what stands in
 * for trees, what's scattered off the paths, and — at night — the stars and the moon.
 */

/** What stands where a level's trees go, per world: part names ("kit:part" for another kit's). */
const BIGS: Record<Theme["trees"], { kit: "crystal" | "cloud" | "mushroom" | "cove"; parts: string[] } | null> = {
  oak: null,
  crystal: { kit: "crystal", parts: ["crystal_giant", "caverns:crystal_spire", "crystal_giant", "stalagmite_b", "caverns:crystal_spire", "crystal_cluster_b"] },
  ruin: { kit: "cloud", parts: ["blossom_tree", "arch", "topiary_cypress", "pillar", "blossom_tree", "sail", "pillar_broken_a"] },
  // The Mushroom forest's giants in a moonlit few colours: indigo-and-gold, teal, an old hollow
  // tree, the lilac bell trio, a rose cap now and then, a cottage. (The orange pair and the green
  // parasol are left to the level's own dressing: among the moss and the lanterns they shout.)
  mushroom: { kit: "mushroom", parts: ["toadstool_indigo", "giant_mushroom_b", "hollow_tree", "toadstool_trio", "giant_mushroom_a", "toadstool_indigo", "mushroom_house", "giant_mushroom_b"] },
  palm: { kit: "cove", parts: ["palm_a", "palm_b", "palm_a", "palm_short", "palm_b"] },
};

/** A maker for the world's big props (seed, wanted height) → a placed copy; null → use an oak. */
export async function themedBigs(theme: Theme): Promise<((seed: number, h: number) => Object3D | null) | null> {
  const b = BIGS[theme.trees];
  if (!b) return null;
  const parts = await loadKit(b.kit);
  if (!parts.size) return null;
  const others = new Map<string, Map<string, Object3D>>();
  for (const n of b.parts) {
    const k = n.split(":")[0]!;
    if (n.includes(":") && !others.has(k)) others.set(k, await loadKit(k as KitName));
  }
  const heights = new Map<string, number>();
  return (seed, h) => {
    const full = b.parts[seed % b.parts.length]!;
    const [kit, name] = full.includes(":") ? (full.split(":") as [string, string]) : [b.kit, full];
    // Whole, with its pieces (a bell tower's bell); a part from another kit as it is.
    const o = (kit === b.kit ? assemblePart(parts, name) : partNow(others.get(kit), name)) ?? partNow(parts, b.parts[0]!);
    if (!o) return null;
    let nat = heights.get(full);
    if (nat === undefined) heights.set(full, (nat = sizeOf(o).y || 1));
    // Trees want 4.8–9.3 tall; the big props keep closer to their own size.
    const want = name === "mushroom_house" ? 3.6 : name.startsWith("pillar") ? 3.5 : Math.min(h, nat * 1.5);
    o.scale.setScalar(Math.max(0.6, want / nat));
    return o;
  };
}

/** Every model a world's island is built from (to start downloading them all at once). */
export function worldModels(theme: Theme): string[] {
  // Meadow and crystal kits are always in play (guide signposts, link props).
  const kits = new Set<string>(["meadow", "crystal"]);
  // The Crystal Caverns' living cave and camp (world/crystalDecor.ts).
  if (theme.id === "crystal") kits.add("caverns");
  for (const s of SCATTER[theme.id]) kits.add(s.kit);
  const b = BIGS[theme.trees];
  if (b) kits.add(b.kit);
  // The homesteads' clutter and the lush rims (world/homestead.ts); the Mushroom forest has its
  // villages, Coral Cove its beach huts.
  if (theme.id !== "mushroom" && theme.id !== "cove") kits.add("clutter");
  // The far islands, in the worlds that float them (world/backdrop.ts).
  if (floatsIsles(theme.id)) kits.add("farisles");
  return ["galaxy", "tree", "rocks", "flowers", "mushrooms", "butterfly", "critters", "portal", "home", "driftling", "tools", "umbrella", "items", "raft", ...(theme.id === "meadow" ? [] : ["outfits"]), ...(theme.id === "cove" ? ["outfits_cove"] : []), ...kits].map((n) => `/assets/${n}.glb`);
}

/** Rocks take on the world's stone (a multiply tint on their materials). */
export function tintRock(o: Object3D, hex: string) {
  const c = new Color(hex);
  o.traverse((x) => {
    const m = x as Mesh;
    if (!m.isMesh) return;
    const mat = (m.material as MeshStandardMaterial).clone();
    mat.color.multiply(c);
    m.material = mat;
  });
}

/**
 * Props scattered off the paths, per world: which parts, how many per 100 m² of land, how far from
 * any path. With `reach`, the ground must be land and level (within `flat`) that far round, for
 * wide props (a fairy ring, a log) that mustn't hang over a cliff's lip. With `clump`, each one
 * gathers a few smaller parts round it (a mossy rock and its toadstools): little groups with open
 * ground between, rather than an even sprinkle.
 */
interface ScatterRule { kit: "meadow" | "crystal" | "cloud" | "mushroom" | "cove"; parts: string[]; per100: number; clear: number; scale: [number, number]; light?: string; reach?: number; flat?: number; clump?: { parts: string[]; n: [number, number]; scale: [number, number] } }
const SCATTER: Record<Theme["id"], ScatterRule[]> = {
  meadow: [
    { kit: "meadow", parts: ["boulder_a", "boulder_b"], per100: 0.9, clear: 2.2, scale: [0.8, 1.3] },
    { kit: "meadow", parts: ["beehive_skep", "beehive_box", "sheep", "sheep"], per100: 0.35, clear: 2.6, scale: [0.9, 1.1] },
    { kit: "meadow", parts: ["reeds", "stepping_stones"], per100: 0.3, clear: 2, scale: [0.9, 1.2] },
    { kit: "meadow", parts: ["windmill_body"], per100: 0.06, clear: 4, scale: [1, 1] },
  ],
  // The Crystal Caverns scatter their own (world/crystalDecor.ts: clumps, plants, the rims, the camp…).
  crystal: [],
  cloud: [
    { kit: "cloud", parts: ["pillar_broken_a", "pillar_broken_b", "pillar", "nest_pillar"], per100: 0.55, clear: 2.4, scale: [0.85, 1.15] },
    { kit: "cloud", parts: ["cloud_bush", "flower_bed", "cloud_bush", "flower_pots", "planter_urn", "topiary_ball", "planter_box"], per100: 1.2, clear: 1.7, scale: [0.85, 1.2] },
    { kit: "cloud", parts: ["blossom_tree", "topiary_cypress", "blossom_tree", "hedge"], per100: 0.4, clear: 2.4, scale: [0.85, 1.2] },
    { kit: "cloud", parts: ["banner", "bird_nest", "kite_post", "sundial"], per100: 0.25, clear: 2.2, scale: [0.9, 1.1] },
    { kit: "cloud", parts: ["steps", "marble_stairs", "rune_pedestal", "mosaic_floor"], per100: 0.15, clear: 2.6, scale: [1, 1] },
  ],
  // A calm night forest: a few fallen logs and old trunks, and the undergrowth in little clumps
  // (a mossy rock or a shelf fungus with toadstools and puffballs round it), open moss between and
  // clear ground along the paths. The light is the lanterns' (the village's, and a few strings).
  mushroom: [
    { kit: "mushroom", parts: ["fairy_ring"], per100: 0.04, clear: 3, scale: [0.9, 1.1], reach: 1.6, flat: 0.35 },
    { kit: "mushroom", parts: ["mossy_log", "shelf_trunk", "moss_curtain", "mossy_log"], per100: 0.25, clear: 2.6, scale: [0.85, 1.1], reach: 1.4, flat: 0.5 },
    { kit: "mushroom", parts: ["moss_rock", "shelf_fungi", "moss_rock", "glow_plants"], per100: 0.35, clear: 2.3, scale: [0.85, 1.15],
      clump: { parts: ["cap_cluster", "puffballs", "cap_cluster", "glow_flowers", "puffballs", "coral_fungi"], n: [2, 3], scale: [0.85, 1.2] } },
    { kit: "mushroom", parts: ["lantern_string"], per100: 0.1, clear: 3.4, scale: [1, 1], light: "#ffb45a" },
    { kit: "mushroom", parts: ["spirit_post", "firefly_jar"], per100: 0.08, clear: 2.4, scale: [1, 1.15] },
  ],
  cove: [
    { kit: "cove", parts: ["dune_grass", "dune_grass", "shells", "driftwood", "dune_grass"], per100: 1.5, clear: 1.6, scale: [0.85, 1.25] },
    { kit: "cove", parts: ["coral_a", "coral_b", "coral_c", "tidepool_rocks", "starfish", "crab"], per100: 0.7, clear: 1.8, scale: [0.8, 1.2] },
    { kit: "cove", parts: ["palm_short", "parasol", "sandcastle", "rowboat"], per100: 0.3, clear: 2.4, scale: [0.9, 1.1] },
    { kit: "cove", parts: ["tiki_lantern"], per100: 0.22, clear: 2, scale: [1, 1], light: "#ffb45a" },
  ],
};

/** Where a scattered prop stands, and how much room it keeps clear. */
export interface Scattered {
  name: string;
  x: number;
  z: number;
  r: number;
}

/**
 * Scatter the world's props, clear of `avoid` (a village's houses, the Cloud Sea's gardens, a
 * level's own props); returns a
 * per-frame updater (windmill sails turn, the kits' life goes on) and what was put where (the
 * homesteads keep clear of it, and stack hay round a windmill). `onPlace` hears of each prop as
 * it's placed, before they're merged (the critters note perches, hives, lights).
 */
export async function scatterTheme(scene: Scene, theme: Theme, def: WorldDef, pathDist: (x: number, z: number) => number, avoid: { x: number; z: number; r: number }[] = [], onPlace?: (part: string, o: Object3D) => void): Promise<{ update: (dt: number) => void; placed: Scattered[] }> {
  const spinners: Object3D[] = [];
  const list = SCATTER[theme.id];
  const kits = new Map<string, Map<string, Object3D>>();
  for (const s of list) if (!kits.has(s.kit)) kits.set(s.kit, await loadKit(s.kit));
  if ([...kits.values()].every((k) => !k.size)) return { update: () => {}, placed: [] };
  const { cx, cz, rx, rz } = def.island;
  const area = Math.PI * rx * rz;
  let seed = Math.round(cx * 131 + cz * 71) + 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const placed: Scattered[] = avoid.map((a) => ({ name: "avoid", x: a.x, z: a.z, r: a.r }));
  // Keep clear of the homes (the lantern trees are big) and the portals.
  const marks = def.landmarks;
  for (const h of marks?.homes ?? []) placed.push({ name: "home", x: h.x, z: h.z, r: 4 });
  for (const e of marks?.entrances ?? []) placed.push({ name: "portal", x: e.x, z: e.z, r: 2.6 });
  const g = new Group();
  let lights = 0;
  /** The ground's height if a prop fits here (land, clear of the paths by `clear` and of what's placed by `room`, level), else null. */
  const fits = (s: ScatterRule, x: number, z: number, clear: number, room: number): number | null => {
    if (def.onLand && !def.onLand(x, z)) return null;
    if (pathDist(x, z) < clear) return null;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + room)) return null;
    const h = def.heightAt(x, z);
    if ([[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].some(([dx, dz]) => Math.abs(def.heightAt(x + dx!, z + dz!) - h) > 0.8)) return null;
    if (s.reach) {
      const r = s.reach, rd = r * 0.7;
      // Clear of the giants' roots too.
      if (def.trees.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < r + 1.6)) return null;
      if ([[r, 0], [-r, 0], [0, r], [0, -r], [rd, rd], [-rd, rd], [rd, -rd], [-rd, -rd]].some(([dx, dz]) => (def.onLand && !def.onLand(x + dx!, z + dz!)) || Math.abs(def.heightAt(x + dx!, z + dz!) - h) > (s.flat ?? 0.8))) return null;
    }
    return h;
  };
  for (const s of list) {
    const parts = kits.get(s.kit)!;
    if (!parts.size) continue;
    const want = Math.max(s.parts.length > 3 ? 2 : 0, Math.round((area / 100) * s.per100));
    for (let k = 0, tries = 0; k < want && tries < want * 60; tries++) {
      const x = cx + (rnd() * 2 - 1) * rx, z = cz + (rnd() * 2 - 1) * rz;
      const h = fits(s, x, z, s.clear, s.clear * 0.6);
      if (h === null) continue;
      const name = s.parts[Math.floor(rnd() * s.parts.length)]!;
      const o = partNow(parts, name);
      if (!o) continue;
      if (name === "windmill_body") {
        // Mount the sails on the hub (the kit marks it with an empty) and let them turn.
        const hub = parts.get("windmill_hub");
        const blades = partNow(parts, "windmill_blades");
        if (hub && blades) {
          blades.position.copy(hub.position);
          blades.userData.dynamic = true;
          o.add(blades);
          spinners.push(blades);
        }
      }
      const sc = s.scale[0] + rnd() * (s.scale[1] - s.scale[0]);
      o.scale.setScalar(sc);
      o.position.set(x, h - 0.05, z);
      o.rotation.y = rnd() * Math.PI * 2;
      g.add(o);
      onPlace?.(name, o);
      placed.push({ name, x, z, r: s.clump ? 0.45 : s.clear * 0.6 });
      if (s.light && lights < 6 && rnd() < 0.35) {
        const l = new LocalLight(s.light, 3, 7, 1.8);
        l.position.set(x, h + 1.2, z);
        g.add(l);
        lights++;
      }
      k++;
      if (s.clump) {
        // Its little ones round it, close in (but still clear of the paths), then room kept round
        // the whole clump.
        const c = s.clump, n = c.n[0] + Math.floor(rnd() * (c.n[1] - c.n[0] + 1));
        for (let j = 0; j < n; j++) {
          for (let t = 0; t < 10; t++) {
            const a = rnd() * Math.PI * 2, d = 0.75 + rnd() * 0.9;
            const mx = x + Math.cos(a) * d, mz = z + Math.sin(a) * d;
            const mh = fits(s, mx, mz, s.clear * 0.85, 0.3);
            if (mh === null) continue;
            const mn = c.parts[Math.floor(rnd() * c.parts.length)]!;
            const m = partNow(parts, mn);
            if (!m) break;
            m.scale.setScalar(c.scale[0] + rnd() * (c.scale[1] - c.scale[0]));
            m.position.set(mx, mh - 0.05, mz);
            m.rotation.y = rnd() * Math.PI * 2;
            g.add(m);
            onPlace?.(mn, m);
            placed.push({ name: mn, x: mx, z: mz, r: 0.4 });
            break;
          }
        }
        placed.push({ name: "clump", x, z, r: 1.6 + s.clear * 0.3 });
      }
    }
  }
  // Everything but the turning sails is still: merge it into a few meshes.
  mergeStatic(g);
  scene.add(g);
  return {
    update: (dt) => {
      for (const b of spinners) b.rotation.z += dt * 0.6;
      tickLife(dt);
    },
    placed: placed.filter((p) => p.name !== "home" && p.name !== "portal" && p.name !== "avoid" && p.name !== "clump"),
  };
}

/** Night: a dome of twinkling stars and a big soft moon (toward `moonDir`). */
export function nightSky(moonDir: Vector3): Group {
  const g = new Group();
  const n = 1400, pos: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = Math.random(), a = Math.random() * Math.PI * 2;
    const y = 0.08 + u * 0.92, r = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * r * 800, y * 800, Math.sin(a) * r * 800);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  const sm = new PointsNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, sizeAttenuation: false, fog: false });
  sm.colorNode = color("#fff6e8").mul(sin(time.mul(1.7).add(positionWorld.x.mul(0.37))).mul(0.35).add(0.75));
  sm.size = 2.0;
  const stars = new Points(geo, sm);
  stars.renderOrder = -9;
  g.add(stars);
  // The moon: a pale disc with a soft halo, where the moonlight comes from (world/shell.ts).
  // (`fade`, not a reversed smoothstep: WGSL leaves that undefined, and on Metal it hid the moon.)
  const dir = moonDir.clone().normalize();
  const mm = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const d = length(uv().sub(0.5)).mul(2);
  const disc = fade(0.42, 0.38, d);
  const halo = fade(1.0, 0.3, d).pow(2).mul(0.3);
  mm.colorNode = color("#eef0ff").mul(float(1.15));
  mm.opacityNode = disc.add(halo);
  const plane = new Mesh(new PlaneGeometry(90, 90), mm);
  plane.position.copy(dir.multiplyScalar(700));
  plane.lookAt(0, 0, 0);
  plane.renderOrder = -8;
  g.add(plane);
  return g;
}
