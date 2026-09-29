import { Vector2, Vector3 } from "three/webgpu";
import { deserializeField } from "@lr/field";
import {
  BOMB_R, Cause, Down, FLAG_CLIMBER, FLAG_FLOATER, LState, dirToWorld, PLANK_RISE, SIGNPOST, SIM2_VERSION, Sim2, forecastBash, forecastBuild, forecastDig, isSplat, score2,
  type AssignBlock, type BashForecast, type BuildForecast, type DigForecast, type Input, type Skill,
} from "@lr/sim2";
import { CAMPAIGN2, runRules } from "@lr/levels2";
import { createRenderer } from "./gfx/renderer";
import { GravityStones, UnderGlow } from "./world/gravityStones";
import { buildWorld } from "./world/world";
import { WORLD_DEFS } from "./world/worldDefs";
import { BodyViews } from "./actors/bodyViews";
import { CritterViews } from "./actors/critters";
import { FreeCam } from "./gfx/freeCam";
import { SimLemmings } from "./actors/simLemmings";
import { Planks } from "./world/levelProps";
import { LanternTree, MagicWhirl } from "./world/portals";
import { heightOf, loadTree } from "./world/props";
import { loadBridge } from "./world/decor";
import { FeltHud, SKILL_COLOR, SKILL_NAME } from "./hud/feltHud";
import { SkillGhost } from "./actors/skillGhost";
import type { MeshBasicNodeMaterial } from "three/webgpu";
import { audio, initAudio } from "../audio";
import { submitReplay2 } from "./net2";

const Q = 1024;
const DT = 1 / 60;
const q = new URLSearchParams(location.search);
/** ?level= takes a number (1-based), a word from the name ("hollow") or the id. */
const pickLevel = (key: string | null) => {
  if (!key) return 0;
  const n = Number(key);
  if (Number.isInteger(n) && n >= 1 && n <= CAMPAIGN2.length) return n - 1;
  const k = CAMPAIGN2.findIndex((c) => c.level.id === key || c.level.name.toLowerCase().includes(key.toLowerCase()));
  return Math.max(0, k);
};
const levelIndex = pickLevel(q.get("level"));
const entry = CAMPAIGN2[levelIndex]!;
const level = entry.level;
const def = WORLD_DEFS[level.id]!;
/** Per-level opening camera: overview point, yaw, zoom. */
const VIEW: Record<string, { at: [number, number, number]; yaw: number; zoom: number; pitch?: number }> = {
  "v2-meadow-brook": { at: [22, 13.5, 28], yaw: 0.95, zoom: 0.42 },
  // Aim above the gully floor so the banks don't catch the camera; look down into it.
  "v2-tumbledown-hollow": { at: [25, 16.5, 20], yaw: 0.35, zoom: 0.42, pitch: 0.3 },
  "v2-lantern-mere": { at: [25, 15, 19], yaw: 0.3, zoom: 0.38, pitch: 0.3 },
  // From the south-east, low enough to see the brink, the face and a glimpse beneath.
  "v2-topsy-isle": { at: [28, 15, 18], yaw: 0.75, zoom: 0.36, pitch: -0.05 },
};
const view = VIEW[level.id]!;

const canvas = document.getElementById("c") as HTMLCanvasElement;
const { renderer, webgpu } = await createRenderer(canvas);
const fieldBytes = new Uint8Array(await (await fetch(def.fieldUrl)).arrayBuffer());

const ent = level.entrances[0]!, ex = level.exits[0]!;
const entP = new Vector3(ent.pos[0] / Q, def.heightAt(ent.pos[0] / Q, ent.pos[2] / Q), ent.pos[2] / Q);
const exP = new Vector3(ex.pos[0] / Q, ex.pos[1] / Q, ex.pos[2] / Q);
// Mow a faint footpath along the lemmings' line: a quiet hint of where they'll walk.
const path = Array.from({ length: 40 }, (_, i) => entP.clone().lerp(exP, i / 39));

const world = await buildWorld({ renderer, webgpu, bridge: false, paths: [path], overview: new Vector3(...view.at) }, def);
const { rig } = world;
rig.yaw = view.yaw;
rig.pitchBias = view.pitch ?? 0;
const cam = new FreeCam(rig, { heightAt: def.heightAt, underAt: def.underAt, bounds: { x0: 2, x1: def.size[0] - 2, z0: 2, z1: def.size[2] - 2 } });
rig.zoomGoal = rig.zoom = Number(q.get("zoom") ?? view.zoom);

