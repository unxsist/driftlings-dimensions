import type { Mesh, Object3D } from "three/webgpu";
import type { World } from "@driftlings/levels3";
import { partNow, type KitName } from "./kits";

/**
 * Every kit part a level's maker can place by hand (LevelSpec v2 `props`), with a friendly name
 * and a shelf to find it on. Parts that are the game's own machinery (signposts, crystal doors,
 * prism pedestals, rune stones, bounce mushrooms…) aren't listed: those come with the links.
 *
 * Some parts are put together from pieces that share a pivot (a mushroom house and its glowing
 * windows, a windmill and its sails on the hub): `assemblePart()` builds them whole, for the
 * editor and for `placeProps()` alike, so a placed windmill always has its sails.
 */
export type Shelf = "trees" | "rocks" | "plants" | "buildings" | "creatures" | "lights" | "crystals" | "ruins" | "odds";

export interface CatalogPart {
  kit: KitName;
  part: string;
  name: string;
  shelf: Shelf;
  /** Floats this far above the ground when placed (default 0: standing on it). */
  lift?: number;
  /** A typical size when first placed (default 1). */
  scale?: number;
}

export const SHELVES: { id: Shelf; name: string }[] = [
  { id: "trees", name: "Trees & giants" },
  { id: "rocks", name: "Rocks" },
  { id: "plants", name: "Flowers & plants" },
  { id: "buildings", name: "Buildings" },
  { id: "creatures", name: "Creatures" },
  { id: "lights", name: "Lights" },
  { id: "crystals", name: "Crystals" },
  { id: "ruins", name: "Ruins" },
  { id: "odds", name: "Odds & ends" },
];

const P = (kit: KitName, part: string, name: string, shelf: Shelf, o: Partial<CatalogPart> = {}): CatalogPart => ({ kit, part, name, shelf, ...o });

const MEADOW: CatalogPart[] = [
  P("meadow", "boulder_a", "Mossy boulder", "rocks"),
  P("meadow", "boulder_b", "Round boulder", "rocks"),
  P("meadow", "stepping_stones", "Stepping stones", "rocks"),
  P("meadow", "reeds", "Reeds", "plants"),
  P("meadow", "pine_a", "Pine", "trees"),
  P("meadow", "pine_b", "Tall pine", "trees"),
  P("meadow", "fence", "Fence", "buildings"),
  P("meadow", "cottage", "Thatched cottage", "buildings"),
  P("meadow", "windmill_body", "Windmill", "buildings"),
  P("meadow", "beehive_skep", "Straw beehive", "creatures"),
  P("meadow", "beehive_box", "Beehive box", "creatures"),
  P("meadow", "sheep", "Sheep", "creatures"),
  P("meadow", "lantern_post", "Lantern post", "lights"),
];

const CRYSTAL: CatalogPart[] = [
  P("crystal", "crystal_giant", "Giant crystal", "trees"),
  P("crystal", "crystal_cluster_a", "Crystal cluster", "crystals"),
  P("crystal", "crystal_cluster_b", "Tall crystals", "crystals"),
  P("crystal", "crystal_cluster_c", "Crystal sprouts", "crystals"),
  P("crystal", "floating_shard_a", "Floating shard", "crystals", { lift: 2.2 }),
  P("crystal", "floating_shard_b", "Drifting shard", "crystals", { lift: 2.8 }),
  P("crystal", "geode", "Geode", "rocks"),
  P("crystal", "stalagmite_a", "Stalagmite", "rocks"),
  P("crystal", "stalagmite_b", "Tall stalagmite", "rocks"),
  P("crystal", "glow_moss", "Glow moss", "plants"),
  P("crystal", "glow_mushrooms", "Glow mushrooms", "plants"),
  P("crystal", "mine_cart", "Mine cart", "odds"),
  P("crystal", "rail", "Rail", "odds"),
  P("crystal", "lantern_post", "Miner's lamp post", "lights"),
];

/** The Crystal Caverns' living cave and miners' camp (caverns.glb). */
const CAVERNS: CatalogPart[] = [
  P("caverns", "crystal_spire", "Crystal spire", "trees"),
  P("caverns", "amethyst_cluster", "Amethyst cluster", "crystals"),
  P("caverns", "aquamarine_cluster", "Aquamarine cluster", "crystals"),
  P("caverns", "rose_quartz_cluster", "Rose quartz", "crystals"),
  P("caverns", "citrine_cluster", "Citrine cluster", "crystals"),
  P("caverns", "geode_open", "Open geode", "crystals"),
  P("caverns", "gem_pebbles", "Gem pebbles", "crystals"),
  P("caverns", "floating_gem_a", "Floating amethyst", "crystals", { lift: 1.8 }),
  P("caverns", "floating_gem_b", "Floating aquamarine", "crystals", { lift: 1.6 }),
  P("caverns", "floating_gem_c", "Floating citrine", "crystals", { lift: 1.4 }),
  P("caverns", "gem_arch", "Gem arch", "rocks"),
  P("caverns", "ore_vein_rock", "Gold-veined rock", "rocks"),
  P("caverns", "mossy_stalagmite", "Mossy stalagmite", "rocks"),
  P("caverns", "crystal_pool", "Crystal pool", "rocks"),
  P("caverns", "light_fall", "Fall of light", "lights"),
  P("caverns", "crystal_lantern", "Crystal lantern", "lights"),
  P("caverns", "lantern_line", "Lantern line", "lights"),
  P("caverns", "cave_mushrooms", "Cave mushrooms", "plants"),
  P("caverns", "glow_ferns", "Glowing ferns", "plants"),
  P("caverns", "crystal_flowers", "Crystal flowers", "plants"),
  P("caverns", "glow_threads", "Glow-worm threads", "creatures", { lift: 2.4 }),
  P("caverns", "bat_roost", "Bat roost", "creatures"),
  P("caverns", "miner_tent", "Miner's tent", "buildings"),
  P("caverns", "dwarf_door", "Dwarf's door", "buildings"),
  P("caverns", "campfire_kettle", "Campfire and kettle", "odds"),
  P("caverns", "crate_stack", "Crates", "odds"),
  P("caverns", "barrels", "Barrels", "odds"),
  P("caverns", "pickaxe_rack", "Pickaxe rack", "odds"),
  P("caverns", "rail_buffer", "Rail buffer", "odds"),
];

