import { Vector2, Vector3 } from "three/webgpu";
import type { MeshBasicNodeMaterial } from "three/webgpu";
import { Cause, LState, PathSim, blastPoint, departDirOf, edgeLen, edgePoint, score3, type Input, type SimEvent, type Skill } from "@driftlings/pathsim";
import { runPlan } from "@driftlings/levels3";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { FreeCam } from "./gfx/freeCam";
import { SimDriftlings } from "./actors/simDriftlings";
import { Planks } from "./world/levelProps";
import { stageLevel } from "./path/stage";
import { loadBridge } from "./world/decor";
import { LanternHud, SKILL_NAME, skillColor } from "./hud/lanternHud";
import { openSettings } from "./ui/settingsPanel";
import { bindSettings } from "./ui/applySettings";
import { actionOf, settings, onSettings } from "./ui/settings";
import { hasSeen, markPlayed, markSeen, record } from "./ui/progress";
import { introCard, pauseCard, type NewThing } from "./hud/cards";
import { audio, initAudio } from "./audio";
import { PathView, departHeading, headingOf } from "./path/pathView";
import { BranchArrows } from "./path/branchArrows";
import { LinkProps } from "./path/linkProps";
import { levelNames, levelText, loadLevel } from "./path/levelWorld";
import { loading } from "./ui/loading";
import { warmUp } from "./gfx/warmUp";
import { TwoFinger } from "./gfx/twoFinger";
import { tapWord, touchScreen } from "./ui/kit";
import { preload } from "./gfx/assets";
import { worldModels } from "./world/themeDecor";
import { themeOf } from "./world/theme";
import { parseSpec } from "@driftlings/levels3";

const Q = 1024;
const DT = 1 / 60;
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
// ?file= plays any level file (from the level-graph page), campaign or not.
const fileName = q.get("file") ?? names[levelIndex]!;
// Start every model downloading before anything else, then build the level while they arrive.
const load = loading({ gpu: 1, models: 4, level: 2, world: 3, actors: 1, shaders: 2 });
preload([...worldModels(themeOf(parseSpec(levelText(fileName)).world)), "/assets/bridge.glb"]);
const stopModels = load.models("models");
load.begin("level", "Growing the island");
const { gen, field, def } = loadLevel(fileName);
load.end("level");
const level = gen.level, spec = gen.spec;
document.title = `${level.name} · Driftlings: Dimensions`;

const canvas = document.getElementById("c") as HTMLCanvasElement;
load.begin("gpu");
const { renderer, webgpu } = await createRenderer(canvas);
load.end("gpu");
const wv = (p: [number, number, number]) => new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);
// Worn trails along every path on the ground (grass stays short there).
const trails = gen.compiled.edges.filter((e) => (e.kind === "walk" || e.kind === "tunnel" || e.kind === "blast") && !e.cave).map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
const isl = gen.decor.island;
const overview = new Vector3(isl.cx, def.heightAt(isl.cx, isl.cz), isl.cz);
const driftlingsP = SimDriftlings.create(`/assets/${q.get("model") ?? "driftling"}.glb`);
load.begin("world", "Planting the island");
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: trails, overview, lanterns: (level.skills.lantern ?? 0) > 0 }, def);
load.end("world");
/** The pristine baked terrain (restart and rewind start from it). */
const fieldBytes = await field;
load.begin("actors", "Waking the Driftlings");
const gate = bindSettings({ renderer, sun: world.sun, post: world.pipeline, world });
const { rig } = world;
rig.yaw = 0.8;
rig.pitchBias = 0.12;
const cam = new FreeCam(rig, { heightAt: def.heightAt, bounds: { x0: 2, x1: def.size[0] - 2, z0: 2, z1: def.size[2] - 2 } });
rig.zoomGoal = rig.zoom = Number(q.get("zoom") ?? 0.28);

const driftlings = await driftlingsP;
world.scene.add(driftlings.group);
const { entrance, homes } = await stageLevel(world.scene, level);
driftlings.exitHub = homes[0]?.tree.hub ?? null;
const { plank } = await loadBridge();
const planks = new Planks(plank.clone(true));
world.scene.add(planks.group);
const arrows = new BranchArrows(level);
world.scene.add(arrows.group);
await arrows.loadKits();
const showDefaults = () => (arrows.group.children[0]!.visible = settings().gameplay.showDefaults);
showDefaults();
onSettings(showDefaults);
driftlings.still = settings().access.reduceMotion;
onSettings((st) => (driftlings.still = st.access.reduceMotion));
const links = new LinkProps(level);
world.scene.add(links.group);
await links.loadKits();

// ─── Game state ─────────────────────────────────────────────────────────────
let sim: PathSim;
let view: PathView;
let inputs: Input[] = [];
let autoQueue: Input[] | null = null;
let acc = 0;
let speed = 1;
let paused = false;
let nukeArmed = false;
let selected: Skill | null = null;
let hovered = -1;
/** What a click right now would do (worked out each frame; locked in on press). */
type Target = { kind: "arrow"; node: number; edge: number } | { kind: "post"; node: number } | { kind: "driftling"; i: number } | null;
let target: Target = null;
let pressed: Target = null;
/** The junction the cursor is near while the guide is in hand (-1: none). */
let nearJunction = -1;
/** The last pointer was a finger: there's no hover, so aim where it lands. */
let touchMode = false;
/** On a touch screen, the junction a tap opened stays open for the next tap (-1: none). */
let touchJunction = -1;
let lastTap = { t: 0, x: 0, y: 0 };
let selectedAt = 0;
let settingsOpen: (() => void) | null = null;
/** The intro card is up: the Driftlings wait for it to close. */
let holding = false;
/** The pause menu or intro card that's open (closes it), if any. */
let cardOpen: (() => void) | null = null;
let introShown = false;
let focus = 1;
let hoverSince = 0, hoverWho = -1;
const mousePx = { x: -100, y: -100 };
let chain = 0, lastExit = -999;
let finishedShown = false;
const REWINDS = 3, REWIND_TICKS = 5 * 60;
let rewindsLeft = REWINDS;
let muted = false;
let seed = 1;

