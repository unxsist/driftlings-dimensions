import { Color } from "three";
import type { TimeOfDay } from "@lr/sim";

/**
 * World palettes. Every visual color in a level comes from here, so the radical
 * per-world style breaks (brass clockwork, inverted mirror, ink void) are just a
 * different token set applied to the same scene.
 */
export interface Palette {
  grass: string;
  grassAlt: string;
  earth: string;
  stone: string;
  brick: string;
  sand: string;
  metal: string;
  skyTop: string;
  skyHorizon: string;
  skyBottom: string;
  fog: string;
  hemiSky: string;
  hemiGround: string;
  flowers: string[];
  foliage: string;
  water: string;
  cloud: string;
  /** 0..1 how saturated the lemmings are relative to the world (void keeps them vivid). */
  accent: string;
  /** Post: saturation adjust, contrast, and vignette strength. */
  saturation: number;
  contrast: number;
  vignette: number;
  bloom: number;
  metalness: number;
  roughness: number;
}

export const PALETTES: Record<string, Palette> = {
  meadow: {
    grass: "#a8d8a0", grassAlt: "#bfe3a6", earth: "#e8c9a4", stone: "#c9c3d6", brick: "#f2b8a0", sand: "#f3e1b8", metal: "#b9c2cf",
    skyTop: "#7fa9e6", skyHorizon: "#ffe4d2", skyBottom: "#9fc0ec", fog: "#f3dcd6", hemiSky: "#fff1e0", hemiGround: "#b9a6d9",
    flowers: ["#ffffff", "#ffd1dc", "#fff0a8", "#c8b6ff", "#ffb3a7"], foliage: "#94cf92", water: "#8ed1e6", cloud: "#ffffff",
    accent: "#8fcf9a", saturation: 0.05, contrast: 0.02, vignette: 0.45, bloom: 0.55, metalness: 0, roughness: 0.9,
  },
  clockwork: {
    grass: "#e2b86e", grassAlt: "#d7a95b", earth: "#b98a5a", stone: "#8b6a4f", brick: "#d9956a", sand: "#e8d2a0", metal: "#c9a063",
    skyTop: "#3b2a24", skyHorizon: "#9a6a3e", skyBottom: "#2a1d18", fog: "#6e4a30", hemiSky: "#ffd9a0", hemiGround: "#5a3b2a",
    flowers: ["#ffe7b0", "#f7c77a"], foliage: "#b89a5a", water: "#b58b4c", cloud: "#d9b27a",
    accent: "#d9a45b", saturation: 0.1, contrast: 0.08, vignette: 0.6, bloom: 0.9, metalness: 0.55, roughness: 0.45,
  },
  mirror: {
    grass: "#b5a8f0", grassAlt: "#9ee7e0", earth: "#6c6aa8", stone: "#4b4a7c", brick: "#f0a8d8", sand: "#c3f0e8", metal: "#e0e8ff",
    skyTop: "#0f1030", skyHorizon: "#4a3a8a", skyBottom: "#1a1640", fog: "#2a2560", hemiSky: "#c8d0ff", hemiGround: "#ff9ad5",
    flowers: ["#9ef0ff", "#ffb0f0", "#ffffff"], foliage: "#8f8ae0", water: "#6ad0ff", cloud: "#8a80d0",
    accent: "#a58be0", saturation: 0.15, contrast: 0.06, vignette: 0.55, bloom: 1.1, metalness: 0.2, roughness: 0.35,
  },
  garden: {
    grass: "#cfe7c8", grassAlt: "#e2f0d6", earth: "#f4efe6", stone: "#f7f4ee", brick: "#f7d6e0", sand: "#f5ecd8", metal: "#e8e4dc",
    skyTop: "#a9c9ef", skyHorizon: "#fff4ec", skyBottom: "#c9d9f2", fog: "#fbefe8", hemiSky: "#ffffff", hemiGround: "#e8d0e0",
    flowers: ["#ffc6d9", "#ffffff", "#ffe0ec", "#f7a8c4"], foliage: "#a9d4a4", water: "#bfe6f0", cloud: "#ffffff",
    accent: "#f2c6d4", saturation: -0.05, contrast: 0.0, vignette: 0.35, bloom: 0.5, metalness: 0, roughness: 0.75,
  },
  storm: {
    grass: "#8fb5a4", grassAlt: "#7fa899", earth: "#a79a8a", stone: "#6f7a86", brick: "#c49a86", sand: "#c9bfa8", metal: "#8a98a6",
    skyTop: "#2c3a4a", skyHorizon: "#7a8e9c", skyBottom: "#3a4652", fog: "#56687a", hemiSky: "#c8dce8", hemiGround: "#4a5260",
    flowers: ["#e0f0ff", "#b8d0e0"], foliage: "#6f9a8c", water: "#4f8aa0", cloud: "#6a7684",
    accent: "#6fb3c4", saturation: -0.2, contrast: 0.1, vignette: 0.6, bloom: 0.6, metalness: 0.05, roughness: 0.85,
  },
  void: {
    grass: "#e8e6e0", grassAlt: "#d8d6d0", earth: "#bdbab4", stone: "#8a8884", brick: "#d0cdc6", sand: "#e0ddd6", metal: "#a0a09c",
    skyTop: "#0c0c0e", skyHorizon: "#26262a", skyBottom: "#060607", fog: "#141416", hemiSky: "#f0ede6", hemiGround: "#2a2a2c",
    flowers: ["#ffffff", "#bdbdbd"], foliage: "#c8c6c0", water: "#e0ddd6", cloud: "#3a3a3e",
    accent: "#e6e2d6", saturation: -1, contrast: 0.18, vignette: 0.7, bloom: 0.8, metalness: 0, roughness: 0.95,
  },
};

export interface Lighting {
  sunDir: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiIntensity: number;
  /** Multiplies the sky gradient (night dims it). */
  skyTint: string;
  exposure: number;
  night: boolean;
}

export const TIMES: Record<TimeOfDay, Lighting> = {
  dawn: { sunDir: [-0.7, 0.35, 0.4], sunColor: "#ffc7a8", sunIntensity: 2.2, hemiIntensity: 1.1, skyTint: "#ffd8e0", exposure: 1.0, night: false },
  noon: { sunDir: [0.35, 0.9, 0.3], sunColor: "#fff4e6", sunIntensity: 2.6, hemiIntensity: 1.25, skyTint: "#ffffff", exposure: 1.0, night: false },
  golden: { sunDir: [0.75, 0.42, 0.35], sunColor: "#ffc98f", sunIntensity: 2.8, hemiIntensity: 1.05, skyTint: "#ffe6cc", exposure: 1.02, night: false },
  dusk: { sunDir: [0.8, 0.2, -0.3], sunColor: "#ff9e8a", sunIntensity: 1.9, hemiIntensity: 0.95, skyTint: "#e8b8d8", exposure: 1.0, night: false },
  night: { sunDir: [-0.3, 0.8, -0.4], sunColor: "#9fb4ff", sunIntensity: 0.9, hemiIntensity: 0.55, skyTint: "#4a5a90", exposure: 1.1, night: true },
};

export function palette(world?: string): Palette {
  return PALETTES[world ?? "meadow"] ?? PALETTES.meadow!;
}

export function col(hex: string): Color {
  return new Color(hex);
}

/** Tiny deterministic hash → [0,1) for per-voxel color jitter and decoration placement. */
export function hash3(x: number, y: number, z: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
