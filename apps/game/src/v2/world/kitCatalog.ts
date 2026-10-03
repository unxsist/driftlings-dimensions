import type { Mesh, Object3D } from "three/webgpu";
import type { World } from "@driftlings/levels3";
import { partNow, type KitName } from "./kits";
import type { PieceMotion } from "./kitMovers";

/**
 * Every kit part a level's maker can place by hand (LevelSpec v2 `props`), with a friendly name
 * and a shelf to find it on. Parts that are the game's own machinery (signposts, crystal doors,
 * prism pedestals, rune stones, bounce mushrooms…) aren't listed: those come with the links.
 *
 * Some parts are put together from pieces that share a pivot (a mushroom house and its glowing
 * windows, a windmill and its sails on the hub): `assemblePart()` builds them whole, for the
 * editor and for `placeProps()` alike, so a placed windmill always has its sails.
 */
export type Shelf = "trees" | "rocks" | "plants" | "homestead" | "buildings" | "creatures" | "lights" | "crystals" | "ruins" | "odds";

export interface CatalogPart {
  kit: KitName;
  part: string;
  name: string;
  shelf: Shelf;
  /** Floats this far above the ground when placed (default 0: standing on it). */
  lift?: number;
  /** A typical size when first placed (default 1). */
  scale?: number;
  /** How far it spreads round its pivot at size 1 (default 1.2): scattered props keep clear of it. */
  reach?: number;
}

export const SHELVES: { id: Shelf; name: string }[] = [
  { id: "trees", name: "Trees & giants" },
  { id: "rocks", name: "Rocks" },
  { id: "plants", name: "Flowers & plants" },
  { id: "homestead", name: "Homestead" },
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
  P("caverns", "crystal_spire", "Crystal spire", "trees", { reach: 1.7 }),
  P("caverns", "amethyst_cluster", "Amethyst cluster", "crystals", { reach: 0.7 }),
  P("caverns", "aquamarine_cluster", "Aquamarine cluster", "crystals", { reach: 0.7 }),
  P("caverns", "rose_quartz_cluster", "Rose quartz", "crystals", { reach: 0.7 }),
  P("caverns", "citrine_cluster", "Citrine cluster", "crystals", { reach: 0.6 }),
  P("caverns", "geode_open", "Open geode", "crystals", { reach: 1.3 }),
  P("caverns", "gem_pebbles", "Gem pebbles", "crystals", { reach: 0.6 }),
  P("caverns", "floating_gem_a", "Floating amethyst", "crystals", { lift: 1.8 }),
  P("caverns", "floating_gem_b", "Floating aquamarine", "crystals", { lift: 1.6 }),
  P("caverns", "floating_gem_c", "Floating citrine", "crystals", { lift: 1.4 }),
  P("caverns", "gem_arch", "Gem arch", "rocks", { reach: 2.4 }),
  P("caverns", "ore_vein_rock", "Gold-veined rock", "rocks", { reach: 1.0 }),
  P("caverns", "mossy_stalagmite", "Mossy stalagmite", "rocks", { reach: 0.8 }),
  P("caverns", "crystal_pool", "Crystal pool", "rocks", { reach: 1.4 }),
  P("caverns", "light_fall", "Fall of light", "lights", { reach: 1.5 }),
  P("caverns", "crystal_lantern", "Crystal lantern", "lights", { reach: 0.6 }),
  P("caverns", "lantern_line", "Lantern line", "lights", { reach: 2.5 }),
  P("caverns", "cave_mushrooms", "Cave mushrooms", "plants", { reach: 0.6 }),
  P("caverns", "glow_ferns", "Glowing ferns", "plants", { reach: 0.8 }),
  P("caverns", "crystal_flowers", "Crystal flowers", "plants", { reach: 0.4 }),
  P("caverns", "glow_threads", "Glow-worm threads", "creatures", { lift: 2.4, reach: 0.5 }),
  P("caverns", "bat_roost", "Bat roost", "creatures", { reach: 1.2 }),
  P("caverns", "miner_tent", "Miner's tent", "buildings", { reach: 1.6 }),
  P("caverns", "dwarf_door", "Dwarf's door", "buildings", { reach: 2.0 }),
  P("caverns", "campfire_kettle", "Campfire and kettle", "odds", { reach: 1.4 }),
  P("caverns", "crate_stack", "Crates", "odds", { reach: 0.9 }),
  P("caverns", "barrels", "Barrels", "odds", { reach: 0.8 }),
  P("caverns", "pickaxe_rack", "Pickaxe rack", "odds", { reach: 0.9 }),
  P("caverns", "rail_buffer", "Rail buffer", "odds", { reach: 0.8 }),
];

