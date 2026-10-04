import { Color } from "three/webgpu";
import { uniform } from "three/tsl";

/**
 * The four worlds' looks (docs/art/ART_DIRECTION.md §4 and the world sheets in docs/art/ref):
 * palettes for the terrain, grass, water, clouds and sky, the light, which props dress the
 * islands and what floats in the air. The materials read `palette` (uniforms), so a theme
 * applies before or after they're built.
 */
export type ThemeId = "meadow" | "crystal" | "cloud" | "mushroom"
  // Coral Cove.
  | "cove";

const c = (h: string) => uniform(new Color(h));
/** Colours every themed material reads. */
export const palette = {
  grassA: c("#48a83a"), grassB: c("#8cc850"), grassC: c("#26702a"),
  soilA: c("#6e4a36"), soilB: c("#94684a"),
  stoneA: c("#7d7a86"), stoneB: c("#a49e98"),
  mossA: c("#4f7f36"), mossB: c("#8fb04c"),
  sandA: c("#c9a877"), sandB: c("#e0c99b"),
  bladeRootA: c("#0f3f1c"), bladeRootB: c("#185a22"), bladeTipA: c("#3aa840"), bladeTipB: c("#78c848"), bladeDry: c("#d8d070"), bladeGlow: c("#ffb45a"),
  waterDeep: c("#1a78a0"), waterShallow: c("#4fd8d0"),
  cloudLit: c("#ffa890"), cloudBright: c("#fff0dc"), cloudShade: c("#a888e0"),
  fog: c("#f6c8b8"),
};
/** How much grass tips glow on their own (the cave moss, the night forest). */
export const grassGlow = uniform(0);

export interface SkyTone { zen: string; mid: string; hor: string }
export interface Theme {
  id: ThemeId;
  /** Default time of day (0 dusk … 1 noon), unless the level sets one. */
  tod: number;
  sky: { dusk: SkyTone; day: SkyTone; below: string;
    /** Past mid-day (time of day 0.55 → 0.75; only a level or page that asks for it): a clear sky. */
    noon?: SkyTone & { fog: string; cloudLit: string; cloudShade: string; below: string; sun: string } };
  /** Light: hemisphere sky/ground colours, sun colour; scales on the time-of-day values. */
  hemi: [string, string];
  hemiK: number;
  sunColor?: string;
  sunK: number;
  /** Night worlds get stars and a moon, and are lit by the moon. */
  night: boolean;
  /** Night worlds: how high the moonlight comes from (radians over the horizon; 0.8 unset). */
  moonEl?: number;
  /**
   * The world's own bloom: a share of the player's bloom strength (1 unset) and the threshold
   * (0.85 unset). A night world's lights stand out against the dark; less bloom keeps them crisp.
   */
  bloom?: { strength: number; threshold: number };
  /**
   * How brightly the kits glow: the living felt's vglow (2.4 unset) and vsoft (0.5 unset)
   * (world/kitLife.ts), and a share of the older parts' painted caps and gills (1 unset; world/kits.ts).
   */
  kitGlow?: { glow: number; soft: number; caps: number };
  /** How far the kits' felt colours go toward a moonlit lilac-grey (0 … 1; 0 unset): a night world's. */
  moonlit?: number;
  /**
   * How many of the level's trees stand full height as the island's heroes; the rest grow to
   * `understory` of their height round them (unset: every tree full height).
   */
  heroes?: number;
  understory?: number;
  colors: Record<keyof typeof palette, string>;
  stoneMoss: number;
  /** What stands where the level's trees go. */
  trees: "oak" | "crystal" | "ruin" | "mushroom" | "palm";
  /** Rock tint (multiplied into the rock kit), and the mushroom clusters' glow. */
  rockTint: string;
  mushroomGlow: number;
  butterflies: boolean;
  /** Swifts circling high over the island all the while (world/birds.ts; none unset): a few, in the open-sky day worlds. */
  swifts?: number;
  /** Fireflies: count and brightness; motes: colour (r, g, b). */
  fireflies: [number, number];
  motes: [number, number, number];
  haze: number;
  /** Grass tips glowing on their own (0 … 1), and how thick the grass grows (× the setting). */
  grassGlow: number;
  grassK: number;
  /** Sandy dirt along the paths (0 … 1; 0 or unset: the paths are only bare of grass). */
  pathDirt?: number;
  /** Steep soil faces drawn as rock (0 … 1): the mockups' rocky cliffs, not banks of earth. */
  cliffStone?: number;
  /** How thick the wild flowers grow, and how big (× 1). */
  flowerK?: number;
  flowerSize?: number;
  /** Petal colours instead of the flower kit's own, by material name (bell_blue, petal_white…). */
  flowerTint?: Record<string, string>;
}