const hud = new LanternHud({
  onSkill: (s) => selectSkill(s),
  onPause: () => togglePause(),
  onSpeed: () => cycleSpeed(),
  onNuke: () => nuke(),
  onRestart: () => start(),
  onRewind: () => rewind(),
  onRate: (d) => setRate(Math.max(1, Math.min(99, sim.rate + d))),
  onSettings: () => showSettings(),
  onMap: () => (location.href = "/galaxy.html"),
});

/** The settings board, over a paused game. */
function showSettings() {
  if (settingsOpen) return;
  const was = paused;
  paused = true;
  settingsOpen = openSettings({
    onClose: () => {
      settingsOpen = null;
      paused = was;
    },
  });
}

function newSim() {
  return new PathSim(level, seed);
}

function start() {
  seed = q.get("seed") ? Number(q.get("seed")) : 1;
  autoQueue = null;
  sim = newSim();
  view = new PathView(sim);
  view.arriveFrom = [entrance.core.x * Q, entrance.core.y * Q, entrance.core.z * Q].map(Math.round) as [number, number, number];
  inputs = [];
  acc = 0;
  speed = settings().gameplay.fastStart ? 2 : 1;
  paused = false;
  chain = 0;
  lastExit = -999;
  finishedShown = false;
  planks.clear();
  world.grass.clearHoles();
  driftlings.reset();
  world.buds.reset();
  rewindsLeft = REWINDS;
  world.terrain.reload(fieldBytes.slice());
  hud.setup({ world: `the ${spec.world}`, name: level.name, driftlings: level.driftlings, quota: level.saveQuota, skills: level.skills, hint: !introShown && wantIntro ? undefined : level.hint });
  selected = hud.skills[0] ?? null;
  selectedAt = performance.now();
  markPlayed(fileName);
  if (!introShown && wantIntro) {
    introShown = true;
    showIntro();
  }
}

// ─── The intro card and the pause menu ──────────────────────────────────────
const WORLD_NAME: Record<string, string> = { meadow: "The Meadow", crystal: "Crystal Caverns", cloud: "Cloud Sea Ruins", mushroom: "Mushroom Forest" };
/** A few lines on why the Driftlings drift, the first time a world is visited. */
const STORY: Record<string, string> = {
  meadow: "Every Driftling is born in a portal's swirl, and drifts until it finds a lantern-tree to call home. In the Meadow the lanterns are already lit. Show them the way.",
  crystal: "Under the islands the light comes from the stone itself. The Driftlings follow any glow, so mind which one they chase.",
  cloud: "The old cloud temples float on the wind. Up here a gust can carry you across, if you've an umbrella to catch it.",
  mushroom: "Night in the forest. The caps glow, the spirit glass only holds where a lantern shines, and the Driftlings keep close together.",
};
const MECH: Partial<Record<string, NewThing>> = {
  stone: { color: "lilac", name: "Float stones", text: "carry anyone who steps on them up to the ledge above." },
  spirit: { color: "teal", name: "Spirit glass", text: "a ghostly bridge that only holds while a lantern is near." },
  bounce: { color: "coral", name: "Bounce caps", text: "a springy mushroom throws you up to a higher ledge." },
  cart: { color: "butter", name: "Mine carts", text: "hop in for a quick ride, one way only." },
  gust: { color: "sky", name: "Gusts", text: "wind across a gap. Only Driftlings with an umbrella glide over." },
  crumble: { color: "peach", name: "Crumbling bridges", text: "hold only a few crossings: a knot on the post for each. Then they fall away." },
  gate: { color: "butter", name: "Garden gates", text: "open only while a guide stands on their switch stone." },
};
// Headless captures and tests skip the card (navigator.webdriver); ?intro forces it, ?nointro hides it.
const wantIntro = q.has("intro") || (!navigator.webdriver && !q.has("nointro"));

