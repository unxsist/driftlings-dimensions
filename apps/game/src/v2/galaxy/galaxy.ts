import "./galaxy.css";
import {
  AdditiveBlending, Box3, Color, BackSide, BufferGeometry, CatmullRomCurve3, CircleGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Group, HemisphereLight, MathUtils, Mesh,
  MeshBasicNodeMaterial, MeshStandardNodeMaterial, PerspectiveCamera, PlaneGeometry, Points, PointsNodeMaterial, Raycaster, Scene, SphereGeometry, Sprite, SpriteNodeMaterial, TorusGeometry, TubeGeometry, Vector2, Vector3, type Material, type Object3D,
} from "three/webgpu";
import {
  atan, attribute, color, uniform, float, floor, fract, length, mix, mx_fractal_noise_float, mx_noise_float, normalize, normalLocal, normalView, positionLocal, positionWorld, sin, smoothstep, uv, vec2, vec3,
} from "three/tsl";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { createRenderer } from "../gfx/renderer";
import { fade } from "../gfx/tslUtil";
import { buildPipeline, look } from "../gfx/pipeline";
import { bindSettings } from "../ui/applySettings";
import { discButton, hungLantern, loadFonts, rig } from "../ui/kit";
import { num, onLocale, t } from "../i18n";
import { startTelemetry } from "../net/telemetry";
import { shrineBoard } from "./shrineBoard";
import { offerLesson, offersLesson } from "./lessonOffer";
import { worldName } from "../play/texts";
import { openSettings } from "../ui/settingsPanel";
import { onSettings, settings } from "../ui/settings";
import { bestOf, hasSeen, markSeen, unlocked } from "../ui/progress";
import { levelNames, levelText, levelTitle } from "../path/levelWorld";
import { parseSpec } from "@driftlings/levels3";
import { loadKit, partNow } from "../world/kits";
import { DriftlingParade } from "../actors/driftlings";
import { mergeStatic } from "../gfx/mergeStatic";
import { loading } from "../ui/loading";
import { loadModel, preload } from "../gfx/assets";
import { LOOK as L, aura, clock, cloudSea, motes, skyDome, stars, waterfall } from "./atmosphere";
import { FlightWisps, galaxyClouds, layClouds, type CloudIsle } from "./clouds";
import { galaxyLife, type LifeSpots } from "./life";
import { driftDay, shaftTops, sunShafts } from "./light";
import { CRITTER_KIT } from "../world/critters/kit";
import { tickLife } from "../world/kitLife";
import { tickCaverns } from "../world/cavernGlow";
import { audio, initAudio } from "../audio";
import { TwoFinger } from "../gfx/twoFinger";
import { FAR_ISLES } from "../world/backdrop";
import { addNeighbours } from "./neighbours";
import { GalaxyTags, TAG_LIFT, type Isle, type TagTie } from "./tags";
import { frameShot, orbitTo, type Rect, type Sight, type Sky } from "./frame";
import { cinemaShot, installCinema, shotLook } from "../cinema/cinema";

/**
 * The galaxy: five worlds as clusters of floating islands above a pastel cloud sea, each
 * level a lantern shrine joined to the next by a glowing golden thread — and far off, a dusk-lit
 * castle turning in a violet vortex. Drag to look round, scroll to zoom, click a world to fly
 * there, click a lit shrine to play.
 */
loadFonts();
startTelemetry("galaxy");
const load = loading({ gpu: 1, models: 4, world: 2, shaders: 2 });
preload(["/assets/galaxy.glb", "/assets/meadow.glb", "/assets/crystal.glb", "/assets/cloud.glb", "/assets/mushroom.glb", "/assets/cove.glb", "/assets/driftling.glb", "/assets/outfits.glb", "/assets/outfits_cove.glb", FAR_ISLES, CRITTER_KIT]);
const stopModels = load.models("models");
const canvas = document.getElementById("c") as HTMLCanvasElement;
load.begin("gpu");
const { renderer } = await createRenderer(canvas);
load.end("gpu");
const scene = new Scene();
const camera = new PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 3000);

// ─── Sky, light, cloud sea (colours: LOOK in ./atmosphere) ──────────────────
const lowFx = settings().graphics.preset === "low";
/** Whether a part of the scene is on (?clouds=0, ?shafts=0 and ?life=0 leave them out, to compare). */
const shown = (part: "clouds" | "shafts" | "life") => new URLSearchParams(location.search).get(part) !== "0";
scene.add(skyDome(L));
for (const s of stars(L, lowFx ? 350 : 700)) scene.add(s);
const hemi = new HemisphereLight(L.hemi[0], L.hemi[1], L.hemi[2]);
scene.add(hemi);
const sun = new DirectionalLight(L.sun[0], L.sun[1]);
sun.position.set(-40, 60, 30);
scene.add(sun);
scene.add(cloudSea(L));

// ─── The kit (Blender: tools/blender/props_galaxy.py) ───────────────────────
const kit = await loadModel("/assets/galaxy.glb");
const part = (name: string) => {
  const o = kit.scene.getObjectByName(name);
  if (!o) throw new Error(`galaxy.glb has no ${name}`);
  return o;
};

interface Palette { top: string; rock: string; accent: string; glow: string }
/** How the islands bob, each on its own phase (in JS for loose parts, in the shader for merged). */
const ISLE_BOB = { speed: 0.55, height: 0.22 };
const PALETTE: Record<string, Palette> = {
  meadow: { top: "#6cc040", rock: "#d8a070", accent: "#f3c35a", glow: "#ffd27a" },
  crystal: { top: "#6a5ad8", rock: "#43338a", accent: "#3fc7c9", glow: "#d8559e" },
  cloud: { top: "#fff4ec", rock: "#e8b890", accent: "#a88fe0", glow: "#f6bd96" },
  mushroom: { top: "#3f6b62", rock: "#2a2f5c", accent: "#d44fc6", glow: "#34e0cf" },
  // Coral Cove: honey sand over coral-rose rock, turquoise lagoons, lantern gold.
  cove: { top: "#f2d39a", rock: "#d4806c", accent: "#3ecfc6", glow: "#ffc04a" },
};
function isleMaterial(p: Palette) {
  const m = new MeshStandardNodeMaterial({ roughness: 0.95 });
  const c = attribute("color", "vec4");
  const strata = sin(positionLocal.y.mul(5)).mul(0.06).add(1);
  m.colorNode = mix(tint(p.rock).mul(strata), tint(p.top), c.w).mul(c.xyz.mul(0.6).add(0.4));
  return m;
}
/**
 * A colour as a uniform, not a constant: materials that differ only in colour (or phase, or
 * strength) then compile to one shader, not one each — the galaxy has hundreds of them.
 */
const tint = (hex: string) => uniform(new Color(hex));
/** A plain lit colour (one material per colour, shared, so islands' parts can merge). */
const flats = new Map<string, MeshStandardNodeMaterial>();
const flat = (hex: string, emissive?: string, k = 1) => {
  const key = `${hex}|${emissive ?? ""}|${k}`;
  let m = flats.get(key);
  if (!m) {
    m = new MeshStandardNodeMaterial({ roughness: 0.8 });
    m.colorNode = tint(hex);
    if (emissive) m.emissiveNode = tint(emissive).mul(uniform(k));
    flats.set(key, m);
  }
  return m;
};
type Mat = MeshStandardNodeMaterial | MeshBasicNodeMaterial;
/** A copy of a kit part with our own material (parts with two materials — a roof, a crown —
 * arrive as a group of meshes: `byName` picks each one's material by its Blender name). */
function place(src: Object3D, mat: Mat, at: Vector3, s = 1, yaw = 0, byName: Record<string, Mat> = {}): Object3D {
  const o = src.clone();
  o.traverse((c) => {
    const m = c as Mesh;
    if (m.isMesh) m.material = byName[(m.material as { name: string }).name] ?? mat;
  });
  o.position.copy(at);
  o.scale.setScalar(s);
  o.rotation.set(0, yaw, 0);
  return o;
}

