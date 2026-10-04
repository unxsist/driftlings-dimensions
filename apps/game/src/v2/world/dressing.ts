import { Group, Vector2, Vector3, Vector4, type Mesh, type MeshStandardNodeMaterial, type Object3D } from "three/webgpu";
import { fbm } from "@driftlings/field";
import { Terrain } from "../terrain/terrain";
import { setPathMap, setRootLook, terrainLook } from "../terrain/terrainMaterial";
import { LanternLights, MAX_LANTERNS, SpiritMotes, lanternUniforms, spiritMaterial } from "./spirit";
import { Fireflies } from "./particles";
import { heightOf, loadRocks, loadTree, placeTree, swayTrees, type Tree } from "./props";
import { BloomFlowers, Butterflies, flowerTint, loadBridge, makeFlowers, makeMushrooms } from "./decor";
import { Grass, MAX_TRAMPLERS, scatterGrass } from "./grass";
import type { WorldDef } from "./worldDefs";
import { themeOf } from "./theme";
import { scatterTheme, themedBigs, tintRock } from "./themeDecor";
import { buildGrotto } from "./grotto";
import { HangingLife } from "./roots";
import { buildVillage, type Landmarks } from "./village";
import { buildCaverns } from "./crystalDecor";
import { livenMerge, tickCaverns } from "./cavernGlow";
import { buildForestLife, planForestLife } from "./forestLife";
import { propFootprints } from "./kitCatalog";
import { buildCloudDecor } from "./cloudDecor";
import { kitMovers } from "./kitMovers";
import { buildHomestead, type Standing } from "./homestead";
import { mergeStatic } from "../gfx/mergeStatic";
import { cutaway } from "../gfx/cutaway";
import { nearestOn } from "./nearest";
import { isLiving } from "./kitLife";
import { kitShared, setKitLook } from "./kits";
import { placeProps } from "./placedProps";
import { disposeObject } from "./dispose";
import { buildCritters, noFeatures, surveyProp, surveyTree } from "./critters";
import type { Shell } from "./shell";

export interface DressOptions {
  /** Footpaths to mow through the grass (lines of points in world units). */
  paths: Vector3[][];
  /** Include the decorative footbridge (the beauty scene) or leave the brook open (the level). */
  bridge?: boolean;
  grassDensity?: number;
  /** The level has lantern-bearers: give their lanterns real lights. (Every point light costs
   * every lit pixel, lit or not, so levels without lanterns go without.) */
  lanterns?: boolean;
  /**
   * The island's terrain, already on show (the editor re-dressing after a re-bake): this dressing
   * takes it over, and dresses its latest bake. Without it, the dressing bakes `def.field` itself.
   */
  terrain?: Terrain;
  /** Where the level's homes and path nodes are (the Mushroom villages gather round the homes). */
  landmarks?: Landmarks;
  /** Leave out the Mushroom village and the homesteads (a teaching demo's tiny island has no room). */
  noVillage?: boolean;
}

/** Grass is scattered at the densest setting; the density setting draws a share of it. */
const GRASS_MAX = 1.5;

/** Ground a level's placed props cover (radius at scale 1), for the homesteads to keep clear of. */
const PROP_ROOM: Record<string, number> = {
  cottage: 2.7, windmill_body: 2.4, pine_a: 1.0, pine_b: 1.2, fence: 1.05, picket_fence: 1.05, lantern_post: 0.5, boulder_a: 0.7, boulder_b: 1.0,
  sheep: 0.6, beehive_skep: 0.5, beehive_box: 0.5, well: 1.0, garden_patch: 1.3, washing_line: 1.55,
  // the Crystal Caverns' (caverns.glb)
  crystal_spire: 1.6, gem_arch: 2.3, dwarf_door: 2.0, miner_tent: 1.5, light_fall: 1.6, crystal_pool: 1.4, campfire_kettle: 1.3, lantern_line: 2.4,
  bat_roost: 1.3, geode_open: 1.2, ore_vein_rock: 1.0, mossy_stalagmite: 0.9, crate_stack: 0.9, barrels: 0.8, pickaxe_rack: 0.9,
};

