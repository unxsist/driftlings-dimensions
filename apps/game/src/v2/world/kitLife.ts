import { DoubleSide, MeshStandardNodeMaterial, type Material, type MeshStandardMaterial } from "three/webgpu";
import { abs, color, float, luminance, materialColor, max, mix, mx_noise_float, normalLocal, normalWorld, positionLocal, positionWorld, pow, sin, smoothstep, uniform, vec3, vec4, vertexColor } from "three/tsl";
import { settings } from "../ui/settings";
import { palette } from "./theme";
import { fade } from "../gfx/tslUtil";

/**
 * The kits' living materials (tools/blender/props_mushroom_f.py). Parts drawn with them carry
 * their colours in COLOR_0, so one material serves a whole kit of colours:
 *  - `vfelt`: felt in the vertex colour.
 *  - `vsoft`: felt that glows softly in its own colour (the giant caps, toadstools, spots).
 *  - `vglow`: glows in the vertex colour.
 * The glows breathe slowly, and the breath rolls across the island in a soft wave.
 * Both sway where COLOR_0.a is below 1 (lantern bottoms, moss strands, chimes, flower heads):
 * the vertex shader moves them, so swaying parts still merge into the static batches. One clock
 * drives it all, and it stops while motion is reduced.
 *
 * The Cloud Sea's kit (tools/blender/props_cloud_paint.py) adds two more:
 *  - `silk`: thin cloth (banners, pennants, prayer flags, swags) in the vertex colour, double-sided,
 *    fluttering along its normal in waves that run from where it's tied on (COLOR_0.a 1) out to its
 *    free edge (COLOR_0.a 0).
 *  - `fountain_water`: fountains and pools. Steep sheets pour down in ropy white streaks, flat
 *    water ripples and glints.
 */

/** Seconds of forest life (frozen while motion is reduced). */
export const lifeClock = uniform(0);
/** How bright the vertex-coloured glow is (vglow), and the soft glow (vsoft). */
export const glowLevel = uniform(2.4);
export const softLevel = uniform(0.5);
/**
 * How far the felt's colours go toward a moonlit lilac-grey of the same brightness (0 … 1): a
 * night world's, so its candy caps sit together under the moon. The glow (vglow) keeps its colour.
 */
export const moonlit = uniform(0);
/** The moonlit grey's tint (and the old kits' too: world/kits.ts). */
export const MOON_TINT = [0.93, 0.94, 1.12] as const;
/** How far a vertex of full sway weight moves (world units). */
const SWAY = 0.075;

const living = new Map<string, Material>();

/** The living stand-in for a kit material (made once per material), or null if it isn't one. */
export function livenKitMaterial(mat: MeshStandardMaterial): Material | null {
  if (mat.name === "silk" || mat.name === "fountain_water") {
    let m = living.get(mat.uuid);
    if (!m) living.set(mat.uuid, (m = mat.name === "silk" ? silk(mat) : fountainWater(mat)));
    return m;
  }
  if (mat.name !== "vfelt" && mat.name !== "vsoft" && mat.name !== "vglow") return null;
  const had = living.get(mat.uuid);
  if (had) return had;
  const m = new MeshStandardNodeMaterial();
  m.name = mat.name;
  m.color.copy(mat.color);
  m.roughness = mat.roughness;
  m.metalness = mat.metalness;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vc: any = vertexColor();
  // The colour is COLOR_0's (here rather than three's vertexColors, so a night world can moonlight it).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const felt: any = mix(vc.rgb, vec3(luminance(vc.rgb)).mul(vec3(...MOON_TINT)), moonlit);
  m.colorNode = vec4(felt.mul(materialColor), 1);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = positionLocal;
  const t = lifeClock;
  // Sway: two slow sines per axis, out of step from place to place.
  const ph = p.x.mul(0.53).add(p.z.mul(0.37));
  const sx = sin(t.mul(1.6).add(ph)).mul(0.65).add(sin(t.mul(0.71).add(ph.mul(1.9))).mul(0.35));
  const sz = sin(t.mul(1.23).add(ph.mul(1.3)).add(1.7)).mul(0.6).add(sin(t.mul(0.57).add(ph.mul(0.7))).mul(0.4));
  const w = float(1).sub(vc.a).mul(SWAY);
  m.positionNode = p.add(vec3(sx.mul(w), float(0), sz.mul(w)));
  if (mat.name !== "vfelt") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = positionWorld;
    const breath = sin(t.mul(0.85).add(q.x.mul(0.31)).add(q.z.mul(0.23)).add(q.y.mul(0.4))).mul(0.2).add(1);
    m.emissiveNode = (mat.name === "vglow" ? vc.rgb.mul(glowLevel) : felt.mul(softLevel)).mul(breath);
  }
  living.set(mat.uuid, m);
  return m;
}