const lemmings = await SimLemmings.create(`/assets/${q.get("model") ?? "lemming_v4"}.glb`);
world.scene.add(lemmings.group);
// The sky portal lemmings drift down from, and the whirligig that whisks them home.
const entrance = new MagicWhirl(new Vector3(ent.pos[0] / Q, ent.pos[1] / Q + 0.7, ent.pos[2] / Q));
world.scene.add(entrance.group);
const treeSrc = await loadTree();
// The lantern tree's hollow faces the way the crowd arrives (from the entrance side).
const arriveHeading = (Math.round((Math.atan2(exP.x - entP.x, exP.z - entP.z) / (Math.PI * 2)) * 4096) + 4096) % 4096;
const exitHouse = new LanternTree(treeSrc, heightOf(treeSrc), exP, arriveHeading);
if (def.hangingExit) {
  // Under the island the tree hangs upside down from the rock (turned about the exit point).
  exitHouse.group.rotation.x = Math.PI;
  exitHouse.group.position.set(0, 2 * exP.y, 2 * exP.z);
  exitHouse.hub.set(exitHouse.hub.x, 2 * exP.y - exitHouse.hub.y, 2 * exP.z - exitHouse.hub.z);
}
world.scene.add(exitHouse.group);
// Where the lemmings' world turns round.
const stones = new GravityStones(level.gravityStones ?? [], def.heightAt);
world.scene.add(stones.group);
// Islands you can walk under: sky-light bouncing up from below, and motes drifting there.
const underGlow = def.underAt ? new UnderGlow(def) : null;
if (underGlow) world.scene.add(underGlow.group);
lemmings.exitHub = exitHouse.hub;
const { plank } = await loadBridge();
/** A plank template with its own materials. */
const plankSrc = (src: typeof plank) => {
  const c = src.clone(true);
  c.traverse((o) => {
    const m = o as unknown as { isMesh?: boolean; material?: { clone(): unknown } };
    if (m.isMesh && m.material) m.material = m.material.clone() as never;
  });
  return c;
};
const planks = new Planks(plankSrc(plank));
world.scene.add(planks.group);
// Spirit levels carry a second, never-edited field: the spirit structures lanterns light.
const spiritBytes: Uint8Array | null = world.spiritBytes;
const spiritField = spiritBytes ? deserializeField(spiritBytes) : null;
/** Each attempt gets its own seed: the lemmings wander differently every try (?seed= pins it). */
let seed = 1;
const newSim = () => new Sim2(level, deserializeField(fieldBytes), spiritField, seed);
const bodyViews = new BodyViews(newSim());
const critters = new CritterViews(level, def.heightAt);
world.scene.add(critters.group);
world.scene.add(bodyViews.group);
const ghost = new SkillGhost();
world.scene.add(ghost.group);

// ─── Game state ──────────────────────────────────────────────────────────────
let sim: Sim2;
let inputs: Input[] = [];
/** Dev/test: inputs fed as if a player clicked them (so the run is submitted). */
let autoQueue: Input[] | null = null;
let acc = 0;
let speed = 1;
let paused = false;
let nukeArmed = false;
let selected: Skill | null = null;
let hovered = -1;
/** Time scale that eases down while a skill is armed over a lemming (render pacing only). */
let focus = 1;
/** Aim assist: time eases to this pace after hovering a lemming for a moment (M toggles). */
const SLOWMO = Number(q.get("slowmo") ?? 0.7);
let slowmoOn = (() => {
  try {
    return localStorage.getItem("lr.slowmo") !== "off";
  } catch {
    return true;
  }
})();
let hoverSince = 0, hoverWho = -1;
const mousePx = { x: -100, y: -100 };
let chain = 0, lastExit = -999;
let finishedShown = false;
const REWINDS = 3;
const REWIND_TICKS = 5 * 60;
let rewindsLeft = REWINDS;
let muted = false;

