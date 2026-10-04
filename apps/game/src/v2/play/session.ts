import { Vector3, type Object3D } from "three/webgpu";
import { LState, PathSim, SIM_VERSION, encodeReplay, fingerprint, score3, type Input, type PathLevel, type Skill } from "@driftlings/pathsim";
import { runPlan, type Generated, type LevelSpec } from "@driftlings/levels3";
import { SimDriftlings } from "../actors/simDriftlings";
import { Planks } from "../world/levelProps";
import { stageLevel } from "../path/stage";
import { loadBridge } from "../world/decor";
import type { LanternHud } from "../hud/lanternHud";
import { actionOf, settings, onSettings } from "../ui/settings";
import { markPlayed, record } from "../ui/progress";
import { audio } from "../audio";
import { PathView } from "../path/pathView";
import { BranchArrows } from "../path/branchArrows";
import { LinkProps } from "../path/linkProps";
import { AirPaths } from "../path/airPaths";
import { pathFloors, slabBrush } from "../path/pathFloor";
import { GroundProbe, type Carve } from "../terrain/groundProbe";
import { PathHints, type PathHintMode } from "../path/pathHints";
import { LinkMarkers } from "../path/linkMarkers";
import { lessonOf, lessonsOf, type Lesson } from "../teach/demos";
import { skillFelt, skillIcon } from "../hud/lanternHud";
import { disc } from "../ui/kit";
import type { Skill as SkillName } from "@driftlings/pathsim";
import type { Thing } from "@driftlings/levels3";
import { levelHintOf, levelNames, levelTitle } from "../path/levelWorld";
import { clock, num, onLocale, t } from "../i18n";
import { parText, softPar, worldName } from "./texts";
import { warmUp } from "../gfx/warmUp";
import { disposeObject } from "../world/dispose";
import type { World } from "../world/world";
import { Aim, type AimHost, type Target } from "./aim";
import { Cards, type CardHost } from "./cards";
import { Teacher } from "../teach/teacher";
import { SimEvents, type EventStage } from "./simEvents";
import { markers, syncHud, type HudSource } from "./hudFrame";
import { mountHud, unmountHud } from "./hud";
import { ReadyStart, type ReadyHost } from "./readyStart";
import { frameOpening, type Sight, type ViewPose } from "./openingView";
import type { PlayControls } from "./controls";
import type { AttachOptions, PlayHandle, PlayMode, RunResult, SessionCoach } from "./types";

const Q = 1024;
const DT = 1 / 60;
const REWINDS = 3, REWIND_TICKS = 5 * 60;

/**
 * A level being played on an island: the simulation and its view, the Driftlings, the links,
 * planks, junction arrows and signposts, the HUD, input, rewind, nuke, speed, the finish and its
 * results, the intro and pause cards. `attach()` puts it on a world; `detach()` takes it all
 * away again (the world, its terrain back as baked, and the camera stay), so the editor can play
 * a level in place and go back to editing.
 */
export class PlaySession implements AimHost, CardHost, HudSource, EventStage, ReadyHost {
  /** Put a level in play on this world. */
  static async attach(o: AttachOptions): Promise<PlayHandle & { readonly debug: PlaySession }> {
    const s = new PlaySession(o);
    await s.build(o);
    return {
      frame: (now, dt) => s.frame(now, dt),
      detach: () => s.detach(),
      get inputs() {
        return s.inputs;
      },
      get result() {
        return s.result;
      },
      solve: () => s.solve(),
      get sim() {
        return s.sim;
      },
      frameOpening: (base) => s.frameOpening(base),
      debug: s,
    };
  }

  readonly world: World;
  readonly gen: Generated;
  readonly level: PathLevel;
  readonly spec: LevelSpec;
  readonly key: string;
  readonly mode: PlayMode;
  readonly controls: PlayControls;
  readonly canvas: HTMLCanvasElement;
  readonly worldId: string;
  private fieldBytes: Uint8Array;
  private seedOpt: number;
  private wantIntro: boolean;
  private onFinish: AttachOptions["onFinish"];
  private onStart: AttachOptions["onStart"];
  private onResults: AttachOptions["onResults"];
  private onExit: AttachOptions["onExit"];
  private calmOpt: boolean | "always";

