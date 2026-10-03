import type { Mesh, Object3D } from "three/webgpu";
import type { World } from "@driftlings/levels3";
import { partNow, type KitName } from "./kits";
import type { PieceMotion } from "./kitMovers";
import { t, tOr } from "../i18n";

/**
 * Every kit part a level's maker can place by hand (LevelSpec v2 `props`), with a shelf to find it
 * on (and a friendly name, `prop.<kit>.<part>` in the i18n tables: `partName()`). Parts that are the game's own machinery (signposts, crystal doors,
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
  shelf: Shelf;
  /** Floats this far above the ground when placed (default 0: standing on it). */
  lift?: number;
  /** A typical size when first placed (default 1). */
  scale?: number;
  /** How far it spreads round its pivot at size 1 (default 1.2): scattered props keep clear of it. */
  reach?: number;
}

/** The shelves, in order (their names: `shelf.<id>` in the i18n tables). */
export const SHELVES: Shelf[] = ["trees", "rocks", "plants", "homestead", "buildings", "creatures", "lights", "crystals", "ruins", "odds"];

/** A part's friendly name, in the player's language. */
export const partName = (p: Pick<CatalogPart, "kit" | "part">): string => tOr(`prop.${p.kit}.${p.part}`, p.part);
/** A shelf's name, in the player's language. */
export const shelfName = (s: Shelf): string => t(`shelf.${s}`);

const P = (kit: KitName, part: string, shelf: Shelf, o: Partial<CatalogPart> = {}): CatalogPart => ({ kit, part, shelf, ...o });

const MEADOW: CatalogPart[] = [
  P("meadow", "boulder_a", "rocks"),
  P("meadow", "boulder_b", "rocks"),
  P("meadow", "stepping_stones", "rocks"),
  P("meadow", "reeds", "plants"),
  P("meadow", "pine_a", "trees"),
  P("meadow", "pine_b", "trees"),
  P("meadow", "fence", "buildings"),
  P("meadow", "cottage", "buildings"),
  P("meadow", "windmill_body", "buildings"),
  P("meadow", "beehive_skep", "creatures"),
  P("meadow", "beehive_box", "creatures"),
  P("meadow", "sheep", "creatures"),
  P("meadow", "lantern_post", "lights"),
];

const CRYSTAL: CatalogPart[] = [
  P("crystal", "crystal_giant", "trees"),
  P("crystal", "crystal_cluster_a", "crystals"),
  P("crystal", "crystal_cluster_b", "crystals"),
  P("crystal", "crystal_cluster_c", "crystals"),
  P("crystal", "floating_shard_a", "crystals", { lift: 2.2 }),
  P("crystal", "floating_shard_b", "crystals", { lift: 2.8 }),
  P("crystal", "geode", "rocks"),
  P("crystal", "stalagmite_a", "rocks"),
  P("crystal", "stalagmite_b", "rocks"),
  P("crystal", "glow_moss", "plants"),
  P("crystal", "glow_mushrooms", "plants"),
  P("crystal", "mine_cart", "odds"),
  P("crystal", "rail", "odds"),
  P("crystal", "lantern_post", "lights"),
];

/** The Crystal Caverns' living cave and miners' camp (caverns.glb). */
const CAVERNS: CatalogPart[] = [
  P("caverns", "crystal_spire", "trees", { reach: 1.7 }),
  P("caverns", "amethyst_cluster", "crystals", { reach: 0.7 }),
  P("caverns", "aquamarine_cluster", "crystals", { reach: 0.7 }),
  P("caverns", "rose_quartz_cluster", "crystals", { reach: 0.7 }),
  P("caverns", "citrine_cluster", "crystals", { reach: 0.6 }),
  P("caverns", "geode_open", "crystals", { reach: 1.3 }),
  P("caverns", "gem_pebbles", "crystals", { reach: 0.6 }),
  P("caverns", "floating_gem_a", "crystals", { lift: 1.8 }),
  P("caverns", "floating_gem_b", "crystals", { lift: 1.6 }),
  P("caverns", "floating_gem_c", "crystals", { lift: 1.4 }),
  P("caverns", "gem_arch", "rocks", { reach: 2.4 }),
  P("caverns", "ore_vein_rock", "rocks", { reach: 1.0 }),
  P("caverns", "mossy_stalagmite", "rocks", { reach: 0.8 }),
  P("caverns", "crystal_pool", "rocks", { reach: 1.4 }),
  P("caverns", "light_fall", "lights", { reach: 1.5 }),
  P("caverns", "crystal_lantern", "lights", { reach: 0.6 }),
  P("caverns", "lantern_line", "lights", { reach: 2.5 }),
  P("caverns", "cave_mushrooms", "plants", { reach: 0.6 }),
  P("caverns", "glow_ferns", "plants", { reach: 0.8 }),
  P("caverns", "crystal_flowers", "plants", { reach: 0.4 }),
  P("caverns", "glow_threads", "creatures", { lift: 2.4, reach: 0.5 }),
  P("caverns", "bat_roost", "creatures", { reach: 1.2 }),
  P("caverns", "miner_tent", "buildings", { reach: 1.6 }),
  P("caverns", "dwarf_door", "buildings", { reach: 2.0 }),
  P("caverns", "campfire_kettle", "odds", { reach: 1.4 }),
  P("caverns", "crate_stack", "odds", { reach: 0.9 }),
  P("caverns", "barrels", "odds", { reach: 0.8 }),
  P("caverns", "pickaxe_rack", "odds", { reach: 0.9 }),
  P("caverns", "rail_buffer", "odds", { reach: 0.8 }),
];

