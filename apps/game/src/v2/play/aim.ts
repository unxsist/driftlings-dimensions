import { Vector2, type Vector3 } from "three/webgpu";
import { LState, type PathSim, type Skill } from "@driftlings/pathsim";
import { audio, initAudio } from "../audio";
import { toNdc, type PlayControls } from "./controls";
import type { BranchArrows } from "../path/branchArrows";
import type { LinkMarkers } from "../path/linkMarkers";
import type { SimDriftlings } from "../actors/simDriftlings";
import type { World } from "../world/world";

/** What a click right now would do (worked out each frame; locked in on press). */
export type Target = { kind: "arrow"; node: number; edge: number } | { kind: "post"; node: number } | { kind: "driftling"; i: number } | { kind: "marker"; i: number } | null;

/** What aiming needs from the session it serves. */
export interface AimHost {
  readonly sim: PathSim;
  readonly selected: Skill | null;
  /** The settings board is open (nothing is aimed at under it). */
  readonly settingsShown: boolean;
  readonly arrows: BranchArrows;
  /** The felt markers at the links (pointing at one names it; a click shows how it works). */
  readonly markers: LinkMarkers | null;
  readonly driftlings: SimDriftlings;
  readonly world: World;
  readonly controls: PlayControls;
  /** Which world's music to start with the first touch. */
  readonly worldId: string;
  /** Do what a click on this target does. */
  act(t: Target): void;
}

const toPx = (v: Vector3) => [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight] as const;

/**
 * Pointing at things: the Driftling or junction arrow a click would go to (a mouse aims where it
 * hovers, a finger where it lands), one-finger drags that orbit, a tap or click that acts,
 * double-click or double-tap to look somewhere, and on touch screens a junction that stays open
 * for the next tap with the guide in hand.
 */
export class Aim {
  /** The pointer in normalised device coordinates, and in pixels. */
  readonly mouse = new Vector2(2, 2);
  readonly mousePx = { x: -100, y: -100 };
  target: Target = null;
  /** The Driftling under the pointer (-1: none). */
  hovered = -1;
  /** The junction the cursor is near while the guide is in hand (-1: none). */
  nearJunction = -1;
  /** The junction the pointer is near, whatever's in hand (a mouse; -1: none): the paths hint where its ways lead. */
  hoverJunction = -1;
  /** The last pointer was a finger: there's no hover, so aim where it lands. */
  touchMode = false;
  /** On a touch screen, the junction a tap opened stays open for the next tap (-1: none). */
  touchJunction = -1;
  /** A junction held open whatever the pointer does (the first lesson's coach; -1: none). */
  holdJunction = -1;
  /** A pointer held down (a drag, once it has moved). */
  drag: { x: number; y: number; moved: number; button: number } | null = null;
  private pressed: Target = null;
  private lastTap = { t: 0, x: 0, y: 0 };

  constructor(private h: AimHost, signal: AbortSignal) {
    const { canvas, cam, twoFinger } = h.controls;
    h.controls.onGesture = () => {
      this.drag = null;
      this.pressed = null;
    };
    canvas.addEventListener("pointerdown", (e) => {
      void initAudio().then(() => {
        audio.setWorld(h.worldId);
        h.controls.gate.audio();
      });
      this.touchMode = e.pointerType === "touch";
      if (twoFinger.active) return;
      if (this.touchMode) {
        // No hover on a touch screen: aim where the finger lands.
        this.pointAt(e.clientX, e.clientY);
        if (h.selected === "guide") {
          const j = this.junctionNearMouse();
          if (j !== this.touchJunction) {
            // The first tap near a junction opens its arrows; the next one picks a way.
            this.touchJunction = j;
            if (j >= 0) audio.sfx("uiClick", { pitch: 1.2 });
          }
        }
        this.aim(false);
      }
      cam.pointerDown(e);
      this.drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
      // The click goes to whatever was targeted when the button went down (driftlings move on).
      this.pressed = e.button === 0 ? this.target : null;
    }, { signal });
    addEventListener("pointerup", (e: PointerEvent) => {
      const click = cam.pointerUp();
      if (click && click.button === 0 && !twoFinger.active) {
        h.act(this.pressed);
        // Two quick taps in one spot: the same as a double-click.
        if (e.pointerType === "touch") {
          const now = performance.now();
          if (now - this.lastTap.t < 320 && Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 40) {
            this.lookThere();
            this.lastTap.t = 0;
          } else this.lastTap = { t: now, x: e.clientX, y: e.clientY };
        }
      }
      this.pressed = null;
      this.drag = null;
    }, { signal });
    addEventListener("pointermove", (e: PointerEvent) => {
      if (twoFinger.active) return;
      this.pointAt(e.clientX, e.clientY);
      if (!this.drag) return;
      this.drag.moved += Math.abs(e.clientX - this.drag.x) + Math.abs(e.clientY - this.drag.y);
      this.drag = { ...this.drag, x: e.clientX, y: e.clientY };
      cam.pointerMove(e);
    }, { signal });
    // Double-click (or double-tap): follow a driftling, or look at the spot on the ground.
    canvas.addEventListener("dblclick", () => this.lookThere(), { signal });
  }