// ─── Worlds ─────────────────────────────────────────────────────────────────
type Shrine = { world: string; slot: number; level: string | null; pos: Vector3; light: Mesh; hit: Mesh; lit: boolean };
interface World {
  id: string; centre: Vector3; group: Group; shrines: Shrine[]; open: boolean; isles: { g: Group; y: number; ph: number }[]; home?: { at: Vector3; size: number; isle: Object3D };
  /** Each island's outline in the galaxy (its box's corners: rock, roots and everything on it), for framing the camera and keeping tags off it. */
  outline: Vector3[][];
  /** Each island as the clouds see it (where its rock is: they gather round its foot). */
  rocks: CloudIsle[];
}
const worlds: World[] = [];
const shrines: Shrine[] = [];
const campaign = levelNames();
/** The campaign's levels grouped by world, in order (a world's first level is always open). */
const byWorld = new Map<string, string[]>();
for (const n of campaign) {
  const wid = parseSpec(levelText(n)).world;
  byWorld.set(wid, [...(byWorld.get(wid) ?? []), n]);
}
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Which kit parts dress each world's islands, and how big (the galaxy is small-scale). */
const DRESS: Record<string, { names: string[]; scale: number }> = {
  meadow: { names: ["windmill_body", "boulder_b", "beehive_skep", "sheep", "lantern_post", "cottage"], scale: 0.75 },
  crystal: { names: ["crystal_giant", "crystal_cluster_b", "crystal_cluster_a", "stalagmite_b", "geode"], scale: 0.8 },
  cloud: { names: ["arch", "pillar", "sail", "pillar_broken_a", "banner"], scale: 0.62 },
  mushroom: { names: ["giant_mushroom_a", "mushroom_house_a", "giant_mushroom_b", "mushroom_house_c", "lantern_string", "mushroom_house_b"], scale: 0.6 },
  cove: { names: ["palm_a", "lighthouse", "palm_b", "beach_hut", "palm_short", "beach_hut_b", "tiki_lantern"], scale: 0.5 },
};
const worldKits = new Map<string, Map<string, Object3D>>();
const spinners: Object3D[] = [];
const waterfalls: Mesh[] = [];
/** Where the chimneys smoke and the crystals glint (galaxy/life.ts). */
const lifeSpots: LifeSpots = { chimneys: [], glints: [] };
const UP = new Vector3(0, 1, 0);
/** Where each waterfall thins out into spray. */
const sprays: { x: number; y: number; z: number; w: number }[] = [];
load.begin("world", t("load.galaxy"));
const kitList = ["meadow", "crystal", "cloud", "mushroom", "cove"] as const;
(await Promise.all(kitList.map((id) => loadKit(id)))).forEach((k, i) => worldKits.set(kitList[i]!, k));

/** The galaxy camera's resting angle (islands are laid out so none overlap from here). */
const SLANT = { yaw: 0.25, pitch: 0.42 };