const CLOUD: CatalogPart[] = [
  P("cloud", "arch", "ruins"),
  P("cloud", "pillar", "ruins"),
  P("cloud", "pillar_broken_a", "ruins"),
  P("cloud", "pillar_broken_b", "ruins"),
  P("cloud", "steps", "ruins"),
  P("cloud", "marble_stairs", "ruins", { reach: 1.6 }),
  P("cloud", "vine_wall", "ruins", { reach: 1.7 }),
  P("cloud", "rune_pedestal", "ruins"),
  P("cloud", "rotunda", "buildings", { reach: 2.0 }),
  P("cloud", "colonnade", "buildings", { reach: 3.3 }),
  P("cloud", "temple_gate", "buildings", { reach: 2.1 }),
  P("cloud", "bell_tower", "buildings", { reach: 1.5 }),
  P("cloud", "turbine", "buildings", { reach: 1.3 }),
  P("cloud", "pergola", "buildings", { reach: 2.0 }),
  P("cloud", "statue_driftling", "ruins"),
  P("cloud", "sundial", "odds"),
  P("cloud", "fountain", "buildings", { reach: 1.6 }),
  P("cloud", "reflecting_pool", "buildings", { reach: 2.5 }),
  P("cloud", "mosaic_floor", "ruins", { reach: 1.9 }),
  P("cloud", "marble_bench", "odds"),
  P("cloud", "sky_dock", "buildings", { reach: 1.8 }),
  P("cloud", "rope_bridge", "buildings", { reach: 3.2 }),
  P("cloud", "dock_crates", "odds"),
  P("cloud", "sail", "buildings"),
  P("cloud", "banner", "buildings"),
  P("cloud", "banner_silk", "buildings"),
  P("cloud", "banner_sky", "buildings"),
  P("cloud", "pennant_string", "buildings", { reach: 3.0 }),
  P("cloud", "prayer_flags", "buildings", { reach: 2.4 }),
  P("cloud", "kite_post", "buildings"),
  P("cloud", "weather_vane", "odds"),
  P("cloud", "balloon_tether", "odds"),
  P("cloud", "balloon", "odds", { lift: 6 }),
  P("cloud", "balloon_small", "odds", { lift: 7 }),
  P("cloud", "airship", "odds", { lift: 8 }),
  P("cloud", "kite_diamond", "odds", { lift: 7 }),
  P("cloud", "kite_box", "odds", { lift: 7 }),
  P("cloud", "wind_chime", "lights"),
  P("cloud", "chime_post", "lights"),
  P("cloud", "brazier", "lights"),
  P("cloud", "dock_lamp_post", "lights"),
  P("cloud", "blossom_tree", "trees", { reach: 1.2 }),
  P("cloud", "topiary_cypress", "trees"),
  P("cloud", "topiary_ball", "plants"),
  P("cloud", "planter_urn", "plants"),
  P("cloud", "planter_box", "plants"),
  P("cloud", "flower_bed", "plants"),
  P("cloud", "flower_pots", "plants"),
  P("cloud", "cloud_bush", "plants"),
  P("cloud", "hedge", "plants"),
  P("cloud", "bird_nest", "creatures"),
  P("cloud", "nest_pillar", "creatures"),
  P("cloud", "cloud_puff", "odds", { lift: 1.5 }),
];