/** Whether a material is one of the living kit materials. */
export function isLiving(mat: unknown): boolean {
  return !Array.isArray(mat) && [...living.values()].includes(mat as Material);
}

/** Move the forest's clock on (once a frame, from whoever dresses the island). */
export function tickLife(dt: number) {
  if (!settings().access.reduceMotion) lifeClock.value += Math.min(dt, 0.1);
}

/** How far silk's free edge flutters (world units). */
const FLUTTER = 0.11;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

function silk(src: MeshStandardMaterial): Material {
  const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: src.roughness, metalness: src.metalness });
  m.name = "silk";
  m.color.copy(src.color);
  m.vertexColors = true;
  const free: N = float(1).sub((vertexColor() as N).a);
  const p: N = positionLocal;
  const t: N = lifeClock;
  // Travelling waves from the tied edge out to the free one, a slow gust on top.
  const ph: N = p.x.mul(1.3).add(p.z.mul(1.1)).add(p.y.mul(0.6));
  const wave: N = sin(t.mul(4.6).add(ph).sub(free.mul(6))).mul(0.6)
    .add(sin(t.mul(7.3).add(ph.mul(1.7)).sub(free.mul(10))).mul(0.25))
    .add(sin(t.mul(0.9).add(ph.mul(0.4))).mul(0.35));
  m.positionNode = p.add(normalLocal.mul(wave.mul(free.pow(1.2)).mul(FLUTTER)));
  return m;
}

function fountainWater(src: MeshStandardMaterial): Material {
  const m = new MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0 });
  m.name = "fountain_water";
  m.vertexColors = !!src.vertexColors;
  const p: N = positionWorld;
  const t: N = lifeClock;
  const falling: N = fade(0.75, 0.35, abs(normalWorld.y));
  // Falling sheets: ropy streaks pouring down; flat water: slow ripples and glints.
  const streaks: N = smoothstep(0.25, 0.8, mx_noise_float(vec3(p.x.mul(7), p.y.mul(1.6).add(t.mul(2.6)), p.z.mul(7))));
  const ripple: N = mx_noise_float(vec3(p.x.mul(2.2).add(t.mul(0.25)), t.mul(0.35), p.z.mul(2.2)));
  const fine: N = mx_noise_float(vec3(p.x.mul(7).sub(t.mul(0.4)), t.mul(0.6), p.z.mul(7)));
  const deep: N = palette.waterDeep, shallow: N = palette.waterShallow, foam: N = color("#f6fdff");
  const body: N = mix(deep, shallow, ripple.mul(0.35).add(0.45).add(falling.mul(0.3)).clamp(0, 1));
  const white: N = falling.mul(streaks.mul(0.65).add(0.25)).clamp(0, 1);
  m.colorNode = mix(body, foam, white);
  m.roughnessNode = mix(float(0.05), float(0.45), white);
  const sparkle: N = pow(max(fine, 0), float(9)).mul(14).mul(float(1).sub(falling));
  // Self-lit a little, so the water always reads clear and bright (as the brooks do).
  m.emissiveNode = body.mul(0.3).add(vec3(1.0, 0.9, 0.7).mul(sparkle)).add(foam.mul(white.mul(0.25)));
  return m;
}