function showIntro() {
  const fresh: NewThing[] = [], keys: string[] = [];
  for (const s of Object.keys(level.skills) as Skill[]) {
    if (hasSeen(`skill:${s}`)) continue;
    fresh.push({ skill: s, name: SKILL_NAME[s][0]!.toUpperCase() + SKILL_NAME[s].slice(1), text: WHAT[s] + "." });
    keys.push(`skill:${s}`);
  }
  const kinds = new Set(level.edges.map((e) => (e.kind === "lift" && e.stone ? "stone" : e.kind)));
  for (const k of kinds) {
    const m = MECH[k];
    if (!m || hasSeen(`mech:${k}`)) continue;
    fresh.push(m);
    keys.push(`mech:${k}`);
  }
  const story = hasSeen(`world:${spec.world}`) ? undefined : STORY[spec.world];
  keys.push(`world:${spec.world}`);
  const inWorld = names.filter((n) => parseSpec(levelText(n)).world === spec.world);
  const n = Math.max(1, inWorld.indexOf(fileName) + 1);
  const par = Math.round(level.parTime / 60);
  holding = true;
  cardOpen = introCard({
    world: WORLD_NAME[spec.world] ?? spec.world, n, name: level.name, total: level.driftlings, quota: level.saveQuota,
    par: `${Math.floor(par / 60)}:${String(par % 60).padStart(2, "0")}`, hint: level.hint, story, fresh,
    onGo: () => {
      holding = false;
      cardOpen = null;
      markSeen(keys);
      audio.sfx("uiClick");
      if (level.hint && settings().gameplay.hints) hud.hint(level.hint, 9000);
    },
  });
}

/** Escape, or the window losing focus: pause with a menu. */
function showPauseMenu() {
  if (cardOpen || settingsOpen || sim.finished) return;
  const was = paused;
  paused = true;
  const done = (f?: () => void) => () => {
    cardOpen = null;
    paused = was;
    f?.();
  };
  cardOpen = pauseCard({
    resume: done(() => (paused = false)),
    restart: done(() => start()),
    settings: done(() => showSettings()),
    galaxy: () => (location.href = "/galaxy.html"),
  });
}

/** Five seconds back: replay the inputs made before then (the sim is exact). */
function rewind() {
  if (sim.finished) return;
  if (rewindsLeft <= 0) return hud.hint("no rewinds left", 1600);
  if (sim.tick < 60) return hud.hint("nothing to rewind yet", 1400);
  const target = Math.max(0, sim.tick - REWIND_TICKS);
  inputs = inputs.filter((i) => i.tick < target);
  autoQueue = null;
  sim = newSim();
  for (const i of inputs) sim.push(i);
  planks.clear();
  world.grass.clearHoles();
  const brushes: unknown[] = [];
  while (sim.tick < target) for (const e of sim.step()) terrainFor(e, brushes, true);
  world.terrain.reload(fieldBytes.slice(), brushes);
  view = new PathView(sim);
  view.arriveFrom = [entrance.core.x * Q, entrance.core.y * Q, entrance.core.z * Q].map(Math.round) as [number, number, number];
  driftlings.reset();
  acc = 0;
  chain = 0;
  rewindsLeft--;
  audio.sfx("rewind");
  hud.banner(`rewound 5 s · ${rewindsLeft} left`, "#9d86d4");
}

function selectSkill(s: Skill) {
  selected = s;
  touchJunction = -1;
  selectedAt = performance.now();
  audio.sfx("uiClick");
}
function togglePause() {
  paused = !paused;
  audio.sfx(paused ? "pause" : "unpause");
}
function cycleSpeed() {
  speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
  audio.sfx("uiClick", { pitch: speed / 2 + 0.5 });
}
function send(inp: Input) {
  sim.push(inp);
  inputs.push(inp);
}
function nuke() {
  if (sim.nuked) return;
  if (!nukeArmed) {
    nukeArmed = true;
    hud.hint("press nuke again… oh no!", 1800);
    setTimeout(() => (nukeArmed = false), 2000);
    return;
  }
  nukeArmed = false;
  send({ tick: sim.tick, kind: "nuke" });
  audio.sfx("nuke");
}
function setRate(r: number) {
  send({ tick: sim.tick, kind: "rate", rate: r });
}
function act(t: Target) {
  if (!t) return;
  if (t.kind === "arrow") {
    send({ tick: sim.tick, kind: "post", node: t.node, edge: t.edge });
    audio.sfx("signpost");
    return;
  }
  if (t.kind === "post") {
    send({ tick: sim.tick, kind: "unpost", node: t.node });
    audio.sfx("uiBack");
    return;
  }
  const i = t.i;
  // Clicking a guide lets it go (back into the crowd, the way it points).
  if (sim.lem.state[i] === LState.GUIDE && (selected === "guide" || !selected || !sim.canAssign(i, selected))) {
    send({ tick: sim.tick, kind: "release", driftling: i });
    return;
  }
  if (!selected || !sim.canAssign(i, selected)) {
    audio.sfx("uiBack");
    return;
  }
  send({ tick: sim.tick, kind: "assign", driftling: i, skill: selected });
  driftlings.onPicked(i, performance.now() / 1000);
}

// ─── Sim events → world, audio, HUD ─────────────────────────────────────────
const at = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];
const lemWorld = (i: number) => new Vector3(...view.pos(i));
/** A sphere carved into the terrain (brush units: 64 per world unit). */
const sphere = (p: Vector3, r: number) => ({ op: "sphere", x: Math.round(p.x * 64), y: Math.round(p.y * 64), z: Math.round(p.z * 64), r: Math.round(r * 64), rough: 0 });

