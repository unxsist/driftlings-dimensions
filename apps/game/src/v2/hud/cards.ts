import type { Skill } from "@driftlings/pathsim";
import { disc, fitText, kitIcon, touchScreen, type FeltColor } from "../ui/kit";
import { hudCard, skillFelt, skillIcon } from "./lanternHud";
import { list, t } from "../i18n";

/**
 * The felt cards that sit over a level: the intro card before the Driftlings set out (the goal,
 * the hint, and anything new the player hasn't met yet), and the pause menu. Both hang from the
 * HUD's log beam on two ropes (`hudCard` in lanternHud.ts, tied on by ui/hang.ts), and open at
 * their top, title sign and ropes in view (focus never scrolls them).
 *
 * The intro card has an empty `.demo-slot` (a felt-framed 16:9 window, hidden while empty) above
 * "New here": the teaching track mounts its live demo there (`wrap.querySelector(".demo-slot")`,
 * via `introCard`'s `onSlot`), and the slot shows as soon as it has a child.
 */

/** Something the player meets for the first time in this level. */
export interface NewThing {
  /** A skill (its felt badge is shown) or a mechanic of the path (a felt dot in a colour). */
  skill?: Skill;
  color?: FeltColor;
  /** The mechanic's line icon (SVG markup), drawn on its dot. */
  icon?: string;
  name: string;
  text: string;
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
    // Another card is open over this one ("How it works"): the keys are its.
    if (!f || wrap.parentElement?.lastElementChild?.matches(".card-wrap:not(.closing)") && wrap.parentElement.lastElementChild !== wrap) return;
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
 * closed (`onGo`). `onSlot` (optional) gets the empty demo slot, to mount a live demo in.
 */
export function introCard(o: {
  /** `par`: as the card says it (HTML: "par 0:45", or a soft "★ by 0:45" in the first levels). */
  world: string; n: number; name: string; total: number; quota: number; par: string; hint?: string;
  story?: string; fresh: NewThing[]; onGo(): void; onSlot?(slot: HTMLElement): void;
  /** "How it works" (the "?" by "New here"). */
  onHow?(): void;
}): () => void {
  // At most four lines (a level that brings more points to "How it works" for the rest).
  const MAX_NEW = 4;
  const more = Math.max(0, o.fresh.length - MAX_NEW);
  const fresh = o.fresh.slice(0, more ? MAX_NEW - 1 : MAX_NEW).map((f) => {
    const badge = f.skill
      ? `<span class="nb sp-disc" style="--disc:${disc(skillFelt(f.skill))}">${skillIcon(f.skill)}</span>`
      : `<span class="nb dot sp-disc${f.icon ? " has-ic" : ""}" style="--disc:${disc(f.color ?? "sky")}">${f.icon ?? ""}</span>`;
    return `<div class="nt">${badge}<div><b>${f.name}</b> ${f.text}</div></div>`;
  }).join("") + (more ? `<div class="nt more"><div>${t("intro.more", { n: more + 1, list: list(o.fresh.slice(MAX_NEW - 1).map((f) => f.name)) })}${o.onHow ? ` ${t("intro.seeHow")}` : ""}</div></div>` : "");
  const body = `
    <div class="sub">${t("intro.sub", { world: o.world, n: o.n })}</div>
    ${o.story ? `<p class="story">${o.story}</p>` : ""}
    <div class="goal">${t("intro.goal", { quota: o.quota, total: o.total })} <span class="par"><span class="sep">· </span>${o.par}</span></div>
    ${o.hint ? `<p class="lhint">${t("intro.quote", { hint: o.hint })}</p>` : ""}
    <div class="demo-slot"></div>
    ${fresh || o.onHow ? `<div class="new"><div class="nh">${fresh ? t("intro.new") : t("lib.title")}${o.onHow ? `<button class="c-how sp-disc" style="--disc:${disc("butter")}" title="${t("lib.title")}" aria-label="${t("lib.title")}">?</button>` : ""}</div>${fresh}</div>` : ""}
    <div class="actions"><button class="sp-pill gold glow c-go">${t("intro.go")} ${kitIcon("play", "bi")}</button></div>
    ${touchScreen() ? "" : `<div class="tiny">${t("intro.tiny")}</div>`}`;
  const wrap = hudCard("intro", o.name, body);
  // Where the goal is too long for the par to follow it on its line, the par goes under it.
  const goal = wrap.querySelector<HTMLElement>(".goal"), par = goal?.querySelector<HTMLElement>(".par");
  if (goal && par && par.offsetTop > goal.offsetTop + 6) par.classList.add("own-line");
  const how = wrap.querySelector<HTMLButtonElement>(".c-how");
  if (how && o.onHow) how.onclick = () => o.onHow!();
  o.onSlot?.(wrap.querySelector(".demo-slot") as HTMLElement);
  (wrap.querySelector(".c-go") as HTMLButtonElement).focus({ focusVisible: false, preventScroll: true } as FocusOptions);
  return wire(wrap, { ".c-go": o.onGo }, { enter: o.onGo, " ": o.onGo, escape: o.onGo });
}

/** The pause menu (Escape): carry on, start again, settings, or back to the galaxy. */
export function pauseCard(a: { resume(): void; restart(): void; settings(): void; galaxy(): void; how?(): void }): () => void {
  const body = `
    <div class="sub">${t("pause.sub")}</div>
    <div class="actions col">
      <button class="sp-pill moss glow c-resume">${kitIcon("play", "bi")} ${t("pause.resume")}</button>
      <button class="sp-pill sky c-restart">${kitIcon("restart", "bi")} ${t("pause.restart")}</button>
      ${a.how ? `<button class="sp-pill lilac c-how-p">${kitIcon("book", "bi")} ${t("lib.title")}</button>` : ""}
      <button class="sp-pill teal c-settings">${kitIcon("gear", "bi")} ${t("settings.title")}</button>
      <button class="sp-pill pink c-galaxy">${kitIcon("map", "bi")} ${t("pause.galaxy")}</button>
    </div>`;
  const wrap = hudCard("pause", t("pause.title"), body);
  // Each button's words on one line (a long language's are set a little smaller).
  wrap.querySelectorAll<HTMLElement>(".actions.col button").forEach((b) => fitText(b));
  (wrap.querySelector(".c-resume") as HTMLButtonElement).focus({ focusVisible: false, preventScroll: true } as FocusOptions);
  return wire(wrap, { ".c-resume": a.resume, ".c-restart": a.restart, ".c-settings": a.settings, ".c-galaxy": a.galaxy, ...(a.how ? { ".c-how-p": a.how } : {}) }, { escape: a.resume });
}

