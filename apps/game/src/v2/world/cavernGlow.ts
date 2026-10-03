import { AdditiveBlending, BufferAttribute, MeshBasicNodeMaterial, MeshStandardMaterial, MeshStandardNodeMaterial, Vector3, type Material, type Mesh, type Object3D } from "three/webgpu";
import { attribute, cos, fract, max, normalWorld, positionLocal, positionWorld, sin, uniform, vec3, vertexColor } from "three/tsl";
import { mergeStatic } from "../gfx/mergeStatic";
import { fade } from "../gfx/tslUtil";
import { settings } from "../ui/settings";
import { livenKitMaterial } from "./kitLife";

/**
 * The Crystal Caverns' kits (crystal.glb, caverns.glb), alive and cheap. When a kit loads, each of
 * its materials' colours moves into the parts' vertex colours, and the parts share a handful of
 * materials by kind, so a whole island of props draws in a few batches:
 *
 * - felt, wood, stone and metal: kitLife's `vfelt` (the same as the other worlds' felt);
 * - gems: glow from their tips, shimmer in slow waves, and now and then a facet catches the light;
 * - soft glows (glowing moss, mushroom gills, bulbs, pools, veins): breathe;
 * - glow-worm beads twinkle; lamps and windows waver; flames flicker and lick; the fall of light
 *   streams down.
 *
 * COLOR_0 then holds the material's colour × the kit's baked shading; its alpha holds how strongly
 * the vertex glows (a gem: its tip-to-root shading). The game's own mechanics (prisms, crystal
 * doors, receivers, runes) keep their materials: their glow is driven by the links. One clock
 * runs it all, and it stops while motion is reduced.
 */

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What everything that glows, flows or flies in the caverns runs on (seconds). */
export const cavernClock = uniform(0);

/** Each frame: the clock moves on (it stays where it is while the player wants things still). */
export function tickCaverns(t: number) {
  if (!settings().access.reduceMotion) cavernClock.value = t;
}

type Kind = "felt" | "gem" | "soft" | "bead" | "fire" | "flow" | "lamp";
/** The kits' materials by kind (anything not listed keeps its own material). */
const KIND: Record<string, Kind> = {
  rock: "felt", slate: "felt", wood: "felt", wood_honey: "felt", wood_dark: "felt", bark: "felt", rope: "felt", ash: "felt",
  felt_violet: "felt", felt_gold: "felt", felt_leaf: "felt", felt_rose: "felt", felt_sky: "felt", felt_cream: "felt", felt_shade: "felt",
  stem_cream: "felt", mushroom_stem: "felt", geode_rim: "felt", bat_felt: "felt", iron: "felt", copper: "felt", brass: "felt", gold_ore: "felt",
  amethyst: "gem", aquamarine: "gem", rose_quartz: "gem", citrine: "gem", crystal_pink: "gem", crystal_teal: "gem", crystal_violet: "gem",
  geode_aqua: "soft", geode_violet: "soft", geode_inner: "soft", bulb_aqua: "soft", bulb_rose: "soft", gills_gold: "soft",
  mushroom_gills: "soft", mushroom_cap: "soft", cap_magenta: "soft", moss: "soft", moss_pink: "soft", moss_green: "soft",
  glow_pink: "soft", fern_green: "soft", plant: "soft", vein_glow: "soft", pool_glow: "soft",
  thread_glow: "bead", thread_silk: "bead",
  fire_glow: "fire", ember: "fire",
  light_flow: "flow",
  window_glow: "lamp", lantern_glow: "lamp",
};

/** How bright the glows are (× the vertex colour × its glow strength). */
const GLOW = 2.2;

/** Kit materials (glTF PBR) as node materials, keeping what the kit set. */
export function toNodeMaterial(src: Material): MeshStandardNodeMaterial {
  const s = src as MeshStandardMaterial;
  const m = new MeshStandardNodeMaterial();
  m.name = s.name;
  m.color.copy(s.color);
  m.roughness = s.roughness;
  m.metalness = s.metalness;
  if (s.emissive) m.emissive.copy(s.emissive);
  m.emissiveIntensity = s.emissiveIntensity ?? 1;
  m.vertexColors = s.vertexColors;
  m.side = s.side;
  return m;
}

/** A wave that drifts through a cluster (world position → phase). */
const wave = (k = 1): N => positionWorld.dot(vec3(0.9, 0.6, 1.3).mul(k));

/** The shared material of a kind (made once). */
const shared = new Map<Kind, Material>();
function kindMaterial(kind: Kind): Material {
  let m = shared.get(kind);
  if (!m) shared.set(kind, (m = makeKind(kind)));
  return m;
}

