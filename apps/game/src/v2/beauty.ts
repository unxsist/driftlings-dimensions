import { Color, DirectionalLight, HemisphereLight, PMREMGenerator, Scene, Vector3 } from "three/webgpu";
import { color, exponentialHeightFogFactor, fog, float, rangeFogFactor, uniform } from "three/tsl";
import { makeSky } from "./world/sky";
import { createRenderer } from "./gfx/renderer";
import { buildPipeline, look } from "./gfx/pipeline";
import { CameraRig } from "./gfx/cameraRig";
import { Terrain } from "./terrain/terrain";
import { SIZE, STREAM, groundHeight, streamDist, waterLevel } from "./scenes/meadowBrook";
import { makeStream } from "./world/water";
import { makeCloudSea } from "./world/cloudSea";
import { Fireflies, Mist, Motes } from "./world/particles";
import { LemmingParade } from "./actors/lemmings";
import { debugPanel } from "./debugPanel";
import { heightOf, loadRocks, loadTree, placeTree, swayTrees, type Tree } from "./world/props";
import { Raycaster, Vector2, Color as C3 } from "three/webgpu";
import { GlowParticles } from "./world/particles";
import { Birds } from "./world/birds";
import { Butterflies, loadBridge, makeFlowers, makeMushrooms } from "./world/decor";
import { fbm } from "@lr/field";
import { Grass, scatterGrass } from "./world/grass";

const canvas = document.getElementById("c") as HTMLCanvasElement;
const { renderer, webgpu } = await createRenderer(canvas);

const scene = new Scene();
// Warm three-quarter key light from behind the camera's left: long soft shadows toward
// the viewer's right, lit grass faces, and still low enough for golden-hour colour.
const q = new URLSearchParams(location.search);
const sunAz = Number(q.get("sunAz") ?? 0.15), sunEl = Number(q.get("sunEl") ?? 0.42);
const sunDir = new Vector3(Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), Math.cos(sunAz) * Math.cos(sunEl)).normalize();

