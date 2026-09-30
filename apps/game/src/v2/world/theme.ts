import { Color } from "three/webgpu";
import { uniform } from "three/tsl";

/**
 * The four worlds' looks (docs/art/ART_DIRECTION.md §4 and the world sheets in docs/art/ref):
 * palettes for the terrain, grass, water, clouds and sky, the light, which props dress the
 * islands and what floats in the air. The materials read `palette` (uniforms), so a theme
 * applies before or after they're built.
 */
export type ThemeId = "meadow" | "crystal" | "cloud" | "mushroom";

const c = (h: string) => uniform(new Color(h));
/** Colours every themed material reads. */
export const palette = {
  grassA: c("#6fae4a"), grassB: c("#a8c95a"), grassC: c("#3f7d3a"),
  soilA: c("#6e4a36"), soilB: c("#94684a"),
  stoneA: c("#7d7a86"), stoneB: c("#a49e98"),
  mossA: c("#4f7f36"), mossB: c("#8fb04c"),
  sandA: c("#c9a877"), sandB: c("#e0c99b"),
  bladeRootA: c("#153f22"), bladeRootB: c("#1f5128"), bladeTipA: c("#3f9a45"), bladeTipB: c("#78b84a"), bladeDry: c("#d8d070"), bladeGlow: c("#ffb45a"),
  waterDeep: c("#1f6f86"), waterShallow: c("#63c7c4"),
  cloudLit: c("#f0b99a"), cloudBright: c("#fff0d6"), cloudShade: c("#b89ac8"),
  fog: c("#f3dcc4"),
};
/** How much grass tips glow on their own (the cave moss, the night forest). */
export const grassGlow = uniform(0);

export interface SkyTone { zen: string; mid: string; hor: string }
export interface Theme {
  id: ThemeId;
  name: string;
  /** Default time of day (0 dusk … 1 noon), unless the level sets one. */
  tod: number;
  sky: { dusk: SkyTone; day: SkyTone; below: string };
  /** Light: hemisphere sky/ground colours, sun colour; scales on the time-of-day values. */
  hemi: [string, string];
  hemiK: number;
  sunColor?: string;
  sunK: number;
  /** Night worlds get stars and a moon. */
  night: boolean;
  colors: Record<keyof typeof palette, string>;
  stoneMoss: number;
  /** What stands where the level's trees go. */
  trees: "oak" | "crystal" | "ruin" | "mushroom";
  /** Rock tint (multiplied into the rock kit), and the mushroom clusters' glow. */
  rockTint: string;
  mushroomGlow: number;
  butterflies: boolean;
  /** Fireflies: count and brightness; motes: colour (r, g, b). */
  fireflies: [number, number];
  motes: [number, number, number];
  haze: number;
  /** Grass tips glowing on their own (0 … 1), and how thick the grass grows (× the setting). */
  grassGlow: number;
  grassK: number;
}

const MEADOW_COLORS: Theme["colors"] = {
  grassA: "#6fae4a", grassB: "#a8c95a", grassC: "#3f7d3a", soilA: "#6e4a36", soilB: "#94684a", stoneA: "#7d7a86", stoneB: "#a49e98",
  mossA: "#4f7f36", mossB: "#8fb04c", sandA: "#c9a877", sandB: "#e0c99b",
  bladeRootA: "#153f22", bladeRootB: "#1f5128", bladeTipA: "#3f9a45", bladeTipB: "#78b84a", bladeDry: "#d8d070", bladeGlow: "#ffb45a",
  waterDeep: "#1f6f86", waterShallow: "#63c7c4", cloudLit: "#f0b99a", cloudBright: "#fff0d6", cloudShade: "#b89ac8", fog: "#f3dcc4",
};