const hud = new FeltHud({
  onSkill: (s) => selectSkill(s),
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

function start() {
  seed = q.get("seed") ? Number(q.get("seed")) : (Math.random() * 0xffffffff) >>> 0;
  autoQueue = null;
  sim = newSim();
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
  bodyViews.reset(sim);
  world.buds.reset();
  rewindsLeft = REWINDS;
  world.terrain.reload(fieldBytes.slice());
  hud.setup({ world: entry.world, name: level.name, lemmings: level.lemmings, quota: level.saveQuota, skills: level.skills, hint: level.hint });
  selected = hud.skills[0] ?? null;
  hud.phase(false, false);
}

/**
 * Jump back five seconds: re-run the level from the start with the inputs made before the
 * rewind point. Exact (the sim is deterministic), and the input log stays a valid replay.
 */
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
  while (sim.tick < target) {
    for (const e of sim.step()) {
      if (e.t === "brush") {
        brushes.push(e.brush);
        if (e.brush.op === "sphere") world.grass.addHole(new Vector3(e.brush.x / 64, e.brush.y / 64, e.brush.z / 64), e.brush.r / 64);
      } else if (e.t === "plank") planks.add(e.pos, e.heading, true);
    }
  }
  world.terrain.reload(fieldBytes.slice(), brushes);
  lemmings.reset();
  bodyViews.reset(sim);
  acc = 0;
  chain = 0;
  rewindsLeft--;
  audio.sfx("rewind");
  hud.banner(`rewound 5 s · ${rewindsLeft} left`, "#9d86d4");
}

function selectSkill(s: Skill) {
  if (s === "turner" && selected === "turner") hud.turnLeft = !hud.turnLeft;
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
function nuke() {
  if (sim.nuked) return;
  if (!nukeArmed) {
    nukeArmed = true;
    hud.hint("press nuke again… oh no!", 1800);
    setTimeout(() => (nukeArmed = false), 2000);
    return;
  }
  nukeArmed = false;
  const inp: Input = { tick: sim.tick, kind: "nuke" };
  sim.push(inp);
  inputs.push(inp);
  audio.sfx("nuke");
}
function assign(i: number, right: boolean) {
  if (!selected || !sim.canAssign(i, selected)) {
    audio.sfx("uiBack");
    return;
  }
  // Right-click assigns a signpost pointing the other way.
  const inp: Input = { tick: sim.tick, kind: "assign", lemming: i, skill: selected, ...(selected === "turner" ? { param: hud.turnLeft !== right ? 0 : 1 } : {}) };
  sim.push(inp);
  inputs.push(inp);
}

// ─── Sim events → world, audio, HUD ─────────────────────────────────────────
const wp = (p: [number, number, number]) => new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);
function lemWorld(i: number) {
  return new Vector3(sim.lem.x[i]! / Q, sim.lem.y[i]! / Q, sim.lem.z[i]! / Q);
}
const at = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];
function handle(events: ReturnType<Sim2["step"]>) {
  const brushes: unknown[] = [];
  for (const e of events) {
    switch (e.t) {
      case "spawn":
        entrance.spawn();
        if (e.id === 0) audio.sfx("spawnDoor");
        audio.voice(e.id % 3 === 0 ? "letsgo" : "hup", { pos: at(lemWorld(e.id)), seed: e.id });
        break;
      case "saved": {
        chain = e.tick - lastExit <= 40 ? chain + 1 : 1;
        lastExit = e.tick;
        exitHouse.cheer();
        audio.sfx("exitSaved", { pos: at(exP), pitch: 1 + Math.min(10, chain - 1) * 0.06 });
        if (e.id % 3 === 0) audio.voice("yay", { pos: at(exP), seed: e.id });
        if (chain >= 3) hud.banner(`${["", "", "", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][Math.min(10, chain)]} in a row!`);
        // A spiral of petals where they vanish into the hub.
        // A puff of warm sparks at the hollow as they slip inside.
        world.dirt.burst(exitHouse.hub.clone(), 16, 0.6, [1.0, 0.85, 0.5]);
        world.dirt.burst(exitHouse.hub.clone(), 8, 0.4, [1.0, 0.95, 0.75]);
        break;
      }
      case "death": {
        const p = lemWorld(e.id);
        if (e.cause === Cause.DROWNED) {
          world.dirt.burst(p, 26, 0.7, [0.75, 0.92, 1.0]);
          audio.sfx("water", { pos: at(p) });
        } else if (e.cause !== Cause.EXPLODED) {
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
          hud.pop((v.x * 0.5 + 0.5) * innerWidth + 44, (-v.y * 0.5 + 0.5) * innerHeight, e.skill);
        }
        if (e.skill === "blocker" || e.skill === "turner") audio.sfx(e.skill === "turner" ? "signpost" : "blockerPlant", { pos: at(lemWorld(e.id)) });
        break;
      }
      case "brush": {
        brushes.push(e.brush);
        if (e.brush.op === "cut") world.grass.addHole(new Vector3(e.brush.x / 64, e.brush.y / 64, e.brush.z / 64), (e.brush.hw * 1.2) / 64);
        if (e.brush.op === "sphere") {
          const p = new Vector3(e.brush.x / 64, e.brush.y / 64, e.brush.z / 64);
          const r = e.brush.r / 64;
          world.grass.addHole(p, r);
          if (r < 1) {
            world.dirt.burst(p, 8, 0.45);
            const st = sim.lem.state[e.id];
            audio.sfx(st === LState.BASH ? "bash" : "dig", { pos: at(p) });
          }
        }
        break;
      }
      case "plank":
        planks.add(e.pos, e.heading);
        audio.sfx("brick", { pos: at(wp(e.pos)) });
        break;
      case "explode": {
        const p = wp(e.pos);
        world.dirt.burst(p, 90, 1.6);
        world.birds.scatter(p);
        rig.shake(0.3);
        audio.sfx("explode", { pos: at(p) });
        break;
      }
      case "pop": {
        // The arrival bubble bursts as it touches down.
        const p = lemWorld(e.id).add(new Vector3(0, 0.5, 0));
        world.dirt.burst(p, 16, 0.55, [0.8, 0.92, 1.0]);
        audio.sfx("collectGem", { pos: at(p), pitch: 1.6 });
        break;
      }
      case "body": {
        const h = e.hit, p = wp(h.pos);
        if (h.kind === "swallow") {
          // The whirligig gulps it down: a burst of petals and a mighty spin.
          world.dirt.burst(exitHouse.hub.clone(), 70, 1.4, [1.0, 0.75, 0.85]);
          exitHouse.cheer(4);
          rig.shake(0.2);
          audio.sfx("teleport", { pos: at(p) });
          hud.banner("gulp!", "#e98fa0");
        } else if (h.kind === "smash") {
          // Cracked sandstone bursts apart.
          world.dirt.burst(p, 110, 1.8, [0.86, 0.78, 0.62]);
          world.dirt.burst(p, 40, 1.1, [0.62, 0.55, 0.45]);
          world.birds.scatter(p);
          rig.shake(0.45);
          audio.sfx("explode", { pos: at(p), pitch: 0.6 });
          hud.banner("crash!", "#c9a574");
        } else if (h.kind === "bounce" || h.kind === "wall" || h.kind === "tip") {
          const k = Math.min(1, h.strength / 40);
          if (k > 0.12) {
            world.dirt.burst(p, Math.round(10 + 30 * k), 0.5 + k, [0.55, 0.47, 0.38]);
            rig.shake(0.08 + 0.2 * k);
            audio.sfx(h.kind === "tip" ? "stamp" : "brick", { pos: at(p), pitch: 0.55 + 0.3 * (1 - k) });
            if (k > 0.5) world.birds.scatter(p);
          }
        } else if (h.kind === "settle") {
          world.dirt.burst(p, 26, 0.7, [0.5, 0.4, 0.3]);
          audio.sfx("stamp", { pos: at(p), pitch: 0.7 });
        }
        break;
      }
      case "land":
        lemmings.onLand(e.id, e.height, performance.now() / 1000);
        if (e.height > 900) audio.sfx("land", { pos: at(lemWorld(e.id)) });
        break;
      case "turn":
        break;
      case "sniff":
        if (sim.tick % 2 === 0) audio.voice("hmm", { pos: at(lemWorld(e.id)), seed: e.id });
        break;
      case "gust": {
        // Wind: the grass bows, leaves fly.
        world.grass.wind.value = e.on ? 3 : 1;
        if (e.on) {
          const c = new Vector3(def.size[0] / 2, def.heightAt(def.size[0] / 2, def.size[2] / 2) + 1.5, def.size[2] / 2);
          for (let k = 0; k < 5; k++) world.dirt.burst(c.clone().add(new Vector3((k - 2) * 4, 0, (k % 2) * 3 - 1.5)), 12, 0.8, [0.55, 0.75, 0.35]);
          audio.sfx("shift", { pitch: 0.6 });
        }
        break;
      }
      case "gravity": {
        // A gravity stone takes hold: the ring flares, sparks, and the world turns with a whoosh.
        stones.flare(e.stone);
        const p = lemWorld(e.id);
        world.dirt.burst(p, 18, 0.7, [0.7, 0.6, 1.0]);
        audio.sfx("gravityFlip", { pos: at(p) });
        break;
      }
      case "lantern": {
        // A lantern is raised: a warm chime, a bloom of sparks, spirit things nearby wake up.
        const p = lemWorld(e.id).add(new Vector3(0, 1, 0));
        world.dirt.burst(p, 30, 0.7, [1.0, 0.85, 0.5]);
        audio.sfx("collectGolden", { pos: at(p), pitch: 0.8 });
        break;
      }
    }
  }
  world.terrain.applyBrushes(brushes);
}