function makeKind(kind: Kind): Material {
  const t: N = cavernClock;
  const vc: N = vertexColor();
  if (kind === "felt") {
    const felt = new MeshStandardMaterial({ name: "vfelt", color: 0xffffff, roughness: 0.9 });
    return livenKitMaterial(felt)!;
  }
  if (kind === "flow") {
    // Streaks of light pouring down: bright bands slide down the sheet, a little ragged across it.
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    m.name = "cavern_flow";
    const p: N = positionWorld;
    const band: N = fract(p.y.mul(1.1).add(t.mul(1.4)).add(sin(p.x.mul(6.3).add(p.z.mul(4.1))).mul(0.18)));
    const streak: N = fade(0.25, 1.0, band).mul(0.75).add(0.35);
    m.colorNode = vc.rgb.mul(vc.a).mul(1.6).mul(streak);
    return m;
  }
  const m = new MeshStandardNodeMaterial({ roughness: kind === "gem" ? 0.25 : 0.6 });
  m.name = `cavern_${kind}`;
  m.vertexColors = true;
  const glow: N = vc.rgb.mul(GLOW);
  if (kind === "gem") {
    // Glow from the tips (alpha: the kit's root-to-tip shading), a slow shimmer drifting through the
    // cluster, and now and then a glint: it comes and goes with a facet's facing, so a whole facet
    // flashes, as if catching the light.
    const tip: N = vc.a.mul(0.8).add(0.12).mul(0.45);
    const shimmer: N = sin(t.mul(1.3).add(wave())).mul(0.12).add(0.94);
    const spark: N = max(sin(t.mul(1.9).add(normalWorld.dot(vec3(5.3, 3.1, 4.4)))), 0).pow(40).mul(0.5);
    m.emissiveNode = glow.mul(tip.mul(shimmer).add(spark));
  } else if (kind === "soft") {
    m.emissiveNode = glow.mul(vc.a).mul(sin(t.mul(0.9).add(wave(0.7))).mul(0.18).add(0.9));
  } else if (kind === "bead") {
    const p: N = positionWorld;
    m.emissiveNode = glow.mul(vc.a).mul(sin(t.mul(2.1).add(p.y.mul(3.1)).add(p.x.mul(7.3)).add(p.z.mul(5.7))).mul(0.4).add(0.85));
  } else if (kind === "fire") {
    // Flicker, and the flames lick: each sways and stretches by its height over the fire's base.
    const p: N = positionWorld;
    m.emissiveNode = glow.mul(vc.a).mul(sin(t.mul(13).add(p.y.mul(6))).mul(0.14).add(sin(t.mul(7.3).add(p.x.mul(9))).mul(0.1)).add(0.95));
    const base: N = attribute("glowBase", "float");
    const h: N = max(positionLocal.y.sub(base), 0);
    const lick: N = vec3(sin(t.mul(5.1).add(h.mul(5))).mul(0.06), sin(t.mul(9.7)).mul(0.07).add(cos(t.mul(4.3)).mul(0.05)), cos(t.mul(4.4).add(h.mul(4))).mul(0.05)).mul(h);
    m.positionNode = positionLocal.add(lick);
  } else if (kind === "lamp") {
    m.emissiveNode = glow.mul(vc.a).mul(sin(t.mul(7.1).add(wave(2))).mul(0.06).add(sin(t.mul(13.7)).mul(0.04)).add(0.96));
  }
  return m;
}

const lum = (r: number, g: number, b: number) => Math.max(r, g, b);

/**
 * A caverns kit mesh, made over (once, as the kit loads): its material's colour baked into its
 * vertex colours, and the shared material of its kind put on. Returns false if it keeps its own.
 */
export function bakeCavernMesh(mesh: Mesh): boolean {
  const src = mesh.material as MeshStandardMaterial;
  if (Array.isArray(mesh.material) || !src) return false;
  const kind = KIND[src.name];
  if (!kind) return false;
  const g = mesh.geometry;
  const col = g.getAttribute("color");
  const n = g.getAttribute("position").count;
  const base = src.color;
  const e = src.emissive ?? { r: 0, g: 0, b: 0 };
  // How strongly it glows, against its colour (the kit gives each glow its own strength).
  const ratio = kind === "felt" ? 1 : Math.min(1.6, lum(e.r, e.g, e.b) / Math.max(1e-3, lum(base.r, base.g, base.b)));
  // The light's colour for the glows that are mostly light (flames, lamps, the fall of light).
  const tone = kind === "fire" || kind === "lamp" || kind === "flow" ? e : base;
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const shade = col ? col.getX(i) : 1;
    const r = col ? col.getX(i) : 1, gg = col ? col.getY(i) : 1, b = col ? col.getZ(i) : 1;
    const toneK = kind === "fire" || kind === "lamp" || kind === "flow" ? 1 / Math.max(1e-3, lum(e.r, e.g, e.b)) : 1;
    out[i * 4] = tone.r * toneK * r;
    out[i * 4 + 1] = tone.g * toneK * gg;
    out[i * 4 + 2] = tone.b * toneK * b;
    out[i * 4 + 3] = kind === "gem" ? shade : kind === "felt" ? 1 : kind === "fire" || kind === "lamp" || kind === "flow" ? 1 : ratio;
  }
  g.setAttribute("color", new BufferAttribute(out, 4));
  mesh.material = kindMaterial(kind);
  return true;
}

/** This material is one of the caverns' shared ones. */
export function isCavernMaterial(m: Material): boolean {
  return [...shared.values()].includes(m);
}

/** A fresh live material of its own, like `src` (for things that also move: they get their own position node). */
export function freshGlow(src: Material): MeshStandardNodeMaterial {
  return ((src as { isNodeMaterial?: boolean }).isNodeMaterial ? src.clone() : toNodeMaterial(src)) as MeshStandardNodeMaterial;
}

/** The parts that only glow (a campfire's flames, a window's glass) cast no shadows. */
export function glowsOnly(o: Object3D) {
  o.traverse((c) => ((c as Mesh).isMesh ? ((c as Mesh).castShadow = false) : null));
}

const at = new Vector3();
/**
 * Merge a group of cavern props into a few meshes (they never move). Each vertex knows its part's
 * base height (the flames lick from there).
 */
export function livenMerge(root: Object3D) {
  root.updateMatrixWorld(true);
  const baseOf = (m: Mesh) => m.getWorldPosition(at).y;
  // (every batch is rebuilt, even a single mesh, so that every vertex has its base)
  return mergeStatic(root, { perVertex: { glowBase: baseOf }, material: (m) => m });
}
