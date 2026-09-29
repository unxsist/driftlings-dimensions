import { batch, createSignal } from "solid-js";
import { Vector3 } from "three";
import {
  LState, SIGNPOST, FLAG_CLIMBER, FLAG_FLOATER, SKILLS, levelFromJSON, decodeInputs, perkEffects, type Level, type PerkId, type Skill, type Input,
} from "@lr/sim";
import { CONSTELLATION, dailyChallenge, dayNumber, getLevel, getLevelDef, type Mutator } from "@lr/levels";
import { audio, initAudio } from "../audio";
import { Session, type RunResult } from "../game/session";
import { ConstellationView, type NodeState } from "../render/constellation";
import { Diorama } from "../render/diorama";
import { Stage } from "../render/stage";
import { TIMES } from "../render/palette";
import { api, board, flush, submitRun } from "../net";
import { loadSave, totalStars, writeSave, type SaveData } from "./save";
import { UPGRADES, nodeState, recordRun, nextOpenLevel, type Achievement } from "./progression";
import type { LeaderboardResponse, SubmitRunResponse } from "@lr/net";

export type Screen = "loading" | "title" | "map" | "play" | "editor" | "community";
export type Modal = null | "settings" | "achievements" | "tree" | "pause" | "results" | "daily" | "photo" | "leaderboard" | "help" | "wardrobe" | "profile" | "fame";

export interface Toast {
  id: number;
  text: string;
  kind: "hint" | "event" | "info" | "ach";
  sub?: string;
}

export interface HudState {
  out: number;
  saved: number;
  needed: number;
  total: number;
  alive: number;
  timeLeft: number;
  timeLimit: number;
  elapsed: number;
  par: number;
  speed: number;
  paused: boolean;
  rewinds: number;
  skills: Partial<Record<Skill, number>>;
  snap: number;
  viewPhase: number;
  hasPhases: boolean;
  nuked: boolean;
  gems: number;
  golden: number;
}

export interface ResultsState {
  run: RunResult;
  rec: ReturnType<typeof recordRun>;
  server: SubmitRunResponse | null | "pending";
  isDaily: boolean;
  ugc: boolean;
}

export interface PlayOpts {
  daily?: { day: number; mutators: Mutator[] };
  ugcId?: string;
  spectate?: { inputs: Input[]; who: string; perks?: string[]; mods?: string[] };
  editorTest?: boolean;
}

const save: SaveData = loadSave();
export const [saveV, bumpSave] = createSignal(0);
export const getSave = () => {
  saveV();
  return save;
};
export function persist() {
  writeSave(save);
  bumpSave((v) => v + 1);
}

export const [screen, setScreen] = createSignal<Screen>("loading");
export const [modal, setModal] = createSignal<Modal>(null);
export const [hud, setHud] = createSignal<HudState | null>(null);
export const [skill, setSkill] = createSignal<Skill | null>(null);
export const [toasts, setToasts] = createSignal<Toast[]>([]);
export const [stamp, setStamp] = createSignal<{ id: number; text: string } | null>(null);
export const [results, setResults] = createSignal<ResultsState | null>(null);
export const [selectedNode, setSelectedNode] = createSignal<string | null>(null);
export const [tip, setTip] = createSignal<{ x: number; y: number; text: string } | null>(null);
export const [hideUi, setHideUi] = createSignal(false);
export const [fps, setFps] = createSignal(60);
export const [playInfo, setPlayInfo] = createSignal<{ level: Level; opts: PlayOpts; perks: PerkId[] } | null>(null);
export const [followGravity, setFollowGravity] = createSignal(false);
export const [nukeArmed, setNukeArmed] = createSignal(false);
export const [raceGhost, setRaceGhost] = createSignal(true);
/** Signposts point right by default; right-click, or tapping the selected Signpost button, flips to left. */
export const [turnLeft, setTurnLeft] = createSignal(false);

export let stage: Stage;
let diorama: Diorama | null = null;
let cons: ConstellationView | null = null;
let titleLevel = 0;
let toastId = 0;

export function currentDiorama() {
  return diorama;
}

