import { Vector2, Vector3 } from "three/webgpu";
import type { MeshBasicNodeMaterial } from "three/webgpu";
import { Cause, LState, PathSim, blastPoint, departDirOf, edgeLen, edgePoint, score3, type Input, type SimEvent, type Skill } from "@lr/pathsim";
import { runPlan } from "@lr/levels3";
import { createRenderer } from "./gfx/renderer";
import { buildWorld } from "./world/world";
import { FreeCam } from "./gfx/freeCam";
import { SimLemmings } from "./actors/simLemmings";
import { Planks } from "./world/levelProps";
import { HomeTree, StonePortal } from "./world/home3d";
import { loadBridge } from "./world/decor";
import { FeltHud, SKILL_COLOR, SKILL_NAME } from "./hud/feltHud";
import { audio, initAudio } from "../audio";
import { PathView, departHeading, headingOf } from "./path/pathView";
import { BranchArrows } from "./path/branchArrows";
import { LinkProps } from "./path/linkProps";
import { levelNames, loadLevel } from "./path/levelWorld";
import { mountCamPanel } from "./path/camPanel";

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
const { gen, fieldBytes, def } = loadLevel(fileName);
const level = gen.level, spec = gen.spec;
document.title = `${level.name} · Driftlings`;

const canvas = document.getElementById("c") as HTMLCanvasElement;
const { renderer, webgpu } = await createRenderer(canvas);
const wv = (p: [number, number, number]) => new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);
// Worn trails along every path on the ground (grass stays short there).
const trails = gen.compiled.edges.filter((e) => (e.kind === "walk" || e.kind === "tunnel" || e.kind === "blast") && !e.cave).map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
const isl = gen.decor.island;
const overview = new Vector3(isl.cx, def.heightAt(isl.cx, isl.cz), isl.cz);
const world = await buildWorld({ renderer, webgpu, bridge: false, paths: trails, overview }, def);
const { rig } = world;
rig.yaw = 0.8;
rig.pitchBias = 0.12;
const cam = new FreeCam(rig, { heightAt: def.heightAt, bounds: { x0: 2, x1: def.size[0] - 2, z0: 2, z1: def.size[2] - 2 } });
rig.zoomGoal = rig.zoom = Number(q.get("zoom") ?? 0.28);
if (q.get("camtest")) mountCamPanel(cam);

const lemmings = await SimLemmings.create(`/assets/${q.get("model") ?? "lemming_v4"}.glb`);
world.scene.add(lemmings.group);
// The stone portal stands just behind the entrance; the lantern-tree home at each way home.
const entNode = level.nodes[level.entrance.node]!;
const entYaw = (departHeading(level, level.entrance.edge, level.entrance.node) / 4096) * Math.PI * 2;
const entFwd = new Vector3(Math.sin(entYaw), 0, Math.cos(entYaw));
const portalSrc = await StonePortal.load();
const entrance = new StonePortal(portalSrc, wv(entNode.pos).addScaledVector(entFwd, -1.3), entYaw);
world.scene.add(entrance.group);
const homeSrc = await HomeTree.load();
const homes = level.nodes.flatMap((n, k) => {
  if (!n.exit) return [];
  const e = level.edges.findIndex((E) => E.a === k || E.b === k);
  const yaw = e >= 0 ? (departHeading(level, e, k) / 4096) * Math.PI * 2 : 0;
  const tree = new HomeTree(homeSrc, wv(n.pos), yaw);
  world.scene.add(tree.group);
  return [{ node: k, tree }];
});
lemmings.exitHub = homes[0]?.tree.hub ?? null;
const { plank } = await loadBridge();
const planks = new Planks(plank.clone(true));
world.scene.add(planks.group);
const arrows = new BranchArrows(level);
world.scene.add(arrows.group);
const links = new LinkProps(level);
world.scene.add(links.group);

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
let focus = 1;
let hoverSince = 0, hoverWho = -1;
const mousePx = { x: -100, y: -100 };
let chain = 0, lastExit = -999;
let finishedShown = false;
const REWINDS = 3, REWIND_TICKS = 5 * 60;
let rewindsLeft = REWINDS;
let muted = false;
let seed = 1;

