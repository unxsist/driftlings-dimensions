import "./create.css";
import { Vector3 } from "three/webgpu";
import { runPlan, type PlanStep, type World as WorldId } from "@driftlings/levels3";
import { createRenderer } from "../gfx/renderer";
import { buildWorld } from "../world/world";
import { bindSettings } from "../ui/applySettings";
import { loading } from "../ui/loading";
import { preload } from "../gfx/assets";
import { worldModels } from "../world/themeDecor";
import { themeOf } from "../world/theme";
import { PlayControls } from "../play/controls";
import { loadFonts } from "../ui/kit";
import type { WorldDef } from "../world/worldDefs";
import { initNet, startTelemetry } from "../net";
import { landmarksOf } from "../world/village";
import { warmUp } from "../gfx/warmUp";
import { t } from "../i18n";
import { Editor } from "./editor";
import { IslandGrower } from "./island";
import { getIsland, lastIsland, listIslands, newId, putIsland, rememberIsland, templateSpec, type Island } from "./drafts";
import { PathsTool } from "./tools/paths";
import { ShapeTool } from "./tools/shape";
import { LinksTool } from "./tools/links";
import { WaysTool } from "./tools/ways";
import { LandTool } from "./tools/land";
import { LightTool } from "./tools/light";
import { DressTool } from "./tools/dress";
import { SkyTool } from "./tools/sky";
import { RulesTool } from "./tools/rules";
import { ChecklistTool } from "./tools/checklist";
import { EditorUi } from "./ui/shell";
import { openIslands } from "./ui/islands";
import { TestRun } from "./test";
import { publish, snapshot } from "./publish";
import { renderThumbs } from "./ui/thumbs";
import { edgePoints, pointAlong } from "./geometry";
import { installCinema } from "../cinema/cinema";

/**
 * Create (create.html): the island editor for players. Opens the island you had open last (or
 * `?island=<id>`, or a new one: `?world=crystal`), grows it, and puts the editor on it.
 * `window.__create` is the handle the capture scripts drive.
 */
loadFonts();
void initNet();
startTelemetry("create");
const q = new URLSearchParams(location.search);
const load = loading({ gpu: 1, models: 3, level: 2, world: 3, shaders: 2 });

// ─── Which island ───────────────────────────────────────────────────────────
async function firstIsland(): Promise<Island> {
  const want = q.get("island") ?? lastIsland();
  const world = q.get("world") as WorldId | null;
  if (!world || q.get("island")) {
    const found = want ? await getIsland(want) : null;
    if (found) return found;
    if (!world) {
      const all = await listIslands();
      if (all[0]) return all[0];
    }
  }
  const id = newId();
  const rec: Island = { id, spec: templateSpec(world && themeOf(world).id === world ? world : "meadow", id), created: Date.now(), updated: Date.now() };
  await putIsland(rec);
  return rec;
}

const record = await firstIsland();
rememberIsland(record.id);
preload([...worldModels(themeOf(record.spec.world)), "/assets/bridge.glb"]);
const stopModels = load.models("models");

const canvas = document.getElementById("c") as HTMLCanvasElement;
load.begin("gpu");
const { renderer, webgpu } = await createRenderer(canvas);
load.end("gpu");

load.begin("level", t("load.growing"));
const island = new IslandGrower();
const first = await island.growNow(record.spec);
load.end("level");

load.begin("world", t("load.planting"));
const b0 = first.gen.decor.island;
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: [], overview: new Vector3(b0.cx, first.def.heightAt(b0.cx, b0.cz), b0.cz), lanterns: (record.spec.skills.lantern ?? 0) > 0, landmarks: landmarksOf(first.gen.level) }, first.def);
load.end("world");
const gate = bindSettings({ renderer, sun: world.sun, post: world.pipeline, world });
// The camera roams wherever the island may grow (its ground is the island as last grown).
const roam = { heightAt: (x: number, z: number) => island.groundAt(x, z), size: [240, 40, 240] } as unknown as WorldDef;
const controls = new PlayControls(canvas, world, roam, gate);