function buildWorld(id: string, centre: Vector3, seed: number): World {
  const p = PALETTE[id]!, r = rng(seed);
  const group = new Group();
  group.position.copy(centre);
  scene.add(group);
  const iMat = isleMaterial(p);
  const rootMat = flat("#6b4a2e");
  // A big home island and smaller ones round it, at different heights: one per level (at least
  // eight, so a world still looks full while its levels are being made).
  const own = byWorld.get(id) ?? [];
  const count = Math.max(8, own.length);
  const spots: Vector3[] = [];
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2 + r() * 0.4;
    const d = k === 0 ? 0 : 10.5 + r() * 5 + (count > 8 ? (k % 2) * 2.5 : 0);
    spots.push(new Vector3(Math.cos(a) * d, (r() - 0.5) * 4 + (k === 0 ? 0 : 1), Math.sin(a) * d * 0.8));
  }
  // Nudge islands apart until none overlap on screen. The galaxy camera looks down at a slant from
  // one side (SLANT), so islands overlap when they're close across the screen (u)
  // and up it (v: height, plus depth foreshortened). Gaps are measured there, and each push goes
  // back into the world sideways or in depth. The home island needs more room.
  const cy = Math.cos(SLANT.yaw), sy = Math.sin(SLANT.yaw), cp = Math.cos(SLANT.pitch), sp = Math.sin(SLANT.pitch);
  const onScreen = (s: Vector3) => ({ u: s.x * cy - s.z * sy, v: s.y * cp - (s.x * sy + s.z * cy) * sp });
  const shift = (s: Vector3, du: number, dv: number) => {
    const deep = -dv / sp; // a move in depth that shifts the island dv up the screen
    s.x += du * cy + deep * sy;
    s.z += -du * sy + deep * cy;
  };
  for (let pass = 0; pass < 40; pass++) {
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const gap = i === 0 ? 8.5 : 6;
        const a = onScreen(spots[i]!), b = onScreen(spots[j]!);
        const du = b.u - a.u, dv = (b.v - a.v) / 0.7; // islands (and their roots) are taller than wide
        const dist = Math.hypot(du, dv);
        if (dist >= gap) continue;
        const push = (gap - dist) / 2 / Math.max(dist, 0.01);
        if (i === 0) shift(spots[j]!, du * push * 2, dv * 0.7 * push * 2);
        else {
          shift(spots[i]!, -du * push, -dv * 0.7 * push);
          shift(spots[j]!, du * push, dv * 0.7 * push);
        }
      }
    }
  }
  const dust: { s: Vector3; size: number }[] = [];
  const w: World = { id, centre, group, shrines: [], open: own.length > 0, isles: [], outline: [], rocks: [] };
  spots.forEach((s, k) => {
    // Each island on its own group, so it can bob on its own swell.
    const isle = new Group();
    group.add(isle);
    w.isles.push({ g: isle, y: 0, ph: r() * 10 });
    const v = k % 3;
    const size = k === 0 ? 1.7 : 0.75 + r() * 0.3;
    const isleMesh = place(part(`isle_${v}`), iMat, s, size, r() * 6);
    isle.add(isleMesh);
    if (k === 0) w.home = { at: s.clone().setY(s.y + 0.2 * size), size, isle: isleMesh };
    isle.add(place(part(`roots_${v}`), rootMat, s, size, 0));
    // Dressing per world: the worlds' own Blender kits (the simple galaxy props if a kit isn't there).
    const top = s.clone().setY(s.y + 0.2 * size);
    // Glittering dust trickling off the island's roots (one particle system per world, below).
    for (let j = 0; j < (k === 0 ? 14 : 6); j++) dust.push({ s, size });
    // Water pouring off a few meadow and cloud islands.
    if ((id === "meadow" || id === "cloud" || id === "cove") && (k === 0 || k === 3 || k === 6)) {
      const lip = s.clone().add(new Vector3(0.4 * size, 0.05 * size, 1.55 * size));
      const fall = waterfall(lip, 7 + r() * 3, 0.4 * size + 0.25, id === "meadow" ? "#8fe0ff" : id === "cove" ? "#7ff0e4" : "#e8f4ff");
      fall.userData.dynamic = true; // turns to face the camera
      isle.add(fall);
      waterfalls.push(fall);
      // Where it thins out, spray (galaxy/clouds.ts).
      const h = (fall.geometry as PlaneGeometry).parameters.height;
      sprays.push({ x: centre.x + lip.x, y: centre.y + lip.y - h * 0.55, z: centre.z + lip.z, w: 0.4 * size + 0.25 });
    }
    const kitParts = DRESS[id]!;
    for (let j = 0; j < (k === 0 ? 5 : 2); j++) {
      const a = r() * Math.PI * 2, d = (0.8 + r() * 1.6) * size;
      const at = top.clone().add(new Vector3(Math.cos(a) * d, 0, Math.sin(a) * d));
      const kitName = kitParts.names[(k + j) % kitParts.names.length]!;
      const fromKit = partNow(worldKits.get(id), kitName);
      if (fromKit) {
        fromKit.position.copy(at);
        fromKit.rotation.y = r() * 6;
        fromKit.scale.setScalar(kitParts.scale * (0.8 + r() * 0.4));
        if (kitName === "windmill_body") {
          // Sails on the hub, turning.
          const hub = worldKits.get(id)?.get("windmill_hub");
          const blades = partNow(worldKits.get(id), "windmill_blades");
          if (blades) {
            blades.position.copy(hub?.position ?? new Vector3(0, 3.36, 1.06));
            fromKit.add(blades);
            blades.userData.dynamic = true;
            spinners.push(blades);
          }
        }
        isle.add(fromKit);
        // A house's windows glow (a part of their own, placed with the house): mushroom cottages,
        // beach huts, the lighthouse's lamp, the Meadow's cottages.
        const win = kitName.startsWith("mushroom_house_") || kitName.startsWith("beach_hut") || kitName === "lighthouse" || kitName === "cottage" ? partNow(worldKits.get(id), kitName + "_window") : null;
        // Smoke from a cottage's chimney; glints on the crystals (galaxy/life.ts).
        const hub = kitName === "cottage" ? worldKits.get(id)?.get("cottage_hub") : null;
        if (hub) lifeSpots.chimneys.push({ world: id, at: hub.position.clone().multiplyScalar(fromKit.scale.x).applyAxisAngle(UP, fromKit.rotation.y).add(fromKit.position) });
        if (kitName.startsWith("crystal_")) {
          fromKit.updateMatrixWorld(true);
          const b = new Box3().setFromObject(fromKit);
          lifeSpots.glints.push({ world: id, at: b.getCenter(new Vector3()).setY(b.min.y + (b.max.y - b.min.y) * 0.7), r: Math.max(0.4, (b.max.y - b.min.y) * 0.45) });
        }
        if (win) {
          win.position.copy(fromKit.position);
          win.rotation.copy(fromKit.rotation);
          win.scale.copy(fromKit.scale);
          isle.add(win);
        }
        continue;
      }
      if (id === "meadow") isle.add(place(part("puff_tree"), flat("#8fbf5a"), at, 0.8 + r() * 0.5, r() * 6, { bark: flat("#7a5436") }));
      if (id === "crystal") isle.add(place(part("crystal"), flat(j % 2 ? p.accent : p.glow, j % 2 ? p.accent : p.glow, 0.9), at, 0.6 + r() * 0.6, r() * 6));
      if (id === "mushroom") {
        const cap = j % 2 ? p.accent : p.glow;
        const stem = place(part("mush_stem"), flat("#e9dccb", "#8fd6ff", 0.08), at, 0.6 + r() * 0.7, 0) as Mesh;
        stem.add(place(part("mush_cap"), flat(cap, cap, 0.9), new Vector3(), 1));
        isle.add(stem);
      }
      if (id === "cloud" && j === 0) isle.add(place(part(k === 0 ? "temple" : "spire"), flat("#f3eee6"), at, k === 0 ? 1.3 : 0.5 + r() * 0.3, r() * 6));
    }
    // Coral Cove's islands each cradle a little turquoise lagoon.
    if (id === "cove" && k % 3 !== 2) isle.add(lagoon(top.clone().add(new Vector3(-0.5 * size, 0.09 * size, 0.3 * size)), (k === 0 ? 0.85 : 0.55) * size));
    // Crystal shards hover over the Crystal islands (as round the caverns in play).
    if (id === "crystal") {
      for (let j = 0; j < (k === 0 ? 2 : 1); j++) {
        const shard = partNow(worldKits.get(id), j % 2 ? "floating_shard_b" : "floating_shard_a");
        if (!shard) break;
        const a = r() * Math.PI * 2, d = (1.1 + r() * 0.6) * size;
        shard.position.copy(top).add(new Vector3(Math.cos(a) * d, 2.2 + r() * 1.6, Math.sin(a) * d));
        shard.rotation.y = r() * 6;
        shard.scale.setScalar(0.45 + r() * 0.2);
        isle.add(shard);
      }
    }
    if (k === 0 && id === "cloud") {
      // The star spire, crowned with a halo.
      const at = top.clone().add(new Vector3(0, 0, 0));
      isle.add(place(part("spire"), flat("#f6f1e8", "#a88fe0", 0.15), at.clone().add(new Vector3(2.2, 0, 0)), 1.6));
    }
    // The level's shrine on the island's top.
    const sh = top.clone().add(new Vector3(k === 0 ? 1.4 : 0, 0, 0));
    const levelName = own[k] ?? null;
    const lit = !!levelName && unlocked(own, levelName);
    const shrineMesh = place(part("shrine"), flat(lit ? "#d8cdb9" : "#a39d92"), sh, 1.2, 0, { roof: flat(lit ? "#8a5a3c" : "#6d6470") });
    isle.add(shrineMesh);
    const lm = new MeshBasicNodeMaterial();
    // A lit lantern breathes (slowly, each on its own beat; still for reduced motion).
    const breath = sin(clock.mul(1.15).add(uniform(k * 1.7)));
    lm.colorNode = lit ? tint(p.glow).mul(breath.mul(0.25).add(1.6)) : tint("#5b5566");
    const light = place(part("shrine_light"), lm, sh, 1.2) as Mesh;
    isle.add(light);
    if (lit) {
      // A warm glow round a lit lantern, breathing with it, and now and then a soft ring of light
      // swelling out from it; a golden ring round the one to play next. (After the clouds: they
      // glow through mist.)
      const gm = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
      const d = length(uv().sub(0.5)).mul(2);
      const rr = fract(clock.mul(0.19).add(uniform(k * 0.37)));
      const ripple = fade(0.07, 0.0, d.sub(rr.mul(0.8).add(0.18)).abs()).mul(float(1).sub(rr).pow(1.5)).mul(0.4);
      gm.colorNode = fade(0.8, 0, d).pow(2.2).mul(breath.mul(0.15).add(1.05)).add(ripple).mul(tint(p.glow));
      const glow = new Sprite(gm);
      glow.position.copy(sh).setY(sh.y + 1.65);
      glow.scale.setScalar(4);
      glow.renderOrder = 5;
      isle.add(glow);
      const best = levelName ? bestOf(levelName) : null;
      if (!best?.stars) {
        const rm = new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthWrite: false });
        rm.colorNode = color("#ffd27a").mul(sin(clock.mul(3)).mul(0.3).add(1.2));
        const ring = new Mesh(new TorusGeometry(1.5, 0.07, 6, 48), rm);
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(sh).setY(sh.y + 0.1);
        ring.renderOrder = 5;
        isle.add(ring);
      }
    }
    const hit = new Mesh(new SphereGeometry(1.4, 8, 6), new MeshBasicNodeMaterial({ visible: false }));
    hit.position.copy(sh).setY(sh.y + 1);
    isle.add(hit);
    const s2: Shrine = { world: id, slot: k, level: levelName, pos: sh.clone().add(centre).setY(sh.y + centre.y + 1.3), light, hit, lit };
    hit.userData.shrine = s2;
    w.shrines.push(s2);
    shrines.push(s2);
    // The island's outline: all of it but the water pouring off (that fades into the haze).
    group.updateMatrixWorld(true);
    const box = new Box3();
    for (const c of isle.children) if (!waterfalls.includes(c as Mesh)) box.expandByObject(c);
    w.outline.push(corners(box));
    const rock = new Box3().setFromObject(isleMesh);
    w.rocks.push({ x: (rock.min.x + rock.max.x) / 2, z: (rock.min.z + rock.max.z) / 2, half: Math.max(rock.max.x - rock.min.x, rock.max.z - rock.min.z) / 2, top: top.y + centre.y, bottom: box.min.y });
  });
  // Golden threads from each shrine to the next.
  for (let k = 0; k + 1 < w.shrines.length; k++) {
    const a = w.shrines[k]!.pos.clone().sub(centre), b = w.shrines[k + 1]!.pos.clone().sub(centre);
    const lit = w.shrines[k + 1]!.lit;
    group.add(thread(a.setY(a.y + 0.6), b.setY(b.y + 0.6), lit ? "#ffd27a" : "#b9b0d6", lit ? 1.3 : 0.55, 2.5, lit ? 0.11 : 0.07));
  }
  // Every island's still parts (rock, roots, props, shrines) merged into one mesh per material
  // for the whole world; each vertex knows its island's phase and bobs with it in the shader,
  // in step with what stays separate (lights, glows, waterfalls, Driftlings), bobbed below.
  const phaseOf = (o: Object3D): number => {
    for (let p: Object3D | null = o; p; p = p.parent) {
      const isle = w.isles.find((i) => i.g === p);
      if (isle) return isle.ph;
    }
    return 0;
  };
  mergeStatic(group, { filter: (m) => w.isles.some((i) => isAncestor(i.g, m)), perVertex: { islePhase: phaseOf }, material: bobbing });
  // The dust off every island's roots, in the world's glow.
  group.add(motes({ count: dust.length, seed: seed * 31, at: (i, rr) => {
    const { s, size } = dust[i]!;
    return [s.x + (rr() - 0.5) * 2.4 * size, s.y - 1.2 * size, s.z + (rr() - 0.5) * 2 * size];
  }, size: [0.12, 0.26], colors: [p.glow, p.accent, "#fff4dc"], motion: "fall", speed: 1.4, amp: 7, alpha: 0.8 }));
  ambience(id, group, p);
  worlds.push(w);
  return w;
}

