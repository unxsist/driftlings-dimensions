import { Color, DirectionalLight, HemisphereLight, PMREMGenerator, Scene, Vector3 } from "three/webgpu";
import { color, exponentialHeightFogFactor, fog, float, rangeFogFactor } from "three/tsl";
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
scene.fogNode = fog(haze, (rangeFogFactor(float(140), float(520)) as any).mul(0.85).max(exponentialHeightFogFactor(float(0.0035), float(3))));

const terrain = new Terrain();
scene.add(terrain.group);

const rig = new CameraRig();
rig.setOverview(center.clone().setY(12));

await terrain.ready;

// Felt lemmings strolling a loop (through the stone arch) until the real sim arrives.
const model = await LemmingParade.load("/assets/lemming.glb");
const loop = [[20, 33], [28, 31], [35.3, 30.6], [36.6, 33.4], [37, 36.3], [32, 37.6], [24, 37.3], [17, 36.4], [14.5, 34.5]].map(([x, z]) => new Vector3(x, 14, z));
const parade = new LemmingParade(model, loop, terrain.chunks, Number(q.get("lemmings") ?? 9), groundHeight);
scene.add(parade.group);

// Lush grass over every gentle soil slope, kept out of the stream, mown short along the footpath.
const pathPts = parade.pathSamples.filter((_, i) => i % 6 === 0);
const pathDist = (x: number, z: number) => {
  let d = Infinity;
  for (const p of pathPts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
  return Math.sqrt(d);
};
const scattered = scatterGrass(terrain.initial, Number(q.get("grass") ?? 150), (x, _y, z) => streamDist(x, z).d < 1.6, (x, z) => Math.min(1, Math.max(0, (pathDist(x, z) - 0.45) / 1.1)));
const grass = new Grass(scattered.blades, scattered.shapes);
grass.sunDir.value.copy(sunDir);
scene.add(grass.mesh);
console.log(`[grass] ${scattered.blades.length / 4} blades`);

// A sea of golden clouds below, and a second, higher wisp layer far out.
scene.add(makeCloudSea(center.x, center.z, -38));

// The brook: follows the channel, then tips over the edge as a waterfall.
const streamPts: Vector3[] = [];
for (const [x, z] of STREAM.slice(0, -1)) streamPts.push(new Vector3(x, waterLevel(x, z), z));
const lip = STREAM[STREAM.length - 2]!;
const lipY = waterLevel(lip[0], lip[1]);
for (let k = 1; k <= 7; k++) streamPts.push(new Vector3(lip[0] + 1.2 + k * 0.55, lipY - Math.pow(k, 1.9) * 0.55, lip[1] - 0.2 - k * 0.05));
const edgeT = 0.82;
const stream = makeStream(streamPts, (t) => (t < edgeT ? 1.15 + 0.3 * Math.sin(t * 17) : 1.0 + (t - edgeT) * 2.5), edgeT);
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
const mist = new Mist(90, () => {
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

// Minimal controls for now: drag to orbit, wheel to zoom.
let drag: { x: number; y: number } | null = null;
canvas.addEventListener("pointerdown", (e) => (drag = { x: e.clientX, y: e.clientY }));
addEventListener("pointerup", () => (drag = null));
addEventListener("pointermove", (e: PointerEvent) => {
  if (!drag) return;
  rig.yaw -= (e.clientX - drag.x) * 0.005;
  rig.pitchBias = Math.max(-0.3, Math.min(0.6, rig.pitchBias + (e.clientY - drag.y) * 0.003));
  drag = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  rig.zoomGoal = Math.max(0, Math.min(1, rig.zoomGoal - e.deltaY * 0.0008));
}, { passive: false });

const w = window as unknown as Record<string, unknown>;
w.__v2 = { rig, look, terrain, scene, renderer, sun, sky, grass, get parade() { return parade; } };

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
  grass.setTramplers(parade.positions());
  pipeline.render();
});
void Color;