const MEADOW_COLORS: Theme["colors"] = {
  // Golden hour (docs/art/ref/ui-hud-lantern-felt.png): warm olive-to-spring grass, honey soil,
  // mauve-grey stone, a peach-and-rose cloud sea under golden haze.
  grassA: "#6a9c34", grassB: "#a6bc48", grassC: "#3f6a26", soilA: "#7a5238", soilB: "#a07450", stoneA: "#4f4a4c", stoneB: "#7e746e",
  mossA: "#5c8636", mossB: "#9cb04c", sandA: "#d2ac78", sandB: "#e8cc9a",
  bladeRootA: "#1f4218", bladeRootB: "#2c5a20", bladeTipA: "#6aa83a", bladeTipB: "#b4c850", bladeDry: "#e4cc70", bladeGlow: "#ffb45a",
  waterDeep: "#2a7898", waterShallow: "#7ad8d0", cloudLit: "#ffc4a0", cloudBright: "#fff0d8", cloudShade: "#c49ab8", fog: "#f8caa4",
};

/**
 * Coral Cove: sunset lagoon islands over a glittering cloud sea. Honey sand on top (sparse dune
 * grass), warm coral-rose rock below, turquoise water, a peach-to-rose sky low in the evening.
 */
const COVE: Theme = {
  id: "cove", tod: 0.3,
  sky: { dusk: { zen: "#3c3496", mid: "#e46a9c", hor: "#ffb47a" }, day: { zen: "#6a7ae6", mid: "#ff9cb4", hor: "#ffd9a6" }, below: "#f2a6b6" },
  hemi: ["#ffe2cc", "#5868a8"], hemiK: 0.95, sunColor: "#ffb27a", sunK: 1.25, night: false,
  colors: {
    grassA: "#f8dca4", grassB: "#fff0cc", grassC: "#f0c88e", soilA: "#c4825a", soilB: "#dea474", stoneA: "#a85e58", stoneB: "#d48a74",
    mossA: "#5f9e48", mossB: "#9cc65c", sandA: "#f2dcaa", sandB: "#fbecc8",
    bladeRootA: "#3f6a2a", bladeRootB: "#557c30", bladeTipA: "#8cbc52", bladeTipB: "#cfd47a", bladeDry: "#ead27e", bladeGlow: "#ffb45a",
    waterDeep: "#1596b4", waterShallow: "#6aeedd", cloudLit: "#ffb49c", cloudBright: "#fff0dc", cloudShade: "#c88cc6", fog: "#ffc4ae",
  },
  stoneMoss: 0.35, trees: "palm", rockTint: "#f2c0a8", mushroomGlow: 0,
  butterflies: false, fireflies: [45, 0.9], motes: [1, 0.86, 0.72], haze: 0.6, grassGlow: 0, grassK: 0.035,
  pathDirt: 0.75, cliffStone: 0.7, flowerK: 0.15, flowerSize: 1.3, flowerTint: { bell_blue: "#ff7e9a", petal_white: "#fff2e2" },
};