/** What floats round each world, and the glow it spills on the clouds. */
function ambience(id: string, group: Group, p: Palette) {
  const k = settings().graphics.preset === "low" ? 0.5 : 1;
  const cloudAt = (rx: number, y0: number, y1: number) => (_i: number, r: () => number): [number, number, number] => {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rx;
    return [Math.cos(a) * d, y0 + r() * (y1 - y0), Math.sin(a) * d * 0.8];
  };
  const A = (o: Parameters<typeof motes>[0]) => group.add(motes({ ...o, count: Math.round(o.count * k) }));
  if (id === "meadow") {
    A({ count: 90, at: cloudAt(17, -1, 7), size: [0.22, 0.4], colors: ["#ffd27a", "#fff0a0", "#ffb84a"], motion: "wander", speed: 0.8, amp: 1.2, seed: 41 });
    A({ count: 40, at: cloudAt(16, 0, 6), size: [0.1, 0.18], colors: ["#fffbe8", "#f8ffd0"], motion: "drift", speed: 1, amp: 3, alpha: 0.7, seed: 42 });
  } else if (id === "crystal") {
    A({ count: 110, at: cloudAt(17, -3, 9), size: [0.3, 0.7], colors: [p.accent, p.glow, "#e8fbff"], motion: "sparkle", speed: 1.3, amp: 1, flare: true, seed: 43 });
  } else if (id === "cloud") {
    A({ count: 50, at: cloudAt(18, -1, 9), size: [0.8, 1.8], colors: ["#ffffff", "#f4ecff"], motion: "drift", speed: 0.9, amp: 5, alpha: 0.35, seed: 44 });
    A({ count: 40, at: cloudAt(16, 0, 8), size: [0.2, 0.4], colors: ["#ffe6a8", p.accent], motion: "sparkle", speed: 1, amp: 1, flare: true, seed: 45 });
  } else if (id === "mushroom") {
    A({ count: 140, at: cloudAt(17, -3, 4), size: [0.16, 0.34], colors: [p.accent, p.glow, "#9ffff0"], motion: "rise", speed: 1.2, amp: 9, seed: 46 });
  } else if (id === "cove") {
    // Sea-spray glints over the lagoons, and warm lantern motes drifting off the beaches.
    A({ count: 90, at: cloudAt(17, -1, 5), size: [0.16, 0.32], colors: [p.accent, "#bffff6", "#fff4dc"], motion: "sparkle", speed: 1.1, amp: 1, flare: true, seed: 47 });
    A({ count: 50, at: cloudAt(16, 0, 7), size: [0.2, 0.36], colors: [p.glow, "#ffb08a"], motion: "wander", speed: 0.7, amp: 1.4, seed: 48 });
  }
  const glow = aura(p.glow, 40, id === "mushroom" || id === "crystal" ? 0.35 : 0.2);
  glow.position.set(0, -5, 0);
  glow.renderOrder = 6;
  group.add(glow);
}

/** A box's eight corners. */
const corners = (b: Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));

const isAncestor = (a: Object3D, o: Object3D) => {
  for (let p: Object3D | null = o.parent; p; p = p.parent) if (p === a) return true;
  return false;
};
/** A copy of a material whose vertices bob with their island (attribute `islePhase`, see ISLE_BOB). */
const bobbed = new Map<Material, Material>();
function bobbing(src: Material): Material {
  let m = bobbed.get(src);
  if (m) return m;
  const lib = (renderer as unknown as { library: { fromMaterial(x: Material): Material } }).library;
  const node = ((src as unknown as { isNodeMaterial?: boolean }).isNodeMaterial ? src.clone() : lib.fromMaterial(src)) as MeshStandardNodeMaterial;
  // On top of the kit's own sway, if it has one (lanterns, moss, silk: world/kitLife.ts).
  node.positionNode = ((node.positionNode ?? positionLocal) as typeof positionLocal).add(vec3(0, sin(clock.mul(ISLE_BOB.speed).add(attribute("islePhase", "float"))).mul(ISLE_BOB.height), 0));
  bobbed.set(src, node);
  return node;
}

/** A small turquoise lagoon set into a Coral Cove island's top (one shared material). */
let lagoonMat: MeshStandardNodeMaterial | null = null;
function lagoon(at: Vector3, r: number): Mesh {
  if (!lagoonMat) {
    lagoonMat = new MeshStandardNodeMaterial({ roughness: 0.15 });
    const q = uv().sub(0.5);
    const d = length(q).mul(2);
    // Surf: a ring of foam lapping round the shore, and slow rings of light glinting across the
    // water (on the galaxy's clock: still for reduced motion).
    const ang = atan(q.y, q.x);
    const lap = sin(ang.mul(7).add(clock.mul(0.9))).mul(0.025).add(sin(ang.mul(12).sub(clock.mul(1.3))).mul(0.015));
    const foam = smoothstep(0.8, 0.9, d.add(lap)).mul(sin(clock.mul(1.4).add(ang.mul(3))).mul(0.25).add(0.75));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const glint: any = sin(d.mul(22).sub(clock.mul(1.7))).mul(0.5).add(0.5).pow(6).mul(fade(0.8, 0.3, d)).mul(0.25);
    lagoonMat.colorNode = mix(tint("#1fa6c4"), tint("#7ff0e4"), smoothstep(0.35, 0.95, d));
    lagoonMat.emissiveNode = mix(tint("#1fa6c4").mul(0.45), tint("#fffaf0").mul(0.7), foam).add(tint("#bffff6").mul(glint));
  }
  const m = new Mesh(new CircleGeometry(r, 28), lagoonMat);
  m.rotation.x = -Math.PI / 2;
  m.position.copy(at);
  return m;
}

