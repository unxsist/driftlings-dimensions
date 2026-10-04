import "./coach.css";
import { Vector3 } from "three/webgpu";
import { LState, edgeLen } from "@driftlings/pathsim";
import { hudCard } from "../hud/lanternHud";
import { kitIcon, touchScreen, uiScale } from "../ui/kit";
import { settings } from "../ui/settings";
import { lastPlayed } from "../ui/progress";
import { audio } from "../audio";
import { parseSpec } from "@driftlings/levels3";
import { levelNames, levelText, levelTitle } from "../path/levelWorld";
import { t, type Key } from "../i18n";
import { toPx, type Target } from "../play/aim";
import type { PlaySession } from "../play/session";
import type { RunResult, SessionCoach } from "../play/types";
import { markPrologueDone } from "./prologue";

/**
 * The steps of the first lesson, in order: look round, zoom, the portal, home, let them out, watch
 * them walk, plant a signpost at the fork (the game held still), see the first stand guide, let the
 * guide go once the other is past (held again), and home.
 */
type Step = "look" | "zoom" | "portal" | "home" | "letout" | "walk" | "plant" | "planted" | "guide" | "homeward" | "end";

/** How close (world units along the path) the lead Driftling comes to the fork before the lesson holds. */
const HOLD_AT = 3.2;

/**
 * The first lesson's coach (teach/prologue.ts): felt speech bubbles that teach the game one step at
 * a time, by doing, over a play session on the prologue's islet. It holds the game still where the
 * player has something to do (no ticks run: the sim is never touched), holds the fork's arrows open
 * and lights the one to pick, turns away clicks that would spoil the lesson (with a word why), and
 * takes over the finish: a celebration, then on to First Steps. Everything here is DOM over the
 * game, so nothing new compiles.
 */
export class Coach implements SessionCoach {
  holding = false;
  junction = -1;
  hotArrow = "";
  /** The step on show (scripts read it: `window.__coach.step`). */
  step: Step = "look";
  /** Where the bubble points, in screen pixels (scripts click it: `window.__coach.spot`). */
  spot: { x: number; y: number } | null = null;

  private readonly fork: number;
  private readonly homeEdge: number;
  private readonly startEdge: number;
  private bubble: HTMLDivElement;
  private ring: HTMLDivElement;
  private shown: Key | "" = "";
  /** A short word over the step's own (a click turned away): until this time (ms). */
  private aside: { key: Key; until: number } | null = null;
  private since = performance.now();
  private cam0 = { yaw: 0, pitch: 0, x: 0, z: 0, zoom: 0 };
  private sim: PlaySession["sim"];
  /** The lesson's opening view (where the camera goes back to before they're let out). */
  private opening: { focus: Vector3; zoom: number };
  private card: (() => void) | null = null;
  private v = new Vector3();

  constructor(private s: PlaySession) {
    const L = s.level, names = s.gen.compiled.nodeNames;
    this.fork = Math.max(0, names.indexOf("fork"));
    const home = L.nodes.findIndex((n) => n.exit);
    this.homeEdge = L.edges.findIndex((e) => (e.a === this.fork && e.b === home) || (e.b === this.fork && e.a === home));
    this.startEdge = L.entrance.edge;
    this.sim = s.sim;
    this.opening = { focus: s.world.rig.goal.clone(), zoom: s.world.rig.zoomGoal };
    s.ready.labels = false;
    s.ready.hold(true);
    this.bubble = document.createElement("div");
    this.bubble.className = "coach";
    this.bubble.setAttribute("role", "status");
    this.bubble.setAttribute("aria-live", "polite");
    this.bubble.innerHTML = `
      <div class="cm-card sp-panel">
        <i class="cm-face sp-head" aria-hidden="true"></i>
        <p class="cm-text"></p>
        <div class="cm-acts">
          <button class="cm-skip" type="button">${t("coach.skip")}</button>
          <button class="cm-next sp-pill moss" type="button">${t("coach.next")} ${kitIcon("play", "cm-ic")}</button>
        </div>
      </div>
      <i class="cm-tail" aria-hidden="true"></i>`;
    this.bubble.querySelector<HTMLButtonElement>(".cm-skip")!.onclick = () => this.skip();
    this.bubble.querySelector<HTMLButtonElement>(".cm-next")!.onclick = () => this.next();
    this.ring = document.createElement("div");
    this.ring.className = "coach-ring passive";
    this.ring.hidden = true;
    s.hud.el.append(this.bubble);
    s.hud.world.append(this.ring);
    this.go("look");
  }

