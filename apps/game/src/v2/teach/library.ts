import "./teach.css";
import type { Thing } from "@driftlings/levels3";
import { hudCard, skillFelt, skillIcon } from "../hud/lanternHud";
import { disc, kitIcon } from "../ui/kit";
import { audio } from "../audio";
import { t } from "../i18n";
import { allLessons, seen, type Lesson } from "./demos";
import { DemoWindow, entryOf } from "./demoWindow";
import type { Teacher } from "./teacher";
import { PROLOGUE_URL } from "./prologue";

/**
 * "How it works": a felt card listing every skill and mechanic, those met so far with their live
 * demo (the rest greyed until the campaign brings them), opened from the pause card, the intro
 * card's "?" and a long press (or right click) on a skill in the shelf. Returns how to close it.
 */
export function openLibrary(o: {
  teacher: Teacher;
  /** The lesson to open at. */
  at?: Thing;
  /** Lessons open whether met or not (the level's own). */
  open?: Set<string>;
  onClose(): void;
}): () => void {
  const lessons = allLessons();
  const unlocked = (l: Lesson) => seen(l) || !!o.open?.has(l.id);
  const met = lessons.filter(unlocked);
  const badge = (l: Lesson) => l.skill
    ? `<span class="lb sp-disc" style="--disc:${disc(skillFelt(l.skill))}">${skillIcon(l.skill)}</span>`
    : `<span class="lb dot sp-disc${l.icon ? " has-ic" : ""}" style="--disc:${disc(l.color ?? "sky")}">${l.icon ?? ""}</span>`;
  const body = `
    <div class="lib">
      <div class="lib-side">
        <p class="lib-count">${t("lib.count", { n: met.length, total: lessons.length })}</p>
        <div class="lib-list" role="listbox" aria-label="${t("lib.listLabel")}">
          ${lessons.map((l, i) => `<button class="lib-item${unlocked(l) ? "" : " locked"}" data-i="${i}" role="option" ${unlocked(l) ? "" : `aria-disabled="true" title="${t("lib.later")}"`}>${badge(l)}<span>${unlocked(l) ? l.name : t("lib.notYet")}</span></button>`).join("")}
        </div>
      </div>
      <div class="lib-show">
        <h3 class="lib-name"></h3>
        <div class="demo-slot"></div>
        <p class="lib-text"></p>
      </div>
    </div>
    <div class="actions"><button class="sp-pill sky c-lesson">${kitIcon("book", "bi")} ${t("lib.lesson")}</button><button class="sp-pill gold glow c-back">${kitIcon("back", "bi")} ${t("lib.back")}</button></div>`;
  const wrap = hudCard("library", t("lib.title"), body);
  const slot = wrap.querySelector(".demo-slot") as HTMLElement;
  const name = wrap.querySelector(".lib-name") as HTMLElement, text = wrap.querySelector(".lib-text") as HTMLElement;
  const list = wrap.querySelector(".lib-list") as HTMLElement;
  const items = [...wrap.querySelectorAll<HTMLButtonElement>(".lib-item")];
  let win: DemoWindow | null = null;

  const pick = (i: number, sound = true) => {
    const l = lessons[i]!;
    if (!unlocked(l)) return;
    if (sound) audio.sfx("uiClick");
    items.forEach((b, k) => {
      b.classList.toggle("on", k === i);
      b.setAttribute("aria-selected", String(k === i));
    });
    name.textContent = l.name;
    text.innerHTML = `<b>${l.name}</b> ${l.text}`;
    const entries = l.demos.map(entryOf);
    if (!win) win = new DemoWindow(o.teacher, slot, entries, { label: l.name });
    else win.setEntries(entries);
    // The lesson into view in its list (only the list scrolls: the demo stays where it is).
    const b = items[i]!, fade = 22;
    if (b.offsetTop < list.scrollTop) list.scrollTop = b.offsetTop - 4;
    else if (b.offsetTop + b.offsetHeight > list.scrollTop + list.clientHeight - fade) list.scrollTop = b.offsetTop + b.offsetHeight - list.clientHeight + fade;
  };
  items.forEach((b, i) => (b.onclick = () => pick(i)));

  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    removeEventListener("keydown", onKey, true);
    win?.dispose();
    wrap.classList.add("closing");
    setTimeout(() => wrap.remove(), 220);
    audio.sfx("uiBack");
    o.onClose();
  };
  // Escape closes it; up and down go through the lessons met. (Captured first, so the card
  // under this one doesn't hear them.)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const now = items.findIndex((b) => b.classList.contains("on"));
      const d = e.key === "ArrowDown" ? 1 : -1;
      for (let k = 1; k <= lessons.length; k++) {
        const j = (now + d * k + lessons.length * 2) % lessons.length;
        if (unlocked(lessons[j]!)) {
          pick(j);
          break;
        }
      }
    } else if (e.key === "Enter" || e.key === " ") {
      // Enter on a lesson picks it; anywhere else it's "back to the game".
      if ((document.activeElement as HTMLElement | null)?.classList.contains("lib-item")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    }
  };
  addEventListener("keydown", onKey, true);
  (wrap.querySelector(".c-back") as HTMLButtonElement).onclick = close;
  // The first lesson again (its own page: the level in play is left).
  (wrap.querySelector(".c-lesson") as HTMLButtonElement).onclick = () => (location.href = PROLOGUE_URL);
  wrap.addEventListener("pointerdown", (e) => e.target === wrap && close());

  const start = Math.max(0, lessons.findIndex((l) => l.thing === o.at && unlocked(l)));
  const first = unlocked(lessons[start]!) ? start : lessons.findIndex(unlocked);
  if (first >= 0) pick(first, false);
  else {
    name.textContent = t("lib.nothing");
    slot.replaceWith(Object.assign(document.createElement("div"), { className: "lib-locked", textContent: t("lib.playFirst") }));
  }
  (wrap.querySelector(".c-back") as HTMLButtonElement).focus({ focusVisible: false, preventScroll: true } as FocusOptions);
  return close;
}