/** Terrain and planks for link work (also used to rebuild after a rewind). */
function terrainFor(e: SimEvent, brushes: unknown[], quiet: boolean) {
  if (e.t === "work") {
    const p = wv(e.pos);
    if (e.kind === "bridge") {
      const E = level.edges[e.edge]!;
      const [dx, , dz] = departDirOf(E);
      planks.add(e.pos, headingOf(dx, dz), quiet);
    } else if (e.kind === "tunnel") {
      const b = sphere(p.clone().add(new Vector3(0, 0.85, 0)), 1.15);
      brushes.push(b);
      world.grass.addHole(p, 1.2);
    } else if (e.kind === "dig") {
      brushes.push(sphere(p.clone().add(new Vector3(0, 0.2, 0)), 0.95));
      world.grass.addHole(p, 1);
    }
  } else if (e.t === "explode") {
    const p = wv(e.pos);
    brushes.push(sphere(p.clone().add(new Vector3(0, 0.5, 0)), 1.7));
    for (const k of e.opened) {
      const m = wv(blastPoint(level.edges[k]!));
      brushes.push(sphere(m.clone().add(new Vector3(0, 1.1, 0)), 2.3));
    }
    world.grass.addHole(p, 1.8);
  }
}

function handle(events: SimEvent[]) {
  const brushes: unknown[] = [];
  for (const e of events) {
    terrainFor(e, brushes, false);
    switch (e.t) {
      case "spawn":
        entrance.spawn();
        if (e.id === 0) audio.sfx("spawnDoor");
        audio.voice(e.id % 3 === 0 ? "letsgo" : "hup", { pos: at(lemWorld(e.id)), seed: e.id });
        break;
      case "land": {
        const p = lemWorld(e.id).add(new Vector3(0, 0.5, 0));
        if (sim.tick < 400 || sim.lem.vel[e.id] === 0) {
          world.dirt.burst(p, 12, 0.5, [0.8, 0.92, 1.0]);
          audio.sfx("collectGem", { pos: at(p), pitch: 1.6 });
        }
        driftlings.onLand(e.id, 800, performance.now() / 1000);
        break;
      }
      case "saved": {
        chain = e.tick - lastExit <= 40 ? chain + 1 : 1;
        lastExit = e.tick;
        const home = homes[0]!;
        home.tree.cheer();
        audio.sfx("exitSaved", { pos: at(home.tree.hub), pitch: 1 + Math.min(10, chain - 1) * 0.06 });
        if (e.id % 3 === 0) audio.voice("yay", { pos: at(home.tree.hub), seed: e.id });
        if (chain >= 3) hud.banner(`${["", "", "", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][Math.min(10, chain)]} in a row!`);
        world.dirt.burst(home.tree.hub.clone(), 16, 0.6, [1.0, 0.85, 0.5]);
        break;
      }
      case "death": {
        const p = lemWorld(e.id);
        if (e.cause !== Cause.EXPLODED) {
          world.dirt.burst(p, 30, 0.8, [0.37, 0.52, 0.86]);
          audio.sfx("splatPoof", { pos: at(p) });
        }
        audio.voice("ohno", { pos: at(p), seed: e.id });
        break;
      }
      case "assign": {
        audio.sfx("assign", { pos: at(lemWorld(e.id)) });
        const hp = driftlings.positionOf(e.id);
        if (hp) {
          const v = hp.clone().setY(hp.y + 0.6).project(rig.camera);
          hud.pop((v.x * 0.5 + 0.5) * innerWidth + 44, (-v.y * 0.5 + 0.5) * innerHeight, e.skill as never);
        }
        break;
      }
      case "guide":
        audio.sfx("signpost", { pos: at(lemWorld(e.id)) });
        break;
      case "post":
        world.dirt.burst(new Vector3(...(level.nodes[e.node]!.pos.map((v) => v / Q) as [number, number, number])).add(new Vector3(0.5, 1.2, 0.3)), 14, 0.5, [1.0, 0.85, 0.5]);
        break;
      case "release":
        audio.sfx("blockerPlant", { pos: at(lemWorld(e.id)), pitch: 1.3 });
        break;
      case "work": {
        const p = wv(e.pos);
        if (e.kind === "bridge") audio.sfx("brick", { pos: at(p) });
        else {
          world.dirt.burst(p.clone().add(new Vector3(0, 0.6, 0)), 10, 0.5);
          audio.sfx(e.kind === "tunnel" ? "bash" : "dig", { pos: at(p) });
        }
        break;
      }
      case "open": {
        const E = level.edges[e.edge]!;
        const m = wv(edgePoint(E, Math.trunc(edgeLen(E) / 2)));
        world.dirt.burst(m.add(new Vector3(0, 0.8, 0)), 30, 0.8, [1.0, 0.9, 0.6]);
        audio.sfx("collectGolden", { pos: at(m), pitch: 1.1 });
        break;
      }
      case "explode": {
        const p = wv(e.pos);
        world.dirt.burst(p, 90, 1.6);
        world.birds.scatter(p);
        if (settings().access.screenShake) rig.shake(0.3);
        audio.sfx("explode", { pos: at(p) });
        if (e.opened.length) hud.banner("a hero's blast!", "#e0685a");
        break;
      }
      case "collect": {
        const p = lemWorld(e.id).add(new Vector3(0, 1, 0));
        world.dirt.burst(p, 40, 1, [1.0, 0.85, 0.4]);
        audio.stinger("secret", 0.7);
        hud.banner("found a treasure!", "#e9b24a");
        break;
      }
      case "bounce":
        links.bounced(sim.lem.edge[e.id]!);
        audio.sfx("land", { pos: at(lemWorld(e.id)), pitch: 1.7 });
        world.dirt.burst(lemWorld(e.id), 18, 0.6, [0.6, 1.0, 0.95]);
        break;
      case "lit": {
        const E = level.edges[e.edge]!;
        const m = wv(edgePoint(E, Math.trunc(edgeLen(E) / 2)));
        world.dirt.burst(m.add(new Vector3(0, 0.6, 0)), 60, 1.2, [0.6, 0.9, 1.0]);
        audio.sfx("collectGolden", { pos: at(m), pitch: 1.4 });
        hud.banner("the spirit glass wakes!");
        break;
      }
      case "crack": {
        // An old plank creaks underfoot; the last crossing gets a warning.
        audio.sfx("brick", { pos: at(lemWorld(e.by)), pitch: 0.45 + e.left * 0.08, volume: 0.6 });
        if (e.left === 0) hud.hint("that was the last crossing it could hold!", 2600);
        break;
      }
      case "crumble": {
        const E = level.edges[e.edge]!;
        const m = wv(edgePoint(E, Math.trunc(edgeLen(E) / 2)));
        world.dirt.burst(m, 70, 1.4, [0.55, 0.42, 0.3]);
        audio.sfx("bash", { pos: at(m), pitch: 0.6 });
        break;
      }
      case "gate": {
        const E = level.edges[e.edge]!;
        audio.sfx(e.open ? "signpost" : "uiBack", { pos: at(wv(E.pts[0]!)), pitch: e.open ? 1.2 : 0.8 });
        break;
      }
      case "ride":
        audio.sfx("brick", { pos: at(lemWorld(e.id)), pitch: 0.6 });
        break;
      case "glide":
        audio.sfx("gravityFlip", { pos: at(lemWorld(e.id)), pitch: 0.8 });
        break;
      case "lift":
        audio.sfx("gravityFlip", { pos: at(lemWorld(e.id)), pitch: 1.3 });
        world.dirt.burst(lemWorld(e.id), 20, 0.7, [0.75, 0.9, 1.0]);
        break;
      default:
        break;
    }
  }
  if (brushes.length) world.terrain.applyBrushes(brushes);
}