const MUSHROOM: CatalogPart[] = [
  P("mushroom", "giant_mushroom_a", "trees"),
  P("mushroom", "giant_mushroom_b", "trees"),
  P("mushroom", "mushroom_house", "buildings"),
  P("mushroom", "mushroom_house_a", "buildings"),
  P("mushroom", "mushroom_house_b", "buildings"),
  P("mushroom", "mushroom_house_c", "buildings"),
  P("mushroom", "glow_fence", "buildings"),
  P("mushroom", "lantern_string", "lights"),
  P("mushroom", "lantern_string_frame", "lights"),
  P("mushroom", "spirit_post", "lights"),
  P("mushroom", "glow_plants", "plants"),
  P("mushroom", "shelf_fungi", "plants"),
  P("mushroom", "moss_rock", "rocks"),
  P("mushroom", "toadstool_indigo", "trees", { reach: 2.2 }),
  P("mushroom", "toadstool_amber", "trees", { reach: 2.2 }),
  P("mushroom", "toadstool_trio", "trees", { reach: 1.6 }),
  P("mushroom", "parasol_mushroom", "trees", { reach: 1.4 }),
  P("mushroom", "hollow_tree", "trees", { reach: 2.6 }),
  P("mushroom", "treehouse", "buildings", { reach: 2.4 }),
  P("mushroom", "market_stall", "buildings", { reach: 1.6 }),
  P("mushroom", "well", "buildings", { reach: 1.3 }),
  P("mushroom", "little_bridge", "buildings", { reach: 1.7 }),
  P("mushroom", "tea_table", "odds", { reach: 1.1 }),
  P("mushroom", "lantern_garland", "lights", { reach: 3.2 }),
  P("mushroom", "firefly_jar", "lights"),
  P("mushroom", "wind_bells", "lights"),
  P("mushroom", "lily_pond", "plants", { reach: 1.9 }),
  P("mushroom", "glow_flowers", "plants"),
  P("mushroom", "glow_vines", "plants"),
  P("mushroom", "coral_fungi", "plants"),
  P("mushroom", "puffballs", "plants"),
  P("mushroom", "cap_cluster", "plants"),
  P("mushroom", "fairy_ring", "plants", { reach: 1.6 }),
  P("mushroom", "moss_curtain", "plants", { reach: 1.8 }),
  P("mushroom", "shelf_trunk", "trees"),
  P("mushroom", "mossy_log", "rocks", { reach: 1.4 }),
  P("mushroom", "frog", "creatures"),
  P("mushroom", "snail", "creatures"),
];

/** Coral Cove (props_cove.py). */
const COVE: CatalogPart[] = [
  P("cove", "palm_a", "trees"),
  P("cove", "palm_b", "trees"),
  P("cove", "palm_short", "trees"),
  P("cove", "lighthouse", "buildings"),
  P("cove", "beach_hut", "buildings"),
  P("cove", "beach_hut_b", "buildings"),
  P("cove", "boardwalk", "buildings"),
  P("cove", "pier", "buildings"),
  P("cove", "hammock", "buildings"),
  P("cove", "parasol", "odds"),
  P("cove", "rowboat", "odds"),
  P("cove", "buoy", "odds"),
  P("cove", "sandcastle", "odds"),
  P("cove", "tide_post", "odds"),
  P("cove", "tiki_lantern", "lights"),
  P("cove", "coral_a", "plants"),
  P("cove", "coral_b", "plants"),
  P("cove", "coral_c", "plants"),
  P("cove", "dune_grass", "plants"),
  P("cove", "tidepool_rocks", "rocks"),
  P("cove", "driftwood", "rocks"),
  P("cove", "shells", "creatures"),
  P("cove", "starfish", "creatures"),
  P("cove", "crab", "creatures"),
];

const ODDS: CatalogPart[] = [
  P("items", "rope_coil", "odds"),
  P("items", "pickaxe", "odds"),
  P("items", "shovel", "odds"),
  P("items", "umbrella", "odds"),
  P("items", "hand_lantern", "lights"),
  P("items", "wisp_jar", "lights"),
];

/** The homesteads' clutter and the lush rims' plants (props_clutter.py; world/homestead.ts places them too). */
const C = (part: string, shelf: Shelf, o: Partial<CatalogPart> = {}) => P("clutter", part, shelf, o);
const HOMESTEAD: CatalogPart[] = [
  C("barrel", "homestead"),
  C("crate", "homestead"),
  C("crates_stack", "homestead"),
  C("woodpile", "homestead"),
  C("log_bench", "homestead"),
  C("stump_axe", "homestead"),
  C("bucket", "homestead"),
  C("cart", "homestead"),
  C("hay_bale", "homestead"),
  C("hay_bales", "homestead"),
  C("mailbox", "homestead"),
  C("washing_line", "homestead"),
  C("garden_patch", "homestead"),
  C("well", "buildings"),
  C("picket_fence", "buildings"),
];
const GREENERY: CatalogPart[] = [
  C("bush_a", "plants"),
  C("bush_b", "plants"),
  C("bush_c", "plants"),
  C("fern", "plants"),
  C("lupins", "plants"),
  C("flower_pot", "plants"),
  C("flower_pot_b", "plants"),
  C("planter", "plants"),
  C("ivy_hang", "plants"),
  C("ivy_short", "plants"),
];
const TERRACE: CatalogPart[] = [C("urn", "ruins"), C("potted_shrub", "plants")];
const CAMP: CatalogPart[] = [C("pick_stump", "odds"), C("crystal_crate", "crystals")];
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
