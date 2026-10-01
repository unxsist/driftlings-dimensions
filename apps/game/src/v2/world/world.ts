import { Color, DirectionalLight, HemisphereLight, PMREMGenerator, Raycaster, Scene, Vector2, Vector3, Vector4, type Object3D, type WebGPURenderer, Group } from "three/webgpu";
import { color, exponentialHeightFogFactor, fog, float, rangeFogFactor, uniform } from "three/tsl";
import { fbm } from "@driftlings/field";
import { makeSky } from "./sky";
import { Post, look } from "../gfx/pipeline";
import { CameraRig } from "../gfx/cameraRig";
import { Terrain } from "../terrain/terrain";
import { cutaway } from "../gfx/cutaway";
import { terrainLook } from "../terrain/terrainMaterial";
import { LanternLights, MAX_LANTERNS, SpiritMotes, lanternUniforms, spiritMaterial } from "./spirit";
import { makeCloudSea } from "./cloudSea";
import { Fireflies, Motes } from "./particles";
import { heightOf, loadRocks, loadTree, placeTree, swayTrees, type Tree } from "./props";
import { Birds } from "./birds";
import { BloomFlowers, Butterflies, loadBridge, makeFlowers, makeMushrooms } from "./decor";
import { Grass, scatterGrass } from "./grass";
import { Dirt } from "./dirt";
import type { WorldDef } from "./worldDefs";
import { applyPalette, palette, themeOf } from "./theme";
import { nightSky, scatterTheme, themedBigs, tintRock } from "./themeDecor";
import { mergeStatic } from "../gfx/mergeStatic";
import { installLocalLights, syncLocalLights } from "../gfx/localLights";

export interface WorldOptions {
  renderer: WebGPURenderer;
  webgpu: boolean;
  /** Include the decorative footbridge (the beauty scene) or leave the brook open (the level). */
  bridge: boolean;
  /** Footpaths to mow through the grass (lines of points in world units). */
  paths: Vector3[][];
  overview: Vector3;
  grassDensity?: number;
  /** The level has lantern-bearers: give their lanterns real lights. (Every point light costs
   * every lit pixel, lit or not, so levels without lanterns go without.) */
  lanterns?: boolean;
}

/**
 * A floating-island world: sky, lights, haze, baked sculpted terrain, grass, flowers, trees,
 * mushrooms and all the ambient life, dressed per level by its WorldDef.
 */