  // ─── What the session asks ────────────────────────────────────────────────
  mayLetOut() {
    // Play pressed while the lesson is still showing round: on to letting them out (the next press does it).
    if (this.step === "look" || this.step === "zoom" || this.step === "portal" || this.step === "home") this.go("letout");
    return this.step === "letout";
  }

  letOut() {
    this.go("walk");
  }

  allow(target: Target): boolean {
    if (!target) return true;
    const sim = this.s.sim;
    const atFork = (target.kind === "arrow" || target.kind === "post") && target.node === this.fork;
    const isGuide = target.kind === "driftling" && sim.lem.state[target.i] === LState.GUIDE;
    // Only the home way at the fork, ever: the other leads to the cliff.
    if (target.kind === "arrow" && atFork && target.edge !== this.homeEdge) return this.say("coach.wrongWay");
    if (this.step === "guide") return isGuide || target.kind === "post" || target.kind === "marker";
    // The guide stays until the others are past.
    if (isGuide || (target.kind === "post" && sim.guideAt(this.fork) >= 0)) return this.say("coach.notYet");
    // A signpost pulled up (or a guide given to a walker) would only muddle the lesson.
    if (target.kind === "post" || target.kind === "driftling") return false;
    return true;
  }

  finish(r: RunResult): boolean {
    this.holding = false;
    this.step = "end";
    this.showBubble(null);
    if (r.passed) this.celebrate();
    else this.tryAgain();
    return true;
  }

  // ─── Each frame ───────────────────────────────────────────────────────────
  frame(now: number) {
    const s = this.s, sim = s.sim;
    // Started again (the pause menu's "Start again", or the lesson's own "Try again"): from letting them out.
    if (sim !== this.sim) {
      this.sim = sim;
      this.card?.();
      this.card = null;
      if (s.waiting && this.step !== "look" && this.step !== "zoom" && this.step !== "portal" && this.step !== "home") this.go("letout");
    }
    if (this.step === "end") return;
    const rig = s.world.rig;
    switch (this.step) {
      case "look": {
        const c = this.cam0;
        const moved = Math.abs(rig.yaw - c.yaw) + Math.abs(rig.pitchBias - c.pitch) + Math.hypot(rig.target.x - c.x, rig.target.z - c.z) / 6;
        if (moved > 0.45 && now - this.since > 700) this.go("zoom");
        break;
      }
      case "zoom":
        if (Math.abs(rig.zoomGoal - this.cam0.zoom) > 0.07 && now - this.since > 500) this.later(() => this.step === "zoom" && this.go("portal"), 700);
        break;
      case "walk": case "plant": case "planted":
        this.midway();
        break;
      case "guide":
        if (sim.guideAt(this.fork) < 0) this.go("homeward");
        break;
    }
    this.place();
  }

  /** Between letting them out and the guide's release: what the sim says decides the step. */
  private midway() {
    const sim = this.s.sim, L = sim.lem, f = this.fork;
    const g = sim.guideAt(f);
    const pointed = (g >= 0 && L.gEdge[g] === this.homeEdge) || sim.posts[f] === this.homeEdge;
    if (!pointed) {
      if (this.leadNearFork()) {
        if (this.step !== "plant") this.go("plant");
      } else if (this.step !== "walk") this.go("walk");
      return;
    }
    if (this.step === "plant" || this.step === "walk") this.go("planted");
    // Everyone but the guide past the fork, on the way home: time to let the guide go.
    const last = this.s.level.driftlings - 1;
    if (g >= 0 && sim.stats.spawned > last && this.othersPast(g)) this.go("guide");
  }

