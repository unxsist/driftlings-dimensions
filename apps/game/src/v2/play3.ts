import { Vector3 } from "three/webgpu";
import type { Input, PathSim, Skill } from "@driftlings/pathsim";
import { parseSpec } from "@driftlings/levels3";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { SimDriftlings } from "./actors/simDriftlings";
import { bindSettings } from "./ui/applySettings";
import { settings } from "./ui/settings";
import { levelNames, levelText, levelTitle, loadLevelFromText } from "./path/levelWorld";
import { loading } from "./ui/loading";
import { preload } from "./gfx/assets";
import { worldModels } from "./world/themeDecor";
import { themeOf } from "./world/theme";
import { PlayControls } from "./play/controls";
import { PlaySession } from "./play/session";
import { landmarksOf } from "./world/village";
import type { AttachOptions, PlayMode, RunResult } from "./play/types";
import { levelStats } from "./play/stats";
import { mountIntroBoard } from "./play/introBoard";
import { fillRanking } from "./play/ranking";
import { getLevel, initNet, recordPlay, startTelemetry } from "./net";
import { cutaway } from "./gfx/cutaway";
import { t } from "./i18n";
import { Coach } from "./teach/coach";
import { PROLOGUE_FILE } from "./teach/prologue";
import { installCinema } from "./cinema/cinema";

/**
 * The play page: which level the URL asks for (`?level=` a campaign number or name, `?file=` any
 * level file, `?ugc=` a community island by its code, `?prologue` the first lesson), its island
 * built and dressed, and a play session on it. `window.__v2` is the debug handle the capture
 * scripts drive (and `window.__coach` the first lesson's coach).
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
void initNet();
startTelemetry("play");
// ?ugc= plays a community island (fetched from the server); ?file= plays any level file (from
// the level-graph page) as a community level; otherwise a campaign level.
const ugc = q.get("ugc")?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
// ?prologue: the first lesson's islet (teach/prologue.ts), with its coach.
const prologue = !ugc && q.has("prologue");
const fileName = ugc ?? (prologue ? PROLOGUE_FILE : null) ?? q.get("file") ?? names[levelIndex]!;
const mode: PlayMode = prologue ? "prologue" : ugc || q.get("file") ? "community" : "campaign";
const text = ugc ? await communityText(ugc) : levelText(fileName);
/** Ranked on the community board: campaign levels and community islands (not loose files). */
const rankKey = ugc ? (`u:${ugc}` as const) : mode === "campaign" ? (`c:${fileName}` as const) : null;

/** A community island's level text, or a friendly note on the loading screen if it can't come. */
async function communityText(code: string): Promise<string> {
  try {
    const d = await getLevel(code);
    return JSON.stringify(d.spec);
  } catch (e) {
    const msg = document.querySelector<HTMLElement>("#loading p");
    if (msg) {
      msg.textContent = (e as { status?: number }).status === 404 ? t("load.islandGone") : t("load.islandAway");
      const back = document.createElement("a");
      back.href = "/community.html";
      back.textContent = t("load.backToCommunity");
      back.className = "ld-back";
      msg.after(back);
    }
    document.querySelector("#loading .bar")?.remove();
    throw e;
  }
}
// Start every model downloading before anything else, then build the level while they arrive.
const load = loading({ gpu: 1, models: 4, level: 2, world: 3, actors: 1, shaders: 2 });
preload([...worldModels(themeOf(parseSpec(text).world)), "/assets/bridge.glb"]);
const stopModels = load.models("models");
load.begin("level", t("load.growing"));
const { gen, field, def } = loadLevelFromText(fileName, text);
load.end("level");
const level = gen.level;
document.title = t("page.play", { name: mode === "campaign" ? levelTitle(fileName) : prologue ? t("prologue.name") : level.name });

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
load.begin("world", t("load.planting"));
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: trails, overview, lanterns: (level.skills.lantern ?? 0) > 0, landmarks: landmarksOf(level) }, def);
load.end("world");
/** The pristine baked terrain (restart and rewind start from it). */
const fieldBytes = await field;
load.begin("actors", t("load.waking"));
const gate = bindSettings({ renderer, sun: world.sun, post: world.pipeline, world });
const { rig } = world;
// The opening view: the level's own (when the usual one would hide what matters), else the
// island's middle from the south-east.
const view = gen.spec.view;
const playPitch = 0.12 + (view?.pitch ?? 0);
let playZoom = view?.zoom ?? 0.28;
rig.yaw = view?.yaw ?? 0.8;
rig.pitchBias = playPitch;
if (view?.focus) rig.setOverview(new Vector3(view.focus[0], def.heightAt(view.focus[0], view.focus[1]), view.focus[1]));
const controls = new PlayControls(canvas, world, def, gate);
rig.zoomGoal = rig.zoom = Number(q.get("zoom") ?? playZoom);

