import { spLantern } from "../ui/kit";
import { BUTTON_ART } from "../ui/icons";
import { accountChip } from "./accountChip";
import { art, button, h } from "./dom";

/**
 * The community pages' shell: a log beam across the top with a back plank, the title sign and
 * the account chip hanging from it on ropes, lanterns at the beam's ends, and below it the
 * felt board in its frame of lashed logs (with felt folder tabs on top).
 */
export function hubShell(o: { title: string; back: { label: string; href: string; aria: string }; board: HTMLElement[]; tabs: HTMLElement }) {
  const root = h("div.hb.lf");
  const back = button("button.hang.back.sp-pbtn", { onclick: () => (location.href = o.back.href), "aria-label": o.back.aria }, art(BUTTON_ART.back!), h("span.lb", {}, o.back.label));
  const sign = h("div.hang.sign.sp-plank", {}, h("h1", {}, o.title));
  const chip = accountChip();
  chip.classList.add("hang");
  const header = h("header.top", {}, h("div.beam.sp-beam", { "aria-hidden": "true" }), back, sign, chip);
  const board = h("div.board.sp-panel", {}, ...o.board);
  const frame = h(
    "main.frame",
    {},
    o.tabs,
    h("div.logs", { "aria-hidden": "true" }),
    board,
    h("img.sp-flowers.fl", { src: "/ui/kit/bloom.webp", alt: "" }),
    h("img.sp-flowers.fr", { src: "/ui/kit/bloom.webp", alt: "" }),
  );
  root.append(header, frame);
  // Lanterns hang from the beam's ends.
  root.insertAdjacentHTML("beforeend", `${spLantern({ left: "clamp(10px, 3vw, 46px)", top: 18, drop: 34, size: 40, delay: -1.2 })}${spLantern({ right: "clamp(10px, 3vw, 46px)", top: 18, drop: 52, size: 36, delay: -3.4 })}`);
  document.body.append(root);
  return { root, back, board };
}
