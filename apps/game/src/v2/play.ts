import { Vector2, Vector3 } from "three/webgpu";
import { deserializeField } from "@lr/field";
import { Cause, FLAG_CLIMBER, FLAG_FLOATER, LState, SIGNPOST, SIM2_VERSION, Sim2, score2, type Input, type Skill } from "@lr/sim2";
import { MEADOW_BROOK, MEADOW_BROOK_SOLUTION, groundHeight, runRules } from "@lr/levels2";
import fieldUrl from "@lr/levels2/baked/meadow-brook.lrf?url";
import { createRenderer } from "./gfx/renderer";
import { buildMeadowWorld } from "./world/meadowWorld";
import { SimLemmings } from "./actors/simLemmings";
import { Entrance, ExitHouse, Planks } from "./world/levelProps";
import { loadBridge } from "./world/decor";
import { FeltHud, SKILL_NAME } from "./hud/feltHud";
import { audio, initAudio } from "../audio";
import { submitReplay2 } from "./net2";

const Q = 1024;
const DT = 1 / 60;
const level = MEADOW_BROOK;
const q = new URLSearchParams(location.search);

const canvas = document.getElementById("c") as HTMLCanvasElement;
const { renderer, webgpu } = await createRenderer(canvas);
const fieldBytes = new Uint8Array(await (await fetch(fieldUrl)).arrayBuffer());

const ent = level.entrances[0]!, ex = level.exits[0]!;
const entP = new Vector3(ent.pos[0] / Q, groundHeight(ent.pos[0] / Q, ent.pos[2] / Q), ent.pos[2] / Q);
const exP = new Vector3(ex.pos[0] / Q, ex.pos[1] / Q, ex.pos[2] / Q);
// Mow a faint footpath along the lemmings' line: a quiet hint of where they'll walk.
const path = Array.from({ length: 40 }, (_, i) => entP.clone().lerp(exP, i / 39));

const world = await buildMeadowWorld({ renderer, webgpu, bridge: false, paths: [path], overview: new Vector3(22, 13.5, 28) });
const { rig } = world;
rig.yaw = 0.95;
rig.zoomGoal = rig.zoom = Number(q.get("zoom") ?? 0.42);

const lemmings = await SimLemmings.create(q.get("model") ? `/assets/${q.get("model")}.glb` : "/assets/lemming.glb");
world.scene.add(lemmings.group);
const entrance = new Entrance(new Vector3(ent.pos[0] / Q, ent.pos[1] / Q - 0.9, ent.pos[2] / Q), ent.heading);
world.scene.add(entrance.group);
const exitHouse = new ExitHouse(exP, ent.heading);
world.scene.add(exitHouse.group);
const { plank } = await loadBridge();
const planks = new Planks(plank);
world.scene.add(planks.group);

// ─── Game state ──────────────────────────────────────────────────────────────
let sim: Sim2;
let inputs: Input[] = [];
let spectate: Input[] | null = null;
/** Dev/test: inputs fed as if a player clicked them (so the run is submitted). */
let autoQueue: Input[] | null = null;
let acc = 0;
let speed = 1;
let paused = false;
let nukeArmed = false;
let selected: Skill | null = null;
let hovered = -1;
let chain = 0, lastExit = -999;
let exitGlow = 0;
let finishedShown = false;
let muted = false;

const hud = new FeltHud({
  onSkill: (s) => selectSkill(s),
  onPause: () => togglePause(),
  onSpeed: () => cycleSpeed(),
  onNuke: () => nuke(),
  onRestart: () => start(),
  onSound: () => {
    muted = !muted;
    audio.setVolumes({ master: muted ? 0 : 0.8 });
  },
});