function thread(a: Vector3, b: Vector3, hex: string, strength: number, lift = 2.5, radius = 0.05) {
  const mid = a.clone().lerp(b, 0.5).add(new Vector3(0, lift + a.distanceTo(b) * 0.08, 0));
  const curve = new CatmullRomCurve3([a, mid, b]);
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
  const len = a.distanceTo(b);
  const flow = sin(uv().x.mul(uniform(len * 2.2)).sub(clock.mul(3))).mul(0.5).add(0.5);
  // Little glows travelling along it toward the next shrine (one every ten units or so; brighter
  // on a lit thread).
  const beads = Math.max(1, Math.round(len / 10));
  // (About three units a second along it.)
  const f = fract(uv().x.mul(uniform(beads)).sub(clock.mul(uniform((3 * beads) / (len * 1.15)))).add(uniform(len * 0.13)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bead: any = fade(0.06, 0.0, f.sub(0.5).abs()).pow(1.5).mul(uniform(strength > 1 ? 3.2 : 0.8));
  m.colorNode = tint(hex).mul(flow.mul(0.9).add(0.5).add(bead)).mul(uniform(strength * 1.4));
  m.opacityNode = uniform(0.75 * strength);
  const mesh = new Mesh(new TubeGeometry(curve, 48, radius, 6, false), m);
  // After the clouds (they glow through mist).
  mesh.renderOrder = 5;
  return mesh;
}

const meadow = buildWorld("meadow", new Vector3(-16, 0, 10), 7);
const crystal = buildWorld("crystal", new Vector3(-30, 6, -22), 11);
const cloud = buildWorld("cloud", new Vector3(4, 14, -40), 17);
const mushroom = buildWorld("mushroom", new Vector3(28, 3, -8), 23);
const cove = buildWorld("cove", new Vector3(30, -4, 28), 29);
// Scenery by the worlds: a castle village, a windmill hamlet, a temple… and rock shards everywhere.
const neighbours = await addNeighbours(worlds, scene, Math.atan2(Math.cos(SLANT.yaw), Math.sin(SLANT.yaw)));
/**
 * Where the mystery floats: far off past the galaxy's edge, in open sky clear of the worlds: past the
 * left edge on a wide window (where there's room to the side), past the far right corner on a tall
 * one (where there's room above). At this scale it stands about 24 units tall (crag at -10, spire at +14).
 */
const MYSTERY = {
  wide: new Vector3(-98, -38, -50), tall: new Vector3(36, -8, -104), scale: 2.4,
  /** About where the overview's camera stands, on a wide window and on a tall one. */
  eye: { wide: new Vector3(38, 46, 110), tall: new Vector3(26, 51, 75) },
};
// The clouds: round the islands' feet, under each world, a cloud sea (galaxy/clouds.ts). The
// mystery floats below the cloud sea's level: the overview sees it through a gap left in it.
const clouds = galaxyClouds(renderer, layClouds({
  clear: [{ from: MYSTERY.eye.wide, to: MYSTERY.wide, r: 30 }, { from: MYSTERY.eye.tall, to: MYSTERY.tall, r: 30 }],
  worlds: [
    // (The Cloud Sea's ruins lie on a deep bed of it.)
    ...worlds.map((w) => ({ centre: w.centre, isles: w.rocks, bed: w.id === "cloud" ? 2 : 1 })),
    // The neighbours' far isles rise out of the clouds too.
    { centre: new Vector3(), isles: neighbours.boxes.map((b) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, half: Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2, top: b.min.y + (b.max.y - b.min.y) * 0.45, bottom: b.min.y })) },
  ].filter((w) => w.isles.length),
  falls: sprays,
  middle: new Vector3(-3, 0, -16),
  low: lowFx,
}));
const wisps = new FlightWisps(renderer, lowFx ? 6 : 12);
if (shown("clouds")) scene.add(clouds.mesh, wisps.mesh);
// Sun shafts slanting down through the gaps in the clouds (galaxy/light.ts).
if (shown("shafts")) scene.add(sunShafts(sun.position, shaftTops(new Vector3(-3, 0, -6), worlds.map((w) => w.centre), lowFx ? 4 : 7, sun.position)));
// A few Driftlings strolling round each open world's home island.
const parades: DriftlingParade[] = [];
try {
  const model = await DriftlingParade.load("/assets/driftling.glb");
  for (const w of worlds) {
    if (!w.open || !w.home) continue;
    w.group.updateMatrixWorld(true);
    const { at, size, isle } = w.home;
    const loop = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return at.clone().add(w.centre).add(new Vector3(Math.cos(a) * 1.25 * size, 0, Math.sin(a) * 1.05 * size));
    });
    // The loop is ground-snapped in world space; the group then rides along with its island.
    const parade = new DriftlingParade(model, loop, [isle, isle], 3, () => at.y + w.centre.y + 1.5, 160);
    parade.group.position.copy(w.centre).negate();
    parade.stride = 0.21 * 0.55;
    parade.speedScale = 0.45;
    await parade.wear(w.id);
    for (const c of parade.group.children) c.scale.setScalar(0.55);
    w.isles[0]!.g.add(parade.group);
    parades.push(parade);
  }
} catch (e) {
  console.warn("[galaxy] no driftlings", e);
}

// Life: birds, bats and moths, the sky whale, balloons and an airship, fireflies, smoke (galaxy/life.ts).
const life = await galaxyLife(shown("life") ? scene : new Group(), worlds.map((w) => ({
  id: w.id, centre: w.centre, group: shown("life") ? w.group : new Group(), glow: PALETTE[w.id]!.glow, accent: PALETTE[w.id]!.accent,
  shrines: w.shrines.map((s) => ({ pos: s.pos, lit: s.lit })),
})), worldKits, lifeSpots, lowFx);

// Threads between the worlds (dim until they open).
for (const [a, b] of [[meadow, crystal], [crystal, cloud], [cloud, mushroom], [mushroom, cove]] as const) {
  scene.add(thread(a.shrines.at(-1)!.pos, b.shrines[0]!.pos, "#c9b6ff", 0.35, 5, 0.04));
}

// The logo's orbit: a ribbon of sparkle dust round the whole galaxy, a comet head sweeping it.
{
  const ring = new Group();
  ring.position.set(-3, 4, -16);
  ring.rotation.z = -0.08;
  const n = lowFx ? 700 : 1400;
  ring.add(motes({ count: n, seed: 77, at: (i, r) => [(i / n) * Math.PI * 2, 62 + (r() - 0.5) * 3.5, (r() - 0.5) * 1.6], size: [0.25, 0.7], colors: [L.nebula[0], L.nebula[1], L.nebula[2], "#fff4dc"], motion: "orbit", speed: 1, alpha: 0.9, flare: false }));
  scene.add(ring);
  // Shooting stars now and then (two independent streaks).
  for (const sd of [0.13, 0.61]) scene.add(motes({ count: 40, seed: 3 + sd * 10, at: () => [0, 0, 0], size: [2.4, 4.5], colors: ["#fff8e8", L.nebula[2]], motion: "meteor", alpha: 1 }));
}

// The mystery (placed with MYSTERY, above): a castle on a crag at dusk, turning slowly inside a violet vortex.
const mystery = new Group();
mystery.position.copy(MYSTERY.wide);
scene.add(mystery);
{
  const castle = place(part("castle"), mysteryStone(), new Vector3(), MYSTERY.scale);
  // The kit part's normals are smoothed over the towers' ledges and feet, so its walls face the
  // ground and catch no light: crease them (each wall smooth round, sharp at its ledge and foot).
  castle.traverse((c) => {
    const m = c as Mesh;
    if (!m.isMesh) return;
    m.geometry = toCreasedNormals(m.geometry, Math.PI / 4);
    m.renderOrder = 2;
  });
  mystery.add(castle);
  mystery.updateMatrixWorld(true);
  mystery.userData.outline = corners(new Box3().setFromObject(castle));
  const vm = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide, fog: false });
  const q = uv().sub(0.5).mul(2);
  const rr = length(q), ang = atan(q.y, q.x);
  const arms = sin(ang.mul(3).add(rr.mul(9)).sub(clock.mul(0.6))).mul(0.5).add(0.5);
  const fall = fade(1.0, 0.15, rr).mul(smoothstep(0.02, 0.25, rr));
  vm.colorNode = mix(mix(color("#241446"), color(L.nebula[0]), arms.pow(2)), color(L.nebula[2]), arms.pow(6)).mul(float(1).add(fade(0.3, 0.0, rr).mul(1.5)));
  vm.opacityNode = fall.mul(arms.mul(0.45).add(0.4));
  const vortex = new Mesh(new PlaneGeometry(70, 70), vm);
  vortex.position.set(0, 2, -11);
  // After the cloud puffs (renderOrder 3): it writes no depth, so drawn first, any puff (even one
  // far behind it) painted it out, and the castle hung as a black blot. It glows through the haze.
  vortex.renderOrder = 4;
  mystery.add(vortex);
  mystery.userData.vortex = vortex;
}
/**
 * The mystery castle's stone, so it reads as a place far off at dusk (never a dark blot): lavender
 * walls paling as they rise, magenta roofs, a plum crag, rimmed in the vortex's violet and cyan, and
 * a scatter of warm windows lit in rows up the towers (the kit part is one mesh, so all of it is
 * told apart here: roofs face up, the crag is below the walls' foot).
 */
function mysteryStone() {
  type N = any; // (TSL typings fight the mixed float and vector maths: see atmosphere.ts)
  const m = new MeshStandardNodeMaterial({ roughness: 0.85 });
  const p = positionLocal, y = p.y, up = normalLocal.y;
  const walls = mix(color("#5430c4"), color("#b39bff"), smoothstep(0.0, 5.5, y));
  const crag = mix(color("#2a1250"), color("#6a2f9c"), smoothstep(-4.2, 0.6, y));
  const roofs = smoothstep(0.22, 0.4, up).mul(smoothstep(0.9, 1.4, y));
  m.colorNode = mix(mix(walls, crag, fade(0.7, 0.0, y)), mix(color("#c4359e"), color("#ff7ad2"), smoothstep(2.0, 6.0, y)), roofs);
  // Windows: slits in rows up the walls (not the roofs or the crag), about one in two lit.
  const wall: N = fade(0.3, 0.12, up.abs()).mul(smoothstep(0.9, 1.1, y));
  const cell = vec3(p.x.add(p.z).mul(2.2), y.mul(1.5), p.z.sub(p.x).mul(0.5));
  const f = fract(cell);
  const slit: N = smoothstep(0.26, 0.34, f.x).mul(fade(0.74, 0.66, f.x)).mul(smoothstep(0.24, 0.32, f.y)).mul(fade(0.78, 0.7, f.y));
  const lit: N = smoothstep(0.0, 0.15, mx_noise_float(floor(cell).mul(0.71)));
  const rim: N = float(1).sub(normalView.z.abs()).pow(2.2);
  m.emissiveNode = color("#ffc46a").mul(slit.mul(lit).mul(wall).mul(5))
    .add(mix(color(L.nebula[0]), color(L.nebula[2]), smoothstep(-1.0, 4.0, y)).mul(rim.mul(0.4)))
    .add(color("#6a46d8").mul(0.12));
  return m;
}
/** Moves the mystery (and its outline) to the edge with room for it. */
function placeMystery(tall: boolean) {
  const to = tall ? MYSTERY.tall : MYSTERY.wide, by = to.clone().sub(mystery.position);
  for (const p of mystery.userData.outline as Vector3[]) p.add(by);
  mystery.position.copy(to);
}