export function toast(text: string, kind: Toast["kind"] = "info", ms = 3200, sub?: string) {
  const id = ++toastId;
  setToasts((t) => [...t.slice(-3), { id, text, kind, ...(sub ? { sub } : {}) }]);
  setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
}

function showStamp(text: string) {
  setStamp({ id: ++toastId, text });
}

function applySettings() {
  const s = save.settings;
  audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx, voice: s.voice });
  const q = s.quality === "auto" ? (matchMedia("(pointer: coarse)").matches ? "medium" : "high") : s.quality;
  if (stage.quality !== q) stage.setQuality(q);
  stage.dof = s.dof;
}

export function updateSettings(patch: Partial<SaveData["settings"]>) {
  const before = { ...save.settings };
  Object.assign(save.settings, patch);
  persist();
  const needsRebuild = before.quality !== save.settings.quality || (before.dof > 0.02) !== (save.settings.dof > 0.02);
  applySettings();
  diorama?.setAccessible(save.settings.accessiblePhases);
  if (needsRebuild && diorama) stage.setView(diorama);
}

// ─── Boot ──────────────────────────────────────────────────────────────────

export function boot(canvas: HTMLCanvasElement) {
  stage = new Stage(canvas);
  applySettings();
  let acc = 0;
  let playAcc = 0;
  stage.onFrame = (dt) => {
    acc += dt;
    if (screen() === "play") playAcc += dt;
    if (acc > 0.1) {
      acc = 0;
      refreshHud();
      setFps(stage.fps);
    }
    if (playAcc > 10) {
      save.stats.playSeconds += playAcc;
      playAcc = 0;
      writeSave(save);
    }
  };
  bindInput(canvas);
  try {
    const oauth = api.consumeOAuthRedirect();
    if (oauth) setTimeout(() => toast(oauth.ok ? "Signed in ✿ Your progress now follows you" : `Sign-in failed: ${oauth.error ?? "unknown"}`, "info", 4000), 800);
  } catch {
    /* no redirect */
  }
  goTitle();
  flush();
  window.addEventListener("online", flush);
}

// ─── Title ─────────────────────────────────────────────────────────────────

const TITLE_LEVELS = ["meadow-2", "meadow-9", "meadow-5", "meadow-3"];

export function goTitle() {
  const id = TITLE_LEVELS[titleLevel++ % TITLE_LEVELS.length]!;
  const def = getLevelDef(id)!;
  const session = new Session(def.level, { autoplay: def.solution });
  session.speed = 1;
  const d = new Diorama(session, { hat: save.hat, reducedMotion: save.settings.reducedMotion, calm: true, tod: "golden" });
  d.rig.free = true;
  d.rig.distance *= 0.85;
  d.rig.zoom(-200);
  d.onWorldEvent = () => {};
  session.onFinish = () => {
    setTimeout(() => {
      if (screen() === "title") goTitle();
    }, 2500);
  };
  diorama = d;
  cons = null;
  stage.setView(d);
  setScreen("title");
  setModal(null);
  audio.setWorld("title");
}

// ─── Map ──────────────────────────────────────────────────────────────────

export function goMap(select?: string | null) {
  const states: Record<string, NodeState> = {};
  for (const n of CONSTELLATION) states[n.id] = nodeState(save, n);
  cons = new ConstellationView(states, (id) => save.levels[id]?.stars ?? 0);
  diorama = null;
  stage.setView(cons);
  setScreen("map");
  setModal(null);
  setHud(null);
  const sel = select === undefined ? nextOpenLevel(save) : select;
  setSelectedNode(sel);
  cons.select(sel);
  audio.setWorld("constellation");
}

export function selectNode(id: string | null) {
  setSelectedNode(id);
  cons?.select(id);
  if (id) audio.sfx("select");
}

// ─── Play ─────────────────────────────────────────────────────────────────

export function levelFor(id: string): Level | undefined {
  return getLevel(id);
}