  driftlings!: SimDriftlings;
  /** Where the drawn island is solid, carves and all (terrain/groundProbe.ts). */
  ground!: GroundProbe;
  /** The drawn lines of the links that leave the ground (path/airPaths.ts). */
  air!: AirPaths;
  /** Slabs of ground laid under the paths where the baked island has none (path/pathFloor.ts), as terrain brushes. */
  floorBrushes: unknown[] = [];
  /** The terrain's edit count when it last showed the island as laid (baked, plus the slabs): -1, not since. */
  private laidAt = -1;
  /** The paths' hints (the crowd's way, where a junction's ways lead) and the links' markers. */
  hints!: PathHints;
  markers!: LinkMarkers;
  /** What this level asks the player to understand, and what of it was new this visit. */
  lessons: Lesson[] = [];
  freshLessons: Lesson[] = [];
  /** Whether the shelf has said "Stuck? Here's how it works" yet this visit (it says it once). */
  private toldStuck = false;
  /** How far the last run got before a restart (ticks): a restart after a real try offers the demos. */
  private lastRun = 0;
  /** Whether this run's start said the level's hint in play (a restart does; the first start leaves it to the intro card). */
  private saidHint = false;

  /**
   * The campaign's first levels (those that show par softly): the calm start's reminders (the
   * intro card's calm line, the portal and home tags) are said there, and then no more.
   */
  get early(): boolean {
    return this.mode === "campaign" && softPar(this.key);
  }
  entrance!: EventStage["entrance"];
  homes!: EventStage["homes"];
  planks!: Planks;
  arrows!: BranchArrows;
  links!: LinkProps;
  hud!: LanternHud;
  aim!: Aim;
  /** The teaching demos: the intro card's live window, "How it works". */
  teacher!: Teacher;
  /** The calm start's button and tags (the Driftlings wait at the portal until let out). */
  ready!: ReadyStart;
  /** A layer that teaches over the session (the first lesson's coach), if any. */
  coach: SessionCoach | null = null;
  readonly cards: Cards;
  readonly events: SimEvents;

  // ─── Game state ───────────────────────────────────────────────────────────
  sim!: PathSim;
  view!: PathView;
  inputs: Input[] = [];
  /** A plan playing itself (`solve()`): inputs still to send. */
  autoQueue: Input[] | null = null;
  acc = 0;
  speed = 1;
  /** A client playback rate under the speed (the first lesson walks slower); the sim stays at 60 Hz. */
  pace = 1;
  paused = false;
  /**
   * The calm start: the Driftlings wait at the portal until the player lets them out. The sim
   * hasn't run a tick; what's planned meanwhile goes in as inputs at tick 0 (settled at once).
   */
  waiting = false;
  nukeArmed = false;
  selected: Skill | null = null;
  selectedAt = 0;
  rewindsLeft = REWINDS;
  seed = 1;
  result: RunResult | null = null;
  private introShown = false;
  /** Aim slow-motion: the sim slows a touch while a skill hovers over a Driftling that can take it. */
  private focus = 1;
  private hoverSince = 0;
  private hoverWho = -1;
  private finishedShown = false;
  /** Space pauses, unless it was held to drag the camera around. */
  private spaceDown = false;
  private spaceDragged = false;

  /** Drawn once in the first frame (gfx/warmUp.ts), so nothing compiles mid-game. */
  private warmSet: (Object3D | null | undefined)[] = [];
  /** The warm-up's stand-ins (a signpost, a plank), freed with the session. */
  private standIns: (Object3D | null)[] = [];
  private listening = new AbortController();
  private stops: (() => void)[] = [];
  private timers = new Set<number>();
  private attached = true;

  private constructor(o: AttachOptions) {
    this.world = o.world;
    this.gen = o.gen;
    this.level = o.gen.level;
    this.spec = o.gen.spec;
    this.key = o.level;
    this.mode = o.mode;
    this.controls = o.controls;
    this.canvas = o.controls.canvas;
    this.worldId = o.gen.spec.world;
    this.fieldBytes = o.fieldBytes;
    this.seedOpt = o.seed ?? 1;
    this.wantIntro = o.intro ?? true;
    this.onFinish = o.onFinish;
    this.onStart = o.onStart;
    this.onResults = o.onResults;
    this.onExit = o.onExit;
    this.calmOpt = o.calm ?? !navigator.webdriver;
    this.pace = o.pace ?? 1;
    this.cards = new Cards(this);
    this.events = new SimEvents(this);
  }

  get camera() {
    return this.world.rig.camera;
  }

  get settingsShown() {
    return !!this.cards.settingsOpen;
  }

  // ─── What the calm start reads (play/readyStart.ts) ─────────────────────────
  get portalAt() {
    return this.entrance.core;
  }
  get homeAt() {
    return this.homes[0]?.tree.hub ?? null;
  }
  get driftlingCount() {
    return this.level.driftlings;
  }

