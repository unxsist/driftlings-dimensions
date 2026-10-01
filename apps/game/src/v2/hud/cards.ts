import type { Skill } from "@driftlings/pathsim";
import { BUTTON_ART, SKILL_ART } from "../ui/icons";
import { disc, spLantern, tapWord, touchScreen, type FeltColor } from "../ui/kit";
import { SKILL_NAME } from "./lanternHud";

/**
 * The felt cards that sit over a level: the intro card before the Driftlings set out (the goal,
 * the hint, and anything new the player hasn't met yet), and the pause menu. Both hang from the
 * HUD (`.lh`) and use its card style.
 */

/** Something the player meets for the first time in this level. */
export interface NewThing {
  /** A skill (its felt badge is shown) or a mechanic of the path (a felt dot in a colour). */
  skill?: Skill;
  color?: FeltColor;
  name: string;
  text: string;
}

const icon = (art: string) => art.replace("<svg ", '<svg width="22" height="22" ');

function card(cls: string, title: string, body: string): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className = `card-wrap ${cls}`;
  wrap.innerHTML = `
    <div class="card" role="dialog" aria-modal="true" aria-label="${title}">
      ${spLantern({ left: "-26px", top: -10, drop: 30, cls: "l" })}${spLantern({ right: "-26px", top: -10, drop: 52, size: 40, delay: -3, cls: "r" })}
      <div class="title sp-plank">${title}</div>
      <div class="board sp-panel">${body}</div>
    </div>`;
  (document.querySelector(".lh") ?? document.body).appendChild(wrap);
  return wrap;
}

/** Closes on its buttons and on the keys given; returns a function that closes it from outside. */
function wire(wrap: HTMLDivElement, buttons: Record<string, () => void>, keys: Record<string, () => void>): () => void {
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    removeEventListener("keydown", onKey, true);
    wrap.classList.add("closing");
    setTimeout(() => wrap.remove(), 220);
  };
  const onKey = (e: KeyboardEvent) => {
    const f = keys[e.key.toLowerCase()];
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    close();
    f();
  };
  addEventListener("keydown", onKey, true);
  for (const [sel, f] of Object.entries(buttons)) {
    const b = wrap.querySelector(sel) as HTMLButtonElement | null;
    if (b) b.onclick = () => {
      close();
      f();
    };
  }
  return close;
}

/**
 * The level's intro: where it is, what to do, and what's new. The Driftlings wait until it's
 * closed (`onGo`).
 */
export function introCard(o: {
  world: string; n: number; name: string; total: number; quota: number; par: string; hint?: string;
  story?: string; fresh: NewThing[]; onGo(): void;
}): () => void {
  const fresh = o.fresh.map((f) => {
    const badge = f.skill
      ? `<span class="nb" style="background-image:${disc("cream")}">${SKILL_ART[f.skill]}</span>`
      : `<span class="nb dot" style="background-image:${disc(f.color ?? "sky")}"></span>`;
    return `<div class="nt">${badge}<div><b>${f.name}</b> ${f.text}</div></div>`;
  }).join("");
  const body = `
    <div class="sub">${o.world} · level ${o.n}</div>
    ${o.story ? `<p class="story">${o.story}</p>` : ""}
    <div class="goal">Bring <b>${o.quota}</b> of ${o.total} Driftlings home <span class="par">· par ${o.par}</span></div>
    ${o.hint ? `<p class="lhint">“${o.hint}”</p>` : ""}
    ${fresh ? `<div class="new"><div class="nh">New here</div>${fresh}</div>` : ""}
    <div class="actions"><button class="sp-pill gold glow c-go">Let's go ${icon(BUTTON_ART.play!)}</button></div>
    ${touchScreen() ? "" : `<div class="tiny">${tapWord(true)} “Let's go” or press Enter</div>`}`;
  const wrap = card("intro", o.name, body);
  (wrap.querySelector(".c-go") as HTMLButtonElement).focus({ focusVisible: false } as FocusOptions);
  return wire(wrap, { ".c-go": o.onGo }, { enter: o.onGo, " ": o.onGo, escape: o.onGo });
}

/** The pause menu (Escape): carry on, start again, settings, or back to the galaxy. */
export function pauseCard(a: { resume(): void; restart(): void; settings(): void; galaxy(): void }): () => void {
  const body = `
    <div class="sub">The Driftlings are waiting for you</div>
    <div class="actions col">
      <button class="sp-pill gold glow c-resume">${icon(BUTTON_ART.play!)} Carry on</button>
      <button class="sp-pill sky c-restart">${icon(BUTTON_ART.restart!)} Start again</button>
      <button class="sp-pill butter c-settings">${icon(BUTTON_ART.gear!)} Settings</button>
      <button class="sp-pill sage c-galaxy">${icon(BUTTON_ART.map!)} Back to the galaxy</button>
    </div>`;
  const wrap = card("pause", "Paused", body);
  (wrap.querySelector(".c-resume") as HTMLButtonElement).focus({ focusVisible: false } as FocusOptions);
  return wire(wrap, { ".c-resume": a.resume, ".c-restart": a.restart, ".c-settings": a.settings, ".c-galaxy": a.galaxy }, { escape: a.resume });
}

/** Skill names for the "new here" lines. */
export const skillName = (s: Skill) => SKILL_NAME[s];