  /** Put the pointer here (pixels). */
  pointAt(x: number, y: number) {
    this.mousePx.x = x;
    this.mousePx.y = y;
    this.mouse.copy(toNdc({ clientX: x, clientY: y }));
  }

  /** A skill was picked: a junction opened by a tap closes. */
  skillPicked() {
    this.touchJunction = -1;
  }

  /** This frame's aim; returns whether a drag is under way. */
  frame(): boolean {
    const dragging = !!this.drag && this.drag.moved > 6;
    // A finger only aims while it's down; a mouse aims wherever it hovers.
    if (this.touchMode && !this.drag) {
      this.nearJunction = this.h.selected === "guide" ? (this.holdJunction >= 0 ? this.holdJunction : this.touchJunction) : -1;
      this.hoverJunction = this.nearJunction;
      this.target = null;
    } else this.aim(dragging);
    this.hovered = this.target?.kind === "driftling" ? this.target.i : -1;
    this.h.driftlings.hovered = this.hovered;
    return dragging;
  }

  /** Follow the Driftling under the pointer, or look at the spot on the ground. */
  lookThere() {
    const { cam } = this.h.controls, rig = this.h.world.rig;
    const i = this.hovered;
    if (i < 0) {
      const g = this.h.world.pickGround(this.mouse);
      if (g) cam.centreOn(g);
      return;
    }
    cam.follow = () => {
      const p = this.h.driftlings.positionOf(i);
      return p ? p.clone().setY(p.y + 0.4) : null;
    };
    rig.zoomGoal = Math.max(rig.zoomGoal, 0.7);
  }

  /** What would a click do? Junction arrows first (with the guide in hand), then a driftling. */
  private aim(dragging: boolean) {
    const selected = this.h.selected;
    this.nearJunction = selected === "guide" && !dragging ? (this.holdJunction >= 0 ? this.holdJunction : this.touchMode ? this.touchJunction : this.junctionNearMouse()) : -1;
    this.hoverJunction = this.nearJunction >= 0 ? this.nearJunction : !dragging && !this.touchMode ? this.junctionNearMouse(0.6) : -1;
    this.target = null;
    if (dragging || this.h.settingsShown) return;
    if (this.nearJunction >= 0) this.target = this.junctionTargetUnderMouse();
    if (!this.target) {
      const i = this.pick();
      if (i >= 0) this.target = { kind: "driftling", i };
    }
    // A link's marker, when no Driftling is nearer.
    if (!this.target && this.h.markers) {
      const m = this.h.markers.pick(this.h.world.rig.camera, this.mousePx.x, this.mousePx.y);
      if (m >= 0) this.target = { kind: "marker", i: m };
    }
  }

  /** With the guide in hand: the junction nearest the cursor, if it's close enough on screen. */
  private junctionNearMouse(share = 1): number {
    const rig = this.h.world.rig;
    let best = -1, bd = Infinity;
    const reach = Math.max(90, 170 * rig.zoom + 60) * share;
    for (const j of this.h.arrows.junctionsOnScreen(rig.camera)) {
      const d = Math.hypot(j.x - this.mousePx.x, j.y - this.mousePx.y);
      if (d < reach && d < bd) {
        bd = d;
        best = j.node;
      }
    }
    return best;
  }

  /** The arrow or signpost under the cursor at the junction in play. */
  private junctionTargetUnderMouse(): Target {
    let best: Target = null, bd = 44;
    for (const t of this.h.arrows.targets(this.h.world.rig.camera)) {
      if (t.node !== this.nearJunction) continue;
      const d = Math.hypot(t.x - this.mousePx.x, t.y - this.mousePx.y);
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
  private pick(): number {
    const { sim, selected, driftlings } = this.h;
    const camera = this.h.world.rig.camera;
    const mx = this.mousePx.x, my = this.mousePx.y;
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < sim.stats.spawned; i++) {
      const p = driftlings.positionOf(i);
      const st = sim.lem.state[i]!;
      if (!p || st === LState.EXITING || st === LState.SAVED || st === LState.DEAD) continue;
      const [fx, fy] = toPx(p.clone().setY(p.y + 0.1).project(camera));
      const [hx, hy] = toPx(p.clone().setY(p.y + 0.95).project(camera));
      const sx = hx - fx, sy = hy - fy, len2 = sx * sx + sy * sy || 1;
      const t = Math.max(0, Math.min(1, ((mx - fx) * sx + (my - fy) * sy) / len2));
      const d = Math.hypot(fx + sx * t - mx, fy + sy * t - my);
      const reach = Math.max(44, Math.sqrt(len2) * 1.1);
      let score = d / reach;
      if (score > 1) continue;
      if (selected && !sim.canAssign(i, selected) && !(st === LState.GUIDE && selected === "guide")) score += 0.6;
      if (i === this.hovered) score -= 0.15;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }
}

export { toPx };
