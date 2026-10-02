import { Vector3 } from "three/webgpu";
import type { Input, Skill } from "@driftlings/pathsim";
import { parseSpec } from "@driftlings/levels3";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { SimDriftlings } from "./actors/simDriftlings";
import { bindSettings } from "./ui/applySettings";
import { levelNames, levelText, loadLevelFromText } from "./path/levelWorld";
import { loading } from "./ui/loading";
import { preload } from "./gfx/assets";
import { worldModels } from "./world/themeDecor";
import { themeOf } from "./world/theme";
import { PlayControls } from "./play/controls";
import { PlaySession } from "./play/session";
import { landmarksOf } from "./world/village";
import type { AttachOptions, PlayMode } from "./play/types";

/**
 * The play page: which level the URL asks for (`?level=` a campaign number or name, `?file=` any
 * level file), its island built and dressed, and a play session on it. `window.__v2` is the
 * debug handle the capture scripts drive.
 */
const q = new URLSearchParams(location.search);

// ─── Level ──────────────────────────────────────────────────────────────────
const names = levelNames();
const levelIndex = (() => {
  const key = q.get("level");
  if (!key) return 0;
  const n = Number(key);
  if (Number.isInteger(n) && n >= 1 && n <= names.length) return n - 1;
  return Math.max(0, names.findIndex((m) => m.includes(key.toLowerCase())));
})();
// ?file= plays any level file (from the level-graph page), campaign or not: as a community level.
const fileName = q.get("file") ?? names[levelIndex]!;
const mode: PlayMode = q.get("file") ? "community" : "campaign";
const text = levelText(fileName);
// Start every model downloading before anything else, then build the level while they arrive.
const load = loading({ gpu: 1, models: 4, level: 2, world: 3, actors: 1, shaders: 2 });
preload([...worldModels(themeOf(parseSpec(text).world)), "/assets/bridge.glb"]);
const stopModels = load.models("models");
load.begin("level", "Growing the island");
const { gen, field, def } = loadLevelFromText(fileName, text);
load.end("level");
const level = gen.level;
document.title = `${level.name} · Driftlings: Dimensions`;

const canvas = document.getElementById("c") as HTMLCanvasElement;
load.begin("gpu");
const { renderer, webgpu } = await createRenderer(canvas);
load.end("gpu");
// Worn trails along every path on the ground (grass stays short there).
const trails = gen.compiled.edges.filter((e) => (e.kind === "walk" || e.kind === "tunnel" || e.kind === "blast") && !e.cave).map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
const isl = gen.decor.island;
const overview = new Vector3(isl.cx, def.heightAt(isl.cx, isl.cz), isl.cz);
const modelUrl = `/assets/${q.get("model") ?? "driftling"}.glb`;
const driftlingsP = SimDriftlings.create(modelUrl);
load.begin("world", "Planting the island");
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: trails, overview, lanterns: (level.skills.lantern ?? 0) > 0, landmarks: landmarksOf(level) }, def);
load.end("world");
/** The pristine baked terrain (restart and rewind start from it). */
const fieldBytes = await field;
load.begin("actors", "Waking the Driftlings");
const gate = bindSettings({ renderer, sun: world.sun, post: world.pipeline, world });
const { rig } = world;
rig.yaw = 0.8;
rig.pitchBias = 0.12;
const controls = new PlayControls(canvas, world, def, gate);
rig.zoomGoal = rig.zoom = Number(q.get("zoom") ?? 0.28);

// Headless captures and tests skip the intro card (navigator.webdriver); ?intro forces it, ?nointro hides it.
const intro = q.has("intro") || (!navigator.webdriver && !q.has("nointro"));
const seed = q.get("seed") ? Number(q.get("seed")) : 1;
const toGalaxy = () => (location.href = "/galaxy.html");
const attach = (o: Partial<Pick<AttachOptions, "mode" | "intro" | "seed" | "driftlings" | "onExit" | "onFinish">> = {}) =>
  PlaySession.attach({ world, gen, level: fileName, fieldBytes, mode, controls, seed, intro, onExit: toGalaxy, ...o, driftlings: o.driftlings ?? SimDriftlings.create(modelUrl) });
let session = await attach({ driftlings: driftlingsP });

// ─── Debug handle (scripts/*.mjs) ───────────────────────────────────────────
const s = () => session.debug;
const w = window as unknown as Record<string, unknown>;
w.__v2 = {
  ...world, world, gen, cam: controls.cam,
  get arrows() { return s().arrows; },
  get hud() { return s().hud; },
  get driftlings() { return s().driftlings; },
  get session() { return session; },
  solve: () => session.solve(),
  get sim() { return session.sim; },
  get view() { return s().view; },
  start: () => s().start(),
  get inputs(): Input[] { return session.inputs; },
  setSpeed: (k: number) => (s().speed = k),
  select: (k: Skill) => s().selectSkill(k),
  mouseAt: (x: number, y: number) => s().aim.pointAt(x, y),
  get target() { return s().aim.target; },
  act: () => s().act(s().aim.target),
  showSettings: () => s().cards.showSettings(),
  send: (inp: Input) => s().send(inp),
  /**
   * Detach the session and attach a fresh one on the same world (scripts compare memory after),
   * optionally in another mode: `reattach({ mode: "test", intro: false })` plays it as the editor
   * would (leaving just detaches, as going back to editing would).
   */
  reattach: async (o: Partial<Pick<AttachOptions, "mode" | "intro" | "seed">> = {}) => {
    session.detach();
    session = await attach({ ...o, ...(o.mode === "test" ? { onExit: () => session.detach() } : {}) });
  },
};

load.end("actors");
stopModels();
// The first frame compiles every shader (a second or so); the loading screen stays up over it.
load.begin("shaders", "Lighting the lanterns");
let loaded = false;
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  if (!gate.frame(now)) return;
  if (!loaded) {
    loaded = true;
    requestAnimationFrame(() => {
      load.end("shaders");
      load.finish();
    });
  }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  session.frame(now, dt);
  gate.end();
});
