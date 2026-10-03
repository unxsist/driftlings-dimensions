import { MeshStandardNodeMaterial, type Material, type MeshStandardMaterial } from "three/webgpu";
import { float, positionLocal, positionWorld, sin, uniform, vec3, vertexColor } from "three/tsl";
import { settings } from "../ui/settings";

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
 */

/** Seconds of forest life (frozen while motion is reduced). */
export const lifeClock = uniform(0);
/** How bright the vertex-coloured glow is (vglow), and the soft glow (vsoft). */
export const glowLevel = uniform(2.4);
export const softLevel = uniform(0.5);
/** How far a vertex of full sway weight moves (world units). */
const SWAY = 0.075;

const living = new Map<string, Material>();

/** The living stand-in for a kit material (made once per material), or null if it isn't one. */
export function livenKitMaterial(mat: MeshStandardMaterial): Material | null {
  if (mat.name !== "vfelt" && mat.name !== "vsoft" && mat.name !== "vglow") return null;
  const had = living.get(mat.uuid);
  if (had) return had;
  const m = new MeshStandardNodeMaterial();
  m.name = mat.name;
  m.color.copy(mat.color);
  m.roughness = mat.roughness;
  m.metalness = mat.metalness;
  m.vertexColors = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vc: any = vertexColor();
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
    m.emissiveNode = vc.rgb.mul(mat.name === "vglow" ? glowLevel : softLevel).mul(breath);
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