  /** A Driftling still to come walking up to the fork, nearly there. */
  private leadNearFork(): boolean {
    const sim = this.s.sim, L = sim.lem, E = this.s.level.edges[this.startEdge]!;
    for (let i = 0; i < sim.stats.spawned; i++) {
      const st = L.state[i];
      if ((st !== LState.WALK && st !== LState.ARRIVE) || L.edge[i] !== this.startEdge) continue;
      const toFork = (L.dir[i]! > 0 ? E.b : E.a) === this.fork;
      const ahead = L.dir[i]! > 0 ? edgeLen(E) - L.s[i]! : L.s[i]!;
      if (toFork && ahead < HOLD_AT * 1024) return true;
    }
    return false;
  }

  /** Every Driftling but the guide is past the fork (on the way home, or home). */
  private othersPast(guide: number): boolean {
    const sim = this.s.sim, L = sim.lem;
    for (let i = 0; i < sim.stats.spawned; i++) {
      if (i === guide || L.state[i] === LState.SAVED || L.state[i] === LState.EXITING) continue;
      if (L.edge[i] !== this.homeEdge) return false;
    }
    return true;
  }

  // ─── Steps ────────────────────────────────────────────────────────────────
  private go(step: Step) {
    const s = this.s, rig = s.world.rig;
    const was = this.holding;
    this.step = step;
    this.since = performance.now();
    this.aside = null;
    this.holding = step === "plant" || step === "guide";
    // A hold that ends leaves the game running (a Space pressed meanwhile doesn't leave it paused).
    if (was && !this.holding) s.paused = false;
    const plant = step === "plant";
    this.junction = plant ? this.fork : -1;
    this.hotArrow = plant ? `${this.fork}:${this.homeEdge}` : "";
    s.aim.holdJunction = plant ? this.fork : -1;
    if (plant && s.selected !== "guide") s.selectSkill("guide");
    // The guide's job is done: nothing in hand, so nothing at the fork asks for anything.
    if (step === "homeward") s.selected = null;
    if (step === "look" || step === "zoom") this.cam0 = { yaw: rig.yaw, pitch: rig.pitchBias, x: rig.target.x, z: rig.target.z, zoom: rig.zoomGoal };
    s.ready.hold(step !== "letout");
    if (step === "plant" || step === "guide") audio.sfx("pause");
    if (step === "planted" || step === "homeward") audio.sfx("uiClick", { pitch: 1.2 });
    this.frameFor(step);
  }

  /**
   * The camera for a step: the portal and home brought into view at a comfortable distance (after
   * the zoom lesson it may be anywhere), the whole islet again before they're let out, the fork
   * close enough for its arrows; otherwise what the step is about only when it's off screen.
   */
  private frameFor(step: Step) {
    const s = this.s, rig = s.world.rig, cam = s.controls.cam;
    const zoomTo = (lo: number, hi: number) => (rig.zoomGoal = Math.min(hi, Math.max(lo, rig.zoomGoal)));
    // A gentle glide there, or (reduced motion) straight there.
    const move = (p: Vector3) => {
      cam.centreOn(p);
      if (!settings().access.reduceMotion) return;
      rig.goal.x = rig.target.x = p.x;
      rig.goal.z = rig.target.z = p.z;
      rig.zoom = rig.zoomGoal;
    };
    const at = this.anchor();
    if (step === "portal" || step === "home") {
      zoomTo(0.2, 0.42);
      if (at) move(at.clone().setY(at.y - 1.3));
    } else if (step === "letout") {
      rig.zoomGoal = this.opening.zoom;
      move(this.opening.focus.clone());
    } else if (step === "plant") {
      zoomTo(0.36, 0.6);
      if (at) move(at.clone().setY(at.y - 1));
    } else if (at && step !== "look" && step !== "zoom" && !this.onScreen(at, 0.15)) move(at.clone());
  }

  /** Scripts: straight to a step (`window.__coach.jump("letout")`). */
  jump(step: Step) {
    this.go(step);
  }

  private next() {
    audio.sfx("uiClick");
    if (this.step === "portal") this.go("home");
    else if (this.step === "home") this.go("letout");
  }