const CLOUD: CatalogPart[] = [
  P("cloud", "arch", "Sky arch", "ruins"),
  P("cloud", "pillar", "Pillar", "ruins"),
  P("cloud", "pillar_broken_a", "Broken pillar", "ruins"),
  P("cloud", "pillar_broken_b", "Fallen pillar", "ruins"),
  P("cloud", "steps", "Old steps", "ruins"),
  P("cloud", "rune_pedestal", "Rune pedestal", "ruins"),
  P("cloud", "sky_dock", "Sky dock", "buildings"),
  P("cloud", "sail", "Sail", "buildings"),
  P("cloud", "banner", "Banner", "buildings"),
  P("cloud", "kite_post", "Kite post", "buildings"),
  P("cloud", "wind_chime", "Wind chime", "lights"),
  P("cloud", "bird_nest", "Bird's nest", "creatures"),
  P("cloud", "cloud_puff", "Cloud puff", "odds", { lift: 1.5 }),
];

const MUSHROOM: CatalogPart[] = [
  P("mushroom", "giant_mushroom_a", "Giant toadstool", "trees"),
  P("mushroom", "giant_mushroom_b", "Tall toadstool", "trees"),
  P("mushroom", "mushroom_house", "Mushroom cottage", "buildings"),
  P("mushroom", "mushroom_house_a", "Lit cottage", "buildings"),
  P("mushroom", "mushroom_house_b", "Tall lit cottage", "buildings"),
  P("mushroom", "mushroom_house_c", "Little lit cottage", "buildings"),
  P("mushroom", "glow_fence", "Glow fence", "buildings"),
  P("mushroom", "lantern_string", "Lantern string", "lights"),
  P("mushroom", "lantern_string_frame", "Lantern arch", "lights"),
  P("mushroom", "spirit_post", "Spirit post", "lights"),
  P("mushroom", "glow_plants", "Glow plants", "plants"),
  P("mushroom", "shelf_fungi", "Shelf fungi", "plants"),
  P("mushroom", "moss_rock", "Mossy rock", "rocks"),
];

const ODDS: CatalogPart[] = [
  P("items", "rope_coil", "Coil of rope", "odds"),
  P("items", "pickaxe", "Pickaxe", "odds"),
  P("items", "shovel", "Shovel", "odds"),
  P("items", "umbrella", "Umbrella", "odds"),
  P("items", "hand_lantern", "Hand lantern", "lights"),
  P("items", "wisp_jar", "Wisp jar", "lights"),
];

/** What each world's makers find in the catalogue (their own world's kit first, odds and ends after). */
export const CATALOG: Record<World, CatalogPart[]> = {
  meadow: [...MEADOW, ...ODDS],
  crystal: [...CRYSTAL, ...CAVERNS, ...ODDS],
  cloud: [...CLOUD, ...ODDS],
  mushroom: [...MUSHROOM, ...ODDS],
};

/** Every part of every world (for "other worlds" and for looking a placed prop up). */
export const ALL_PARTS: CatalogPart[] = [...MEADOW, ...CRYSTAL, ...CAVERNS, ...CLOUD, ...MUSHROOM, ...ODDS];

/** The catalogue entry for a placed prop ("props_meadow" or "meadow"), if it's listed. */
export function catalogEntry(kit: string, part: string): CatalogPart | undefined {
  const k = kit.replace(/^props_/, "");
  return ALL_PARTS.find((p) => p.kit === k && p.part === part);
}

/** Pieces that belong with a part (sharing its pivot, or mounted on a hub; `glow`: it only glows, no shadow). */
const WITH: Record<string, { part: string; hub?: string; glow?: boolean }[]> = {
  windmill_body: [{ part: "windmill_blades", hub: "windmill_hub" }],
  cottage: [{ part: "cottage_window" }],
  mushroom_house_a: [{ part: "mushroom_house_a_window" }],
  mushroom_house_b: [{ part: "mushroom_house_b_window" }],
  mushroom_house_c: [{ part: "mushroom_house_c_window" }],
  lantern_string_frame: [{ part: "lantern_string_bulbs" }],
  crystal_pool: [{ part: "crystal_pool_glow", glow: true }],
  light_fall: [{ part: "light_fall_glow", glow: true }],
  campfire_kettle: [{ part: "campfire_kettle_glow", glow: true }],
  dwarf_door: [{ part: "dwarf_door_window", glow: true }],
};

/** A fresh copy of a kit part with its pieces put on (null if the kit or part isn't there). */
export function assemblePart(parts: Map<string, Object3D> | undefined, name: string): Object3D | null {
  const o = partNow(parts, name);
  if (!o) return null;
  for (const w of WITH[name] ?? []) {
    const piece = partNow(parts, w.part);
    if (!piece) continue;
    const hub = w.hub ? parts?.get(w.hub) : null;
    if (hub) piece.position.copy(hub.position);
    if (w.part === "windmill_blades") piece.userData.dynamic = true;
    if (w.glow) piece.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
    o.add(piece);
  }
  return o;
}
