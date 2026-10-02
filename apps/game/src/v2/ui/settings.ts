import { SAVE_PREFIX, migrateSaves } from "./saves";
export type CamScheme = "strategy" | "orbit" | "glade";
export interface CamPrefs {
  scheme: CamScheme;
  pan: number;
  rotate: number;
  zoom: number;
  edgePan: boolean;
  invertY: boolean;
}
export const DEFAULT_PREFS: CamPrefs = { scheme: "orbit", pan: 1, rotate: 1, zoom: 1, edgePan: false, invertY: false };

/**
 * Everything the player can set, kept in localStorage (`driftlings.settings`) and shared by the main
 * menu, the galaxy and the game. Listeners hear every change, so settings apply live.
 */
export type Preset = "low" | "medium" | "high" | "ultra" | "custom";
export type AAMode = "off" | "fxaa" | "smaa" | "msaa" | "taa";
export type ShadowQuality = "off" | "low" | "medium" | "high" | "ultra";

export interface Graphics {
  preset: Preset;
  /** Share of the screen's resolution the 3D scene renders at (0.5 … 1). */
  renderScale: number;
  /** How a lower render scale is brought back up to the screen. */
  upscaler: "bilinear" | "fsr";
  antialias: AAMode;
  shadows: ShadowQuality;
  softShadows: boolean;
  /** Ambient occlusion (soft contact shadows in creases). */
  ao: boolean;
  bloom: number;
  /** Depth of field: the miniature tilt-shift, a real lens blur, or none. */
  dof: "tilt" | "lens" | "off";
  dofStrength: number;
  godrays: number;
  vignette: number;
  sharpen: number;
  grain: number;
  /** Colour: brightness (exposure), saturation, contrast, warmth. */
  exposure: number;
  saturation: number;
  contrast: number;
  warmth: number;
  /** Grass density (0.2 … 1.5 × the default), haze, wind in the grass. */
  grass: number;
  haze: number;
  wind: number;
  /** Frames per second cap (0 = none), and the performance stats panel (F3). */
  fpsCap: 0 | 30 | 60 | 120;
  stats: "off" | "fps" | "full";
}
type Look = Omit<Graphics, "preset" | "fpsCap" | "stats" | "exposure" | "saturation" | "contrast" | "warmth" | "haze" | "wind" | "grain">;
export interface Audio {
  master: number;
  music: number;
  sfx: number;
  voices: number;
  /** The worlds' ambient beds (wind, rain, the cave, the night). */
  ambience: number;
  muteInBackground: boolean;
  /** Effects placed in the world (they come from where they happen); off: plain stereo. */
  spatial: boolean;
  /** The menus' hover and click sounds. */
  menuSounds: boolean;
}
export type Action =
  | "pause" | "speed" | "rewind" | "restart" | "nuke" | "rateDown" | "rateUp"
  | "panUp" | "panDown" | "panLeft" | "panRight" | "turnLeft" | "turnRight" | "menu"
  | "skill1" | "skill2" | "skill3" | "skill4" | "skill5" | "skill6" | "skill7" | "skill8"
  | "mute" | "volUp" | "volDown" | "musicToggle" | "ambienceToggle";
export interface Controls {
  camera: CamPrefs;
  keys: Record<Action, string>;
}
export interface Gameplay {
  /** Time eases a little while you aim a skill at a driftling. */
  aimSlowmo: boolean;
  /** Show the faint chevrons for each junction's default way. */
  showDefaults: boolean;
  /** Tips on how to play (first levels). */
  hints: boolean;
  /** Pause when the window loses focus. */
  autoPause: boolean;
  /** Start levels at 2× speed. */
  fastStart: boolean;
}
export interface Access {
  uiScale: number;
  reduceMotion: boolean;
  screenShake: boolean;
  /** A stronger outline round driftlings and a bolder cursor ring. */
  highContrast: boolean;
  /** Skill colours chosen to stay distinct for colour-blind players. */
  colorSafe: boolean;
}
export interface Settings {
  graphics: Graphics;
  audio: Audio;
  controls: Controls;
  gameplay: Gameplay;
  access: Access;
}

export const PRESETS: Record<Exclude<Preset, "custom">, Look> = {
  low: { renderScale: 0.7, upscaler: "fsr", antialias: "fxaa", shadows: "low", softShadows: false, ao: false, bloom: 0.55, dof: "off", dofStrength: 1, godrays: 0, vignette: 0.45, sharpen: 0.25, grass: 0.35 },
  medium: { renderScale: 0.85, upscaler: "fsr", antialias: "smaa", shadows: "medium", softShadows: false, ao: false, bloom: 0.7, dof: "tilt", dofStrength: 0.8, godrays: 0.25, vignette: 0.5, sharpen: 0.15, grass: 0.7 },
  high: { renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grass: 1 },
  ultra: { renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4 },
};
export const COLOUR_DEFAULTS = { exposure: 1.05, saturation: 0.18, contrast: 1, warmth: 0.06, haze: 1, wind: 1, grain: 0 };