/**
 * Dress an island in the shell: its terrain, the big props and rocks (merged), grass, flowers and
 * buds, mushrooms, the world's scatter, the level's brooks, lantern posts and props, fireflies and
 * butterflies. Everything goes under one group; `dispose()` takes it out and frees it all (the
 * terrain too, unless a later dressing has taken it over), so the island can be re-dressed.
 */
export async function dressIsland(shell: Shell, def: WorldDef, o: DressOptions) {
  const groundHeight = def.heightAt;
  const theme = themeOf(def.theme);
  terrainLook.stoneMoss.value = def.stoneMoss ?? theme.stoneMoss;
  terrainLook.pathDirt.value = def.pathMap ? theme.pathDirt ?? 0 : 0;
  terrainLook.cliffStone.value = theme.cliffStone ?? 0;
  // The kits' glow and moonlight, as the world wants them (a teaching demo keeps the game's: teach/demoStage.ts).
  setKitLook(theme);
  setPathMap(def.pathMap);
  // The low haze kept under the root's tip (a teaching demo's stand-in shell has none).
  if (shell.hazeFloor) shell.hazeFloor.value = def.root ? def.root.bottom + 1 : 3;
  const q = new URLSearchParams(location.search);
  const { scene, rig, center, renderer } = shell;
  const root = new Group();
  root.name = "island";
  scene.add(root);

  // Start parsing the models while the terrain is baked and meshed (they're downloading already).
  const treeP = loadTree(), bigsP = themedBigs(theme), rockP = loadRocks();
  /** What the props offer the critters (perches, hives, chimneys, caps…), noted as they're placed. */
  const features = noFeatures();
  const propsP = def.props?.length ? placeProps(def.props, groundHeight, (name, o, hub) => surveyProp(features, name, o, hub)) : null;
  const baked = o.terrain ? null : await def.field;
  const terrain = o.terrain ?? new Terrain(baked!.slice(), undefined, def.root?.rim, baked!);
  // The rock the island hangs from: its strata and shading, and its batches.
  setRootLook(terrain.material as MeshStandardNodeMaterial, def.root);
  terrain.rootTop = def.root?.rim ?? -Infinity;
  const spiritBytes = def.spiritFieldUrl ? new Uint8Array(await (await fetch(def.spiritFieldUrl)).arrayBuffer()) : null;
  root.add(terrain.group);
  // Spirit levels: the spirit structures, meshed like terrain and drawn as aurora glass.
  const spiritTerrain = spiritBytes ? new Terrain(spiritBytes.slice()) : null;
  let spiritMotes: SpiritMotes | null = null;
  const lanternLights = new LanternLights(o.lanterns ? 4 : 0);
  root.add(lanternLights.group);
  if (spiritTerrain) {
    spiritTerrain.setGhost(true, spiritMaterial());
    root.add(spiritTerrain.group);
    await spiritTerrain.ready;
    const seeds: Vector3[] = [];
    for (const m of spiritTerrain.initial) for (let v = 0; v < m.positions.length; v += 3 * 7) if (m.normals[v + 1]! > 0.5) seeds.push(new Vector3(m.positions[v]!, m.positions[v + 1]!, m.positions[v + 2]!));
    spiritMotes = new SpiritMotes(seeds);
    root.add(spiritMotes.fx.mesh);
  }
  /** Lantern positions (world units) this frame: they light spirit structures and the scene. */
  let lanterns: Vector3[] = [];
  let spiritAwake = new Set<number>();
  function setLanterns(spots: Vector3[]) {
    lanterns = spots;
    for (let k = 0; k < MAX_LANTERNS; k++) {
      const s = spots[k], u = lanternUniforms.spots.array[k] as Vector4;
      if (s) u.set(s.x, s.y, s.z, 1);
      else u.set(0, -999, 0, 0);
    }
  }
  terrain.onUpdate = () => (rig.occluders = terrain.chunks);
  rig.occluders = terrain.chunks;
  await terrain.ready;
  const unsetGround = shell.setGround(() => terrain.chunks);

  const walkables: Object3D[] = [...terrain.chunks];
  if (o.bridge) {
    const { bridge } = await loadBridge();
    bridge.position.set(29, groundHeight(29, 24.6) - 0.12, 24.6);
    bridge.rotation.y = -1.21;
    bridge.scale.setScalar(1.15);
    root.add(bridge);
    walkables.push(bridge);
  }

  const treeSrc = await treeP;
  const treeH = heightOf(treeSrc);
  const trees: Tree[] = [];
  // The worlds' "trees": oaks in the Meadow; giant crystals, ruins and giant mushrooms elsewhere
  // (from the Blender kits; oaks if a kit isn't there).
  const bigs = await bigsP;
  // Props that never move (the world's big props, rocks): merged into a few meshes below.
  const statics = new Group();
  statics.name = "statics";
  root.add(statics);
  // A world with heroes: its tallest few trees stand full height, the rest smaller round them.
  const heroes = new Set(theme.heroes ? def.trees.map((t, i) => [t[2], i] as const).sort((a, b) => b[0] - a[0]).slice(0, theme.heroes).map(([, i]) => i) : def.trees.keys());
  for (const [i, [x, z, h0, rot, seed]] of def.trees.entries()) {
    const h = heroes.has(i) ? h0 : h0 * (theme.understory ?? 1);
    const big = bigs?.(seed, h);
    if (big) {
      big.position.set(x, groundHeight(x, z) - 0.1, z);
      big.rotation.y = rot;
      statics.add(big);
      surveyProp(features, big.name, big);
      continue;
    }
    const tr = placeTree(treeSrc, new Vector3(x, groundHeight(x, z) - 0.15, z), h / treeH, rot, seed);
    trees.push(tr);
    root.add(tr.group);
    surveyTree(features, tr.group, x, z);
  }
  const rockSrc = await rockP;
  let rs = 7;
  const rr = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  const pathDist = nearestOn(o.paths.flat());
  if (theme.rockTint !== "#ffffff") for (const r of rockSrc) tintRock(r, theme.rockTint);
  /** What stands on the island already (the homesteads keep clear of it). */
  const standing: Standing[] = [];
  for (const [x, z, sc] of def.rocks(rr, pathDist)) {
    standing.push({ name: "rock", x, z, r: sc * 0.9 });
    const r = rockSrc[Math.floor(rr() * rockSrc.length)]!.clone();
    r.position.set(x, groundHeight(x, z) - 0.08, z);
    r.scale.setScalar(sc);
    r.rotation.y = rr() * 6.28;
    statics.add(r);
    features.obstacles.push({ x, z, r: 0.25 + sc * 0.5 });
  }
  const rockCount = standing.length;
  // (The Crystal Caverns' giant crystals keep their glow live: they shimmer.)
  if (theme.id === "crystal") livenMerge(statics);
  else mergeStatic(statics);

  // Grass is scattered at the densest setting; the density setting draws a share of it.
  // The Mushroom forest's Driftlings live in villages: built before the grass, which keeps off
  // its ponds and tables (`userData.bare`), and before the scatter, which keeps off all of it.
  const village = theme.id === "mushroom" && !o.noVillage ? await buildVillage(def, o.paths, pathDist, o.landmarks ?? def.landmarks) : null;
  // Its small life (frogs, snails) gets little clearings in the grass too.
  const handProps = propFootprints(def.props);
  const lifePlan = theme.id === "mushroom" ? planForestLife(def, pathDist, village?.userData.frogSpots ?? [], [...(village?.userData.taken ?? []), ...handProps]) : null;
  const bare = [...(village?.userData.bare ?? []), ...(lifePlan?.clearings ?? [])] as { x: number; z: number; r: number; k?: number }[];
  /** How much grass grows here: none in the bare spots (or a share, `k`), fading back over 0.4. */
  const unbare = (x: number, z: number) => {
    let k = 1;
    for (const b of bare) k = Math.min(k, Math.max(b.k ?? 0, Math.min(1, (Math.hypot(x - b.x, z - b.z) - b.r) / 0.4)));
    return k;
  };
  const scattered = scatterGrass(terrain.latest, Math.round((o.grassDensity ?? Number(q.get("grass") ?? 150)) * GRASS_MAX), def.grassExclude, (x, z) => Math.min(1, Math.max(0, (pathDist(x, z) - 0.6) / 1.3)) * unbare(x, z), def.steepGrass);
  const grass = new Grass(scattered.blades, scattered.shapes, shell.webgpu);
  grass.setDensity(theme.grassK / GRASS_MAX);
  grass.sunDir.value.copy(shell.sunDir);
  root.add(grass.mesh);

  const flowerSpots: { p: Vector3; s: number; kind: number }[] = [];
  // Mostly white daisies and buttercups, a few blue bells (the mockups' meadow: pale and warm).
  const flowerKind = (drift: number) => {
    const u = (drift * 97) % 1;
    return u < 0.5 ? 0 : u < 0.82 ? 1 : 2;
  };
  for (let i = 0; i < scattered.blades.length; i += 4 * 7) {
    const x = scattered.blades[i]!, y = scattered.blades[i + 1]!, z = scattered.blades[i + 2]!;
    const drift = fbm(x * 0.13, 0, z * 0.13, 3);
    const nearPath = pathDist(x, z);
    // Flowers line the paths, but stand back from where the Driftlings walk (they hid them).
    const chance = nearPath < 1.0 ? 0 : ((drift > 0.56 ? (drift - 0.56) * 5 : 0) + (nearPath < 2.1 ? 0.35 : 0)) * (theme.flowerK ?? 1);
    if (((x * 928.37 + z * 311.9) % 1 + 1) % 1 < chance) flowerSpots.push({ p: new Vector3(x, y, z), s: (1.1 + ((x * 17.3) % 1 + 1) % 1 * 0.9) * (theme.flowerSize ?? 1), kind: flowerKind(drift) });
  }
  // Along the driftlings' way some flowers wait as buds and open as driftlings pass.
  const budSpots: typeof flowerSpots = [];
  for (let i = 0; i < scattered.blades.length && budSpots.length < 140; i += 4 * 3) {
    const x = scattered.blades[i]!, y = scattered.blades[i + 1]!, z = scattered.blades[i + 2]!;
    const d = pathDist(x, z);
    if (d > 0.85 && d < 1.8 && ((x * 517.3 + z * 91.7) % 1 + 1) % 1 < 0.22) budSpots.push({ p: new Vector3(x, y, z), s: 1.2 + ((x * 7.7) % 1 + 1) % 1 * 0.7, kind: flowerKind(((x * 3.1 + z * 5.3) % 1 + 1) % 1 / 97 + 0.5 / 97) });
  }
  for (const k of Object.keys(flowerTint)) delete flowerTint[k];
  Object.assign(flowerTint, theme.flowerTint ?? {});
  const buds = await BloomFlowers.create(budSpots);
  root.add(buds.group);
  const flowers = await makeFlowers(flowerSpots);
  root.add(flowers);

  const mushSpots: { p: Vector3; s: number; kind: number; rot: number }[] = [];
  for (const [cx, cz, n] of def.mushrooms) {
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + cx, r = 0.4 + (k % 3) * 0.35;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      mushSpots.push({ p: new Vector3(x, groundHeight(x, z) - 0.03, z), s: 1.4 + (k % 4) * 0.35, kind: k % 3, rot: a });
      features.obstacles.push({ x, z, r: 0.45 });
    }
  }
  const mushrooms = await makeMushrooms(mushSpots);
  root.add(mushrooms.group);

  // The Cloud Sea's temple gardens, banners and sky life first (they need the most room), clear of
  // what stands and of the level's own props; the scatter and the homesteads keep clear of them.
  const cloudGardens = theme.id === "cloud" && !o.noVillage ? await buildCloudDecor(def, o.paths, pathDist, o.landmarks ?? def.landmarks, [...standing, ...handProps.map((p) => ({ name: "prop", ...p }))]) : null;
  if (cloudGardens) root.add(cloudGardens.group);
  const scatter = await scatterTheme(root as never, theme, def, pathDist, [...(village?.userData.taken ?? []), ...handProps, ...(lifePlan?.clearings ?? []), ...(cloudGardens?.standing ?? [])], (name, o) => surveyProp(features, name, o));
  // The critters keep off the gardens too.
  for (const g of cloudGardens?.standing ?? []) features.obstacles.push({ x: g.x, z: g.z, r: g.r });
  const themeUpdate = scatter.update;
  // The Crystal Caverns lie in a grotto; the Mushroom forest's Driftlings live in villages.
  const grotto = theme.id === "crystal" ? await buildGrotto(def, renderer) : null;
  if (grotto) root.add(grotto.group);
  if (village) root.add(village);
  // The Crystal Caverns are lived in: gem clumps, glowing plants, a miners' camp, bats, glow-worms…
  const caverns = theme.id === "crystal" && !o.noVillage
    ? await buildCaverns({ def, paths: o.paths, pathDist, marks: o.landmarks ?? def.landmarks, walls: terrain.chunks, standing: [...standing, ...scatter.placed, ...handProps] })
    : null;
  if (caverns) root.add(caverns.group);
  // And its small life: frogs, snails, moths, spores.
  const forestLife = lifePlan ? await buildForestLife(def, lifePlan) : null;
  if (forestLife) root.add(forestLife.group);
  // Homesteads round the homes and junctions, and lush rims: every world but the Mushroom forest.
  standing.push(...scatter.placed, ...(caverns?.placed ?? []), ...(cloudGardens?.standing ?? []), ...(def.props ?? []).map((p) => ({ name: p.part, x: p.at[0], z: p.at[1], r: (PROP_ROOM[p.part] ?? 0.8) * (p.scale ?? 1) })));
  const homestead = !o.noVillage && q.get("homestead") !== "0" ? await buildHomestead({ def, theme, paths: o.paths, pathDist, standing, marks: o.landmarks ?? def.landmarks }) : null;
  if (homestead) root.add(homestead);
  // Roots and the world's own life hanging under the island; ivy over the rim and down the
  // cliffs too, where no homestead hangs its own curtains there.
  const hanging = new HangingLife(terrain.latest, def, theme, { rimIvy: !homestead });
  root.add(hanging.group);
  // A few butterflies, round flowers away from the paths (the edges, not over the Driftlings' way).
  const quiet = flowerSpots.filter((s) => pathDist(s.p.x, s.p.z) > 3);
  const blooms = quiet.length >= 5 ? quiet : flowerSpots;
  const butterflies = await Butterflies.create(Array.from({ length: theme.butterflies ? 4 : 0 }, (_, i) => {
    const sp = blooms[(i * 97) % Math.max(1, blooms.length)]?.p ?? center;
    return sp.clone().setY(sp.y + 1.1);
  }));
  root.add(butterflies.group);

  const extras = def.extras?.(root);

  const onIsland = () => {
    for (;;) {
      const { cx, cz, rx, rz } = def.island;
      const x = cx + (Math.random() - 0.5) * 2 * rx, z = cz + (Math.random() - 0.5) * 2 * rz;
      if (Math.hypot((x - cx) / rx, (z - cz) / rz) < 1) return new Vector3(x, groundHeight(x, z) + 0.6 + Math.random() * 2.5, z);
    }
  };
  // Room for twice the world's fireflies (a level may want more); the weather says how many are out.
  const fireflies = new Fireflies(theme.fireflies[0] * 2, onIsland);
  root.add(fireflies.fx.mesh);

  const placed = await propsP;
  if (placed) root.add(placed);
  // The kits' living felt and glow, wherever it stands (giants, scatter, village, placed props):
  // one batch per material for the whole island.
  if (theme.id === "mushroom") mergeLiving(root);
  // The Cloud Sea's kit parts stand in many groups (big props, scatter, gardens, homesteads, placed
  // props), each merged on its own: batch them again across the island, one per material.
  if (theme.id === "cloud") mergeKitParts(root);
  // Rotors, bells, vanes and tethered balloons move (world/kitMovers.ts).
  const movers = kitMovers(root);

  // The island's creatures and drifting things (world/critters.ts).
  const flowersAt = flowerSpots.map((s) => s.p);
  const critters = q.get("critters") === "0" ? null : await buildCritters({ def, theme, pathDist, features, flowers: flowersAt, homes: (o.landmarks ?? def.landmarks)?.homes ?? [], merged: homestead, camera: rig.camera });
  if (critters) root.add(critters.group);

  // The time of day: fireflies come out and mushrooms glow as it gets dark; the grass's backlight.
  // (And the weather: how many fireflies.)
  const stopLight = shell.onLight((k, d) => {
    fireflies.shown = Math.min(fireflies.fx.count, Math.round(theme.fireflies[0] * shell.fireflyShare));
    fireflies.fx.intensity.value = (0.3 + (1 - k) * 2.5) * theme.fireflies[1];
    // (A night world's clusters glow as the world says: they'd all be at dusk's 1.6 otherwise.)
    mushrooms.setGlow(theme.night ? theme.mushroomGlow : Math.max((1 - k) * 1.6, theme.mushroomGlow));
    grass.sunDir.value.copy(d);
  });

  let fireflyTick = 0;
  const dressing = {
    def, root, theme, terrain, spiritTerrain, spiritBytes, grass, buds, flowers, mushrooms, fireflies, butterflies, critters, walkables, setLanterns,
    /** What dresses the island, counted (for the art reviews, e.g. scripts/mushcalm-capture.mjs). */
    census: { bigs: def.trees.length, rocks: rockCount, scatter: scatter.placed.length, village: (village?.userData.parts as number | undefined) ?? 0, props: def.props?.length ?? 0, mushrooms: mushSpots.length, flowers: flowerSpots.length },
    /** Called when a lantern first wakes a spirit structure (with a point on it). */
    onSpiritWake: undefined as ((at: Vector3) => void) | undefined,
    /** Grass density as a share of the default (0.2 … 1.5). */
    setGrass: (k: number) => grass.setDensity((k * theme.grassK) / GRASS_MAX),
    /** The island's part of a frame: its life, the grass bending round the Driftlings. */
    update(t: number, dt: number, driftlings: Vector3[], cursor: Vector2) {
      // (The shell has just put the cutaway where the camera looks.)
      terrain.cutAround(cutaway.camera.value, cutaway.focus.value, cutaway.radius.value, cutaway.on.value > 0);
      fireflies.update(t, dt);
      extras?.update(dt);
      spiritMotes?.update(dt, lanterns, lanternUniforms.radius.value);
      // A lantern coming within reach of a spirit structure wakes it: tell whoever listens (once per approach).
      if (spiritMotes) {
        const awake = new Set<number>();
        lanterns.forEach((l, k) => {
          const s = spiritMotes!.nearest(l, lanternUniforms.radius.value * 0.8);
          if (!s) return;
          awake.add(k);
          if (!spiritAwake.has(k)) dressing.onSpiritWake?.(s);
        });
        spiritAwake = awake;
      }
      lanternLights.update(lanterns, t);
      swayTrees(trees, t, grass.wind.value);
      grass.setTramplers(critters ? critters.tramplers(driftlings, MAX_TRAMPLERS) : driftlings);
      grass.compute(renderer);
      themeUpdate(dt);
      hanging.update(t);
      forestLife?.update(t, dt);
      movers(dt);
      cloudGardens?.update(dt);
      grotto?.update(t, rig.camera.position);
      tickCaverns(t);
      caverns?.update(t, dt);
      butterflies.update(t, dt, driftlings);
      critters?.update(t, dt, driftlings);
      if (++fireflyTick % 3 === 0) fireflies.attract = shell.pickGround(cursor);
    },
    /**
     * Take the island out of the scene and free all it holds: its terrain too, unless a later
     * dressing has taken it over (`DressOptions.terrain`).
     */
    dispose() {
      stopLight();
      setLanterns([]);
      unsetGround();
      // Still ours (no later dressing took it over): the terrain goes too.
      if (terrain.group.parent === root) {
        const chunks = new Set<Object3D>(terrain.chunks);
        if (rig.occluders.every((c) => chunks.has(c))) rig.occluders = [];
        terrain.dispose();
      }
      spiritTerrain?.dispose();
      extras?.dispose?.();
      grass.dispose();
      disposeObject(root);
    },
  };
  return dressing;
}

export type Dressing = Awaited<ReturnType<typeof dressIsland>>;

/**
 * Merge the island's already-merged batches of living kit materials (world/kitLife.ts) into one
 * per material, and free the batches they replace (never a kit's own geometry).
 */
/** Merge every still mesh drawn with a kit's shared material under root into one batch per material. */
function mergeKitParts(root: Object3D) {
  const kit = (m: Mesh) => !Array.isArray(m.material) && kitShared.has(m.material);
  const was: Mesh[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && kit(m)) was.push(m);
  });
  mergeStatic(root, { filter: kit });
  for (const m of was) if (!m.parent && !kitShared.has(m.geometry)) m.geometry.dispose();
}

function mergeLiving(root: Object3D) {
  const was: Mesh[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && isLiving(m.material)) was.push(m);
  });
  mergeStatic(root, { filter: (m) => isLiving(m.material) });
  for (const m of was) if (!m.parent && !kitShared.has(m.geometry)) m.geometry.dispose();
}
