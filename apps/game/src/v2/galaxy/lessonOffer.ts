import "./lessonOffer.css";
import { headImg, kitIcon } from "../ui/kit";
import { bestOf } from "../ui/progress";
import { t } from "../i18n";
import { PROLOGUE_URL, markPrologueDone, prologueDone } from "../teach/prologue";

/**
 * Whether the galaxy offers the first lesson before this level: the campaign's first level, for
 * someone who has never played the lesson (or skipped it) and has never finished the level.
 */
export function offersLesson(level: string, first: string): boolean {
  return level === first && !prologueDone() && !bestOf(level);
}

/**
 * The first lesson, offered gently on the way into the campaign's first level from the galaxy (the
 * main menu's Play already leads someone new there): a little felt card over the map. "First
 * lesson" goes to the lesson's islet (which goes on to the level after); "Straight to …" counts it
 * skipped, as the lesson's own Skip does, and goes to the level; Escape or a click beside the card
 * just closes it. The lesson stays in Settings › Gameplay and How it works.
 */
export function offerLesson(parent: HTMLElement, o: { levelName: string; levelUrl: string; onClose?(): void }): () => void {
  const wrap = document.createElement("div");
  wrap.className = "gx-offer";
  wrap.innerHTML = `
    <div class="gx-offer-card sp-panel" role="dialog" aria-modal="true" aria-labelledby="gx-offer-title">
      ${headImg("home", "go-head")}
      <h2 id="gx-offer-title">${t("galaxy.lessonTitle")}</h2>
      <p>${t("galaxy.lessonText")}</p>
      <div class="go-actions">
        <button class="sp-pill moss go-lesson" type="button">${kitIcon("play", "bi")}<span>${t("galaxy.lessonGo")}</span></button>
        <button class="sp-pill cream go-skip" type="button"><span>${t("galaxy.lessonSkip", { name: o.levelName })}</span></button>
      </div>
      <p class="go-note">${t("galaxy.lessonLater")}</p>
    </div>`;
  parent.append(wrap);
  const close = () => {
    removeEventListener("keydown", onKey, true);
    wrap.remove();
    o.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  };
  addEventListener("keydown", onKey, true);
  wrap.onclick = (e) => e.target === wrap && close();
  wrap.querySelector<HTMLButtonElement>(".go-lesson")!.onclick = () => (location.href = PROLOGUE_URL);
  wrap.querySelector<HTMLButtonElement>(".go-skip")!.onclick = () => {
    markPrologueDone();
    location.href = o.levelUrl;
  };
  wrap.querySelector<HTMLButtonElement>(".go-lesson")!.focus({ focusVisible: false, preventScroll: true } as FocusOptions);
  return close;
}