// Sky: painterly golden-hour gradient with a sun halo (only the sun is hot enough to bloom).
const sky = makeSky(sunDir);
scene.add(sky.mesh);
// Environment lighting/reflections baked from the same sky, so water and glossy felt pick it up.
{
  const envScene = new Scene();
  const envSky = makeSky(sunDir);
  envScene.add(envSky.mesh);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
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

// Golden haze: distance fog plus low-lying height fog so the island floats in warm air.
const haze = color("#f3dcc4");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const hazeAmt = uniform(0.85);
scene.fogNode = fog(haze, (rangeFogFactor(float(140), float(520)) as any).mul(hazeAmt).max((exponentialHeightFogFactor(float(0.0035), float(3)) as any).mul(hazeAmt)));

const terrain = new Terrain();
scene.add(terrain.group);

const rig = new CameraRig();
terrain.onUpdate = () => (rig.occluders = terrain.chunks);
rig.setOverview(new Vector3(32, 11, 22));

await terrain.ready;

// A little wooden footbridge over the brook.
const { bridge } = await loadBridge();
const bc = new Vector3(29, 0, 24.6);
bridge.position.set(bc.x, groundHeight(bc.x, bc.z) - 0.12, bc.z);
bridge.rotation.y = -1.21;
bridge.scale.setScalar(1.15);
scene.add(bridge);

// Felt lemmings strolling a loop: over the bridge, round the north meadow, back across the
// stepping stones and under the stone arch. (A stand-in until the real sim arrives.)
const model = await LemmingParade.load("/assets/lemming.glb");
const loop = [[20, 33], [26.8, 30.4], [30.2, 27.6], [29, 24.6], [27.6, 21.2], [27.2, 19.2], [30.5, 17.4], [36, 16.4], [40, 18.6], [40.6, 20.5], [41.1, 22.2], [40.6, 24.8], [37.2, 28.6], [36.6, 33.4], [37, 36.3], [32, 37.6], [24, 37.3], [17, 36.4], [14.5, 34.5]].map(([x, z]) => new Vector3(x, 14, z));
const parade = new LemmingParade(model, loop, [...terrain.chunks, bridge], Number(q.get("lemmings") ?? 10), groundHeight);
scene.add(parade.group);

// Props: the hero tree on the hill (god rays through its crown), a smaller one by the falls, pebbles.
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
for (let k = 0; k < 26; k++) {
  const [sx, sz] = STREAM[Math.floor(rr() * (STREAM.length - 2))]!;
  const side = rr() < 0.5 ? -1 : 1;
  const x = sx + (rr() - 0.5) * 4, z = sz + side * (1.7 + rr() * 1.2);
  const r = rockSrc[Math.floor(rr() * rockSrc.length)]!.clone();
  r.position.set(x, groundHeight(x, z) - 0.08, z);
  r.scale.setScalar(0.25 + rr() * 0.45);
  r.rotation.y = rr() * 6.28;
  scene.add(r);
}

// Lush grass over every gentle soil slope, kept out of the stream, mown short along the footpath.
const pathPts = parade.pathSamples.filter((_, i) => i % 6 === 0);
const pathDist = (x: number, z: number) => {
  let d = Infinity;
  for (const p of pathPts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
  return Math.sqrt(d);
};
const scattered = scatterGrass(terrain.initial, Number(q.get("grass") ?? 150), (x, _y, z) => streamDist(x, z).d < 1.6 || Math.hypot(x - 17, z - 13) < 0.9, (x, z) => Math.min(1, Math.max(0, (pathDist(x, z) - 0.45) / 1.1)));
const grass = new Grass(scattered.blades, scattered.shapes);

// Flower drifts: noise-shaped patches of daisies, buttercups and bells, thicker along the path.
const flowerSpots: { p: Vector3; s: number; kind: number }[] = [];
for (let i = 0; i < scattered.blades.length; i += 4 * 7) {
  const x = scattered.blades[i]!, y = scattered.blades[i + 1]!, z = scattered.blades[i + 2]!;
  const drift = fbm(x * 0.13, 0, z * 0.13, 3);
  const nearPath = pathDist(x, z);
  const chance = (drift > 0.56 ? (drift - 0.56) * 5 : 0) + (nearPath > 0.7 && nearPath < 1.8 ? 0.35 : 0);
  if (((x * 928.37 + z * 311.9) % 1 + 1) % 1 < chance) flowerSpots.push({ p: new Vector3(x, y, z), s: 1.1 + ((x * 17.3) % 1 + 1) % 1 * 0.9, kind: Math.floor((drift * 97) % 3) });
}
scene.add(await makeFlowers(flowerSpots));
console.log(`[decor] ${flowerSpots.length} flowers`);

// Mushroom clusters around the tree roots, the arch and the rocks.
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

// Butterflies, big enough to notice.
const butterflies = await Butterflies.create(Array.from({ length: 14 }, (_, i) => {
  const sp = flowerSpots[(i * 97) % Math.max(1, flowerSpots.length)]?.p ?? center;
  return sp.clone().setY(sp.y + 1.1);
}));
scene.add(butterflies.group);
grass.sunDir.value.copy(sunDir);
scene.add(grass.mesh);
console.log(`[grass] ${scattered.blades.length / 4} blades`);

// A sea of golden clouds below, and a second, higher wisp layer far out.
scene.add(makeCloudSea(center.x, center.z, -18));

// The brook: follows the channel, then tips over the edge as a waterfall.
const streamPts: Vector3[] = [];
for (const [x, z] of STREAM.slice(0, -1)) streamPts.push(new Vector3(x, waterLevel(x, z), z));
const lip = STREAM[STREAM.length - 2]!;
const lipY = waterLevel(lip[0], lip[1]);
for (let k = 1; k <= 9; k++) streamPts.push(new Vector3(lip[0] + 1.0 + Math.sqrt(k) * 1.1, lipY - Math.pow(k, 1.8) * 0.5, lip[1] - 0.2 - k * 0.04));
const edgeT = 0.82;
const stream = makeStream(streamPts, (t) => (t < edgeT ? 1.15 + 0.3 * Math.sin(t * 17) : 1.15 + (t - edgeT) * 6), edgeT);
scene.add(stream.mesh);

// Glowing life: fireflies (follow the cursor), sunlit pollen, and waterfall mist.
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

// God rays sample the sun's shadow map, which only exists after a first render.
rig.update(0.016);
renderer.render(scene, rig.camera);
const pipeline = buildPipeline(renderer, scene, rig.camera, sun, { godrays: webgpu });

addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight, false);
  rig.camera.aspect = innerWidth / innerHeight;
  rig.camera.updateProjectionMatrix();
});

