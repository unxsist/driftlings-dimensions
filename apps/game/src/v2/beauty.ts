import { CatmullRomCurve3, Vector2, Vector3 } from "three/webgpu";
import { groundHeight } from "@lr/levels2";
import { createRenderer } from "./gfx/renderer";
import { buildMeadowWorld } from "./world/world";
import { LemmingParade } from "./actors/lemmings";
import { STRIDE_BY_MODEL } from "./actors/simLemmings";
import { debugPanel } from "./debugPanel";

const canvas = document.getElementById("c") as HTMLCanvasElement;
const { renderer, webgpu } = await createRenderer(canvas);
const q = new URLSearchParams(location.search);

// Felt lemmings strolling a loop: over the bridge, round the north meadow, back across the
// stepping stones and under the stone arch. (The Gate 1 stand-in for the simulation.)
const loop = [[20, 33], [26.8, 30.4], [30.2, 27.6], [29, 24.6], [27.6, 21.2], [27.2, 19.2], [30.5, 17.4], [36, 16.4], [40, 18.6], [40.6, 20.5], [41.1, 22.2], [40.6, 24.8], [37.2, 28.6], [36.6, 33.4], [37, 36.3], [32, 37.6], [24, 37.3], [17, 36.4], [14.5, 34.5]].map(([x, z]) => new Vector3(x, 14, z));
const pathLine = new CatmullRomCurve3(loop, true, "centripetal", 0.5).getSpacedPoints(200);

const world = await buildMeadowWorld({ renderer, webgpu, bridge: true, paths: [pathLine], overview: new Vector3(32, 11, 22) });
const { rig, look } = world;

const model = await LemmingParade.load(q.get("model") ? `/assets/${q.get("model")}.glb` : "/assets/lemming.glb");
const parade = new LemmingParade(model, loop, world.walkables, Number(q.get("lemmings") ?? 10), groundHeight);
parade.speedScale = 1.15;
parade.stride = STRIDE_BY_MODEL[q.get("model") ?? "lemming"] ?? 0.1;
world.scene.add(parade.group);

// ─── Interaction ───────────────────────────────────────────────────────────
const mouse = new Vector2(2, 2);
let carveMode = false;
let follow = -1;
let drag: { x: number; y: number; moved: number } | null = null;
const toNdc = (e: { clientX: number; clientY: number }) => new Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
function carve(p: Vector3, r = 1.3) {
  world.terrain.carve(p.x, p.y, p.z, r);
  world.grass.addHole(p, r);
  world.dirt.burst(p);
  world.birds.scatter(p);
}
canvas.addEventListener("pointerdown", (e) => (drag = { x: e.clientX, y: e.clientY, moved: 0 }));
addEventListener("pointerup", (e: PointerEvent) => {
  if (drag && drag.moved < 5 && carveMode) {
    const hit = world.pickGround(toNdc(e));
    if (hit) carve(hit);
  }
  drag = null;
});
addEventListener("pointermove", (e: PointerEvent) => {
  mouse.copy(toNdc(e));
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
  let best = -1, bd = 60 ** 2;
  parade.positions().forEach((p, i) => {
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

debugPanel(
  [
    { key: "speed", label: "Walk speed", min: 0.2, max: 2.5, step: 0.05, value: 1.15, onInput: (v) => (parade.speedScale = v) },
    { key: "tod", label: "Time of day", min: 0, max: 1, step: 0.01, value: 0.53, onInput: world.setTimeOfDay },
    { key: "zoom", label: "Zoom", min: 0, max: 1, step: 0.01, value: rig.zoomGoal, onInput: (v) => (rig.zoomGoal = v) },
    { key: "tilt", label: "Tilt-shift", min: 0, max: 1.5, step: 0.05, value: look.tilt.value, onInput: (v) => (look.tilt.value = v) },
    { key: "bloom", label: "Bloom", min: 0, max: 2.5, step: 0.05, value: look.bloomStrength.value, onInput: (v) => (look.bloomStrength.value = v) },
    { key: "rays", label: "God rays", min: 0, max: 2, step: 0.05, value: look.godrays.value, onInput: (v) => (look.godrays.value = v) },
  ],
  [
    { label: "Carve", onClick: (b) => { carveMode = !carveMode; b.classList.toggle("on", carveMode); canvas.style.cursor = carveMode ? "crosshair" : "default"; } },
    { label: "Wind", onClick: (b) => { world.grass.wind.value = world.grass.wind.value > 1 ? 1 : 2.5; b.classList.toggle("on", world.grass.wind.value > 1); } },
  ],
);

const w = window as unknown as Record<string, unknown>;
w.__v2 = {
  ...world, sunDir: world.sunDir, walkerYaw: (i: number) => parade.yawOf(i), freezeParade: (on: boolean) => (parade.frozen = on),
  carve: (x: number, y: number, z: number, r: number) => carve(new Vector3(x, y, z), r), get parade() { return parade; },
};

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  parade.update(t, dt);
  world.update(t, dt, parade.positions(), mouse);
  world.buds.update(parade.positions(), dt);
  if (follow >= 0) {
    const p = parade.positions()[follow]!;
    rig.focusOn(p.clone().setY(p.y + 0.4));
  }
  world.render();
});