// A lantern wakes a spirit bridge: a rising shimmer of aurora sparks and a bright chime.
world.onSpiritWake = (at) => {
  for (let k = 0; k < 3; k++) world.dirt.burst(at.clone().add(new Vector3((k - 1) * 1.2, 0.2, 0)), 16, 0.9, [[0.45, 0.9, 0.85], [0.7, 0.55, 1.0], [1.0, 0.85, 0.5]][k]!);
  audio.stinger("secret", 0.6);
};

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
  if (click && hovered >= 0) assign(hovered, click.button === 2);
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
// Double-click a lemming to follow it; pan to let go.
canvas.addEventListener("dblclick", () => {
  const i = hovered;
  if (i < 0) return;
  cam.follow = () => {
    const p = lemmings.positionOf(i);
    if (!p) return null;
    // Follow its world round: from below while it walks the underside, back above after.
    const g = sim.lem.grav[i] ?? 0;
    const want = g === Down.PY ? -1.05 : g > 1 ? Math.max(rig.pitchBias, 0.05) : Math.max(rig.pitchBias, -0.1);
    rig.pitchBias += (want - rig.pitchBias) * 0.06;
    const up = new Vector3(...dirToWorld(g, [0, 1, 0]));
    return p.clone().addScaledVector(up, 0.4);
  };
  rig.zoomGoal = Math.max(rig.zoomGoal, 0.7);
});
addEventListener("keydown", (e: KeyboardEvent) => {
  const k = e.key.toLowerCase();
  if (/^[1-9]$/.test(k)) {
    const s = hud.skills[Number(k) - 1];
    if (s) selectSkill(s);
  } else if (k === " ") {
    e.preventDefault();
    togglePause();
  } else if (k === "f") cycleSpeed();
  else if (k === "n") nuke();
  else if (k === "r") start();
  else if (k === "backspace" || k === "z") rewind();
  else if (k === "m") {
    slowmoOn = !slowmoOn;
    try {
      localStorage.setItem("lr.slowmo", slowmoOn ? "on" : "off");
    } catch {
      /* private mode */
    }
    hud.hint(slowmoOn ? "aim slow-mo on (M)" : "aim slow-mo off (M)", 1400);
  }
  else if (k.startsWith("arrow")) e.preventDefault();
});