export const DEFAULT_KEYS: Record<Action, string> = {
  pause: "p", speed: "f", rewind: "z", restart: "r", nuke: "n", rateDown: "-", rateUp: "=",
  panUp: "w", panDown: "s", panLeft: "a", panRight: "d", turnLeft: "q", turnRight: "e", menu: "escape",
  skill1: "1", skill2: "2", skill3: "3", skill4: "4", skill5: "5", skill6: "6", skill7: "7", skill8: "8",
  mute: "m", volUp: "]", volDown: "[", musicToggle: "j", ambienceToggle: "b",
};
export const ACTION_NAME: Record<Action, string> = {
  pause: "Pause", speed: "Fast forward", rewind: "Rewind 5 s", restart: "Restart", nuke: "Nuke (press twice)", rateDown: "Release slower", rateUp: "Release faster",
  panUp: "Pan forward", panDown: "Pan back", panLeft: "Pan left", panRight: "Pan right", turnLeft: "Turn left", turnRight: "Turn right", menu: "Menu / settings",
  skill1: "Skill 1", skill2: "Skill 2", skill3: "Skill 3", skill4: "Skill 4", skill5: "Skill 5", skill6: "Skill 6", skill7: "Skill 7", skill8: "Skill 8",
  mute: "Mute all", volUp: "Volume up", volDown: "Volume down", musicToggle: "Music on / off", ambienceToggle: "Ambience on / off",
};

export const DEFAULTS: Settings = {
  graphics: { preset: "high", ...PRESETS.high, ...COLOUR_DEFAULTS, fpsCap: 0, stats: "off" },
  audio: { master: 0.8, music: 0.7, sfx: 0.85, voices: 0.8, ambience: 0.7, muteInBackground: true, spatial: true, menuSounds: true },
  controls: { camera: { ...DEFAULT_PREFS }, keys: { ...DEFAULT_KEYS } },
  gameplay: { aimSlowmo: true, showDefaults: true, hints: true, autoPause: true, fastStart: false },
  access: { uiScale: 1, reduceMotion: false, screenShake: true, highContrast: false, colorSafe: false },
};

const KEY = SAVE_PREFIX + "settings";
migrateSaves();
type Listener = (s: Settings) => void;
const listeners = new Set<Listener>();

function merge<T extends object>(base: T, over: unknown): T {
  if (!over || typeof over !== "object") return structuredClone(base);
  const out = structuredClone(base) as Record<string, unknown>;
  for (const [k, v] of Object.entries(base)) {
    const o = (over as Record<string, unknown>)[k];
    if (o === undefined) continue;
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(v as object, o) : typeof o === typeof v ? o : v;
  }
  return out as T;
}

/** Whether this player had settings saved before this page loaded (no: a first launch). */
export const hadSavedSettings: boolean = (() => {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
})();

let current: Settings = (() => {
  try {
    return merge(DEFAULTS, JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return structuredClone(DEFAULTS);
  }
})();

export function settings(): Settings {
  return current;
}
export function saveSettings(next: Settings) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: settings last this visit only */
  }
  for (const l of listeners) l(current);
}
/** Change part of the settings: `update(s => { s.audio.music = 0.5 })`. */
export function updateSettings(f: (s: Settings) => void) {
  const next = structuredClone(current);
  f(next);
  saveSettings(next);
}
export function onSettings(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The action a key press means (keys as KeyboardEvent.key, lower-cased). */
export function actionOf(key: string): Action | null {
  const k = key.toLowerCase();
  for (const [a, v] of Object.entries(current.controls.keys)) if (v === k) return a as Action;
  // Arrow keys always pan, "+" is "=" unshifted, Backspace also rewinds.
  if (k === "arrowup") return "panUp";
  if (k === "arrowdown") return "panDown";
  if (k === "arrowleft") return "panLeft";
  if (k === "arrowright") return "panRight";
  if (k === "+") return "rateUp";
  if (k === "_") return "rateDown";
  if (k === "backspace") return "rewind";
  return null;
}

/** How a key reads on a keycap. */
export function keyLabel(k: string): string {
  const names: Record<string, string> = { " ": "Space", escape: "Esc", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", backspace: "⌫", enter: "Enter", tab: "Tab", shift: "Shift", control: "Ctrl", alt: "Alt", meta: "⌘" };
  return names[k] ?? (k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1));
}