const root = document.createElement("div");
document.body.append(root);
const ed = new Editor({ renderer, canvas, world, controls, island, root }, record);
island.onGrown = (g) => ed.grown(g);
ed.tools = {
  paths: new PathsTool(ed), shape: new ShapeTool(ed), links: new LinksTool(ed), ways: new WaysTool(ed), land: new LandTool(ed),
  light: new LightTool(ed), dress: new DressTool(ed), sky: new SkyTool(ed), rules: new RulesTool(ed), checklist: new ChecklistTool(ed),
};
ed.tool = ed.tools.paths;
const tester = new TestRun(ed);
const ui = new EditorUi(ed, tester);
tester.onEnd = (best) => ui.backFromTest(best);

/** Open another island on the same world (My islands). */
async function open(rec: Island) {
  await ed.save();
  rememberIsland(rec.id);
  history.replaceState(null, "", `?island=${rec.id}`);
  ed.record = rec;
  ed.flowResult = null;
  ed.footprints = null;
  ed.doc.load(structuredClone(rec.spec));
  await island.flush();
  ed.frameIsland();
  ui.refresh("tool");
}
ui.openIslands = () => openIslands(ed, ui, open);

ed.doc.load(structuredClone(record.spec));
await ed.grown(first);
ed.frameIsland(true);
world.rig.yaw = 0.8;
world.rig.pitchBias = 0.1;
ui.refresh("grow");
history.replaceState(null, "", `?island=${record.id}`);
tester.warm();

// The trailer's cinematic mode (?cinema=ui keeps the editor's tools on screen).
installCinema({ rig: world.rig, setTimeOfDay: world.setTimeOfDay });

// ─── Debug handle (scripts/create-*.mjs) ────────────────────────────────────
(window as unknown as Record<string, unknown>).__create = {
  ed, ui, island, tester, world, controls,
  get spec() {
    return ed.spec;
  },
  tool: (id: Parameters<typeof ed.setTool>[0]) => ed.setTool(id),
  test: () => ui.test(),
  publish: () => publish(ed),
  snapshot: (w?: number, h?: number) => snapshot(ed, w, h),
  open: async (id: string) => {
    const r = await getIsland(id);
    if (r) await open(r);
  },
  settled: async () => {
    await island.flush();
    return !island.pending;
  },
  /** In a test: let a plan (levels3 PlanStep[]) play itself, at a speed. */
  autoplay: (steps: PlanStep[], speed = 4) => {
    const s = tester.session?.debug;
    if (!s) return false;
    s.start();
    s.autoQueue = runPlan(s.gen.compiled, steps, s.seed).inputs;
    s.speed = speed;
    return true;
  },
  /** Screen position of the point a share `t` along path k. */
  edgeScreen: (k: number, t = 0.5) => {
    const e = ed.spec.edges[k];
    if (!e) return null;
    const p = pointAlong(edgePoints(ed.spec, e), t);
    return ed.pick.toScreen(p);
  },
  /** Screen position of a world point (for driving the pointer). */
  screen: (x: number, y: number, z: number) => ed.pick.toScreen([x, y, z]),
};

load.end("level");
stopModels();
load.begin("shaders", t("load.lanterns"));
let loaded = false;
let last = performance.now();
let unprime: (() => void) | null = ed.overlay.prime();
let unwarm: (() => void) | null = null;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  if (!gate.frame(now)) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!loaded) {
    loaded = true;
    unwarm = warmUp(world.scene, [world.scene]);
    requestAnimationFrame(() => {
      load.end("shaders");
      load.finish();
      // Pictures of the catalogue's parts, once the island is up (they warm the props' shaders too).
      void renderThumbs(ed, renderer);
    });
  }
  if (tester.running) tester.frame(now, dt);
  else {
    ed.frame(now / 1000, dt);
    ui.mini.frame();
  }
  unprime?.();
  unprime = null;
  unwarm?.();
  unwarm = null;
  gate.end();
});