// ─── Input ──────────────────────────────────────────────────────────────────
const mouse = new Vector2(2, 2);
let drag: { x: number; y: number; moved: number; button: number } | null = null;
const toNdc = (e: { clientX: number; clientY: number }) => new Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
const twoFinger = new TwoFinger(canvas, {
  start() {
    cam.cancelDrag();
    drag = null;
    pressed = null;
  },
  pinch: (k) => cam.pinch(k),
  pan: (dx, dy) => cam.panScreen(dx, dy),
  turn: (da) => cam.twist(da),
});
canvas.addEventListener("pointerdown", (e) => {
  void initAudio().then(() => {
    audio.setWorld(spec.world);
    gate.audio();
  });
  touchMode = e.pointerType === "touch";
  if (twoFinger.active) return;
  if (touchMode) {
    // No hover on a touch screen: aim where the finger lands.
    mouse.copy(toNdc(e));
    mousePx.x = e.clientX;
    mousePx.y = e.clientY;
    if (selected === "guide") {
      const j = junctionNearMouse();
      if (j !== touchJunction) {
        // The first tap near a junction opens its arrows; the next one picks a way.
        touchJunction = j;
        if (j >= 0) audio.sfx("uiClick", { pitch: 1.2 });
      }
    }
    aim(false);
  }
  cam.pointerDown(e);
  drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
  // The click goes to whatever was targeted when the button went down (driftlings move on).
  pressed = e.button === 0 ? target : null;
});
addEventListener("pointerup", (e: PointerEvent) => {
  const click = cam.pointerUp();
  if (click && click.button === 0 && !twoFinger.active) {
    act(pressed);
    // Two quick taps in one spot: the same as a double-click.
    if (e.pointerType === "touch") {
      const now = performance.now();
      if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
        lookThere();
        lastTap.t = 0;
      } else lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
  }
  pressed = null;
  drag = null;
});
addEventListener("pointermove", (e: PointerEvent) => {
  if (twoFinger.active) return;
  mouse.copy(toNdc(e));
  mousePx.x = e.clientX;
  mousePx.y = e.clientY;
  if (!drag) return;
  drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
  drag = { ...drag, x: e.clientX, y: e.clientY };
  cam.pointerMove(e);
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  cam.wheel(e, world.pickGround(toNdc(e)));
}, { passive: false });
// Double-click (or double-tap): follow a driftling, or look at the spot on the ground.
canvas.addEventListener("dblclick", () => lookThere());
function lookThere() {
  const i = hovered;
  if (i < 0) {
    const g = world.pickGround(mouse);
    if (g) cam.centreOn(g);
    return;
  }
  cam.follow = () => {
    const p = driftlings.positionOf(i);
    return p ? p.clone().setY(p.y + 0.4) : null;
  };
  rig.zoomGoal = Math.max(rig.zoomGoal, 0.7);
}
// Space pauses — unless it was held to drag the camera around.
let spaceDown = false, spaceDragged = false;
addEventListener("keydown", (e: KeyboardEvent) => {
  if (settingsOpen || cardOpen || e.metaKey || e.ctrlKey) return;
  if (e.key === " ") {
    e.preventDefault();
    if (!e.repeat) {
      spaceDown = true;
      spaceDragged = false;
    }
    return;
  }
  const a = actionOf(e.key);
  if (!a) return;
  if (a.startsWith("skill")) {
    const s = hud.skills[Number(a.slice(5)) - 1];
    if (s) selectSkill(s);
  } else if (a === "pause") togglePause();
  else if (a === "speed") cycleSpeed();
  else if (a === "nuke") nuke();
  else if (a === "restart") start();
  else if (a === "rewind") rewind();
  else if (a === "rateDown") setRate(Math.max(1, sim.rate - 10));
  else if (a === "rateUp") setRate(Math.min(99, sim.rate + 10));
  else if (a === "menu") showPauseMenu();
  if (a.startsWith("pan")) e.preventDefault();
});
addEventListener("keyup", (e: KeyboardEvent) => {
  if (e.key !== " ") return;
  if (spaceDown && !spaceDragged && !settingsOpen) togglePause();
  spaceDown = false;
});
addEventListener("pointermove", () => {
  if (spaceDown && drag && drag.moved > 6) spaceDragged = true;
});
addEventListener("blur", () => {
  if (settings().gameplay.autoPause && !sim.finished && !paused && !holding) showPauseMenu();
});

