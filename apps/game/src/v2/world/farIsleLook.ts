import { Color, DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector4 } from "three/webgpu";
import { attribute, cameraPosition, dot, float, length, mix, mx_fractal_noise_float, output, positionLocal, positionWorld, sin, smoothstep, uniform, uv, vec3, vec4 } from "three/tsl";
import { fade } from "../gfx/tslUtil";
import { palette, type ThemeId } from "./theme";

/**
 * How the far islands (world/backdrop.ts) look: one material for all their rock, grass, walls and
 * roofs, one for their glowing windows, one for their waterfalls. The kit (farisles.glb) carries
 * the Meadow's colours in its vertex colours, and what each surface is in their alpha; each world
 * recolours by that (the Cloud Sea's marble and gold). Farther is hazier, toward the air's own
 * colour, and roots that hang low melt into the cloud sea.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Per world: each surface's colour and how far toward it (0: the kit's own), and the haze. */
interface FarLook {
  rock: [string, number];
  grass: [string, number];
  leaf: [string, number];
  wall: [string, number];
  roof: [string, number];
  accent: [string, number];
  /** How much haze the farthest islands get (0 … 1). */
  haze: number;
}
export const FAR_LOOK: Partial<Record<ThemeId, FarLook>> = {
  meadow: { rock: ["#c49a86", 0.15], grass: ["#94b244", 0], leaf: ["#78a640", 0], wall: ["#f6e2bc", 0], roof: ["#c4603e", 0], accent: ["#ffffff", 0], haze: 0.72 },
  mushroom: { rock: ["#3a3a6a", 0.75], grass: ["#2a5a5a", 0.7], leaf: ["#245a56", 0.7], wall: ["#9a8ab8", 0.6], roof: ["#8a3a8a", 0.55], accent: ["#5a4a7a", 0.5], haze: 0.75 },
  cove: { rock: ["#d88a78", 0.6], grass: ["#f2d8a4", 0.75], leaf: ["#5fa848", 0.3], wall: ["#fbeedc", 0.5], roof: ["#2fb4b0", 0.5], accent: ["#ffffff", 0], haze: 0.62 },
  cloud: { rock: ["#ead6bc", 0.7], grass: ["#b2d47a", 0.45], leaf: ["#8cbc68", 0.3], wall: ["#fcf8f0", 0.9], roof: ["#e8bc5c", 0.55], accent: ["#ffffff", 0], haze: 0.6 },
};

const v4 = (h: string, k: number) => {
  const c = new Color(h);
  return new Vector4(c.r, c.g, c.b, k);
};
const SURFACES = ["rock", "grass", "leaf", "wall", "roof", "accent"] as const;
const tintUniform = () => uniform(new Vector4());
/** A set of recolours, one per surface (rgb = colour, w = how far toward it). */
export type FarTints = Record<(typeof SURFACES)[number], ReturnType<typeof tintUniform>>;
const newTints = (): FarTints => Object.fromEntries(SURFACES.map((k) => [k, tintUniform()])) as FarTints;
/** The level's recolours (applyFarLook sets them to its world's). */
const tints = newTints();
/** A world's recolours of its own (the galaxy shows several worlds at once). */
export function farTints(id: ThemeId): FarTints {
  const t = newTints(), l = FAR_LOOK[id] ?? FAR_LOOK.meadow!;
  for (const k of SURFACES) t[k].value.copy(v4(...l[k]));
  return t;
}
const hazeMax = uniform(0.7);
/** Windows: how brightly they're lit (0 by day, coming up as the light falls). */
export const windowGlow = uniform(0);
/** How much day it is (0 … 1): the waterfalls dim at night. */
export const farDay = uniform(1);
/** The scene's haze (the shell's amount: the world's × the level's × the player's), 0.68 typical. */
export const farSceneHaze = uniform(0.68);
/** Seconds, for the drift and the waterfalls (stands still for reduced motion). */
export const farClock = uniform(0);
/** How far the islands bob (0 when motion is reduced). */
export const farBob = uniform(1);

export function applyFarLook(id: ThemeId) {
  const l = FAR_LOOK[id];
  if (!l) return;
  for (const k of SURFACES) tints[k].value.copy(v4(...l[k]));
  hazeMax.value = l.haze;
}

