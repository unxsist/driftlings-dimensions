import { AdditiveBlending, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector3, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from "three/webgpu";
import { attribute, cos, float, fract, materialEmissive, max, normalWorld, positionLocal, positionWorld, sin, uniform, vec3, vertexColor } from "three/tsl";
import { mergeStatic } from "../gfx/mergeStatic";
import { fade } from "../gfx/tslUtil";
import { settings } from "../ui/settings";

/**
 * The Crystal Caverns' light, alive: the kit's glowing materials (by name) swapped for ones that
 * move. Gems glow from their tips and shimmer in slow waves, with now and then a facet catching a
 * spark; plants and moss breathe; glow-worm beads twinkle; flames flicker and lick; lamps waver;
 * the fall of light streams down. Each kind is one shader for all its colours (the colours stay
 * the materials' own uniforms), and all of it runs on one clock that stops for reduced motion.
 */

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What everything that glows, flows or flies in the caverns runs on (seconds). */
export const cavernClock = uniform(0);

/** Each frame: the clock moves on (it stays where it is while the player wants things still). */
export function tickCaverns(t: number) {
  if (!settings().access.reduceMotion) cavernClock.value = t;
}

type Kind = "gem" | "soft" | "bead" | "fire" | "flow" | "lamp";
const KIND: Record<string, Kind> = {
  amethyst: "gem", aquamarine: "gem", rose_quartz: "gem", citrine: "gem",
  crystal_pink: "gem", crystal_teal: "gem", crystal_violet: "gem",
  geode_aqua: "soft", geode_violet: "soft", geode_inner: "soft",
  bulb_aqua: "soft", bulb_rose: "soft", gills_gold: "soft", mushroom_gills: "soft", mushroom_cap: "soft", cap_magenta: "soft",
  moss: "soft", moss_pink: "soft", glow_pink: "soft", fern_green: "soft", vein_glow: "soft", pool_glow: "soft", plant: "soft",
  thread_glow: "bead", thread_silk: "bead",
  fire_glow: "fire", ember: "fire",
  light_flow: "flow",
  window_glow: "lamp", lantern_glow: "lamp",
};

/** Kit materials (glTF PBR) as node materials, keeping what the kit set (colours, vertex colours, the glow). */
export function toNodeMaterial(src: Material): MeshStandardNodeMaterial {
  const s = src as MeshStandardMaterial;
  const m = new MeshStandardNodeMaterial();
  m.name = s.name;
  m.color.copy(s.color);
  m.roughness = s.roughness;
  m.metalness = s.metalness;
  m.emissive.copy(s.emissive);
  m.emissiveIntensity = s.emissiveIntensity;
  m.vertexColors = s.vertexColors;
  m.side = s.side;
  m.transparent = s.transparent;
  m.opacity = s.opacity;
  return m;
}

/** A wave that drifts through a cluster (world position → phase). */
const wave = (k = 1): N => positionWorld.dot(vec3(0.9, 0.6, 1.3).mul(k));

function glowOf(kind: Kind, src: Material): Material {
  const t: N = cavernClock;
  if (kind === "flow") {
    // Streaks of light pouring down: bright bands slide down the sheet, a little ragged across it.
    const s = src as MeshStandardMaterial;
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    m.name = s.name;
    const p: N = positionWorld;
    const band: N = fract(p.y.mul(1.1).add(t.mul(1.4)).add(sin(p.x.mul(6.3).add(p.z.mul(4.1))).mul(0.18)));
    const streak: N = fade(0.25, 1.0, band).mul(0.75).add(0.35);
    m.colorNode = (uniform(s.emissive.clone().multiplyScalar(1.6)) as N).mul(streak);
    return m;
  }
  const m = toNodeMaterial(src);
  const e: N = materialEmissive;
  if (kind === "gem") {
    // Glow from the tips (the kit darkens crystals toward their roots in COLOR_0), a slow shimmer
    // drifting through the cluster, and now and then a facet's spark.
    const vc: N = vertexColor().r;
    const tip: N = vc.mul(vc).mul(0.8).add(0.12);
    const shimmer: N = sin(t.mul(1.3).add(wave())).mul(0.12).add(0.94);
    // (A glint comes and goes with the facet's facing, so a whole facet flashes, as if catching the light.)
    const spark: N = max(sin(t.mul(1.9).add(normalWorld.dot(vec3(5.3, 3.1, 4.4)))), 0).pow(40).mul(1.1);
    m.emissiveNode = e.mul(tip.mul(shimmer).add(spark));
  } else if (kind === "soft") {
    m.emissiveNode = e.mul(sin(t.mul(0.9).add(wave(0.7))).mul(0.18).add(0.9));
  } else if (kind === "bead") {
    const p: N = positionWorld;
    m.emissiveNode = e.mul(sin(t.mul(2.1).add(p.y.mul(3.1)).add(p.x.mul(7.3)).add(p.z.mul(5.7))).mul(0.4).add(0.85));
  } else if (kind === "fire") {
    // Flicker, and the flames lick: each sways and stretches by its height over the fire's base.
    const p: N = positionWorld;
    m.emissiveNode = e.mul(sin(t.mul(13).add(p.y.mul(6))).mul(0.14).add(sin(t.mul(7.3).add(p.x.mul(9))).mul(0.1)).add(0.95));
    const base: N = attribute("glowBase", "float");
    const h: N = max(positionLocal.y.sub(base), 0);
    const lick: N = vec3(sin(t.mul(5.1).add(h.mul(5))).mul(0.06), sin(t.mul(9.7)).mul(0.07).add(cos(t.mul(4.3)).mul(0.05)), cos(t.mul(4.4).add(h.mul(4))).mul(0.05)).mul(h);
    m.positionNode = positionLocal.add(lick);
  } else if (kind === "lamp") {
    m.emissiveNode = e.mul(sin(t.mul(7.1).add(wave(2))).mul(0.06).add(sin(t.mul(13.7)).mul(0.04)).add(0.96));
  }
  return m;
}

const cache = new Map<Material, Material>();

/** The caverns' own kits (other worlds' kits keep their materials as they are). */
const OURS = new Set(["crystal", "caverns"]);

/** The live stand-in for a kit material (the same one for every use of it), or the material itself if it doesn't glow. */
export function livenMaterial(src: Material): Material {
  const kind = KIND[src.name];
  if (!kind || !OURS.has(src.userData.kit as string)) return src;
  let m = cache.get(src);
  if (!m) cache.set(src, (m = glowOf(kind, src)));
  return m;
}

/** This kit material has a live stand-in. */
export function glowsLive(src: Material): boolean {
  return !!KIND[src.name] && OURS.has(src.userData.kit as string);
}

/** A fresh live material of its own (for gems that also move: they get their own position node). */
export function freshGlow(src: Material): MeshStandardNodeMaterial {
  const kind = KIND[src.name];
  const m = kind && kind !== "flow" ? glowOf(kind, src) : toNodeMaterial(src);
  return m as MeshStandardNodeMaterial;
}

/** The parts that only glow (a campfire's flames, a window's glass) cast no shadows. */
export function glowsOnly(o: Object3D) {
  o.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
}

const at = new Vector3();
/**
 * Merge a group of cavern props into a few meshes (they never move), their glowing materials
 * made live. Each vertex knows its part's base height (the flames lick from there).
 */
export function livenMerge(root: Object3D) {
  root.updateMatrixWorld(true);
  const baseOf = (m: Mesh) => {
    for (let p: Object3D | null = m; p; p = p.parent) if (p.userData.glowBase !== undefined) return p.userData.glowBase as number;
    return m.getWorldPosition(at).y;
  };
  return mergeStatic(root, { perVertex: { glowBase: baseOf }, material: livenMaterial });
}
