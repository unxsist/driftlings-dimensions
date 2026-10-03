import type { MeshBasicNodeMaterial } from "three/webgpu";
import { LState, type PathLevel, type PathSim, type Skill } from "@driftlings/pathsim";
import { SKILL_NAME, skillColor, type LanternHud } from "../hud/lanternHud";
import { settings } from "../ui/settings";
import { tapWord } from "../ui/kit";
import { toPx, type Aim } from "./aim";
import { INTRO, WHAT } from "./texts";
import type { SimDriftlings } from "../actors/simDriftlings";
import type { PerspectiveCamera } from "three/webgpu";

/** What the HUD shows each frame, from the session. */
export interface HudSource {
  readonly sim: PathSim;
  readonly level: PathLevel;
  readonly hud: LanternHud;
  readonly driftlings: SimDriftlings;
  readonly aim: Aim;
  readonly camera: PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly selected: Skill | null;
  /** When the skill in hand was picked (ms): its how-to shows for a moment. */
  readonly selectedAt: number;
  readonly paused: boolean;
  readonly speed: number;
  readonly nukeArmed: boolean;
  readonly rewindsLeft: number;
}

const KIT_BADGE: Skill[] = ["guide", "builder", "basher", "digger"];

function whyNotText(sim: PathSim, i: number, s: Skill): string | null {
  const why = sim.whyNot(i, s);
  if (!why) return null;
  return why === "none-left" ? `no ${SKILL_NAME[s]}s left` : why === "already" ? "already has that" : why === "busy" ? "busy — wait a moment" : why === "guided" ? "a guide already stands there" : "out of reach";
}

/** The HUD's guidance line and target badge for this frame. */
export function guidance(s: HudSource): { text: string | null; tone: "ok" | "no" | "" } {
  const { sim, selected } = s;
  const { target, nearJunction } = s.aim;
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
    const no = whyNotText(sim, i, selected);
    return no ? { text: no, tone: "no" } : { text: WHAT[selected], tone: "ok" };
  }
  if (performance.now() - s.selectedAt < 2600) return { text: `${INTRO[selected]} · ${sim.left(selected)} left`, tone: "" };
  return { text: null, tone: "" };
}

/** Markers over the Driftlings: fuses, and what each one carries (kits, umbrellas, ropes, wisps). */
export function markers(s: HudSource) {
  const { sim, driftlings, camera } = s;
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
    const v = p.clone().setY(p.y + 1.25).project(camera);
    if (v.z > 1) continue;
    const [x, y] = toPx(v);
    marks.push({ id: i, x, y, fuse, badges });
  }
  s.hud.markers(marks);
}

/**
 * The ring under the target Driftling, the badge over it, the line of guidance on the shelf, the
 * cursor, and the HUD's counts.
 */
export function syncHud(s: HudSource, dragging: boolean) {
  const { sim, level, hud, driftlings, aim, selected } = s;
  const hovered = aim.hovered, target = aim.target;
  const g = guidance(s);
  const ok = g.tone !== "no";
  const hc = settings().access.highContrast;
  (driftlings.ring.material as MeshBasicNodeMaterial).color.set(hovered >= 0 && selected ? (ok ? (hc ? "#ffffff" : skillColor(selected)) : "#e0685a") : "#fff4c8");
  driftlings.ring.scale.setScalar(hc ? 1.35 : 1);
  if (hovered >= 0 && selected) {
    const p = driftlings.positionOf(hovered)!;
    const [x, y] = toPx(p.clone().setY(p.y + 1.55).project(s.camera));
    hud.target({ x, y, skill: selected, ok });
  } else hud.target(null);
  hud.status(g.text, g.tone);
  hud.cursor(aim.mousePx.x, aim.mousePx.y, aim.touchMode || dragging || target?.kind === "arrow" || target?.kind === "post" ? null : selected, target ? (ok ? "ok" : "no") : "idle");
  s.canvas.style.cursor = dragging ? "grabbing" : target && target.kind !== "driftling" ? "pointer" : "default";
  const left: Partial<Record<Skill, number>> = {};
  for (const k of hud.skills) left[k] = sim.left(k);
  hud.update({
    saved: sim.stats.saved, lost: sim.stats.dead, out: sim.stats.spawned, total: level.driftlings, quota: level.saveQuota,
    timeLeft: level.timeLimit - sim.tick, par: level.parTime, elapsed: sim.tick, skills: left, selected, paused: s.paused, speed: s.speed, nukeArmed: s.nukeArmed, rewinds: s.rewindsLeft, rate: sim.rate,
  });
}