const CLOUD: CatalogPart[] = [
  P("cloud", "arch", "Sky arch", "ruins"),
  P("cloud", "pillar", "Pillar", "ruins"),
  P("cloud", "pillar_broken_a", "Broken pillar", "ruins"),
  P("cloud", "pillar_broken_b", "Fallen pillar", "ruins"),
  P("cloud", "steps", "Old steps", "ruins"),
  P("cloud", "marble_stairs", "Crumbling stairs", "ruins", { reach: 1.6 }),
  P("cloud", "vine_wall", "Ruined wall", "ruins", { reach: 1.7 }),
  P("cloud", "rune_pedestal", "Rune pedestal", "ruins"),
  P("cloud", "rotunda", "Domed rotunda", "buildings", { reach: 2.0 }),
  P("cloud", "colonnade", "Colonnade", "buildings", { reach: 3.3 }),
  P("cloud", "temple_gate", "Temple gate", "buildings", { reach: 2.1 }),
  P("cloud", "bell_tower", "Bell tower", "buildings", { reach: 1.5 }),
  P("cloud", "turbine", "Wind turbine", "buildings", { reach: 1.3 }),
  P("cloud", "pergola", "Flowering pergola", "buildings", { reach: 2.0 }),
  P("cloud", "statue_driftling", "Driftling statue", "ruins"),
  P("cloud", "sundial", "Sundial", "odds"),
  P("cloud", "fountain", "Fountain", "buildings", { reach: 1.6 }),
  P("cloud", "reflecting_pool", "Reflecting pool", "buildings", { reach: 2.5 }),
  P("cloud", "mosaic_floor", "Mosaic floor", "ruins", { reach: 1.9 }),
  P("cloud", "marble_bench", "Marble bench", "odds"),
  P("cloud", "sky_dock", "Sky dock", "buildings", { reach: 1.8 }),
  P("cloud", "rope_bridge", "Rope bridge", "buildings", { reach: 3.2 }),
  P("cloud", "dock_crates", "Cargo crates", "odds"),
  P("cloud", "sail", "Sail", "buildings"),
  P("cloud", "banner", "Banner", "buildings"),
  P("cloud", "banner_silk", "Magenta banner", "buildings"),
  P("cloud", "banner_sky", "Sky banner", "buildings"),
  P("cloud", "pennant_string", "Pennant string", "buildings", { reach: 3.0 }),
  P("cloud", "prayer_flags", "Prayer flags", "buildings", { reach: 2.4 }),
  P("cloud", "kite_post", "Kite post", "buildings"),
  P("cloud", "weather_vane", "Weather vane", "odds"),
  P("cloud", "balloon_tether", "Tethered balloon", "odds"),
  P("cloud", "balloon", "Hot-air balloon", "odds", { lift: 6 }),
  P("cloud", "balloon_small", "Little balloon", "odds", { lift: 7 }),
  P("cloud", "airship", "Airship", "odds", { lift: 8 }),
  P("cloud", "kite_diamond", "Diamond kite", "odds", { lift: 7 }),
  P("cloud", "kite_box", "Box kite", "odds", { lift: 7 }),
  P("cloud", "wind_chime", "Wind chime", "lights"),
  P("cloud", "chime_post", "Chime post", "lights"),
  P("cloud", "brazier", "Brazier", "lights"),
  P("cloud", "dock_lamp_post", "Dock lamp", "lights"),
  P("cloud", "blossom_tree", "Blossom tree", "trees", { reach: 1.2 }),
  P("cloud", "topiary_cypress", "Cypress topiary", "trees"),
  P("cloud", "topiary_ball", "Ball topiary", "plants"),
  P("cloud", "planter_urn", "Flower urn", "plants"),
  P("cloud", "planter_box", "Flower planter", "plants"),
  P("cloud", "flower_bed", "Flower bed", "plants"),
  P("cloud", "flower_pots", "Flower pots", "plants"),
  P("cloud", "cloud_bush", "Cloud bush", "plants"),
  P("cloud", "hedge", "Hedge", "plants"),
  P("cloud", "bird_nest", "Bird's nest", "creatures"),
  P("cloud", "nest_pillar", "Nest on a pillar", "creatures"),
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
  P("mushroom", "toadstool_indigo", "Indigo toadstool", "trees", { reach: 2.2 }),
  P("mushroom", "toadstool_amber", "Orange toadstools", "trees", { reach: 2.2 }),
  P("mushroom", "toadstool_trio", "Bell caps", "trees", { reach: 1.6 }),
  P("mushroom", "parasol_mushroom", "Green parasol", "trees", { reach: 1.4 }),
  P("mushroom", "hollow_tree", "Hollow tree", "trees", { reach: 2.6 }),
  P("mushroom", "treehouse", "Treehouse", "buildings", { reach: 2.4 }),
  P("mushroom", "market_stall", "Market stall", "buildings", { reach: 1.6 }),
  P("mushroom", "well", "Well", "buildings", { reach: 1.3 }),
  P("mushroom", "little_bridge", "Little bridge", "buildings", { reach: 1.7 }),
  P("mushroom", "tea_table", "Tea party", "odds", { reach: 1.1 }),
  P("mushroom", "lantern_garland", "Lantern garland", "lights", { reach: 3.2 }),
  P("mushroom", "firefly_jar", "Firefly jars", "lights"),
  P("mushroom", "wind_bells", "Wind bells", "lights"),
  P("mushroom", "lily_pond", "Lily pond", "plants", { reach: 1.9 }),
  P("mushroom", "glow_flowers", "Glow flowers", "plants"),
  P("mushroom", "glow_vines", "Glow vines", "plants"),
  P("mushroom", "coral_fungi", "Coral fungi", "plants"),
  P("mushroom", "puffballs", "Puffballs", "plants"),
  P("mushroom", "cap_cluster", "Toadstool cluster", "plants"),
  P("mushroom", "fairy_ring", "Fairy ring", "plants", { reach: 1.6 }),
  P("mushroom", "moss_curtain", "Moss curtain", "plants", { reach: 1.8 }),
  P("mushroom", "shelf_trunk", "Fungus trunk", "trees"),
  P("mushroom", "mossy_log", "Mossy log", "rocks", { reach: 1.4 }),
  P("mushroom", "frog", "Frog", "creatures"),
  P("mushroom", "snail", "Snail", "creatures"),
];