// ─── Camera: orbit round a focus; click a world to fly there ────────────────
/**
 * The lens: 38° on a wide window. A taller one widens it (up to 75°), so the galaxy keeps about the
 * width of view it has on a 3:2 screen, and looks further down on the galaxy, so the worlds spread
 * over the height (front to back) instead of lying in a thin band across the middle. How far back the
 * camera stands is then framed to the window (frameHome(), flyTo()).
 */
const LENS = { fov: 38, wide: 1.5, maxFov: 75, tallPitch: 0.8, closePitch: 0.5, near: 16, far: 600 };
/** How far the overview sways either way round its angle while it rests (radians), and how fast. */
const SWAY = { yaw: 0.05, speed: 0.05 };
/** Where the overview first aims (framing then slides it to centre the galaxy in the open sky). */
const HOME_AIM = new Vector3(5, 0, 3);
const view = { yaw: SLANT.yaw, pitch: SLANT.pitch, dist: 116, focus: HOME_AIM.clone() };
const goal = { yaw: view.yaw, pitch: view.pitch, dist: view.dist, focus: view.focus.clone() };
/** The overview, framed to the window by frameHome(). */
const HOME = { ...goal, focus: goal.focus.clone() };
let focused: World | null = null;
/** Whether the player has turned or zoomed the camera since it last went home (a re-frame then leaves it be). */
let moved = false;
function lens() {
  const a = innerWidth / innerHeight;
  const half = Math.tan(MathUtils.degToRad(LENS.fov / 2));
  const want = Math.max(half, (half * LENS.wide) / a); // the half-height that keeps the width in view
  camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.min(want, Math.tan(MathUtils.degToRad(LENS.maxFov / 2)))));
  camera.aspect = a;
  camera.updateProjectionMatrix();
  HOME.pitch = SLANT.pitch + (LENS.tallPitch - SLANT.pitch) * MathUtils.clamp((LENS.wide / a - 1) / 2.25, 0, 1);
  placeMystery(a < 1);
}
lens();
/** How far the player may zoom out: well past the overview, whatever the window. */
const farthest = () => Math.max(170, HOME.dist * 1.5);
/** How to get round the map, said along its foot until the player first flies to a world. */
const NAV_TIP = "tip:galaxy-nav";
function flyTo(w: World | null) {
  focused = w;
  if (w && !hasSeen(NAV_TIP)) {
    markSeen([NAV_TIP]);
    ui.querySelector<HTMLElement>(".hint")?.classList.add("gone");
  }
  if (!w) {
    moved = false;
    Object.assign(goal, { ...HOME, focus: HOME.focus.clone() });
    return;
  }
  // Close up: the world whole in the open sky, with room for its tag.
  const shot = frameShot(camera, { yaw: goal.yaw, pitch: LENS.closePitch, dist: 42, focus: w.centre.clone().add(new Vector3(0, 1, 0)) }, sightOf([w], false), skyNow(), framing(0));
  Object.assign(goal, { pitch: shot.pitch, dist: shot.dist, focus: shot.focus });
}
function updateCamera(dt: number) {
  // The trailer's scripted camera (?cinema only) flies the orbit itself.
  const cine = cinemaShot();
  if (cine) {
    Object.assign(goal, { yaw: cine.yaw, pitch: cine.pitch, dist: cine.dist });
    Object.assign(view, { yaw: cine.yaw, pitch: cine.pitch, dist: cine.dist });
    goal.focus.copy(cine.target);
    view.focus.copy(cine.target);
    camera.fov = cine.fov;
    camera.updateProjectionMatrix();
    shotLook(cine);
    orbitTo(camera, view);
    camera.updateMatrixWorld();
    return;
  }
  const k = 1 - Math.exp(-dt * 3.2);
  view.yaw += (goal.yaw - view.yaw) * k;
  view.pitch += (goal.pitch - view.pitch) * k;
  view.dist += (goal.dist - view.dist) * k;
  view.focus.lerp(goal.focus, k);
  orbitTo(camera, view);
  camera.updateMatrixWorld();
}

// ─── UI ─────────────────────────────────────────────────────────────────────
const ui = document.createElement("div");
/** The felt each world's label is made of. */
const WORLD_FELT: Record<string, string> = { meadow: "moss", crystal: "lilac", cloud: "sky", mushroom: "pink", frost: "teal", cove: "coral" };
ui.className = "gx lf";
ui.innerHTML = `
  <div class="top">
    <div class="beam sp-beam" data-anchor="beam" data-tie="0.48"></div>
    ${hungLantern({ anchor: "beam", left: "16px", drop: 22, size: 44, cls: "l1" })}${hungLantern({ anchor: "beam", right: "12px", drop: 128, size: 42, cls: "l3" })}
    <div class="sign sp-sign" data-hang="beam" data-eyes="38,-38" data-eye-y="18" data-drop="18" data-sway="0.35">
      <h1></h1><i class="sp-bloom sb" aria-hidden="true"></i><i class="sp-sprig sr" aria-hidden="true"></i></div>
    <div class="perch sp-perch" data-hang="beam" data-eyes="27,-27" data-eye-y="50%" data-drop="78" data-ends="knot" data-sway="0.3">
      <div class="discs">
        ${discButton({ cls: "b-set", color: "cream", icon: "gear", title: "" })}
        ${discButton({ cls: "b-all", color: "lilac", icon: "planet", title: "" })}
        ${discButton({ cls: "b-home", color: "rose", icon: "home", title: "" })}
      </div>
    </div>
  </div>
  <div class="labels"></div>
  <div class="card sp-panel" hidden></div>
  <div class="hint sp-pill"${hasSeen(NAV_TIP) ? " hidden" : ""}></div>`;
document.body.appendChild(ui);
rig(ui);
(ui.querySelector(".b-home") as HTMLButtonElement).onclick = () => (location.href = "/");
(ui.querySelector(".b-all") as HTMLButtonElement).onclick = () => flyTo(null);
(ui.querySelector(".b-set") as HTMLButtonElement).onclick = () => openSettings();
const labels = ui.querySelector(".labels") as HTMLDivElement;
const card = ui.querySelector(".card") as HTMLDivElement;
// The tags keep clear of the HUD wherever it ends up (the perch moves on narrow screens).
const tags = new GalaxyTags(labels, () => [...ui.querySelectorAll(".top .beam, .top .sign, .top .perch, .top .hang-lantern, .hint")]);
/** Where a world's tag is tied: on top of its home island, or under it (the island bobs with its world). */
function worldTie(w: World): TagTie {
  const home = w.home!, isle = w.isles[0]!.g;
  return (below) => w.group.position.clone().add(isle.position).add(home.at).add(new Vector3(0, (below ? -2.2 : 0.3) * home.size, 0));
}
/** The mystery's outline, and where its tag is tied: on its spire, or under its crag. */
const mysteryOutline = mystery.userData.outline as Vector3[];
const mysteryTie: TagTie = (below) => mystery.position.clone().setY(mysteryOutline.reduce((y, p) => (below ? Math.min(y, p.y) : Math.max(y, p.y)), below ? Infinity : -Infinity));
const worldLabels = worlds.map((w) => {
  const el = document.createElement("div");
  // Each world's label in its own felt (the logo's colours); a world still to come stays stone.
  el.className = `wl sp-pill ${w.open ? WORLD_FELT[w.id] ?? "cream" : "stone locked"}`;
  el.onclick = () => flyTo(w);
  tags.add(el, worldTie(w));
  return { w, el };
});
const mysteryLabel = document.createElement("div");
mysteryLabel.className = "wl sp-pill lilac mystery";
tags.add(mysteryLabel, mysteryTie);