  /** The world point a step is about (where its bubble points), if any. */
  private anchor(): Vector3 | null {
    const s = this.s;
    switch (this.step) {
      case "portal": return s.portalAt.clone().setY(s.portalAt.y + 1.3);
      case "home": return s.homeAt ? s.homeAt.clone().setY(s.homeAt.y + 2.2) : null;
      case "walk": case "homeward": {
        const i = this.step === "homeward" ? this.guideIndex() : this.lead();
        const p = i >= 0 ? s.driftlings.positionOf(i) : null;
        return p ? p.clone().setY(p.y + 1.3) : null;
      }
      case "plant": case "planted": {
        const p = s.level.nodes[this.fork]!.pos;
        return new Vector3(p[0] / 1024, p[1] / 1024 + 1.0, p[2] / 1024);
      }
      case "guide": {
        const g = s.sim.guideAt(this.fork);
        const p = g >= 0 ? s.driftlings.positionOf(g) : null;
        return p ? p.clone().setY(p.y + 1.2) : null;
      }
      default: return null;
    }
  }

  private lead(): number {
    const sim = this.s.sim;
    for (let i = 0; i < sim.stats.spawned; i++) if (sim.lem.state[i] !== LState.SAVED && sim.lem.state[i] !== LState.DEAD) return i;
    return -1;
  }
  private guideIndex(): number {
    // The one let go is the last still walking.
    const sim = this.s.sim;
    for (let i = sim.stats.spawned - 1; i >= 0; i--) if (sim.lem.state[i] === LState.WALK || sim.lem.state[i] === LState.EXITING) return i;
    return -1;
  }

  private onScreen(p: Vector3, margin: number): boolean {
    this.v.copy(p).project(this.s.camera);
    return this.v.z < 1 && Math.abs(this.v.x) < 1 - margin && Math.abs(this.v.y) < 1 - margin;
  }

  /** The words for the step on show. */
  private words(): Key | "" {
    if (this.aside && performance.now() < this.aside.until) return this.aside.key;
    switch (this.step) {
      case "look": return settings().controls.camera.scheme === "strategy" && !touchScreen() ? "coach.lookRight" : "coach.look";
      case "zoom": return "coach.zoom";
      case "portal": return "coach.portal";
      case "home": return "coach.home";
      case "letout": return "coach.letOut";
      case "walk": return "coach.walk";
      case "plant": return "coach.plant";
      case "planted": return "coach.planted";
      case "guide": return "coach.guide";
      case "homeward": return "coach.homeward";
      default: return "";
    }
  }

  /** A word over the step's own for a moment (a click turned away). Returns false (the click doesn't act). */
  private say(key: Key): false {
    this.aside = { key, until: performance.now() + 2800 };
    audio.sfx("uiBack");
    return false;
  }

  // ─── Drawing ──────────────────────────────────────────────────────────────
  /** The bubble by what it's about (or under the beam), the glowing ring on what to press. */
  private place() {
    const s = this.s;
    const key = this.words();
    this.showBubble(key || null);
    if (!key) return;
    const next = this.step === "portal" || this.step === "home";
    this.bubble.classList.toggle("has-next", next);
    // Where it points: the ready button, the arrow to pick, the guide, or a world point.
    let px: { x: number; y: number } | null = null;
    let ring: { x: number; y: number; r: number } | null = null;
    if (this.step === "letout") {
      const r = s.ready.button?.getBoundingClientRect();
      if (r && r.width) px = { x: r.left + r.width / 2, y: r.top - 6 };
    } else if (this.step === "plant") {
      const a = s.arrows.targets(s.camera).find((x) => x.node === this.fork && x.edge === this.homeEdge);
      if (a) {
        px = { x: a.x, y: a.y - 30 };
        ring = { x: a.x, y: a.y, r: 46 };
      }
    } else if (this.step === "guide") {
      // The signpost by the guide: a click on it lets the guide go (it walks the way it points).
      const p = s.arrows.targets(s.camera).find((x) => x.node === this.fork && x.edge < 0);
      if (p) {
        px = { x: p.x, y: p.y - 30 };
        ring = { x: p.x, y: p.y, r: 40 };
      }
    } else {
      const at = this.anchor();
      if (at && this.onScreen(at, 0)) {
        this.v.copy(at).project(s.camera);
        const [x, y] = toPx(this.v);
        px = { x, y };
      }
    }
    this.spot = ring ? { x: ring.x, y: ring.y } : px;
    this.ring.hidden = !ring;
    if (ring) {
      this.ring.style.translate = `${Math.round(ring.x)}px ${Math.round(ring.y)}px`;
      this.ring.style.setProperty("--r", `${ring.r}px`);
    }
    // In the HUD's own (UI-scaled) pixels.
    const k = uiScale();
    const b = this.bubble, w = b.offsetWidth, h = b.offsetHeight;
    const vw = innerWidth / k, vh = innerHeight / k;
    if (px) {
      const ax = px.x / k, ay = px.y / k;
      // Above the point, or below it when there's no room up there (under the HUD's beam).
      const below = ay - h - 18 < 120;
      const x = Math.max(12, Math.min(vw - w - 12, ax - w / 2));
      const y = below ? Math.min(vh - h - 12, ay + 40) : ay - h - 18;
      b.style.left = `${Math.round(x)}px`;
      b.style.top = `${Math.round(y)}px`;
      b.classList.toggle("below", below);
      b.classList.remove("free");
      b.style.setProperty("--tail", `${Math.round(Math.max(24, Math.min(w - 24, ax - x)))}px`);
    } else {
      b.style.left = `${Math.round((vw - w) / 2)}px`;
      b.style.top = `${Math.round(Math.min(vh * 0.2, 170))}px`;
      b.classList.add("free");
    }
  }