/** Coral Cove (props_cove.py). */
const COVE: CatalogPart[] = [
  P("cove", "palm_a", "Palm", "trees"),
  P("cove", "palm_b", "Tall leaning palm", "trees"),
  P("cove", "palm_short", "Young palm", "trees"),
  P("cove", "lighthouse", "Lighthouse", "buildings"),
  P("cove", "beach_hut", "Beach hut", "buildings"),
  P("cove", "beach_hut_b", "Striped beach hut", "buildings"),
  P("cove", "boardwalk", "Boardwalk", "buildings"),
  P("cove", "pier", "Pier", "buildings"),
  P("cove", "hammock", "Hammock", "buildings"),
  P("cove", "parasol", "Beach parasol", "odds"),
  P("cove", "rowboat", "Rowboat", "odds"),
  P("cove", "buoy", "Buoy", "odds"),
  P("cove", "sandcastle", "Sandcastle", "odds"),
  P("cove", "tide_post", "Tide post", "odds"),
  P("cove", "tiki_lantern", "Tiki lantern", "lights"),
  P("cove", "coral_a", "Branching coral", "plants"),
  P("cove", "coral_b", "Fan coral", "plants"),
  P("cove", "coral_c", "Cushion coral", "plants"),
  P("cove", "dune_grass", "Dune grass", "plants"),
  P("cove", "tidepool_rocks", "Tide pool", "rocks"),
  P("cove", "driftwood", "Driftwood", "rocks"),
  P("cove", "shells", "Shells", "creatures"),
  P("cove", "starfish", "Starfish", "creatures"),
  P("cove", "crab", "Crab", "creatures"),
];

