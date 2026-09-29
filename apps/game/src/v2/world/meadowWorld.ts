import { Color, DirectionalLight, HemisphereLight, PMREMGenerator, Raycaster, Scene, Vector2, Vector3, type Object3D, type WebGPURenderer } from "three/webgpu";
import { color, exponentialHeightFogFactor, fog, float, rangeFogFactor, uniform } from "three/tsl";
import { fbm } from "@lr/field";
import { RIDGE, SIZE, STREAM, groundHeight, streamDist, waterLevel } from "@lr/levels2";
import { makeSky } from "./sky";
import { buildPipeline, look } from "../gfx/pipeline";
import { CameraRig } from "../gfx/cameraRig";
import { Terrain } from "../terrain/terrain";
import { makeStream } from "./water";
import { makeCloudSea } from "./cloudSea";
import { Fireflies, Mist, Motes } from "./particles";
import { heightOf, loadRocks, loadTree, placeTree, swayTrees, type Tree } from "./props";
import { Birds } from "./birds";
import { Butterflies, loadBridge, makeFlowers, makeMushrooms } from "./decor";
import { Grass, scatterGrass } from "./grass";
import { Dirt } from "./dirt";
import fieldUrl from "@lr/levels2/baked/meadow-brook.lrf?url";

export interface WorldOptions {
  renderer: WebGPURenderer;
  webgpu: boolean;
  /** Include the decorative footbridge (the beauty scene) or leave the brook open (the level). */
  bridge: boolean;
  /** Footpaths to mow through the grass (lines of points in world units). */
  paths: Vector3[][];
  overview: Vector3;
  grassDensity?: number;
}

/**
 * The Meadow Brook world: sky, lights, haze, baked sculpted terrain, brook and waterfall,
 * grass, flowers, trees, mushrooms and all the ambient life. Shared by the beauty scene
 * and the playable level.
 */