/**
 * The lemming under the cursor: each lemming is a screen-space capsule from feet to head, so
 * you get the one you point at, not whichever is closest to its centre. Near-ties go to the
 * one the armed skill can apply to, and the current hover is sticky so it doesn't flicker
 * between neighbours.
 */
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
    // Body half-width scales with on-screen size; never smaller than a comfortable target.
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
type Tone = "ok" | "warn" | "no";
interface Plan { key: string; skill: Skill; i: number; tone: Tone; what: string; dig?: DigForecast; bash?: BashForecast; build?: BuildForecast; splat?: boolean; turnYaw?: number }
const BUSY: Record<number, string> = {
  [LState.FALL]: "falling", [LState.CLIMB]: "climbing", [LState.BLOCK]: "standing guard", [LState.BUILD]: "building", [LState.BASH]: "bashing", [LState.DIG]: "digging",
};
const metres = (q: number) => `${(q / Q).toFixed(1)} m`;
function whyText(i: number, skill: Skill, why: AssignBlock): string {
  switch (why) {
    case "none-left": return `no ${SKILL_NAME[skill]}s left`;
    case "sideways": return `can't ${skill === "builder" ? "build" : skill === "basher" ? "bash" : "dig"} upside down`;
    case "already": return `already a ${SKILL_NAME[skill]}`;
    case "busy": return `busy ${BUSY[sim.lem.state[i]!] ?? ""}, wait a moment`;
    case "stone": return "standing on stone, can't dig here";
    case "solid": return "solid rock there on the other side";
    default: return "out of reach";
  }
}
let planCache: Plan | null = null;
function plan(i: number, skill: Skill): Plan {
  const key = `${i}:${skill}:${sim.tick}:${hud.turnLeft}:${sim.skills[skill]}`;
  if (planCache?.key === key) return planCache;
  const L = sim.lem, x = L.x[i]!, y = L.y[i]!, z = L.z[i]!, h = L.heading[i]!;
  const p: Plan = { key, skill, i, tone: "ok", what: "" };
  const why = sim.whyNot(i, skill);
  if (why) {
    p.tone = "no";
    p.what = whyText(i, skill, why);
    return (planCache = p);
  }
  const floater = (L.flags[i]! & FLAG_FLOATER) !== 0;
  switch (skill) {
    case "digger": {
      const fc = (p.dig = forecastDig(sim.fieldOf(i), x, y, z));
      if (fc.end === "stone") [p.tone, p.what] = fc.depth < 300 ? ["warn", "stone just below, barely a scratch"] : ["ok", `digs ${metres(fc.depth)} down, then hits stone`];
      else if (fc.end === "through") {
        p.splat = isSplat(fc.drop) && !floater;
        [p.tone, p.what] = fc.drop < 0 ? ["warn", `digs ${metres(fc.depth)}, then falls off the world!`]
          : p.splat ? ["warn", `digs ${metres(fc.depth)}, then falls ${metres(fc.drop)}, too far!`]
          : ["ok", `digs ${metres(fc.depth)}, then drops ${metres(fc.drop)} below`];
      } else p.what = `digs deep, over ${metres(fc.depth)}`;
      break;
    }
    case "basher": {
      const fc = (p.bash = forecastBash(sim.fieldOf(i), x, y, z, h));
      let len = 0;
      for (let k = fc.carveFrom + 1; k < fc.path.length; k++) len += Math.hypot(fc.path[k]![0] - fc.path[k - 1]![0], fc.path[k]![2] - fc.path[k - 1]![2]);
      len += 380;
      [p.tone, p.what] = fc.end === "none" ? ["warn", "no wall ahead, it'll give up"]
        : fc.end === "stone" ? ["warn", `tunnels ${metres(len)}, then stone stops it`]
        : fc.end === "long" ? ["ok", `tunnels on for ${metres(len)}+`]
        : ["ok", `tunnels ${metres(len)} through`];
      break;
    }
    case "builder": {
      const fc = (p.build = forecastBuild(sim.fieldOf(i), x, y, z, h, L.state[i] === LState.BUILD ? L.count[i]! : undefined));
      const n = fc.planks.length;
      [p.tone, p.what] = fc.end === "full" ? ["ok", `lays ${n} steps, climbing ${metres(n * PLANK_RISE)}`]
        : n === 0 ? ["warn", "no headroom to build here"]
        : ["warn", `only ${n} step${n === 1 ? "" : "s"}, then bumps its head`];
      break;
    }
    case "blocker": p.what = "stands firm and turns the others back"; break;
    case "turner":
      p.turnYaw = (((h + (hud.turnLeft ? 3072 : 1024)) & 4095) / 4096) * Math.PI * 2;
      p.what = "points everyone the arrow's way · right-click flips";
      break;
    case "bomber": p.what = `goes boom in 5 s, a ${metres(BOMB_R * 2)} crater`; break;
    case "climber": p.what = "will climb up any wall it meets"; break;
    case "floater": p.what = "will float down safely from any height"; break;
    case "lantern": p.what = "raises a lantern: spirit bridges near it turn solid"; break;
  }
  return (planCache = p);
}