  /**
   * An opening view moved to show the portal (on screen whatever it takes) and home (where a small
   * change brings it in), neither under the HUD's sign, buttons or shelf (play/openingView.ts).
   */
  frameOpening(base: ViewPose): ViewPose {
    const up = (p: Vector3, h: number) => p.clone().setY(p.y + h);
    // (Their tops leave room for the calm start's tags over them.)
    const sights: Sight[] = [{ at: up(this.portalAt, 0), must: true, low: true }, { at: up(this.portalAt, 2.4), must: true }];
    for (const h of this.homes) sights.push({ at: up(h.tree.hub, 0), must: false }, { at: up(h.tree.hub, 3), must: false });
    return frameOpening(base, sights, this.hud.keepOut());
  }

  /** Nothing's running: paused, waiting to be let out, or held by the lesson. */
  get still() {
    return this.paused || this.waiting || !!this.coach?.holding;
  }

  private async build(o: AttachOptions) {
    const { world, level } = this;
    const scene = world.scene;
    this.driftlings = await (o.driftlings ?? SimDriftlings.create("/assets/driftling.glb"));
    scene.add(this.driftlings.group);
    const { entrance, homes } = await stageLevel(scene, level);
    this.entrance = entrance;
    this.homes = homes;
    this.driftlings.exitHub = homes[0]?.tree.hub ?? null;
    const { plank } = await loadBridge();
    this.planks = new Planks(plank.clone(true));
    scene.add(this.planks.group);
    this.arrows = new BranchArrows(level);
    scene.add(this.arrows.group);
    await this.arrows.loadKits();
    // (The path hints' chevrons show the same as the junctions' default cues, and more: one or the other.)
    const showDefaults = () => (this.arrows.group.children[0]!.visible = settings().gameplay.showDefaults && settings().gameplay.pathHints === "off");
    showDefaults();
    this.stops.push(onSettings(showDefaults));
    this.driftlings.eye = world.rig.camera.position;
    this.driftlings.still = settings().access.reduceMotion;
    this.stops.push(onSettings((st) => (this.driftlings.still = st.access.reduceMotion)));
    // Another language: the sign says the world and the level's name in it.
    this.stops.push(onLocale(() => this.hud.setName(worldName(this.spec.world), this.levelName())));
    // Where the drawn island is solid (read from its baked bytes), and the drawn lines of the links
    // that leave the ground, shaped clear of the rock from it: the Driftlings stand on what's drawn.
    this.ground = new GroundProbe(this.fieldBytes);
    // Ground under every path walked on foot: a slab where the baked island has none (?pathfloor=0: none, to compare).
    const floors = new URLSearchParams(location.search).get("pathfloor") === "0" ? [] : pathFloors(level, this.ground);
    this.ground.lay(floors);
    this.floorBrushes = floors.map(slabBrush);
    if (this.floorBrushes.length) world.terrain.applyBrushes(this.floorBrushes);
    this.laidAt = world.terrain.edits;
    this.air = new AirPaths(level, this.ground);
    this.driftlings.footing.probe = this.ground;
    this.links = new LinkProps(level, (x, z) => this.gen.terrain.heightAt(x, z), this.air);
    this.driftlings.footing.deck = (x, y, z) => this.links.deckTop(x, y, z);
    scene.add(this.links.group);
    await this.links.loadKits();
    // Reading the paths: the crowd's way stitched on the ground, where a junction's ways lead, and a
    // felt marker at every link that asks for a skill (Settings › Gameplay › Path hints).
    const onGround = (x: number, y: number, z: number) => this.ground.floor(x, y, z, 0.6, 1.2) ?? y;
    this.hints = new PathHints(level, onGround);
    scene.add(this.hints.group);
    this.markers = new LinkMarkers(level, this.ground);
    await this.markers.load();
    scene.add(this.markers.group);
    // What this level is about, as first shown this visit (the intro card marks it seen).
    this.lessons = lessonsOf(this.spec);
    this.freshLessons = this.cards.freshLessons();

    this.hud = mountHud({
      onSkill: (s) => this.selectSkill(s),
      onPause: () => this.togglePause(),
      onSpeed: () => this.cycleSpeed(),
      onNuke: () => this.nuke(),
      onRestart: () => this.start(),
      onRewind: () => this.rewind(),
      onRate: (d) => this.setRate(Math.max(1, Math.min(99, this.sim.rate + d))),
      onSettings: () => this.cards.showSettings(),
      onMap: () => this.exit(),
      onSkillInfo: (s) => this.watchHow(s),
    });
    this.ready = new ReadyStart(this);
    this.ready.labels = this.early;
    const signal = this.listening.signal;
    this.aim = new Aim(this, signal);
    this.listenToKeys(signal);

    // The intro card's demos, built while the level loads, and drawn once whole in the first
    // frame (behind the loading screen) so nothing compiles when the card is up.
    this.teacher = new Teacher(world.shell.renderer, world.scene.environment);
    if (this.wantIntro) await this.teacher.prepare(this.cards.introDemos()).catch((e) => console.warn("[teach] demos:", e));
    this.start();
    // Every Driftling the level has, made now; and everything that can turn up mid-game (all that's
    // hidden in the scene, every driftling with all its gear, a planted signpost, a laid plank) drawn
    // in the first frame, so no shader compiles during play (scripts/hitch.mjs checks).
    this.driftlings.prepare(level.driftlings);
    this.standIns = [this.arrows.specimen(), this.planks.specimen()];
    this.warmSet = [scene, ...this.driftlings.specimens(), ...this.standIns];
  }