const ODDS: CatalogPart[] = [
  P("items", "rope_coil", "Coil of rope", "odds"),
  P("items", "pickaxe", "Pickaxe", "odds"),
  P("items", "shovel", "Shovel", "odds"),
  P("items", "umbrella", "Umbrella", "odds"),
  P("items", "hand_lantern", "Hand lantern", "lights"),
  P("items", "wisp_jar", "Wisp jar", "lights"),
];

/** The homesteads' clutter and the lush rims' plants (props_clutter.py; world/homestead.ts places them too). */
const C = (part: string, name: string, shelf: Shelf, o: Partial<CatalogPart> = {}) => P("clutter", part, name, shelf, o);
const HOMESTEAD: CatalogPart[] = [
  C("barrel", "Barrel", "homestead"),
  C("crate", "Crate", "homestead"),
  C("crates_stack", "Stacked crates", "homestead"),
  C("woodpile", "Woodpile", "homestead"),
  C("log_bench", "Log seat", "homestead"),
  C("stump_axe", "Stump and axe", "homestead"),
  C("bucket", "Bucket", "homestead"),
  C("cart", "Hand cart", "homestead"),
  C("hay_bale", "Hay bale", "homestead"),
  C("hay_bales", "Hay stack", "homestead"),
  C("mailbox", "Mailbox", "homestead"),
  C("washing_line", "Washing line", "homestead"),
  C("garden_patch", "Vegetable patch", "homestead"),
  C("well", "Well", "buildings"),
  C("picket_fence", "Picket fence", "buildings"),
];
const GREENERY: CatalogPart[] = [
  C("bush_a", "Round bush", "plants"),
  C("bush_b", "Flowering bush", "plants"),
  C("bush_c", "Berry bush", "plants"),
  C("fern", "Fern", "plants"),
  C("lupins", "Lupins", "plants"),
  C("flower_pot", "Flower pot", "plants"),
  C("flower_pot_b", "Pot of lupins", "plants"),
  C("planter", "Planter", "plants"),
  C("ivy_hang", "Ivy curtain", "plants"),
  C("ivy_short", "Short ivy", "plants"),
];
const TERRACE: CatalogPart[] = [C("urn", "Stone urn", "ruins"), C("potted_shrub", "Potted shrub", "plants")];
const CAMP: CatalogPart[] = [C("pick_stump", "Pickaxe in a stump", "odds"), C("crystal_crate", "Crate of crystals", "crystals")];
const pick = (names: string[]) => [...HOMESTEAD, ...GREENERY].filter((p) => names.includes(p.part));

/** What each world's makers find in the catalogue (their own world's kit first, odds and ends after). */
export const CATALOG: Record<World, CatalogPart[]> = {
  meadow: [...MEADOW, ...HOMESTEAD, ...GREENERY, ...ODDS],
  crystal: [...CRYSTAL, ...CAVERNS, ...CAMP, ...pick(["barrel", "crate", "crates_stack", "woodpile", "bucket", "cart", "log_bench", "fern", "ivy_hang", "ivy_short"]), ...ODDS],
  cloud: [...CLOUD, ...TERRACE, ...pick(["barrel", "crate", "crates_stack", "bucket", "flower_pot", "flower_pot_b", "planter", "bush_b", "lupins", "ivy_hang", "ivy_short"]), ...ODDS],
  mushroom: [...MUSHROOM, ...pick(["barrel", "crate", "crates_stack", "bucket", "log_bench", "woodpile"]), ...ODDS],
  cove: [...COVE, ...pick(["barrel", "crate", "crates_stack", "bucket", "log_bench"]), ...ODDS],
};