function updateGhost(pl: Plan | null) {
  if (!pl || pl.tone === "no") return ghost.hide();
  const foot = lemmings.positionOf(pl.i);
  if (!foot) return ghost.hide();
  ghost.setColor(SKILL_COLOR[pl.skill]);
  const step = sim.tick >> 2;
  switch (pl.skill) {
    case "digger": return ghost.dig(`${pl.i}:dig:${pl.dig!.depth}:${pl.dig!.end}:${pl.dig!.drop}:${pl.splat}`, foot, pl.dig!, !!pl.splat);
    case "basher": return pl.bash!.end === "none" ? ghost.hide() : ghost.bash(`${pl.i}:bash:${step}`, pl.bash!);
    case "builder": return ghost.build(`${pl.i}:build:${step}`, pl.build!, sim.lem.heading[pl.i]!);
    case "bomber": return ghost.area("bomb", foot, BOMB_R / Q, true);
    case "blocker": return ghost.area("block", foot, 0.5, false);
    case "turner": return ghost.arrow("turn", foot, pl.turnYaw!);
    case "climber": return ghost.arrow("climb", foot, 0, true);
    default: return ghost.hide();
  }
}

const STATE_NAME: Record<number, string> = {
  [LState.WALK]: "walker", [LState.FALL]: "falling", [LState.CLIMB]: "climbing", [LState.BLOCK]: "blocker", [LState.BUILD]: "builder",
  [LState.BASH]: "basher", [LState.DIG]: "digger", [LState.SHRUG]: "shrug", [LState.EXITING]: "home!",
};
function label(i: number): string {
  const L = sim.lem;
  const st = L.state[i]!;
  let s = st === LState.BLOCK && L.count[i] === SIGNPOST ? "signpost" : STATE_NAME[st] ?? "";
  if (st === LState.BUILD) s += ` (${L.count[i]})`;
  const tags: string[] = [];
  if (L.flags[i]! & FLAG_CLIMBER) tags.push("climber");
  if (L.flags[i]! & FLAG_FLOATER) tags.push("floater");
  if (L.fuse[i]! >= 0) tags.push(`💥 ${Math.ceil(L.fuse[i]! / 60)}`);
  return tags.length ? `${s} · ${tags.join(" · ")}` : s;
}