const toPx = (v: Vector3) => [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight] as const;

/** What would a click do? Junction arrows first (with the guide in hand), then a driftling. */
function aim(dragging: boolean) {
  nearJunction = selected === "guide" && !dragging ? (touchMode ? touchJunction : junctionNearMouse()) : -1;
  target = null;
  if (dragging || settingsOpen) return;
  if (nearJunction >= 0) target = junctionTargetUnderMouse();
  if (!target) {
    const i = pick();
    if (i >= 0) target = { kind: "driftling", i };
  }
}

/** With the guide in hand: the junction nearest the cursor, if it's close enough on screen. */
function junctionNearMouse(): number {
  let best = -1, bd = Infinity;
  const reach = Math.max(90, 170 * rig.zoom + 60);
  for (const j of arrows.junctionsOnScreen(rig.camera)) {
    const d = Math.hypot(j.x - mousePx.x, j.y - mousePx.y);
    if (d < reach && d < bd) {
      bd = d;
      best = j.node;
    }
  }
  return best;
}

/** The arrow or signpost under the cursor at the junction in play. */
function junctionTargetUnderMouse(): Target {
  let best: Target = null, bd = 44;
  for (const t of arrows.targets(rig.camera)) {
    if (t.node !== nearJunction) continue;
    const d = Math.hypot(t.x - mousePx.x, t.y - mousePx.y);
    if (d < bd) {
      bd = d;
      best = t.edge < 0 ? { kind: "post", node: t.node } : { kind: "arrow", node: t.node, edge: t.edge };
    }
  }
  return best;
}

/**
 * The driftling a click would go to: the one nearest the cursor within a generous reach (never
 * less than 44 px, more when zoomed in), preferring those that can take the skill in hand.
 */