function start(replayInputs: Input[] | null = null) {
  autoQueue = null;
  sim = new Sim2(level, deserializeField(fieldBytes));
  inputs = [];
  spectate = replayInputs ? [...replayInputs].sort((a, b) => a.tick - b.tick) : null;
  acc = 0;
  speed = spectate ? 2 : 1;
  paused = false;
  chain = 0;
  lastExit = -999;
  finishedShown = false;
  entrance.open = 0;
  planks.clear();
  world.terrain.reload(fieldBytes.slice());
  hud.setup({ world: "the meadow", name: level.name, lemmings: level.lemmings, quota: level.saveQuota, skills: level.skills, hint: spectate ? "watching the replay" : level.hint });
  selected = hud.skills[0] ?? null;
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
  if (sim.nuked || spectate) return;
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
  if (!selected || spectate || !sim.canAssign(i, selected)) {
    audio.sfx("uiBack");
    return;
  }
  const inp: Input = { tick: sim.tick, kind: "assign", lemming: i, skill: selected, ...(selected === "turner" ? { param: right || hud.turnLeft ? 0 : 1 } : {}) };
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
        entrance.open = 1;
        if (e.id === 0) audio.sfx("spawnDoor");
        audio.voice(e.id % 3 === 0 ? "letsgo" : "hup", { pos: at(lemWorld(e.id)), seed: e.id });
        break;
      case "saved": {
        chain = e.tick - lastExit <= 40 ? chain + 1 : 1;
        lastExit = e.tick;
        exitGlow = 1;
        audio.sfx("exitSaved", { pos: at(exP), pitch: 1 + Math.min(10, chain - 1) * 0.06 });
        if (e.id % 3 === 0) audio.voice("yay", { pos: at(exP), seed: e.id });
        if (chain >= 3) hud.banner(`${["", "", "", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][Math.min(10, chain)]} in a row!`);
        world.dirt.burst(exP.clone().add(new Vector3(0, 0.6, 0)), 14, 0.6, [1.0, 0.85, 0.4]);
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
      case "assign":
        audio.sfx("assign", { pos: at(lemWorld(e.id)) });
        if (e.skill === "blocker" || e.skill === "turner") audio.sfx(e.skill === "turner" ? "signpost" : "blockerPlant", { pos: at(lemWorld(e.id)) });
        break;
      case "brush": {
        brushes.push(e.brush);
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
      case "land":
        lemmings.onLand(e.id, e.height, performance.now() / 1000);
        if (e.height > 900) audio.sfx("land", { pos: at(lemWorld(e.id)) });
        break;
      case "turn":
        break;
    }
  }
  world.terrain.applyBrushes(brushes);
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
  drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
});
addEventListener("pointerup", () => {
  if (drag && drag.moved < 6 && hovered >= 0) assign(hovered, drag.button === 2);
  drag = null;
});
addEventListener("pointermove", (e: PointerEvent) => {
  mouse.copy(toNdc(e));
  if (!drag) return;
  drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
  if (drag.moved > 6) {
    rig.yaw -= (e.clientX - drag.x) * 0.005;
    rig.pitchBias = Math.max(-0.3, Math.min(0.6, rig.pitchBias + (e.clientY - drag.y) * 0.003));
  }
  drag = { ...drag, x: e.clientX, y: e.clientY };
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  rig.zoomGoal = Math.max(0, Math.min(1, rig.zoomGoal - e.deltaY * 0.0008));
}, { passive: false });
addEventListener("keydown", (e: KeyboardEvent) => {
  const k = e.key.toLowerCase();
  if (/^[1-8]$/.test(k)) {
    const s = hud.skills[Number(k) - 1];
    if (s) selectSkill(s);
  } else if (k === " ") {
    e.preventDefault();
    togglePause();
  } else if (k === "f") cycleSpeed();
  else if (k === "n") nuke();
  else if (k === "r") start();
  else if (k === "a" || k === "arrowleft") rig.yaw += 0.25;
  else if (k === "d" || k === "arrowright") rig.yaw -= 0.25;
});