/** The HUD's beam, sign and button perch on screen (the shrine card keeps off them). */
const hudBoxes = () => [...ui.querySelectorAll(".top .beam, .top .sign, .top .perch")].map((e) => e.getBoundingClientRect());
/** The shrine the card was last made for (it says its words again for another shrine, or language). */
let carded: Shrine | null = null;
/** Every word on the map, in the player's language (said again when it changes). */
function sayGalaxy() {
  ui.querySelector(".sign h1")!.textContent = t("galaxy.title");
  for (const [cls, key] of [[".b-set", "galaxy.settings"], [".b-all", "galaxy.all"], [".b-home", "galaxy.home"]] as const) {
    const b = ui.querySelector<HTMLElement>(cls)!;
    b.title = t(key);
    b.setAttribute("aria-label", t(key));
  }
  ui.querySelector(".hint")!.innerHTML = t("galaxy.hint").split(" · ").map((p) => `<span>${p}</span>`).join(" · ");
  for (const { w, el } of worldLabels) {
    const stars = w.shrines.reduce((s, x) => s + (x.level ? bestOf(x.level)?.stars ?? 0 : 0), 0);
    el.innerHTML = `${worldName(w.id)}<small>${w.open ? t("galaxy.stars", { n: stars, max: w.shrines.filter((s) => s.level).length * 3 }) : t("galaxy.soon")}</small>`;
  }
  mysteryLabel.textContent = "???";
  mysteryLabel.title = t("galaxy.mystery");
  // The card says its words again the next time it's shown.
  carded = null;
}
sayGalaxy();
onLocale(sayGalaxy);

// ─── Framing: the overview, and each world close up, fit the open sky ──────
/** What a shot of these worlds must show whole: their islands and room for their tags (and in the overview,
 * the mystery with its tag, and the scenery islands by the worlds). */
function sightOf(ws: World[], withMystery: boolean): Sight {
  const tagOf = (el: HTMLElement, tie: TagTie) => ({ at: tie(false), lift: TAG_LIFT, h: tags.size(el).h });
  return {
    solids: [...ws.flatMap((w) => w.outline), ...(withMystery ? [mysteryOutline, ...neighbours.boxes.map(corners)] : [])],
    tags: [...worldLabels.filter((l) => ws.includes(l.w)).map((l) => tagOf(l.el, worldTie(l.w))), ...(withMystery ? [tagOf(mysteryLabel, mysteryTie)] : [])],
  };
}
/** The open sky (CSS px): the window under the beam, less the sign (and its flowers), the button perch,
 * the lanterns and the hint, wherever they are at this size, with a little air round each (more than
 * they sway). */
function skyNow(): Sky {
  const boxes = (sel: string, air: number): Rect[] => [...ui.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ l: r.left - air, t: r.top - air, r: r.right + air, b: r.bottom + air }));
  const beam = boxes(".top .beam", 0)[0];
  return { room: { l: 8, t: beam ? beam.b : 0, r: innerWidth - 8, b: innerHeight - 6 }, keepOut: boxes(".top .sign, .top .sign .sb, .top .perch, .top .hang-lantern, .hint", 8) };
}
const framing = (sway: number) => ({ W: innerWidth, H: innerHeight, near: LENS.near, far: LENS.far, sway });
/** Frames the overview to the window: every world and the mystery whole in the open sky, with their tags. */
function frameHome() {
  lens();
  const shot = frameShot(camera, { yaw: SLANT.yaw, pitch: HOME.pitch, dist: HOME.dist, focus: HOME_AIM }, sightOf(worlds, true), skyNow(), framing(SWAY.yaw));
  HOME.dist = shot.dist;
  HOME.focus.copy(shot.focus);
  if (focused) flyTo(focused);
  else if (!moved) Object.assign(goal, { pitch: HOME.pitch, dist: HOME.dist, focus: HOME.focus.clone() });
}
/** What the framing was made for: the window and the tags' sizes, and the sky (the HUD's place). When
 * they change, it re-frames; the sky only when something in it moved further than the signs and
 * lanterns sway (SKY_SWAY px: the long-roped lantern swings about 11; the air round each takes most of it). */
let framedFor: { key: string; sky: Sky } | null = null;
const SKY_SWAY = 12;
let nextLook = 0;
const skyMoved = (a: Sky, b: Sky) => {
  const far = (p: Rect, q: Rect) => Math.max(Math.abs(p.l - q.l), Math.abs(p.t - q.t), Math.abs(p.r - q.r), Math.abs(p.b - q.b)) > SKY_SWAY;
  return far(a.room, b.room) || a.keepOut.length !== b.keepOut.length || a.keepOut.some((k, i) => far(k, b.keepOut[i]!));
};
function keepFramed(now: number, snap: boolean) {
  if (now < nextLook && framedFor) return;
  nextLook = now + 250;
  const sky = skyNow();
  const key = JSON.stringify([innerWidth, innerHeight, worldLabels.map((l) => tags.size(l.el)), tags.size(mysteryLabel)]);
  if (framedFor && key === framedFor.key && !skyMoved(sky, framedFor.sky)) return;
  framedFor = { key, sky };
  frameHome();
  // Before the first frame is shown, the camera starts where it should be.
  if (snap) Object.assign(view, { ...goal, focus: goal.focus.clone() });
}
addEventListener("resize", () => {
  lens();
  framedFor = null;
});

function showCard(s: Shrine | null) {
  card.hidden = !s;
  // Rebuilt only when the hovered shrine changes (it's asked every frame).
  if (!s || s === carded) {
    carded = s;
    return;
  }
  carded = s;
  const best = s.level ? bestOf(s.level) : null;
  const title = s.level ? levelTitle(s.level) : t("galaxy.unlit");
  card.innerHTML = `<h3>${title}</h3><div class="n">${t("galaxy.slot", { world: worldName(s.world), n: s.slot + 1, total: worlds.find((w) => w.id === s.world)!.shrines.length })}</div>
    <div class="stars">${[0, 1, 2].map((i) => `<img src="/ui/${i < (best?.stars ?? 0) ? "star_on" : "star_off"}.png" alt="">`).join("")}</div>
    ${best ? `<div class="best">${t("galaxy.best", { score: num(best.score), n: best.saved })}</div>` : ""}
    <div class="go ${s.lit ? "" : "no"}">${!s.level ? t("galaxy.soon") : s.lit ? t("galaxy.toPlay") : t("galaxy.earn")}</div>`;
  if (s.level) shrineBoard(card, s.level);
}

// ─── Input ──────────────────────────────────────────────────────────────────
const ray = new Raycaster();
const ndc = new Vector2(2, 2);
let hover: Shrine | null = null;
let drag: { x: number; y: number; moved: number } | null = null;
// Two fingers: pinch to come closer, twist to turn, slide up or down to tilt.
const twoFinger = new TwoFinger(canvas, {
  start: () => (drag = null),
  pinch: (k) => {
    goal.dist = MathUtils.clamp(goal.dist / k, LENS.near, farthest());
    moved = true;
  },
  pan: (_dx, dy) => {
    goal.pitch = MathUtils.clamp(goal.pitch + dy * 0.003, 0.08, 1.2);
    moved = true;
  },
  turn: (da) => {
    goal.yaw += da * settings().controls.camera.rotate;
    moved = true;
  },
});
canvas.addEventListener("pointerdown", (e: PointerEvent) => {
  if (twoFinger.active) return;
  drag = { x: e.clientX, y: e.clientY, moved: 0 };
  void initAudio().then(() => {
    audio.setWorld("constellation");
    gate.audio();
  });
});
addEventListener("pointermove", (e: PointerEvent) => {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (!drag || twoFinger.active) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  drag.x = e.clientX;
  drag.y = e.clientY;
  goal.yaw -= dx * 0.004 * settings().controls.camera.rotate;
  goal.pitch = MathUtils.clamp(goal.pitch + dy * 0.003, 0.08, 1.2);
  if (drag.moved > 6) moved = true;
});
addEventListener("pointerup", (e: PointerEvent) => {
  if (drag && drag.moved < (e.pointerType === "touch" ? 12 : 6)) click();
  drag = null;
});
canvas.addEventListener("wheel", (e: WheelEvent) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
  goal.dist = MathUtils.clamp(goal.dist * Math.exp(e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0012) * settings().controls.camera.zoom), LENS.near, farthest());
  moved = true;
  if (e.deltaX) goal.yaw += e.deltaX * unit * 0.003;
}, { passive: false });
addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape") {
    if (focused) flyTo(null);
    else location.href = "/";
  }
});

