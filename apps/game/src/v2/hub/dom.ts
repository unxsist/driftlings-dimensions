import { audio } from "../audio";
import { num } from "../i18n";

/**
 * Small DOM helpers for the community pages. Player-made text (titles, names, blurbs, notes)
 * only ever goes in through `textContent` (strings passed as children of `h()`); `art()` takes
 * the game's own icon markup, never anything from the server.
 */

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

/** An element: `h("button.sp-pill.moss", { onclick }, "Play")`. Strings become text nodes. */
export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}` | `${K}#${string}`, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tagAndId, ...classes] = spec.split(".");
  const [tag, id] = tagAndId!.split("#");
  const el = document.createElement(tag as K);
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = `${el.className} ${v}`.trim();
    else if (k === "text") el.textContent = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  add(el, ...children);
  return el;
}

/** Append children (strings as text). */
export function add(el: Element, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** The game's own icon or sprite markup (trusted constants only) as an element. */
export function art(markup: string, cls = "ic"): HTMLSpanElement {
  const s = document.createElement("span");
  s.className = cls;
  s.innerHTML = markup;
  return s;
}

/** A button with the click sound. */
export function button(spec: `button${string}` | "button", attrs: Attrs, ...children: Child[]): HTMLButtonElement {
  const onclick = attrs.onclick as EventListener | undefined;
  const b = h(spec as "button", { type: "button", ...attrs, onclick: undefined }, ...children);
  if (onclick) {
    b.addEventListener("click", (e) => {
      audio.sfx("uiClick");
      onclick(e);
    });
  }
  b.addEventListener("pointerenter", (e) => (e as PointerEvent).pointerType === "mouse" && audio.sfx("uiHover"));
  return b;
}

let toastEl: HTMLElement | null = null;
let toastTimer = 0;

/** A short felt note at the foot of the screen ("Link copied"). */
export function toast(text: string, tone: "ok" | "warn" = "ok"): void {
  if (!toastEl) {
    toastEl = h("div.hb-toast.sp-pill.lf", { role: "status", "aria-live": "polite" });
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = text;
  toastEl.className = `hb-toast lf sp-pill ${tone === "ok" ? "cream" : "peach"} show`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl?.classList.remove("show"), 2600);
}

/** "3 hours ago", "2 days ago", from a time in ms (English: only the moderators' page uses it). */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000);
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
  if (s < 60) return "just now";
  if (s < 3600) return unit(Math.floor(s / 60), "minute");
  if (s < 86_400) return unit(Math.floor(s / 3600), "hour");
  if (s < 30 * 86_400) return unit(Math.floor(s / 86_400), "day");
  if (s < 365 * 86_400) return unit(Math.floor(s / (30 * 86_400)), "month");
  return unit(Math.floor(s / (365 * 86_400)), "year");
}

/** 1234 → "1.2k" (or "1,2k": the decimal mark is the language's). */
export function count(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${num(Math.round(n / 100) / 10)}k`;
  return `${num(Math.round(n / 1000))}k`;
}

/** Keep Tab inside `root` while it's open (a dialog). Returns a function that stops. */
export function trapFocus(root: HTMLElement): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const items = [...root.querySelectorAll<HTMLElement>("button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])")].filter((x) => !x.hasAttribute("disabled") && x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0]!, last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  root.addEventListener("keydown", onKey);
  return () => root.removeEventListener("keydown", onKey);
}