/** Each island bobs on its own (its phase in the `phase` attribute), a little, slowly. */
const bobbed = (): N => {
  const ph: N = attribute("phase", "float");
  const t: N = farClock.mul(0.21).add(ph.mul(6.283));
  return positionLocal.add(vec3(sin(t.mul(0.7)).mul(0.35), sin(t).mul(1.1), sin(t.mul(0.53).add(1.7)).mul(0.3)).mul(farBob));
};

/** How hazy a fragment is: by distance, and low down where the roots reach into the clouds. */
const hazed = (rgb: N, k: N = float(1)): N => {
  const d: N = length(positionWorld.sub(cameraPosition));
  const far: N = smoothstep(70, 720, d);
  const air: N = mix(palette.fog, palette.cloudBright, 0.3);
  // As hazy as the scene is: clear noon air (the menu) keeps far islands crisp; never none at all.
  const scene: N = farSceneHaze.div(0.68).clamp(0, 1.3).mul(0.6).add(0.4);
  const c: N = mix(rgb, air, far.mul(far.oneMinus().mul(0.6).add(1)).mul(hazeMax).mul(scene).mul(k).min(0.92));
  const low: N = fade(-24, -44, positionWorld.y);
  return mix(c, mix(palette.cloudLit, palette.cloudShade, 0.35), low.mul(0.7));
};

/** Rock, grass, walls, roofs: the kit's colours, recoloured per world, lit, then hazed. */
export function farSolid(tint: FarTints = tints): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.92, fog: false });
  const c: N = attribute("color", "vec4");
  const a: N = c.w;
  // The tint for what this surface is: rock 0, grass .2, foliage .4, walls .6, roofs .8, accents 1.
  let t: N = tint.rock;
  t = mix(t, tint.grass, smoothstep(0.08, 0.12, a));
  t = mix(t, tint.leaf, smoothstep(0.28, 0.32, a));
  t = mix(t, tint.wall, smoothstep(0.48, 0.52, a));
  t = mix(t, tint.roof, smoothstep(0.68, 0.72, a));
  t = mix(t, tint.accent, smoothstep(0.88, 0.92, a));
  const lum: N = dot(c.xyz, vec3(0.2126, 0.7152, 0.0722));
  const tl: N = dot(t.xyz, vec3(0.2126, 0.7152, 0.0722)).max(0.02);
  // Keep the kit's light and shade (occlusion, variation) under the new colour.
  const shade: N = lum.div(tl.mul(0.85).add(0.1)).clamp(0.35, 1.15);
  m.colorNode = mix(c.xyz, t.xyz.mul(shade), t.w);
  m.positionNode = bobbed();
  m.outputNode = vec4(hazed(output.rgb), output.a);
  return m;
}

/** The windows: dark glass by day, warm lantern light as the light falls (through the haze). */
export function farWindows(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ fog: false });
  const glass: N = vec3(0.16, 0.09, 0.1);
  const lit: N = vec3(1.0, 0.62, 0.24).mul(3.2);
  m.colorNode = mix(glass, lit, windowGlow);
  m.positionNode = bobbed();
  m.outputNode = vec4(hazed(output.rgb, float(1).sub(windowGlow.mul(0.55))), 1);
  return m;
}

/** A waterfall: white water streaming down off the lip, thinning into mist. */
export function farFalls(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
  const u: N = uv();
  const streak: N = mx_fractal_noise_float(vec3(u.x.mul(5), u.y.mul(1.6).add(farClock.mul(0.5)), 0.5), 2, 2, 0.5).mul(0.5).add(0.5);
  const edge: N = smoothstep(0.0, 0.3, u.x).mul(fade(1.0, 0.7, u.x));
  // u.y: 1 at the lip, 0 at the bottom.
  const body: N = smoothstep(0.0, 0.75, u.y);
  const water: N = mix(mix(vec3(0.55, 0.8, 0.92), palette.cloudLit, 0.25), vec3(0.95, 0.95, 0.92), streak.mul(0.6));
  m.colorNode = vec4(water.mul(farDay.mul(0.65).add(0.35)), edge.mul(body).mul(streak.mul(0.7).add(0.15)).mul(0.6));
  m.positionNode = bobbed();
  m.outputNode = vec4(hazed(output.rgb, float(0.8)), output.a);
  return m;
}