export const THEMES: Record<ThemeId, Theme> = {
  meadow: {
    id: "meadow", name: "The Meadow", tod: 0.55,
    sky: { dusk: { zen: "#1d2458", mid: "#7a4f9a", hor: "#f08a7a" }, day: { zen: "#6f9fd8", mid: "#f2b98f", hor: "#ffd9a8" }, below: "#b9a7d6" },
    hemi: ["#ffe2c2", "#7a5f8a"], hemiK: 1, sunK: 1, night: false,
    colors: MEADOW_COLORS, stoneMoss: 0.85, trees: "oak", rockTint: "#ffffff", mushroomGlow: 0,
    butterflies: true, fireflies: [140, 1], motes: [1, 0.9, 0.7], haze: 1, grassGlow: 0, grassK: 1,
  },
  crystal: {
    id: "crystal", name: "Crystal Caverns", tod: 0.16,
    sky: { dusk: { zen: "#141a4a", mid: "#4a3a8e", hor: "#c77aa8" }, day: { zen: "#2b3a86", mid: "#8a6ac0", hor: "#f0a8b8" }, below: "#3a3470" },
    hemi: ["#c9b8ff", "#2a2450"], hemiK: 0.85, sunColor: "#ffc9a0", sunK: 0.8, night: false,
    colors: {
      grassA: "#2f6f78", grassB: "#4aa3a0", grassC: "#1f4a58", soilA: "#3b3050", soilB: "#524468", stoneA: "#3d3f6e", stoneB: "#5a5c8e",
      mossA: "#2f7f7a", mossB: "#4fc0b4", sandA: "#6d6190", sandB: "#8a7fb0",
      bladeRootA: "#0f2e3a", bladeRootB: "#173f4a", bladeTipA: "#2f8f8a", bladeTipB: "#6fd0c0", bladeDry: "#c08ae8", bladeGlow: "#7fe6ff",
      waterDeep: "#1b3f6e", waterShallow: "#3fc7c9", cloudLit: "#7a6ab8", cloudBright: "#c9a8e8", cloudShade: "#2c2a5e", fog: "#4a3f78",
    },
    stoneMoss: 0.45, trees: "crystal", rockTint: "#6f6fa8", mushroomGlow: 1.6,
    butterflies: false, fireflies: [220, 1.8], motes: [0.55, 0.95, 1], haze: 0.9, grassGlow: 0.18, grassK: 0.35,
  },
  cloud: {
    id: "cloud", name: "Cloud Sea Ruins", tod: 0.72,
    sky: { dusk: { zen: "#4a6fb8", mid: "#e8a8b8", hor: "#fbd0b0" }, day: { zen: "#5f9fe0", mid: "#a8d0f0", hor: "#fbe8d6" }, below: "#dfe6f5" },
    hemi: ["#fff4e6", "#8fa0c8"], hemiK: 0.85, sunColor: "#fff0d8", sunK: 0.85, night: false,
    colors: {
      grassA: "#86b35a", grassB: "#b9d27a", grassC: "#5f8f45", soilA: "#a88a62", soilB: "#c4a97c", stoneA: "#c9bda6", stoneB: "#e6dcc8",
      mossA: "#8fb05a", mossB: "#b9d07a", sandA: "#e6d6b3", sandB: "#f5ead0",
      bladeRootA: "#2f5a2a", bladeRootB: "#3f6a32", bladeTipA: "#86b858", bladeTipB: "#c8dc88", bladeDry: "#f2d98a", bladeGlow: "#fff0c8",
      waterDeep: "#4f9fd8", waterShallow: "#9fe0f0", cloudLit: "#eef2ff", cloudBright: "#ffffff", cloudShade: "#a8b8e0", fog: "#cfdcf0",
    },
    stoneMoss: 0.35, trees: "ruin", rockTint: "#f4ecdc", mushroomGlow: 0,
    butterflies: true, fireflies: [40, 0.5], motes: [1, 0.85, 0.9], haze: 0.45, grassGlow: 0, grassK: 0.85,
  },
  mushroom: {
    id: "mushroom", name: "Mushroom Forest", tod: 0.04,
    sky: { dusk: { zen: "#070b2e", mid: "#1c2566", hor: "#4a3a8e" }, day: { zen: "#0c1440", mid: "#2a3080", hor: "#6a4aa0" }, below: "#10143a" },
    hemi: ["#8f9aff", "#1a1438"], hemiK: 1.4, sunColor: "#aebfff", sunK: 2.2, night: true,
    colors: {
      grassA: "#1f4f4a", grassB: "#2f6f60", grassC: "#163a38", soilA: "#2a2440", soilB: "#3b3258", stoneA: "#2a2d52", stoneB: "#3f4270",
      mossA: "#1f6f60", mossB: "#34a890", sandA: "#3f3a60", sandB: "#5a5280",
      bladeRootA: "#0a2224", bladeRootB: "#10302f", bladeTipA: "#2a8a78", bladeTipB: "#48c8a8", bladeDry: "#d44fc6", bladeGlow: "#34e0cf",
      waterDeep: "#1a2a6e", waterShallow: "#3a8fd8", cloudLit: "#3a3f8a", cloudBright: "#6a70c0", cloudShade: "#141a44", fog: "#1a1f4a",
    },
    stoneMoss: 0.7, trees: "mushroom", rockTint: "#5a6090", mushroomGlow: 2.4,
    butterflies: false, fireflies: [320, 2.6], motes: [0.5, 1, 0.9], haze: 0.7, grassGlow: 0.22, grassK: 0.6,
  },
};

export function themeOf(world: string | undefined): Theme {
  return THEMES[(world as ThemeId) ?? "meadow"] ?? THEMES.meadow;
}

/** Set every palette uniform to the theme's colours. */
export function applyPalette(t: Theme) {
  grassGlow.value = t.grassGlow;
  for (const [k, v] of Object.entries(t.colors)) (palette as Record<string, { value: Color }>)[k]!.value.set(v);
}