// ─── Finish ─────────────────────────────────────────────────────────────────
function finish() {
  finishedShown = true;
  const sc = score2(level, sim.stats, sim.tick);
  const secs = Math.ceil(sim.tick / 60);
  const replay = { simVersion: SIM2_VERSION, levelId: level.id, inputs: [...inputs], ticks: sim.tick, seed };
  audio.stinger(sc.passed ? "win" : "lose");
  if (sc.passed) world.dirt.burst(exP.clone().add(new Vector3(0, 1.2, 0)), 80, 1.3, [1.0, 0.8, 0.45]);
  setTimeout(() => {
    const setNote = hud.results(
      {
        passed: sc.passed, saved: sim.stats.saved, quota: level.saveQuota, total: level.lemmings, stars: sc.stars, score: sc.total,
        timeText: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
        rows: [["lemmings home", `${sim.stats.saved} × 1000`], ["combo chains", `+${sc.combo}`], ["time", `×${sc.timeMult.toFixed(2)}`], ["skills left", `×${sc.skillMult.toFixed(2)}`]],
        note: "sending to the leaderboard…",
      },
      {
        retry: () => start(),
        ...(sc.passed && CAMPAIGN2[levelIndex + 1] ? { next: () => goToLevel(levelIndex + 1) } : {}),
      },
    );
    void submitReplay2(replay, sc.total).then((r) => setNote(r));
  }, sc.passed ? 1800 : 900);
}

/** Levels are separate worlds: switching reloads the page onto the other one. */
function goToLevel(i: number) {
  const u = new URL(location.href);
  u.searchParams.set("level", String(i + 1));
  location.href = u.toString();
}