  // ─── Keys ─────────────────────────────────────────────────────────────────
  private listenToKeys(signal: AbortSignal) {
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (this.cards.settingsOpen || this.cards.cardOpen || this.cards.libraryOpen || e.metaKey || e.ctrlKey) return;
      if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) {
          this.spaceDown = true;
          this.spaceDragged = false;
        }
        return;
      }
      const a = actionOf(e.key);
      if (!a) return;
      if (a.startsWith("skill")) {
        const s = this.hud.skills[Number(a.slice(5)) - 1];
        if (s) this.selectSkill(s);
      } else if (a === "pause") this.togglePause();
      else if (a === "speed") this.cycleSpeed();
      else if (a === "nuke") this.nuke();
      else if (a === "restart") this.start();
      else if (a === "rewind") this.rewind();
      else if (a === "rateDown") this.setRate(Math.max(1, this.sim.rate - 10));
      else if (a === "rateUp") this.setRate(Math.min(99, this.sim.rate + 10));
      else if (a === "menu") this.cards.showPause();
      if (a.startsWith("pan")) e.preventDefault();
    }, { signal });
    addEventListener("keyup", (e: KeyboardEvent) => {
      if (e.key !== " ") return;
      if (this.spaceDown && !this.spaceDragged && !this.cards.settingsOpen) this.togglePause();
      this.spaceDown = false;
    }, { signal });
    addEventListener("pointermove", () => {
      if (this.spaceDown && this.aim.drag && this.aim.drag.moved > 6) this.spaceDragged = true;
    }, { signal });
    addEventListener("blur", () => {
      if (settings().gameplay.autoPause && !this.sim.finished && !this.paused && !this.waiting && !this.cards.holding) this.cards.showPause();
    }, { signal });
  }

  /** A timer that goes with the session. */
  private later(f: () => void, ms: number) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      f();
    }, ms);
    this.timers.add(id);
  }

  private newSim() {
    return new PathSim(this.level, this.seed);
  }

  private arriveFrom() {
    const c = this.entrance.core;
    return [c.x * Q, c.y * Q, c.z * Q].map(Math.round) as [number, number, number];
  }

  /** (Re)start the level from the top. */
  start() {
    const { world, level, spec, hud } = this;
    // A restart after a real try (not the first start) offers what the level is about.
    const retry = this.introShown || !this.wantIntro ? (this.sim?.tick ?? 0) : 0;
    const was = this.sim ? { ticks: this.sim.tick, finished: this.sim.finished } : null;
    this.onStart?.(was);
    this.seed = this.seedOpt;
    this.autoQueue = null;
    this.sim = this.newSim();
    this.view = new PathView(this.sim, this.air, this.ground);
    this.view.arriveFrom = this.arriveFrom();
    this.ground.reset();
    this.inputs = [];
    this.acc = 0;
    this.speed = settings().gameplay.fastStart ? 2 : 1;
    this.paused = false;
    this.events.reset();
    this.finishedShown = false;
    this.planks.clear();
    world.grass.clearHoles();
    this.driftlings.reset();
    world.buds.reset();
    this.rewindsLeft = REWINDS;
    // (On the first start, and a restart before anything was dug, the island on show is the one
    // baked, slabs and all: meshing it all again would only cost a hitch.)
    if (!this.asLaid()) {
      void world.terrain.reload(this.fieldBytes.slice(), this.floorBrushes);
      this.laidAt = world.terrain.edits;
    }
    // The level's hint: the intro card says it the first time; a restart says it in play.
    this.saidHint = this.introShown || !this.wantIntro;
    hud.setup({
      world: worldName(spec.world), name: this.levelName(), driftlings: level.driftlings, quota: level.saveQuota, skills: level.skills, hint: this.saidHint ? this.levelHint() : undefined, about: this.levelHint(),
      // (The first lesson says nothing of par: it's a lesson.)
      ...(this.mode === "prologue" ? {} : { par: (time: string) => parText(this.key, time) }),
    });
    this.waiting = this.calmOpt === "always" || (this.calmOpt && settings().gameplay.startLevels === "ready");
    this.ready.show(this.waiting);
    this.offerHow(retry > 600);
    this.selected = hud.skills[0] ?? null;
    // (Picked for the player, so the shelf doesn't say how to use it: a pick of their own does.)
    this.selectedAt = -Infinity;
    if (this.mode === "campaign") markPlayed(this.key);
    if (!this.introShown && this.wantIntro) {
      this.introShown = true;
      this.cards.showIntro();
      if (this.early && settings().gameplay.hints) this.ready.dressIntro(this.waiting);
    }
  }

  /**
   * "Let them out": the calm start ends and the level's first tick runs (the button, the play or
   * speed control, or Space). Signposts planted while they waited are already standing.
   */
  letOut() {
    if (!this.waiting || this.sim.finished || this.coach?.mayLetOut() === false) return;
    this.waiting = false;
    this.acc = 0;
    this.entrance.spawn();
    audio.sfx("unpause");
    // The level's hint in play, if nothing was planned yet and this run hasn't said it (the intro
    // card did, before the island was there to look at).
    const hint = this.levelHint();
    if (!this.saidHint && !this.inputs.length && hint && settings().gameplay.hints && !this.coach) this.hud.hint(hint, 11000);
    this.saidHint = true;
    this.ready.done(!this.coach);
    this.coach?.letOut();
  }

  /** Whether the terrain shows the island as laid: as baked, with the slabs under its paths, nothing carved since. */
  private asLaid(): boolean {
    return this.floorBrushes.length ? this.laidAt === this.world.terrain.edits : this.world.terrain.shows(this.fieldBytes);
  }

  /** The level's name: a campaign level's in the player's language, a community island's as its maker wrote it. */
  private levelName(): string {
    return this.mode === "campaign" ? levelTitle(this.key) : this.mode === "prologue" ? t("prologue.name") : this.level.name;
  }
  private levelHint(): string | undefined {
    return this.mode === "campaign" ? levelHintOf(this.key, this.level.hint) : this.mode === "prologue" ? undefined : this.level.hint;
  }

  /** Start over and let the level's own solution play. */
  solve() {
    this.start();
    this.letOut();
    this.autoQueue = runPlan(this.gen.compiled, this.spec.solution ?? [], this.seed).inputs;
  }

  /** Five seconds back: replay the inputs made before then (the sim is exact). */
  rewind() {
    const { world, hud } = this;
    if (this.sim.finished) return;
    if (this.rewindsLeft <= 0) return hud.hint(t("play.noRewinds"), 1600);
    if (this.sim.tick < 60) return hud.hint(t("play.nothingToRewind"), 1400);
    const target = Math.max(0, this.sim.tick - REWIND_TICKS);
    this.inputs = this.inputs.filter((i) => i.tick < target);
    this.autoQueue = null;
    this.sim = this.newSim();
    for (const i of this.inputs) this.sim.push(i);
    this.planks.clear();
    world.grass.clearHoles();
    const brushes: unknown[] = [];
    while (this.sim.tick < target) for (const e of this.sim.step()) this.events.terrainFor(e, brushes, true);
    void world.terrain.reload(this.fieldBytes.slice(), [...this.floorBrushes, ...brushes]);
    this.laidAt = brushes.length ? -1 : world.terrain.edits;
    this.ground.reset();
    this.ground.add(brushes as Carve[], 0);
    this.view = new PathView(this.sim, this.air, this.ground);
    this.view.arriveFrom = this.arriveFrom();
    this.driftlings.reset();
    this.acc = 0;
    this.events.breakChain();
    this.rewindsLeft--;
    audio.sfx("rewind");
    hud.banner(t("play.rewound", { n: this.rewindsLeft }), "#9d86d4");
  }

  selectSkill(s: Skill) {
    this.selected = s;
    this.aim.skillPicked();
    this.selectedAt = performance.now();
    audio.sfx("uiClick");
  }

  togglePause() {
    if (this.waiting) return this.letOut();
    this.paused = !this.paused;
    audio.sfx(this.paused ? "pause" : "unpause");
  }

  cycleSpeed() {
    if (this.waiting) return this.letOut();
    this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
    audio.sfx("uiClick", { pitch: this.speed / 2 + 0.5 });
  }

  send(inp: Input) {
    this.sim.push(inp);
    this.inputs.push(inp);
    // Planned while nothing runs (waiting to be let out, paused, held by the lesson): it takes
    // effect now, as the next tick would have it first thing, so a signpost stands at once and a
    // skill given shows on its Driftling. (Pause and plan.)
    if (this.still) this.events.handle(this.sim.settle());
  }

  nuke() {
    if (this.sim.nuked) return;
    if (this.waiting) return this.hud.hint(t("ready.notYet"), 1600);
    if (!this.nukeArmed) {
      this.nukeArmed = true;
      this.hud.hint(t("play.nukeAgain"), 1800);
      this.later(() => (this.nukeArmed = false), 2000);
      return;
    }
    this.nukeArmed = false;
    this.send({ tick: this.sim.tick, kind: "nuke" });
    audio.sfx("nuke");
  }

  setRate(r: number) {
    this.send({ tick: this.sim.tick, kind: "rate", rate: r });
  }

  /** Do what a click on this target does. */
  act(t: Target) {
    if (!t || this.coach?.allow(t) === false) return;
    const { sim, selected } = this;
    if (t.kind === "marker") {
      const m = this.markers.marks[t.i];
      // A long drop: Cliffs, unless the level has the umbrella that lands it.
      if (m) this.watchHow(m.danger && !this.lessons.some((l) => l.thing === m.thing) ? "drop" : m.thing);
      return;
    }
    if (t.kind === "arrow") {
      this.send({ tick: sim.tick, kind: "post", node: t.node, edge: t.edge });
      audio.sfx("signpost");
      return;
    }
    if (t.kind === "post") {
      this.send({ tick: sim.tick, kind: "unpost", node: t.node });
      audio.sfx("uiBack");
      return;
    }
    const i = t.i;
    // Clicking a guide lets it go (back into the crowd, the way it points).
    if (sim.lem.state[i] === LState.GUIDE && (selected === "guide" || !selected || !sim.canAssign(i, selected))) {
      this.send({ tick: sim.tick, kind: "release", driftling: i });
      return;
    }
    if (!selected || !sim.canAssign(i, selected)) {
      audio.sfx("uiBack");
      return;
    }
    this.send({ tick: sim.tick, kind: "assign", driftling: i, skill: selected });
    this.driftlings.onPicked(i, performance.now() / 1000);
  }

  // ─── How it works, where it helps ─────────────────────────────────────────
  /**
   * Show how a skill or mechanic works (How it works, open at it, its live demo playing; the game
   * pauses under it). With none given, what this level is about: what it brought in new, else the
   * last thing it asks for. For the skill discs' "?", the path markers, the shelf's chip, the
   * results card, and anything else (the first-steps tutorial) that wants to offer it.
   */
  watchHow(thing?: Thing | SkillName) {
    this.cards.showLibrary(thing ?? (this.freshLessons[0] ?? this.lessons[this.lessons.length - 1])?.thing);
  }

  /**
   * The shelf's "How it works" chip: after a restart from a real try, the level's own badges (with
   * a nudge, and once a visit a line saying so). Never more than that: it's there, not in the way.
   */
  offerHow(retried: boolean) {
    // (The first lesson's coach does the teaching there.)
    if (this.mode === "prologue") return this.hud.setHow(null);
    // (What the level brought in new is on the intro card and behind the skills' "?"; the chip only
    // comes back to someone stuck.)
    const items = (retried && settings().gameplay.hints ? this.lessons.slice(-2).reverse() : []).slice(0, 3);
    const badge = (l: Lesson) => l.skill
      ? `<span class="hb sp-disc" style="--disc:${disc(skillFelt(l.skill))}" title="${l.name}">${skillIcon(l.skill)}</span>`
      : `<span class="hb sp-disc" style="--disc:${disc(l.color ?? "sky")}" title="${l.name}">${l.icon ?? ""}</span>`;
    this.hud.setHow(items.length ? items.map(badge) : null, (k) => this.watchHow(items[k]?.thing));
    if (!retried || !items.length) return;
    this.hud.nudgeHow();
    if (!this.toldStuck && settings().gameplay.hints) {
      this.toldStuck = true;
      this.hud.hint(t("how.stuck"), 5000, { after: true });
    }
  }

  /** Each frame: the paths' hints, the links' markers, and the name of the marker pointed at. */
  private paths(dt: number, now: number, target: Target) {
    const { sim, aim, hud, camera } = this;
    const mode = settings().gameplay.pathHints as PathHintMode;
    const still = settings().access.reduceMotion;
    const armed = this.selected === "guide" && sim.left("guide") > 0;
    this.hints.update(sim, this.paused ? 0 : dt, mode, still, sim.finished ? -1 : aim.hoverJunction, target?.kind === "arrow" ? target.edge : -1, armed, this.world.rig.zoom);
    this.markers.group.visible = mode !== "off";
    this.markers.hover = target?.kind === "marker" ? target.i : -1;
    this.markers.update(sim, camera, dt, still, now, mode === "full" ? 1 : 0.85);
    const m = target?.kind === "marker" ? this.markers.marks[target.i] : undefined;
    if (!m || mode === "off") return hud.markerTip(null);
    const v = m.at.clone().project(camera);
    hud.markerTip({
      x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight,
      name: m.danger ? lessonOf("drop").name : m.lesson.name, sub: m.danger ? t("how.fall") : t("how.marker"), danger: m.danger,
    });
  }

  /** Leave: to the galaxy, or back to editing. */
  exit() {
    this.onExit();
  }

  // ─── Finish ───────────────────────────────────────────────────────────────
  private finish() {
    const { sim, level, hud } = this;
    this.finishedShown = true;
    const sc = score3(level, sim.stats, sim.tick, sim.skills);
    const secs = Math.ceil(sim.tick / 60);
    audio.stinger(sc.passed ? "win" : "lose");
    if (sc.passed) this.world.dirt.burst(this.homes[0]!.tree.hub.clone().add(new Vector3(0, 1.2, 0)), 80, 1.3, [1.0, 0.8, 0.45]);
    const campaign = this.mode === "campaign";
    // Runs the level's own solution played (`solve()`) don't count.
    const best = this.autoQueue === null && campaign ? record(this.key, { stars: sc.passed ? sc.stars : 0, score: sc.total, saved: sim.stats.saved }) : false;
    const inputs = [...this.inputs];
    let replay: string | undefined;
    try {
      replay = encodeReplay({ v: SIM_VERSION, seed: this.seed, ticks: sim.tick, inputs });
    } catch (e) {
      console.warn("[play] the run doesn't make a replay:", (e as Error).message);
    }
    this.result = {
      passed: sc.passed, saved: sim.stats.saved, total: level.driftlings, score: sc.total, stars: sc.passed ? sc.stars : 0,
      ticks: sim.tick, seed: this.seed, inputs, levelKey: this.key, fingerprint: fingerprint(level), replay, solved: this.autoQueue !== null,
    };
    const result = this.result;
    this.onFinish?.(this.result);
    if (this.coach?.finish(result)) return;
    const names = levelNames(), at = names.indexOf(this.key);
    const next = campaign && sc.passed && at >= 0 && names[at + 1] ? () => this.goToLevel(at + 1) : undefined;
    this.later(() => {
      const card = hud.results(
        {
          passed: sc.passed, saved: sim.stats.saved, quota: level.saveQuota, total: level.driftlings, stars: sc.stars, score: sc.total, best,
          timeText: clock(secs),
          rows: sc.lines.filter((l, k) => l.points !== 0 || k === 0).map((l) => [t(`score.${l.code}`, { n: sim.stats.saved }), `${l.points > 0 ? "+" : ""}${num(l.points)}`]),
          // (Three stars, and everyone home, the card shows already: no words for them.)
          note: !sc.passed ? t("results.needed", { n: level.saveQuota }) : sc.stars < 3 ? t("results.threeAt", { score: level.stars[1] }) : "",
        },
        { retry: () => this.start(), map: () => this.exit(), ...(next ? { next } : {}), ...(!sc.passed && this.lessons.length ? { how: () => this.watchHow() } : {}), ...(this.mode === "test" ? { mapLabel: t("results.backToEditing") } : this.mode === "community" ? { mapLabel: t("menu.community") } : {}) },
      );
      const slot = card.querySelector<HTMLElement>(".rank-slot");
      if (slot) this.onResults?.(slot, result);
    }, sc.passed ? 1800 : 900);
  }

  /** The campaign's level at this place (0-based), by its URL. */
  private goToLevel(i: number) {
    const u = new URL(location.href);
    u.searchParams.set("level", String(i + 1));
    location.href = u.toString();
  }

  // ─── A frame ──────────────────────────────────────────────────────────────
  frame(now: number, dt: number) {
    if (!this.attached) return;
    const { world, driftlings, aim } = this;
    const t = now / 1000;
    if (!this.paused && !this.waiting && !this.coach?.holding && !this.cards.holding && !this.sim.finished) {
      if (aim.hovered !== this.hoverWho) {
        this.hoverWho = aim.hovered;
        this.hoverSince = now;
      }
      const aiming = settings().gameplay.aimSlowmo && !!this.selected && aim.hovered >= 0 && now - this.hoverSince > 250 && this.sim.canAssign(aim.hovered, this.selected);
      this.focus += ((aiming ? 0.7 : 1) - this.focus) * Math.min(1, dt * 5);
      this.acc += dt * this.speed * this.focus * this.pace;
      let steps = 0;
      while (this.acc >= DT && steps < 16) {
        this.acc -= DT;
        const q = this.autoQueue;
        if (q) while (q.length && q[0]!.tick <= this.sim.tick) this.send(q.shift()!);
        driftlings.beforeStep(this.view);
        this.events.handle(this.sim.step());
        this.view.sync();
        steps++;
        if (this.sim.finished) break;
      }
    }
    if (this.sim.finished && !this.finishedShown) this.finish();
    // Whoever heard of the finish may have taken the session away.
    if (!this.attached) return;

    const dragging = aim.frame();
    const alpha = this.paused ? 1 : Math.min(1, this.acc / DT);
    // Carves count for footing once the terrain has drawn them.
    this.ground.shown = world.terrain.editsShown;
    // A touch bigger when the camera is far out, so they stay easy to spot.
    driftlings.zoomScale = 1 + 0.2 * (1 - world.rig.zoom) ** 2;
    driftlings.update(this.view, alpha, t, this.paused ? 0 : dt, this.speed);
    for (const p of world.buds.update(driftlings.positions(), dt)) world.dirt.burst(p.clone().setY(p.y + 0.3), 6, 0.25, [1.0, 0.85, 0.9]);
    this.controls.cam.update(dt);
    markers(this);
    const { sim, arrows, selected } = this;
    const armedForJunctions = selected === "guide" && (sim.left("guide") > 0 || arrows.junctions.some((n) => sim.posts[n]! >= 0 || sim.guideAt(n) >= 0));
    const target = aim.target;
    // (The first lesson's coach can hold a junction's arrows open, and light the one to pick.)
    const near = aim.nearJunction >= 0 ? aim.nearJunction : (this.coach?.junction ?? -1);
    arrows.update(sim, dt, near, armedForJunctions && !sim.finished, target?.kind === "arrow" ? `${target.node}:${target.edge}` : (this.coach?.hotArrow ?? ""));
    this.paths(dt, t, target);
    world.update(t, dt, driftlings.positions(), aim.mouse);
    this.entrance.update(t, dt, world.rig.camera.position);
    for (const h of this.homes) h.tree.update(dt, t);
    this.planks.update(dt);
    this.links.update(dt, t, sim, (i) => driftlings.positionOf(i) ?? null);
    // Lantern-bearers light their surroundings (and any spirit glass they near).
    world.setLanterns(driftlings.lanternSpots(this.view));
    syncHud(this, dragging);
    this.ready.frame();
    this.coach?.frame(now, dt);
    // The first frame also draws the warm-up set (shown just for this render).
    const unwarm = this.warmSet.length ? warmUp(world.scene, this.warmSet.splice(0)) : null;
    // A demo window open in a card: its picture is drawn first, then set into the game's.
    this.teacher.frame(now, dt);
    world.render();
    unwarm?.();
  }

  // ─── Going ────────────────────────────────────────────────────────────────
  /** Take away everything the session added, and put the terrain back as it was baked. */
  detach() {
    if (!this.attached) return;
    this.attached = false;
    const { world, controls } = this;
    this.listening.abort();
    for (const stop of this.stops) stop();
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    this.cards.closeAll();
    this.coach?.dispose();
    this.coach = null;
    this.ready.dispose();
    controls.onGesture = null;
    controls.cam.follow = null;
    controls.cam.cancelDrag();
    unmountHud(this.hud);
    this.teacher.dispose();
    this.canvas.style.cursor = "default";
    world.setLanterns([]);
    world.grass.setTramplers([]);
    world.grass.clearHoles();
    world.buds.reset();
    if (!world.terrain.shows(this.fieldBytes)) void world.terrain.reload(this.fieldBytes.slice());
    disposeObject(
      this.driftlings.group, ...this.driftlings.specimens(), this.entrance.group, ...this.homes.map((h) => h.tree.group),
      this.planks.group, this.arrows.group, this.links.group, this.hints.group, this.markers.group, ...this.standIns,
    );
  }
}