export async function buildWorld(o: WorldOptions, def: WorldDef) {
  const { renderer } = o;
  const SIZE = def.size, groundHeight = def.heightAt;
  const theme = themeOf(def.theme);
  applyPalette(theme);
  terrainLook.stoneMoss.value = def.stoneMoss ?? theme.stoneMoss;
  const q = new URLSearchParams(location.search);
  const scene = new Scene();
  installLocalLights(renderer, scene);
  const sunAz = Number(q.get("sunAz") ?? def.sun.az), sunEl = Number(q.get("sunEl") ?? def.sun.el);
  const sunDir = new Vector3(Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), Math.cos(sunAz) * Math.cos(sunEl)).normalize();

  const sky = makeSky(sunDir);
  sky.below.value.set(theme.sky.below);
  scene.add(sky.mesh);
  if (theme.night) scene.add(nightSky(sunDir));
  {
    const envScene = new Scene();
    envScene.add(makeSky(sunDir).mesh);
    scene.environment = new PMREMGenerator(renderer).fromScene(envScene, 0.02).texture;
    scene.environmentIntensity = 0.55;
  }
  const hemi = new HemisphereLight("#ffe2c2", "#7a5f8a", 0.75);
  scene.add(hemi);
  const sun = new DirectionalLight("#ffc07a", 5.5);
  const center = new Vector3(SIZE[0] / 2, 12, SIZE[2] / 2);
  sun.position.copy(center).addScaledVector(sunDir, 60);
  sun.target.position.copy(center);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -40;
  sc.right = sc.top = 40;
  sc.near = 1;
  sc.far = 160;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  const hazeAmt = uniform(0.85 * theme.haze);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  scene.fogNode = fog(palette.fog, (rangeFogFactor(float(140), float(520)) as any).mul(hazeAmt).max((exponentialHeightFogFactor(float(0.0035), float(3)) as any).mul(hazeAmt)));

  // Start parsing the models while the terrain is baked and meshed (they're downloading already).
  const treeP = loadTree(), bigsP = themedBigs(theme), rockP = loadRocks();
  const fieldBytes = await def.field;
  const spiritBytes = def.spiritFieldUrl ? new Uint8Array(await (await fetch(def.spiritFieldUrl)).arrayBuffer()) : null;
  const terrain = new Terrain(fieldBytes.slice());
  scene.add(terrain.group);
  // Spirit levels: the spirit structures, meshed like terrain and drawn as aurora glass.
  const spiritTerrain = spiritBytes ? new Terrain(spiritBytes.slice()) : null;
  let spiritMotes: SpiritMotes | null = null;
  const lanternLights = new LanternLights(o.lanterns ? 4 : 0);
  scene.add(lanternLights.group);
  if (spiritTerrain) {
    spiritTerrain.setGhost(true, spiritMaterial());
    scene.add(spiritTerrain.group);
    await spiritTerrain.ready;
    const seeds: Vector3[] = [];
    for (const m of spiritTerrain.initial) for (let v = 0; v < m.positions.length; v += 3 * 7) if (m.normals[v + 1]! > 0.5) seeds.push(new Vector3(m.positions[v]!, m.positions[v + 1]!, m.positions[v + 2]!));
    spiritMotes = new SpiritMotes(seeds);
    scene.add(spiritMotes.fx.mesh);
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
  const rig = new CameraRig();
  terrain.onUpdate = () => (rig.occluders = terrain.chunks);
  rig.setOverview(o.overview);
  await terrain.ready;

  const walkables: Object3D[] = [...terrain.chunks];
  if (o.bridge) {
    const { bridge } = await loadBridge();
    bridge.position.set(29, groundHeight(29, 24.6) - 0.12, 24.6);
    bridge.rotation.y = -1.21;
    bridge.scale.setScalar(1.15);
    scene.add(bridge);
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
  scene.add(statics);
  for (const [x, z, h, rot, seed] of def.trees) {
    const big = bigs?.(seed, h);
    if (big) {
      big.position.set(x, groundHeight(x, z) - 0.1, z);
      big.rotation.y = rot;
      statics.add(big);
      continue;
    }
    const tr = placeTree(treeSrc, new Vector3(x, groundHeight(x, z) - 0.15, z), h / treeH, rot, seed);
    trees.push(tr);
    scene.add(tr.group);
  }
  const rockSrc = await rockP;
  let rs = 7;
  const rr = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  const pathPts = o.paths.flat();
  const pathDist = (x: number, z: number) => {
    let d = Infinity;
    for (const p of pathPts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
    return Math.sqrt(d);
  };
  if (theme.rockTint !== "#ffffff") for (const r of rockSrc) tintRock(r, theme.rockTint);
  for (const [x, z, sc] of def.rocks(rr, pathDist)) {
    const r = rockSrc[Math.floor(rr() * rockSrc.length)]!.clone();
    r.position.set(x, groundHeight(x, z) - 0.08, z);
    r.scale.setScalar(sc);
    r.rotation.y = rr() * 6.28;
    statics.add(r);
  }
  mergeStatic(statics);

  // Grass is scattered at the densest setting; the density setting draws a share of it.
  const GRASS_MAX = 1.5;
  const scattered = scatterGrass(terrain.initial, Math.round((o.grassDensity ?? Number(q.get("grass") ?? 150)) * GRASS_MAX), def.grassExclude, (x, z) => Math.min(1, Math.max(0, (pathDist(x, z) - 0.45) / 1.1)), def.steepGrass);
  const grass = new Grass(scattered.blades, scattered.shapes, o.webgpu);
  grass.setDensity(theme.grassK / GRASS_MAX);
  grass.sunDir.value.copy(sunDir);
  scene.add(grass.mesh);

  const flowerSpots: { p: Vector3; s: number; kind: number }[] = [];
  for (let i = 0; i < scattered.blades.length; i += 4 * 7) {
    const x = scattered.blades[i]!, y = scattered.blades[i + 1]!, z = scattered.blades[i + 2]!;
    const drift = fbm(x * 0.13, 0, z * 0.13, 3);
    const nearPath = pathDist(x, z);
    const chance = (drift > 0.56 ? (drift - 0.56) * 5 : 0) + (nearPath > 0.7 && nearPath < 1.8 ? 0.35 : 0);
    if (((x * 928.37 + z * 311.9) % 1 + 1) % 1 < chance) flowerSpots.push({ p: new Vector3(x, y, z), s: 1.1 + ((x * 17.3) % 1 + 1) % 1 * 0.9, kind: Math.floor((drift * 97) % 3) });
  }
  // Along the driftlings' way some flowers wait as buds and open as driftlings pass.
  const budSpots: typeof flowerSpots = [];
  for (let i = 0; i < scattered.blades.length && budSpots.length < 140; i += 4 * 3) {
    const x = scattered.blades[i]!, y = scattered.blades[i + 1]!, z = scattered.blades[i + 2]!;
    const d = pathDist(x, z);
    if (d > 0.55 && d < 1.5 && ((x * 517.3 + z * 91.7) % 1 + 1) % 1 < 0.22) budSpots.push({ p: new Vector3(x, y, z), s: 1.2 + ((x * 7.7) % 1 + 1) % 1 * 0.7, kind: Math.floor(((x * 3.1 + z * 5.3) % 3 + 3) % 3) });
  }
  const buds = await BloomFlowers.create(budSpots);
  scene.add(buds.group);
  const flowers = await makeFlowers(flowerSpots);
  scene.add(flowers);

  const mushSpots: { p: Vector3; s: number; kind: number; rot: number }[] = [];
  for (const [cx, cz, n] of def.mushrooms) {
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + cx, r = 0.4 + (k % 3) * 0.35;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      mushSpots.push({ p: new Vector3(x, groundHeight(x, z) - 0.03, z), s: 1.4 + (k % 4) * 0.35, kind: k % 3, rot: a });
    }
  }
  const mushrooms = await makeMushrooms(mushSpots);
  scene.add(mushrooms.group);

  const themeUpdate = await scatterTheme(scene, theme, def, pathDist);
  const butterflies = await Butterflies.create(Array.from({ length: theme.butterflies ? 14 : 0 }, (_, i) => {
    const sp = flowerSpots[(i * 97) % Math.max(1, flowerSpots.length)]?.p ?? center;
    return sp.clone().setY(sp.y + 1.1);
  }));
  scene.add(butterflies.group);

  scene.add(makeCloudSea(center.x, center.z, -18));
  const extras = def.extras?.(scene);

  const onIsland = () => {
    for (;;) {
      const { cx, cz, rx, rz } = def.island;
      const x = cx + (Math.random() - 0.5) * 2 * rx, z = cz + (Math.random() - 0.5) * 2 * rz;
      if (Math.hypot((x - cx) / rx, (z - cz) / rz) < 1) return new Vector3(x, groundHeight(x, z) + 0.6 + Math.random() * 2.5, z);
    }
  };
  const fireflies = new Fireflies(theme.fireflies[0], onIsland);
  scene.add(fireflies.fx.mesh);
  const motes = new Motes(420, center.clone().setY(14), new Vector3(SIZE[0], 10, SIZE[2]));
  motes.tint = theme.motes;
  scene.add(motes.fx.mesh);
  const dirt = new Dirt();
  scene.add(dirt.fx.mesh);
  const birds = new Birds(center);
  scene.add(birds.group);

  rig.update(0.016);
  renderer.render(scene, rig.camera);
  const pipeline = new Post(renderer, scene, rig.camera, sun, o.webgpu);

  addEventListener("resize", () => {
    renderer.setSize(innerWidth, innerHeight, false);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
  });

  const dayCols = { zen: new Color(theme.sky.day.zen), mid: new Color(theme.sky.day.mid), hor: new Color(theme.sky.day.hor) };
  const duskCols = { zen: new Color(theme.sky.dusk.zen), mid: new Color(theme.sky.dusk.mid), hor: new Color(theme.sky.dusk.hor) };
  function setTimeOfDay(tod: number) {
    const el = -0.06 + tod * 0.9;
    const d = new Vector3(Math.sin(sunAz) * Math.cos(el), Math.sin(el), Math.cos(sunAz) * Math.cos(el)).normalize();
    sunDir.copy(d);
    sky.sun.value.copy(d);
    sun.position.copy(center).addScaledVector(d, 60);
    const k = Math.min(1, Math.max(0, (tod - 0.05) / 0.5));
    sky.zenith.value.lerpColors(duskCols.zen, dayCols.zen, k);
    sky.mid.value.lerpColors(duskCols.mid, dayCols.mid, k);
    sky.horizon.value.lerpColors(duskCols.hor, dayCols.hor, k);
    sun.intensity = (0.4 + 5.1 * k) * theme.sunK;
    sun.color.setHSL(0.07 + 0.03 * k, 0.9 - 0.3 * Math.max(0, tod - 0.5), 0.6 + 0.15 * k);
    if (theme.sunColor) sun.color.set(theme.sunColor);
    hemi.intensity = (0.35 + 0.45 * k) * theme.hemiK;
    hemi.color.lerpColors(new Color("#8a7ab8"), new Color(theme.hemi[0]), k);
    hemi.groundColor.set(theme.hemi[1]);
    fireflies.fx.intensity.value = (0.3 + (1 - k) * 2.5) * theme.fireflies[1];
    mushrooms.setGlow(Math.max((1 - k) * 1.6, theme.mushroomGlow));
    grass.sunDir.value.copy(d);
  }
  // Daytime worlds sit in the golden hour at the latest (the logo's sunset); night stays night.
  const tod = def.sun.tod ?? theme.tod;
  setTimeOfDay(Number(q.get("tod") ?? (!theme.night && tod > 0.3 ? Math.min(tod, 0.5) : tod)));

  const ray = new Raycaster();
  /** Terrain point under a screen position (NDC). */
  function pickGround(ndc: Vector2): Vector3 | null {
    ray.setFromCamera(ndc, rig.camera);
    return ray.intersectObjects(terrain.chunks, false)[0]?.point ?? null;
  }

  let fireflyTick = 0;
  function update(t: number, dt: number, driftlings: Vector3[], cursor: Vector2) {
    rig.update(dt);
    look.focusDistance.value = rig.camera.position.distanceTo(rig.target);
    // The cutaway window follows what the camera looks at; wider when zoomed out.
    cutaway.focus.value.set(rig.target.x, rig.target.y + 0.45, rig.target.z);
    cutaway.camera.value.copy(rig.camera.position);
    cutaway.radius.value = 3 - 1.4 * rig.zoom;
    const zc = Math.min(1, Math.max(0, (rig.zoom - 0.6) / 0.35));
    look.close.value = zc * zc * (3 - 2 * zc);
    fireflies.update(t, dt);
    motes.update(t);
    extras?.update(dt);
    spiritMotes?.update(dt, lanterns, lanternUniforms.radius.value);
    // A lantern coming within reach of a spirit structure wakes it: tell whoever listens (once per approach).
    if (spiritMotes) {
      const awake = new Set<number>();
      lanterns.forEach((l, k) => {
        const s = spiritMotes!.nearest(l, lanternUniforms.radius.value * 0.8);
        if (!s) return;
        awake.add(k);
        if (!spiritAwake.has(k)) api.onSpiritWake?.(s);
      });
      spiritAwake = awake;
    }
    lanternLights.update(lanterns, t);
    swayTrees(trees, t, grass.wind.value);
    grass.setTramplers(driftlings);
    grass.compute(renderer);
    dirt.update(dt);
    themeUpdate(dt);
    birds.update(t, dt);
    butterflies.update(t, dt, driftlings);
    if (++fireflyTick % 3 === 0) fireflies.attract = pickGround(cursor);
  }

  const api = {
    scene, rig, sun, sky, terrain, spiritTerrain, spiritBytes, setLanterns, grass, dirt, birds, buds, look, pipeline, sunDir, center, walkables, setTimeOfDay, pickGround, update,
    lowHaze: () => (hazeAmt.value = 0.35),
    /** Haze/fog amount (0 … 1.5 × the default). */
    setHaze: (k: number) => (hazeAmt.value = 0.85 * k),
    /** Grass density as a share of the default (0.2 … 1.5). */
    setGrass: (k: number) => grass.setDensity((k * theme.grassK) / GRASS_MAX),
    render: () => {
      syncLocalLights(scene, rig.camera);
      pipeline.render();
    },
    /** Called when a lantern first wakes a spirit structure (with a point on it). */
    onSpiritWake: undefined as ((at: Vector3) => void) | undefined,
  };
  return api;
}

export type World = Awaited<ReturnType<typeof buildWorld>>;
