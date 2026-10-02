import { DoubleSide, MeshStandardNodeMaterial, type Material, type MeshStandardMaterial } from "three/webgpu";
import { abs, attribute, color, float, max, mix, mx_noise_float, normalLocal, normalWorld, positionLocal, positionWorld, pow, sin, smoothstep, uniform, vec3 } from "three/tsl";
import { palette } from "./theme";
import { fade } from "../gfx/tslUtil";
import { settings } from "../ui/settings";

/**
 * Kit materials that move (swapped in by name when a kit loads, world/kits.ts), all driven from
 * the shader so a field of flags or a fountain costs no work on the CPU:
 * - `silk`: thin cloth that flutters in the wind. The Blender kit stores how free each vertex is
 *   (0 where it's tied on, 1 at the free edge) as 1 - the alpha of its colour; it sways along its
 *   normal in travelling waves, so a merged field of banners still ripples.
 * - `water`: fountain jets, bowls and pools. Steep sheets stream down in ropy white streaks, flat
 *   water ripples and glints.
 * One shader each, whatever the colour: the colours are in the vertex colours.
 */

/** Seconds of wind and water. It stands still under reduced motion. */
export const lifeClock = uniform(0);

/** Advance the wind (from the island's frame update). */
export function tickLife(dt: number) {
  if (!settings().access.reduceMotion) lifeClock.value = (lifeClock.value + dt) % 3600;
}

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function silk(src: MeshStandardMaterial): Material {
  const m = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: src.roughness, metalness: src.metalness });
  m.name = "silk";
  m.color.copy(src.color);
  m.vertexColors = true;
  const free: N = float(1).sub(attribute("color", "vec4").w);
  const p: N = positionLocal;
  const t: N = lifeClock;
  // Travelling waves: they start at the tied edge and run out to the free one, a gust on top.
  const ph: N = p.x.mul(1.3).add(p.z.mul(1.1)).add(p.y.mul(0.6));
  const wave: N = sin(t.mul(4.6).add(ph).sub(free.mul(6))).mul(0.6)
    .add(sin(t.mul(7.3).add(ph.mul(1.7)).sub(free.mul(10))).mul(0.25))
    .add(sin(t.mul(0.9).add(ph.mul(0.4))).mul(0.35));
  m.positionNode = p.add(normalLocal.mul(wave.mul(free.pow(1.2)).mul(0.11)));
  return m;
}

function water(src: MeshStandardMaterial): Material {
  const m = new MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0 });
  m.name = "water";
  m.vertexColors = !!src.vertexColors;
  const p: N = positionWorld;
  const t: N = lifeClock;
  const up: N = abs(normalWorld.y);
  const falling: N = fade(0.75, 0.35, up);
  // Falling sheets: ropy streaks pouring down; flat water: slow ripples.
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

const made = new Map<string, Material>();

/** The moving stand-in for a kit material (by name), or null to keep it. Shared per material. */
export function livingMaterial(mat: Material): Material | null {
  const kind = mat.name === "silk" ? silk : mat.name === "water" ? water : null;
  if (!kind) return null;
  let m = made.get(mat.uuid);
  if (!m) made.set(mat.uuid, (m = kind(mat as MeshStandardMaterial)));
  return m;
}
