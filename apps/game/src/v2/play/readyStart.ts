import "./readyStart.css";
import { Vector3, type PerspectiveCamera } from "three/webgpu";
import type { LanternHud } from "../hud/lanternHud";
import { headImg, kitIcon, touchScreen, uiScale } from "../ui/kit";
import { settings } from "../ui/settings";
import { hasSeen, markSeen } from "../ui/progress";
import { t } from "../i18n";
import { toPx } from "./aim";

/** What the calm start needs from the session. */
export interface ReadyHost {
  readonly hud: LanternHud;
  readonly camera: PerspectiveCamera;
  /** Where the Driftlings come out (the portal's swirl), in the world. */
  readonly portalAt: Vector3;
  /** Where home is (the lantern-tree's door), if the level has one. */
  readonly homeAt: Vector3 | null;
  /** How many Driftlings the level has (the portal's tag counts them). */
  readonly driftlingCount: number;
  /** Let them out: the level's first tick runs. */
  letOut(): void;
}

/** The tip on pausing to plan, said once ever (the first time a player lets them out). */
const PAUSE_TIP = "tip:pause-plan";

/**
 * The calm start. Until the player lets them out, the Driftlings wait in the portal and the clock
 * stays at 0:00: the session doesn't run the sim (Settings › Gameplay › Start levels, "When I'm
 * ready" by default). This is what shows meanwhile:
 * - a big felt "Let them out" button over the skill shelf (with its key, Space, on a keyboard);
 * - in the campaign's first levels (`labels`), felt tags in the world on the portal ("8 waiting")
 *   and on home, so a newcomer sees where they come from and where they go;
 * - in those levels too, the calm line on the level's intro card (`dressIntro`), set into the card
 *   from outside so the card's own code stays as it is.
 * The shelf is rebuilt on every (re)start, so `show()` puts the button back each time.
 */
export class ReadyStart {
  /** Keep the button out of sight for now (the first lesson brings it in when it's time). */
  held = false;
  /** Tag the portal and home while they wait (the first levels only; the first lesson points instead). */
  labels = true;
  private waiting = false;
  private panel: HTMLDivElement | null = null;
  /** The world tags: each over its point (`lift` above it), or under it (`drop`) when that's under the HUD's sign. */
  private tags: { el: HTMLDivElement; at: () => Vector3 | null; lift: number; drop: number }[] = [];
  private v = new Vector3();

  constructor(private h: ReadyHost) {
    const tag = (cls: string, html: string, at: () => Vector3 | null, lift: number, drop: number) => {
      const el = document.createElement("div");
      el.className = `ready-tag sp-pill cream passive ${cls}`;
      el.innerHTML = html;
      el.hidden = true;
      h.hud.world.append(el);
      this.tags.push({ el, at, lift, drop });
    };
    tag("portal", `${headImg("home", "rt-head")}<span class="rt-n"></span>`, () => h.portalAt, 1.9, -2.2);
    tag("home", `${kitIcon("home", "rt-ic")}<span>${t("ready.home")}</span>`, () => h.homeAt, 2.6, -0.4);
  }

  /** Waiting (or not) at the start of a level: the button goes on the shelf, the tags on the island. */
  show(waiting: boolean) {
    this.waiting = waiting;
    this.panel?.remove();
    this.panel = null;
    if (waiting) this.mount();
    this.sync();
  }

  /** The button's element (the first lesson points at it), while it's up. */
  get button(): HTMLButtonElement | null {
    return this.panel?.querySelector<HTMLButtonElement>(".ready-go") ?? null;
  }

  private mount() {
    const over = this.h.hud.el.querySelector<HTMLElement>(".shelf .over");
    if (!over) return;
    const p = document.createElement("div");
    p.className = "ready";
    p.innerHTML = `
      <button class="ready-go sp-pill moss" type="button">${kitIcon("play", "rg-ic")}<span class="rg-t">${t("ready.go")}</span>${touchScreen() ? "" : `<kbd class="rg-key">${t("ready.space")}</kbd>`}</button>`;
    p.querySelector<HTMLButtonElement>(".ready-go")!.onclick = () => this.h.letOut();
    // Nearest the shelf, under the hint: low on the screen, clear of the island's middle.
    over.append(p);
    this.panel = p;
  }

  /** Hold the button back, or bring it in. */
  hold(held: boolean) {
    this.held = held;
    this.sync();
  }

  private sync() {
    if (this.panel) this.panel.hidden = this.held || !this.waiting;
    const n = this.tags[0]?.el.querySelector(".rt-n");
    if (n) n.textContent = t("ready.waiting", { n: this.h.driftlingCount });
    if (!this.tagged()) for (const g of this.tags) g.el.hidden = true;
  }

  /** The portal and home are tagged while they wait (unless tips are off, or a lesson points instead). */
  private tagged(): boolean {
    return this.waiting && this.labels && settings().gameplay.hints;
  }

  /** They're out: the button and the tags go, and (once ever, `tip`) a word on pausing to plan. */
  done(tip = true) {
    this.show(false);
    if (tip && settings().gameplay.hints && !hasSeen(PAUSE_TIP)) {
      markSeen([PAUSE_TIP]);
      this.h.hud.hint(t("ready.tipPause"), 7000, { after: true });
    }
  }

  /** Each frame: the tags follow the portal and home on screen. */
  frame() {
    if (!this.tagged()) {
      for (const g of this.tags) g.el.hidden = true;
      return;
    }
    const cam = this.h.camera;
    for (const g of this.tags) {
      const at = g.at();
      if (!at) {
        g.el.hidden = true;
        continue;
      }
      this.v.copy(at).setY(at.y + g.lift).project(cam);
      let [x, y] = toPx(this.v);
      // Up by the HUD's sign and buttons: under the point instead.
      const under = y < 230 * uiScale();
      if (under) [x, y] = toPx(this.v.copy(at).setY(at.y + g.drop).project(cam));
      const off = this.v.z > 1 || x < 0 || x > innerWidth || y < 0 || y > innerHeight;
      g.el.hidden = off;
      g.el.classList.toggle("under", under);
      if (!off) g.el.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    }
  }

  /**
   * The intro card's calm line, under the goal: take your time, they wait for you, and the clock
   * only counts toward stars (or, starting straight away, that the clock never runs out).
   */
  dressIntro(waits: boolean) {
    const card = document.querySelector<HTMLElement>(".card-wrap.intro:not(.closing)");
    const goal = card?.querySelector(".goal");
    if (!card || !goal || card.querySelector(".calm-line")) return;
    const p = document.createElement("p");
    p.className = "calm-line";
    p.textContent = waits ? t("intro.calm") : t("intro.calmNow");
    goal.after(p);
  }

  dispose() {
    this.panel?.remove();
    this.panel = null;
    for (const g of this.tags) g.el.remove();
    this.tags = [];
  }
}