/** Every part of every world (for "other worlds" and for looking a placed prop up). */
export const ALL_PARTS: CatalogPart[] = [...MEADOW, ...CRYSTAL, ...CAVERNS, ...CLOUD, ...MUSHROOM, ...COVE, ...ODDS, ...HOMESTEAD, ...GREENERY, ...TERRACE, ...CAMP];

/** The catalogue entry for a placed prop ("props_meadow" or "meadow"), if it's listed. */
export function catalogEntry(kit: string, part: string): CatalogPart | undefined {
  const k = kit.replace(/^props_/, "");
  return ALL_PARTS.find((p) => p.kit === k && p.part === part);
}

/** Where a level's hand-placed props stand and how far they spread (for keeping other props clear). */
export function propFootprints(props: { kit: string; part: string; at: [number, number]; scale?: number }[] | undefined): { x: number; z: number; r: number }[] {
  return (props ?? []).map((p) => ({ x: p.at[0], z: p.at[1], r: (catalogEntry(p.kit, p.part)?.reach ?? 1.2) * (p.scale ?? 1) }));
}

/**
 * Pieces that belong with a part (sharing its pivot, or mounted on a hub; `glow`: it only glows, no
 * shadow; `move`: how it moves, world/kitMovers.ts).
 */
const WITH: Record<string, { part: string; hub?: string; glow?: boolean; move?: PieceMotion }[]> = {
  windmill_body: [{ part: "windmill_blades", hub: "windmill_hub" }],
  cottage: [{ part: "cottage_window" }],
  mushroom_house_a: [{ part: "mushroom_house_a_window" }],
  mushroom_house_b: [{ part: "mushroom_house_b_window" }],
  mushroom_house_c: [{ part: "mushroom_house_c_window" }],
  lighthouse: [{ part: "lighthouse_window" }],
  beach_hut: [{ part: "beach_hut_window" }],
  beach_hut_b: [{ part: "beach_hut_b_window" }],
  lantern_string_frame: [{ part: "lantern_string_bulbs" }],
  crystal_pool: [{ part: "crystal_pool_glow", glow: true }],
  light_fall: [{ part: "light_fall_glow", glow: true }],
  campfire_kettle: [{ part: "campfire_kettle_glow", glow: true }],
  dwarf_door: [{ part: "dwarf_door_window", glow: true }],
  frog: [{ part: "frog_sac" }],
  // The Cloud Sea's moving pieces (world/kitMovers.ts moves them).
  bell_tower: [{ part: "bell_tower_bell", hub: "bell_hub", move: { kind: "swing", axis: "x", speed: 1.5, amp: 0.14 } }],
  turbine: [{ part: "turbine_rotor", hub: "turbine_hub", move: { kind: "spin", axis: "z", speed: 0.22 } }],
  weather_vane: [{ part: "weather_vane_arrow", hub: "vane_hub", move: { kind: "vane", axis: "y", speed: 0.25, amp: 0.35 } }],
  chime_post: [{ part: "chime_post_chimes", hub: "chime_hub", move: { kind: "swing", axis: "z", speed: 1.3, amp: 0.09 } }],
  airship: [{ part: "airship_prop", hub: "airship_hub", move: { kind: "spin", axis: "x", speed: 1.6 } }],
  balloon_tether: [{ part: "balloon", hub: "tether_hub", move: { kind: "bob", speed: 0.7, amp: 0.18 } }],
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
    if (w.move) {
      piece.userData.dynamic = true;
      piece.userData.motion = { ...w.move };
    }
    o.add(piece);
  }
  return o;
}