/** Nearest lemming to the cursor on screen, preferring ones the selected skill applies to. */
function pick(): number {
  const mx = (mouse.x * 0.5 + 0.5) * innerWidth, my = (-mouse.y * 0.5 + 0.5) * innerHeight;
  let best = -1, bestD = 55 * 55, bestOk = false;
  for (let i = 0; i < sim.stats.spawned; i++) {
    const p = lemmings.positionOf(i);
    if (!p) continue;
    const s = sim.lem.state[i]!;
    if (s === LState.EXITING) continue;
    const v = p.clone().setY(p.y + 0.45).project(rig.camera);
    const d = ((v.x * 0.5 + 0.5) * innerWidth - mx) ** 2 + ((-v.y * 0.5 + 0.5) * innerHeight - my) ** 2;
    const ok = !!selected && sim.canAssign(i, selected);
    if ((ok && (!bestOk || d < bestD)) || (!bestOk && d < bestD)) {
      if (d < 55 * 55) {
        best = i;
        bestD = d;
        bestOk = ok;
      }
    }
  }
  return best;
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
  const replay = { simVersion: SIM2_VERSION, levelId: level.id, inputs: [...inputs], ticks: sim.tick };
  audio.stinger(sc.passed ? "win" : "lose");
  if (sc.passed) world.dirt.burst(exP.clone().add(new Vector3(0, 1.2, 0)), 80, 1.3, [1.0, 0.8, 0.45]);
  setTimeout(() => {
    const setNote = hud.results(
      {
        passed: sc.passed, saved: sim.stats.saved, quota: level.saveQuota, total: level.lemmings, stars: sc.stars, score: sc.total,
        timeText: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
        rows: [["lemmings home", `${sim.stats.saved} × 1000`], ["combo chains", `+${sc.combo}`], ["time", `×${sc.timeMult.toFixed(2)}`], ["skills left", `×${sc.skillMult.toFixed(2)}`]],
        note: spectate ? "that was the replay" : "sending to the leaderboard…",
      },
      { retry: () => start(), ...(spectate ? {} : { replay: () => start(replay.inputs) }) },
    );
    if (!spectate) void submitReplay2(replay, sc.total).then((r) => setNote(r));
  }, sc.passed ? 1800 : 900);
}

// ─── Loop ───────────────────────────────────────────────────────────────────
start();
const w = window as unknown as Record<string, unknown>;
w.__v2 = { ...world, solve: (asPlayer = false) => { const ins = runRules(level, deserializeField(fieldBytes), MEADOW_BROOK_SOLUTION).inputs; if (asPlayer) { start(); autoQueue = [...ins]; } else start(ins); }, get sim() { return sim; }, lemmings, start, get inputs() { return inputs; }, setSpeed: (s: number) => (speed = s), assign: (i: number, s: Skill, p?: number) => { const inp: Input = { tick: sim.tick, kind: "assign", lemming: i, skill: s, ...(p !== undefined ? { param: p } : {}) }; sim.push(inp); inputs.push(inp); } };

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  if (!paused && !sim.finished) {
    acc += dt * speed;
    let steps = 0;
    while (acc >= DT && steps < 16) {
      acc -= DT;
      if (autoQueue) while (autoQueue.length && autoQueue[0]!.tick <= sim.tick) {
        const inp = autoQueue.shift()!;
        sim.push(inp);
        inputs.push(inp);
      }
      if (spectate) while (spectate.length && spectate[0]!.tick <= sim.tick) {
        const inp = spectate.shift()!;
        sim.push(inp);
        inputs.push(inp);
      }
      lemmings.beforeStep(sim);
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
  world.update(t, dt, lemmings.positions(), mouse);
  entrance.update(t, dt);
  exitGlow *= Math.exp(-dt * 3);
  exitHouse.update(t, exitGlow);
  planks.update(dt);
  if (hovered >= 0) {
    const p = lemmings.positionOf(hovered)!;
    const v = p.clone().setY(p.y + 1.1).project(rig.camera);
    hud.tip((v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, label(hovered));
  } else hud.tip(0, 0, null);
  canvas.style.cursor = hovered >= 0 ? (selected && sim.canAssign(hovered, selected) ? "crosshair" : "pointer") : drag ? "grabbing" : "default";
  hud.update({
    saved: sim.stats.saved, lost: sim.stats.dead, out: sim.stats.spawned, total: level.lemmings, quota: level.saveQuota,
    timeLeft: level.timeLimit - sim.tick, par: level.parTime, elapsed: sim.tick, skills: sim.skills, selected, paused, speed, nukeArmed,
  });
  if (sim.tick % 20 === 0) {
    let danger = 0;
    for (let i = 0; i < sim.stats.spawned; i++) if (sim.lem.state[i] === LState.FALL && sim.lem.fallStart[i]! - sim.lem.y[i]! > 2000) danger++;
    audio.setIntensity({ danger: Math.min(1, danger / 2), progress: Math.min(1, sim.stats.saved / level.saveQuota), timeLeft: 1 - sim.tick / level.timeLimit, speed, paused });
  }
  world.render();
});