// Headless captures and tests skip the intro card (navigator.webdriver); ?intro forces it, ?nointro hides it.
const intro = !prologue && (q.has("intro") || (!navigator.webdriver && !q.has("nointro")));
// The calm start (the Driftlings wait at the portal until let out): as the player's setting says,
// except in headless scripts; ?calm forces it, ?nocalm leaves it out. The first lesson always waits.
const calm: AttachOptions["calm"] = prologue ? "always" : q.has("calm") ? true : q.has("nocalm") ? false : undefined;
// While the intro card is up, the whole island floats in view (the establishing shot, like the
// HUD mockup); "Let's go" eases the camera in to play. Reduced motion: straight to play.
const establishing = intro && !q.has("zoom") && !settings().access.reduceMotion;
if (establishing) {
  rig.zoom = rig.zoomGoal = 0.1;
  rig.pitchBias = -0.1;
  addEventListener("driftlings:intro-go", () => {
    rig.zoomGoal = playZoom;
    rig.pitchBiasGoal = playPitch;
  }, { once: true });
}
const seed = q.get("seed") ? Number(q.get("seed")) : 1;
// Play statistics for the level (started, again, finished, left mid-run), when the player shares them.
let liveSim: () => PathSim | null = () => null;
const stats = levelStats(rankKey, () => liveSim());
const toGalaxy = () => {
  stats.quit();
  location.href = "/galaxy.html";
};
const toCommunity = () => {
  stats.quit();
  location.href = ugc ? `/community.html?open=${ugc}` : "/community.html";
};
// A community island counts a play once per finished run; the results card shows its ranking.
const onFinish = (r: RunResult) => {
  if (ugc && !r.solved) void recordPlay(ugc, r.passed).catch(() => {});
  stats.onFinish(r);
};
const onResults: AttachOptions["onResults"] = (slot, r) => {
  if (rankKey) fillRanking(slot, r, rankKey);
};
const attach = (o: Partial<Pick<AttachOptions, "mode" | "intro" | "seed" | "driftlings" | "onExit" | "onFinish">> = {}) =>
  PlaySession.attach({ world, gen, level: fileName, fieldBytes, mode, controls, seed, intro, calm, pace: prologue ? 0.75 : 1, onExit: ugc ? toCommunity : toGalaxy, onFinish, onStart: stats.onStart, onResults, ...o, driftlings: o.driftlings ?? SimDriftlings.create(modelUrl) });
// The level's leaderboard on its intro card (it finds the card itself).
if (rankKey && intro) mountIntroBoard(rankKey);
let session = await attach({ driftlings: driftlingsP });
liveSim = () => session.sim;
// The opening view kept clear of the HUD at this window's size: the portal and home never under
// the sign, the buttons or the shelf (play/openingView.ts). ?frame=0 leaves the level's own view.
if (!q.has("zoom") && q.get("frame") !== "0") {
  const pose = session.frameOpening({ focus: rig.target.clone(), yaw: rig.yaw, pitchBias: playPitch, zoom: playZoom });
  rig.setOverview(pose.focus);
  playZoom = pose.zoom;
  if (!establishing) rig.zoom = rig.zoomGoal = playZoom;
}
if (prologue) session.debug.coach = new Coach(session.debug);

// ─── Debug handle (scripts/*.mjs) ───────────────────────────────────────────
const s = () => session.debug;
const w = window as unknown as Record<string, unknown>;
Object.defineProperty(w, "__coach", { get: () => session.debug.coach, configurable: true });
w.__v2 = {
  ...world, world, gen, cam: controls.cam, cutaway,
  get arrows() { return s().arrows; },
  get hud() { return s().hud; },
  get driftlings() { return s().driftlings; },
  get session() { return session; },
  solve: () => session.solve(),
  get sim() { return session.sim; },
  get view() { return s().view; },
  start: () => s().start(),
  /** The calm start's "Let them out". */
  letOut: () => s().letOut(),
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

// The trailer's cinematic mode (?cinema only): no HUD, a scripted camera, title cards.
installCinema({ rig, setTimeOfDay: world.setTimeOfDay, cue: (k, at) => world.dressing.critters?.cue(k, at) ?? false });

load.end("actors");
stopModels();
// The first frame compiles every shader (a second or so); the loading screen stays up over it.
load.begin("shaders", t("load.lanterns"));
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