// ─── Interaction ───────────────────────────────────────────────────────────
const ray = new Raycaster();
const mouse = new Vector2(2, 2);
let carveMode = false;
let follow = -1;
let drag: { x: number; y: number; moved: number } | null = null;
canvas.addEventListener("pointerdown", (e) => (drag = { x: e.clientX, y: e.clientY, moved: 0 }));
addEventListener("pointerup", (e: PointerEvent) => {
  if (drag && drag.moved < 5 && carveMode) {
    const hit = pick(e);
    if (hit) {
      terrain.carve(hit.x, hit.y, hit.z, 1.3);
      grass.addHole(hit, 1.3);
      dirt.burst(hit);
      birds.scatter(hit);
    }
  }
  drag = null;
});
addEventListener("pointermove", (e: PointerEvent) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (!drag) return;
  drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
  rig.yaw -= (e.clientX - drag.x) * 0.005;
  rig.pitchBias = Math.max(-0.3, Math.min(0.6, rig.pitchBias + (e.clientY - drag.y) * 0.003));
  drag = { x: e.clientX, y: e.clientY, moved: drag.moved };
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  rig.zoomGoal = Math.max(0, Math.min(1, rig.zoomGoal - e.deltaY * 0.0008));
}, { passive: false });
canvas.addEventListener("dblclick", (e) => {
  const ps = parade.positions();
  let best = -1, bd = 60 ** 2;
  ps.forEach((p, i) => {
    const v = p.clone().setY(p.y + 0.5).project(rig.camera);
    const d = ((v.x * 0.5 + 0.5) * innerWidth - e.clientX) ** 2 + ((-v.y * 0.5 + 0.5) * innerHeight - e.clientY) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  follow = best === follow ? -1 : best;
  if (follow >= 0) rig.zoomGoal = Math.max(rig.zoomGoal, 0.85);
  else rig.focusOn(null);
});
function pick(e?: { clientX: number; clientY: number }): Vector3 | null {
  const m = e ? new Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1) : mouse;
  ray.setFromCamera(m, rig.camera);
  return ray.intersectObjects(terrain.chunks, false)[0]?.point ?? null;
}

// Dirt clumps for carving.
class Dirt {
  fx = new GlowParticles(160, false);
  vel = new Float32Array(160 * 3);
  life = new Float32Array(160).fill(9);
  n = 0;
  burst(at: Vector3) {
    for (let k = 0; k < 40; k++) {
      const i = this.n++ % 160;
      this.fx.pos.set([at.x, at.y + 0.3, at.z, 0.25], i * 4);
      this.vel.set([(Math.random() - 0.5) * 5, Math.random() * 5 + 2, (Math.random() - 0.5) * 5], i * 3);
      this.life[i] = 0;
    }
  }
  update(dt: number) {
    for (let i = 0; i < 160; i++) {
      this.life[i]! += dt;
      const l = this.life[i]!;
      this.vel[i * 3 + 1]! -= 12 * dt;
      for (let a = 0; a < 3; a++) this.fx.pos[i * 4 + a]! += this.vel[i * 3 + a]! * dt;
      this.fx.col.set([0.45, 0.3, 0.2, l < 1.2 ? 1 - l / 1.2 : 0], i * 4);
    }
    this.fx.commit();
  }
}
const dirt = new Dirt();
scene.add(dirt.fx.mesh);
const birds = new Birds(center);
scene.add(birds.group);

// ─── Time of day ─────────────────────────────────────────────────────────────
const dayCols = { zen: new C3("#6f9fd8"), mid: new C3("#f2b98f"), hor: new C3("#ffd9a8") };
const duskCols = { zen: new C3("#1d2458"), mid: new C3("#7a4f9a"), hor: new C3("#f08a7a") };
function setTimeOfDay(tod: number) {
  // tod: 0 = dusk/blue hour, 0.5 = golden hour, 1 = afternoon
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
  hemi.color.lerpColors(new C3("#8a7ab8"), new C3("#ffe2c2"), k);
  fireflies.fx.intensity.value = 0.3 + (1 - k) * 2.5;
  mushrooms.setGlow((1 - k) * 1.6);
  grass.sunDir.value.copy(d);
}

debugPanel(
  [
    { key: "speed", label: "Walk speed", min: 0.2, max: 2.5, step: 0.05, value: 1, onInput: (v) => (parade.speedScale = v) },
    { key: "tod", label: "Time of day", min: 0, max: 1, step: 0.01, value: 0.53, onInput: setTimeOfDay },
    { key: "zoom", label: "Zoom", min: 0, max: 1, step: 0.01, value: rig.zoomGoal, onInput: (v) => (rig.zoomGoal = v) },
    { key: "tilt", label: "Tilt-shift", min: 0, max: 1.5, step: 0.05, value: look.tilt.value, onInput: (v) => (look.tilt.value = v) },
    { key: "bloom", label: "Bloom", min: 0, max: 2.5, step: 0.05, value: look.bloomStrength.value, onInput: (v) => (look.bloomStrength.value = v) },
    { key: "rays", label: "God rays", min: 0, max: 2, step: 0.05, value: look.godrays.value, onInput: (v) => (look.godrays.value = v) },
  ],
  [
    { label: "Carve", onClick: (b) => { carveMode = !carveMode; b.classList.toggle("on", carveMode); canvas.style.cursor = carveMode ? "crosshair" : "default"; } },
    { label: "Wind", onClick: (b) => { grass.wind.value = grass.wind.value > 1 ? 1 : 2.5; b.classList.toggle("on", grass.wind.value > 1); } },
  ],
);
setTimeOfDay(Number(q.get("tod") ?? 0.53));

const w = window as unknown as Record<string, unknown>;
w.__v2 = { sunDir, lowHaze: () => (hazeAmt.value = 0.35), walkerYaw: (i: number) => parade.yawOf(i), freezeParade: (on: boolean) => (parade.frozen = on), setTimeOfDay, carve: (x: number, y: number, z: number, r: number) => { terrain.carve(x, y, z, r); grass.addHole(new Vector3(x, y, z), r); dirt.burst(new Vector3(x, y, z)); birds.scatter(new Vector3(x, y, z)); }, rig, look, terrain, scene, renderer, sun, sky, grass, get parade() { return parade; } };

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  rig.update(dt);
  const t = now / 1000;
  fireflies.update(t, dt);
  motes.update(t);
  mist.update(dt);
  parade.update(t, dt);
  swayTrees(trees, t, grass.wind.value);
  grass.setTramplers(parade.positions());
  dirt.update(dt);
  birds.update(t, dt);
  butterflies.update(t, dt, parade.positions());
  if (Math.floor(t * 20) !== Math.floor((t - dt) * 20)) fireflies.attract = pick();
  if (follow >= 0) rig.focusOn(parade.positions()[follow]!.clone().setY(parade.positions()[follow]!.y + 0.4));
  // The tilt-shift band follows the focus: the followed lemming or screen centre.
  look.focusY.value = 0.5;
  pipeline.render();
});
void Color;