// ─── Loop ───────────────────────────────────────────────────────────────────
start();
const w = window as unknown as Record<string, unknown>;
w.__v2 = { ...world, resimHash: () => { const r = newSim(); for (const i of inputs) r.push(i); while (r.tick < sim.tick) r.step(); return r.hash(); }, solve: (asPlayer = false, resume = false) => { const ins = runRules(level, deserializeField(fieldBytes), entry.solution, undefined, spiritField, seed).inputs; if (!resume) start(); autoQueue = ins.filter((i) => i.tick >= sim.tick); void asPlayer; }, get sim() { return sim; }, lemmings, start, get inputs() { return inputs; }, setSpeed: (s: number) => (speed = s), assign: (i: number, s: Skill, p?: number) => { const inp: Input = { tick: sim.tick, kind: "assign", lemming: i, skill: s, ...(p !== undefined ? { param: p } : {}) }; sim.push(inp); inputs.push(inp); } };

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (!paused && !sim.finished) {
    // Ease time down while a skill is armed over a lemming it can take.
    if (hovered !== hoverWho) {
      hoverWho = hovered;
      hoverSince = now;
    }
    const aiming = slowmoOn && !!selected && hovered >= 0 && now - hoverSince > 250 && sim.canAssign(hovered, selected);
    focus += ((aiming ? SLOWMO : 1) - focus) * Math.min(1, dt * 5);
    acc += dt * speed * focus;
    let steps = 0;
    while (acc >= DT && steps < 16) {
      acc -= DT;
      if (autoQueue) while (autoQueue.length && autoQueue[0]!.tick <= sim.tick) {
        const inp = autoQueue.shift()!;
        sim.push(inp);
        inputs.push(inp);
      }
      lemmings.beforeStep(sim);
      bodyViews.beforeStep(sim);
      critters.beforeStep(sim);
      handle(sim.step());
      steps++;
      if (sim.finished) break;
    }
  }
  if (sim.finished && !finishedShown) finish();
  hovered = drag && drag.moved > 6 ? -1 : pick();
  lemmings.hovered = hovered;
  const alpha = paused ? 1 : Math.min(1, acc / DT);
  lemmings.update(sim, alpha, t, paused ? 0 : dt, speed);
  bodyViews.update(sim, alpha);
  world.setLanterns(lemmings.lanternSpots(sim));
  critters.update(sim, alpha, t);
  // The meadow notices: buds open as lemmings pass, with a little puff of petals.
  for (const p of world.buds.update(lemmings.positions(), dt)) world.dirt.burst(p.clone().setY(p.y + 0.3), 6, 0.25, [1.0, 0.85, 0.9]);
  cam.update(dt);
  hud.markers(lemmings.markers(sim, rig.camera));
  world.update(t, dt, lemmings.positions(), mouse);
  entrance.update(t, dt, rig.camera.position);
  exitHouse.update(dt, t);
  stones.update(dt);
  underGlow?.update(dt, t);
  planks.update(dt);
  const pl = hovered >= 0 && selected ? plan(hovered, selected) : null;
  updateGhost(pl);
  ghost.update(dt);
  (lemmings.ring.material as MeshBasicNodeMaterial).color.set(pl ? (pl.tone === "no" ? "#e0685a" : SKILL_COLOR[pl.skill]) : "#fff4c8");
  if (hovered >= 0) {
    const p = lemmings.positionOf(hovered)!;
    const v = p.clone().setY(p.y + 1.15).project(rig.camera);
    hud.tip((v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, { who: label(hovered), what: pl?.what, tone: pl?.tone });
  } else hud.tip(0, 0, null);
  hud.cursor(mousePx.x, mousePx.y, drag?.moved ? null : selected, pl ? pl.tone : "idle");
  canvas.style.cursor = drag && drag.moved > 6 ? "grabbing" : "default";
  hud.update({
    saved: sim.stats.saved, lost: sim.stats.dead, out: sim.stats.spawned, total: level.lemmings, quota: level.saveQuota,
    timeLeft: level.timeLimit - sim.tick, par: level.parTime, elapsed: sim.tick, skills: sim.skills, selected, paused, speed, nukeArmed, rewinds: rewindsLeft,
  });
  if (sim.tick % 20 === 0) {
    let danger = 0;
    for (let i = 0; i < sim.stats.spawned; i++) if (sim.lem.state[i] === LState.FALL && sim.lem.fallStart[i]! - sim.lem.y[i]! > 2000) danger++;
    audio.setIntensity({ danger: Math.min(1, danger / 2), progress: Math.min(1, sim.stats.saved / level.saveQuota), timeLeft: 1 - sim.tick / level.timeLimit, speed, paused });
  }
  world.render();
});