function pick(): number {
  const mx = mousePx.x, my = mousePx.y;
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < sim.stats.spawned; i++) {
    const p = driftlings.positionOf(i);
    const st = sim.lem.state[i]!;
    if (!p || st === LState.EXITING || st === LState.SAVED || st === LState.DEAD) continue;
    const [fx, fy] = toPx(p.clone().setY(p.y + 0.1).project(rig.camera));
    const [hx, hy] = toPx(p.clone().setY(p.y + 0.95).project(rig.camera));
    const sx = hx - fx, sy = hy - fy, len2 = sx * sx + sy * sy || 1;
    const t = Math.max(0, Math.min(1, ((mx - fx) * sx + (my - fy) * sy) / len2));
    const d = Math.hypot(fx + sx * t - mx, fy + sy * t - my);
    const reach = Math.max(44, Math.sqrt(len2) * 1.1);
    let score = d / reach;
    if (score > 1) continue;
    if (selected && !sim.canAssign(i, selected) && !(st === LState.GUIDE && selected === "guide")) score += 0.6;
    if (i === hovered) score -= 0.15;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

// ─── What the armed skill will do ───────────────────────────────────────────
const WHAT: Record<Skill, string> = {
  guide: "stands at a junction and sends everyone the way you point",
  builder: "takes planks: bridges the next gap it comes to",
  basher: "takes a pickaxe: tunnels through the next rock wall",
  digger: "takes a shovel: digs down through the next soft floor",
  floater: "takes an umbrella: drifts safely down any cliff",
  climber: "takes a rope: climbs the next wall",
  wisp: "takes a wisp: floats up the next column of light",
  bomber: "goes boom in 5 s: blasts crumbly walls open",
  lantern: "takes a lantern: lights spirit-glass bridges as it walks",
  prism: "takes a prism: sets it down at the next prism spot to split the light",
  kite: "takes a kite: rides updrafts up",
};
const INTRO: Record<Skill, string> = {
  guide: touchScreen() ? "Guide: tap near a junction, then tap an arrow to plant a signpost" : "Guide: point near a junction and click an arrow to plant a signpost",
  builder: `Builder: ${tapWord()} a driftling to give it planks`,
  basher: `Basher: ${tapWord()} a driftling to give it a pickaxe`,
  digger: `Digger: ${tapWord()} a driftling to give it a shovel`,
  floater: `Floater: ${tapWord()} a driftling to give it an umbrella`,
  climber: `Climber: ${tapWord()} a driftling to give it a rope`,
  wisp: `Wisp: ${tapWord()} a driftling to give it a wisp`,
  bomber: `Bomber: ${tapWord()} a driftling to light its fuse`,
  lantern: `Lantern: ${tapWord()} a driftling to give it a lantern`,
  prism: `Prism: ${tapWord()} a driftling to give it a prism`,
  kite: `Kite: ${tapWord()} a driftling to give it a kite`,
};
function whyNotText(i: number, s: Skill): string | null {
  const why = sim.whyNot(i, s);
  if (!why) return null;
  return why === "none-left" ? `no ${SKILL_NAME[s]}s left` : why === "already" ? "already has that" : why === "busy" ? "busy — wait a moment" : "out of reach";
}

/** The HUD's guidance line and target badge for this frame. */
function guidance(): { text: string | null; tone: "ok" | "no" | "" } {
  if (!selected || sim.finished) return { text: null, tone: "" };
  if (selected === "guide" && nearJunction >= 0) {
    const has = sim.guideAt(nearJunction) >= 0 || sim.posts[nearJunction]! >= 0;
    if (target?.kind === "post") return { text: sim.guideAt(nearJunction) >= 0 ? "Let the guide go (it follows its own sign)" : "Pull up the signpost", tone: "ok" };
    if (!has && sim.left("guide") <= 0) return { text: "No guides left — pull up a signpost to move it", tone: "no" };
    if (target?.kind === "arrow") return { text: has ? "Point the signpost this way" : "Plant a signpost this way — the next driftling along stands guide", tone: "ok" };
    return { text: has ? `${tapWord(true)} another arrow to re-point · ${tapWord()} the sign to pull it up` : `${tapWord(true)} an arrow to send everyone that way`, tone: "" };
  }
  if (target?.kind === "driftling") {
    const i = target.i;
    if (selected === "guide" && sim.lem.state[i] === LState.GUIDE) return { text: "Let this guide go", tone: "ok" };
    const no = whyNotText(i, selected);
    return no ? { text: no, tone: "no" } : { text: WHAT[selected], tone: "ok" };
  }
  if (performance.now() - selectedAt < 2600) return { text: `${INTRO[selected]} · ${sim.left(selected)} left`, tone: "" };
  return { text: null, tone: "" };
}

// ─── Finish ─────────────────────────────────────────────────────────────────
function finish() {
  finishedShown = true;
  const sc = score3(level, sim.stats, sim.tick, sim.skills);
  const secs = Math.ceil(sim.tick / 60);
  audio.stinger(sc.passed ? "win" : "lose");
  if (sc.passed) world.dirt.burst(homes[0]!.tree.hub.clone().add(new Vector3(0, 1.2, 0)), 80, 1.3, [1.0, 0.8, 0.45]);
  const best = autoQueue === null && !q.get("file") ? record(fileName, { stars: sc.passed ? sc.stars : 0, score: sc.total, saved: sim.stats.saved }) : false;
  setTimeout(() => {
    hud.results(
      {
        passed: sc.passed, saved: sim.stats.saved, quota: level.saveQuota, total: level.driftlings, stars: sc.stars, score: sc.total, best,
        timeText: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
        rows: sc.lines.filter((l, k) => l.points !== 0 || k === 0).map((l) => [l.label, `${l.points > 0 ? "+" : ""}${l.points.toLocaleString()}`]),
        note: !sc.passed ? `${level.saveQuota} needed` : sc.stars < 3 ? `3 stars at ${level.stars[1].toLocaleString()}` : sim.stats.saved === level.driftlings ? "everyone home — perfect!" : "three stars!",
      },
      {
        retry: () => start(),
        map: () => (location.href = "/galaxy.html"),
        ...(sc.passed && names[levelIndex + 1] && !q.get("file") ? { next: () => goToLevel(levelIndex + 1) } : {}),
      },
    );
  }, sc.passed ? 1800 : 900);
}
function goToLevel(i: number) {
  const u = new URL(location.href);
  u.searchParams.set("level", String(i + 1));
  location.href = u.toString();
}

// ─── Loop ───────────────────────────────────────────────────────────────────
start();
const w = window as unknown as Record<string, unknown>;
w.__v2 = {
  ...world, gen, arrows, cam, hud,
  solve: () => {
    start();
    autoQueue = runPlan(gen.compiled, spec.solution ?? [], seed).inputs;
  },
  get sim() { return sim; }, get view() { return view; }, driftlings, start, get inputs() { return inputs; },
  setSpeed: (s: number) => (speed = s),
  select: (s: Skill) => selectSkill(s),
  mouseAt: (x: number, y: number) => {
    mousePx.x = x;
    mousePx.y = y;
    mouse.copy(toNdc({ clientX: x, clientY: y }));
  },
  get target() { return target; },
  act: () => act(target),
  showSettings,
  send,
};

const KIT_BADGE: Skill[] = ["guide", "builder", "basher", "digger"];
let last = performance.now();
// Every Driftling the level has, made now; and everything that can turn up mid-game (all that's
// hidden in the scene, every driftling with all its gear, a planted signpost, a laid plank) drawn
// in the first frame, so no shader compiles during play (scripts/hitch.mjs checks).
driftlings.prepare(level.driftlings);
const warmSet = [world.scene, ...driftlings.specimens(), arrows.specimen(), planks.specimen()];
load.end("actors");
stopModels();
// The first frame compiles every shader (a second or so); the loading screen stays up over it.
load.begin("shaders", "Lighting the lanterns");
let loaded = false;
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
  const t = now / 1000;
  if (!paused && !holding && !sim.finished) {
    if (hovered !== hoverWho) {
      hoverWho = hovered;
      hoverSince = now;
    }
    const aiming = settings().gameplay.aimSlowmo && !!selected && hovered >= 0 && now - hoverSince > 250 && sim.canAssign(hovered, selected);
    focus += ((aiming ? 0.7 : 1) - focus) * Math.min(1, dt * 5);
    acc += dt * speed * focus;
    let steps = 0;
    while (acc >= DT && steps < 16) {
      acc -= DT;
      if (autoQueue) while (autoQueue.length && autoQueue[0]!.tick <= sim.tick) send(autoQueue.shift()!);
      driftlings.beforeStep(view);
      handle(sim.step());
      view.sync();
      steps++;
      if (sim.finished) break;
    }
  }
  if (sim.finished && !finishedShown) finish();

  const dragging = !!drag && drag.moved > 6;
  // A finger only aims while it's down; a mouse aims wherever it hovers.
  if (touchMode && !drag) {
    nearJunction = selected === "guide" ? touchJunction : -1;
    target = null;
  } else aim(dragging);
  hovered = target?.kind === "driftling" ? target.i : -1;
  driftlings.hovered = hovered;
  const alpha = paused ? 1 : Math.min(1, acc / DT);
  driftlings.update(view, alpha, t, paused ? 0 : dt, speed);
  for (const p of world.buds.update(driftlings.positions(), dt)) world.dirt.burst(p.clone().setY(p.y + 0.3), 6, 0.25, [1.0, 0.85, 0.9]);
  cam.update(dt);
  // Markers: fuses, and what each driftling carries (kits, umbrellas, ropes, wisps).
  const marks: { id: number; x: number; y: number; fuse: number; badges: Skill[] }[] = [];
  for (let i = 0; i < sim.stats.spawned; i++) {
    const L = sim.lem, st = L.state[i]!;
    if (st === LState.DEAD || st === LState.SAVED || st === LState.EXITING) continue;
    const badges: Skill[] = [];
    if (L.kit[i]) badges.push(KIT_BADGE[L.kit[i]!]!);
    if (L.flags[i]! & 1) badges.push("floater");
    if (L.flags[i]! & 2) badges.push("climber");
    if (L.flags[i]! & 4) badges.push("wisp");
    const fuse = L.fuse[i]! >= 0 ? Math.ceil(L.fuse[i]! / 60) : 0;
    if (!badges.length && !fuse) continue;
    const p = driftlings.positionOf(i);
    if (!p) continue;
    const v = p.clone().setY(p.y + 1.25).project(rig.camera);
    if (v.z > 1) continue;
    const [x, y] = toPx(v);
    marks.push({ id: i, x, y, fuse, badges });
  }
  hud.markers(marks);
  const armedForJunctions = selected === "guide" && (sim.left("guide") > 0 || arrows.junctions.some((n) => sim.posts[n]! >= 0 || sim.guideAt(n) >= 0));
  arrows.update(sim, dt, nearJunction, armedForJunctions && !sim.finished, target?.kind === "arrow" ? `${target.node}:${target.edge}` : "");
  world.update(t, dt, driftlings.positions(), mouse);
  entrance.update(t, dt, rig.camera.position);
  for (const h of homes) h.tree.update(dt, t);
  planks.update(dt);
  links.update(dt, t, sim, (i) => driftlings.positionOf(i) ?? null);
  // Lantern-bearers light their surroundings (and any spirit glass they near).
  world.setLanterns(driftlings.lanternSpots(view));
  // The ring under the target driftling, the badge over it, the line of guidance on the shelf.
  const g = guidance();
  const ok = g.tone !== "no";
  const hc = settings().access.highContrast;
  (driftlings.ring.material as MeshBasicNodeMaterial).color.set(hovered >= 0 && selected ? (ok ? (hc ? "#ffffff" : skillColor(selected)) : "#e0685a") : "#fff4c8");
  driftlings.ring.scale.setScalar(hc ? 1.35 : 1);
  if (hovered >= 0 && selected) {
    const p = driftlings.positionOf(hovered)!;
    const [x, y] = toPx(p.clone().setY(p.y + 1.55).project(rig.camera));
    hud.target({ x, y, skill: selected, ok });
  } else hud.target(null);
  hud.status(g.text, g.tone);
  hud.cursor(mousePx.x, mousePx.y, touchMode || dragging || target?.kind === "arrow" || target?.kind === "post" ? null : selected, target ? (ok ? "ok" : "no") : "idle");
  canvas.style.cursor = dragging ? "grabbing" : target && target.kind !== "driftling" ? "pointer" : "default";
  const left: Partial<Record<Skill, number>> = {};
  for (const s of hud.skills) left[s] = sim.left(s);
  hud.update({
    saved: sim.stats.saved, lost: sim.stats.dead, out: sim.stats.spawned, total: level.driftlings, quota: level.saveQuota,
    timeLeft: level.timeLimit - sim.tick, par: level.parTime, elapsed: sim.tick, skills: left, selected, paused, speed, nukeArmed, rewinds: rewindsLeft, rate: sim.rate,
  });
  // The first frame also draws the warm-up set (shown just for this render).
  const unwarm = warmSet.length ? warmUp(world.scene, warmSet.splice(0)) : null;
  world.render();
  unwarm?.();
  gate.end();
});