export const THEMES: Record<ThemeId, Theme> = {
  meadow: {
    id: "meadow", tod: 0.42,
    sky: { dusk: { zen: "#2a2070", mid: "#b05ab0", hor: "#ff8a6a" }, day: { zen: "#b09ae0", mid: "#ffbc96", hor: "#ffe2b0" }, below: "#e0b4b4",
      // A clear, joyful blue (the title island): no warm horizon, which would mix with the blue to
      // grey, and deep enough that the tone mapping's paling of bright colours still leaves it blue.
      // Looking down, the "sky" is the cloud sea: blue gaps (`below`, and `hor` near the horizon)
      // between soft white clouds, their shade a sky blue rather than violet, which greys them.
      noon: { zen: "#1f50e6", mid: "#2f86ff", hor: "#3a9bff", below: "#1f6cff", fog: "#5aa4ff", cloudLit: "#ffffff", cloudShade: "#7fb2ff", sun: "#fff2dc" } },
    hemi: ["#ffe2c4", "#6e4a8a"], hemiK: 0.9, sunK: 1.2, sunColor: "#ffb870", night: false,
    colors: MEADOW_COLORS, stoneMoss: 0.85, trees: "oak", rockTint: "#ffffff", mushroomGlow: 0,
    butterflies: true, swifts: 3, fireflies: [80, 1], motes: [1, 0.9, 0.7], haze: 0.8, grassGlow: 0, grassK: 1, pathDirt: 1, cliffStone: 1, flowerK: 2.2, flowerSize: 1.7, flowerTint: { bell_blue: "#f08cb4" },
  },
  crystal: {
    id: "crystal", tod: 0.16,
    sky: { dusk: { zen: "#141a4a", mid: "#4a3a8e", hor: "#c77aa8" }, day: { zen: "#3a2a9a", mid: "#a060e0", hor: "#ff90c0" }, below: "#b08ae8" },
    hemi: ["#b4b4ff", "#24205a"], hemiK: 0.8, sunColor: "#e0c8ff", sunK: 0.7, night: false,
    colors: {
      grassA: "#2f6f78", grassB: "#4aa3a0", grassC: "#1f4a58", soilA: "#3b3050", soilB: "#524468", stoneA: "#3d3f6e", stoneB: "#5a5c8e",
      mossA: "#2f7f7a", mossB: "#40e0d0", sandA: "#6d6190", sandB: "#8a7fb0",
      bladeRootA: "#0f2e3a", bladeRootB: "#173f4a", bladeTipA: "#2f8f8a", bladeTipB: "#6fd0c0", bladeDry: "#c08ae8", bladeGlow: "#60f0ff",
      waterDeep: "#1b3f6e", waterShallow: "#40e8e0", cloudLit: "#ffa0a8", cloudBright: "#ffe2c8", cloudShade: "#9a78e0", fog: "#3a2c7e",
    },
    stoneMoss: 0.45, trees: "crystal", rockTint: "#6f6fa8", mushroomGlow: 2.2,
    butterflies: false, fireflies: [140, 2], motes: [0.55, 0.95, 1], haze: 0.55, grassGlow: 0.38, grassK: 0.35,
  },
  cloud: {
    id: "cloud", tod: 0.62,
    sky: { dusk: { zen: "#3458c0", mid: "#e8a0bc", hor: "#ffcfa8" }, day: { zen: "#4668f0", mid: "#b49af6", hor: "#ffd4ac" }, below: "#c0a0f4" },
    hemi: ["#fff2e0", "#8a98d0"], hemiK: 0.7, sunColor: "#ffe8c8", sunK: 1.1, night: false,
    colors: {
      grassA: "#7ac048", grassB: "#b0dc6a", grassC: "#5f8f45", soilA: "#a88a62", soilB: "#c4a97c", stoneA: "#c9bda6", stoneB: "#e6dcc8",
      mossA: "#8fb05a", mossB: "#b9d07a", sandA: "#e6d6b3", sandB: "#f5ead0",
      bladeRootA: "#2f5a2a", bladeRootB: "#3f6a32", bladeTipA: "#86b858", bladeTipB: "#c8dc88", bladeDry: "#f2d98a", bladeGlow: "#fff0c8",
      waterDeep: "#4f9fd8", waterShallow: "#9fe0f0", cloudLit: "#ffcfe4", cloudBright: "#ffe0c4", cloudShade: "#9a80ee", fog: "#d6b6ea",
    },
    stoneMoss: 0.35, trees: "ruin", rockTint: "#f4ecdc", mushroomGlow: 0,
    butterflies: true, swifts: 3, fireflies: [30, 0.5], motes: [1, 0.85, 0.9], haze: 0.2, grassGlow: 0, grassK: 0.85,
  },
  // A cosy moonlit forest: lit from a high silver moon, a deep blue-violet sky with a lilac rim,
  // moss under the moon, pale moonlit paths; glow is the accent (lanterns, a few glowcaps).
  mushroom: {
    id: "mushroom", tod: 0.04,
    sky: { dusk: { zen: "#161c5a", mid: "#36378c", hor: "#8a6cbc" }, day: { zen: "#1c2468", mid: "#4a3f98", hor: "#a07ac4" }, below: "#232a66" },
    hemi: ["#b4b0f4", "#4c4280"], hemiK: 2.8, sunColor: "#d6d2ff", sunK: 4.6, night: true, moonEl: 0.85,
    colors: {
      grassA: "#265840", grassB: "#367050", grassC: "#1e4636", soilA: "#3e3458", soilB: "#54487a", stoneA: "#4a4c7e", stoneB: "#6a6a9c",
      mossA: "#2f6e4c", mossB: "#4a9066", sandA: "#ac98bc", sandB: "#c8b6d2",
      bladeRootA: "#123224", bladeRootB: "#1a422c", bladeTipA: "#2e7650", bladeTipB: "#509a6c", bladeDry: "#b4a0e0", bladeGlow: "#8ce8c8",
      waterDeep: "#24357e", waterShallow: "#4a9ae0", cloudLit: "#5c54b0", cloudBright: "#8c80d8", cloudShade: "#241e62", fog: "#40388e",
    },
    stoneMoss: 0.7, trees: "mushroom", rockTint: "#7a80b4", mushroomGlow: 0.9,
    butterflies: false, fireflies: [70, 1.1], motes: [0.7, 0.75, 0.95], haze: 0.55, grassGlow: 0.04, grassK: 0.6,
    pathDirt: 0.85, cliffStone: 0.5,
    bloom: { strength: 0.85, threshold: 1.0 }, kitGlow: { glow: 1.2, soft: 0.18, caps: 0.3 }, moonlit: 0.4, heroes: 2, understory: 0.68,
  },
  cove: COVE,
};

export function themeOf(world: string | undefined): Theme {
  return THEMES[(world as ThemeId) ?? "meadow"] ?? THEMES.meadow;
}

/** Set every palette uniform to the theme's colours. */
export function applyPalette(t: Theme) {
  grassGlow.value = t.grassGlow;
  for (const [k, v] of Object.entries(t.colors)) (palette as Record<string, { value: Color }>)[k]!.value.set(v);
}