const hud = new FeltHud({
  onSkill: (s) => selectSkill(s as Skill),
  onPause: () => togglePause(),
  onSpeed: () => cycleSpeed(),
  onNuke: () => nuke(),
  onRestart: () => start(),
  onRewind: () => rewind(),
  onPhase: () => {},
  onSound: () => {
    muted = !muted;
    audio.setVolumes({ master: muted ? 0 : 0.8 });
  },
});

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
  speed = 1;
  paused = false;
  chain = 0;
  lastExit = -999;
  finishedShown = false;
  planks.clear();
  world.grass.clearHoles();
  lemmings.reset();
  world.buds.reset();
  rewindsLeft = REWINDS;
  world.terrain.reload(fieldBytes.slice());
  hud.setup({ world: `the ${spec.world}`, name: level.name, lemmings: level.lemmings, quota: level.saveQuota, skills: level.skills, hint: level.hint });
  selected = (hud.skills[0] as Skill) ?? null;
  hud.phase(false, false);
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
  lemmings.reset();
  acc = 0;
  chain = 0;
  rewindsLeft--;
  audio.sfx("rewind");
  hud.banner(`rewound 5 s · ${rewindsLeft} left`, "#9d86d4");
}

function selectSkill(s: Skill) {
  selected = s;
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
  hud.hint(`release rate ${r}`, 900);
}
function clickLemming(i: number) {
  // Clicking a guide lets it go (back into the crowd, the way it points).
  if (sim.lem.state[i] === LState.GUIDE && (selected === "guide" || !selected || !sim.canAssign(i, selected))) {
    send({ tick: sim.tick, kind: "release", lemming: i });
    return;
  }
  if (!selected || !sim.canAssign(i, selected)) {
    audio.sfx("uiBack");
    return;
  }
  send({ tick: sim.tick, kind: "assign", lemming: i, skill: selected });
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
        lemmings.onLand(e.id, 800, performance.now() / 1000);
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
        const hp = lemmings.positionOf(e.id);
        if (hp) {
          const v = hp.clone().setY(hp.y + 0.6).project(rig.camera);
          hud.pop((v.x * 0.5 + 0.5) * innerWidth + 44, (-v.y * 0.5 + 0.5) * innerHeight, e.skill as never);
        }
        break;
      }
      case "guide":
        audio.sfx("signpost", { pos: at(lemWorld(e.id)) });
        if (e.node >= 0 && sim.tick > 0) hud.hint("click an arrow to point the way · click the guide to let it go", 2600);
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
        rig.shake(0.3);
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
canvas.addEventListener("pointerdown", (e) => {
  void initAudio().then(() => {
    audio.setWorld("meadow");
    audio.setVolumes({ master: muted ? 0 : 0.8 });
  });
  cam.pointerDown(e);
  drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
});
addEventListener("pointerup", () => {
  const click = cam.pointerUp();
  if (click) {
    // A guide's arrow first (pointing the way), then a lemming.
    const a = arrowUnderMouse();
    if (a) send({ tick: sim.tick, kind: "point", lemming: a.lemming, edge: a.edge });
    else if (hovered >= 0) clickLemming(hovered);
    else if (cam.scheme === "orbit") {
      const g = world.pickGround(mouse);
      if (g) cam.centreOn(g);
    }
  }
  drag = null;
});
addEventListener("pointermove", (e: PointerEvent) => {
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
canvas.addEventListener("dblclick", () => {
  const i = hovered;
  if (i < 0) return;
  cam.follow = () => {
    const p = lemmings.positionOf(i);
    return p ? p.clone().setY(p.y + 0.4) : null;
  };
  rig.zoomGoal = Math.max(rig.zoomGoal, 0.7);
});
addEventListener("keydown", (e: KeyboardEvent) => {
  const k = e.key.toLowerCase();
  if (/^[1-9]$/.test(k)) {
    const s = hud.skills[Number(k) - 1];
    if (s) selectSkill(s as Skill);
  } else if (k === " ") {
    e.preventDefault();
    if (!e.repeat) {
      spaceDown = true;
      spaceDragged = false;
    }
  } else if (k === "p") togglePause();
  else if (k === "f") cycleSpeed();
  else if (k === "n") nuke();
  else if (k === "r") start();
  else if (k === "backspace" || k === "z") rewind();
  else if (k === "-" || k === "_") setRate(Math.max(1, sim.rate - 10));
  else if (k === "=" || k === "+") setRate(Math.min(99, sim.rate + 10));
  else if (k.startsWith("arrow")) e.preventDefault();
});

// Space pauses — unless it was held to drag the camera around.
let spaceDown = false, spaceDragged = false;
addEventListener("keyup", (e: KeyboardEvent) => {
  if (e.key !== " ") return;
  if (spaceDown && !spaceDragged) togglePause();
  spaceDown = false;
});
addEventListener("pointermove", () => {
  if (spaceDown && drag && drag.moved > 6) spaceDragged = true;
});

function arrowUnderMouse() {
  let best: { lemming: number; edge: number } | null = null, bd = 34;
  for (const t of arrows.targets(rig.camera)) {
    const d = Math.hypot(t.x - mousePx.x, t.y - mousePx.y);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

/** The lemming under the cursor (screen-space capsule from feet to head). */
function pick(): number {
  const mx = mousePx.x, my = mousePx.y;
  const toPx = (v: Vector3) => [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight] as const;
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < sim.stats.spawned; i++) {
    const p = lemmings.positionOf(i);
    if (!p || sim.lem.state[i] === LState.EXITING) continue;
    const [fx, fy] = toPx(p.clone().setY(p.y + 0.1).project(rig.camera));
    const [hx, hy] = toPx(p.clone().setY(p.y + 0.95).project(rig.camera));
    const sx = hx - fx, sy = hy - fy, len2 = sx * sx + sy * sy || 1;
    const t = Math.max(0, Math.min(1, ((mx - fx) * sx + (my - fy) * sy) / len2));
    const d = Math.hypot(fx + sx * t - mx, fy + sy * t - my);
    const radius = Math.max(18, Math.sqrt(len2) * 0.42);
    let score = d / radius;
    if (score > 1.6) continue;
    if (selected && !sim.canAssign(i, selected)) score += 0.35;
    if (i === hovered) score -= 0.25;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

// ─── What the armed skill will do ───────────────────────────────────────────
const WHAT: Record<Skill, string> = {
  guide: "stands at the next junction: click an arrow to send everyone that way",
  builder: "carries planks: bridges the next gap it's sent to",
  basher: "carries a mallet: tunnels through the next rock it's sent to",
  digger: "carries a spade: digs down through the next soft floor",
  floater: "keeps an umbrella: drifts safely down from any cliff",
  climber: "climbs the next wall it's sent to",
  wisp: "carries a wisp: floats up the next column of light",
  bomber: "goes boom in 5 s: blasts crumbly walls open",
};
const STATE: Record<number, string> = {
  [LState.ARRIVE]: "arriving", [LState.WALK]: "walker", [LState.GUIDE]: "guide · click to let go", [LState.BUILD]: "building",
  [LState.BASH]: "tunnelling", [LState.DIG]: "digging", [LState.FALL]: "falling!", [LState.FLOAT]: "floating", [LState.LIFT]: "floating up",
  [LState.CLIMB]: "climbing", [LState.EXITING]: "home!",
};
function label(i: number): string {
  const L = sim.lem;
  const tags: string[] = [];
  if (L.kit[i] === 1) tags.push("planks");
  if (L.kit[i] === 2) tags.push("mallet");
  if (L.kit[i] === 3) tags.push("spade");
  if (L.flags[i]! & 1) tags.push("umbrella");
  if (L.flags[i]! & 2) tags.push("rope");
  if (L.flags[i]! & 4) tags.push("wisp");
  if (L.fuse[i]! >= 0) tags.push(`💥 ${Math.ceil(L.fuse[i]! / 60)}`);
  const s = STATE[L.state[i]!] ?? "";
  return tags.length ? `${s} · ${tags.join(" · ")}` : s;
}
function whatText(i: number, s: Skill): { what: string; tone: "ok" | "warn" | "no" } {
  const why = sim.whyNot(i, s);
  if (!why) return { what: WHAT[s], tone: "ok" };
  const text = why === "none-left" ? `no ${SKILL_NAME[s]}s left` : why === "already" ? `already has that` : why === "busy" ? "busy, wait a moment" : "out of reach";
  return { what: text, tone: "no" };
}

// ─── Finish ─────────────────────────────────────────────────────────────────
function finish() {
  finishedShown = true;
  const sc = score3(level, sim.stats, sim.tick, sim.skills);
  const secs = Math.ceil(sim.tick / 60);
  audio.stinger(sc.passed ? "win" : "lose");
  if (sc.passed) world.dirt.burst(homes[0]!.tree.hub.clone().add(new Vector3(0, 1.2, 0)), 80, 1.3, [1.0, 0.8, 0.45]);
  setTimeout(() => {
    hud.results(
      {
        passed: sc.passed, saved: sim.stats.saved, quota: level.saveQuota, total: level.lemmings, stars: sc.stars, score: sc.total,
        timeText: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
        rows: sc.lines.filter((l, k) => l.points !== 0 || k === 0).map((l) => [l.label, `${l.points > 0 ? "+" : ""}${l.points.toLocaleString()}`]),
        note: !sc.passed ? `${level.saveQuota} needed` : sc.stars < 3 ? `3 stars at ${level.stars[1].toLocaleString()}` : sim.stats.saved === level.lemmings ? "everyone home — perfect!" : "three stars!",
      },
      {
        retry: () => start(),
        ...(sc.passed && names[levelIndex + 1] ? { next: () => goToLevel(levelIndex + 1) } : {}),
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
  ...world, gen,
  solve: () => {
    start();
    autoQueue = runPlan(gen.compiled, spec.solution ?? [], seed).inputs;
  },
  get sim() { return sim; }, get view() { return view; }, lemmings, start, get inputs() { return inputs; },
  setSpeed: (s: number) => (speed = s),
  send,
};

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (!paused && !sim.finished) {
    if (hovered !== hoverWho) {
      hoverWho = hovered;
      hoverSince = now;
    }
    const aiming = !!selected && hovered >= 0 && now - hoverSince > 250 && sim.canAssign(hovered, selected);
    focus += ((aiming ? 0.7 : 1) - focus) * Math.min(1, dt * 5);
    acc += dt * speed * focus;
    let steps = 0;
    while (acc >= DT && steps < 16) {
      acc -= DT;
      if (autoQueue) while (autoQueue.length && autoQueue[0]!.tick <= sim.tick) send(autoQueue.shift()!);
      lemmings.beforeStep(view.asSim2);
      handle(sim.step());
      view.sync();
      steps++;
      if (sim.finished) break;
    }
  }
  if (sim.finished && !finishedShown) finish();
  hovered = drag && drag.moved > 6 ? -1 : pick();
  lemmings.hovered = hovered;
  const alpha = paused ? 1 : Math.min(1, acc / DT);
  lemmings.update(view.asSim2, alpha, t, paused ? 0 : dt, speed);
  for (const p of world.buds.update(lemmings.positions(), dt)) world.dirt.burst(p.clone().setY(p.y + 0.3), 6, 0.25, [1.0, 0.85, 0.9]);
  cam.update(dt);
  hud.markers(lemmings.markers(view.asSim2, rig.camera));
  arrows.update(sim);
  world.update(t, dt, lemmings.positions(), mouse);
  entrance.update(t, dt, rig.camera.position);
  for (const h of homes) h.tree.update(dt, t);
  planks.update(dt);
  links.update(dt, t, sim);
  const tip = hovered >= 0 && selected ? whatText(hovered, selected) : null;
  (lemmings.ring.material as MeshBasicNodeMaterial).color.set(tip ? (tip.tone === "no" ? "#e0685a" : SKILL_COLOR[selected!]) : "#fff4c8");
  if (hovered >= 0) {
    const p = lemmings.positionOf(hovered)!;
    const v = p.clone().setY(p.y + 1.15).project(rig.camera);
    hud.tip((v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, { who: label(hovered), what: tip?.what, tone: tip?.tone });
  } else hud.tip(0, 0, null);
  const overArrow = !drag && arrowUnderMouse();
  hud.cursor(mousePx.x, mousePx.y, drag?.moved || overArrow ? null : (selected as never), tip ? tip.tone : "idle");
  canvas.style.cursor = drag && drag.moved > 6 ? "grabbing" : overArrow ? "pointer" : "default";
  hud.update({
    saved: sim.stats.saved, lost: sim.stats.dead, out: sim.stats.spawned, total: level.lemmings, quota: level.saveQuota,
    timeLeft: level.timeLimit - sim.tick, par: level.parTime, elapsed: sim.tick, skills: sim.skills, selected: selected as never, paused, speed, nukeArmed, rewinds: rewindsLeft,
  });
  world.render();
});