/** The first lesson's offer, while it's up (it closes itself). */
let offering: (() => void) | null = null;
/** Into a level; someone new on their way into the first one is offered the first lesson first. */
function enterLevel(level: string) {
  const url = `/play.html?level=${campaign.indexOf(level) + 1}`;
  if (!offersLesson(level, campaign[0]!)) return void (location.href = url);
  offering ??= offerLesson(ui, { levelName: levelTitle(level), levelUrl: url, onClose: () => (offering = null) });
}

function pickShrine(): Shrine | null {
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(shrines.map((s) => s.hit), false);
  return (hits[0]?.object.userData.shrine as Shrine | undefined) ?? null;
}
function click() {
  const s = pickShrine();
  if (s) {
    audio.sfx("uiClick");
    if (s.level && s.lit) enterLevel(s.level);
    else if (focused?.id !== s.world) flyTo(worlds.find((w) => w.id === s.world)!);
    return;
  }
  // A click near a world's middle flies there.
  ray.setFromCamera(ndc, camera);
  let best: World | null = null, bd = Infinity;
  for (const w of worlds) {
    const d = ray.ray.distanceToPoint(w.centre);
    if (d < 16 && d < bd) {
      bd = d;
      best = w;
    }
  }
  if (best) flyTo(best);
}

// ─── Post and loop ──────────────────────────────────────────────────────────
const pipeline = buildPipeline(renderer, scene, camera, sun, { godrays: false });
// The graphics settings drive the post chain here too; the galaxy keeps its tilt-shift gentle.
const gate = bindSettings({ renderer, post: pipeline });
const capTilt = () => (look.tilt.value = Math.min(look.tilt.value, 0.4));
capTilt();
onSettings(capTilt);
look.close.value = 0;
const project = (p: Vector3) => {
  const v = p.clone().project(camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, behind: v.z > 1 };
};
/** Every island's box on screen this frame (and the mystery's), with its world's tag, for the tags to keep off. */
const outlines = [
  ...worldLabels.flatMap(({ w, el }) => w.outline.map((pts) => ({ pts, owner: el as HTMLElement | null }))),
  { pts: mysteryOutline, owner: mysteryLabel },
  ...neighbours.boxes.map((b) => ({ pts: corners(b), owner: null })),
];
const pv = new Vector3();
function isleBoxes(): Isle[] {
  const out: Isle[] = [];
  for (const { pts, owner } of outlines) {
    const b = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
    let seen = true;
    for (const p of pts) {
      pv.copy(p).project(camera);
      if (pv.z > 1) seen = false;
      const x = (pv.x * 0.5 + 0.5) * innerWidth, y = (-pv.y * 0.5 + 0.5) * innerHeight;
      b.l = Math.min(b.l, x); b.r = Math.max(b.r, x); b.t = Math.min(b.t, y); b.b = Math.max(b.b, y);
    }
    if (seen) out.push({ box: b, owner });
  }
  return out;
}
(window as unknown as Record<string, unknown>).__galaxy = {
  flyTo: (id: string | null) => flyTo(worlds.find((w) => w.id === id) ?? null), worlds, camera, goal, view, scene, life, clock, lifeSpots,
  /** Into a level, as a click on its shrine goes (the first lesson offered to someone new). */
  enterLevel,
  /** Looks at a point from `dist` away (for captures of the life and the clouds). */
  lookAt: (x: number, y: number, z: number, dist = 30, pitch = 0.35) => {
    focused = null;
    moved = true;
    Object.assign(goal, { focus: new Vector3(x, y, z), dist, pitch });
  },
  /** Where a level's shrine is on screen (for scripted walkthroughs). */
  shrineAt: (level: string) => {
    const s = shrines.find((x) => x.level === level);
    if (!s) return null;
    const w = new Vector3();
    s.hit.getWorldPosition(w);
    return project(w);
  },
};
// The trailer's cinematic mode (?cinema only): no UI, a scripted camera, title cards.
installCinema({});
let last = performance.now();
load.end("world");
stopModels();
// The first frame compiles every shader (a second or so); the loading screen stays up over it.
load.begin("shaders", t("load.lanterns"));
let loaded = false;
/** When the first frame was drawn (until the loading screen has gone, a re-frame cuts rather than glides). */
let firstFrame = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  if (!gate.frame(now)) return;
  if (!loaded) {
    loaded = true;
    firstFrame = now;
    requestAnimationFrame(() => {
      load.end("shaders");
      load.finish();
    });
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  keepFramed(now, now - firstFrame < 500);
  // At rest the overview sways a little round its angle (framed to stay whole all through it); once
  // the player has turned it themselves, it drifts slowly on round.
  if (!drag && !focused && !settings().access.reduceMotion) {
    if (moved) goal.yaw += dt * 0.012;
    else goal.yaw = HOME.yaw + Math.sin(t * SWAY.speed) * SWAY.yaw;
  }
  updateCamera(dt);
  // Islands bob gently, each world on its own swell.
  const still = settings().access.reduceMotion;
  if (!still) {
    clock.value = t;
    neighbours.update(t);
  }
  // The slow day: the sky, clouds and light drift between golden and rose (galaxy/light.ts).
  driftDay(clock.value, sun, hemi);
  clouds.update(camera, sun.position, clock.value);
  wisps.update(camera, dt, still);
  worlds.forEach((w, k) => {
    w.group.position.y = w.centre.y + Math.sin(t * 0.4 + k * 1.7) * 0.35;
    // (The merged islands bob in their shader with the same formula: see bobbing().)
    if (!still) for (const i of w.isles) i.g.position.y = Math.sin(t * ISLE_BOB.speed + i.ph) * ISLE_BOB.height;
  });
  if (!still) for (const b of spinners) b.rotation.z += dt * 0.5;
  for (const p of parades) p.update(t, still ? 0 : dt);
  life.update(clock.value, dt, still);
  // The kits' own life: glows breathing, silk fluttering, crystals pulsing (each stops for reduced motion).
  tickLife(dt);
  tickCaverns(t);
  for (const f of waterfalls) {
    // Waterfalls turn to face the camera (round their own upright).
    const wp = f.getWorldPosition(new Vector3());
    f.rotation.y = Math.atan2(camera.position.x - wp.x, camera.position.z - wp.z);
  }
  mystery.rotation.y = Math.sin(clock.value * 0.05) * 0.2;
  (mystery.userData.vortex as Mesh).lookAt(camera.position);
  // The tags over the worlds; the card over the hovered shrine (kept whole on screen).
  for (const { w, el } of worldLabels) el.classList.toggle("on", focused === w);
  tags.place(project, isleBoxes);
  hover = drag && drag.moved > 6 ? null : pickShrine();
  // (Under the first lesson's offer, the shrine's card keeps out of the way.)
  showCard(offering ? null : hover);
  if (hover) {
    const p = project(hover.pos.clone().add(new Vector3(0, 1.4, 0)));
    const hw = card.offsetWidth / 2, ch = card.offsetHeight, top = ch + 22;
    const x = MathUtils.clamp(p.x, hw + 8, innerWidth - hw - 8);
    let y = Math.max(p.y, top + 8);
    // Never under the sign or the buttons: over them, the card goes below the shrine instead.
    const under = (yy: number) => hudBoxes().some((b) => b.left < x + hw && b.right > x - hw && yy - top < b.bottom && yy > b.top);
    if (under(y) && p.y + 30 + ch < innerHeight - 8) y = p.y + 30 + top;
    card.style.translate = `${x}px ${y}px`;
  }
  canvas.style.cursor = hover ? (hover.lit ? "pointer" : "help") : drag && drag.moved > 6 ? "grabbing" : "grab";
  pipeline.render();
  gate.end();
});