export async function buildMeadowWorld(o: WorldOptions) {
  const { renderer } = o;
  const q = new URLSearchParams(location.search);
  const scene = new Scene();
  const sunAz = Number(q.get("sunAz") ?? 0.15), sunEl = Number(q.get("sunEl") ?? 0.42);
  const sunDir = new Vector3(Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), Math.cos(sunAz) * Math.cos(sunEl)).normalize();

  const sky = makeSky(sunDir);
  scene.add(sky.mesh);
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

  const hazeAmt = uniform(0.85);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  scene.fogNode = fog(color("#f3dcc4"), (rangeFogFactor(float(140), float(520)) as any).mul(hazeAmt).max((exponentialHeightFogFactor(float(0.0035), float(3)) as any).mul(hazeAmt)));

  const fieldBytes = new Uint8Array(await (await fetch(fieldUrl)).arrayBuffer());
  const terrain = new Terrain(fieldBytes.slice());
  scene.add(terrain.group);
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

  const treeSrc = await loadTree();
  const treeH = heightOf(treeSrc);
  const trees: Tree[] = [];
  for (const [x, z, h, rot, seed] of [[17, 13, 11, 0.4, 1], [44.5, 29, 6, 2.1, 2], [9, 21, 4.8, 4, 3]] as const) {
    const tr = placeTree(treeSrc, new Vector3(x, groundHeight(x, z) - 0.15, z), h / treeH, rot, seed);
    trees.push(tr);
    scene.add(tr.group);
  }
  const rockSrc = await loadRocks();
  let rs = 7;
  const rr = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  const pathPts = o.paths.flat();
  const pathDist = (x: number, z: number) => {
    let d = Infinity;
    for (const p of pathPts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
    return Math.sqrt(d);
  };
  for (let k = 0; k < 26; k++) {
    const [sx, sz] = STREAM[Math.floor(rr() * (STREAM.length - 2))]!;
    const side = rr() < 0.5 ? -1 : 1;
    const x = sx + (rr() - 0.5) * 4, z = sz + side * (1.7 + rr() * 1.2);
    if (pathDist(x, z) < 1) continue;
    const r = rockSrc[Math.floor(rr() * rockSrc.length)]!.clone();
    r.position.set(x, groundHeight(x, z) - 0.08, z);
    r.scale.setScalar(0.25 + rr() * 0.45);
    r.rotation.y = rr() * 6.28;
    scene.add(r);
  }

  const scattered = scatterGrass(terrain.initial, o.grassDensity ?? Number(q.get("grass") ?? 150), (x, _y, z) => streamDist(x, z).d < 1.6 || Math.hypot(x - 17, z - 13) < 0.9, (x, z) => Math.min(1, Math.max(0, (pathDist(x, z) - 0.45) / 1.1)), (x, _y, z) => Math.abs(z - RIDGE.z) < 2.2 && x > RIDGE.ax - 2 && x < RIDGE.bx + 2);
  const grass = new Grass(scattered.blades, scattered.shapes);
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
  scene.add(await makeFlowers(flowerSpots));

  const mushSpots: { p: Vector3; s: number; kind: number; rot: number }[] = [];
  for (const [cx, cz, n] of [[17.8, 14.2, 7], [16, 12.3, 5], [33.8, 31.2, 6], [39.9, 32.5, 4], [12.5, 30.3, 5], [45.4, 28, 5]] as const) {
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + cx, r = 0.4 + (k % 3) * 0.35;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      mushSpots.push({ p: new Vector3(x, groundHeight(x, z) - 0.03, z), s: 1.4 + (k % 4) * 0.35, kind: k % 3, rot: a });
    }
  }
  const mushrooms = await makeMushrooms(mushSpots);
  scene.add(mushrooms.group);

  const butterflies = await Butterflies.create(Array.from({ length: 14 }, (_, i) => {
    const sp = flowerSpots[(i * 97) % Math.max(1, flowerSpots.length)]?.p ?? center;
    return sp.clone().setY(sp.y + 1.1);
  }));
  scene.add(butterflies.group);

  scene.add(makeCloudSea(center.x, center.z, -18));
  const streamPts: Vector3[] = [];
  for (const [x, z] of STREAM.slice(0, -1)) streamPts.push(new Vector3(x, waterLevel(x, z), z));
  const lip = STREAM[STREAM.length - 2]!;
  const lipY = waterLevel(lip[0], lip[1]);
  for (let k = 1; k <= 9; k++) streamPts.push(new Vector3(lip[0] + 1.0 + Math.sqrt(k) * 1.1, lipY - Math.pow(k, 1.8) * 0.5, lip[1] - 0.2 - k * 0.04));
  const edgeT = 0.82;
  scene.add(makeStream(streamPts, (t) => (t < edgeT ? 1.15 + 0.3 * Math.sin(t * 17) : 1.15 + (t - edgeT) * 6), edgeT).mesh);

  const onIsland = () => {
    for (;;) {
      const x = center.x + (Math.random() - 0.5) * 40, z = center.z + (Math.random() - 0.5) * 30;
      if (Math.hypot((x - center.x) / 21, (z - center.z) / 15) < 1) return new Vector3(x, groundHeight(x, z) + 0.6 + Math.random() * 2.5, z);
    }
  };
  const fireflies = new Fireflies(140, onIsland);
  scene.add(fireflies.fx.mesh);
  const motes = new Motes(420, center.clone().setY(14), new Vector3(60, 10, 46));
  scene.add(motes.fx.mesh);
  const mist = new Mist(160, () => {
    const k = Math.random();
    return new Vector3(lip[0] + 2 + k * 3, lipY - k * 16, lip[1] - 0.5);
  });
  scene.add(mist.fx.mesh);
  const dirt = new Dirt();
  scene.add(dirt.fx.mesh);
  const birds = new Birds(center);
  scene.add(birds.group);

  rig.update(0.016);
  renderer.render(scene, rig.camera);
  const pipeline = buildPipeline(renderer, scene, rig.camera, sun, { godrays: o.webgpu });

  addEventListener("resize", () => {
    renderer.setSize(innerWidth, innerHeight, false);
    rig.camera.aspect = innerWidth / innerHeight;
    rig.camera.updateProjectionMatrix();
  });

  const dayCols = { zen: new Color("#6f9fd8"), mid: new Color("#f2b98f"), hor: new Color("#ffd9a8") };
  const duskCols = { zen: new Color("#1d2458"), mid: new Color("#7a4f9a"), hor: new Color("#f08a7a") };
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
    sun.intensity = 0.4 + 5.1 * k;
    sun.color.setHSL(0.07 + 0.03 * k, 0.9 - 0.3 * Math.max(0, tod - 0.5), 0.6 + 0.15 * k);
    hemi.intensity = 0.35 + 0.45 * k;
    hemi.color.lerpColors(new Color("#8a7ab8"), new Color("#ffe2c2"), k);
    fireflies.fx.intensity.value = 0.3 + (1 - k) * 2.5;
    mushrooms.setGlow((1 - k) * 1.6);
    grass.sunDir.value.copy(d);
  }
  setTimeOfDay(Number(q.get("tod") ?? 0.53));

  const ray = new Raycaster();
  /** Terrain point under a screen position (NDC). */
  function pickGround(ndc: Vector2): Vector3 | null {
    ray.setFromCamera(ndc, rig.camera);
    return ray.intersectObjects(terrain.chunks, false)[0]?.point ?? null;
  }

  let fireflyTick = 0;
  function update(t: number, dt: number, lemmings: Vector3[], cursor: Vector2) {
    rig.update(dt);
    const zc = Math.min(1, Math.max(0, (rig.zoom - 0.6) / 0.35));
    look.close.value = zc * zc * (3 - 2 * zc);
    fireflies.update(t, dt);
    motes.update(t);
    mist.update(dt);
    swayTrees(trees, t, grass.wind.value);
    grass.setTramplers(lemmings);
    dirt.update(dt);
    birds.update(t, dt);
    butterflies.update(t, dt, lemmings);
    if (++fireflyTick % 3 === 0) fireflies.attract = pickGround(cursor);
  }

  return {
    scene, rig, sun, sky, terrain, grass, dirt, birds, look, pipeline, sunDir, center, walkables, setTimeOfDay, pickGround, update,
    lowHaze: () => (hazeAmt.value = 0.35),
    render: () => pipeline.render(),
  };
}

export type MeadowWorld = Awaited<ReturnType<typeof buildMeadowWorld>>;