export function playLevel(level: Level, opts: PlayOpts = {}) {
  void initAudio().then(applySettings);
  const perks = opts.spectate ? ((opts.spectate.perks ?? []) as PerkId[]) : opts.daily || opts.ugcId || opts.editorTest ? [] : [...save.equipped];
  const upgrades = opts.spectate ? (opts.spectate.mods as never[]) ?? [] : opts.ugcId || opts.editorTest ? [] : save.upgrades;
  const best = save.levels[level.id]?.best;
  const race = !opts.spectate && !opts.editorTest && raceGhost() && best
    ? { inputs: decodeInputs(Uint8Array.from(atob(best.inputs), (c) => c.charCodeAt(0))), mods: [...new Set([...(best.mods as never[]), ...perkEffects(best.perks).mods])] }
    : undefined;
  const session = new Session(level, { perks, upgrades, ...(opts.spectate ? { ghostInputs: opts.spectate.inputs } : {}), ...(race ? { race } : {}) });
  const d = new Diorama(session, { hat: save.hat, reducedMotion: save.settings.reducedMotion, calm: save.settings.calm, accessiblePhases: save.settings.accessiblePhases });
  if (save.settings.followGravity) d.toggleFollowGravity();
  if (!save.settings.reducedMotion) d.rig.flyIn();
  d.onWorldEvent = (label) => {
    toast(label, "event", 3500);
  };
  d.onCombo = (n) => {
    if (n >= 3) showStamp(`Combo ×${n}!`);
    audio.stinger("combo", n);
  };
  session.onFinish = (run) => onFinish(run);
  diorama = d;
  cons = null;
  stage.setView(d);
  batch(() => {
    setPlayInfo({ level, opts, perks });
    setScreen("play");
    setModal(null);
    setResults(null);
    const first = SKILLS.find((s) => (level.skills[s] ?? 0) > 0) ?? null;
    setSkill(first);
    setHideUi(false);
  });
  audio.setWorld(level.world ?? "meadow");
  if (level.hint && !opts.spectate) setTimeout(() => toast(level.hint!, "hint", 7000), 900);
  if (opts.spectate) toast(`Watching ${opts.spectate.who}'s run`, "info", 4000);
  if (race) setTimeout(() => toast("Racing your best ghost 👻", "info", 2500), 400);
  const newSkills = SKILLS.filter((s) => (level.skills[s] ?? 0) > 0 && !save.seenSkills.includes(s));
  if (newSkills.length && !opts.spectate) {
    save.seenSkills.push(...newSkills);
    persist();
    setTimeout(() => toast(`New skill: ${newSkills.map((s) => SKILL_LABEL[s]).join(", ")}`, "event", 4000), 2500);
  }
  if (d.hasPhases) setTimeout(() => toast("Tip: press Tab to peek into the other world", "hint", 5000), 9000);
  refreshHud();
}

const SKILL_LABEL: Record<Skill, string> = {
  climber: "Climber", floater: "Floater", bomber: "Bomber", blocker: "Blocker", builder: "Builder", basher: "Basher",
  digger: "Digger", turner: "Signpost", shifter: "Shifter", gravitator: "Gravitator",
};

export function playById(id: string) {
  const lv = getLevel(id);
  if (lv) playLevel(lv);
}

export function restart() {
  const p = playInfo();
  if (p) playLevel(p.level, p.opts);
}

export function playDaily() {
  const d = dailyChallenge(dayNumber());
  playLevel(d.level, { daily: { day: d.day, mutators: d.mutators } });
}

export async function playUgc(id: string) {
  try {
    const det = await api.getLevel(id);
    const lv = levelFromJSON(det.level);
    api.playLevel(id).catch(() => {});
    playLevel({ ...lv, id }, { ugcId: id });
  } catch {
    toast("Couldn't load that level. Is the server running?", "info");
  }
}

export async function watchRun(runId: string) {
  try {
    const r = await api.replay(runId);
    const lv = r.levelId.startsWith("daily-") ? dailyChallenge(Number(r.levelId.slice(6))).level : getLevel(r.levelId);
    if (!lv) return;
    const bytes = Uint8Array.from(atob(r.inputs), (c) => c.charCodeAt(0));
    playLevel(lv, { spectate: { inputs: decodeInputs(bytes), who: r.player.name, perks: r.perks, mods: r.mods } });
  } catch {
    toast("Replay unavailable offline.", "info");
  }
}