  private showBubble(key: Key | null) {
    this.bubble.hidden = !key;
    if (!key || key === this.shown) return;
    this.shown = key;
    const p = this.bubble.querySelector(".cm-text")!;
    p.textContent = t(key);
    // A fresh line arrives with a little hop (still, with reduced motion).
    this.bubble.classList.remove("hop");
    void this.bubble.offsetWidth;
    this.bubble.classList.add("hop");
  }

  // ─── The end ──────────────────────────────────────────────────────────────
  private celebrate() {
    markPrologueDone(true);
    // The campaign's first level, by name and how many Driftlings it has.
    const first = levelNames()[0]!;
    const name = levelTitle(first), total = parseSpec(levelText(first)).driftlings;
    this.later(() => {
      const body = `
        <div class="sub">${t("coach.done", { name, n: total })}</div>
        <div class="actions">
          ${lastPlayed() ? `<button class="sp-pill sage c-galaxy">${kitIcon("map", "bi")} ${t("coach.galaxy")}</button>` : ""}
          <button class="sp-pill gold glow c-onward">${t("coach.onward", { name })} ${kitIcon("play", "bi")}</button>
        </div>`;
      const wrap = hudCard("lesson", t("coach.doneTitle"), body);
      wrap.querySelector(".board")!.insertAdjacentHTML("beforeend", '<i class="sp-plush peek" aria-hidden="true"></i>');
      const onward = wrap.querySelector<HTMLButtonElement>(".c-onward")!;
      onward.onclick = () => (location.href = "/play.html?level=1");
      onward.focus({ preventScroll: true });
      const gal = wrap.querySelector<HTMLButtonElement>(".c-galaxy");
      if (gal) gal.onclick = () => (location.href = "/galaxy.html");
      this.card = () => wrap.remove();
    }, 1600);
  }

  private tryAgain() {
    this.later(() => {
      const body = `
        <div class="sub">${t("coach.lost")}</div>
        <div class="actions"><button class="sp-pill gold glow c-again">${kitIcon("restart", "bi")} ${t("coach.again")}</button></div>`;
      const wrap = hudCard("lesson", t("prologue.name"), body);
      const again = wrap.querySelector<HTMLButtonElement>(".c-again")!;
      again.onclick = () => {
        wrap.remove();
        this.card = null;
        this.step = "letout";
        this.s.start();
      };
      again.focus({ preventScroll: true });
      this.card = () => wrap.remove();
    }, 900);
  }

  private skip() {
    markPrologueDone();
    audio.sfx("uiClick");
    location.href = "/play.html?level=1";
  }

  private timers: number[] = [];
  private later(f: () => void, ms: number) {
    this.timers.push(window.setTimeout(f, ms));
  }

  dispose() {
    for (const id of this.timers) clearTimeout(id);
    this.card?.();
    this.bubble.remove();
    this.ring.remove();
    this.s.aim.holdJunction = -1;
  }
}