function onFinish(run: RunResult) {
  const p = playInfo();
  const d = diorama;
  if (!p || !d) return;
  if (p.opts.spectate) {
    toast("Replay finished", "info");
    setTimeout(() => screen() === "play" && goMap(p.level.id.startsWith("daily") ? null : p.level.id), 2500);
    return;
  }
  if (p.opts.editorTest) {
    editorTestDone?.(run);
    return;
  }
  const usedSkills = [...new Set(run.replay.inputs.filter((i) => i.kind === "assign").map((i) => (i as { skill: Skill }).skill))];
  // Lifetime stats from the input log.
  for (const inp of run.replay.inputs) {
    if (inp.kind === "assign") {
      if (inp.skill === "shifter") save.stats.shifts++;
      if (inp.skill === "gravitator") save.stats.flips++;
      if (inp.skill === "bomber") save.stats.exploded++;
    }
    if (inp.kind === "nuke") {
      save.stats.nukes++;
      save.stats.exploded += run.stats.spawned;
    }
  }
  const rec = recordRun(save, { run, usedSkills, perks: p.perks });
  persist();

  // Cinematic: swoop to the exit, confetti, the crowd cheers.
  const ex = p.level.exits[0]!;
  const ep = d.toWorld(new Vector3(ex.pos[0] + 0.5, ex.pos[1] + 0.5, ex.pos[2] + 0.5));
  d.rig.focusOn(ep);
  d.rig.zoom(-450);
  if (run.score.passed) {
    audio.stinger("win");
    const colors = ["#ff9fb3", "#ffd36b", "#9fe0ff", "#b9f59a", "#c9b6ff"];
    let k = 0;
    const burst = setInterval(() => {
      d.particles.confettiBurst(ep.clone().add(new Vector3((Math.random() - 0.5) * 3, 1, (Math.random() - 0.5) * 3)), colors, 50, 5);
      if (++k > 4) clearInterval(burst);
    }, 350);
  } else audio.stinger("lose");

  const isDaily = !!p.opts.daily;
  const state: ResultsState = { run, rec, server: "pending", isDaily, ugc: !!p.opts.ugcId };
  setTimeout(() => {
    setResults(state);
    setModal("results");
  }, run.score.passed ? 2300 : 1200);
  submitRun(run.replay, run.score.total, p.opts.daily?.day).then((srv) => {
    setResults((r) => (r && r.run === run ? { ...r, server: srv } : r));
  });
  if (rec.achievements.length) api.unlockAchievements(rec.achievements.map((a) => a.id)).catch(() => {});
  rec.achievements.forEach((a: Achievement, k) => setTimeout(() => toast(a.name, "ach", 4500, a.desc), 3000 + k * 900));
}

/** Dev helper: autoplay the current level with its golden solution at 4× speed. */
export function debugSolve() {
  const d = diorama;
  const def = d && getLevelDef(d.session.level.id);
  if (!d || !def) return false;
  d.session.setAutoplay(def.solution);
  d.session.speed = 4;
  return true;
}

export function nextLevel() {
  const p = playInfo();
  const id = p ? nextOpenLevel(save, p.level.id) : null;
  if (id) playById(id);
  else goMap();
}

// ─── Actions during play ──────────────────────────────────────────────────

export function togglePause() {
  const s = diorama?.session;
  if (!s || screen() !== "play") return;
  if (!s.canPause()) {
    toast("Glass Cannon: no pausing!", "info", 1500);
    return;
  }
  s.paused = !s.paused;
  audio.sfx(s.paused ? "pause" : "unpause");
  refreshHud();
}

export function cycleSpeed() {
  const s = diorama?.session;
  if (!s) return;
  s.speed = s.speed === 1 ? 2 : s.speed === 2 ? 4 : 1;
  audio.sfx("uiClick", { pitch: s.speed / 2 + 0.5 });
  refreshHud();
}

export function doRewind() {
  const s = diorama?.session;
  if (!s) return;
  if (s.rewind()) {
    toast("⟲ 5 seconds back", "info", 1400);
  } else toast(s.rewindCharges <= 0 ? "No rewinds left" : "Can't rewind yet", "info", 1400);
  refreshHud();
}

export function doNuke() {
  const s = diorama?.session;
  if (!s || s.sim.nuked) return;
  if (!nukeArmed()) {
    setNukeArmed(true);
    toast("Press nuke again to confirm. Oh no!", "info", 1800);
    setTimeout(() => setNukeArmed(false), 2000);
    return;
  }
  setNukeArmed(false);
  s.nuke();
  audio.sfx("nuke");
}

export function togglePhaseView() {
  if (!diorama) return;
  diorama.setViewPhase(1 - diorama.viewPhase);
  refreshHud();
}

export function rotateCam(dir: 1 | -1) {
  diorama?.rig.rotate(dir);
}

export function toggleFollow() {
  if (!diorama) return;
  const on = diorama.toggleFollowGravity();
  setFollowGravity(on);
  toast(on ? "Camera follows the selected lemming's gravity" : "Camera follows the world", "info", 1800);
}

export function selectSkill(s: Skill) {
  if (s === "turner" && skill() === "turner") {
    setTurnLeft(!turnLeft());
    toast(turnLeft() ? "Signposts point left ←" : "Signposts point right →", "info", 1200);
  }
  setSkill(s);
  audio.sfx("uiClick");
}

export async function takePhoto() {
  const blob = await stage.capture();
  if (!blob) return;
  audio.sfx("photo");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `driftlings-${Date.now()}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  save.stats.photos++;
  persist();
  toast("Photo saved ✿", "info", 1600);
}

export function setPhotoMode(on: boolean) {
  if (!diorama) return;
  diorama.rig.free = on;
  diorama.session.paused = on ? true : diorama.session.paused;
  setModal(on ? "photo" : null);
  setHideUi(false);
}

export function setPhotoTime(tod: keyof typeof TIMES) {
  const p = playInfo();
  if (!p || !diorama) return;
  const s = diorama.session;
  const d = new Diorama(s, { hat: save.hat, reducedMotion: save.settings.reducedMotion, calm: true, tod });
  d.rig.free = true;
  d.rig.azimuth = diorama.rig.azimuth;
  d.rig.snap = diorama.rig.snap;
  diorama = d;
  stage.setView(d);
}

export function quitToMap() {
  const p = playInfo();
  if (p?.opts.editorTest) {
    editorTestDone?.(null);
    return;
  }
  goMap(p && !p.opts.daily && !p.opts.ugcId ? p.level.id : undefined);
}

export let editorTestDone: ((r: RunResult | null) => void) | null = null;
export function setEditorTestDone(fn: typeof editorTestDone) {
  editorTestDone = fn;
}

// ─── Progression actions ──────────────────────────────────────────────────

export function buyUpgrade(id: string) {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u || save.upgrades.includes(u.id)) return;
  if (save.gems < u.cost || totalStars(save) < u.stars) return;
  save.gems -= u.cost;
  save.upgrades.push(u.id);
  persist();
  audio.stinger("unlock");
  toast(`${u.name} unlocked!`, "event");
}

export function togglePerk(id: PerkId) {
  const i = save.equipped.indexOf(id);
  if (i >= 0) save.equipped.splice(i, 1);
  else if (save.equipped.length < 3 && save.perks.includes(id)) save.equipped.push(id);
  persist();
  audio.sfx("uiClick");
}

export function setHat(h: string | null) {
  save.hat = h;
  persist();
  diorama?.lemmings.setHat(h);
}

export async function fetchBoard(levelId: string, type: "score" | "time" | "saved", scope: "global" | "friends" | "daily"): Promise<LeaderboardResponse | null> {
  return board(levelId, type, scope);
}

export function perkPreview(): number {
  return perkEffects(save.equipped).mult;
}

// ─── HUD refresh (10 Hz) ───────────────────────────────────────────────────

function refreshHud() {
  const d = diorama;
  if (!d || screen() !== "play") return;
  const s = d.session, sim = s.sim, lv = s.level;
  setHud({
    out: sim.stats.spawned, saved: sim.stats.saved, needed: lv.saveQuota, total: lv.lemmings, alive: sim.alive,
    timeLeft: Math.max(0, lv.timeLimit - sim.tick), timeLimit: lv.timeLimit, elapsed: sim.tick, par: lv.parTime,
    speed: s.speed, paused: s.paused, rewinds: s.rewindCharges, skills: { ...sim.skills }, snap: sim.snap,
    viewPhase: d.viewPhase, hasPhases: d.hasPhases, nuked: sim.nuked, gems: sim.stats.gems, golden: sim.stats.golden,
  });
  audio.setIntensity({ danger: d.danger(), progress: Math.min(1, sim.stats.saved / Math.max(1, lv.saveQuota)), timeLeft: 1 - sim.tick / lv.timeLimit, speed: s.speed, paused: s.paused });
}

// ─── Input ────────────────────────────────────────────────────────────────

function lemmingLabel(i: number): string {
  const sim = diorama!.session.sim;
  const L = sim.lem;
  const st = L.state[i]!;
  const names: Record<number, string> = {
    [LState.WALK]: "Walker", [LState.FALL]: "Faller", [LState.CLIMB]: "Climbing", [LState.BLOCK]: L.count[i] === SIGNPOST ? "Signpost" : "Blocker",
    [LState.BUILD]: `Builder (${L.count[i]})`, [LState.BASH]: "Basher", [LState.DIG]: "Digger", [LState.SHRUG]: "Shrug", [LState.EXITING]: "Home!",
  };
  const tags: string[] = [];
  if (L.flags[i]! & FLAG_CLIMBER) tags.push("climber");
  if (L.flags[i]! & FLAG_FLOATER) tags.push("floater");
  if (L.phase[i] === 1) tags.push("other world");
  if (L.fuse[i]! >= 0) tags.push(`💣 ${Math.ceil(L.fuse[i]! / 60)}`);
  return `${names[st] ?? ""}${tags.length ? " · " + tags.join(" · ") : ""}`;
}

function bindInput(canvas: HTMLCanvasElement) {
  let down: { x: number; y: number; button: number; moved: boolean; shift: boolean } | null = null;
  let last = { x: 0, y: 0 };
  const ndc = (e: PointerEvent | MouseEvent) => ({ x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 });

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // Touch: two fingers pinch to zoom.
  const touches = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch" || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch) {
        const delta = (pinch - d) * 4;
        if (cons) cons.zoom(delta);
        else diorama?.rig.zoom(delta);
      }
      pinch = d;
      if (down) down.moved = true;
    }
  });
  const endTouch = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = 0;
  };
  canvas.addEventListener("pointerup", endTouch);
  canvas.addEventListener("pointercancel", endTouch);
  canvas.addEventListener("pointerdown", (e) => {
    void initAudio().then(applySettings);
    canvas.setPointerCapture(e.pointerId);
    down = { x: e.clientX, y: e.clientY, button: e.button, moved: false, shift: e.shiftKey };
    last = { x: e.clientX, y: e.clientY };
    if (diorama && e.button === 2) diorama.rig.orbiting = true;
  });
  canvas.addEventListener("pointermove", (e) => {
    const n = ndc(e);
    const dx = e.clientX - last.x, dy = e.clientY - last.y;
    last = { x: e.clientX, y: e.clientY };
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true;
    if (cons) {
      cons.mouse.set(n.x, n.y);
      if (down?.moved) {
        if (down.button === 0 && !down.shift) cons.drag(dx, dy);
        else cons.pan(dx);
      }
      canvas.style.cursor = cons.hovered ? "pointer" : down ? "grabbing" : "grab";
      return;
    }
    const d = diorama;
    if (!d) return;
    d.mouse.set(n.x, n.y);
    if (down?.moved && touches.size < 2) {
      if (down.button === 2 || (down.button === 0 && screen() === "title") || (modal() === "photo" && down.button === 0)) d.rig.orbitBy(dx, dy);
      else if (down.button === 1 || down.shift) d.rig.pan(dx, dy);
      else if (down.button === 0) d.rig.orbitBy(dx, dy), (d.rig.orbiting = true);
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    const d = diorama;
    const click = down && !down.moved;
    const btn = down?.button ?? 0;
    down = null;
    if (d?.rig.orbiting) d.rig.endOrbit();
    if (cons && click) {
      const id = cons.pick();
      selectNode(id);
      return;
    }
    if (!d || !click) return;
    if (screen() === "title") {
      const i = d.pick(() => true);
      if (i >= 0) {
        const p = d.lemmings.worldPos(i);
        if (p) d.lemmings.react(p, 0.6, 2, d.t);
        audio.voice(["yay", "hup", "wheee", "hmm"][i % 4]!, { seed: i });
        save.stats.pokes++;
        persist();
      }
      return;
    }
    if (screen() !== "play" || modal() === "photo") return;
    const sk = skill();
    const sess = d.session;
    const i = d.pick((k) => !!sk && sess.sim.canAssign(k, sk));
    if (i < 0) {
      d.lemmings.selected = -1;
      return;
    }
    if (playInfo()?.opts.spectate) return;
    d.lemmings.selected = i;
    if (sk && sess.assign(i, sk, sk === "turner" ? (btn === 2 || turnLeft() ? 0 : 1) : undefined)) {
      refreshHud();
      if ((sess.sim.skills[sk] ?? 0) <= 0) {
        const next = SKILLS.find((s) => (sess.sim.skills[s] ?? 0) > 0);
        if (next) setSkill(next);
      }
    } else if (sk) {
      audio.sfx("uiBack");
    }
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (cons) cons.zoom(e.deltaY);
    else diorama?.rig.zoom(e.deltaY);
  }, { passive: false });

  // Hover tooltips for lemmings (throttled via rAF).
  const hoverLoop = () => {
    requestAnimationFrame(hoverLoop);
    const d = diorama;
    if (!d || screen() !== "play" || modal() === "photo") {
      if (tip()) setTip(null);
      return;
    }
    const sk = skill();
    const i = d.pick((k) => !!sk && d.session.sim.canAssign(k, sk));
    d.lemmings.hovered = i;
    if (i >= 0) {
      const p = d.lemmings.worldPos(i);
      if (p) {
        const v = d.toWorld(p).project(d.camera);
        setTip({ x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, text: lemmingLabel(i) });
      }
      canvas.style.cursor = sk && d.session.sim.canAssign(i, sk) ? "crosshair" : "pointer";
    } else {
      if (tip()) setTip(null);
      canvas.style.cursor = "default";
    }
  };
  requestAnimationFrame(hoverLoop);

  window.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (screen() === "editor") return;
    const k = e.key.toLowerCase();
    if (screen() !== "play") {
      if (k === "escape" && modal()) setModal(null);
      return;
    }
    if (modal() === "results") return;
    if (modal() === "photo") {
      if (k === "escape" || k === "p") setPhotoMode(false);
      if (k === "h") setHideUi(!hideUi());
      if (k === " ") {
        e.preventDefault();
        void takePhoto();
      }
      return;
    }
    const lv = playInfo()?.level;
    const avail = SKILLS.filter((s) => (lv?.skills[s] ?? 0) > 0);
    if (/^[0-9]$/.test(k)) {
      const idx = k === "0" ? 9 : Number(k) - 1;
      const s = avail[idx];
      if (s) selectSkill(s);
      return;
    }
    switch (k) {
      case " ":
        e.preventDefault();
        togglePause();
        break;
      case "f":
        cycleSpeed();
        break;
      case "r":
        doRewind();
        break;
      case "tab":
        e.preventDefault();
        togglePhaseView();
        break;
      case "q":
        rotateCam(-1);
        break;
      case "e":
        rotateCam(1);
        break;
      case "n":
        doNuke();
        break;
      case "g":
        toggleFollow();
        break;
      case "p":
        setPhotoMode(true);
        break;
      case "escape":
        if (modal() === "pause") {
          setModal(null);
          if (diorama?.session.paused) togglePause();
        } else {
          if (diorama && !diorama.session.paused && diorama.session.canPause()) togglePause();
          setModal("pause");
        }
        break;
      case "arrowleft":
      case "a":
        diorama?.rig.pan(40, 0);
        break;
      case "arrowright":
      case "d":
        diorama?.rig.pan(-40, 0);
        break;
      case "arrowup":
      case "w":
        diorama?.rig.pan(0, 40);
        break;
      case "arrowdown":
      case "s":
        diorama?.rig.pan(0, -40);
        break;
    }
  });
}

export { totalStars, UPGRADES };
